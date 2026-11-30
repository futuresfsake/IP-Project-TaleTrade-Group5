/* eslint-env node */
/**
 * Dashboard sign-in: one email and password set on the server (ADMIN_EMAIL and
 * ADMIN_PASSWORD), exchanged for a random session token. Sessions live in memory, so
 * restarting the server signs admins out.
 */
const crypto = require('crypto');
const { ApiError, unauthorized, badRequest } = require('../errors');

const MIN_PASSWORD_LENGTH = 8;
const SESSION_MS = 8 * 60 * 60 * 1000;

const digest = value => crypto.createHash('sha256').update(value, 'utf8').digest();
/** Compares without leaking, through timing, how much of a guess was right. */
const same = (a, b) => crypto.timingSafeEqual(digest(a), digest(b));

const createAdminSessions = ({ email, password, now = Date.now } = {}) => {
  const configured = !!email && typeof password === 'string' && password.length >= MIN_PASSWORD_LENGTH;
  const sessions = new Map(); // digest of the token -> expiry
  const keyOf = token => digest(token).toString('hex');
  const tokenOf = req => (/^Bearer (.+)$/i.exec(req.get('authorization') || '') || [])[1];

  const requireConfigured = () => {
    if (!configured) {
      throw new ApiError(
        503,
        'admin_unavailable',
        `Set ADMIN_EMAIL and an ADMIN_PASSWORD of at least ${MIN_PASSWORD_LENGTH} characters on the server.`,
      );
    }
  };

  return {
    login(body) {
      requireConfigured();
      const given = body || {};
      if (typeof given.email !== 'string' || typeof given.password !== 'string') {
        throw badRequest('Send an email and password.');
      }
      // Both are always compared, so a wrong email takes as long as a wrong password.
      const matches = [
        same(given.email.trim().toLowerCase(), email.trim().toLowerCase()),
        same(given.password, password),
      ];
      if (!matches.every(Boolean)) throw unauthorized('Wrong email or password.');

      sessions.forEach((expiresAt, key) => expiresAt <= now() && sessions.delete(key));
      const token = crypto.randomBytes(32).toString('base64url');
      sessions.set(keyOf(token), now() + SESSION_MS);
      return { token, email, expiresAt: now() + SESSION_MS };
    },

    logout(req) {
      const token = tokenOf(req);
      if (token) sessions.delete(keyOf(token));
    },

    /** Express middleware: sets req.admin (the admin's email) or answers 401. */
    require(req, _res, next) {
      try {
        requireConfigured();
        const token = tokenOf(req);
        const expiresAt = token && sessions.get(keyOf(token));
        if (!expiresAt || expiresAt <= now()) throw unauthorized('Sign in to the admin dashboard.');
        req.admin = email;
        next();
      } catch (error) {
        next(error);
      }
    },
  };
};

module.exports = { createAdminSessions, SESSION_MS };
