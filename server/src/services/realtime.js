/**
 * The "realtime" object is how REST routes and services talk to Socket.IO
 * without importing it. The real implementation lives in sockets.js; this
 * no-op version is used by tests and when sockets are disabled.
 */
const noopRealtime = {
  emitToUser() {},
  emitToGroup() {},
  emitToChannel() {},
  async kickUser() {},
  disconnectUser() {},
};

module.exports = { noopRealtime };
