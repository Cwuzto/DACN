const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const jwt = require('jsonwebtoken');
const prisma = require('../config/database');
const { verifyWebSocketOrigin } = require('../config/cors');
const { computePasswordFingerprint } = require('../auth/passwordFingerprint');

const HEARTBEAT_INTERVAL_MS = 30000;
const WS_PATH = '/ws/notifications';
const WS_TICKET_TTL_MS = 30000;
const MAX_WS_TICKETS = 10000;
const DEFAULT_MAX_CONNECTIONS_PER_USER = Number.parseInt(process.env.WS_MAX_CONNECTIONS_PER_USER, 10) || 5;

const clientsByUserId = new Map();
const wsTickets = new Map();
let wssInstance = null;
let heartbeatTimer = null;

const pruneExpiredTickets = (now = Date.now()) => {
    for (const [ticket, entry] of wsTickets.entries()) {
        if (!entry || entry.expiresAt <= now) {
            wsTickets.delete(ticket);
        }
    }
};

const clearWsTickets = () => {
    wsTickets.clear();
};

const issueWsTicket = ({ userId, role = null, permissionVersion = null, pwdFp = null } = {}) => {
    const numericUserId = Number(userId);
    if (!Number.isInteger(numericUserId) || numericUserId <= 0) {
        throw new Error('Invalid userId for WebSocket ticket');
    }

    const now = Date.now();
    pruneExpiredTickets(now);
    if (wsTickets.size >= MAX_WS_TICKETS) {
        const oldestKey = wsTickets.keys().next().value;
        if (oldestKey) wsTickets.delete(oldestKey);
    }

    const ticket = crypto.randomBytes(24).toString('base64url');
    wsTickets.set(ticket, {
        userId: numericUserId,
        role: role || null,
        permissionVersion: typeof permissionVersion === 'number' ? permissionVersion : null,
        pwdFp: pwdFp || null,
        expiresAt: now + WS_TICKET_TTL_MS,
    });

    return {
        ticket,
        expiresInMs: WS_TICKET_TTL_MS,
    };
};

const consumeWsTicket = (ticket) => {
    if (!ticket || typeof ticket !== 'string') return null;
    const trimmed = ticket.trim();
    if (!trimmed) return null;

    const entry = wsTickets.get(trimmed);
    wsTickets.delete(trimmed);
    if (!entry || entry.expiresAt <= Date.now()) {
        return null;
    }

    return {
        userId: entry.userId,
        role: entry.role,
        permissionVersion: entry.permissionVersion,
        pwdFp: entry.pwdFp,
    };
};

const addClient = (userId, ws) => {
    const key = Number(userId);
    if (!Number.isInteger(key) || key <= 0) return;
    let sockets = clientsByUserId.get(key);
    if (!sockets) {
        sockets = new Set();
        clientsByUserId.set(key, sockets);
    }
    sockets.add(ws);
};

const removeClient = (userId, ws) => {
    const key = Number(userId);
    const sockets = clientsByUserId.get(key);
    if (!sockets) return;
    sockets.delete(ws);
    if (sockets.size === 0) {
        clientsByUserId.delete(key);
    }
};

const closeUserConnections = (userId, code = 4001, reason = 'Session revoked') => {
    const key = Number(userId);
    if (!Number.isInteger(key) || key <= 0) return 0;
    const sockets = clientsByUserId.get(key);
    if (!sockets || sockets.size === 0) return 0;

    const snapshot = Array.from(sockets);
    clientsByUserId.delete(key);
    for (const ws of snapshot) {
        try {
            ws.close(code, reason);
        } catch (_) {
            try {
                ws.terminate();
            } catch (_) {
                // Ignore
            }
        }
    }
    return snapshot.length;
};

const extractCredentialsFromRequest = (req) => {
    try {
        const url = new URL(req.url || '', 'http://localhost');
        const ticket = url.searchParams.get('ticket');
        if (ticket && ticket.trim()) {
            return { type: 'ticket', value: ticket.trim() };
        }
    } catch (_) {
        // Ignore malformed URL
    }

    const authHeader = req.headers?.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
        const token = authHeader.slice(7).trim();
        if (token) {
            return { type: 'bearer', value: token };
        }
    }
    return null;
};

const verifyToken = (token) => {
    if (!token || !process.env.JWT_SECRET) return null;
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET, {
            algorithms: ['HS256'],
        });
        const userId = Number(decoded?.userId);
        if (!Number.isInteger(userId) || userId <= 0) return null;
        return {
            userId,
            role: decoded?.role || null,
            permissionVersion:
                typeof decoded?.permissionVersion === 'number' ? decoded.permissionVersion : null,
            pwdFp: decoded?.pwdFp || null,
        };
    } catch (_) {
        return null;
    }
};

const verifyHandshakeUser = async (auth, db = prisma) => {
    if (!auth?.userId) return false;
    if (!db?.user || typeof db.user.findUnique !== 'function') {
        return false;
    }
    try {
        const user = await db.user.findUnique({
            where: { id: auth.userId },
            select: {
                id: true,
                isActive: true,
                permissionVersion: true,
                passwordHash: true,
            },
        });
        if (!user || user.isActive === false) {
            return false;
        }
        if (typeof user.permissionVersion === 'number' && user.permissionVersion > 0) {
            if (
                typeof auth.permissionVersion !== 'number' ||
                auth.permissionVersion < user.permissionVersion
            ) {
                return false;
            }
        }
        const currentPwdFp = computePasswordFingerprint(user.passwordHash);
        if (auth.pwdFp && currentPwdFp && auth.pwdFp !== currentPwdFp) {
            return false;
        }
        return true;
    } catch (_) {
        return false;
    }
};

const sendJson = (ws, payload) => {
    if (!ws || ws.readyState !== 1) return false;
    try {
        ws.send(JSON.stringify(payload));
        return true;
    } catch (_) {
        return false;
    }
};

const emitNotificationToUser = (userId, notification) => {
    const key = Number(userId);
    const sockets = clientsByUserId.get(key);
    if (!sockets || sockets.size === 0) return 0;

    const frame = {
        event: 'notification:new',
        data: notification || null,
        timestamp: new Date().toISOString(),
    };

    let delivered = 0;
    for (const ws of sockets) {
        if (sendJson(ws, frame)) {
            delivered += 1;
        }
    }
    return delivered;
};

const emitNotificationToUsers = (userIds, notification = null) => {
    if (!Array.isArray(userIds) || userIds.length === 0) return 0;
    const uniqueIds = Array.from(
        new Set(userIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))
    );
    let totalDelivered = 0;
    for (const userId of uniqueIds) {
        totalDelivered += emitNotificationToUser(userId, notification);
    }
    return totalDelivered;
};

const attachRealtimeNotificationServer = (httpServer, options = {}) => {
    if (!httpServer) return null;
    if (wssInstance) {
        closeRealtimeNotificationServer();
    }

    const maxConnectionsPerUser =
        Number.isInteger(options.maxConnectionsPerUser) && options.maxConnectionsPerUser > 0
            ? options.maxConnectionsPerUser
            : DEFAULT_MAX_CONNECTIONS_PER_USER;
    const db = options.prisma || prisma;

    const wss = new WebSocketServer({
        server: httpServer,
        path: WS_PATH,
        verifyClient: verifyWebSocketOrigin,
        maxPayload: 64 * 1024,
    });
    wssInstance = wss;

    wss.on('connection', async (ws, req) => {
        let disconnectedEarly = false;
        const markEarlyClose = () => {
            disconnectedEarly = true;
        };
        ws.once('close', markEarlyClose);

        const credentials = extractCredentialsFromRequest(req);
        let auth = null;
        if (credentials?.type === 'ticket') {
            auth = consumeWsTicket(credentials.value);
        } else if (credentials?.type === 'bearer') {
            auth = verifyToken(credentials.value);
        }

        if (!auth) {
            ws.off('close', markEarlyClose);
            ws.close(4001, 'Unauthorized');
            return;
        }

        const existingSockets = clientsByUserId.get(Number(auth.userId));
        if (existingSockets && existingSockets.size >= maxConnectionsPerUser) {
            ws.off('close', markEarlyClose);
            ws.close(4008, 'Too many connections');
            return;
        }

        const userOk = await verifyHandshakeUser(auth, db);
        ws.off('close', markEarlyClose);
        if (!userOk || disconnectedEarly || ws.readyState !== 1) {
            if (ws.readyState === 1 || ws.readyState === 0) {
                ws.close(4001, 'Unauthorized');
            }
            return;
        }

        const latestSockets = clientsByUserId.get(Number(auth.userId));
        if (latestSockets && latestSockets.size >= maxConnectionsPerUser) {
            ws.close(4008, 'Too many connections');
            return;
        }

        ws.userId = auth.userId;
        ws.isAlive = true;
        addClient(auth.userId, ws);

        sendJson(ws, {
            event: 'connected',
            userId: auth.userId,
            timestamp: new Date().toISOString(),
        });

        ws.on('pong', () => {
            ws.isAlive = true;
        });

        ws.on('message', (raw) => {
            try {
                const msg = JSON.parse(String(raw));
                if (msg?.event === 'ping') {
                    sendJson(ws, { event: 'pong', timestamp: new Date().toISOString() });
                }
            } catch (_) {
                // Ignore non-JSON frames
            }
        });

        ws.on('close', () => {
            removeClient(auth.userId, ws);
        });

        ws.on('error', () => {
            removeClient(auth.userId, ws);
        });
    });

    heartbeatTimer = setInterval(() => {
        for (const ws of wss.clients) {
            if (ws.isAlive === false) {
                removeClient(ws.userId, ws);
                ws.terminate();
                continue;
            }
            ws.isAlive = false;
            try {
                ws.ping();
            } catch (_) {
                // Ignore ping failure on closing socket
            }
        }
    }, HEARTBEAT_INTERVAL_MS);

    if (typeof heartbeatTimer.unref === 'function') {
        heartbeatTimer.unref();
    }

    return wss;
};

const closeRealtimeNotificationServer = () => {
    if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
    }
    if (wssInstance) {
        for (const ws of wssInstance.clients) {
            try {
                ws.terminate();
            } catch (_) {
                // Ignore
            }
        }
        try {
            wssInstance.close();
        } catch (_) {
            // Ignore
        }
        wssInstance = null;
    }
    clientsByUserId.clear();
    wsTickets.clear();
};

const getRealtimeStats = () => {
    let connections = 0;
    for (const sockets of clientsByUserId.values()) {
        connections += sockets.size;
    }
    return {
        connectedUsers: clientsByUserId.size,
        connections,
    };
};

module.exports = {
    WS_PATH,
    WS_TICKET_TTL_MS,
    DEFAULT_MAX_CONNECTIONS_PER_USER,
    attachRealtimeNotificationServer,
    closeRealtimeNotificationServer,
    closeUserConnections,
    issueWsTicket,
    consumeWsTicket,
    clearWsTickets,
    verifyToken,
    emitNotificationToUser,
    emitNotificationToUsers,
    getRealtimeStats,
};

