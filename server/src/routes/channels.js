const express = require('express');
const { authenticate } = require('../middleware/auth');
const { assertCanChat, recentMessages, deleteOwnMessage } = require('../services/messages');

/**
 * Message history routes (chat itself happens over Socket.IO).
 * Mounted at /api/channels.
 */
module.exports = function channelRoutes(ctx) {
  const router = express.Router();
  router.use(authenticate(ctx));

  // GET /api/channels/:channelId/messages - the last 5 messages (retention rule)
  router.get('/:channelId/messages', async (req, res) => {
    const { channel } = await assertCanChat(ctx, req.user, req.params.channelId);
    res.json({ items: await recentMessages(ctx, channel.id) });
  });

  // DELETE /api/channels/:channelId/messages/:messageId - delete your own message
  router.delete('/:channelId/messages/:messageId', async (req, res) => {
    const { channel } = await assertCanChat(ctx, req.user, req.params.channelId);
    await deleteOwnMessage(ctx, channel.id, req.params.messageId, req.user);
    // Tell everyone currently in the room to remove it from their screen.
    ctx.realtime.emitToChannel(channel.id, 'message:deleted', { channelId: channel.id, messageId: req.params.messageId });
    res.json({ message: 'Message deleted.' });
  });

  return router;
};
