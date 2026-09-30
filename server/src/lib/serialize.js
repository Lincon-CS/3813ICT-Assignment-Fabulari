/**
 * Functions that turn database documents into the JSON the API returns.
 * They pick fields explicitly, so secrets (password hashes, avatar bytes,
 * Mongo _id) can never leak by accident.
 */

/** Map internal user role + admin flag to the role label used by the client. */
function roleKey(user, isGroupAdmin) {
  if (user.role === 'super_admin') return 'super_admin';
  return isGroupAdmin ? 'group_admin' : 'user';
}

/** Public representation of a user (safe to send to the client). */
function publicUser(user, isGroupAdmin = false) {
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    age: user.age,
    role: roleKey(user, isGroupAdmin),
    avatarUrl: `/api/avatars/${user.id}?v=${user.avatarVersion || 0}`,
    hasAvatar: Boolean(user.avatar),
    theme: user.theme || { mode: 'light', fontSize: 'md' },
    createdAt: user.createdAt,
  };
}

/** Minimal user info shown to other members (no email/age). */
function memberUser(user, membership) {
  return {
    id: user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    avatarUrl: `/api/avatars/${user.id}?v=${user.avatarVersion || 0}`,
    isAdmin: membership.role === 'admin',
    joinedAt: membership.joinedAt,
  };
}

/** Public representation of a group with the viewer's relationship to it. */
function publicGroup(group, viewer = {}) {
  return {
    id: group.id,
    title: group.title,
    description: group.description,
    ageLimit: group.ageLimit,
    accent: group.accent,
    memberCount: group.memberCount || 0,
    createdAt: group.createdAt,
    isMember: Boolean(viewer.isMember),
    isAdmin: Boolean(viewer.isAdmin),
    hasPendingRequest: Boolean(viewer.hasPendingRequest),
    ageEligible: viewer.ageEligible !== false,
  };
}

/** Public representation of a chat room. */
function publicChannel(channel) {
  return {
    id: channel.id,
    groupId: channel.groupId,
    name: channel.name,
    description: channel.description || '',
    createdAt: channel.createdAt,
  };
}

/** Public representation of a chat message. */
function publicMessage(msg) {
  return {
    id: msg.id,
    channelId: msg.channelId,
    senderId: msg.senderId,
    senderEmail: msg.senderEmail,
    senderName: msg.senderName,
    text: msg.text || '',
    image: msg.image || null,
    createdAt: msg.createdAt instanceof Date ? msg.createdAt.toISOString() : msg.createdAt,
  };
}

/** Public representation of an admin request. */
function publicRequest(r) {
  return {
    id: r.id,
    type: r.type,
    status: r.status,
    senderEmail: r.senderEmail,
    senderName: r.senderName,
    senderAvatarUrl: r.senderId ? `/api/avatars/${r.senderId}` : null,
    groupId: r.groupId || null,
    groupTitle: r.groupTitle || null,
    groupDescription: r.groupDescription || null,
    ageLimit: r.ageLimit ?? null,
    accent: r.accent || null,
    message: r.message || '',
    targetEmail: r.targetEmail || null,
    targetName: r.targetName || null,
    roomName: r.roomName || null,
    roomDescription: r.roomDescription || null,
    reason: r.reason || '',
    resolvedBy: r.resolvedBy || null,
    resolutionNote: r.resolutionNote || '',
    createdAt: r.createdAt,
    resolvedAt: r.resolvedAt || null,
  };
}

module.exports = { roleKey, publicUser, memberUser, publicGroup, publicChannel, publicMessage, publicRequest };
