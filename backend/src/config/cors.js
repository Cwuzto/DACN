/**
 * Shared CORS & Origin verification for both Express HTTP and WebSocket (`ws`) servers.
 * Reads allowed frontend origins from `CORS_ORIGIN` (comma-separated).
 */

const LOCALHOST_ORIGIN_REGEX = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

function normalizeOrigin(origin) {
    if (typeof origin !== 'string') return '';
    return origin.trim().replace(/\/+$/, '');
}

function parseConfiguredOrigins(rawOrigins = process.env.CORS_ORIGIN) {
    if (!rawOrigins || typeof rawOrigins !== 'string') return [];
    return rawOrigins
        .split(',')
        .map((item) => normalizeOrigin(item))
        .filter(Boolean);
}

function matchWildcardOrigin(origin, pattern) {
    if (!pattern.includes('*')) {
        return origin.toLowerCase() === pattern.toLowerCase();
    }
    const escaped = pattern
        .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '[^./]+');
    const regex = new RegExp(`^${escaped}$`, 'i');
    return regex.test(origin);
}

function isOriginAllowed(origin, options = {}) {
    const nodeEnv = options.nodeEnv !== undefined ? options.nodeEnv : process.env.NODE_ENV;
    if (!origin) {
        if (options.requireOrigin && nodeEnv === 'production') {
            return false;
        }
        return true;
    }

    const normalized = normalizeOrigin(origin);
    if (!normalized) return false;

    const configuredOrigins = parseConfiguredOrigins(options.corsOrigin);
    if (configuredOrigins.some((pattern) => matchWildcardOrigin(normalized, pattern))) {
        return true;
    }

    if (nodeEnv !== 'production' && LOCALHOST_ORIGIN_REGEX.test(normalized)) {
        return true;
    }

    return false;
}

const expressCorsOptions = {
    origin: (origin, callback) => {
        if (isOriginAllowed(origin)) {
            return callback(null, true);
        }
        console.warn(`[CORS] Blocked HTTP origin: "${origin || '(empty)'}"`);
        const err = new Error(`Not allowed by CORS: ${origin || 'unknown origin'}`);
        err.statusCode = 403;
        return callback(err);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Idempotency-Key'],
};

function verifyWebSocketOrigin(info, callback) {
    const origin = info?.origin || info?.req?.headers?.origin;
    if (isOriginAllowed(origin, { requireOrigin: true })) {
        return callback(true);
    }
    console.warn(`[CORS] Blocked WebSocket origin: "${origin || '(empty)'}"`);
    return callback(false, 403, 'Origin not allowed by WebSocket CORS policy');
}

module.exports = {
    normalizeOrigin,
    parseConfiguredOrigins,
    isOriginAllowed,
    expressCorsOptions,
    verifyWebSocketOrigin,
};

