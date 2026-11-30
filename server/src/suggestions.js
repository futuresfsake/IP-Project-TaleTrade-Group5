/* eslint-env node */
/**
 * Meetup places suggested by readers. A suggestion is only a request: it becomes a meetup spot
 * when an admin approves it in the dashboard.
 */
const { badRequest, conflict } = require('./errors');
const { parseCoords } = require('./validation');

const SPOT_TYPES = ['mall', 'library', 'bookstore', 'cafe', 'campus', 'other'];
const MAX_PENDING = 5;
const LIMITS = { name: 60, city: 60, address: 120, openHours: 80, note: 280, safetyNote: 280 };

const text = (value, field, { required = false } = {}) => {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string') throw badRequest(`${field} must be text.`);
  const clean = value.trim().replace(/\s+/g, ' ');
  if (required && !clean) throw badRequest(`${field} is required.`);
  if (clean.length > LIMITS[field]) throw badRequest(`${field} must be at most ${LIMITS[field]} characters.`);
  return clean;
};

/** The place itself, as sent by a reader or as corrected by an admin. */
const parsePlace = body => {
  const input = body && typeof body === 'object' ? body : {};
  const name = text(input.name, 'name', { required: true });
  if (name.length < 3) throw badRequest('name must be at least 3 characters.');
  if (!SPOT_TYPES.includes(input.type)) throw badRequest(`type must be one of: ${SPOT_TYPES.join(', ')}.`);
  if (typeof input.lat !== 'number' || typeof input.lng !== 'number') {
    throw badRequest('Pin the place on the map (lat and lng).');
  }
  const { lat, lng } = parseCoords({ lat: String(input.lat), lng: String(input.lng) });
  return {
    name,
    type: input.type,
    lat,
    lng,
    city: text(input.city, 'city', { required: true }),
    address: text(input.address, 'address'),
    openHours: text(input.openHours, 'openHours'),
  };
};

const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
const newest = (a, b) => b.createdAt - a.createdAt;

const createSuggestionService = ({ store, now = Date.now }) => ({
  async submit(uid, body) {
    const place = parsePlace(body);
    const note = text(body.note, 'note');
    const [spots, mine] = await Promise.all([store.getSpots(), store.listSuggestionsByUser(uid)]);
    const sameCity = other => sameName(other.name, place.name) && sameName(other.city || '', place.city);
    if (spots.some(sameCity)) throw conflict('spot_exists', 'That place is already a meetup spot.');
    const pending = mine.filter(s => s.status === 'pending');
    if (pending.some(sameCity)) throw conflict('suggestion_exists', 'You already suggested that place.');
    if (pending.length >= MAX_PENDING) {
      throw conflict('too_many_suggestions', `You have ${MAX_PENDING} suggestions waiting for review. Try again later.`);
    }
    const suggestion = { ...place, note, userId: uid, status: 'pending', createdAt: now() };
    return { id: await store.createSuggestion(suggestion), ...suggestion };
  },

  /** The caller's own suggestions, newest first, without internal review details. */
  async mine(uid) {
    const rows = (await store.listSuggestionsByUser(uid)).sort(newest);
    return {
      items: rows.map(({ review, userId, ...s }) => ({ ...s, reviewNote: review ? review.note : null })),
    };
  },
});

module.exports = { createSuggestionService, parsePlace, text, SPOT_TYPES, MAX_PENDING };
