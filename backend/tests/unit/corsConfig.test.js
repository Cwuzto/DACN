const express = require('express');
const cors = require('cors');
const request = require('supertest');
const { expressCorsOptions } = require('../../src/config/cors');

describe('CORS Configuration', () => {
    const originalCorsOrigin = process.env.CORS_ORIGIN;
    const originalNodeEnv = process.env.NODE_ENV;

    afterEach(() => {
        process.env.CORS_ORIGIN = originalCorsOrigin;
        process.env.NODE_ENV = originalNodeEnv;
    });

    test('allows Idempotency-Key alongside standard auth and JSON headers', () => {
        expect(expressCorsOptions.allowedHeaders).toEqual(
            expect.arrayContaining([
                'Content-Type',
                'Authorization',
                'X-Requested-With',
                'Idempotency-Key',
            ])
        );
    });

    test('responds to cross-origin preflight OPTIONS with Idempotency-Key in Access-Control-Allow-Headers', async () => {
        process.env.NODE_ENV = 'production';
        process.env.CORS_ORIGIN = 'https://dacn.vercel.app';

        const app = express();
        app.use(cors(expressCorsOptions));
        app.post('/api/outline/submissions', (req, res) => res.json({ ok: true }));

        const res = await request(app)
            .options('/api/outline/submissions')
            .set('Origin', 'https://dacn.vercel.app')
            .set('Access-Control-Request-Method', 'POST')
            .set('Access-Control-Request-Headers', 'authorization,content-type,idempotency-key');

        expect(res.status).toBe(204);
        expect(res.headers['access-control-allow-origin']).toBe('https://dacn.vercel.app');
        expect(res.headers['access-control-allow-headers'].toLowerCase()).toContain('idempotency-key');
    });
});

