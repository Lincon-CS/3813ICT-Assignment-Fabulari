const { HttpError } = require('./errors');

/**
 * Tiny in-memory limiter for repeated failed attempts (e.g. wrong passwords).
 * After `max` failures within `windowMs` the key is locked until the window ends.
 */
function createLimiter({ max = 5, windowMs = 15 * 60 * 1000 } = {}) {
  const attempts = new Map(); // key -> { count, resetAt }
  return {
    /** Throw 429 if the key is currently locked out. */
    check(key) {
      const entry = attempts.get(key);
      if (!entry) return;
      if (entry.resetAt <= Date.now()) return attempts.delete(key);
      if (entry.count >= max) {
        const mins = Math.ceil((entry.resetAt - Date.now()) / 60000);
        throw new HttpError(429, `Too many failed attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`);
      }
    },
    /** Record a failed attempt. */
    fail(key) {
      const entry = attempts.get(key);
      if (!entry || entry.resetAt <= Date.now()) attempts.set(key, { count: 1, resetAt: Date.now() + windowMs });
      else entry.count += 1;
    },
    /** Clear the counter after a success. */
    reset(key) {
      attempts.delete(key);
    },
  };
}

module.exports = { createLimiter };
