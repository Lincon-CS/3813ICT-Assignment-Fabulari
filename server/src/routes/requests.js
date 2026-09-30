const express = require('express');
const { HttpError } = require('../lib/errors');
const { newId } = require('../lib/ids');
const v = require('../lib/validate');
const { publicRequest } = require('../lib/serialize');
const { notifySuperAdmins } = require('../services/activity');
const svc = require('../services/groups');
const { incomingFilter, resolveRequest } = require('../services/requests');
const { authenticate, forbidSuperAdmin } = require('../middleware/auth');

const NO_ID = { projection: { _id: 0 } };

/**
 * Internal request queue (separate from chat): group creation, user deletion
 * reports and the approve/deny workflow. Join requests are created through
 * POST /api/groups/:id/join. Mounted at /api/requests.
 */
module.exports = function requestRoutes(ctx) {
  const router = express.Router();
  router.use(authenticate(ctx));

  // GET /api/requests?box=incoming|outgoing&status=&groupId=&page=&limit=
  router.get('/', async (req, res) => {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    let filter;
    if (req.query.box === 'outgoing') {
      filter = { senderEmail: req.user.email };
    } else {
      filter = await incomingFilter(ctx, req.user);
      if (!filter) return res.json({ items: [], total: 0, page, limit });
      if (req.query.groupId) {
        if (filter.groupId) filter.groupId = { $in: filter.groupId.$in.filter((id) => id === req.query.groupId) };
        else filter.groupId = String(req.query.groupId);
      }
    }
    if (['pending', 'approved', 'denied'].includes(req.query.status)) filter.status = req.query.status;
    const total = await ctx.cols.requests.countDocuments(filter);
    const docs = await ctx.cols.requests
      .find(filter, NO_ID)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray();
    res.json({ items: docs.map(publicRequest), total, page, limit });
  });

  // POST /api/requests/group-create - ask the Super Admin to create a new group
  router.post('/group-create', forbidSuperAdmin, async (req, res) => {
    const b = req.body || {};
    const errors = v.collect({
      title: v.groupTitleError(b.title),
      description: v.groupDescriptionError(b.description),
      ageLimit: v.ageLimitError(b.ageLimit),
      accent: v.accentError(b.accent || 'sky'),
    });
    if (errors) throw new HttpError(400, 'Please fix the highlighted fields.', errors);
    const titleLower = b.title.trim().toLowerCase();
    if (await ctx.cols.groups.findOne({ titleLower })) {
      throw new HttpError(409, 'A community with that title already exists.', { title: 'Title already in use.' });
    }
    const pendingMine = await ctx.cols.requests.find({ type: 'group_create', senderEmail: req.user.email, status: 'pending' }).toArray();
    if (pendingMine.length >= 3) throw new HttpError(409, 'You already have 3 group requests waiting for review.');
    if (pendingMine.some((r) => r.groupTitle.toLowerCase() === titleLower)) {
      throw new HttpError(409, 'You already asked for a group with that title.', { title: 'Already requested.' });
    }
    const request = {
      id: newId(),
      type: 'group_create',
      status: 'pending',
      senderEmail: req.user.email,
      senderId: req.user.id,
      senderName: `${req.user.firstName} ${req.user.lastName}`,
      groupTitle: b.title.trim(),
      groupDescription: b.description.trim(),
      ageLimit: Number(b.ageLimit),
      accent: b.accent || 'sky',
      message: '',
      createdAt: new Date(),
    };
    await ctx.cols.requests.insertOne(request);
    await notifySuperAdmins(ctx, {
      kind: 'incoming',
      title: `${request.senderName} applied to create '${request.groupTitle}'`,
      body: request.groupDescription,
      requestId: request.id,
    });
    res.status(201).json({ request: publicRequest(request) });
  });

  // POST /api/requests/user-delete - a group admin escalates a user to the Super Admin
  router.post('/user-delete', async (req, res) => {
    const b = req.body || {};
    const email = String(b.targetEmail || '').trim().toLowerCase();
    const errors = v.collect({
      targetEmail: v.emailError(email),
      reason: v.reasonError(b.reason, { min: 5, label: 'Reason' }),
    });
    if (errors) throw new HttpError(400, 'Please fix the highlighted fields.', errors);
    const group = await svc.getGroup(ctx, b.groupId);
    await svc.assertGroupAdmin(ctx, group.id, req.user);
    if (email === req.user.email) throw new HttpError(400, 'You cannot report yourself.', { targetEmail: 'Choose someone else.' });
    const target = await ctx.cols.users.findOne({ email }, NO_ID);
    if (!target || target.role === 'super_admin' || !(await svc.getMembership(ctx, group.id, email))) {
      throw new HttpError(404, 'No member of this group has that email.', { targetEmail: 'Not a member of this group.' });
    }
    if (await ctx.cols.requests.findOne({ type: 'user_delete', targetEmail: email, status: 'pending' })) {
      throw new HttpError(409, 'A report about this user is already waiting for review.');
    }
    const request = {
      id: newId(),
      type: 'user_delete',
      status: 'pending',
      senderEmail: req.user.email,
      senderId: req.user.id,
      senderName: `${req.user.firstName} ${req.user.lastName}`,
      groupId: group.id,
      groupTitle: group.title,
      targetEmail: email,
      targetName: `${target.firstName} ${target.lastName}`,
      reason: b.reason.trim(),
      createdAt: new Date(),
    };
    await ctx.cols.requests.insertOne(request);
    await notifySuperAdmins(ctx, {
      kind: 'incoming',
      title: `${group.title} team reported ${request.targetName}`,
      body: request.reason,
      requestId: request.id,
    });
    res.status(201).json({ request: publicRequest(request) });
  });

  // POST /api/requests/:id/resolve {decision: 'approved'|'denied', note?}
  router.post('/:id/resolve', async (req, res) => {
    const updated = await resolveRequest(ctx, req.user, req.params.id, req.body?.decision, req.body?.note || '');
    res.json({ request: publicRequest(updated) });
  });

  return router;
};
