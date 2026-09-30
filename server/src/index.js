/**
 * Fabulari server entry point: connects to MongoDB, bootstraps the Super
 * Admin, then starts Express + Socket.IO on the same HTTP server.
 */
const http = require('http');
const { Server } = require('socket.io');
const config = require('./config');
const { connectDb } = require('./db');
const { createApp } = require('./app');
const { bootstrapSuperAdmin } = require('./bootstrap');
const { createRealtime, registerSocketHandlers } = require('./sockets');

async function main() {
  const { client, cols } = await connectDb(config.MONGO_URL, config.DB_NAME);
  const ctx = { cols, config };

  const created = await bootstrapSuperAdmin(ctx);
  console.log(created
    ? `Bootstrap complete. Super Admin: ${config.SUPER_ADMIN_EMAIL} / ${config.SUPER_ADMIN_PASSWORD}`
    : 'Super Admin already set up (bootstrap skipped).');
  if (config.JWT_SECRET === 'dev-only-secret-change-me') {
    console.warn('WARNING: using the default JWT_SECRET. Set JWT_SECRET in production.');
  }

  const app = createApp(ctx);
  const server = http.createServer(app);
  const io = new Server(server, {
    cors: { origin: config.CLIENT_ORIGIN },
    maxHttpBufferSize: 4 * 1024 * 1024, // allow 2MB images (base64) over sockets
  });
  ctx.realtime = createRealtime(io);
  registerSocketHandlers(io, ctx);

  server.listen(config.PORT, () => console.log(`Fabulari backend running on http://localhost:${config.PORT}`));

  // Close cleanly on Ctrl+C
  process.on('SIGINT', async () => {
    io.close();
    await client.close();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error('Failed to start server:', err.message);
  process.exit(1);
});
