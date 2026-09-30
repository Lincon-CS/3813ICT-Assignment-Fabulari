const express = require('express');
const cors = require('cors');
const { errorHandler, HttpError } = require('./lib/errors');
const { noopRealtime } = require('./services/realtime');

/**
 * Build the Express application. Everything the app needs (database
 * collections, realtime facade, config) is passed in via `ctx`, which lets the
 * automated tests run the real routes against an in-memory database.
 *
 * @param {{cols: object, config: object, realtime?: object}} ctx
 * @returns {import('express').Express}
 */
function createApp(ctx) {
  ctx.realtime = ctx.realtime || noopRealtime;
  const app = express();
  app.set('trust proxy', false);
  app.use(cors({ origin: ctx.config.CLIENT_ORIGIN }));
  // 6MB limit: a 2MB image becomes ~2.7MB once base64 encoded.
  app.use(express.json({ limit: '6mb' }));

  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  app.use('/api/auth', require('./routes/auth')(ctx));
  app.use('/api', require('./routes/users')(ctx));
  app.use('/api/groups', require('./routes/groups')(ctx));
  app.use('/api/channels', require('./routes/channels')(ctx));
  app.use('/api/requests', require('./routes/requests')(ctx));
  app.use('/api/notifications', require('./routes/notifications')(ctx));
  app.use('/api/logs', require('./routes/logs')(ctx));

  // Unknown API route -> JSON 404 (instead of Express' default HTML page)
  app.use('/api', () => {
    throw new HttpError(404, 'That API endpoint does not exist.');
  });
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
