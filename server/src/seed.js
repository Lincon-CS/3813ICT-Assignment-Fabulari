const bcrypt = require('bcryptjs');
const { newId, nextTs } = require('./lib/ids');
const svc = require('./services/groups');
const { logActivity, notify } = require('./services/activity');
const { bootstrapSuperAdmin } = require('./bootstrap');

/** Password used by every demo account. */
const DEMO_PASSWORD = 'Fabulari1';

const DEMO_USERS = [
  ['alex.rivers@designers.com', 'Alex', 'Rivers', 24],
  ['sarah.c@design.com', 'Sarah', 'Chen', 27],
  ['m.sterling@agency.io', 'Marcus', 'Sterling', 21],
  ['vikram@cloudops.net', 'Vikram', 'Mehta', 31],
  ['hikari@animefans.jp', 'Hikari', 'Sato', 19],
  ['teen@example.com', 'Tia', 'Nguyen', 15], // under 16: cannot join the 16+/18+ groups
];

const DEMO_GROUPS = [
  ['Designers Haven', 'A creative sanctuary where pixel pushers and art directors review work, draft assets, and build UI frameworks together.', 18, 'sky', 'alex.rivers@designers.com'],
  ['Coffee & Codex', 'Morning cafe chillouts and evening coding jams. Share your workspace setup, recipes for pour-over coffee, and clean code repos.', 0, 'sun', 'sarah.c@design.com'],
  ["Gamer's Tavern", 'Cooperative guild organizing raids, custom casual map tournaments, and talking hardware specs. 18+ strictly enforced.', 18, 'coral', 'm.sterling@agency.io'],
  ['Philosophy Lounge', 'Deconstruct societal structures, discuss existentialism, debate the rise of intelligent systems. Deep thoughtful readings.', 16, 'navy', 'vikram@cloudops.net'],
  ['The Foodie Club', 'Sharing picture-perfect dinner recipes, restaurant critiques, gourmet recommendations, and kitchen setup tutorials.', 0, 'coral', 'sarah.c@design.com'],
  ['Indie Dev Showcase', 'Solo founders showing off early draft web pages, indie apps, startup decks, and marketing strategy frameworks.', 18, 'sun', 'vikram@cloudops.net'],
];

/**
 * Fill the database with demo data that matches the design documents
 * (Alex Rivers, Sarah Chen, Designers Haven, ...). Optional: the app works
 * without it. Pass { reset: true } to wipe every collection first.
 *
 * @param {object} ctx app context ({ cols, config, realtime })
 * @param {{reset?: boolean}} [opts]
 */
async function seed(ctx, { reset = false } = {}) {
  const { cols, config } = ctx;
  if (reset) {
    for (const c of Object.values(cols)) await c.deleteMany({});
  }
  await bootstrapSuperAdmin(ctx);
  if ((await cols.users.countDocuments({})) > 1) {
    return { seeded: false, reason: 'Database already has users. Run with --reset to start over.' };
  }

  const hash = await bcrypt.hash(DEMO_PASSWORD, config.BCRYPT_ROUNDS);
  for (const [email, firstName, lastName, age] of DEMO_USERS) {
    await cols.users.insertOne({
      id: newId(), email, firstName, lastName, age, passwordHash: hash, role: 'user', avatar: null, avatarVersion: 0,
      theme: { mode: 'light', fontSize: 'md' }, createdAt: new Date(),
    });
  }

  const groups = {};
  for (const [title, description, ageLimit, accent, owner] of DEMO_GROUPS) {
    groups[title] = await svc.createGroup(ctx, { title, description, ageLimit, accent, ownerEmail: owner });
  }
  const designers = groups['Designers Haven'];
  for (const name of ['announcements', 'showcase-feedback', 'inspiration-moodboards']) await svc.createChannel(ctx, designers.id, name);
  await cols.channels.updateOne({ groupId: designers.id, name: 'general' }, { $set: { name: 'general-chat', description: 'Discuss general design inspiration, layout concepts, and branding theories' } });

  await svc.addMember(ctx, designers.id, 'sarah.c@design.com');
  await svc.addMember(ctx, designers.id, 'm.sterling@agency.io');
  await svc.addMember(ctx, groups['Coffee & Codex'].id, 'alex.rivers@designers.com');
  await svc.addMember(ctx, groups['Philosophy Lounge'].id, 'alex.rivers@designers.com');

  // A little chat history in #general-chat
  const general = await cols.channels.findOne({ groupId: designers.id, name: 'general-chat' });
  const sender = async (email) => cols.users.findOne({ email });
  const lines = [
    ['sarah.c@design.com', 'Hey everyone! Just uploaded the early UI wireframes for the Fabulari mobile onboarding flow. What do you think?'],
    ['m.sterling@agency.io', 'Oh, those look incredibly clean! The rounded card containers feel super friendly. Love the playful golden-yellow highlights you used.'],
  ];
  for (const [email, text] of lines) {
    const u = await sender(email);
    await cols.messages.insertOne({ id: newId(), channelId: general.id, groupId: designers.id, senderId: u.id, senderEmail: u.email, senderName: `${u.firstName} ${u.lastName}`, text, image: null, ts: nextTs(), createdAt: new Date() });
  }

  // Pending requests for the inbox / admin console
  const hikari = await sender('hikari@animefans.jp');
  const joinReq = { id: newId(), type: 'group_join', status: 'pending', senderEmail: hikari.email, senderId: hikari.id, senderName: 'Hikari Sato', groupId: designers.id, groupTitle: designers.title, message: 'Hello! I am a graphic designer with 3+ years experience looking to collaborate on UI projects.', createdAt: new Date() };
  await cols.requests.insertOne(joinReq);
  await notify(ctx, 'alex.rivers@designers.com', { kind: 'incoming', title: "Hikari Sato requested to join 'Designers Haven'", body: joinReq.message, requestId: joinReq.id, groupId: designers.id });

  const createReq = { id: newId(), type: 'group_create', status: 'pending', senderEmail: hikari.email, senderId: hikari.id, senderName: 'Hikari Sato', groupTitle: 'Anime Appreciation Collective', groupDescription: 'Community room devoted to discussions of weekly anime seasonal releases, animation drafts feedback, and manga illustration showcases.', ageLimit: 13, accent: 'coral', createdAt: new Date() };
  await cols.requests.insertOne(createReq);
  await notify(ctx, config.SUPER_ADMIN_EMAIL, { kind: 'incoming', title: "Hikari Sato applied to create 'Anime Appreciation Collective'", body: createReq.groupDescription, requestId: createReq.id });
  await logActivity(ctx, 'system', 'Demo data was loaded.', null);
  return { seeded: true, password: DEMO_PASSWORD };
}

module.exports = { seed, DEMO_PASSWORD };
