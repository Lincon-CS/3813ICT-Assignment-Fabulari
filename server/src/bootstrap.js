const bcrypt = require('bcryptjs');
const { newId, isDuplicateKey } = require('./lib/ids');

/**
 * One-time bootstrap: creates the Super Admin on the very first start.
 * A marker in `meta` makes sure it never runs again, even if the Super Admin
 * is later deleted. The marker is only written after the admin exists, so a
 * non-empty users collection can no longer skip creation.
 * @returns {Promise<boolean>} true if the Super Admin was created now
 */
async function bootstrapSuperAdmin(ctx) {
  const { cols, config } = ctx;
  if (await cols.meta.findOne({ key: 'bootstrap' })) return false;

  let created = false;
  if ((await cols.users.countDocuments({ role: 'super_admin' })) === 0) {
    try {
      await cols.users.insertOne({
        id: newId(),
        email: config.SUPER_ADMIN_EMAIL.toLowerCase(),
        firstName: 'Super',
        lastName: 'Admin',
        age: 99,
        passwordHash: await bcrypt.hash(config.SUPER_ADMIN_PASSWORD, config.BCRYPT_ROUNDS),
        role: 'super_admin',
        avatar: null,
        avatarVersion: 0,
        theme: { mode: 'light', fontSize: 'md' },
        createdAt: new Date(),
      });
      created = true;
    } catch (err) {
      if (isDuplicateKey(err)) {
        throw new Error(`${config.SUPER_ADMIN_EMAIL} is already registered as a normal user. Set SUPER_ADMIN_EMAIL to another address, or run "npm run reset-admin".`);
      }
      throw err;
    }
    await cols.logs.insertOne({ id: newId(), category: 'system', message: 'System bootstrap created the Super Admin account.', actorEmail: null, createdAt: new Date() });
  }
  await cols.meta.insertOne({ key: 'bootstrap', at: new Date() });
  return created;
}

module.exports = { bootstrapSuperAdmin };
