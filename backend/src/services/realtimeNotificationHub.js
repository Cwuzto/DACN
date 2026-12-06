const { WebSocketServer } = require('ws');
const jwt = require('jsonwebtoken');
const { verifyWebSocketOrigin } = require('../config/cors');

const HEARTBEAT_INTERVAL_MS = 30000;
const WS_PATH = '/ws/notifications';

const clientsByUserId = new Map();
let wssInstance = null;
let heartbeatTimer = null;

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

const extractTokenFromRequest = (req) => {
    try {
        const url = new URL(req.url || '', 'http://localhost');
        const queryToken = url.searchParams.get('token');
        if (queryToken) return queryToken.trim();
    } catch (_) {
        // Ignore malformed URL
    }

    const authHeader = req.headers?.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
        return authHeader.slice(7).trim();
    }
    return null;
};

const verifyToken = (token) => {
    if (!token || !process.env.JWT_SECRET) return null;
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const userId = Number(decoded?.userId);
        if (!Number.isInteger(userId) || userId <= 0) return null;
        return { userId, role: decoded?.role || null };
    } catch (_) {
        return null;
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

const attachRealtimeNotificationServer = (httpServer) => {
    if (!httpServer) return null;
    if (wssInstance) {
        closeRealtimeNotificationServer();
    }

    const wss = new WebSocketServer({
        server: httpServer,
        path: WS_PATH,
        verifyClient: verifyWebSocketOrigin,
        maxPayload: 64 * 1024,
    });
    wssInstance = wss;

    wss.on('connection', (ws, req) => {
        const token = extractTokenFromRequest(req);
        const auth = verifyToken(token);
        if (!auth) {
            ws.close(4001, 'Unauthorized');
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
    attachRealtimeNotificationServer,
    closeRealtimeNotificationServer,
    emitNotificationToUser,
    emitNotificationToUsers,
    getRealtimeStats,
};

