const test = require('node:test');
const assert = require('node:assert');
const { startTestApp } = require('./helpers/harness');

/** Common scenario: Super Admin, a group owner (admin) and a group. */
async function scenario(t, groupOpts) {
  const app = await startTestApp();
  t.after(app.close);
  const sa = await app.loginSuperAdmin();
  const owner = await app.register({ email: 'owner@test.com', firstName: 'Olive', lastName: 'Owner' });
  const group = await app.makeGroup(owner, sa, groupOpts);
  return { app, sa, owner, group };
}

test('group creation is a request; only the Super Admin can approve; owner becomes admin with a default room', async (t) => {
  const app = await startTestApp();
  t.after(app.close);
  const sa = await app.loginSuperAdmin();
  const owner = await app.register({ email: 'owner@test.com' });
  const req = await app.api('POST', '/api/requests/group-create', { token: owner.token, body: { title: 'Chess Club', description: 'Openings and endgames.', ageLimit: 0 } });
  assert.equal(req.status, 201);
  // owner cannot approve their own request
  const self = await app.api('POST', `/api/requests/${req.body.request.id}/resolve`, { token: owner.token, body: { decision: 'approved' } });
  assert.equal(self.status, 403);
  // Super Admin sees it in their queue, approves it
  const queue = await app.api('GET', '/api/requests?box=incoming&status=pending', { token: sa.token });
  assert.equal(queue.body.items.length, 1);
  const ok = await app.api('POST', `/api/requests/${req.body.request.id}/resolve`, { token: sa.token, body: { decision: 'approved' } });
  assert.equal(ok.status, 200);
  const mine = await app.api('GET', '/api/groups?scope=mine', { token: owner.token });
  assert.equal(mine.body.items.length, 1);
  assert.equal(mine.body.items[0].isAdmin, true);
  const detail = await app.api('GET', `/api/groups/${mine.body.items[0].id}`, { token: owner.token });
  assert.equal(detail.body.channels[0].name, 'general');
  // second resolve is a conflict
  const again = await app.api('POST', `/api/requests/${req.body.request.id}/resolve`, { token: sa.token, body: { decision: 'approved' } });
  assert.equal(again.status, 409);
  // role flips to group_admin
  const me = await app.api('GET', '/api/auth/me', { token: owner.token });
  assert.equal(me.body.user.role, 'group_admin');
});

test('group requests validate limits (title 30, description 250) and reject duplicate titles', async (t) => {
  const { app, owner } = await scenario(t, { title: 'Taken Title' });
  const long = await app.api('POST', '/api/requests/group-create', { token: owner.token, body: { title: 'x'.repeat(31), description: 'd'.repeat(251), ageLimit: 17 } });
  assert.equal(long.status, 400);
  assert.ok(long.body.errors.title && long.body.errors.description && long.body.errors.ageLimit);
  const dup = await app.api('POST', '/api/requests/group-create', { token: owner.token, body: { title: 'taken title', description: 'ok', ageLimit: 0 } });
  assert.equal(dup.status, 409);
});

test('join flow: request -> group admin approves -> member; duplicates and non-admins are refused', async (t) => {
  const { app, group, owner } = await scenario(t);
  const joiner = await app.register({ email: 'joiner@test.com' });
  const other = await app.register({ email: 'other@test.com' });
  const r = await app.api('POST', `/api/groups/${group.id}/join`, { token: joiner.token, body: { message: 'Hi!' } });
  assert.equal(r.status, 201);
  assert.equal((await app.api('POST', `/api/groups/${group.id}/join`, { token: joiner.token, body: {} })).status, 409, 'duplicate pending');
  // pending flag visible in the discovery list
  const list = await app.api('GET', '/api/groups', { token: joiner.token });
  assert.equal(list.body.items[0].hasPendingRequest, true);
  // an unrelated user cannot approve
  assert.equal((await app.api('POST', `/api/requests/${r.body.request.id}/resolve`, { token: other.token, body: { decision: 'approved' } })).status, 403);
  // admin sees the request in their inbox and approves
  const inbox = await app.api('GET', '/api/notifications?kind=incoming', { token: owner.token });
  assert.equal(inbox.body.items[0].request.status, 'pending');
  assert.equal(inbox.body.pendingIncoming, 1);
  const ok = await app.api('POST', `/api/requests/${r.body.request.id}/resolve`, { token: owner.token, body: { decision: 'approved', note: 'Welcome' } });
  assert.equal(ok.status, 200);
  const after = await app.api('GET', `/api/groups/${group.id}`, { token: joiner.token });
  assert.equal(after.body.group.isMember, true);
  assert.equal(after.body.group.memberCount, 2);
  // joiner is told the outcome
  const out = await app.api('GET', '/api/notifications?kind=outgoing', { token: joiner.token });
  assert.match(out.body.items[0].title, /approved/);
  assert.equal((await app.api('POST', `/api/groups/${group.id}/join`, { token: joiner.token, body: {} })).status, 409, 'already a member');
});

test('denied join request leaves the user out and notifies them', async (t) => {
  const { app, group, owner } = await scenario(t);
  const joiner = await app.register();
  const r = await app.api('POST', `/api/groups/${group.id}/join`, { token: joiner.token, body: {} });
  await app.api('POST', `/api/requests/${r.body.request.id}/resolve`, { token: owner.token, body: { decision: 'denied' } });
  const g = await app.api('GET', `/api/groups/${group.id}`, { token: joiner.token });
  assert.equal(g.status, 403);
  const out = await app.api('GET', '/api/notifications?kind=outgoing', { token: joiner.token });
  assert.match(out.body.items[0].title, /denied/);
});

test('age gate: users under the limit cannot request to join; recommended list hides ineligible groups', async (t) => {
  const { app, group } = await scenario(t, { title: 'Adults Only', ageLimit: 18 });
  const teen = await app.register({ age: 15 });
  const res = await app.api('POST', `/api/groups/${group.id}/join`, { token: teen.token, body: {} });
  assert.equal(res.status, 403);
  assert.match(res.body.message, /18\+/);
  const rec = await app.api('GET', '/api/groups?scope=recommended', { token: teen.token });
  assert.equal(rec.body.items.length, 0);
  const all = await app.api('GET', '/api/groups', { token: teen.token });
  assert.equal(all.body.items[0].ageEligible, false);
});

test('Super Admin cannot join communities', async (t) => {
  const { app, sa, group } = await scenario(t);
  assert.equal((await app.api('POST', `/api/groups/${group.id}/join`, { token: sa.token, body: {} })).status, 403);
});

test('group admin succession: last admin cannot leave or be demoted until another is appointed', async (t) => {
  const { app, owner, group } = await scenario(t);
  const member = await app.register({ email: 'member@test.com' });
  await app.joinGroup(member, owner, group);
  const leave = await app.api('POST', `/api/groups/${group.id}/leave`, { token: owner.token });
  assert.equal(leave.status, 409);
  assert.match(leave.body.message, /Appoint another admin/);
  const demote = await app.api('DELETE', `/api/groups/${group.id}/admins/${encodeURIComponent('owner@test.com')}`, { token: owner.token });
  assert.equal(demote.status, 409);
  // a normal member cannot appoint admins
  assert.equal((await app.api('POST', `/api/groups/${group.id}/admins`, { token: member.token, body: { email: 'member@test.com' } })).status, 403);
  // appoint successor, then the owner may leave
  assert.equal((await app.api('POST', `/api/groups/${group.id}/admins`, { token: owner.token, body: { email: 'member@test.com' } })).status, 200);
  assert.equal((await app.api('POST', `/api/groups/${group.id}/leave`, { token: owner.token })).status, 200);
  const g = await app.api('GET', `/api/groups/${group.id}`, { token: member.token });
  assert.equal(g.body.group.isAdmin, true);
  assert.equal(g.body.group.memberCount, 1);
});

test('editing group settings: admin only, limits enforced, unique titles', async (t) => {
  const { app, sa, owner, group } = await scenario(t, { title: 'Original' });
  const member = await app.register();
  await app.joinGroup(member, owner, group);
  assert.equal((await app.api('PUT', `/api/groups/${group.id}`, { token: member.token, body: { title: 'Hacked' } })).status, 403);
  const bad = await app.api('PUT', `/api/groups/${group.id}`, { token: owner.token, body: { title: 'x'.repeat(31), ageLimit: 9 } });
  assert.equal(bad.status, 400);
  const ok = await app.api('PUT', `/api/groups/${group.id}`, { token: owner.token, body: { title: 'Renamed', description: 'New words', ageLimit: 16, accent: 'coral' } });
  assert.equal(ok.body.group.title, 'Renamed');
  assert.equal(ok.body.group.ageLimit, 16);
  await app.makeGroup(owner, sa, { title: 'Second' });
  const clash = await app.api('PUT', `/api/groups/${group.id}`, { token: owner.token, body: { title: 'second' } });
  assert.equal(clash.status, 409);
});

test('banning removes the member, blocks re-joining, notifies them and can be undone', async (t) => {
  const { app, owner, group, sa } = await scenario(t);
  const troll = await app.register({ email: 'troll@test.com' });
  await app.joinGroup(troll, owner, group);
  assert.equal((await app.api('POST', `/api/groups/${group.id}/ban`, { token: troll.token, body: { email: 'owner@test.com' } })).status, 403);
  assert.equal((await app.api('POST', `/api/groups/${group.id}/ban`, { token: owner.token, body: { email: 'owner@test.com' } })).status, 400, 'cannot ban yourself');
  const ban = await app.api('POST', `/api/groups/${group.id}/ban`, { token: owner.token, body: { email: 'troll@test.com', reason: 'Spam links' } });
  assert.equal(ban.status, 200);
  assert.equal((await app.api('GET', `/api/groups/${group.id}`, { token: troll.token })).status, 403);
  const rejoin = await app.api('POST', `/api/groups/${group.id}/join`, { token: troll.token, body: {} });
  assert.equal(rejoin.status, 403);
  assert.match(rejoin.body.message, /banned/);
  assert.ok(app.realtime.events.some((e) => e.event === 'kick' && e.to === 'user:troll@test.com'), 'live rooms are cleared');
  const sys = await app.api('GET', '/api/notifications?kind=system', { token: troll.token });
  assert.match(sys.body.items[0].title, /banned/);
  const logs = await app.api('GET', '/api/logs?category=safety', { token: sa.token });
  assert.ok(logs.body.items.some((l) => /banned troll@test.com/.test(l.message)));
  assert.equal((await app.api('DELETE', `/api/groups/${group.id}/bans/troll@test.com`, { token: owner.token })).status, 200);
  assert.equal((await app.api('POST', `/api/groups/${group.id}/join`, { token: troll.token, body: {} })).status, 201);
});

test('rooms: admin creates/removes rooms, names normalised, duplicates refused, last room protected', async (t) => {
  const { app, owner, group } = await scenario(t);
  const member = await app.register();
  await app.joinGroup(member, owner, group);
  assert.equal((await app.api('POST', `/api/groups/${group.id}/channels`, { token: member.token, body: { name: 'nope' } })).status, 403);
  const created = await app.api('POST', `/api/groups/${group.id}/channels`, { token: owner.token, body: { name: 'Show Case' } });
  assert.equal(created.status, 201);
  assert.equal(created.body.channel.name, 'show-case');
  assert.equal((await app.api('POST', `/api/groups/${group.id}/channels`, { token: owner.token, body: { name: 'show-case' } })).status, 409);
  assert.equal((await app.api('POST', `/api/groups/${group.id}/channels`, { token: owner.token, body: { name: '***' } })).status, 400);
  assert.ok(app.realtime.events.some((e) => e.event === 'channel:created'), 'live update pushed');
  const list = await app.api('GET', `/api/groups/${group.id}/channels`, { token: member.token });
  assert.equal(list.body.items.length, 2);
  const del = await app.api('DELETE', `/api/groups/${group.id}/channels/${created.body.channel.id}`, { token: owner.token });
  assert.equal(del.status, 200);
  const last = list.body.items.find((c) => c.name === 'general');
  assert.equal((await app.api('DELETE', `/api/groups/${group.id}/channels/${last.id}`, { token: owner.token })).status, 409);
});

test('member directory: emails are only visible to group admins; paginated', async (t) => {
  const { app, owner, group } = await scenario(t);
  const members = [];
  for (let i = 0; i < 3; i++) { const m = await app.register(); members.push(m); await app.joinGroup(m, owner, group); }
  const asMember = await app.api('GET', `/api/groups/${group.id}/members?limit=2`, { token: members[0].token });
  assert.equal(asMember.body.total, 4);
  assert.equal(asMember.body.items.length, 2);
  assert.equal(asMember.body.items[0].email, undefined);
  const asAdmin = await app.api('GET', `/api/groups/${group.id}/members`, { token: owner.token });
  assert.ok(asAdmin.body.items.every((m) => m.email));
  const outsider = await app.register();
  assert.equal((await app.api('GET', `/api/groups/${group.id}/members`, { token: outsider.token })).status, 403);
});

test('discovery: search, scopes and pagination', async (t) => {
  const { app, sa, owner } = await scenario(t, { title: 'Alpha Club' });
  for (const title of ['Beta Club', 'Gamma Guild', 'Delta Den']) await app.makeGroup(owner, sa, { title });
  const viewer = await app.register();
  const page1 = await app.api('GET', '/api/groups?limit=2&page=1', { token: viewer.token });
  const page2 = await app.api('GET', '/api/groups?limit=2&page=2', { token: viewer.token });
  assert.equal(page1.body.total, 4);
  assert.equal(page1.body.items.length + page2.body.items.length, 4);
  const search = await app.api('GET', '/api/groups?q=club', { token: viewer.token });
  assert.deepEqual(search.body.items.map((g) => g.title).sort(), ['Alpha Club', 'Beta Club']);
  const regexy = await app.api('GET', `/api/groups?q=${encodeURIComponent('.*')}`, { token: viewer.token });
  assert.equal(regexy.body.total, 0, 'regex characters are escaped');
  assert.equal((await app.api('GET', '/api/groups?scope=mine', { token: viewer.token })).body.total, 0);
  assert.equal((await app.api('GET', '/api/groups?scope=recommended', { token: viewer.token })).body.total, 4);
});

test('Super Admin can delete a group and everything in it', async (t) => {
  const { app, sa, owner, group } = await scenario(t);
  assert.equal((await app.api('DELETE', `/api/groups/${group.id}`, { token: owner.token })).status, 403);
  assert.equal((await app.api('DELETE', `/api/groups/${group.id}`, { token: sa.token })).status, 200);
  assert.equal(await app.ctx.cols.channels.countDocuments({ groupId: group.id }), 0);
  assert.equal(await app.ctx.cols.memberships.countDocuments({ groupId: group.id }), 0);
});

test('members can request a new room; the group admin approves or denies it', async (t) => {
  const { app, owner, group } = await scenario(t);
  const member = await app.register({ email: 'member@test.com' });
  const outsider = await app.register({ email: 'outsider@test.com' });
  await app.joinGroup(member, owner, group);
  const ask = (token, body) => app.api('POST', `/api/groups/${group.id}/room-requests`, { token, body });
  assert.equal((await ask(outsider.token, { name: 'movies' })).status, 403, 'members only');
  assert.equal((await ask(owner.token, { name: 'movies' })).status, 400, 'admins add rooms directly');
  assert.equal((await ask(member.token, { name: '***' })).status, 400);
  assert.equal((await ask(member.token, { name: 'general' })).status, 409, 'room already exists');
  const r = await ask(member.token, { name: 'Movie Night', description: 'Films!' });
  assert.equal(r.status, 201);
  assert.equal(r.body.request.roomName, 'movie-night');
  assert.equal((await ask(member.token, { name: 'movie-night' })).status, 409, 'duplicate pending');
  const inbox = await app.api('GET', '/api/notifications?kind=incoming', { token: owner.token });
  assert.match(inbox.body.items[0].title, /asked for a new room #movie-night/);
  assert.equal((await app.api('POST', `/api/requests/${r.body.request.id}/resolve`, { token: member.token, body: { decision: 'approved' } })).status, 403);
  assert.equal((await app.api('POST', `/api/requests/${r.body.request.id}/resolve`, { token: owner.token, body: { decision: 'approved' } })).status, 200);
  const rooms = await app.api('GET', `/api/groups/${group.id}/channels`, { token: member.token });
  assert.deepEqual(rooms.body.items.map((c) => c.name), ['general', 'movie-night']);
  assert.ok(app.realtime.events.some((e) => e.event === 'channel:created'), 'room list updates live');
  const out = await app.api('GET', '/api/notifications?kind=outgoing', { token: member.token });
  assert.match(out.body.items[0].title, /approved/);
  assert.match(out.body.items[0].body, /^Approved by Olive Owner/);
  const r2 = await ask(member.token, { name: 'off-topic' });
  await app.api('POST', `/api/requests/${r2.body.request.id}/resolve`, { token: owner.token, body: { decision: 'denied', note: 'Too many rooms' } });
  assert.equal((await app.api('GET', `/api/groups/${group.id}/channels`, { token: member.token })).body.items.length, 2);
  const out2 = await app.api('GET', '/api/notifications?kind=outgoing', { token: member.token });
  assert.match(out2.body.items[0].body, /Denied by Olive Owner\. Reason: "Too many rooms"/);
});

test('members can request that a user is banned (with a reason); the group admin decides', async (t) => {
  const { app, sa, owner, group } = await scenario(t);
  const reporter = await app.register({ email: 'reporter@test.com' });
  const troll = await app.register({ email: 'troll@test.com', firstName: 'Tim', lastName: 'Troll' });
  const outsider = await app.register({ email: 'outsider@test.com' });
  await app.joinGroup(reporter, owner, group);
  await app.joinGroup(troll, owner, group);
  const ask = (token, body) => app.api('POST', `/api/groups/${group.id}/ban-requests`, { token, body });
  assert.equal((await ask(outsider.token, { targetId: troll.user.id, reason: 'spamming' })).status, 403, 'members only');
  assert.equal((await ask(reporter.token, { targetId: troll.user.id, reason: 'x' })).status, 400, 'a reason is required');
  assert.equal((await ask(reporter.token, { targetId: reporter.user.id, reason: 'myself' })).status, 400);
  assert.equal((await ask(reporter.token, { targetId: (await app.ctx.cols.users.findOne({ email: 'owner@test.com' })).id, reason: 'the admin' })).status, 400);
  assert.equal((await ask(reporter.token, { targetId: outsider.user.id, reason: 'not a member' })).status, 404);
  const r = await ask(reporter.token, { targetId: troll.user.id, reason: 'Posting spam links' });
  assert.equal(r.status, 201);
  assert.equal((await ask(reporter.token, { targetId: troll.user.id, reason: 'Posting spam links' })).status, 409);
  assert.equal((await app.api('POST', `/api/requests/${r.body.request.id}/resolve`, { token: reporter.token, body: { decision: 'approved' } })).status, 403);
  const queue = await app.api('GET', `/api/requests?box=incoming&status=pending&groupId=${group.id}`, { token: owner.token });
  assert.equal(queue.body.items[0].type, 'user_ban');
  assert.equal((await app.api('POST', `/api/requests/${r.body.request.id}/resolve`, { token: owner.token, body: { decision: 'approved' } })).status, 200);
  assert.equal((await app.api('GET', `/api/groups/${group.id}`, { token: troll.token })).status, 403, 'removed from the group');
  assert.ok(await app.ctx.cols.users.findOne({ email: 'troll@test.com' }), 'still active in the wider system');
  assert.equal((await app.api('POST', `/api/groups/${group.id}/join`, { token: troll.token, body: {} })).status, 403, 'banned');
  const logs = await app.api('GET', '/api/logs?category=safety', { token: sa.token });
  assert.ok(logs.body.items.some((l) => /banned troll@test.com .*requested by Test User/.test(l.message)));
  const out = await app.api('GET', '/api/notifications?kind=outgoing', { token: reporter.token });
  assert.match(out.body.items[0].title, /approved/);
});
