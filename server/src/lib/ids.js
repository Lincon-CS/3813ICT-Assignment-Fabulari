const crypto = require('crypto');

/** Generate a new random unique identifier (UUID v4). */
function newId() {
  return crypto.randomUUID();
}

let lastTs = 0;
/**
 * Strictly increasing timestamp used to order chat messages. Two messages sent
 * within the same millisecond still get distinct, correctly ordered values.
 */
function nextTs() {
  const now = Date.now() * 1000;
  lastTs = now > lastTs ? now : lastTs + 1;
  return lastTs;
}

/** True if a MongoDB error is a duplicate key violation (unique index). */
function isDuplicateKey(err) {
  return Boolean(err) && err.code === 11000;
}

/** Escape user input so it can be used safely inside a RegExp. */
function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

module.exports = { newId, nextTs, isDuplicateKey, escapeRegex };
