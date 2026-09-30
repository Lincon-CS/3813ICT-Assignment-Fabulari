const express = require('express');
const { HttpError } = require('../lib/errors');
const { escapeRegex, newId, isDuplicateKey } = require('../lib/ids');
const v = require('../lib/validate');
const { publicGroup, publicChannel, memberUser, publicRequest } = require('../lib/serialize');
const { logActivity, notify, notifyGroupAdmins } = require('../services/activity');
const svc = require('../services/groups');
const { authenticate, requireSuperAdmin, forbidSuperAdmin } = require('../middleware/auth');

const NO_ID = { projection: { _id: 0 } };
const { MAX_CHANNELS_PER_GROUP } = svc;

/**
 * Group (community) routes: discovery, joining, settings, members, bans,
 * admin succession and rooms (channels). Mounted at /api/groups.
 */
module.exports = function groupRoutes(ctx) {
  const router = express.Router();
  router.use(authenticate(ctx));

  /** Attach the viewer's relationship (member / admin / pending) to a list of groups. */
  async function decorate(groups, user) {
    const ids = groups.map((g) => g.id);
    const memberships = ids.length ? await ctx.cols.memberships.find({ email: user.email, groupId: { $in: ids } }).toArray() : [];
    const pending = ids.length
      ? await ctx.cols.requests.find({ type: 'group_join', senderEmail: user.email, status: 'pending', groupId: { $in: ids } }).toArray()
      : [];
    return groups.map((g) => {
      const m = memberships.find((x) => x.groupId === g.id);
      return publicGroup(g, {
        isMember: Boolean(m),
        isAdmin: m ? m.role === 'admin' : false,
        hasPendingRequest: pending.some((p) => p.groupId === g.id),
        ageEligible: user.age >= g.ageLimit,
      });
    });
  }

  // GET /api/groups?scope=all|mine|recommended&q=&page=&limit=
  router.get('/', async (req, res) => {
    const scope = ['all', 'mine', 'recommended'].includes(req.query.scope) ? req.query.scope : 'all';
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(30, Math.max(1, parseInt(req.query.limit, 10) || 12));
    const q = String(req.query.q || '').trim();
    const filter = {};
    if (q) {
      const rx = { $regex: escapeRegex(q), $options: 'i' };
      filter.$or = [{ title: rx }, { description: rx }];
    }
    const mine = await ctx.cols.memberships.find({ email: req.user.email }).toArray();
    const myIds = mine.map((m) => m.groupId);
    let sort = { createdAt: -1 };
    if (scope === 'mine') filter.id = { $in: myIds };
    if (scope === 'recommended') {
      // Groups you are not in, that you are old enough for, most popular first.
      filter.id = { $nin: myIds };
      filter.ageLimit = { $lte: req.user.age };
      sort = { memberCount: -1 };
    }
    const total = await ctx.cols.groups.countDocuments(filter);
    const docs = await ctx.cols.groups
      .find(filter, NO_ID)
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray();
    res.json({ items: await decorate(docs, req.user), total, page, limit });
  });

  // POST /api/groups - Super Admin creates a group directly and assigns its admin
  router.post('/', requireSuperAdmin, async (req, res) => {
    const b = req.body || {};
    const errors = v.collect({
      title: v.groupTitleError(b.title),
      description: v.groupDescriptionError(b.description),
      ageLimit: v.ageLimitError(b.ageLimit),
      accent: v.accentError(b.accent || 'sky'),
      adminEmail: v.emailError(b.adminEmail),
    });
    if (errors) throw new HttpError(400, 'Please fix the highlighted fields.', errors);
    const admin = await ctx.cols.users.findOne({ email: b.adminEmail.trim().toLowerCase() }, NO_ID);
    if (!admin || admin.role === 'super_admin') {
      throw new HttpError(400, 'Pick an existing standard user as the group admin.', { adminEmail: 'No standard user with that email.' });
    }
    const group = await svc.createGroup(ctx, { ...b, accent: b.accent || 'sky', ownerEmail: admin.email });
    await logActivity(ctx, 'group', `New group '${group.title}' was created by Super Admin ${req.user.firstName} for ${admin.firstName} ${admin.lastName}.`, req.user.email);
    await notify(ctx, admin.email, { kind: 'system', title: `You are now the admin of '${group.title}'`, groupId: group.id });
    res.status(201).json({ group: publicGroup(group, { isMember: true, isAdmin: true }) });
  });

  // GET /api/groups/:id - one group with its rooms (members and Super Admin only)
  router.get('/:id', async (req, res) => {
    const group = await svc.getGroup(ctx, req.params.id);
    const m = await svc.getMembership(ctx, group.id, req.user.email);
    if (!m && req.user.role !== 'super_admin') throw new HttpError(403, 'Join this community to see its rooms.');
    const channels = await ctx.cols.channels.find({ groupId: group.id }, NO_ID).sort({ createdAt: 1 }).toArray();
    res.json({
      group: publicGroup(group, { isMember: Boolean(m), isAdmin: m?.role === 'admin', ageEligible: req.user.age >= group.ageLimit }),
      channels: channels.map(publicChannel),
    });
  });

  // PUT /api/groups/:id - group admin edits title, description, age gate, accent
  router.put('/:id', async (req, res) => {
    const group = await svc.getGroup(ctx, req.params.id);
    await svc.assertGroupAdmin(ctx, group.id, req.user);
    const b = req.body || {};
    const updates = {};
    const checks = {};
    if (b.title !== undefined) {
      checks.title = v.groupTitleError(b.title);
      updates.title = String(b.title).trim();
      updates.titleLower = updates.title.toLowerCase();
    }
    if (b.description !== undefined) {
      checks.description = v.groupDescriptionError(b.description);
      updates.description = String(b.description).trim();
    }
    if (b.ageLimit !== undefined) {
      checks.ageLimit = v.ageLimitError(b.ageLimit);
      updates.ageLimit = Number(b.ageLimit);
    }
    if (b.accent !== undefined) {
      checks.accent = v.accentError(b.accent);
      updates.accent = b.accent;
    }
    const errors = v.collect(checks);
    if (errors) throw new HttpError(400, 'Please fix the highlighted fields.', errors);
    if (!Object.keys(updates).length) throw new HttpError(400, 'Nothing to update.');
    try {
      await ctx.cols.groups.updateOne({ id: group.id }, { $set: updates });
    } catch (err) {
      if (isDuplicateKey(err)) throw new HttpError(409, 'A community with that title already exists.', { title: 'Title already in use.' });
      throw err;
    }
    const fresh = await svc.getGroup(ctx, group.id);
    await logActivity(ctx, 'group', `Group admin ${req.user.firstName} updated the settings of '${fresh.title}'.`, req.user.email);
    ctx.realtime.emitToGroup(group.id, 'group:updated', { groupId: group.id });
    res.json({ group: publicGroup(fresh, { isMember: true, isAdmin: true }) });
  });

  // DELETE /api/groups/:id - Super Admin deletes a group and all its data
  router.delete('/:id', requireSuperAdmin, async (req, res) => {
    const group = await svc.getGroup(ctx, req.params.id);
    await svc.deleteGroupCascade(ctx, group.id);
    await logActivity(ctx, 'group', `Super Admin ${req.user.firstName} deleted the group '${group.title}'.`, req.user.email);
    res.json({ message: `'${group.title}' was deleted.` });
  });

  // GET /api/groups/:id/members?page=&limit= - member directory (emails visible to admins only)
  router.get('/:id/members', async (req, res) => {
    const group = await svc.getGroup(ctx, req.params.id);
    const me = await svc.assertMember(ctx, group.id, req.user);
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const total = await ctx.cols.memberships.countDocuments({ groupId: group.id });
    const memberships = await ctx.cols.memberships
      .find({ groupId: group.id }, NO_ID)
      .sort({ joinedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray();
    const users = await ctx.cols.users.find({ email: { $in: memberships.map((m) => m.email) } }, { projection: { _id: 0, avatar: 0, passwordHash: 0 } }).toArray();
    const items = memberships
      .map((m) => {
        const u = users.find((x) => x.email === m.email);
        if (!u) return null;
        const out = memberUser(u, m);
        if (me.role === 'admin') out.email = u.email; // only admins see emails
        return out;
      })
      .filter(Boolean);
    res.json({ items, total, page, limit });
  });

  // POST /api/groups/:id/join - ask to join (creates a request for the group admins)
  router.post('/:id/join', forbidSuperAdmin, async (req, res) => {
    const group = await svc.getGroup(ctx, req.params.id);
    if (await ctx.cols.bans.findOne({ groupId: group.id, email: req.user.email })) {
      throw new HttpError(403, 'You have been banned from this community.');
    }
    if (await svc.getMembership(ctx, group.id, req.user.email)) throw new HttpError(409, 'You are already a member.');
    if (req.user.age < group.ageLimit) throw new HttpError(403, `This community is for ages ${group.ageLimit}+.`);
    const existing = await ctx.cols.requests.findOne({ type: 'group_join', groupId: group.id, senderEmail: req.user.email, status: 'pending' });
    if (existing) throw new HttpError(409, 'Your request is already waiting for approval.');
    const message = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 250) : '';
    const request = {
      id: newId(),
      type: 'group_join',
      status: 'pending',
      senderEmail: req.user.email,
      senderId: req.user.id,
      senderName: `${req.user.firstName} ${req.user.lastName}`,
      groupId: group.id,
      groupTitle: group.title,
      message,
      createdAt: new Date(),
    };
    await ctx.cols.requests.insertOne(request);
    await notifyGroupAdmins(ctx, group.id, {
      kind: 'incoming',
      title: `${request.senderName} requested to join '${group.title}'`,
      body: message,
      requestId: request.id,
      groupId: group.id,
    });
    res.status(201).json({ request: publicRequest(request) });
  });

  // POST /api/groups/:id/leave - leave a group (last admin must appoint a successor first)
  router.post('/:id/leave', async (req, res) => {
    const group = await svc.getGroup(ctx, req.params.id);
    const m = await svc.assertMember(ctx, group.id, req.user);
    if (m.role === 'admin' && (await svc.countAdmins(ctx, group.id)) <= 1) {
      throw new HttpError(409, 'You are the only admin. Appoint another admin before leaving.');
    }
    await svc.removeMember(ctx, group.id, req.user.email);
    await logActivity(ctx, 'group', `${req.user.firstName} ${req.user.lastName} left the group '${group.title}'.`, req.user.email);
    res.json({ message: `You left '${group.title}'.` });
  });

  // POST /api/groups/:id/admins {email} - promote a member to group admin
  router.post('/:id/admins', async (req, res) => {
    const group = await svc.getGroup(ctx, req.params.id);
    await svc.assertGroupAdmin(ctx, group.id, req.user);
    const email = String(req.body?.email || '').toLowerCase();
    const target = await svc.getMembership(ctx, group.id, email);
    if (!target) throw new HttpError(404, 'That person is not a member of this group.');
    if (target.role === 'admin') throw new HttpError(409, 'That person is already an admin.');
    await ctx.cols.memberships.updateOne({ groupId: group.id, email }, { $set: { role: 'admin' } });
    await logActivity(ctx, 'group', `${email} was appointed admin of '${group.title}' by ${req.user.firstName} ${req.user.lastName}.`, req.user.email);
    await notify(ctx, email, { kind: 'system', title: `You are now an admin of '${group.title}'`, groupId: group.id });
    res.json({ message: 'Admin appointed.' });
  });

  // DELETE /api/groups/:id/admins/:email - demote an admin (never the last one)
  router.delete('/:id/admins/:email', async (req, res) => {
    const group = await svc.getGroup(ctx, req.params.id);
    await svc.assertGroupAdmin(ctx, group.id, req.user);
    const email = decodeURIComponent(req.params.email).toLowerCase();
    const target = await svc.getMembership(ctx, group.id, email);
    if (!target || target.role !== 'admin') throw new HttpError(404, 'That person is not an admin of this group.');
    if ((await svc.countAdmins(ctx, group.id)) <= 1) {
      throw new HttpError(409, 'A group needs at least one admin. Appoint another admin first.');
    }
    await ctx.cols.memberships.updateOne({ groupId: group.id, email }, { $set: { role: 'member' } });
    await logActivity(ctx, 'group', `${email} is no longer an admin of '${group.title}'.`, req.user.email);
    res.json({ message: 'Admin rights removed.' });
  });

  // POST /api/groups/:id/ban {email, reason} - ban a member from this group
  router.post('/:id/ban', async (req, res) => {
    const group = await svc.getGroup(ctx, req.params.id);
    await svc.assertGroupAdmin(ctx, group.id, req.user);
    const email = String(req.body?.email || '').toLowerCase();
    const reasonErr = req.body?.reason ? v.reasonError(req.body.reason, { min: 3, label: 'Reason' }) : null;
    if (reasonErr) throw new HttpError(400, reasonErr, { reason: reasonErr });
    if (email === req.user.email) throw new HttpError(400, 'You cannot ban yourself.');
    const target = await svc.getMembership(ctx, group.id, email);
    if (!target) throw new HttpError(404, 'That person is not a member of this group.');
    if (target.role === 'admin') throw new HttpError(400, 'Remove admin rights before banning this person.');
    await svc.banMember(ctx, group, email, req.body?.reason || '', req.user);
    res.json({ message: 'Member banned.' });
  });

  // GET /api/groups/:id/bans - list banned users (admin)
  router.get('/:id/bans', async (req, res) => {
    const group = await svc.getGroup(ctx, req.params.id);
    await svc.assertGroupAdmin(ctx, group.id, req.user);
    const bans = await ctx.cols.bans.find({ groupId: group.id }, NO_ID).sort({ createdAt: -1 }).toArray();
    res.json({ items: bans.map((b) => ({ email: b.email, reason: b.reason, createdAt: b.createdAt })) });
  });

  // DELETE /api/groups/:id/bans/:email - lift a ban (admin)
  router.delete('/:id/bans/:email', async (req, res) => {
    const group = await svc.getGroup(ctx, req.params.id);
    await svc.assertGroupAdmin(ctx, group.id, req.user);
    const email = decodeURIComponent(req.params.email).toLowerCase();
    const r = await ctx.cols.bans.deleteOne({ groupId: group.id, email });
    if (!r.deletedCount) throw new HttpError(404, 'That person is not banned.');
    await logActivity(ctx, 'safety', `${email} was unbanned from '${group.title}'.`, req.user.email);
    res.json({ message: 'Ban lifted.' });
  });

  // POST /api/groups/:id/room-requests {name, description?} - a member asks the group admins for a new room
  router.post('/:id/room-requests', async (req, res) => {
    const group = await svc.getGroup(ctx, req.params.id);
    const me = await svc.assertMember(ctx, group.id, req.user);
    if (me.role === 'admin') throw new HttpError(400, 'You are an admin here - add the room directly in community settings.');
    const name = v.normalizeChannelName(req.body?.name);
    const nameErr = v.channelNameError(name);
    if (nameErr) throw new HttpError(400, nameErr, { name: nameErr });
    const existing = await ctx.cols.channels.find({ groupId: group.id }).toArray();
    if (existing.some((c) => c.name === name)) throw new HttpError(409, 'A room with that name already exists.', { name: 'Name already in use.' });
    if (existing.length >= MAX_CHANNELS_PER_GROUP) throw new HttpError(400, `A community can have up to ${MAX_CHANNELS_PER_GROUP} rooms.`);
    if (await ctx.cols.requests.findOne({ type: 'room_create', groupId: group.id, roomName: name, status: 'pending' })) {
      throw new HttpError(409, 'A request for that room is already waiting for an admin.', { name: 'Already requested.' });
    }
    const request = {
      id: newId(),
      type: 'room_create',
      status: 'pending',
      senderEmail: req.user.email,
      senderId: req.user.id,
      senderName: `${req.user.firstName} ${req.user.lastName}`,
      groupId: group.id,
      groupTitle: group.title,
      roomName: name,
      roomDescription: String(req.body?.description || '').trim().slice(0, 120),
      message: '',
      createdAt: new Date(),
    };
    await ctx.cols.requests.insertOne(request);
    await notifyGroupAdmins(ctx, group.id, {
      kind: 'incoming',
      title: `${request.senderName} asked for a new room #${name} in '${group.title}'`,
      body: request.roomDescription,
      requestId: request.id,
      groupId: group.id,
    });
    res.status(201).json({ request: publicRequest(request) });
  });

  // POST /api/groups/:id/ban-requests {targetId, reason} - a member asks the group admins to ban someone
  router.post('/:id/ban-requests', async (req, res) => {
    const group = await svc.getGroup(ctx, req.params.id);
    await svc.assertMember(ctx, group.id, req.user);
    const reasonErr = v.reasonError(req.body?.reason, { min: 5, label: 'Reason' });
    if (reasonErr) throw new HttpError(400, reasonErr, { reason: reasonErr });
    const target = await ctx.cols.users.findOne({ id: String(req.body?.targetId || '') }, NO_ID);
    if (target && target.id === req.user.id) throw new HttpError(400, 'You cannot report yourself.');
    const targetMembership = target ? await svc.getMembership(ctx, group.id, target.email) : null;
    if (!targetMembership) throw new HttpError(404, 'That person is not a member of this group.');
    if (targetMembership.role === 'admin') throw new HttpError(400, 'Group admins cannot be reported here.');
    if (await ctx.cols.requests.findOne({ type: 'user_ban', groupId: group.id, targetEmail: target.email, status: 'pending' })) {
      throw new HttpError(409, 'A ban request about this person is already waiting for an admin.');
    }
    const request = {
      id: newId(),
      type: 'user_ban',
      status: 'pending',
      senderEmail: req.user.email,
      senderId: req.user.id,
      senderName: `${req.user.firstName} ${req.user.lastName}`,
      groupId: group.id,
      groupTitle: group.title,
      targetEmail: target.email,
      targetName: `${target.firstName} ${target.lastName}`,
      reason: req.body.reason.trim(),
      message: '',
      createdAt: new Date(),
    };
    await ctx.cols.requests.insertOne(request);
    await notifyGroupAdmins(ctx, group.id, {
      kind: 'incoming',
      title: `${request.senderName} asked to ban ${request.targetName} from '${group.title}'`,
      body: request.reason,
      requestId: request.id,
      groupId: group.id,
    });
    res.status(201).json({ request: publicRequest(request) });
  });

  // GET /api/groups/:id/channels - rooms in a group (members)
  router.get('/:id/channels', async (req, res) => {
    const group = await svc.getGroup(ctx, req.params.id);
    await svc.assertMember(ctx, group.id, req.user);
    const channels = await ctx.cols.channels.find({ groupId: group.id }, NO_ID).sort({ createdAt: 1 }).toArray();
    res.json({ items: channels.map(publicChannel) });
  });

  // POST /api/groups/:id/channels {name, description} - group admin creates a room
  router.post('/:id/channels', async (req, res) => {
    const group = await svc.getGroup(ctx, req.params.id);
    await svc.assertGroupAdmin(ctx, group.id, req.user);
    const name = v.normalizeChannelName(req.body?.name);
    const nameErr = v.channelNameError(name);
    if (nameErr) throw new HttpError(400, nameErr, { name: nameErr });
    const description = String(req.body?.description || '').trim().slice(0, 120);
    const existing = await ctx.cols.channels.find({ groupId: group.id }).toArray();
    if (existing.some((c) => c.name === name)) throw new HttpError(409, 'A room with that name already exists.', { name: 'Name already in use.' });
    if (existing.length >= MAX_CHANNELS_PER_GROUP) throw new HttpError(400, `A community can have up to ${MAX_CHANNELS_PER_GROUP} rooms.`);
    const channel = await svc.createChannel(ctx, group.id, name, description);
    await logActivity(ctx, 'group', `Room #${name} was created in '${group.title}' by ${req.user.firstName} ${req.user.lastName}.`, req.user.email);
    ctx.realtime.emitToGroup(group.id, 'channel:created', { channel: publicChannel(channel) });
    res.status(201).json({ channel: publicChannel(channel) });
  });

  // DELETE /api/groups/:id/channels/:channelId - group admin removes a room
  router.delete('/:id/channels/:channelId', async (req, res) => {
    const group = await svc.getGroup(ctx, req.params.id);
    await svc.assertGroupAdmin(ctx, group.id, req.user);
    const channels = await ctx.cols.channels.find({ groupId: group.id }).toArray();
    const channel = channels.find((c) => c.id === req.params.channelId);
    if (!channel) throw new HttpError(404, 'That room no longer exists.');
    if (channels.length <= 1) throw new HttpError(409, 'A community needs at least one room.');
    await ctx.cols.messages.deleteMany({ channelId: channel.id });
    await ctx.cols.channels.deleteOne({ id: channel.id });
    await logActivity(ctx, 'group', `Room #${channel.name} was removed from '${group.title}' by ${req.user.firstName} ${req.user.lastName}.`, req.user.email);
    ctx.realtime.emitToGroup(group.id, 'channel:deleted', { groupId: group.id, channelId: channel.id });
    res.json({ message: 'Room removed.' });
  });

  return router;
};
