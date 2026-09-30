const test = require('node:test');
const assert = require('node:assert');
const v = require('../src/lib/validate');
const { signToken, verifyToken } = require('../src/lib/token');
const { parseImageDataUrl } = require('../src/lib/images');
const { createLimiter } = require('../src/lib/rateLimit');
const { defaultAvatarSvg } = require('../src/lib/avatar');
const { nextTs, escapeRegex } = require('../src/lib/ids');

// ---------- validators ----------
test('password rule: 8+ characters (any) with an uppercase letter', () => {
  assert.equal(v.passwordError('Password1'), null);
  assert.ok(v.passwordError('password1'), 'needs uppercase');
  assert.ok(v.passwordError('Pass1'), 'too short');
  assert.equal(v.passwordError('Passw0rd!?'), null, 'symbols are allowed');
  assert.ok(v.passwordError('P' + 'a'.repeat(72)), 'over the bcrypt 72 limit');
  assert.ok(v.passwordError(''), 'required');
});

test('email validation', () => {
  assert.equal(v.emailError('a@b.co'), null);
  for (const bad of ['', 'nope', 'a@b', 'a b@c.com', undefined]) assert.ok(v.emailError(bad), String(bad));
});

test('age validation enforces whole numbers between 13 and 120', () => {
  assert.equal(v.ageError(24), null);
  assert.equal(v.ageError('24'), null);
  assert.ok(v.ageError(12));
  assert.ok(v.ageError(12.5));
  assert.ok(v.ageError(121));
  assert.ok(v.ageError(''));
});

test('group title max 30 and description max 250', () => {
  assert.equal(v.groupTitleError('x'.repeat(30)), null);
  assert.ok(v.groupTitleError('x'.repeat(31)));
  assert.equal(v.groupDescriptionError('y'.repeat(250)), null);
  assert.ok(v.groupDescriptionError('y'.repeat(251)));
  assert.ok(v.groupTitleError('   '));
});

test('age limit and accent must come from the allowed lists', () => {
  assert.equal(v.ageLimitError(18), null);
  assert.equal(v.ageLimitError('0'), null);
  assert.ok(v.ageLimitError(17));
  assert.equal(v.accentError('sky'), null);
  assert.ok(v.accentError('pink'));
});

test('channel names are normalised to slugs and validated', () => {
  assert.equal(v.normalizeChannelName('  #General Chat '), 'general-chat');
  assert.equal(v.channelNameError('general-chat'), null);
  assert.ok(v.channelNameError('bad/name'));
  assert.ok(v.channelNameError(''));
  assert.ok(v.channelNameError('a'.repeat(31)));
});

test('collect returns only failing fields', () => {
  assert.equal(v.collect({ a: null, b: null }), null);
  assert.deepEqual(v.collect({ a: null, b: 'bad' }), { b: 'bad' });
});

// ---------- tokens ----------
test('tokens verify, and tampering / wrong secret / expiry are rejected', () => {
  const token = signToken({ sub: 'u1' }, 'secret', 60);
  assert.equal(verifyToken(token, 'secret').sub, 'u1');
  assert.equal(verifyToken(token, 'other'), null);
  const [h, p, s] = token.split('.');
  const forged = Buffer.from(JSON.stringify({ sub: 'admin', exp: 9999999999 })).toString('base64url');
  assert.equal(verifyToken(`${h}.${forged}.${s}`, 'secret'), null);
  assert.equal(verifyToken(signToken({ sub: 'u1' }, 'secret', -10), 'secret'), null);
  assert.equal(verifyToken('garbage', 'secret'), null);
  assert.equal(verifyToken(undefined, 'secret'), null);
});

// ---------- images ----------
const PNG = 'data:image/png;base64,' + Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).toString('base64');
test('image validation accepts PNG/JPEG/GIF only, checks magic bytes and the 2MB limit', () => {
  assert.equal(parseImageDataUrl(PNG).ok, true);
  assert.equal(parseImageDataUrl('data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0]).toString('base64')).ok, true);
  assert.equal(parseImageDataUrl('data:image/gif;base64,' + Buffer.from('GIF89a').toString('base64')).ok, true);
  assert.equal(parseImageDataUrl('data:image/webp;base64,AAAA').ok, false);
  assert.equal(parseImageDataUrl('data:text/html;base64,PGI+').ok, false);
  assert.equal(parseImageDataUrl('data:image/png;base64,' + Buffer.from('not a png').toString('base64')).ok, false, 'magic bytes must match');
  assert.equal(parseImageDataUrl('hello').ok, false);
  const big = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(2 * 1024 * 1024)]);
  assert.equal(parseImageDataUrl('data:image/png;base64,' + big.toString('base64')).ok, false, '>2MB rejected');
  const header = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  const exactly = Buffer.concat([header, Buffer.alloc(2 * 1024 * 1024 - 4)]);
  const under = Buffer.concat([header, Buffer.alloc(2 * 1024 * 1024 - 5)]);
  assert.equal(parseImageDataUrl('data:image/png;base64,' + exactly.toString('base64')).ok, false, 'exactly 2MB is NOT "less than 2MB"');
  assert.equal(parseImageDataUrl('data:image/png;base64,' + under.toString('base64')).ok, true, 'just under 2MB is fine');
});

// ---------- misc ----------
test('rate limiter locks after max failures and resets on success', () => {
  const l = createLimiter({ max: 2, windowMs: 1000 });
  l.check('k');
  l.fail('k');
  l.fail('k');
  assert.throws(() => l.check('k'), /Too many failed attempts/);
  l.reset('k');
  assert.doesNotThrow(() => l.check('k'));
});

test('message timestamps are strictly increasing', () => {
  const a = nextTs(), b = nextTs(), c = nextTs();
  assert.ok(a < b && b < c);
});

test('escapeRegex neutralises regex metacharacters', () => {
  assert.equal(new RegExp(escapeRegex('a.b*c')).test('aXbbc'), false);
  assert.equal(new RegExp(escapeRegex('a.b*c')).test('a.b*c'), true);
});

test('default avatar is an SVG with the user initials', () => {
  const svg = defaultAvatarSvg({ id: '1', firstName: 'Alex', lastName: 'Rivers' });
  assert.match(svg, /<svg/);
  assert.match(svg, />AR</);
});
