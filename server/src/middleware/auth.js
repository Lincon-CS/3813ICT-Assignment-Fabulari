const { verifyToken } = require('../lib/token');
const { HttpError } = require('../lib/errors');

const NO_ID = { projection: { _id: 0 } };

/**
 * Build the authentication middleware. It reads the "Authorization: Bearer"
 * header, verifies the token and loads the *current* user from MongoDB, so a
 * deleted user loses access immediately. The user is placed on `req.user`.
 */
function authenticate(ctx) {
  return async (req, _res, next) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    const claims = verifyToken(token, ctx.config.JWT_SECRET);
    if (!claims) throw new HttpError(401, 'Your session has expired. Please sign in again.');
    const user = await ctx.cols.users.findOne({ id: claims.sub }, NO_ID);
    if (!user) throw new HttpError(401, 'Your account no longer exists.');
    req.user = user;
    next();
  };
}

/** Guard: only the Super Admin may continue. Must run after authenticate. */
function requireSuperAdmin(req, _res, next) {
  if (req.user.role !== 'super_admin') throw new HttpError(403, 'Only the Super Admin can do that.');
  next();
}

/** Guard: the Super Admin does not take part in chat / community membership. */
function forbidSuperAdmin(req, _res, next) {
  if (req.user.role === 'super_admin') throw new HttpError(403, 'The Super Admin account cannot join communities.');
  next();
}

module.exports = { authenticate, requireSuperAdmin, forbidSuperAdmin };
