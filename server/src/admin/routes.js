/* eslint-env node */
/** Admin API (mounted under /v1/admin) and the static dashboard (/admin). */
const path = require('path');
const express = require('express');
const { ApiError } = require('../errors');
const { createRateLimiter } = require('../rateLimit');
const { createAdminService } = require('./adminService');

// Sign-in attempts per address, to slow down password guessing.
const LOGIN_LIMIT = { limit: 10, windowMs: 15 * 60 * 1000 };
const REQUEST_LIMIT = { limit: 600 };

const wrap = handler => (req, res, next) => Promise.resolve(handler(req, res)).catch(next);

const createAdminApi = ({ store, accounts, sessions, now }) => {
  const router = express.Router();
  router.use(createRateLimiter({ now, ...REQUEST_LIMIT }));
  router.post('/login', createRateLimiter({ now, ...LOGIN_LIMIT }), wrap(async (req, res) => {
    res.json(sessions.login(req.body));
  }));
  // Everything below needs a dashboard session.
  router.use(sessions.require);
  router.post('/logout', (req, res) => {
    sessions.logout(req);
    res.status(204).end();
  });
  if (!accounts) {
    router.use((_req, _res, next) =>
      next(new ApiError(503, 'admin_unavailable', 'The admin dashboard is not configured on this server.')),
    );
    return router;
  }
  const admin = createAdminService({ store, accounts, now });
  const get = (route, handler) => router.get(route, wrap(async (req, res) => res.json(await handler(req))));
  const post = (route, handler) => router.post(route, wrap(async (req, res) => res.json(await handler(req))));

  get('/me', async req => ({ email: req.admin }));
  get('/overview', () => admin.overview());
  get('/reports', req => admin.reports({ status: req.query.status }));
  get('/reports/:id', req => admin.report(req.admin, req.params.id));
  post('/reports/:id/resolve', req => admin.resolveReport(req.admin, req.params.id, req.body));
  post('/reports/:id/reopen', req => admin.reopenReport(req.admin, req.params.id, req.body));
  get('/users', () => admin.users());
  get('/users/:id', req => admin.user(req.params.id));
  post('/users/:id/suspend', req => admin.suspendUser(req.admin, req.params.id, req.body));
  post('/users/:id/unsuspend', req => admin.unsuspendUser(req.admin, req.params.id, req.body));
  get('/listings', () => admin.listings());
  post('/listings/:id/remove', req => admin.removeListing(req.admin, req.params.id, req.body));
  get('/suggestions', req => admin.suggestions({ status: req.query.status }));
  get('/suggestions/:id', req => admin.suggestion(req.params.id));
  post('/suggestions/:id/approve', req => admin.approveSuggestion(req.admin, req.params.id, req.body));
  post('/suggestions/:id/decline', req => admin.declineSuggestion(req.admin, req.params.id, req.body));
  get('/blocks', () => admin.blocks());
  get('/activity', () => admin.activity());
  return router;
};

/** The dashboard's files. */
const createAdminSite = () => {
  const router = express.Router();
  router.use((_req, res, next) => {
    // The page shows text written by readers: allow no outside or inline scripts.
    res.set({
      'Content-Security-Policy': [
        "default-src 'self'",
        'img-src https: data:',
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
      ].join('; '),
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-store',
    });
    next();
  });
  router.use(express.static(path.join(__dirname, 'public')));
  return router;
};

module.exports = { createAdminApi, createAdminSite };
