const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'your_default_jwt_secret';

/**
 * Verifies the JWT token from an Authorization header.
 * @param {string} authHeader - The 'Authorization' header value (e.g., "Bearer ...").
 * @returns {object|null} The decoded token payload if valid, otherwise null.
 */
function verifyToken(authHeader) {
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return null;
    }
    const token = authHeader.split(' ')[1];
    try {
        // Return the decoded payload
        return jwt.verify(token, JWT_SECRET);
    } catch (e) {
        console.error(`[AUTH-UTIL] Token verification failed: ${e.message}`);
        return null;
    }
}

module.exports = {
    verifyToken,
    JWT_SECRET
};