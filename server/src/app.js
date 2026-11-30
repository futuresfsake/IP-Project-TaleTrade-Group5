/* eslint-env node */
const express = require('express');
const { ApiError } = require('./errors');
const { createAuthMiddleware } = require('./auth');
const { createRateLimiter } = require('./rateLimit');
const { createService } = require('./service');
const { createInactivityCheck } = require('./inactivity');
const { createChatService } = require('./chatService');
const { createSuggestionService } = require('./suggestions');
const { createAdminApi, createAdminSite } = require('./admin/routes');
const { createAdminSessions } = require('./admin/session');
const { parseCoords, parseFeedQuery } = require('./validation');
const { ApiError: HttpError } = require('./errors');
const { badRequest } = require('./errors');

const TYPES = ['mall', 'library', 'bookstore', 'cafe', 'campus', 'other'];

const wrap = handler => (req, res, next) => Promise.resolve(handler(req, res)).catch(next);

// Per minute, per address. Many readers can share one (campus Wi-Fi), so it sits well above
// the per-user limit.
const IP_LIMIT = 1200;

/**
 * Builds the Express app. Dependencies are injected:
 *   store         - data layer (firestoreStore in production, memoryStore in tests)
 *   bookProvider  - { getBook(id) } upstream book metadata
 *   verifyToken   - (idToken) => Promise<{ uid }>; Firebase Admin's verifyIdToken in production
 *   pusher        - { send(message) } push sender; notifications are off without it
 *   accounts      - sign-in accounts for the admin dashboard; admin endpoints are off without it
 *   adminLogin    - { email, password } for the dashboard; nobody can sign in without them
 *   rateLimit     - per-user limiter options; ipRateLimit - the pre-auth, per-address ones
 *   trustProxy    - number of reverse proxies in front of the server (0 when exposed directly)
 */
const createApp = ({
  store,
  bookProvider,
  placeProvider,
  verifyToken,
  now = Date.now,
  rateLimit = {},
  ipRateLimit = {},
  trustProxy = 0,
  pusher,
  accounts,
  adminLogin,
}) => {
  const findInactive = accounts ? createInactivityCheck({ accounts, now }) : undefined;
  const service = createService({ store, bookProvider, now, findInactive });
  const chats = createChatService({ store, pusher, now });
  const suggestions = createSuggestionService({ store, now });
  const app = express();
  app.disable('x-powered-by');
  // Behind a proxy, req.ip is the proxy's address unless Express is told to look past it.
  if (trustProxy > 0) app.set('trust proxy', trustProxy);
  app.use(express.json({ limit: '10kb' }));

  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  // A browser opening the site's address is looking for the dashboard.
  app.get('/', (_req, res) => res.redirect('/admin/'));

  const v1 = express.Router();
  v1.use(createRateLimiter({ now, limit: IP_LIMIT, ...ipRateLimit })); // coarse per-IP guard before auth work
  v1.use(createAuthMiddleware(verifyToken));
  v1.use(createRateLimiter({ now, ...rateLimit })); // per-user guard once the uid is known

  // ---- Locations
  v1.get('/spots', wrap(async (req, res) => {
    const type = req.query.type;
    if (type !== undefined && !TYPES.includes(type)) throw badRequest(`type must be one of: ${TYPES.join(', ')}.`);
    res.json({ items: await service.listSpots({ coords: parseCoords(req.query), type }) });
  }));

  v1.get('/spots/:id', wrap(async (req, res) => {
    res.json(await service.getSpot(req.params.id, { uid: req.user.uid, coords: parseCoords(req.query) }));
  }));

  /** Name of the place at a coordinate (used for pins dropped on the map). */
  v1.get('/places/reverse', wrap(async (req, res) => {
    const coords = parseCoords(req.query);
    if (!coords) throw badRequest('Send lat and lng.');
    if (!placeProvider || !placeProvider.configured) {
      throw new HttpError(503, 'places_unavailable', 'Place names are not configured on this server.');
    }
    let place;
    try {
      place = await placeProvider.reverse(coords);
    } catch {
      throw new HttpError(502, 'place_provider_unavailable', 'Place names are temporarily unavailable.');
    }
    if (!place) throw new HttpError(404, 'place_not_found', 'No known place there.');
    res.json(place);
  }));

  // ---- Readers
  v1.get('/users/:id/listings', wrap(async (req, res) => {
    res.json({ items: await service.userListings(req.user.uid, req.params.id, { coords: parseCoords(req.query) }) });
  }));

  /** Who has which book, and where. Search badges and Book Detail both read this. */
  v1.get('/availability', wrap(async (req, res) => {
    res.json(await service.availability(req.user.uid));
  }));

  /** Suspended and inactive owners, without saying which is which. */
  v1.get('/hidden-owners', wrap(async (req, res) => {
    res.json(await service.hiddenOwners(req.user.uid));
  }));

  // ---- Books
  v1.get('/books/:id', wrap(async (req, res) => {
    res.json(await service.getBook(req.params.id, { uid: req.user.uid, coords: parseCoords(req.query) }));
  }));

  // ---- Feed
  v1.get('/feed', wrap(async (req, res) => {
    res.json(await service.feed(req.user.uid, parseFeedQuery(req.query)));
  }));

  v1.get('/me/listings', wrap(async (req, res) => {
    res.json(await service.myListings(req.user.uid, { coords: parseCoords(req.query) }));
  }));

  v1.get('/me/books', wrap(async (req, res) => {
    res.json({ items: await service.myBooks(req.user.uid) });
  }));

  // ---- Suggested meetup places (an admin approves them in the dashboard)
  v1.post('/spot-suggestions', wrap(async (req, res) => {
    res.status(201).json(await suggestions.submit(req.user.uid, req.body));
  }));

  v1.get('/me/spot-suggestions', wrap(async (req, res) => {
    res.json(await suggestions.mine(req.user.uid));
  }));

  v1.delete('/me/listings', wrap(async (req, res) => {
    await service.deleteMyListings(req.user.uid);
    // Used by Delete account, so the reader's suggestions go too. Approved places stay.
    await store.deleteSuggestionsByUser(req.user.uid);
    res.status(204).end();
  }));

  v1.post('/listings',wrap(async (req, res) => {
    res.status(201).json(await service.createListing(req.user.uid, req.body));
  }));

  v1.patch('/listings/:id', wrap(async (req, res) => {
    res.json(await service.updateListing(req.user.uid, req.params.id, req.body));
  }));

  v1.delete('/listings/:id', wrap(async (req, res) => {
    await service.deleteListing(req.user.uid, req.params.id);
    res.status(204).end();
  }));

  // ---- Messaging (the app writes the messages themselves to Firestore)
  v1.post('/chats/:chatId/notify', wrap(async (req, res) => {
    res.json(await chats.notify(req.user.uid, req.params.chatId, req.body));
  }));

  v1.delete('/me/chats', wrap(async (req, res) => {
    // Same 5-minute window the app enforces before deleting an account. auth_time is in seconds.
    if (!(now() - req.user.authTime * 1000 <= 5 * 60 * 1000)) {
      throw new HttpError(403, 'recent_login_required', 'Please log out and log back in first.');
    }
    await chats.deleteMyChats(req.user.uid);
    res.status(204).end();
  }));

  // The admin API has its own sign-in, so it is mounted ahead of the app's Firebase-token routes.
  const sessions = createAdminSessions({ ...adminLogin, now });
  app.use('/v1/admin', createAdminApi({ store, accounts, sessions, now }));
  app.use('/v1', v1);
  app.use('/admin', createAdminSite());

  app.use((_req, res) => res.status(404).json({ error: { code: 'not_found', message: 'Unknown endpoint.' } }));

  app.use((err, _req, res, _next) => {
    if (err instanceof ApiError) {
      return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    }
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: { code: 'invalid_request', message: 'Body must be valid JSON.' } });
    }
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ error: { code: 'payload_too_large', message: 'Request body is too large.' } });
    }
    console.error('Unhandled API error:', err && err.message);
    return res.status(500).json({ error: { code: 'internal_error', message: 'Something went wrong.' } });
  });

  return app;
};

module.exports = { createApp };
