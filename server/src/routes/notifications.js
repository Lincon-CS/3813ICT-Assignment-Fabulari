const express = require('express');
const { authenticate } = require('../middleware/auth');
const { incomingFilter } = require('../services/requests');
const { publicRequest } = require('../lib/serialize');

const NO_ID = { projection: { _id: 0 } };

/**
 * Inbox notifications. Mounted at /api/notifications.
 */
module.exports = function notificationRoutes(ctx) {
  const router = express.Router();
  router.use(authenticate(ctx));

  /** Count of requests waiting on this user's review. */
  async function pendingIncoming(user) {
    const filter = await incomingFilter(ctx, user);
    return filter ? ctx.cols.requests.countDocuments({ ...filter, status: 'pending' }) : 0;
  }

  // GET /api/notifications/summary - numbers for the bell badge
  router.get('/summary', async (req, res) => {
    const unread = await ctx.cols.notifications.countDocuments({ userEmail: req.user.email, read: false });
    res.json({ unread, pendingIncoming: await pendingIncoming(req.user) });
  });

  // GET /api/notifications?kind=all|incoming|outgoing|system&page=&limit=
  router.get('/', async (req, res) => {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const filter = { userEmail: req.user.email };
    if (['incoming', 'outgoing', 'system'].includes(req.query.kind)) filter.kind = req.query.kind;
    const total = await ctx.cols.notifications.countDocuments(filter);
    const docs = await ctx.cols.notifications
      .find(filter, NO_ID)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray();
    // Attach the live request (so the inbox can show Approve/Deny only while pending).
    const requestIds = docs.map((d) => d.requestId).filter(Boolean);
    const requests = requestIds.length ? await ctx.cols.requests.find({ id: { $in: requestIds } }, NO_ID).toArray() : [];
    const items = docs.map((d) => ({
      id: d.id,
      kind: d.kind,
      title: d.title,
      body: d.body,
      read: d.read,
      createdAt: d.createdAt,
      request: publicRequestOrNull(requests.find((r) => r.id === d.requestId)),
    }));
    const unread = await ctx.cols.notifications.countDocuments({ userEmail: req.user.email, read: false });
    res.json({ items, total, page, limit, unread, pendingIncoming: await pendingIncoming(req.user) });
  });

  // POST /api/notifications/read-all - mark everything as read
  router.post('/read-all', async (req, res) => {
    await ctx.cols.notifications.updateMany({ userEmail: req.user.email, read: false }, { $set: { read: true } });
    res.json({ message: 'All notifications marked as read.' });
  });

  // POST /api/notifications/:id/read - mark a single notification as read
  router.post('/:id/read', async (req, res) => {
    await ctx.cols.notifications.updateOne({ id: req.params.id, userEmail: req.user.email }, { $set: { read: true } });
    res.json({ message: 'Marked as read.' });
  });

  return router;
};

/** publicRequest that tolerates a missing request. */
function publicRequestOrNull(r) {
  return r ? publicRequest(r) : null;
}
