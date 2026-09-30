const test = require('node:test');
const assert = require('node:assert');
const { startTestApp } = require('./helpers/harness');

async function scenario(t) {
  const app = await startTestApp();
  t.after(app.close);
  const sa = await app.loginSuperAdmin();
  const owner = await app.register({ email: 'owner@test.com', firstName: 'Olive', lastName: 'Owner' });
  const group = await app.makeGroup(owner, sa, { title: 'Reporting Club' });
  const spammer = await app.register({ email: 'spam@test.com', firstName: 'Spam', lastName: 'Bot' });
  await app.joinGroup(spammer, owner, group);
  return { app, sa, owner, group, spammer };
}

test('user deletion report: group admin escalates, Super Admin approves and the user is deleted', async (t) => {
  const { app, sa, owner, group, spammer } = await scenario(t);
  const bad = await app.api('POST', '/api/requests/user-delete', { token: owner.token, body: { groupId: group.id, targetEmail: 'spam@test.com', reason: 'x' } });
  assert.equal(bad.status, 400);
  const stranger = await app.register();
  assert.equal((await app.api('POST', '/api/requests/user-delete', { token: stranger.token, body: { groupId: group.id, targetEmail: 'spam@test.com', reason: 'Posting spam links' } })).status, 403);
  const r = await app.api('POST', '/api/requests/user-delete', { token: owner.token, body: { groupId: group.id, targetEmail: 'spam@test.com', reason: 'Posting spam links' } });
  assert.equal(r.status, 201);
  assert.equal((await app.api('POST', '/api/requests/user-delete', { token: owner.token, body: { groupId: group.id, targetEmail: 'spam@test.com', reason: 'Posting spam links' } })).status, 409);
  const incoming = await app.api('GET', '/api/requests?box=incoming&status=pending', { token: sa.token });
  assert.equal(incoming.body.items[0].type, 'user_delete');
  assert.equal((await app.api('POST', `/api/requests/${r.body.request.id}/resolve`, { token: owner.token, body: { decision: 'approved' } })).status, 403);
  const ok = await app.api('POST', `/api/requests/${r.body.request.id}/resolve`, { token: sa.token, body: { decision: 'approved' } });
  assert.equal(ok.status, 200);
  assert.equal(await app.ctx.cols.users.findOne({ email: 'spam@test.com' }), null);
  assert.equal((await app.api('GET', '/api/auth/me', { token: spammer.token })).status, 401, 'deleted user loses access immediately');
  const g = await app.api('GET', `/api/groups/${group.id}`, { token: owner.token });
  assert.equal(g.body.group.memberCount, 1);
  const logs = await app.api('GET', '/api/logs?category=safety', { token: sa.token });
  assert.match(logs.body.items[0].message, /banned user Spam Bot/);
  const out = await app.api('GET', '/api/notifications?kind=outgoing', { token: owner.token });
  assert.match(out.body.items[0].title, /approved/);
});

test('Super Admin can list, search and delete users directly; cannot delete self', async (t) => {
  const { app, sa } = await scenario(t);
  const list = await app.api('GET', '/api/users?limit=2&page=1', { token: sa.token });
  assert.equal(list.body.items.length, 2);
  assert.ok(list.body.total >= 3);
  assert.ok(list.body.items.every((u) => u.passwordHash === undefined));
  const search = await app.api('GET', '/api/users?q=spam', { token: sa.token });
  assert.equal(search.body.total, 1);
  assert.equal((await app.api('DELETE', '/api/users/admin@fabulari.com', { token: sa.token })).status, 400);
  assert.equal((await app.api('DELETE', '/api/users/spam@test.com', { token: sa.token })).status, 200);
  assert.equal((await app.api('DELETE', '/api/users/spam@test.com', { token: sa.token })).status, 404);
});

test('deleting the sole admin hands the group to the longest-standing member', async (t) => {
  const { app, sa, group } = await scenario(t);
  assert.equal((await app.api('DELETE', '/api/users/owner@test.com', { token: sa.token })).status, 200);
  const m = await app.ctx.cols.memberships.find({ groupId: group.id }).toArray();
  assert.equal(m.length, 1);
  assert.equal(m[0].role, 'admin');
});

test('denying a group creation request logs it and tells the applicant', async (t) => {
  const app = await startTestApp();
  t.after(app.close);
  const sa = await app.loginSuperAdmin();
  const u = await app.register();
  const r = await app.api('POST', '/api/requests/group-create', { token: u.token, body: { title: 'Aesthetic Vibes', description: 'vibes', ageLimit: 0 } });
  const bad = await app.api('POST', `/api/requests/${r.body.request.id}/resolve`, { token: sa.token, body: { decision: 'maybe' } });
  assert.equal(bad.status, 400);
  const ok = await app.api('POST', `/api/requests/${r.body.request.id}/resolve`, { token: sa.token, body: { decision: 'denied', note: 'insufficient application description' } });
  assert.equal(ok.body.request.status, 'denied');
  assert.equal((await app.api('GET', '/api/groups', { token: u.token })).body.total, 0);
  const logs = await app.api('GET', '/api/logs?category=group', { token: sa.token });
  assert.match(logs.body.items[0].message, /rejected: insufficient application description/);
  const out = await app.api('GET', '/api/notifications', { token: u.token });
  assert.match(out.body.items[0].title, /denied/);
});

test('notifications: summary counts, mark read, live push to the recipient', async (t) => {
  const { app, owner, group } = await scenario(t);
  const joiner = await app.register();
  await app.api('POST', `/api/groups/${group.id}/join`, { token: joiner.token, body: {} });
  assert.ok(app.realtime.events.some((e) => e.event === 'notification:new' && e.to === 'user:owner@test.com'));
  const sum = await app.api('GET', '/api/notifications/summary', { token: owner.token });
  assert.equal(sum.body.pendingIncoming, 1);
  assert.ok(sum.body.unread >= 1);
  await app.api('POST', '/api/notifications/read-all', { token: owner.token });
  assert.equal((await app.api('GET', '/api/notifications/summary', { token: owner.token })).body.unread, 0);
});

test('activity log: registrations and admin actions are logged; only Super Admin reads it; filters and pagination work', async (t) => {
  const { app, sa, owner } = await scenario(t);
  const all = await app.api('GET', '/api/logs?limit=3', { token: sa.token });
  assert.equal(all.body.items.length, 3);
  assert.ok(all.body.total > 3);
  const users = await app.api('GET', '/api/logs?category=user', { token: sa.token });
  assert.ok(users.body.items.every((l) => l.category === 'user'));
  assert.ok(users.body.items.some((l) => /registered a new account/.test(l.message)));
  assert.equal((await app.api('GET', '/api/logs', { token: owner.token })).status, 403);
});

test('audit log records name changes and password changes', async (t) => {
  const app = await startTestApp();
  t.after(app.close);
  const sa = await app.loginSuperAdmin();
  const u = await app.register({ email: 'log@test.com', firstName: 'Old', lastName: 'Name' });
  await app.api('PUT', '/api/users/me', { token: u.token, body: { firstName: 'New' } });
  await app.api('PUT', '/api/users/me/password', { token: u.token, body: { oldPassword: 'Password1', newPassword: 'NewPass123', confirmPassword: 'NewPass123' } });
  const logs = await app.api('GET', '/api/logs?category=user', { token: sa.token });
  assert.ok(logs.body.items.some((l) => /changed their name to New Name/.test(l.message)));
  assert.ok(logs.body.items.some((l) => /changed their password/.test(l.message)));
});

test('a denied deletion request sends the group admin a message with the status and reason', async (t) => {
  const { app, sa, owner, group } = await scenario(t);
  const r = await app.api('POST', '/api/requests/user-delete', { token: owner.token, body: { groupId: group.id, targetEmail: 'spam@test.com', reason: 'Posting spam links' } });
  await app.api('POST', `/api/requests/${r.body.request.id}/resolve`, { token: sa.token, body: { decision: 'denied', note: 'Not enough evidence' } });
  const out = await app.api('GET', '/api/notifications?kind=outgoing', { token: owner.token });
  assert.match(out.body.items[0].title, /denied/);
  assert.match(out.body.items[0].body, /Denied by Super Admin\. Reason: "Not enough evidence"/);
  assert.ok(await app.ctx.cols.users.findOne({ email: 'spam@test.com' }), 'user was not deleted');
});
