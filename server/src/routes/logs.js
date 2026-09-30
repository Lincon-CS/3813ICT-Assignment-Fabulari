const express = require('express');
const { authenticate, requireSuperAdmin } = require('../middleware/auth');

const NO_ID = { projection: { _id: 0 } };

/**
 * Super Admin activity log. Mounted at /api/logs.
 */
module.exports = function logRoutes(ctx) {
  const router = express.Router();
  router.use(authenticate(ctx), requireSuperAdmin);

  // GET /api/logs?category=all|safety|user|group|system&page=&limit=
  router.get('/', async (req, res) => {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const filter = ['safety', 'user', 'group', 'system'].includes(req.query.category) ? { category: req.query.category } : {};
    const total = await ctx.cols.logs.countDocuments(filter);
    const items = await ctx.cols.logs
      .find(filter, NO_ID)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray();
    res.json({ items, total, page, limit });
  });

  return router;
};
