const crypto = require('crypto');

/**
 * Minimal HS256 JSON Web Token implementation using only Node's crypto module.
 * Tokens are standard JWTs, so they can be inspected with any JWT tool.
 */

/** Base64url encode a string or buffer. */
function b64(input) {
  return Buffer.from(input).toString('base64url');
}

/** Compute the HMAC-SHA256 signature for a "header.payload" string. */
function signature(data, secret) {
  return crypto.createHmac('sha256', secret).update(data).digest('base64url');
}

/**
 * Create a signed token.
 * @param {object} claims  data to embed (e.g. { sub, email })
 * @param {string} secret  signing secret
 * @param {number} ttlSeconds  lifetime in seconds
 */
function signToken(claims, secret, ttlSeconds) {
  const header = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const payload = b64(JSON.stringify({ ...claims, iat: now, exp: now + ttlSeconds }));
  return `${header}.${payload}.${signature(`${header}.${payload}`, secret)}`;
}

/**
 * Verify a token's signature and expiry.
 * @returns {object|null} the claims, or null if the token is invalid/expired
 */
function verifyToken(token, secret) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const expected = Buffer.from(signature(`${parts[0]}.${parts[1]}`, secret));
  const actual = Buffer.from(parts[2]);
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return null;
  try {
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (typeof claims.exp !== 'number' || claims.exp < Math.floor(Date.now() / 1000)) return null;
    return claims;
  } catch {
    return null;
  }
}

module.exports = { signToken, verifyToken };
