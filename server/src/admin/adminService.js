/* eslint-env node */
/**
 * Moderation for the admin dashboard: report review, account suspension, listing removal and
 * block overview. Every change is written to the AdminActions audit log, as is every time an
 * admin opens a reported conversation.
 *
 *   store    - data layer (see store/)
 *   accounts - sign-in accounts: { list(), get(uid), setDisabled(uid, disabled) }
 */
const { badRequest, notFound, conflict } = require('../errors');
const { INACTIVE_AFTER_DAYS, lastActiveAt, isInactive } = require('../inactivity');
const { parsePlace, text } = require('../suggestions');
const { haversineKm } = require('../geo');

const REPORT_STATUSES = ['open', 'actioned', 'dismissed'];
const MESSAGE_LIMIT = 100;
const MAX_NOTE = 500;
/** Existing spots this close are shown beside a suggestion, to catch duplicates. */
const NEARBY_KM = 0.2;
const SUGGESTION_STATUSES = ['pending', 'approved', 'declined'];
const ID = /^[A-Za-z0-9_-]{1,200}$/;
// A reader id that is safe to use in a document path. Reports carry ids written by clients.
const UID = /^[A-Za-z0-9-]{1,128}$/;

const requireId = (value, label) => {
  if (typeof value !== 'string' || !ID.test(value)) throw badRequest(`Invalid ${label}.`);
  return value;
};

/** Every change needs a written reason, so the audit log explains itself. */
const requireNote = body => {
  const note = body && typeof body.note === 'string' ? body.note.trim() : '';
  if (!note) throw badRequest('Write a note explaining this action.');
  if (note.length > MAX_NOTE) throw badRequest(`Notes are limited to ${MAX_NOTE} characters.`);
  return note;
};

const statusOf = report => report.status || 'open';
const newest = (a, b) => (b.createdAt || 0) - (a.createdAt || 0);

/** "Ayala Center Cebu" -> "ayala-center-cebu", matching the seed script's ids. */
const slugify = name =>
  name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'spot';

const createAdminService = ({ store, accounts, now = Date.now }) => {
  const log = (admin, action, targetId, note = '', details = {}) =>
    store.addAdminAction({ adminId: admin, action, targetId, note, details, createdAt: now() });

  /** One row per reader, from their sign-in account and profile. Either may be missing. */
  const people = async uids => {
    const unique = Array.from(new Set(uids.filter(uid => typeof uid === 'string')));
    const [profiles, found, suspended] = await Promise.all([
      store.getUsers(unique.filter(uid => UID.test(uid))),
      // An unusable id is shown as a deleted account instead of failing the whole page.
      Promise.all(unique.map(uid => (UID.test(uid) ? accounts.get(uid) : null))),
      store.listSuspended(),
    ]);
    return Object.fromEntries(
      unique.map((uid, i) => [uid, toPerson(uid, found[i], profiles[uid], suspended[uid])]),
    );
  };

  const toPerson = (uid, account, profile = {}, suspension) => ({
    id: uid,
    username: profile.username || (account && account.displayName) || null,
    email: (account && account.email) || profile.email || null,
    photoURL: profile.photoURL || null,
    bio: profile.bio || null,
    socialLink: profile.socialLink || null,
    createdAt: (account && account.createdAt) || null,
    lastSignInAt: (account && account.lastSignInAt) || null,
    lastActiveAt: lastActiveAt(account),
    inactive: isInactive(account, now()),
    deleted: !account,
    suspended: !!suspension || !!(account && account.disabled),
    suspension: suspension || null,
  });

  const countBy = (items, key) =>
    items.reduce((counts, item) => counts.set(item[key], (counts.get(item[key]) || 0) + 1), new Map());

  const suspend = async (admin, uid, note, details) => {
    requireId(uid, 'user id');
    const account = await accounts.get(uid);
    if (!account) throw notFound('user_not_found', 'That account no longer exists.');

    // The Suspended record takes effect in the security rules at once, even for a signed-in app.
    await store.setSuspended(uid, { reason: note, by: admin, at: now() });
    await accounts.setDisabled(uid, true);
    const visible = (await store.listListingsByOwner(uid)).filter(l => l.status !== 'unavailable');
    await Promise.all(visible.map(l => store.updateListing(l.id, { status: 'unavailable', updatedAt: now() })));
    await log(admin, 'suspend_user', uid, note, { hiddenListings: visible.length, ...details });
  };

  const getPendingSuggestion = async id => {
    const suggestion = await store.getSuggestion(requireId(id, 'suggestion id'));
    if (!suggestion) throw notFound('suggestion_not_found', 'No such suggestion.');
    if (suggestion.status !== 'pending') throw conflict('suggestion_closed', 'This suggestion was already reviewed.');
    return suggestion;
  };

  const getReportOrThrow = async id => {
    const report = await store.getReport(requireId(id, 'report id'));
    if (!report) throw notFound('report_not_found', 'No such report.');
    return report;
  };

  return {
    async overview() {
      const [users, reports, listings, blocks, suspended, chats, suggestions] = await Promise.all([
        accounts.list(),
        store.listReports(),
        store.listAllListings(),
        store.listBlocks(),
        store.listSuspended(),
        store.countChats(),
        store.listSuggestions(),
      ]);
      const open = reports.filter(r => statusOf(r) === 'open');
      const reasons = Object.fromEntries(countBy(open, 'reason'));
      return {
        users: users.length,
        suspended: Object.keys(suspended).length,
        inactive: users.filter(a => isInactive(a, now())).length,
        inactiveAfterDays: INACTIVE_AFTER_DAYS,
        reports: { total: reports.length, open: open.length, openByReason: reasons },
        oldestOpenReportAt: open.length ? Math.min(...open.map(r => r.createdAt || now())) : null,
        listings: listings.length,
        chats,
        blocks: blocks.length,
        pendingSuggestions: suggestions.filter(s => s.status === 'pending').length,
      };
    },

    async reports({ status = 'open' } = {}) {
      if (status !== 'all' && !REPORT_STATUSES.includes(status)) throw badRequest('Unknown report status.');
      const all = await store.listReports();
      const against = countBy(all, 'reportedId');
      const rows = all.filter(r => status === 'all' || statusOf(r) === status).sort(newest);
      const names = await people(rows.flatMap(r => [r.reporterId, r.reportedId]));
      return {
        items: rows.map(r => ({
          ...r,
          status: statusOf(r),
          reporter: names[r.reporterId] || null,
          reported: names[r.reportedId] || null,
          reportsAgainstReported: against.get(r.reportedId),
        })),
      };
    },

    /** Everything needed to decide on one report, including the conversation it is about. */
    async report(admin, id) {
      const report = await getReportOrThrow(id);
      const { reporterId, reportedId } = report;
      // Built from the two people, never from the report's own chatId, which a client wrote.
      const chatId = [reporterId, reportedId].sort().join('_');
      const [all, blocks, messages, listings, actions] = await Promise.all([
        store.listReports(),
        store.listBlocks(),
        [reporterId, reportedId].every(uid => UID.test(uid)) ? store.getChatMessages(chatId, MESSAGE_LIMIT) : [],
        store.listListingsByOwner(reportedId),
        store.listAdminActions(500),
      ]);
      const others = all.filter(r => r.id !== id && (r.reportedId === reportedId || r.reporterId === reportedId));
      const names = await people([reporterId, reportedId, ...others.flatMap(r => [r.reporterId, r.reportedId])]);
      await log(admin, 'view_conversation', chatId, '', { reportId: id, messages: messages.length });

      const has = (blockerId, blockedId) => blocks.some(b => b.blockerId === blockerId && b.blockedId === blockedId);
      const withNames = r => ({ ...r, status: statusOf(r), reporter: names[r.reporterId], reported: names[r.reportedId] });
      return {
        report: withNames(report),
        reporter: names[reporterId],
        reported: names[reportedId],
        history: {
          reportsAgainstReported: others.filter(r => r.reportedId === reportedId).sort(newest).map(withNames),
          reportsMadeByReported: others.filter(r => r.reporterId === reportedId).sort(newest).map(withNames),
          reportsMadeByReporter: all.filter(r => r.reporterId === reporterId).length,
          blockedByCount: blocks.filter(b => b.blockedId === reportedId).length,
          reporterBlockedReported: has(reporterId, reportedId),
          reportedBlockedReporter: has(reportedId, reporterId),
          actions: actions.filter(a => a.targetId === reportedId),
        },
        messages,
        messageLimit: MESSAGE_LIMIT,
        listings,
      };
    },

    /** Closes a report as dismissed or actioned; actioning may also suspend the reported reader. */
    async resolveReport(admin, id, body) {
      const note = requireNote(body);
      const outcome = body.outcome;
      if (outcome !== 'actioned' && outcome !== 'dismissed') throw badRequest('outcome must be actioned or dismissed.');
      if (body.suspend && outcome !== 'actioned') throw badRequest('Only an actioned report can suspend.');
      const report = await getReportOrThrow(id);
      if (statusOf(report) !== 'open') throw conflict('report_closed', 'This report is already closed.');

      if (body.suspend) await suspend(admin, report.reportedId, note, { reportId: id });
      await store.updateReport(id, {
        status: outcome,
        resolution: { note, by: admin, at: now(), suspended: !!body.suspend },
      });
      await log(admin, outcome === 'actioned' ? 'action_report' : 'dismiss_report', report.reportedId, note, { reportId: id });
      return { id, status: outcome };
    },

    async reopenReport(admin, id, body) {
      const note = requireNote(body);
      const report = await getReportOrThrow(id);
      if (statusOf(report) === 'open') throw conflict('report_open', 'This report is already open.');
      await store.updateReport(id, { status: 'open', resolution: null });
      await log(admin, 'reopen_report', report.reportedId, note, { reportId: id });
      return { id, status: 'open' };
    },

    async users() {
      const [list, reports, blocks, suspended] = await Promise.all([
        accounts.list(),
        store.listReports(),
        store.listBlocks(),
        store.listSuspended(),
      ]);
      const profiles = await store.getUsers(list.map(a => a.uid));
      const against = countBy(reports, 'reportedId');
      const open = countBy(reports.filter(r => statusOf(r) === 'open'), 'reportedId');
      const blockedBy = countBy(blocks, 'blockedId');
      return {
        inactiveAfterDays: INACTIVE_AFTER_DAYS,
        items: list
          .map(a => ({
            ...toPerson(a.uid, a, profiles[a.uid], suspended[a.uid]),
            reportCount: against.get(a.uid) || 0,
            openReportCount: open.get(a.uid) || 0,
            blockedByCount: blockedBy.get(a.uid) || 0,
          }))
          // The readers needing attention come first.
          .sort((a, b) => b.openReportCount - a.openReportCount || b.reportCount - a.reportCount || (b.createdAt || 0) - (a.createdAt || 0)),
      };
    },

    async user(uid) {
      requireId(uid, 'user id');
      const [reports, blocks, listings, actions] = await Promise.all([
        store.listReports(),
        store.listBlocks(),
        store.listListingsByOwner(uid),
        store.listAdminActions(500),
      ]);
      const against = reports.filter(r => r.reportedId === uid).sort(newest);
      const made = reports.filter(r => r.reporterId === uid).sort(newest);
      const blocked = blocks.filter(b => b.blockerId === uid);
      const blockedBy = blocks.filter(b => b.blockedId === uid);
      const names = await people([
        uid,
        ...against.map(r => r.reporterId),
        ...made.map(r => r.reportedId),
        ...blocked.map(b => b.blockedId),
        ...blockedBy.map(b => b.blockerId),
      ]);
      const person = names[uid];
      if (person.deleted && !person.username && against.length + made.length === 0) {
        throw notFound('user_not_found', 'No such user.');
      }
      const withNames = r => ({ ...r, status: statusOf(r), reporter: names[r.reporterId], reported: names[r.reportedId] });
      return {
        user: person,
        listings,
        reportsAgainst: against.map(withNames),
        reportsMade: made.map(withNames),
        blocked: blocked.map(b => ({ ...b, person: names[b.blockedId] })),
        blockedBy: blockedBy.map(b => ({ ...b, person: names[b.blockerId] })),
        actions: actions.filter(a => a.targetId === uid),
      };
    },

    async suspendUser(admin, uid, body) {
      await suspend(admin, uid, requireNote(body));
      return { id: uid, suspended: true };
    },

    /** Restores sign-in. Hidden listings stay hidden until their owner turns them back on. */
    async unsuspendUser(admin, uid, body) {
      requireId(uid, 'user id');
      const note = requireNote(body);
      if (!(await accounts.get(uid))) throw notFound('user_not_found', 'That account no longer exists.');
      await accounts.setDisabled(uid, false);
      await store.setSuspended(uid, null);
      await log(admin, 'unsuspend_user', uid, note);
      return { id: uid, suspended: false };
    },

    async listings() {
      const rows = (await store.listAllListings()).sort(newest);
      const names = await people(rows.map(l => l.ownerId));
      return { items: rows.map(l => ({ ...l, owner: names[l.ownerId] })) };
    },

    async removeListing(admin, id, body) {
      const note = requireNote(body);
      const listing = await store.getListing(requireId(id, 'listing id'));
      if (!listing) throw notFound('listing_not_found', 'No such listing.');
      await store.deleteListings([id]);
      await log(admin, 'remove_listing', listing.ownerId, note, { listingId: id, title: listing.title });
      return { id, removed: true };
    },

    async suggestions({ status = 'pending' } = {}) {
      if (status !== 'all' && !SUGGESTION_STATUSES.includes(status)) throw badRequest('Unknown suggestion status.');
      const rows = (await store.listSuggestions()).filter(s => status === 'all' || s.status === status).sort(newest);
      const names = await people(rows.map(s => s.userId));
      return { items: rows.map(s => ({ ...s, suggestedBy: names[s.userId] })) };
    },

    async suggestion(id) {
      const suggestion = await store.getSuggestion(requireId(id, 'suggestion id'));
      if (!suggestion) throw notFound('suggestion_not_found', 'No such suggestion.');
      const [spots, names] = await Promise.all([store.getSpots(), people([suggestion.userId])]);
      const nearby = spots
        // Once approved, the new spot is not its own duplicate.
        .filter(s => s.id !== suggestion.spotId)
        .map(s => ({ id: s.id, name: s.name, city: s.city, distanceKm: haversineKm(suggestion, s) }))
        .filter(s => s.distanceKm <= NEARBY_KM)
        .sort((a, b) => a.distanceKm - b.distanceKm);
      return { suggestion: { ...suggestion, suggestedBy: names[suggestion.userId] }, nearby };
    },

    /** Adds the place to the meetup spots, with any corrections the admin made. */
    async approveSuggestion(admin, id, body) {
      const note = requireNote(body);
      const place = parsePlace(body.place);
      const safetyNote = text(body.place && body.place.safetyNote, 'safetyNote');
      const suggestion = await getPendingSuggestion(id);

      const spot = { ...place, active: true, ...(safetyNote ? { safetyNote } : {}) };
      const base = slugify(place.name);
      let spotId = null;
      for (const candidate of [base, `${base}-${slugify(place.city)}`, `${base}-${slugify(id)}`]) {
        if (await store.createSpot(candidate, spot)) {
          spotId = candidate;
          break;
        }
      }
      if (!spotId) throw conflict('spot_exists', 'A spot with this name already exists. Rename it and try again.');

      await store.updateSuggestion(id, { status: 'approved', spotId, review: { note, by: admin, at: now() } });
      await log(admin, 'approve_spot', suggestion.userId, note, { suggestionId: id, spotId, name: place.name });
      return { id, status: 'approved', spotId };
    },

    async declineSuggestion(admin, id, body) {
      const note = requireNote(body);
      const suggestion = await getPendingSuggestion(id);
      await store.updateSuggestion(id, { status: 'declined', review: { note, by: admin, at: now() } });
      await log(admin, 'decline_spot', suggestion.userId, note, { suggestionId: id, name: suggestion.name });
      return { id, status: 'declined' };
    },

    /** Who blocks whom, plus the readers blocked by the most people. Blocks belong to readers: view only. */
    async blocks() {
      const [blocks, reports] = await Promise.all([store.listBlocks(), store.listReports()]);
      const names = await people(blocks.flatMap(b => [b.blockerId, b.blockedId]));
      const against = countBy(reports, 'reportedId');
      return {
        items: blocks
          .sort((a, b) => (b.at || 0) - (a.at || 0))
          .map(b => ({ ...b, blocker: names[b.blockerId], blocked: names[b.blockedId] })),
        mostBlocked: [...countBy(blocks, 'blockedId')]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 10)
          .map(([uid, count]) => ({ person: names[uid], blockedByCount: count, reportCount: against.get(uid) || 0 })),
      };
    },

    async activity() {
      const actions = await store.listAdminActions(200);
      const names = await people(actions.flatMap(a => a.targetId.split('_')));
      return {
        items: actions.map(a => ({
          ...a,
          targets: a.targetId.split('_').map(uid => names[uid]),
        })),
      };
    },
  };
};

module.exports = { createAdminService };
