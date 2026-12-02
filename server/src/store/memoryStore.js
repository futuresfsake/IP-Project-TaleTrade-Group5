/* eslint-env node */
/**
 * In-memory implementation of the store interface. Used by the test-suite and handy for
 * local experiments; the production implementation is firestoreStore.js.
 */
const createMemoryStore = ({ spots = [], users = {}, myBooks = {}, wishlists = {}, owners = {}, listings = [], chats = {}, pushTokens = {}, reports = [], blocks = [] } = {}) => {
  const listingMap = new Map(listings.map(l => [l.id, { ...l }]));
  const ownerCounts = { ...owners };
  const notified = new Set();
  const reportMap = new Map(reports.map(r => [r.id, { ...r }]));
  const suspended = {};
  const adminActions = [];
  const spotList = [...spots];
  const suggestionMap = new Map();
  let suggestionCount = 0;

  return {
    async getSpots() {
      return spotList.filter(s => s.active !== false).map(s => ({ ...s }));
    },
    async getUsers(uids) {
      const out = {};
      uids.forEach(uid => {
        if (users[uid]) out[uid] = { ...users[uid] };
      });
      return out;
    },
    async getMyBook(uid, bookId) {
      return (myBooks[uid] || []).find(b => b.bookId === bookId) || null;
    },
    async listMyBooks(uid) {
      return (myBooks[uid] || []).map(b => ({ ...b }));
    },
    async listOwnedBooks() {
      return Object.entries(myBooks).flatMap(([ownerId, list]) => list.map(b => ({ ownerId, ...b })));
    },
    async listAllListings() {
      return [...listingMap.values()].map(l => ({ ...l }));
    },
    async filterExistingMyBooks(pairs) {
      const existing = new Set();
      pairs.forEach(([uid, bookId]) => {
        if ((myBooks[uid] || []).some(b => b.bookId === bookId)) existing.add(`${uid}/${bookId}`);
      });
      return existing;
    },
    async getWishlistBookIds(uid) {
      return [...(wishlists[uid] || [])];
    },
    async countOwners(bookId) {
      return ownerCounts[bookId] || 0;
    },
    async getBookFallback(bookId) {
      for (const list of Object.values(myBooks)) {
        const hit = list.find(b => b.bookId === bookId);
        if (hit) return { id: bookId, title: hit.title, author: hit.author, thumbnail: hit.thumbnail || null };
      }
      return null;
    },
    async getListing(id) {
      const l = listingMap.get(id);
      return l ? { ...l } : null;
    },
    async listListingsRecent({ limit, before }) {
      // Same order as Firestore: updatedAt, then document id, both descending.
      const newerFirst = (a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
      const isAfter = l =>
        !before ||
        l.updatedAt < before.updatedAt ||
        (before.id !== null && l.updatedAt === before.updatedAt && l.id < before.id);
      return [...listingMap.values()]
        .filter(isAfter)
        .sort(newerFirst)
        .slice(0, limit)
        .map(l => ({ ...l }));
    },
    async listListingsByOwner(uid) {
      return [...listingMap.values()].filter(l => l.ownerId === uid).map(l => ({ ...l }));
    },
    async listListingsByBook(bookId) {
      return [...listingMap.values()].filter(l => l.bookId === bookId).map(l => ({ ...l }));
    },
    async listListingsBySpot(spotId) {
      return [...listingMap.values()].filter(l => l.spotIds.includes(spotId)).map(l => ({ ...l }));
    },
    async saveListing(listing) {
      listingMap.set(listing.id, { ...listing });
    },
    async updateListing(id, patch) {
      const current = listingMap.get(id);
      if (current) listingMap.set(id, { ...current, ...patch });
    },
    async deleteListings(ids) {
      ids.forEach(id => listingMap.delete(id));
    },
    async getChatMessage(chatId, messageId) {
      const message = chats[chatId]?.messages?.[messageId];
      return message ? { ...message } : null;
    },
    async claimNotification(chatId, messageId) {
      const key = `${chatId}/${messageId}`;
      if (notified.has(key)) return false;
      notified.add(key);
      return true;
    },
    async isBlockedBetween(a, b) {
      const has = (from, to) => blocks.some(x => x.blockerId === from && x.blockedId === to);
      return has(a, b) || has(b, a);
    },
    async listPushTokens(uid) {
      return [...(pushTokens[uid] || [])];
    },
    async deletePushTokens(uid, tokens) {
      pushTokens[uid] = (pushTokens[uid] || []).filter(t => !tokens.includes(t));
    },
    async deleteChatsOfUser(uid) {
      Object.keys(chats)
        .filter(id => id.split('_').includes(uid) && ![...reportMap.values()].some(r => r.chatId === id))
        .forEach(id => delete chats[id]);
    },
    async listReports() {
      return [...reportMap.values()].map(r => ({ ...r }));
    },
    async getReport(id) {
      const r = reportMap.get(id);
      return r ? { ...r } : null;
    },
    async updateReport(id, patch) {
      const current = reportMap.get(id);
      if (current) reportMap.set(id, { ...current, ...patch });
    },
    async listBlocks() {
      return blocks.map(b => ({ ...b }));
    },
    async getChatMessages(chatId, limit) {
      return Object.entries(chats[chatId]?.messages || {})
        .map(([id, m]) => ({ id, ...m }))
        .sort((a, b) => a.sentAt - b.sentAt)
        .slice(-limit);
    },
    async countChats() {
      return Object.keys(chats).length;
    },
    async listSuspended() {
      return { ...suspended };
    },
    async setSuspended(uid, record) {
      if (record) suspended[uid] = { ...record };
      else delete suspended[uid];
    },
    async addAdminAction(action) {
      adminActions.push({ id: `action${adminActions.length + 1}`, ...action });
    },
    async listAdminActions(limit) {
      return [...adminActions].reverse().slice(0, limit);
    },
    async createSuggestion(suggestion) {
      suggestionCount += 1;
      const id = `suggestion${suggestionCount}`;
      suggestionMap.set(id, { id, ...suggestion });
      return id;
    },
    async getSuggestion(id) {
      const s = suggestionMap.get(id);
      return s ? { ...s } : null;
    },
    async listSuggestions() {
      return [...suggestionMap.values()].map(s => ({ ...s }));
    },
    async listSuggestionsByUser(uid) {
      return [...suggestionMap.values()].filter(s => s.userId === uid).map(s => ({ ...s }));
    },
    async updateSuggestion(id, patch) {
      const current = suggestionMap.get(id);
      if (current) suggestionMap.set(id, { ...current, ...patch });
    },
    async deleteSuggestionsByUser(uid) {
      [...suggestionMap.values()].filter(s => s.userId === uid).forEach(s => suggestionMap.delete(s.id));
    },
    async createSpot(id, data) {
      if (spotList.some(s => s.id === id)) return false;
      spotList.push({ id, ...data });
      return true;
    },
    // Test helpers.
    _chatIds: () => Object.keys(chats),
    _listings: () => [...listingMap.values()],
    _removeMyBook(uid, bookId) {
      myBooks[uid] = (myBooks[uid] || []).filter(b => b.bookId !== bookId);
    },
  };
};

module.exports = { createMemoryStore };
