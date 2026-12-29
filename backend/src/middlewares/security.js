const crypto = require('crypto');

/**
 * Security Headers and In-Memory Rate Limiters for internet-exposed Backend.
 * Designed to work cleanly behind Cloudflare Named Tunnel (`trust proxy`).
 */

function securityHeaders(_req, res, next) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
}

function getClientIp(req) {
    const cfIp = req.headers?.['cf-connecting-ip'];
    if (typeof cfIp === 'string' && cfIp.trim()) {
        return cfIp.trim();
    }
    return req.ip || req.socket?.remoteAddress || 'unknown';
}

/**
 * Create a lightweight fixed-window rate limiter middleware.
 */
function createRateLimiter({
    windowMs = 60 * 1000,
    max = 120,
    maxBuckets = 5000,
    keyGenerator = (req) => getClientIp(req),
    message = 'Quá nhiều yêu cầu từ thiết bị của bạn. Vui lòng thử lại sau.',
    errorCode = 'RATE_LIMIT_EXCEEDED',
    skip = () => process.env.NODE_ENV === 'test',
    skipSuccessfulRequests = false,
} = {}) {
    const buckets = new Map();

    const cleanupTimer = setInterval(() => {
        const now = Date.now();
        for (const [key, entry] of buckets.entries()) {
            if (now >= entry.resetAt) {
                buckets.delete(key);
            }
        }
    }, Math.max(windowMs, 60 * 1000));

    if (typeof cleanupTimer.unref === 'function') {
        cleanupTimer.unref();
    }

    const middleware = (req, res, next) => {
        if (typeof skip === 'function' && skip(req)) {
            return next();
        }

        const now = Date.now();
        const key = String(keyGenerator(req) || 'unknown');
        let entry = buckets.get(key);

        if (entry && now >= entry.resetAt) {
            buckets.delete(key);
            entry = undefined;
        }

        if (!entry) {
            if (buckets.size >= maxBuckets) {
                for (const [existingKey, existingEntry] of buckets.entries()) {
                    if (now >= existingEntry.resetAt) {
                        buckets.delete(existingKey);
                    }
                }
            }

            if (buckets.size >= maxBuckets) {
                for (const [existingKey, existingEntry] of buckets.entries()) {
                    if (existingEntry.count <= max) {
                        buckets.delete(existingKey);
                        break;
                    }
                }
            }

            if (buckets.size >= maxBuckets) {
                const retryAfterSec = Math.max(1, Math.ceil(windowMs / 1000));
                res.setHeader('Retry-After', String(retryAfterSec));
                return res.status(429).json({
                    success: false,
                    error: errorCode,
                    message,
                    retryAfterSeconds: retryAfterSec,
                });
            }

            entry = {
                count: 0,
                resetAt: now + windowMs,
            };
        } else {
            // Refresh insertion order for LRU eviction of unblocked entries
            buckets.delete(key);
        }

        entry.count += 1;
        buckets.set(key, entry);

        const remaining = Math.max(0, max - entry.count);
        const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));

        res.setHeader('X-RateLimit-Limit', String(max));
        res.setHeader('X-RateLimit-Remaining', String(remaining));
        res.setHeader('X-RateLimit-Reset', String(Math.ceil(entry.resetAt / 1000)));

        if (entry.count > max) {
            res.setHeader('Retry-After', String(retryAfterSec));
            return res.status(429).json({
                success: false,
                error: errorCode,
                message,
                retryAfterSeconds: retryAfterSec,
            });
        }

        if (skipSuccessfulRequests && typeof res.on === 'function') {
            res.on('finish', () => {
                if (res.statusCode < 400 && entry.count > 0) {
                    entry.count -= 1;
                }
            });
        }

        return next();
    };

    middleware._reset = () => buckets.clear();
    return middleware;
}

const apiRateLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: parseInt(process.env.API_RATE_LIMIT_MAX, 10) || 300,
    keyGenerator: (req) => {
        const auth = typeof req.headers?.authorization === 'string' ? req.headers.authorization.trim() : '';
        if (auth.startsWith('Bearer ') && auth.length > 16) {
            return `auth:${crypto.createHash('sha256').update(auth).digest('hex').slice(0, 16)}`;
        }
        return `ip:${getClientIp(req)}`;
    },
    message: 'Bạn đang gửi quá nhiều yêu cầu. Vui lòng chậm lại trong giây lát.',
});

const loginRateLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: parseInt(process.env.LOGIN_RATE_LIMIT_MAX, 10) || 15,
    keyGenerator: (req) => {
        const ip = getClientIp(req);
        const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
        return email ? `${ip}:${email}` : ip;
    },
    message: 'Thử đăng nhập quá nhiều lần. Vui lòng thử lại sau 15 phút.',
    errorCode: 'LOGIN_RATE_LIMITED',
});

const loginIpRateLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: parseInt(process.env.LOGIN_IP_RATE_LIMIT_MAX, 10) || 60,
    keyGenerator: (req) => `ip:${getClientIp(req)}`,
    skipSuccessfulRequests: true,
    message: 'Quá nhiều lần thử đăng nhập từ địa chỉ IP của bạn. Vui lòng thử lại sau 15 phút.',
    errorCode: 'LOGIN_IP_RATE_LIMITED',
});

const aiRateLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: parseInt(process.env.AI_RATE_LIMIT_MAX, 10) || 15,
    keyGenerator: (req) => (req.user?.id ? `user:${req.user.id}` : `ip:${getClientIp(req)}`),
    message: 'Bạn đã gửi quá nhiều yêu cầu AI trong 1 phút. Vui lòng chờ giây lát.',
    errorCode: 'AI_RATE_LIMITED',
});

module.exports = {
    securityHeaders,
    getClientIp,
    createRateLimiter,
    apiRateLimiter,
    loginRateLimiter,
    loginIpRateLimiter,
    aiRateLimiter,
};

