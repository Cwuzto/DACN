const mockPrisma = {
    user: {
        findUnique: jest.fn(),
    },
};

jest.mock('../../src/config/database', () => mockPrisma);

const http = require('http');
const jwt = require('jsonwebtoken');
const WebSocket = require('ws');
const {
    WS_PATH,
    attachRealtimeNotificationServer,
    closeRealtimeNotificationServer,
    closeUserConnections,
    issueWsTicket,
    clearWsTickets,
    emitNotificationToUser,
    emitNotificationToUsers,
    getRealtimeStats,
} = require('../../src/services/realtimeNotificationHub');

const waitForMessage = (ws, predicate) => new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Timed out waiting for WebSocket message')), 3000);
    const handler = (raw) => {
        try {
            const parsed = JSON.parse(String(raw));
            if (!predicate || predicate(parsed)) {
                clearTimeout(timeout);
                ws.off('message', handler);
                resolve(parsed);
            }
        } catch (_) {
            // Ignore
        }
    };
    ws.on('message', handler);
});

describe('realtimeNotificationHub', () => {
    const originalSecret = process.env.JWT_SECRET;
    let server;
    let port;

    beforeAll((done) => {
        process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-ws-secret-key';
        server = http.createServer();
        attachRealtimeNotificationServer(server, { maxConnectionsPerUser: 3 });
        server.listen(0, '127.0.0.1', () => {
            port = server.address().port;
            done();
        });
    });

    beforeEach(() => {
        clearWsTickets();
        mockPrisma.user.findUnique.mockImplementation(async ({ where }) => ({
            id: where.id,
            isActive: true,
            permissionVersion: 0,
            passwordHash: null,
        }));
    });

    afterAll((done) => {
        closeRealtimeNotificationServer();
        server.close(() => {
            process.env.JWT_SECRET = originalSecret;
            done();
        });
    });

    it('rejects connections with invalid, missing, or query ?token= credentials with code 4001', async () => {
        const rawJwt = jwt.sign({ userId: 101, role: 'STUDENT' }, process.env.JWT_SECRET, {
            algorithm: 'HS256',
            expiresIn: '5m',
        });

        const wsInvalid = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}?ticket=invalid-ticket`);
        const closeInvalid = await new Promise((resolve) => wsInvalid.on('close', resolve));
        expect(closeInvalid).toBe(4001);

        const wsQueryJwt = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}?token=${rawJwt}`);
        const closeQueryJwt = await new Promise((resolve) => wsQueryJwt.on('close', resolve));
        expect(closeQueryJwt).toBe(4001);
    });

    it('enforces single-use tickets and rejects replay attempts', async () => {
        const { ticket } = issueWsTicket({ userId: 101, role: 'STUDENT', permissionVersion: 0 });

        const ws1 = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}?ticket=${encodeURIComponent(ticket)}`);
        await waitForMessage(ws1, (m) => m.event === 'connected');

        const wsReplay = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}?ticket=${encodeURIComponent(ticket)}`);
        const replayCloseCode = await new Promise((resolve) => wsReplay.on('close', resolve));
        expect(replayCloseCode).toBe(4001);

        ws1.close();
        await new Promise((r) => setTimeout(r, 50));
    });

    it('delivers realtime notifications to all tabs of target user without leaking to other users', async () => {
        const t1a = issueWsTicket({ userId: 101, role: 'STUDENT', permissionVersion: 0 }).ticket;
        const t1b = issueWsTicket({ userId: 101, role: 'STUDENT', permissionVersion: 0 }).ticket;
        const t2 = issueWsTicket({ userId: 202, role: 'LECTURER', permissionVersion: 0 }).ticket;

        const ws1a = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}?ticket=${encodeURIComponent(t1a)}`);
        const ws1b = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}?ticket=${encodeURIComponent(t1b)}`);
        const ws2 = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}?ticket=${encodeURIComponent(t2)}`);

        await Promise.all([
            waitForMessage(ws1a, (m) => m.event === 'connected'),
            waitForMessage(ws1b, (m) => m.event === 'connected'),
            waitForMessage(ws2, (m) => m.event === 'connected'),
        ]);

        expect(getRealtimeStats()).toEqual({ connectedUsers: 2, connections: 3 });

        const user2Received = [];
        ws2.on('message', (raw) => {
            user2Received.push(JSON.parse(String(raw)));
        });

        const msg1aPromise = waitForMessage(ws1a, (m) => m.event === 'notification:new');
        const msg1bPromise = waitForMessage(ws1b, (m) => m.event === 'notification:new');

        const delivered = emitNotificationToUser(101, {
            id: 99,
            title: 'Đề tài đã được duyệt',
            content: 'Chúc mừng bạn!',
            type: 'APPROVAL',
        });

        expect(delivered).toBe(2);
        const [msg1a, msg1b] = await Promise.all([msg1aPromise, msg1bPromise]);
        expect(msg1a.data.title).toBe('Đề tài đã được duyệt');
        expect(msg1b.data.id).toBe(99);
        expect(user2Received).toHaveLength(0);

        // Broadcast to both users
        const user2BatchPromise = waitForMessage(ws2, (m) => m.event === 'notification:new');
        const batchDelivered = emitNotificationToUsers([101, 202, 101], { title: 'Thông báo chung' });
        expect(batchDelivered).toBe(3);
        const user2Batch = await user2BatchPromise;
        expect(user2Batch.data.title).toBe('Thông báo chung');

        // Revoke user 101 connections explicitly
        const closedCount = closeUserConnections(101, 4001, 'Session revoked');
        expect(closedCount).toBe(2);

        ws2.close();
        await new Promise((r) => setTimeout(r, 80));
    });

    it('enforces per-user maxConnectionsPerUser limit with code 4008', async () => {
        const sockets = [];
        for (let i = 0; i < 3; i += 1) {
            const { ticket } = issueWsTicket({ userId: 303, role: 'STUDENT', permissionVersion: 0 });
            const ws = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}?ticket=${encodeURIComponent(ticket)}`);
            await waitForMessage(ws, (m) => m.event === 'connected');
            sockets.push(ws);
        }

        const extraTicket = issueWsTicket({ userId: 303, role: 'STUDENT', permissionVersion: 0 }).ticket;
        const extraWs = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}?ticket=${encodeURIComponent(extraTicket)}`);
        const extraCloseCode = await new Promise((resolve) => extraWs.on('close', resolve));
        expect(extraCloseCode).toBe(4008);

        sockets.forEach((s) => s.close());
        await new Promise((r) => setTimeout(r, 80));
    });
});

