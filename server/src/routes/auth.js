const express = require('express');
const bcrypt = require('bcryptjs');
const { newId, isDuplicateKey } = require('../lib/ids');
const { HttpError } = require('../lib/errors');
const { signToken } = require('../lib/token');
const { parseImageDataUrl } = require('../lib/images');
const { createLimiter } = require('../lib/rateLimit');
const v = require('../lib/validate');
const { publicUser } = require('../lib/serialize');
const { logActivity } = require('../services/activity');
const { isGroupAdminAnywhere } = require('../services/groups');
const { authenticate } = require('../middleware/auth');

const NO_ID = { projection: { _id: 0 } };

/**
 * Authentication routes: register, login and "who am I".
 * Mounted at /api/auth.
 */
module.exports = function authRoutes(ctx) {
  const router = express.Router();
  const limiter = createLimiter({ max: 5, windowMs: 15 * 60 * 1000 });

  /** Issue a token and the public user object for a user document. */
  async function session(user) {
    const token = signToken({ sub: user.id, email: user.email }, ctx.config.JWT_SECRET, ctx.config.TOKEN_TTL_SECONDS);
    return { token, user: publicUser(user, await isGroupAdminAnywhere(ctx, user.email)) };
  }

  // POST /api/auth/register - create a standard user account
  router.post('/register', async (req, res) => {
    const b = req.body || {};
    const errors =
      v.collect({
        email: v.emailError(b.email),
        firstName: v.nameError(b.firstName, 'First name'),
        lastName: v.nameError(b.lastName, 'Last name'),
        age: v.ageError(b.age),
        password: v.passwordError(b.password),
      }) || {};
    if (!errors.password && b.confirmPassword !== undefined && b.confirmPassword !== b.password) {
      errors.confirmPassword = 'Passwords do not match.';
    }
    let avatar = null;
    if (b.avatar) {
      const parsed = parseImageDataUrl(b.avatar);
      if (!parsed.ok) errors.avatar = parsed.error;
      else avatar = { mime: parsed.mime, data: parsed.buffer.toString('base64') };
    }
    if (Object.keys(errors).length) throw new HttpError(400, 'Please fix the highlighted fields.', errors);

    const user = {
      id: newId(),
      email: b.email.trim().toLowerCase(),
      firstName: b.firstName.trim(),
      lastName: b.lastName.trim(),
      age: Number(b.age),
      passwordHash: await bcrypt.hash(b.password, ctx.config.BCRYPT_ROUNDS),
      role: 'user',
      avatar,
      avatarVersion: avatar ? Date.now() : 0,
      theme: { mode: 'light', fontSize: 'md' },
      createdAt: new Date(),
    };
    try {
      await ctx.cols.users.insertOne(user);
    } catch (err) {
      if (isDuplicateKey(err)) {
        throw new HttpError(409, 'That email is already registered.', { email: 'That email is already registered.' });
      }
      throw err;
    }
    await logActivity(ctx, 'user', `User ${user.firstName} ${user.lastName} successfully registered a new account (Age: ${user.age}).`, user.email);
    res.status(201).json(await session(user));
  });

  // POST /api/auth/login - exchange email + password for a token
  router.post('/login', async (req, res) => {
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
      throw new HttpError(400, 'Enter your email and password.', {
        email: email ? undefined : 'Email is required.',
        password: password ? undefined : 'Password is required.',
      });
    }
    const key = `${email.trim().toLowerCase()}|${req.ip}`;
    limiter.check(key);
    const user = await ctx.cols.users.findOne({ email: email.trim().toLowerCase() }, NO_ID);
    const ok = user ? await bcrypt.compare(password, user.passwordHash) : false;
    if (!ok) {
      limiter.fail(key);
      // Same message whether the email or password was wrong (no account enumeration).
      throw new HttpError(401, 'Incorrect email or password.');
    }
    limiter.reset(key);
    res.json(await session(user));
  });

  // GET /api/auth/me - the currently signed-in user (used to restore a session)
  router.get('/me', authenticate(ctx), async (req, res) => {
    res.json({ user: publicUser(req.user, await isGroupAdminAnywhere(ctx, req.user.email)) });
  });

  return router;
};
