const test = require('node:test');
const assert = require('node:assert');
const { startTestApp } = require('./helpers/harness');
const { seed, DEMO_PASSWORD } = require('../src/seed');

test('seed loads demo data matching the design documents and can log in', async (t) => {
  const app = await startTestApp();
  t.after(app.close);
  const res = await seed(app.ctx);
  assert.equal(res.seeded, true);
  const login = await app.api('POST', '/api/auth/login', { body: { email: 'alex.rivers@designers.com', password: DEMO_PASSWORD } });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.role, 'group_admin');
  const groups = await app.api('GET', '/api/groups', { token: login.body.token });
  assert.equal(groups.body.total, 6);
  const again = await seed(app.ctx);
  assert.equal(again.seeded, false, 'does not duplicate data');
  assert.equal((await seed(app.ctx, { reset: true })).seeded, true);
});
