/**
 * API-level end-to-end journey: the same story a marker would walk through in
 * the UI, driven through the real HTTP routes and real socket handlers.
 */
const test = require('node:test');
const assert = require('node:assert');
const { startTestApp } = require('./helpers/harness');
const { FakeIo } = require('./helpers/fakeIo');
const { registerSocketHandlers, createRealtime } = require('../src/sockets');

test('E2E: sign up, apply for a group, get approved, join, chat, delete, get banned', async (t) => {
  const app = await startTestApp();
  t.after(app.close);
  const io = new FakeIo();
  app.ctx.realtime = createRealtime(io);
  registerSocketHandlers(io, app.ctx);

  // 1. Two people register; one applies for a community
  const alex = await app.register({ email: 'alex@designers.com', firstName: 'Alex', lastName: 'Rivers', age: 24 });
  const sarah = await app.register({ email: 'sarah@design.com', firstName: 'Sarah', lastName: 'Chen', age: 27 });
  const sa = await app.loginSuperAdmin();
  const apply = await app.api('POST', '/api/requests/group-create', { token: alex.token, body: { title: 'Designers Haven', description: 'A creative sanctuary.', ageLimit: 18, accent: 'sky' } });
  assert.equal(apply.status, 201);

  // 2. Super Admin approves in their queue
  const queue = await app.api('GET', '/api/requests?box=incoming&status=pending', { token: sa.token });
  assert.equal(queue.body.items.length, 1);
  await app.api('POST', `/api/requests/${apply.body.request.id}/resolve`, { token: sa.token, body: { decision: 'approved' } });

  // 3. Sarah discovers the group, requests to join, Alex approves
  const found = await app.api('GET', '/api/groups?q=haven', { token: sarah.token });
  const group = found.body.items[0];
  assert.equal(group.isMember, false);
  const join = await app.api('POST', `/api/groups/${group.id}/join`, { token: sarah.token, body: { message: 'Love UI work' } });
  await app.api('POST', `/api/requests/${join.body.request.id}/resolve`, { token: alex.token, body: { decision: 'approved' } });

  // 4. Alex adds a room; both open it and chat in real time
  const room = (await app.api('POST', `/api/groups/${group.id}/channels`, { token: alex.token, body: { name: 'general-chat' } })).body.channel;
  const a = await io.connect(alex.token);
  const s = await io.connect(sarah.token);
  await a.trigger('channel:join', { channelId: room.id });
  await s.trigger('channel:join', { channelId: room.id });
  assert.equal(a.eventsNamed('presence:joined')[0].user.name, 'Sarah Chen');
  await s.trigger('message:send', { channelId: room.id, text: 'Hey everyone!' });
  assert.equal(a.eventsNamed('message:new')[0].text, 'Hey everyone!');

  // 5. Sarah deletes it; Alex's screen updates
  const sent = a.eventsNamed('message:new')[0];
  await s.trigger('message:delete', { channelId: room.id, messageId: sent.id });
  assert.equal(a.eventsNamed('message:deleted')[0].messageId, sent.id);

  // 6. Alex bans Sarah; she is thrown out and the Super Admin sees the log
  await app.api('POST', `/api/groups/${group.id}/ban`, { token: alex.token, body: { email: 'sarah@design.com', reason: 'Testing ban' } });
  assert.equal(s.eventsNamed('access:revoked').length, 1);
  assert.equal((await s.trigger('message:send', { channelId: room.id, text: 'hello?' })).ok, false);
  const logs = await app.api('GET', '/api/logs', { token: sa.token });
  assert.ok(logs.body.items.some((l) => /banned sarah@design.com/.test(l.message)));
});
