const { newId, isDuplicateKey } = require('../lib/ids');
const { HttpError } = require('../lib/errors');
const { logActivity, notify } = require('./activity');

const NO_ID = { projection: { _id: 0 } };
const MAX_CHANNELS_PER_GROUP = 20;

/** Fetch a group by id or throw a 404. */
async function getGroup(ctx, groupId) {
  const group = await ctx.cols.groups.findOne({ id: groupId }, NO_ID);
  if (!group) throw new HttpError(404, 'That community could not be found.');
  return group;
}

/** Fetch a user's membership of a group (or null). */
async function getMembership(ctx, groupId, email) {
  return ctx.cols.memberships.findOne({ groupId, email }, NO_ID);
}

/** Throw 403 unless the user is an admin of the group. */
async function assertGroupAdmin(ctx, groupId, user) {
  const m = await getMembership(ctx, groupId, user.email);
  if (!m || m.role !== 'admin') throw new HttpError(403, 'Only group admins can do that.');
  return m;
}

/** Throw 403 unless the user is a member of the group. */
async function assertMember(ctx, groupId, user) {
  const m = await getMembership(ctx, groupId, user.email);
  if (!m) throw new HttpError(403, 'Join this community to see its rooms.');
  return m;
}

/** True when the user is an admin of at least one group. */
async function isGroupAdminAnywhere(ctx, email) {
  return (await ctx.cols.memberships.countDocuments({ email, role: 'admin' })) > 0;
}

/**
 * Create a group with a default "general" room and make `ownerEmail` its admin.
 * @returns {Promise<object>} the created group document
 */
async function createGroup(ctx, { title, description, ageLimit, accent, ownerEmail }) {
  const group = {
    id: newId(),
    title: title.trim(),
    titleLower: title.trim().toLowerCase(),
    description: description.trim(),
    ageLimit: Number(ageLimit),
    accent,
    memberCount: 1,
    createdBy: ownerEmail,
    createdAt: new Date(),
  };
  try {
    await ctx.cols.groups.insertOne(group);
  } catch (err) {
    if (isDuplicateKey(err)) throw new HttpError(409, 'A community with that title already exists.');
    throw err;
  }
  await ctx.cols.memberships.insertOne({
    id: newId(),
    groupId: group.id,
    email: ownerEmail,
    role: 'admin',
    joinedAt: new Date(),
  });
  await createChannel(ctx, group.id, 'general', 'Say hello and chat about anything.');
  return group;
}

/** Create a room inside a group. */
async function createChannel(ctx, groupId, name, description = '') {
  const channel = { id: newId(), groupId, name, description, createdAt: new Date() };
  await ctx.cols.channels.insertOne(channel);
  return channel;
}

/** Add a user to a group as a normal member and bump the member counter. */
async function addMember(ctx, groupId, email, role = 'member') {
  try {
    await ctx.cols.memberships.insertOne({ id: newId(), groupId, email, role, joinedAt: new Date() });
  } catch (err) {
    if (isDuplicateKey(err)) throw new HttpError(409, 'Already a member of this community.');
    throw err;
  }
  await ctx.cols.groups.updateOne({ id: groupId }, { $inc: { memberCount: 1 } });
}

/** Remove a membership, decrement the counter and kick the user from live rooms. */
async function removeMember(ctx, groupId, email) {
  const res = await ctx.cols.memberships.deleteOne({ groupId, email });
  if (res.deletedCount) await ctx.cols.groups.updateOne({ id: groupId }, { $inc: { memberCount: -1 } });
  const channels = await ctx.cols.channels.find({ groupId }).toArray();
  await ctx.realtime.kickUser(email, groupId, channels.map((c) => c.id));
}

/** Count how many admins a group has. */
async function countAdmins(ctx, groupId) {
  return ctx.cols.memberships.countDocuments({ groupId, role: 'admin' });
}

/** Delete a group and everything that belongs to it. */
async function deleteGroupCascade(ctx, groupId) {
  const channels = await ctx.cols.channels.find({ groupId }).toArray();
  const channelIds = channels.map((c) => c.id);
  if (channelIds.length) await ctx.cols.messages.deleteMany({ channelId: { $in: channelIds } });
  await ctx.cols.channels.deleteMany({ groupId });
  await ctx.cols.memberships.deleteMany({ groupId });
  await ctx.cols.bans.deleteMany({ groupId });
  await ctx.cols.requests.deleteMany({ groupId, status: 'pending' });
  await ctx.cols.groups.deleteOne({ id: groupId });
  ctx.realtime.emitToGroup(groupId, 'group:deleted', { groupId });
}

/**
 * Permanently delete a user. Groups they solely administer are handed to the
 * longest-standing member, or deleted when nobody else is in them.
 */
async function deleteUserCascade(ctx, user) {
  const memberships = await ctx.cols.memberships.find({ email: user.email }).toArray();
  for (const m of memberships) {
    if (m.role === 'admin' && (await countAdmins(ctx, m.groupId)) <= 1) {
      const successor = await ctx.cols.memberships
        .find({ groupId: m.groupId, email: { $ne: user.email } })
        .sort({ joinedAt: 1 })
        .limit(1)
        .toArray();
      if (successor.length) {
        await ctx.cols.memberships.updateOne({ groupId: m.groupId, email: successor[0].email }, { $set: { role: 'admin' } });
      } else {
        await deleteGroupCascade(ctx, m.groupId);
        continue;
      }
    }
    await ctx.cols.memberships.deleteOne({ groupId: m.groupId, email: user.email });
    await ctx.cols.groups.updateOne({ id: m.groupId }, { $inc: { memberCount: -1 } });
  }
  await ctx.cols.messages.deleteMany({ senderEmail: user.email });
  await ctx.cols.notifications.deleteMany({ userEmail: user.email });
  await ctx.cols.requests.deleteMany({ senderEmail: user.email, status: 'pending' });
  await ctx.cols.users.deleteOne({ id: user.id });
  ctx.realtime.disconnectUser(user.email);
}

/**
 * Titles of groups this user solely administers AND that still have other members.
 * Such a user must appoint a successor before deleting their account. (A group where
 * they are the only member simply disappears with them.)
 */
async function soleAdminGroups(ctx, email) {
  const mine = await ctx.cols.memberships.find({ email, role: 'admin' }).toArray();
  const titles = [];
  for (const m of mine) {
    const others = await ctx.cols.memberships.countDocuments({ groupId: m.groupId, email: { $ne: email } });
    if (others > 0 && (await countAdmins(ctx, m.groupId)) <= 1) {
      const g = await ctx.cols.groups.findOne({ id: m.groupId }, NO_ID);
      if (g) titles.push(g.title);
    }
  }
  return titles;
}

/**
 * Ban a member from ONE group (they stay active in the wider system): remove them,
 * record the ban, write the audit log and tell them.
 * @param {string} via optional note for the log, e.g. "requested by Sam"
 */
async function banMember(ctx, group, email, reason, actor, via = '') {
  await removeMember(ctx, group.id, email);
  try {
    await ctx.cols.bans.insertOne({ id: newId(), groupId: group.id, email, reason, bannedBy: actor.email, createdAt: new Date() });
  } catch (err) {
    if (!isDuplicateKey(err)) throw err;
  }
  await logActivity(ctx, 'safety', `Group admin ${actor.firstName} banned ${email} from '${group.title}'${via ? ` (${via})` : ''}.`, actor.email);
  await notify(ctx, email, { kind: 'system', title: `You were banned from '${group.title}'`, body: reason, groupId: group.id });
}

module.exports = {
  MAX_CHANNELS_PER_GROUP,
  soleAdminGroups,
  banMember,
  getGroup,
  getMembership,
  assertGroupAdmin,
  assertMember,
  isGroupAdminAnywhere,
  createGroup,
  createChannel,
  addMember,
  removeMember,
  countAdmins,
  deleteGroupCascade,
  deleteUserCascade,
};
