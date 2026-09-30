/**
 * A minimal in-memory Socket.IO double so the real socket handlers in
 * src/sockets.js can be tested without a network or the socket.io package.
 */
class FakeSocket {
  constructor(io, token) {
    this.io = io;
    this.handshake = { auth: { token } };
    this.data = {};
    this.rooms = new Set();
    this.handlers = {};
    this.received = []; // every event this client has been sent
  }
  join(room) { this.rooms.add(room); }
  leave(room) { this.rooms.delete(room); }
  on(event, fn) { this.handlers[event] = fn; }
  emit(event, payload) { this.received.push({ event, payload }); }
  /** Broadcast to a room, excluding this socket (socket.to(room).emit). */
  to(room) { return { emit: (event, payload) => this.io.deliver(room, event, payload, this) }; }
  /** Simulate the client emitting an event; resolves with the ack payload. */
  trigger(event, payload) {
    return new Promise((resolve) => {
      const done = this.handlers[event](payload, resolve);
      if (done && typeof done.then === 'function') done.then(() => resolve(undefined));
      if (this.handlers[event].length < 2) resolve(undefined);
    });
  }
  /** Simulate closing the browser tab. */
  disconnect() { this.handlers.disconnecting?.(); this.io.sockets.delete(this); }
  eventsNamed(name) { return this.received.filter((e) => e.event === name).map((e) => e.payload); }
}

class FakeIo {
  constructor() { this.sockets = new Set(); this.middleware = null; this.connectionHandler = null; }
  use(fn) { this.middleware = fn; }
  on(event, fn) { if (event === 'connection') this.connectionHandler = fn; }
  deliver(room, event, payload, except) {
    for (const s of this.sockets) if (s !== except && s.rooms.has(room)) s.emit(event, payload);
  }
  to(room) { return { emit: (event, payload) => this.deliver(room, event, payload, null) }; }
  in(room) {
    return {
      fetchSockets: async () => [...this.sockets].filter((s) => s.rooms.has(room)),
      disconnectSockets: () => {},
    };
  }
  /** Connect a client with a token. Rejects with the middleware error if refused. */
  async connect(token) {
    const socket = new FakeSocket(this, token);
    await new Promise((resolve, reject) => this.middleware(socket, (err) => (err ? reject(err) : resolve())));
    this.sockets.add(socket);
    this.connectionHandler(socket);
    return socket;
  }
}

module.exports = { FakeIo };
