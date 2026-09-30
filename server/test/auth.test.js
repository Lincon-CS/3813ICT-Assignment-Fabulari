const test = require('node:test');
const assert = require('node:assert');
const { startTestApp } = require('./helpers/harness');

const PNG = 'data:image/png;base64,' + Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).toString('base64');

test('bootstrap creates the Super Admin once and never again', async (t) => {
  const app = await startTestApp();
  t.after(app.close);
  const { bootstrapSuperAdmin } = require('../src/bootstrap');
  assert.equal(await bootstrapSuperAdmin(app.ctx), false, 'second run is a no-op');
  // Even if the Super Admin is deleted, bootstrap stays disabled.
  await app.ctx.cols.users.deleteMany({});
  assert.equal(await bootstrapSuperAdmin(app.ctx), false);
  assert.equal(await app.ctx.cols.users.countDocuments({}), 0);
});

test('Super Admin can log in with the bootstrap credentials', async (t) => {
  const app = await startTestApp();
  t.after(app.close);
  const sa = await app.loginSuperAdmin();
  assert.equal(sa.user.role, 'super_admin');
  assert.ok(sa.token);
});

test('register: validation errors are reported per field', async (t) => {
  const app = await startTestApp();
  t.after(app.close);
  const res = await app.api('POST', '/api/auth/register', { body: { email: 'bad', firstName: '', lastName: 'x', age: 5, password: 'weak' } });
  assert.equal(res.status, 400);
  assert.ok(res.body.errors.email && res.body.errors.firstName && res.body.errors.age && res.body.errors.password);
  assert.equal(res.body.errors.lastName, undefined);
});

test('register: passwords are hashed, emails are unique (case-insensitive), password mismatch rejected', async (t) => {
  const app = await startTestApp();
  t.after(app.close);
  const u = await app.register({ email: 'Alex@Test.com' });
  assert.equal(u.user.email, 'alex@test.com');
  assert.equal(u.user.passwordHash, undefined, 'hash never returned');
  const stored = await app.ctx.cols.users.findOne({ email: 'alex@test.com' });
  assert.notEqual(stored.passwordHash, 'Password1');
  const dup = await app.api('POST', '/api/auth/register', { body: { email: 'ALEX@test.com', firstName: 'A', lastName: 'B', age: 20, password: 'Password1' } });
  assert.equal(dup.status, 409);
  const mismatch = await app.api('POST', '/api/auth/register', { body: { email: 'n@test.com', firstName: 'A', lastName: 'B', age: 20, password: 'Password1', confirmPassword: 'Password2' } });
  assert.equal(mismatch.status, 400);
  assert.ok(mismatch.body.errors.confirmPassword);
});

test('register: avatar must be a valid image', async (t) => {
  const app = await startTestApp();
  t.after(app.close);
  const base = { email: 'p@test.com', firstName: 'P', lastName: 'Q', age: 20, password: 'Password1' };
  const bad = await app.api('POST', '/api/auth/register', { body: { ...base, avatar: 'data:text/plain;base64,aGk=' } });
  assert.equal(bad.status, 400);
  assert.ok(bad.body.errors.avatar);
  const good = await app.api('POST', '/api/auth/register', { body: { ...base, avatar: PNG } });
  assert.equal(good.status, 201);
  const img = await app.api('GET', `/api/avatars/${good.body.user.id}`);
  assert.equal(img.status, 200);
  assert.match(img.headers.get('content-type'), /image\/png/);
});

test('login: success, wrong password, unknown email give the same message', async (t) => {
  const app = await startTestApp();
  t.after(app.close);
  await app.register({ email: 'l@test.com' });
  const ok = await app.api('POST', '/api/auth/login', { body: { email: 'L@test.com', password: 'Password1' } });
  assert.equal(ok.status, 200);
  const wrong = await app.api('POST', '/api/auth/login', { body: { email: 'l@test.com', password: 'Nope12345' } });
  const unknown = await app.api('POST', '/api/auth/login', { body: { email: 'zz@test.com', password: 'Nope12345' } });
  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.equal(wrong.body.message, unknown.body.message);
  const empty = await app.api('POST', '/api/auth/login', { body: {} });
  assert.equal(empty.status, 400);
});

test('login: locks out after 5 failed attempts', async (t) => {
  const app = await startTestApp();
  t.after(app.close);
  await app.register({ email: 'lock@test.com' });
  for (let i = 0; i < 5; i++) await app.api('POST', '/api/auth/login', { body: { email: 'lock@test.com', password: 'Wrong1234' } });
  const locked = await app.api('POST', '/api/auth/login', { body: { email: 'lock@test.com', password: 'Password1' } });
  assert.equal(locked.status, 429);
});

test('guards: protected routes need a valid token; admin routes need Super Admin', async (t) => {
  const app = await startTestApp();
  t.after(app.close);
  assert.equal((await app.api('GET', '/api/groups')).status, 401);
  assert.equal((await app.api('GET', '/api/groups', { token: 'garbage' })).status, 401);
  const user = await app.register();
  assert.equal((await app.api('GET', '/api/users', { token: user.token })).status, 403);
  assert.equal((await app.api('GET', '/api/logs', { token: user.token })).status, 403);
  const sa = await app.loginSuperAdmin();
  assert.equal((await app.api('GET', '/api/users', { token: sa.token })).status, 200);
  assert.equal((await app.api('GET', '/api/nope', { token: sa.token })).status, 404);
});

test('profile: update name/theme; email and age cannot change; invalid theme rejected', async (t) => {
  const app = await startTestApp();
  t.after(app.close);
  const u = await app.register();
  const res = await app.api('PUT', '/api/users/me', { token: u.token, body: { firstName: 'New', age: 30, theme: { mode: 'dark', fontSize: 'lg' }, email: 'hacker@x.com' } });
  assert.equal(res.status, 200);
  assert.equal(res.body.user.firstName, 'New');
  assert.equal(res.body.user.theme.mode, 'dark');
  assert.equal(res.body.user.email, u.user.email, 'email is immutable');
  assert.equal(res.body.user.age, 25, 'age is fixed after registration (it drives the age gates)');
  const bad = await app.api('PUT', '/api/users/me', { token: u.token, body: { theme: { mode: 'neon', fontSize: 'lg' } } });
  assert.equal(bad.status, 400);
});

test('profile: change password requires the old one and the new rules', async (t) => {
  const app = await startTestApp();
  t.after(app.close);
  const u = await app.register({ email: 'pw@test.com' });
  const wrongOld = await app.api('PUT', '/api/users/me/password', { token: u.token, body: { oldPassword: 'Bad', newPassword: 'NewPass123', confirmPassword: 'NewPass123' } });
  assert.equal(wrongOld.status, 400);
  const weak = await app.api('PUT', '/api/users/me/password', { token: u.token, body: { oldPassword: 'Password1', newPassword: 'short', confirmPassword: 'short' } });
  assert.equal(weak.status, 400);
  const ok = await app.api('PUT', '/api/users/me/password', { token: u.token, body: { oldPassword: 'Password1', newPassword: 'NewPass123', confirmPassword: 'NewPass123' } });
  assert.equal(ok.status, 200);
  assert.equal((await app.api('POST', '/api/auth/login', { body: { email: 'pw@test.com', password: 'NewPass123' } })).status, 200);
  assert.equal((await app.api('POST', '/api/auth/login', { body: { email: 'pw@test.com', password: 'Password1' } })).status, 401);
});

test('profile: avatar upload validates type, and delete falls back to generated avatar', async (t) => {
  const app = await startTestApp();
  t.after(app.close);
  const u = await app.register();
  assert.equal((await app.api('PUT', '/api/users/me/avatar', { token: u.token, body: { avatar: 'data:image/svg+xml;base64,PHN2Zz4=' } })).status, 400);
  const ok = await app.api('PUT', '/api/users/me/avatar', { token: u.token, body: { avatar: PNG } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user.hasAvatar, true);
  const del = await app.api('DELETE', '/api/users/me/avatar', { token: u.token });
  assert.equal(del.body.user.hasAvatar, false);
  const svg = await app.api('GET', `/api/avatars/${u.user.id}`);
  assert.match(svg.headers.get('content-type'), /svg/);
});

test('invalid JSON gives a friendly 400', async (t) => {
  const app = await startTestApp();
  t.after(app.close);
  const res = await fetch(`${app.base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{oops' });
  assert.equal(res.status, 400);
  assert.match((await res.json()).message, /not valid JSON/);
});

test('password may contain symbols (8+ chars, 1 uppercase)', async (t) => {
  const app = await startTestApp();
  t.after(app.close);
  const u = await app.register({ email: 'sym@test.com', password: 'Passw0rd!?#' });
  assert.ok(u.token);
});

test('delete own account: needs the password; a sole admin with other members must appoint a successor first', async (t) => {
  const app = await startTestApp();
  t.after(app.close);
  const sa = await app.loginSuperAdmin();
  const owner = await app.register({ email: 'owner@test.com' });
  const member = await app.register({ email: 'member@test.com' });
  const group = await app.makeGroup(owner, sa);
  await app.joinGroup(member, owner, group);
  assert.equal((await app.api('DELETE', '/api/users/me', { token: owner.token, body: { password: 'wrong' } })).status, 400);
  const blocked = await app.api('DELETE', '/api/users/me', { token: owner.token, body: { password: 'Password1' } });
  assert.equal(blocked.status, 409);
  assert.match(blocked.body.message, /only admin of 'Test Group'/);
  assert.ok(await app.ctx.cols.users.findOne({ email: 'owner@test.com' }), 'still exists');
  await app.api('POST', `/api/groups/${group.id}/admins`, { token: owner.token, body: { email: 'member@test.com' } });
  const ok = await app.api('DELETE', '/api/users/me', { token: owner.token, body: { password: 'Password1' } });
  assert.equal(ok.status, 200);
  assert.equal(await app.ctx.cols.users.findOne({ email: 'owner@test.com' }), null);
  assert.equal((await app.api('GET', '/api/auth/me', { token: owner.token })).status, 401);
  const g = await app.api('GET', `/api/groups/${group.id}`, { token: member.token });
  assert.equal(g.body.group.memberCount, 1);
  // the Super Admin account can never be deleted this way
  const del = await app.api('DELETE', '/api/users/me', { token: sa.token, body: { password: app.ctx.config.SUPER_ADMIN_PASSWORD } });
  assert.equal(del.status, 403);
});

test('a lone group admin may delete their account (the empty group goes with them)', async (t) => {
  const app = await startTestApp();
  t.after(app.close);
  const sa = await app.loginSuperAdmin();
  const owner = await app.register({ email: 'solo@test.com' });
  const group = await app.makeGroup(owner, sa, { title: 'Solo Group' });
  const ok = await app.api('DELETE', '/api/users/me', { token: owner.token, body: { password: 'Password1' } });
  assert.equal(ok.status, 200);
  assert.equal(await app.ctx.cols.groups.findOne({ id: group.id }), null);
});
