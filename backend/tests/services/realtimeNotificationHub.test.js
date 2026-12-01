const http = require('http');
const jwt = require('jsonwebtoken');
const WebSocket = require('ws');
const {
    WS_PATH,
    attachRealtimeNotificationServer,
    closeRealtimeNotificationServer,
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
        attachRealtimeNotificationServer(server);
        server.listen(0, '127.0.0.1', () => {
            port = server.address().port;
            done();
        });
    });

    afterAll((done) => {
        closeRealtimeNotificationServer();
        server.close(() => {
            process.env.JWT_SECRET = originalSecret;
            done();
        });
    });

    it('rejects connections with invalid or missing JWT token with code 4001', async () => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}?token=invalid-token`);
        const closeCode = await new Promise((resolve) => {
            ws.on('close', (code) => resolve(code));
        });
        expect(closeCode).toBe(4001);
    });

    it('delivers realtime notifications to all tabs of target user without leaking to other users', async () => {
        const tokenUser1 = jwt.sign({ userId: 101, role: 'STUDENT' }, process.env.JWT_SECRET, { expiresIn: '5m' });
        const tokenUser2 = jwt.sign({ userId: 202, role: 'LECTURER' }, process.env.JWT_SECRET, { expiresIn: '5m' });

        const ws1a = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}?token=${tokenUser1}`);
        const ws1b = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}?token=${tokenUser1}`);
        const ws2 = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}?token=${tokenUser2}`);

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

        ws1a.close();
        ws1b.close();
        ws2.close();
        await new Promise((r) => setTimeout(r, 80));
    });
});

