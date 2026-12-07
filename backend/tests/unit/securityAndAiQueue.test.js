const mockPrisma = {
    user: {
        findUnique: jest.fn(),
    },
};

jest.mock('../../src/config/database', () => mockPrisma);

const http = require('http');
const jwt = require('jsonwebtoken');
const WebSocket = require('ws');
const { isOriginAllowed, parseConfiguredOrigins } = require('../../src/config/cors');
const { createRateLimiter, securityHeaders } = require('../../src/middlewares/security');
const { AICache } = require('../../src/services/ai/aiCache');
const { AIQueue } = require('../../src/services/ai/aiQueue');
const {
    WS_PATH,
    attachRealtimeNotificationServer,
    closeRealtimeNotificationServer,
    issueWsTicket,
} = require('../../src/services/realtimeNotificationHub');

describe('Security, CORS, WebSocket Origin, AIQueue & Prompt Cache', () => {
    describe('Shared CORS policy', () => {
        it('parses comma-separated origins and normalizes trailing slashes', () => {
            const parsed = parseConfiguredOrigins(' https://dacn.vercel.app/ , https://admin.dacn.vn ');
            expect(parsed).toEqual(['https://dacn.vercel.app', 'https://admin.dacn.vn']);
        });

        it('allows configured production origins (including wildcards) and rejects unknown origins', () => {
            const opts = {
                corsOrigin: 'https://dacn.example.com,https://*.vercel.app',
                nodeEnv: 'production',
            };

            expect(isOriginAllowed('https://dacn.example.com', opts)).toBe(true);
            expect(isOriginAllowed('https://dacn-preview.vercel.app', opts)).toBe(true);
            expect(isOriginAllowed('https://evil-site.com', opts)).toBe(false);
            expect(isOriginAllowed('http://localhost:5173', opts)).toBe(false);
        });

        it('allows localhost in development mode even when not listed in CORS_ORIGIN', () => {
            const opts = { corsOrigin: '', nodeEnv: 'development' };
            expect(isOriginAllowed('http://localhost:5173', opts)).toBe(true);
            expect(isOriginAllowed('http://127.0.0.1:4173', opts)).toBe(true);
            expect(isOriginAllowed('https://unknown.example.org', opts)).toBe(false);
        });
    });

    describe('WebSocket Origin verification', () => {
        const originalCorsOrigin = process.env.CORS_ORIGIN;
        const originalNodeEnv = process.env.NODE_ENV;
        const originalSecret = process.env.JWT_SECRET;
        let server;
        let port;

        beforeAll((done) => {
            process.env.CORS_ORIGIN = 'https://allowed-frontend.example.com';
            process.env.NODE_ENV = 'production';
            process.env.JWT_SECRET = 'test-ws-origin-secret';
            mockPrisma.user.findUnique.mockImplementation(async ({ where }) => ({
                id: where.id,
                isActive: true,
                permissionVersion: 0,
                passwordHash: null,
            }));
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
                process.env.CORS_ORIGIN = originalCorsOrigin;
                process.env.NODE_ENV = originalNodeEnv;
                process.env.JWT_SECRET = originalSecret;
                done();
            });
        });

        it('rejects WebSocket handshake from disallowed Origin in production', async () => {
            const { ticket } = issueWsTicket({ userId: 1, role: 'STUDENT', permissionVersion: 0 });
            const ws = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}?ticket=${encodeURIComponent(ticket)}`, {
                headers: { Origin: 'https://malicious.example.net' },
            });

            const err = await new Promise((resolve) => {
                ws.on('error', (error) => resolve(error));
            });

            expect(err.message).toMatch(/403|Unexpected server response/i);
        });

        it('rejects WebSocket handshake with empty Origin in production', async () => {
            const { ticket } = issueWsTicket({ userId: 1, role: 'STUDENT', permissionVersion: 0 });
            const ws = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}?ticket=${encodeURIComponent(ticket)}`);

            const err = await new Promise((resolve) => {
                ws.on('error', (error) => resolve(error));
            });

            expect(err.message).toMatch(/403|Unexpected server response/i);
        });

        it('accepts WebSocket handshake from allowed Origin with valid single-use ticket', async () => {
            const { ticket } = issueWsTicket({ userId: 2, role: 'STUDENT', permissionVersion: 0 });
            const ws = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}?ticket=${encodeURIComponent(ticket)}`, {
                headers: { Origin: 'https://allowed-frontend.example.com' },
            });

            const firstMsg = await new Promise((resolve, reject) => {
                ws.on('message', (raw) => resolve(JSON.parse(String(raw))));
                ws.on('error', reject);
            });

            expect(firstMsg.event).toBe('connected');
            expect(firstMsg.userId).toBe(2);
            ws.close();
        });
    });

    describe('Security headers & Rate limiter', () => {
        it('sets hardened security response headers', () => {
            const headers = {};
            const res = {
                setHeader: (k, v) => {
                    headers[k] = v;
                },
            };
            const next = jest.fn();

            securityHeaders({}, res, next);

            expect(headers['X-Content-Type-Options']).toBe('nosniff');
            expect(headers['X-Frame-Options']).toBe('DENY');
            expect(headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
            expect(next).toHaveBeenCalledTimes(1);
        });

        it('blocks requests exceeding max count with 429', () => {
            const limiter = createRateLimiter({
                windowMs: 60000,
                max: 2,
                skip: () => false,
                keyGenerator: () => 'client-1',
            });

            const makeRes = () => {
                const res = {
                    statusCode: 200,
                    headers: {},
                    body: null,
                    setHeader(k, v) { this.headers[k] = v; },
                    status(code) { this.statusCode = code; return this; },
                    json(payload) { this.body = payload; return this; },
                };
                return res;
            };

            const next1 = jest.fn();
            limiter({}, makeRes(), next1);
            expect(next1).toHaveBeenCalledTimes(1);

            const next2 = jest.fn();
            limiter({}, makeRes(), next2);
            expect(next2).toHaveBeenCalledTimes(1);

            const next3 = jest.fn();
            const res3 = makeRes();
            limiter({}, res3, next3);
            expect(next3).not.toHaveBeenCalled();
            expect(res3.statusCode).toBe(429);
            expect(res3.body.error).toBe('RATE_LIMIT_EXCEEDED');
        });
    });

    describe('AIQueue concurrency & in-flight deduplication', () => {
        it('enforces concurrency=1 and processes queued tasks sequentially', async () => {
            const queue = new AIQueue({ concurrency: 1, maxQueueSize: 5 });
            let active = 0;
            let maxActive = 0;
            const order = [];

            const makeTask = (id) => async () => {
                active += 1;
                maxActive = Math.max(maxActive, active);
                await new Promise((r) => setTimeout(r, 15));
                order.push(id);
                active -= 1;
                return id;
            };

            const results = await Promise.all([
                queue.enqueue(makeTask(1)),
                queue.enqueue(makeTask(2)),
                queue.enqueue(makeTask(3)),
            ]);

            expect(results).toEqual([1, 2, 3]);
            expect(order).toEqual([1, 2, 3]);
            expect(maxActive).toBe(1);
        });

        it('deduplicates identical in-flight requests sharing the same dedupKey', async () => {
            const queue = new AIQueue({ concurrency: 1, maxQueueSize: 5 });
            let executions = 0;

            const task = async () => {
                executions += 1;
                await new Promise((r) => setTimeout(r, 20));
                return { reply: 'same-answer' };
            };

            const [r1, r2, r3] = await Promise.all([
                queue.enqueue(task, { dedupKey: 'prompt-abc' }),
                queue.enqueue(task, { dedupKey: 'prompt-abc' }),
                queue.enqueue(task, { dedupKey: 'prompt-abc' }),
            ]);

            expect(executions).toBe(1);
            expect(r1).toEqual({ reply: 'same-answer' });
            expect(r2).toEqual({ reply: 'same-answer' });
            expect(r3).toEqual({ reply: 'same-answer' });
            expect(queue.getStats().dedupHitCount).toBe(2);
        });

        it('rejects with 429 when maxQueueSize is exceeded', async () => {
            const queue = new AIQueue({ concurrency: 1, maxQueueSize: 1 });
            let releaseFirst;
            const blockingTask = () => new Promise((resolve) => {
                releaseFirst = resolve;
            });

            const p1 = queue.enqueue(blockingTask);
            const p2 = queue.enqueue(async () => 'queued');

            await expect(queue.enqueue(async () => 'overflow')).rejects.toMatchObject({
                statusCode: 429,
                error: 'AI_QUEUE_FULL',
            });

            releaseFirst('done');
            await expect(p1).resolves.toBe('done');
            await expect(p2).resolves.toBe('queued');
        });
    });

    describe('AICache prompt normalization & LRU bound', () => {
        it('normalizes whitespace and optional lowercase for prompt keys', () => {
            const cache = new AICache(60000, 100);
            expect(cache.normalizePromptText('  Quy   định\t\tnộp   BM01?  ')).toBe('Quy định nộp BM01?');
            expect(cache.normalizePromptText('  Quy   định  BM01? ', { lowercase: true })).toBe('quy định bm01?');
        });

        it('evicts the least recently used entry when maxEntries is reached', () => {
            const cache = new AICache(60000, 10);
            for (let i = 0; i < 10; i += 1) {
                cache.set('p', { i }, `val-${i}`);
            }
            // Touch entry 0 so entry 1 becomes least recently used
            expect(cache.get('p', { i: 0 })).toBe('val-0');

            cache.set('p', { i: 10 }, 'val-10');
            expect(cache.size()).toBe(10);
            expect(cache.get('p', { i: 0 })).toBe('val-0');
            expect(cache.get('p', { i: 1 })).toBeNull();
            expect(cache.get('p', { i: 10 })).toBe('val-10');
        });
    });
});

