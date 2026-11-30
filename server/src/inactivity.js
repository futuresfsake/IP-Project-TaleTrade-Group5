/* eslint-env node */
/**
 * An account is inactive after 6 months without use. Nothing is stored or deleted: the status
 * is worked out from the sign-in account, so it clears as soon as the reader comes back.
 */
const INACTIVE_AFTER_DAYS = 180;
const INACTIVE_AFTER_MS = INACTIVE_AFTER_DAYS * 24 * 60 * 60 * 1000;
const CACHE_MS = 10 * 60 * 1000;

/**
 * The latest sign of use. A reader who stays signed in only refreshes their token, so the
 * last sign-in alone would make them look inactive. null when nothing is known.
 */
const lastActiveAt = account =>
  (account && Math.max(account.lastRefreshAt || 0, account.lastSignInAt || 0, account.createdAt || 0)) || null;

const isInactive = (account, now) => {
  const last = lastActiveAt(account);
  return last !== null && now - last >= INACTIVE_AFTER_MS;
};

/**
 * (uids) => Set of the inactive ones, used to hide their listings. Only "active" answers are
 * cached, so a returning reader shows up at once. If accounts cannot be read, nobody is hidden.
 */
const createInactivityCheck = ({ accounts, now = Date.now }) => {
  const activeUntil = new Map();

  return async uids => {
    const t = now();
    const unknown = Array.from(new Set(uids)).filter(uid => !(activeUntil.get(uid) > t));
    const inactive = new Set();
    if (unknown.length === 0) return inactive;
    try {
      const found = accounts.getMany
        ? await accounts.getMany(unknown)
        : await Promise.all(unknown.map(uid => accounts.get(uid)));
      const byId = new Map(found.filter(Boolean).map(a => [a.uid, a]));
      unknown.forEach(uid => {
        if (isInactive(byId.get(uid), t)) inactive.add(uid);
        else activeUntil.set(uid, t + CACHE_MS);
      });
    } catch (error) {
      console.error('Could not check account activity:', error.message);
    }
    return inactive;
  };
};

module.exports = { INACTIVE_AFTER_DAYS, lastActiveAt, isInactive, createInactivityCheck };
