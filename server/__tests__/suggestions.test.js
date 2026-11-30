/* eslint-env jest, node */
const http = require('http');
const { createApp } = require('../src/app');
const { createMemoryStore } = require('../src/store/memoryStore');

const LOGIN = { email: 'boss@x.test', password: 'long-test-password' };
const TOKENS = { 'tok-ana': { uid: 'ana' }, 'tok-ben': { uid: 'ben' } };
const EXISTING = { id: 'ayala', name: 'Ayala Center Cebu', type: 'mall', city: 'Cebu City', lat: 10.3187, lng: 123.9053, active: true };
const place = (over = {}) => ({
  name: 'Corner Reading Cafe', type: 'cafe', lat: 10.3188, lng: 123.9054, city: 'Cebu City',
  address: 'Banilad', openHours: '9 AM', note: 'Quiet and busy', ...over,
});

const servers = [];
afterEach(() => Promise.all(servers.splice(0).map(s => new Promise(resolve => s.close(resolve)))));

const setup = async () => {
  let clock = 1000;
  const store = createMemoryStore({ spots: [EXISTING], users: { ana: { username: 'Ana' } } });
  const app = createApp({
    store,
    bookProvider: { getBook: async () => null },
    accounts: { list: async () => [], get: async () => null, setDisabled: async () => {} },
    adminLogin: LOGIN,
    verifyToken: async token => {
      if (!TOKENS[token]) throw new Error('bad token');
      return TOKENS[token];
    },
    now: () => (clock += 10),
  });
  const server = await new Promise(resolve => {
    const s = app.listen(0, () => resolve(s));
  });
  servers.push(server);

  const call = (method, path, { token = 'tok-ana', body } = {}) =>
    new Promise((resolve, reject) => {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const headers = {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(payload ? { 'content-type': 'application/json' } : {}),
      };
      const req = http.request({ port: server.address().port, method, path, headers }, res => {
        let data = '';
        res.on('data', c => (data += c));
        res.on('end', () => resolve({ status: res.statusCode, json: data ? JSON.parse(data) : null }));
      });
      req.on('error', reject);
      if (payload) req.write(payload);
      req.end();
    });
  const adminToken = (await call('POST', '/v1/admin/login', { token: null, body: LOGIN })).json.token;
  const submit = (body = place(), token = 'tok-ana') => call('POST', '/v1/spot-suggestions', { token, body });
  const admin = (method, path, body) => call(method, `/v1/admin${path}`, { token: adminToken, body });
  const advance = ms => (clock += ms);
  return { call, submit, admin, store, advance };
};

describe('suggesting a meetup place', () => {
  it('saves a pending suggestion without creating a spot', async () => {
    const { submit, call, store } = await setup();
    const res = await submit(place({ name: '  Corner   Reading Cafe ', userId: 'ben', status: 'approved', active: true }));
    expect(res.status).toBe(201);
    // Who sent it and its status come from the server, not the request.
    expect(res.json).toMatchObject({ name: 'Corner Reading Cafe', userId: 'ana', status: 'pending' });
    expect(res.json.active).toBeUndefined();
    expect(await store.getSpots()).toHaveLength(1);
    expect((await call('GET', '/v1/me/spot-suggestions')).json.items).toMatchObject([{ status: 'pending', reviewNote: null }]);
    expect((await call('GET', '/v1/me/spot-suggestions', { token: 'tok-ben' })).json.items).toEqual([]);
  });

  it('needs a signed-in reader and complete, valid details', async () => {
    const { submit, call } = await setup();
    expect((await call('POST', '/v1/spot-suggestions', { token: null, body: place() })).status).toBe(401);
    const bad = [
      { name: '' }, { name: 'ab' }, { name: 'x'.repeat(61) }, { type: 'house' }, { city: ' ' },
      { lat: undefined }, { lat: '10.3' }, { lat: 91 }, { lng: -181 }, { address: 'x'.repeat(121) },
      { note: 'x'.repeat(281) }, { openHours: 5 },
    ];
    for (const over of bad) expect([over, (await submit(place(over))).status]).toEqual([over, 400]);
  });

  it('refuses duplicates and more than five waiting', async () => {
    const { submit } = await setup();
    expect((await submit(place({ name: 'ayala center cebu' }))).json.error.code).toBe('spot_exists');
    // The same name in another city is a different place.
    expect((await submit(place({ name: 'Ayala Center Cebu', city: 'Manila' }))).status).toBe(201);
    expect((await submit(place({ name: 'Ayala Center Cebu', city: 'manila' }))).json.error.code).toBe('suggestion_exists');
    for (let i = 0; i < 4; i += 1) await submit(place({ name: `Place ${i}` }));
    expect((await submit(place({ name: 'One too many' }))).json.error.code).toBe('too_many_suggestions');
    expect((await submit(place({ name: 'One too many' }), 'tok-ben')).status).toBe(201);
  });
});

describe('reviewing suggestions', () => {
  it('is closed to app users', async () => {
    const { submit, call } = await setup();
    const { json } = await submit();
    for (const [method, path] of [['GET', ''], ['GET', `/${json.id}`], ['POST', `/${json.id}/approve`], ['POST', `/${json.id}/decline`]]) {
      const res = await call(method, `/v1/admin/suggestions${path}`, { body: method === 'POST' ? { note: 'x' } : undefined });
      expect(res.status).toBe(401);
    }
  });

  it('lists what is waiting and shows spots nearby', async () => {
    const { submit, admin } = await setup();
    const { json } = await submit();
    expect((await admin('GET', '/overview')).json.pendingSuggestions).toBe(1);
    expect((await admin('GET', '/suggestions')).json.items).toMatchObject([{ id: json.id, suggestedBy: { username: 'Ana' } }]);
    const detail = (await admin('GET', `/suggestions/${json.id}`)).json;
    expect(detail.nearby).toMatchObject([{ id: 'ayala' }]);
    expect((await admin('GET', '/suggestions?status=nope')).status).toBe(400);
    expect((await admin('GET', '/suggestions/missing')).status).toBe(404);
  });

  it('approves with corrections, adds the spot, tells the reader and logs it', async () => {
    const { submit, admin, call, store, advance } = await setup();
    const { json } = await submit();
    expect((await call('GET', '/v1/spots')).json.items).toHaveLength(1);
    const body = { note: 'Good choice', place: { ...place({ name: 'Corner Café' }), safetyNote: 'Meet by the counter' } };
    expect((await admin('POST', `/suggestions/${json.id}/approve`, body)).json).toMatchObject({ status: 'approved', spotId: 'corner-cafe' });
    expect((await store.getSpots())[1]).toMatchObject({ id: 'corner-cafe', name: 'Corner Café', active: true, safetyNote: 'Meet by the counter' });
    // The API's spot list is cached for a minute.
    advance(60000);
    expect((await call('GET', '/v1/spots')).json.items).toHaveLength(2);
    expect((await call('GET', '/v1/me/spot-suggestions')).json.items[0]).toMatchObject({ status: 'approved', reviewNote: 'Good choice' });
    expect((await call('GET', '/v1/me/spot-suggestions')).json.items[0].review).toBeUndefined();
    expect((await admin('GET', '/activity')).json.items[0]).toMatchObject({ action: 'approve_spot', targets: [{ id: 'ana' }] });
    expect((await admin('POST', `/suggestions/${json.id}/approve`, body)).status).toBe(409);
    expect((await admin('POST', `/suggestions/${json.id}/decline`, { note: 'x' })).status).toBe(409);
  });

  it('never overwrites a spot with the same name', async () => {
    const { submit, admin, store } = await setup();
    const { json } = await submit(place({ name: 'Ayala Center Cebu', city: 'Manila' }));
    const res = await admin('POST', `/suggestions/${json.id}/approve`, { note: 'ok', place: place({ name: 'Ayala Center Cebu', city: 'Manila' }) });
    expect(res.json.spotId).toBe('ayala-center-cebu');
    // "ayala" is taken only by id here, so add another with the slug already used.
    const second = await submit(place({ name: 'Ayala Center Cebu', city: 'Davao' }));
    const again = await admin('POST', `/suggestions/${second.json.id}/approve`, { note: 'ok', place: place({ name: 'Ayala Center Cebu', city: 'Davao' }) });
    expect(again.json.spotId).toBe('ayala-center-cebu-davao');
    expect(await store.getSpots()).toHaveLength(3);
  });

  it('declines with a reason and adds nothing', async () => {
    const { submit, admin, call, store } = await setup();
    const { json } = await submit();
    expect((await admin('POST', `/suggestions/${json.id}/decline`, { note: '' })).status).toBe(400);
    expect((await admin('POST', `/suggestions/${json.id}/decline`, { note: 'Private property' })).status).toBe(200);
    expect(await store.getSpots()).toHaveLength(1);
    expect((await call('GET', '/v1/me/spot-suggestions')).json.items[0]).toMatchObject({ status: 'declined', reviewNote: 'Private property' });
  });

  it('keeps a suggestion pending when the corrected details are invalid', async () => {
    const { submit, admin, store } = await setup();
    const { json } = await submit();
    expect((await admin('POST', `/suggestions/${json.id}/approve`, { note: 'ok', place: place({ lat: null }) })).status).toBe(400);
    expect((await admin('POST', `/suggestions/${json.id}/approve`, { note: 'ok' })).status).toBe(400);
    expect((await store.getSuggestion(json.id)).status).toBe('pending');
  });

  it("removes a deleted reader's suggestions", async () => {
    const { submit, call, store } = await setup();
    await submit();
    await submit(place(), 'tok-ben');
    expect((await call('DELETE', '/v1/me/listings')).status).toBe(204);
    expect((await store.listSuggestions()).map(s => s.userId)).toEqual(['ben']);
  });
});
