const { verifyToken } = require('./lib/token');
const { publicUser } = require('./lib/serialize');
const { assertCanChat, recentMessages, createMessage, deleteOwnMessage } = require('./services/messages');
const { getMembership } = require('./services/groups');
const { createLimiter } = require('./lib/rateLimit');

const NO_ID = { projection: { _id: 0 } };
const userRoom = (email) => `user:${email}`;
const channelRoom = (id) => `channel:${id}`;
const groupRoom = (id) => `group:${id}`;

/**
 * Build the "realtime" facade used by REST routes/services to push events to
 * connected clients without depending on socket.io directly.
 * @param {object} io a socket.io Server
 */
function createRealtime(io) {
  return {
    /** Push an event to every socket a user has open. */
    emitToUser(email, event, payload) {
      io.to(userRoom(email)).emit(event, payload);
    },
    /** Push an event to everyone watching a group (room list changes etc). */
    emitToGroup(groupId, event, payload) {
      io.to(groupRoom(groupId)).emit(event, payload);
    },
    /** Push an event to everyone currently inside a channel. */
    emitToChannel(channelId, event, payload) {
      io.to(channelRoom(channelId)).emit(event, payload);
    },
    /**
     * Remove a user from a group's live rooms (used when banned/removed) and
     * tell their client to leave.
     */
    async kickUser(email, groupId, channelIds) {
      const sockets = await io.in(userRoom(email)).fetchSockets();
      for (const s of sockets) {
        for (const cid of channelIds) {
          if (s.rooms.has(channelRoom(cid))) {
            s.leave(channelRoom(cid));
            io.to(channelRoom(cid)).emit('presence:left', { channelId: cid, user: s.data.user, at: new Date().toISOString() });
            if (s.data.channelId === cid) s.data.channelId = null;
          }
        }
        s.leave(groupRoom(groupId));
      }
      io.to(userRoom(email)).emit('access:revoked', { groupId });
    },
    /** Disconnect every socket of a deleted user. */
    disconnectUser(email) {
      io.in(userRoom(email)).disconnectSockets(true);
    },
  };
}

/**
 * Register Socket.IO authentication and all chat event handlers.
 *
 * Events (client -> server):  channel:join, channel:leave, message:send,
 *                             message:delete, group:watch
 * Events (server -> client):  presence:joined, presence:left, message:new,
 *                             message:deleted, notification:new,
 *                             channel:created, channel:deleted, group:updated,
 *                             group:deleted, access:revoked
 *
 * @param {object} io socket.io Server (or a compatible fake in tests)
 * @param {object} ctx app context ({ cols, config, realtime })
 */
function registerSocketHandlers(io, ctx) {
  // ---- authenticate every connection using the same token as the REST API ----
  io.use(async (socket, next) => {
    try {
      const claims = verifyToken(socket.handshake.auth?.token, ctx.config.JWT_SECRET);
      const user = claims && (await ctx.cols.users.findOne({ id: claims.sub }, NO_ID));
      if (!user) return next(new Error('unauthorized'));
      socket.data.userDoc = user;
      socket.data.user = { id: user.id, email: user.email, name: `${user.firstName} ${user.lastName}` };
      next();
    } catch (err) {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    socket.join(userRoom(user.email)); // personal room for notifications
    const sendLimiter = createLimiter({ max: 15, windowMs: 10 * 1000 }); // 15 messages / 10s

    /** Leave the channel this socket is in (if any) and announce it to the others. */
    function leaveCurrentChannel() {
      const channelId = socket.data.channelId;
      if (!channelId) return;
      socket.leave(channelRoom(channelId));
      socket.data.channelId = null;
      socket.to(channelRoom(channelId)).emit('presence:left', { channelId, user, at: new Date().toISOString() });
    }

    /** Reply to an ack callback (if the client supplied one). */
    const reply = (ack, payload) => typeof ack === 'function' && ack(payload);
    /** Turn a thrown error into a friendly ack. */
    const fail = (ack, err) => reply(ack, { ok: false, error: err.status ? err.message : 'Something went wrong.' });

    // A user opens a room: check access, join the room, announce, return history.
    socket.on('channel:join', async (payload, ack) => {
      try {
        const fresh = await ctx.cols.users.findOne({ id: user.id }, NO_ID); // re-read: age/role may have changed
        if (!fresh) throw Object.assign(new Error('Account not found.'), { status: 401 });
        const { channel } = await assertCanChat(ctx, fresh, payload?.channelId);
        if (socket.data.channelId && socket.data.channelId !== channel.id) leaveCurrentChannel();
        const alreadyIn = socket.data.channelId === channel.id;
        socket.join(channelRoom(channel.id));
        socket.data.channelId = channel.id;
        if (!alreadyIn) {
          socket.to(channelRoom(channel.id)).emit('presence:joined', { channelId: channel.id, user, at: new Date().toISOString() });
        }
        const online = await io.in(channelRoom(channel.id)).fetchSockets();
        const names = [...new Set(online.map((s) => s.data.user?.name).filter(Boolean))];
        reply(ack, { ok: true, messages: await recentMessages(ctx, channel.id), online: names });
      } catch (err) {
        fail(ack, err);
      }
    });

    // A user leaves a room explicitly.
    socket.on('channel:leave', (_payload, ack) => {
      leaveCurrentChannel();
      reply(ack, { ok: true });
    });

    // Watch a group so room list / settings changes arrive live.
    socket.on('group:watch', async (payload, ack) => {
      try {
        const m = payload?.groupId ? await getMembership(ctx, payload.groupId, user.email) : null;
        if (!m) throw Object.assign(new Error('Join this community first.'), { status: 403 });
        socket.join(groupRoom(payload.groupId));
        reply(ack, { ok: true });
      } catch (err) {
        fail(ack, err);
      }
    });

    // Send a text and/or image message to the room the socket is in.
    socket.on('message:send', async (payload, ack) => {
      try {
        const channelId = payload?.channelId;
        if (!channelId || socket.data.channelId !== channelId) {
          throw Object.assign(new Error('Open the room before sending messages.'), { status: 400 });
        }
        try {
          sendLimiter.check(user.id);
        } catch {
          throw Object.assign(new Error('You are sending messages too quickly. Slow down a little.'), { status: 429 });
        }
        sendLimiter.fail(user.id); // every send counts toward the window
        const fresh = await ctx.cols.users.findOne({ id: user.id }, NO_ID);
        const { channel } = await assertCanChat(ctx, fresh, channelId); // re-check access on every send
        const message = await createMessage(ctx, channel, fresh, { text: payload.text, image: payload.image });
        io.to(channelRoom(channel.id)).emit('message:new', message); // broadcast, including the sender
        reply(ack, { ok: true, message });
      } catch (err) {
        fail(ack, err);
      }
    });

    // Delete your own message; everyone in the room removes it live.
    socket.on('message:delete', async (payload, ack) => {
      try {
        const { channel } = await assertCanChat(ctx, socket.data.userDoc, payload?.channelId);
        await deleteOwnMessage(ctx, channel.id, payload?.messageId, socket.data.userDoc);
        io.to(channelRoom(channel.id)).emit('message:deleted', { channelId: channel.id, messageId: payload.messageId });
        reply(ack, { ok: true });
      } catch (err) {
        fail(ack, err);
      }
    });

    // Tab closed / network lost: tell the room this person left.
    socket.on('disconnecting', () => leaveCurrentChannel());
  });
}

module.exports = { createRealtime, registerSocketHandlers, userRoom, channelRoom, groupRoom };
