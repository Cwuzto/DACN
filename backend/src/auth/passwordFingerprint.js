const crypto = require('crypto');

/**
 * Compute a short HMAC-SHA256 fingerprint of a user's passwordHash
 * so JWTs and WebSocket tickets can be invalidated on password change without DB schema changes.
 * @param {string|null|undefined} passwordHash
 * @returns {string|null}
 */
function computePasswordFingerprint(passwordHash) {
    if (!passwordHash || !process.env.JWT_SECRET) return null;
    return crypto
        .createHmac('sha256', process.env.JWT_SECRET)
        .update(String(passwordHash))
        .digest('hex')
        .slice(0, 16);
}

module.exports = {
    computePasswordFingerprint,
};

