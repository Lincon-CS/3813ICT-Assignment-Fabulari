const { HttpError } = require('../lib/errors');
const { publicChannel } = require('../lib/serialize');
const { logActivity, notify } = require('./activity');
const svc = require('./groups');

const NO_ID = { projection: { _id: 0 } };

/** Request types that the admins of a group review (everything else goes to the Super Admin). */
const GROUP_ADMIN_TYPES = ['group_join', 'room_create', 'user_ban'];

/**
 * Build the MongoDB filter for the requests that a user must act on:
 *  - Super Admin: group creation + user deletion requests
 *  - Group admin: join / new-room / ban requests for the groups they administer
 * @returns {Promise<object|null>} filter, or null when the user has nothing to review
 */
async function incomingFilter(ctx, user) {
  if (user.role === 'super_admin') return { type: { $in: ['group_create', 'user_delete'] } };
  const adminOf = await ctx.cols.memberships.find({ email: user.email, role: 'admin' }).toArray();
  if (!adminOf.length) return null;
  return { type: { $in: GROUP_ADMIN_TYPES }, groupId: { $in: adminOf.map((m) => m.groupId) } };
}

/**
 * Checks that must pass BEFORE an approval is recorded, so a failure leaves the
 * request pending (the reviewer can then deny it instead).
 */
async function precheckApproval(ctx, request, group, sender) {
  if (request.type === 'group_join') {
    if (!sender) throw new HttpError(409, 'That user no longer exists. Deny the request instead.');
    if (sender.age < group.ageLimit) throw new HttpError(409, `That user is under the ${group.ageLimit}+ age limit. Deny the request instead.`);
  } else if (request.type === 'room_create') {
    const channels = await ctx.cols.channels.find({ groupId: group.id }).toArray();
    if (channels.some((c) => c.name === request.roomName)) throw new HttpError(409, 'A room with that name already exists. Deny the request instead.');
    if (channels.length >= svc.MAX_CHANNELS_PER_GROUP) throw new HttpError(409, `This community already has ${svc.MAX_CHANNELS_PER_GROUP} rooms. Deny the request instead.`);
  } else if (request.type === 'user_ban') {
    const m = await svc.getMembership(ctx, group.id, request.targetEmail);
    if (!m) throw new HttpError(409, 'That person is no longer a member. Deny the request instead.');
    if (m.role === 'admin') throw new HttpError(409, 'That person is an admin now. Deny the request instead.');
  }
}

/**
 * Approve or deny a request, perform the side effects and notify the sender.
 * The sender ALWAYS gets a message back with the outcome (and the reviewer's reason).
 *
 * @param {object} ctx app context
 * @param {object} reviewer the user resolving the request
 * @param {string} requestId request id
 * @param {'approved'|'denied'} decision
 * @param {string} note optional reason shown to the requester
 * @returns {Promise<object>} the updated request document
 */
async function resolveRequest(ctx, reviewer, requestId, decision, note = '') {
  if (!['approved', 'denied'].includes(decision)) throw new HttpError(400, 'Decision must be approved or denied.');
  if (String(note).length > 250) throw new HttpError(400, 'Notes must be 250 characters or fewer.');
  const request = await ctx.cols.requests.findOne({ id: requestId }, NO_ID);
  if (!request) throw new HttpError(404, 'That request no longer exists.');
  if (request.status !== 'pending') throw new HttpError(409, `That request was already ${request.status}.`);

  // ---- authorisation ----
  const isGroupType = GROUP_ADMIN_TYPES.includes(request.type);
  if (isGroupType) await svc.assertGroupAdmin(ctx, request.groupId, reviewer);
  else if (reviewer.role !== 'super_admin') throw new HttpError(403, 'Only the Super Admin can review this request.');

  // ---- pre-checks for approvals ----
  const sender = await ctx.cols.users.findOne({ email: request.senderEmail }, NO_ID);
  let group = null;
  if (isGroupType) {
    group = await svc.getGroup(ctx, request.groupId);
    if (decision === 'approved') await precheckApproval(ctx, request, group, sender);
  }

  // ---- claim the request atomically so two reviewers cannot both act on it ----
  const reviewerName = `${reviewer.firstName} ${reviewer.lastName}`;
  const claim = await ctx.cols.requests.updateOne(
    { id: requestId, status: 'pending' },
    { $set: { status: decision, resolvedBy: reviewerName, resolvedAt: new Date(), resolutionNote: String(note).trim() } },
  );
  if (!claim.matchedCount) throw new HttpError(409, 'That request was just handled by someone else.');

  // ---- side effects ----
  const approved = decision === 'approved';
  let outgoingTitle = '';
  if (request.type === 'group_join') {
    if (approved) {
      try {
        await svc.addMember(ctx, group.id, request.senderEmail);
      } catch (err) {
        if (!(err instanceof HttpError && err.status === 409)) throw err; // already a member is fine
      }
      await logActivity(ctx, 'group', `${request.senderName} joined '${group.title}' (approved by ${reviewerName}).`, reviewer.email);
    } else {
      await logActivity(ctx, 'group', `Join request from ${request.senderName} for '${group.title}' was denied by ${reviewerName}.`, reviewer.email);
    }
    outgoingTitle = `Your request to join '${group.title}' was ${decision}`;
  } else if (request.type === 'room_create') {
    if (approved) {
      const channel = await svc.createChannel(ctx, group.id, request.roomName, request.roomDescription || '');
      ctx.realtime.emitToGroup(group.id, 'channel:created', { channel: publicChannel(channel) });
      await logActivity(ctx, 'group', `Room #${request.roomName} was created in '${group.title}' (requested by ${request.senderName}, approved by ${reviewerName}).`, reviewer.email);
    } else {
      await logActivity(ctx, 'group', `Room request #${request.roomName} in '${group.title}' was denied by ${reviewerName}.`, reviewer.email);
    }
    outgoingTitle = `Your room request '#${request.roomName}' was ${decision}`;
  } else if (request.type === 'user_ban') {
    if (approved) {
      await svc.banMember(ctx, group, request.targetEmail, request.reason, reviewer, `requested by ${request.senderName}`);
    } else {
      await logActivity(ctx, 'safety', `Ban request about ${request.targetName} in '${group.title}' was denied by ${reviewerName}.`, reviewer.email);
    }
    outgoingTitle = `Your ban request about ${request.targetName} was ${decision}`;
  } else if (request.type === 'group_create') {
    if (approved) {
      try {
        const created = await svc.createGroup(ctx, {
          title: request.groupTitle,
          description: request.groupDescription,
          ageLimit: request.ageLimit,
          accent: request.accent || 'sky',
          ownerEmail: request.senderEmail,
        });
        await ctx.cols.requests.updateOne({ id: requestId }, { $set: { groupId: created.id } });
        await logActivity(ctx, 'group', `New group '${created.title}' was successfully created by applicant ${request.senderName}.`, reviewer.email);
      } catch (err) {
        // Roll the request back to pending so the Super Admin can deny it instead.
        await ctx.cols.requests.updateOne({ id: requestId }, { $set: { status: 'pending' } });
        throw err;
      }
    } else {
      await logActivity(ctx, 'group', `Group creation request '${request.groupTitle}' rejected${note ? `: ${note}` : '.'}`, reviewer.email);
    }
    outgoingTitle = `Your group '${request.groupTitle}' was ${decision}`;
  } else if (request.type === 'user_delete') {
    if (approved) {
      const target = await ctx.cols.users.findOne({ email: request.targetEmail }, NO_ID);
      if (target && target.role !== 'super_admin') await svc.deleteUserCascade(ctx, target);
      await logActivity(ctx, 'safety', `Super Admin ${reviewer.firstName} banned user ${request.targetName || request.targetEmail} on request from ${request.groupTitle} team.`, reviewer.email);
    } else {
      await logActivity(ctx, 'safety', `Deletion report for ${request.targetName || request.targetEmail} was denied by ${reviewer.firstName}.`, reviewer.email);
    }
    outgoingTitle = `Your report about ${request.targetName || request.targetEmail} was ${decision}`;
  }

  // The requester (if still around) always hears back in their inbox, in real time.
  if (sender) {
    await notify(ctx, request.senderEmail, {
      kind: 'outgoing',
      title: outgoingTitle,
      body: `${approved ? 'Approved' : 'Denied'} by ${reviewerName}.${note ? ` Reason: "${note}"` : ''}`,
      requestId,
      groupId: group?.id || request.groupId || null,
    });
  }
  // Clear the reviewers' "new request" notifications for this request.
  await ctx.cols.notifications.updateMany({ requestId, kind: 'incoming' }, { $set: { read: true } });
  return ctx.cols.requests.findOne({ id: requestId }, NO_ID);
}

module.exports = { incomingFilter, resolveRequest };
