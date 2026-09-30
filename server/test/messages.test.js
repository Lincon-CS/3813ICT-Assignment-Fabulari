const test = require('node:test');
const assert = require('node:assert');
const { startTestApp } = require('./helpers/harness');
const { createMessage, recentMessages } = require('../src/services/messages');

const PNG = 'data:image/png;base64,' + Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).toString('base64');

async function scenario(t) {
  const app = await startTestApp();
  t.after(app.close);
  const sa = await app.loginSuperAdmin();
  const owner = await app.register({ email: 'owner@test.com' });
  const group = await app.makeGroup(owner, sa);
  const detail = await app.api('GET', `/api/groups/${group.id}`, { token: owner.token });
  const channel = detail.body.channels[0];
  const ownerDoc = await app.ctx.cols.users.findOne({ email: 'owner@test.com' });
  return { app, sa, owner, group, channel, ownerDoc };
}

test('retention: only the last 5 messages of a channel are stored, oldest first', async (t) => {
  const { app, channel, ownerDoc } = await scenario(t);
  for (let i = 1; i <= 8; i++) await createMessage(app.ctx, channel, ownerDoc, { text: `msg ${i}` });
  const stored = await app.ctx.cols.messages.countDocuments({ channelId: channel.id });
  assert.equal(stored, 5);
  const recent = await recentMessages(app.ctx, channel.id);
  assert.deepEqual(recent.map((m) => m.text), ['msg 4', 'msg 5', 'msg 6', 'msg 7', 'msg 8']);
});

test('retention is per channel', async (t) => {
  const { app, owner, group, channel, ownerDoc } = await scenario(t);
  const other = (await app.api('POST', `/api/groups/${group.id}/channels`, { token: owner.token, body: { name: 'other' } })).body.channel;
  for (let i = 0; i < 6; i++) await createMessage(app.ctx, channel, ownerDoc, { text: `a${i}` });
  await createMessage(app.ctx, other, ownerDoc, { text: 'lonely' });
  assert.equal((await recentMessages(app.ctx, other.id)).length, 1);
  assert.equal((await recentMessages(app.ctx, channel.id)).length, 5);
});

test('message validation: empty refused, NO length limit, control characters stripped, images checked', async (t) => {
  const { app, channel, ownerDoc } = await scenario(t);
  await assert.rejects(createMessage(app.ctx, channel, ownerDoc, { text: '   ' }), /Write a message/);
  const long = await createMessage(app.ctx, channel, ownerDoc, { text: 'x'.repeat(5000) });
  assert.equal(long.text.length, 5000, 'the specification sets no character limit');
  await assert.rejects(createMessage(app.ctx, channel, ownerDoc, { image: 'data:image/png;base64,AAAA' }), /match|malformed|empty/i);
  const m = await createMessage(app.ctx, channel, ownerDoc, { text: 'hi\u0000there', image: PNG });
  assert.equal(m.text, 'hithere');
  assert.equal(m.image, PNG);
});

test('links are stored as plain text, never transformed into HTML', async (t) => {
  const { app, channel, ownerDoc } = await scenario(t);
  const m = await createMessage(app.ctx, channel, ownerDoc, { text: 'see https://evil.example/x <a href="x">y</a>' });
  assert.equal(m.text, 'see https://evil.example/x <a href="x">y</a>');
});

test('history + delete over REST: members only, own messages only', async (t) => {
  const { app, owner, group, channel, ownerDoc } = await scenario(t);
  const member = await app.register();
  await app.joinGroup(member, owner, group);
  const outsider = await app.register();
  const mine = await createMessage(app.ctx, channel, ownerDoc, { text: 'owner says hi' });
  assert.equal((await app.api('GET', `/api/channels/${channel.id}/messages`, { token: outsider.token })).status, 403);
  const hist = await app.api('GET', `/api/channels/${channel.id}/messages`, { token: member.token });
  assert.equal(hist.body.items.length, 1);
  const forbidden = await app.api('DELETE', `/api/channels/${channel.id}/messages/${mine.id}`, { token: member.token });
  assert.equal(forbidden.status, 403);
  const ok = await app.api('DELETE', `/api/channels/${channel.id}/messages/${mine.id}`, { token: owner.token });
  assert.equal(ok.status, 200);
  assert.ok(app.realtime.events.some((e) => e.event === 'message:deleted' && e.payload.messageId === mine.id), 'broadcast to the room');
  assert.equal((await app.api('DELETE', `/api/channels/${channel.id}/messages/${mine.id}`, { token: owner.token })).status, 404);
});

test('Super Admin has no access to chat', async (t) => {
  const { app, sa, channel } = await scenario(t);
  assert.equal((await app.api('GET', `/api/channels/${channel.id}/messages`, { token: sa.token })).status, 403);
});
