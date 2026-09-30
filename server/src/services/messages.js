const { newId, nextTs } = require('../lib/ids');
const { HttpError } = require('../lib/errors');
const { parseImageDataUrl } = require('../lib/images');
const { publicMessage } = require('../lib/serialize');
const { getGroup, getMembership } = require('./groups');

const NO_ID = { projection: { _id: 0 } };

/**
 * Check that a user may read/write in a channel: they must be a (non-banned)
 * member of the channel's group and meet its age limit.
 * @returns {Promise<{channel: object, group: object}>}
 */
async function assertCanChat(ctx, user, channelId) {
  if (user.role === 'super_admin') throw new HttpError(403, 'The Super Admin account does not take part in chat.');
  const channel = await ctx.cols.channels.findOne({ id: channelId }, NO_ID);
  if (!channel) throw new HttpError(404, 'That room no longer exists.');
  const group = await getGroup(ctx, channel.groupId);
  const membership = await getMembership(ctx, group.id, user.email);
  if (!membership) throw new HttpError(403, 'Join this community to chat in its rooms.');
  if (user.age < group.ageLimit) throw new HttpError(403, `This community is for ages ${group.ageLimit}+.`);
  return { channel, group };
}

/** The last N (retention limit) messages of a channel, oldest first. */
async function recentMessages(ctx, channelId) {
  const docs = await ctx.cols.messages
    .find({ channelId }, NO_ID)
    .sort({ ts: -1 })
    .limit(ctx.config.MESSAGE_RETENTION)
    .toArray();
  return docs.reverse().map(publicMessage);
}

/**
 * Validate and store a new message, then discard anything older than the last
 * N messages of that channel (the retention rule from the specification).
 * @returns {Promise<object>} the public message to broadcast
 */
async function createMessage(ctx, channel, user, { text, image }) {
  const cleanText =
    typeof text === 'string' ? text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim() : '';
  // Specification: there is no character limit on text messages.
  let imageUrl = null;
  if (image) {
    const parsed = parseImageDataUrl(image);
    if (!parsed.ok) throw new HttpError(400, parsed.error);
    imageUrl = image;
  }
  if (!cleanText && !imageUrl) throw new HttpError(400, 'Write a message or attach an image.');

  const doc = {
    id: newId(),
    channelId: channel.id,
    groupId: channel.groupId,
    senderId: user.id,
    senderEmail: user.email,
    senderName: `${user.firstName} ${user.lastName}`,
    text: cleanText,
    image: imageUrl,
    ts: nextTs(),
    createdAt: new Date(),
  };
  await ctx.cols.messages.insertOne(doc);

  // Retention: keep only the newest N messages in this channel.
  const stale = await ctx.cols.messages
    .find({ channelId: channel.id })
    .sort({ ts: -1 })
    .skip(ctx.config.MESSAGE_RETENTION)
    .toArray();
  if (stale.length) await ctx.cols.messages.deleteMany({ id: { $in: stale.map((m) => m.id) } });

  return publicMessage(doc);
}

/** Delete one of the user's own messages. @returns {Promise<void>} */
async function deleteOwnMessage(ctx, channelId, messageId, user) {
  const msg = await ctx.cols.messages.findOne({ id: messageId, channelId }, NO_ID);
  if (!msg) throw new HttpError(404, 'That message no longer exists.');
  if (msg.senderId !== user.id) throw new HttpError(403, 'You can only delete your own messages.');
  await ctx.cols.messages.deleteOne({ id: messageId });
}

module.exports = { assertCanChat, recentMessages, createMessage, deleteOwnMessage };
