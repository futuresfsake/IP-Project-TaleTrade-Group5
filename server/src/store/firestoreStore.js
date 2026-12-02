/* eslint-env node */
/**
 * Firestore (Admin SDK) implementation of the store interface. It reads the collections
 * the mobile app already writes (Users, meetupSpots, bookOwners) and owns `listings`,
 * which only this API may write (see firestore.rules).
 */
const { getFirestore, FieldPath } = require('firebase-admin/firestore');

const createFirestoreStore = (db = getFirestore()) => {
  const listings = db.collection('listings');
  const chats = db.collection('Chats');
  const pushTokens = uid => db.collection('Users').doc(uid).collection('fcmTokens');
  const withId = d => ({ id: d.id, ...d.data() });
  const millis = value => (value && value.toMillis ? value.toMillis() : value || null);
  // The app writes createdAt as a Firestore timestamp; the API speaks epoch milliseconds.
  const toReport = d => ({ ...withId(d), createdAt: millis(d.data().createdAt) });

  return {
    async getSpots() {
      const snap = await db.collection('meetupSpots').where('active', '==', true).get();
      return snap.docs.map(withId);
    },

    async getUsers(uids) {
      const unique = Array.from(new Set(uids));
      if (unique.length === 0) return {};
      const snaps = await db.getAll(...unique.map(uid => db.collection('Users').doc(uid)));
      const out = {};
      snaps.forEach(s => {
        if (s.exists) out[s.id] = s.data();
      });
      return out;
    },

    async getMyBook(uid, bookId) {
      const snap = await db.collection('Users').doc(uid).collection('myBooks').doc(bookId).get();
      return snap.exists ? { bookId, ...snap.data() } : null;
    },

    async listMyBooks(uid) {
      const snap = await db.collection('Users').doc(uid).collection('myBooks').get();
      return snap.docs.map(d => ({ bookId: d.id, ...d.data() }));
    },

    /** Every book in every library (an unfiltered collection-group read needs no index). */
    async listOwnedBooks() {
      const snap = await db.collectionGroup('myBooks').select('title', 'author', 'thumbnail').get();
      return snap.docs.map(d => ({ ownerId: d.ref.parent.parent.id, bookId: d.id, ...d.data() }));
    },

    async listAllListings() {
      const snap = await listings.get();
      return snap.docs.map(withId);
    },

    /** One batched read: which of these [uid, bookId] pairs still exist in a user's library. */
    async filterExistingMyBooks(pairs) {
      const existing = new Set();
      if (pairs.length === 0) return existing;
      const refs = pairs.map(([uid, bookId]) => db.collection('Users').doc(uid).collection('myBooks').doc(bookId));
      const snaps = await db.getAll(...refs);
      snaps.forEach((s, i) => {
        if (s.exists) existing.add(`${pairs[i][0]}/${pairs[i][1]}`);
      });
      return existing;
    },

    async getWishlistBookIds(uid) {
      const snap = await db.collection('Users').doc(uid).collection('wishlist').get();
      return snap.docs.map(d => d.id);
    },

    async countOwners(bookId) {
      const snap = await db.collection('bookOwners').doc(bookId).collection('owners').count().get();
      return snap.data().count;
    },

    /** Denormalised title/author/thumbnail from the owners subcollection, used when Google Books is down. */
    async getBookFallback(bookId) {
      const snap = await db.collection('bookOwners').doc(bookId).collection('owners').limit(1).get();
      if (snap.empty) return null;
      const d = snap.docs[0].data();
      return { id: bookId, title: d.title, author: d.author, thumbnail: d.thumbnail || null };
    },

    async getListing(id) {
      const snap = await listings.doc(id).get();
      return snap.exists ? withId(snap) : null;
    },

    /** Newest first. `before` is { updatedAt, id }; the id breaks ties (id null: time only). */
    async listListingsRecent({ limit, before }) {
      let q = listings.orderBy('updatedAt', 'desc').orderBy(FieldPath.documentId(), 'desc');
      if (before) {
        q = before.id === null ? q.startAfter(before.updatedAt) : q.startAfter(before.updatedAt, before.id);
      }
      const snap = await q.limit(limit).get();
      return snap.docs.map(withId);
    },

    async listListingsByOwner(uid) {
      const snap = await listings.where('ownerId', '==', uid).get();
      return snap.docs.map(withId);
    },

    async listListingsByBook(bookId) {
      const snap = await listings.where('bookId', '==', bookId).get();
      return snap.docs.map(withId);
    },

    async listListingsBySpot(spotId) {
      const snap = await listings.where('spotIds', 'array-contains', spotId).get();
      return snap.docs.map(withId);
    },

    async saveListing(listing) {
      const { id, ...data } = listing;
      await listings.doc(id).set(data);
    },

    async updateListing(id, patch) {
      await listings.doc(id).update(patch);
    },

    async getChatMessage(chatId, messageId) {
      const snap = await chats.doc(chatId).collection('Messages').doc(messageId).get();
      if (!snap.exists) return null;
      const d = snap.data();
      return { senderId: d.senderId, text: d.text, sentAt: d.sentAt ? d.sentAt.toMillis() : 0 };
    },

    /** True for the first caller only, so one message is never notified twice. */
    async claimNotification(chatId, messageId, at) {
      try {
        await chats.doc(chatId).collection('notified').doc(messageId).create({ at });
        return true;
      } catch (error) {
        if (error.code === 6) return false; // ALREADY_EXISTS
        throw error;
      }
    },

    /** True when either reader has blocked the other. */
    async isBlockedBetween(a, b) {
      const blocked = (owner, other) => db.collection('Users').doc(owner).collection('blocked').doc(other);
      const snaps = await db.getAll(blocked(a, b), blocked(b, a));
      return snaps.some(s => s.exists);
    },

    async listPushTokens(uid) {
      const snap = await pushTokens(uid).get();
      return snap.docs.map(d => d.id);
    },

    async deletePushTokens(uid, tokens) {
      await Promise.all(tokens.map(token => pushTokens(uid).doc(token).delete()));
    },

    /** Removes the user's conversations, including their messages. */
    async deleteChatsOfUser(uid) {
      const snap = await chats.where('participants', 'array-contains', uid).get();
      for (const chat of snap.docs) {
        // Reported conversations are kept as evidence for the team.
        const report = await db.collection('Reports').where('chatId', '==', chat.id).limit(1).get();
        if (!report.empty) continue;
        await db.recursiveDelete(chat.ref);
      }
    },

    // ---- Moderation (admin dashboard)
    async listReports() {
      const snap = await db.collection('Reports').get();
      return snap.docs.map(toReport);
    },

    async getReport(id) {
      const snap = await db.collection('Reports').doc(id).get();
      return snap.exists ? toReport(snap) : null;
    },

    async updateReport(id, patch) {
      await db.collection('Reports').doc(id).update(patch);
    },

    /** Every block, from an unfiltered collection-group read (needs no index). */
    async listBlocks() {
      const snap = await db.collectionGroup('blocked').get();
      return snap.docs.map(d => ({ blockerId: d.ref.parent.parent.id, blockedId: d.id, at: millis(d.data().at) }));
    },

    /** The latest messages of a conversation, oldest first. */
    async getChatMessages(chatId, limit) {
      const snap = await chats.doc(chatId).collection('Messages').orderBy('sentAt', 'desc').limit(limit).get();
      return snap.docs
        .map(d => ({ id: d.id, senderId: d.data().senderId, text: d.data().text, sentAt: millis(d.data().sentAt) }))
        .reverse();
    },

    async countChats() {
      const snap = await chats.count().get();
      return snap.data().count;
    },

    /** { uid: { reason, by, at } } */
    async listSuspended() {
      const snap = await db.collection('Suspended').get();
      return Object.fromEntries(snap.docs.map(d => [d.id, d.data()]));
    },

    async setSuspended(uid, record) {
      const ref = db.collection('Suspended').doc(uid);
      if (record) await ref.set(record);
      else await ref.delete();
    },

    async addAdminAction(action) {
      await db.collection('AdminActions').add(action);
    },

    /** Newest first. */
    async listAdminActions(limit) {
      const snap = await db.collection('AdminActions').orderBy('createdAt', 'desc').limit(limit).get();
      return snap.docs.map(withId);
    },

    // ---- Suggested meetup places
    async createSuggestion(suggestion) {
      return (await db.collection('SpotSuggestions').add(suggestion)).id;
    },

    async getSuggestion(id) {
      const snap = await db.collection('SpotSuggestions').doc(id).get();
      return snap.exists ? withId(snap) : null;
    },

    async listSuggestions() {
      const snap = await db.collection('SpotSuggestions').get();
      return snap.docs.map(withId);
    },

    async listSuggestionsByUser(uid) {
      const snap = await db.collection('SpotSuggestions').where('userId', '==', uid).get();
      return snap.docs.map(withId);
    },

    async updateSuggestion(id, patch) {
      await db.collection('SpotSuggestions').doc(id).update(patch);
    },

    async deleteSuggestionsByUser(uid) {
      const snap = await db.collection('SpotSuggestions').where('userId', '==', uid).get();
      await Promise.all(snap.docs.map(d => d.ref.delete()));
    },

    /** False when a spot with this id already exists. */
    async createSpot(id, data) {
      try {
        await db.collection('meetupSpots').doc(id).create(data);
        return true;
      } catch (error) {
        if (error.code === 6) return false; // ALREADY_EXISTS
        throw error;
      }
    },

    async deleteListings(ids) {
      // A Firestore batch takes at most 500 writes.
      for (let i = 0; i < ids.length; i += 400) {
        const batch = db.batch();
        ids.slice(i, i + 400).forEach(id => batch.delete(listings.doc(id)));
        await batch.commit();
      }
    },
  };
};

module.exports = { createFirestoreStore };
