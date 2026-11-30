/* eslint-env node */
/** Firebase Cloud Messaging sender: { send(message) -> { delivered, invalidTokens } }. */
const { getMessaging } = require('firebase-admin/messaging');

// Errors that mean the token will never work again.
const DEAD_TOKEN = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

const createFcmPusher = (messaging = getMessaging()) => ({
  async send({ tokens, title, body, tag, data }) {
    const batch = tokens.slice(0, 500); // FCM's limit per call
    const result = await messaging.sendEachForMulticast({
      tokens: batch,
      notification: { title, body },
      data,
      // The tag makes a new message replace the previous notification from the same chat.
      android: { priority: 'high', notification: { tag } },
    });
    return {
      delivered: result.successCount,
      invalidTokens: batch.filter((_, i) => DEAD_TOKEN.has(result.responses[i].error?.code)),
    };
  },
});

module.exports = { createFcmPusher };
