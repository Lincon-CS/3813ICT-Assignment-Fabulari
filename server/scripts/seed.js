/** Usage: npm run seed            (only if the database is empty)
 *        npm run seed -- --reset  (wipes everything first) */
const config = require('../src/config');
const { connectDb } = require('../src/db');
const { seed } = require('../src/seed');
const { noopRealtime } = require('../src/services/realtime');

(async () => {
  const { client, cols } = await connectDb(config.MONGO_URL, config.DB_NAME);
  const result = await seed({ cols, config, realtime: noopRealtime }, { reset: process.argv.includes('--reset') });
  console.log(result.seeded ? `Demo data loaded. All demo accounts use the password ${result.password}` : result.reason);
  await client.close();
})().catch((e) => { console.error(e); process.exit(1); });
