/** Usage: npm run reset-admin  (uses SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD).
 *  Recovery tool: creates the Super Admin, or resets its password, without touching other data. */
const bcrypt = require('bcryptjs');
const config = require('../src/config');
const { connectDb } = require('../src/db');
const { newId } = require('../src/lib/ids');

(async () => {
  const { client, cols } = await connectDb(config.MONGO_URL, config.DB_NAME);
  const email = config.SUPER_ADMIN_EMAIL.toLowerCase();
  const passwordHash = await bcrypt.hash(config.SUPER_ADMIN_PASSWORD, config.BCRYPT_ROUNDS);
  if (await cols.users.findOne({ email })) {
    await cols.users.updateOne({ email }, { $set: { role: 'super_admin', passwordHash } });
    console.log(`${email} is now the Super Admin with the configured password.`);
  } else {
    await cols.users.insertOne({
      id: newId(), email, firstName: 'Super', lastName: 'Admin', age: 99, passwordHash, role: 'super_admin',
      avatar: null, avatarVersion: 0, theme: { mode: 'light', fontSize: 'md' }, createdAt: new Date(),
    });
    console.log(`Created Super Admin ${email}.`);
  }
  await cols.meta.updateOne({ key: 'bootstrap' }, { $setOnInsert: { key: 'bootstrap', at: new Date() } }, { upsert: true });
  await client.close();
})().catch((e) => { console.error(e); process.exit(1); });
