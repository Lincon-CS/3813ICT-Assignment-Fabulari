const express = require('express');
const bcrypt = require('bcryptjs');
const { HttpError } = require('../lib/errors');
const { escapeRegex } = require('../lib/ids');
const { parseImageDataUrl } = require('../lib/images');
const { defaultAvatarSvg } = require('../lib/avatar');
const v = require('../lib/validate');
const { publicUser } = require('../lib/serialize');
const { logActivity } = require('../services/activity');
const { isGroupAdminAnywhere, deleteUserCascade, soleAdminGroups } = require('../services/groups');
const { authenticate, requireSuperAdmin } = require('../middleware/auth');

const NO_ID = { projection: { _id: 0 } };
const THEME_MODES = ['light', 'dark'];
const FONT_SIZES = ['sm', 'md', 'lg'];

/**
 * User routes: profile, password, avatar, and Super Admin user management.
 * Mounted at /api.
 */
module.exports = function userRoutes(ctx) {
  const router = express.Router();
  const auth = authenticate(ctx);

  // GET /api/avatars/:id - public avatar image (or generated initials avatar)
  router.get('/avatars/:id', async (req, res) => {
    const user = await ctx.cols.users.findOne({ id: req.params.id }, NO_ID);
    if (!user) throw new HttpError(404, 'User not found.');
    res.set('Cache-Control', 'public, max-age=300');
    if (user.avatar) {
      res.type(user.avatar.mime).send(Buffer.from(user.avatar.data, 'base64'));
    } else {
      res.type('image/svg+xml').send(defaultAvatarSvg(user));
    }
  });

  // GET /api/users?q=&page=&limit= - Super Admin: searchable, paginated user list
  router.get('/users', auth, requireSuperAdmin, async (req, res) => {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const filter = {};
    const q = String(req.query.q || '').trim();
    if (q) {
      const rx = { $regex: escapeRegex(q), $options: 'i' };
      filter.$or = [{ email: rx }, { firstName: rx }, { lastName: rx }];
    }
    const total = await ctx.cols.users.countDocuments(filter);
    const docs = await ctx.cols.users
      .find(filter, { projection: { _id: 0, passwordHash: 0, avatar: 0 } })
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray();
    res.json({ items: docs.map((u) => publicUser(u)), total, page, limit });
  });

  // DELETE /api/users/me {password} - delete your own account (a sole admin must appoint a successor first)
  router.delete('/users/me', auth, async (req, res) => {
    if (req.user.role === 'super_admin') throw new HttpError(403, 'The Super Admin account cannot be deleted.');
    const password = (req.body || {}).password;
    if (typeof password !== 'string' || !(await bcrypt.compare(password, req.user.passwordHash))) {
      throw new HttpError(400, 'Your password is incorrect.', { password: 'Your password is incorrect.' });
    }
    const blocking = await soleAdminGroups(ctx, req.user.email);
    if (blocking.length) {
      throw new HttpError(409, `You are the only admin of ${blocking.map((t) => `'${t}'`).join(', ')}. Appoint another admin there before deleting your account.`);
    }
    await deleteUserCascade(ctx, req.user);
    await logActivity(ctx, 'user', `User ${req.user.firstName} ${req.user.lastName} deleted their own account.`, req.user.email);
    res.json({ message: 'Your account was deleted.' });
  });

  // DELETE /api/users/:email - Super Admin: permanently delete a user
  router.delete('/users/:email', auth, requireSuperAdmin, async (req, res) => {
    const email = decodeURIComponent(req.params.email).toLowerCase();
    const target = await ctx.cols.users.findOne({ email }, NO_ID);
    if (!target) throw new HttpError(404, 'User not found.');
    if (target.role === 'super_admin') throw new HttpError(400, 'The Super Admin account cannot be deleted.');
    await deleteUserCascade(ctx, target);
    await logActivity(ctx, 'safety', `Super Admin ${req.user.firstName} deleted user ${target.firstName} ${target.lastName}.`, req.user.email);
    res.json({ message: `${target.firstName} ${target.lastName} was deleted.` });
  });

  // PUT /api/users/me - update name and theme preferences (email and age are fixed after registration)
  router.put('/users/me', auth, async (req, res) => {
    const b = req.body || {};
    const updates = {};
    const checks = {};
    if (b.firstName !== undefined) {
      checks.firstName = v.nameError(b.firstName, 'First name');
      updates.firstName = String(b.firstName).trim();
    }
    if (b.lastName !== undefined) {
      checks.lastName = v.nameError(b.lastName, 'Last name');
      updates.lastName = String(b.lastName).trim();
    }
    // Age (used by the age gates) and email are fixed after registration, so they are never updated here.
    if (b.theme !== undefined) {
      const t = b.theme || {};
      if (!THEME_MODES.includes(t.mode) || !FONT_SIZES.includes(t.fontSize)) {
        checks.theme = 'Choose a valid theme and font size.';
      }
      updates.theme = { mode: t.mode, fontSize: t.fontSize };
    }
    const errors = v.collect(checks);
    if (errors) throw new HttpError(400, 'Please fix the highlighted fields.', errors);
    if (!Object.keys(updates).length) throw new HttpError(400, 'Nothing to update.');
    await ctx.cols.users.updateOne({ id: req.user.id }, { $set: updates });
    const first = updates.firstName ?? req.user.firstName;
    const last = updates.lastName ?? req.user.lastName;
    if (first !== req.user.firstName || last !== req.user.lastName) {
      await logActivity(ctx, 'user', `User ${req.user.firstName} ${req.user.lastName} changed their name to ${first} ${last}.`, req.user.email);
    }
    const fresh = await ctx.cols.users.findOne({ id: req.user.id }, NO_ID);
    res.json({ user: publicUser(fresh, await isGroupAdminAnywhere(ctx, fresh.email)) });
  });

  // PUT /api/users/me/password - change password (needs the old one)
  router.put('/users/me/password', auth, async (req, res) => {
    const { oldPassword, newPassword, confirmPassword } = req.body || {};
    const errors = v.collect({
      oldPassword: oldPassword ? null : 'Enter your current password.',
      newPassword: v.passwordError(newPassword),
    }) || {};
    if (!errors.newPassword && newPassword !== confirmPassword) errors.confirmPassword = 'Passwords do not match.';
    if (Object.keys(errors).length) throw new HttpError(400, 'Please fix the highlighted fields.', errors);
    if (!(await bcrypt.compare(oldPassword, req.user.passwordHash))) {
      throw new HttpError(400, 'Your current password is incorrect.', { oldPassword: 'Your current password is incorrect.' });
    }
    const passwordHash = await bcrypt.hash(newPassword, ctx.config.BCRYPT_ROUNDS);
    await ctx.cols.users.updateOne({ id: req.user.id }, { $set: { passwordHash } });
    await logActivity(ctx, 'user', `User ${req.user.firstName} ${req.user.lastName} changed their password.`, req.user.email);
    res.json({ message: 'Password updated.' });
  });

  // PUT /api/users/me/avatar - upload/replace profile picture (PNG/JPEG/GIF, <= 2MB)
  router.put('/users/me/avatar', auth, async (req, res) => {
    const parsed = parseImageDataUrl((req.body || {}).avatar);
    if (!parsed.ok) throw new HttpError(400, parsed.error, { avatar: parsed.error });
    await ctx.cols.users.updateOne(
      { id: req.user.id },
      { $set: { avatar: { mime: parsed.mime, data: parsed.buffer.toString('base64') }, avatarVersion: Date.now() } },
    );
    await logActivity(ctx, 'user', `User ${req.user.firstName} ${req.user.lastName} updated their profile picture.`, req.user.email);
    const fresh = await ctx.cols.users.findOne({ id: req.user.id }, NO_ID);
    res.json({ user: publicUser(fresh, await isGroupAdminAnywhere(ctx, fresh.email)) });
  });

  // DELETE /api/users/me/avatar - go back to the generated initials avatar
  router.delete('/users/me/avatar', auth, async (req, res) => {
    await ctx.cols.users.updateOne({ id: req.user.id }, { $unset: { avatar: '' }, $set: { avatarVersion: Date.now() } });
    const fresh = await ctx.cols.users.findOne({ id: req.user.id }, NO_ID);
    res.json({ user: publicUser(fresh, await isGroupAdminAnywhere(ctx, fresh.email)) });
  });

  return router;
};
