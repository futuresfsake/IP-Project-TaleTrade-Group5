/* eslint-env node */
/** Sign-in accounts from Firebase Authentication, in the shape the admin service uses. */
// Loaded only when no client is injected, so tests need no Firebase.
const firebaseAuth = () => require('firebase-admin/auth').getAuth();

const toAccount = user => ({
  uid: user.uid,
  email: user.email || null,
  displayName: user.displayName || null,
  disabled: !!user.disabled,
  createdAt: Date.parse(user.metadata.creationTime) || null,
  lastSignInAt: Date.parse(user.metadata.lastSignInTime) || null,
  lastRefreshAt: Date.parse(user.metadata.lastRefreshTime) || null,
});

const createFirebaseAccounts = (auth = firebaseAuth()) => ({
  async list() {
    const all = [];
    let pageToken;
    do {
      const page = await auth.listUsers(1000, pageToken);
      all.push(...page.users.map(toAccount));
      pageToken = page.pageToken;
    } while (pageToken);
    return all;
  },

  async get(uid) {
    try {
      return toAccount(await auth.getUser(uid));
    } catch (error) {
      if (error.code === 'auth/user-not-found' || error.code === 'auth/invalid-uid') return null;
      throw error;
    }
  },

  /** The accounts that exist among these ids. */
  async getMany(uids) {
    const found = [];
    // Firebase takes up to 100 ids per call.
    for (let i = 0; i < uids.length; i += 100) {
      const result = await auth.getUsers(uids.slice(i, i + 100).map(uid => ({ uid })));
      found.push(...result.users.map(toAccount));
    }
    return found;
  },

  async setDisabled(uid, disabled) {
    await auth.updateUser(uid, { disabled });
    // Sign out their devices; existing tokens stop working with this API immediately.
    if (disabled) await auth.revokeRefreshTokens(uid);
  },
});

module.exports = { createFirebaseAccounts };
