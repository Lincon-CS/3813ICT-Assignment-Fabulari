const { newId } = require('../lib/ids');

/**
 * Record an administrative action in the activity log (shown to the Super Admin).
 * Chat messages are never logged - only admin CRUD actions.
 *
 * @param {object} ctx app context ({ cols, realtime })
 * @param {'user'|'group'|'safety'|'system'} category log filter category
 * @param {string} message human readable description
 * @param {string} [actorEmail] who performed the action
 */
async function logActivity(ctx, category, message, actorEmail = null) {
  await ctx.cols.logs.insertOne({ id: newId(), category, message, actorEmail, createdAt: new Date() });
}

/**
 * Create an inbox notification for one user and push it to them in real time.
 *
 * @param {object} ctx app context
 * @param {string} userEmail recipient
 * @param {{kind: 'incoming'|'outgoing'|'system', title: string, body?: string, requestId?: string, groupId?: string}} data
 */
async function notify(ctx, userEmail, data) {
  const doc = {
    id: newId(),
    userEmail,
    kind: data.kind,
    title: data.title,
    body: data.body || '',
    requestId: data.requestId || null,
    groupId: data.groupId || null,
    read: false,
    createdAt: new Date(),
  };
  await ctx.cols.notifications.insertOne(doc);
  ctx.realtime.emitToUser(userEmail, 'notification:new', {
    id: doc.id,
    kind: doc.kind,
    title: doc.title,
    body: doc.body,
    requestId: doc.requestId,
    createdAt: doc.createdAt,
  });
}

/** Send the same notification to every Super Admin. */
async function notifySuperAdmins(ctx, data) {
  const admins = await ctx.cols.users.find({ role: 'super_admin' }).toArray();
  for (const a of admins) await notify(ctx, a.email, data);
}

/** Send the same notification to every admin of a group. */
async function notifyGroupAdmins(ctx, groupId, data) {
  const admins = await ctx.cols.memberships.find({ groupId, role: 'admin' }).toArray();
  for (const a of admins) await notify(ctx, a.email, data);
}

module.exports = { logActivity, notify, notifySuperAdmins, notifyGroupAdmins };
