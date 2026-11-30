/* eslint-env node */
/**
 * Messaging support. The app writes messages straight to Firestore (guarded by
 * firestore.rules); this service does what a client must not: push notifications to the
 * other reader and removal of conversations when an account is deleted.
 */
const { ApiError, badRequest, forbidden, notFound } = require('./errors');

/** Only fresh messages are notified, so old ones cannot be replayed as spam. */
const NOTIFY_WINDOW_MS = 5 * 60 * 1000;
const PREVIEW_LENGTH = 120;
const ID = /^[A-Za-z0-9]{1,128}$/;

const preview = text => {
  const characters = Array.from(String(text).replace(/\s+/g, ' ').trim());
  return characters.length > PREVIEW_LENGTH
    ? `${characters.slice(0, PREVIEW_LENGTH - 1).join('')}…`
    : characters.join('');
};

const createChatService = ({ store, pusher, now = Date.now }) => ({
  /** Sends the push for one of the caller's own messages. Safe to repeat. */
  async notify(uid, chatId, body) {
    const participants = String(chatId).split('_');
    if (participants.length !== 2 || participants[0] === participants[1] || !participants.every(p => ID.test(p))) {
      throw badRequest('Invalid chat id.');
    }
    if (!participants.includes(uid)) throw forbidden('You are not in this conversation.');
    const messageId = body && body.messageId;
    if (typeof messageId !== 'string' || !ID.test(messageId)) throw badRequest('messageId is required.');
    if (!pusher) throw new ApiError(503, 'push_unavailable', 'Notifications are not configured on this server.');

    const message = await store.getChatMessage(chatId, messageId);
    if (!message) throw notFound('message_not_found', 'No such message.');
    if (message.senderId !== uid) throw forbidden('Only the sender can notify about a message.');
    if (now() - message.sentAt > NOTIFY_WINDOW_MS) return { delivered: 0 };

    const recipientId = participants.find(p => p !== uid);
    if (await store.isBlockedBetween(uid, recipientId)) return { delivered: 0 };
    const tokens = await store.listPushTokens(recipientId);
    if (tokens.length === 0 || !(await store.claimNotification(chatId, messageId, now()))) return { delivered: 0 };

    const users = await store.getUsers([uid]);
    const result = await pusher.send({
      tokens,
      title: (users[uid] && users[uid].username) || 'New message',
      body: preview(message.text),
      tag: chatId,
      data: { type: 'new_message', chatId, senderId: uid, recipientId },
    });
    if (result.invalidTokens.length > 0) await store.deletePushTokens(recipientId, result.invalidTokens);
    return { delivered: result.delivered };
  },

  /** Removes the caller's conversations (for both readers) and push tokens. */
  async deleteMyChats(uid) {
    await store.deleteChatsOfUser(uid);
    await store.deletePushTokens(uid, await store.listPushTokens(uid));
  },
});

module.exports = { createChatService };
