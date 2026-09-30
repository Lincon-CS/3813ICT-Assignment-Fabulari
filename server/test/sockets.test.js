const test = require('node:test');
const assert = require('node:assert');
const { startTestApp } = require('./helpers/harness');
const { FakeIo } = require('./helpers/fakeIo');
const { registerSocketHandlers, createRealtime } = require('../src/sockets');

const PNG = 'data:image/png;base64,' + Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).toString('base64');

/** Scenario: a group with an admin (owner) and one member, wired to a fake Socket.IO server. */
async function scenario(t) {
  const app = await startTestApp();
  t.after(app.close);
  const sa = await app.loginSuperAdmin();
  const owner = await app.register({ email: 'owner@test.com', firstName: 'Olive', lastName: 'Owner' });
  const member = await app.register({ email: 'member@test.com', firstName: 'Mo', lastName: 'Member' });
  const group = await app.makeGroup(owner, sa);
  await app.joinGroup(member, owner, group);
  const channel = (await app.api('GET', `/api/groups/${group.id}`, { token: owner.token })).body.channels[0];
  const io = new FakeIo();
  app.ctx.realtime = createRealtime(io); // use the real facade over the fake server
  registerSocketHandlers(io, app.ctx);
  return { app, io, sa, owner, member, group, channel };
}

test('connection requires a valid token', async (t) => {
  const { io } = await scenario(t);
  await assert.rejects(io.connect('bad-token'), /unauthorized/);
  await assert.rejects(io.connect(undefined), /unauthorized/);
});

test('joining a room returns history, announces presence to others, and leaving announces too', async (t) => {
  const { io, owner, member, channel } = await scenario(t);
  const a = await io.connect(owner.token);
  const b = await io.connect(member.token);
  const joinA = await a.trigger('channel:join', { channelId: channel.id });
  assert.equal(joinA.ok, true);
  assert.deepEqual(joinA.messages, []);
  const joinB = await b.trigger('channel:join', { channelId: channel.id });
  assert.deepEqual(joinB.online.sort(), ['Mo Member', 'Olive Owner']);
  assert.equal(a.eventsNamed('presence:joined')[0].user.name, 'Mo Member', 'A is told B joined');
  assert.equal(b.eventsNamed('presence:joined').length, 0, 'B is not told about itself');
  await b.trigger('channel:leave', {});
  assert.equal(a.eventsNamed('presence:left')[0].user.name, 'Mo Member');
});

test('closing the tab (disconnect) announces that the user left', async (t) => {
  const { io, owner, member, channel } = await scenario(t);
  const a = await io.connect(owner.token);
  const b = await io.connect(member.token);
  await a.trigger('channel:join', { channelId: channel.id });
  await b.trigger('channel:join', { channelId: channel.id });
  b.disconnect();
  assert.equal(a.eventsNamed('presence:left').length, 1);
});

test('messages (text and images) are persisted and broadcast to everyone in the room', async (t) => {
  const { app, io, owner, member, channel } = await scenario(t);
  const a = await io.connect(owner.token);
  const b = await io.connect(member.token);
  await a.trigger('channel:join', { channelId: channel.id });
  await b.trigger('channel:join', { channelId: channel.id });
  const text = await a.trigger('message:send', { channelId: channel.id, text: 'hello room' });
  assert.equal(text.ok, true);
  const img = await b.trigger('message:send', { channelId: channel.id, image: PNG, text: 'look' });
  assert.equal(img.ok, true);
  for (const s of [a, b]) {
    const got = s.eventsNamed('message:new');
    assert.deepEqual(got.map((m) => m.text), ['hello room', 'look']);
    assert.equal(got[1].image, PNG);
    assert.equal(got[0].senderName, 'Olive Owner');
  }
  assert.equal(await app.ctx.cols.messages.countDocuments({ channelId: channel.id }), 2);
});

test('sending is refused when not in the room, with bad images, or empty', async (t) => {
  const { io, owner, channel } = await scenario(t);
  const a = await io.connect(owner.token);
  assert.equal((await a.trigger('message:send', { channelId: channel.id, text: 'x' })).ok, false, 'must join first');
  await a.trigger('channel:join', { channelId: channel.id });
  const bad = await a.trigger('message:send', { channelId: channel.id, image: 'data:image/gif;base64,AAAA' });
  assert.equal(bad.ok, false);
  assert.ok(bad.error);
  assert.equal((await a.trigger('message:send', { channelId: channel.id, text: '   ' })).ok, false);
});

test('outsiders cannot join a room; the Super Admin cannot chat', async (t) => {
  const { app, io, sa, channel } = await scenario(t);
  const outsider = await app.register();
  const o = await io.connect(outsider.token);
  const res = await o.trigger('channel:join', { channelId: channel.id });
  assert.equal(res.ok, false);
  const s = await io.connect(sa.token);
  assert.equal((await s.trigger('channel:join', { channelId: channel.id })).ok, false);
});

test('deleting your own message removes it live for everyone; others cannot delete it', async (t) => {
  const { app, io, owner, member, channel } = await scenario(t);
  const a = await io.connect(owner.token);
  const b = await io.connect(member.token);
  await a.trigger('channel:join', { channelId: channel.id });
  await b.trigger('channel:join', { channelId: channel.id });
  const sent = await a.trigger('message:send', { channelId: channel.id, text: 'oops' });
  const denied = await b.trigger('message:delete', { channelId: channel.id, messageId: sent.message.id });
  assert.equal(denied.ok, false);
  const done = await a.trigger('message:delete', { channelId: channel.id, messageId: sent.message.id });
  assert.equal(done.ok, true);
  assert.equal(b.eventsNamed('message:deleted')[0].messageId, sent.message.id);
  assert.equal(await app.ctx.cols.messages.countDocuments({ channelId: channel.id }), 0);
});

test('new joiners see only the last 5 messages', async (t) => {
  const { io, owner, member, channel } = await scenario(t);
  const a = await io.connect(owner.token);
  await a.trigger('channel:join', { channelId: channel.id });
  for (let i = 1; i <= 7; i++) await a.trigger('message:send', { channelId: channel.id, text: `m${i}` });
  const b = await io.connect(member.token);
  const joined = await b.trigger('channel:join', { channelId: channel.id });
  assert.deepEqual(joined.messages.map((m) => m.text), ['m3', 'm4', 'm5', 'm6', 'm7']);
});

test('banned users are pushed out of live rooms and lose the ability to send', async (t) => {
  const { app, io, owner, member, group, channel } = await scenario(t);
  const a = await io.connect(owner.token);
  const b = await io.connect(member.token);
  await a.trigger('channel:join', { channelId: channel.id });
  await b.trigger('channel:join', { channelId: channel.id });
  const ban = await app.api('POST', `/api/groups/${group.id}/ban`, { token: owner.token, body: { email: 'member@test.com', reason: 'spam' } });
  assert.equal(ban.status, 200);
  assert.equal(b.eventsNamed('access:revoked')[0].groupId, group.id);
  assert.equal(a.eventsNamed('presence:left')[0].user.name, 'Mo Member');
  const send = await b.trigger('message:send', { channelId: channel.id, text: 'still here?' });
  assert.equal(send.ok, false);
});

test('notifications and room list changes are pushed in real time', async (t) => {
  const { app, io, owner, group } = await scenario(t);
  const a = await io.connect(owner.token);
  assert.equal((await a.trigger('group:watch', { groupId: group.id })).ok, true);
  await app.api('POST', `/api/groups/${group.id}/channels`, { token: owner.token, body: { name: 'fresh' } });
  assert.equal(a.eventsNamed('channel:created')[0].channel.name, 'fresh');
  const joiner = await app.register();
  await app.api('POST', `/api/groups/${group.id}/join`, { token: joiner.token, body: {} });
  assert.match(a.eventsNamed('notification:new')[0].title, /requested to join/);
  const outsider = await io.connect(joiner.token);
  assert.equal((await outsider.trigger('group:watch', { groupId: group.id })).ok, false);
});
