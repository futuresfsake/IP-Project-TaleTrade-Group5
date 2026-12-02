/* eslint-env jest, node */
const http = require('http');
const { createApp } = require('../src/app');
const { createMemoryStore } = require('../src/store/memoryStore');
const { createFirebaseAccounts } = require('../src/admin/accounts');
const { createService } = require('../src/service');
const { isInactive, lastActiveAt, createInactivityCheck } = require('../src/inactivity');

const LOGIN = { email: 'boss@x.test', password: 'long-test-password' };
const TOKENS = { 'tok-ana': { uid: 'ana' } };

const listing = (ownerId, bookId, status = 'available') => ({
  id: `${ownerId}_${bookId}`, ownerId, bookId, title: bookId, status, spotIds: [], createdAt: 1, updatedAt: 1,
});
const report = (id, reporterId, reportedId, over = {}) => ({
  id, reporterId, reportedId, chatId: [reporterId, reportedId].sort().join('_'), reason: 'scam', details: 'Asked for money', createdAt: 100, ...over,
});

const servers = [];
afterEach(() => Promise.all(servers.splice(0).map(s => new Promise(resolve => s.close(resolve)))));

const setup = async ({ withAccounts = true, adminLogin = LOGIN, signIn = true, start = 1000 } = {}) => {
  let clock = start;
  const people = {
    root: { uid: 'root', email: 'root@x.test', disabled: false },
    ana: { uid: 'ana', email: 'ana@x.test', disabled: false },
    ben: { uid: 'ben', email: 'ben@x.test', disabled: false },
  };
  const accounts = {
    list: async () => Object.values(people).map(p => ({ ...p })),
    get: async uid => (people[uid] ? { ...people[uid] } : null),
    setDisabled: async (uid, disabled) => {
      people[uid].disabled = disabled;
    },
  };
  const store = createMemoryStore({
    users: { ana: { username: 'Ana' }, ben: { username: 'Ben' } },
    listings: [listing('ben', 'dune'), listing('ben', 'circe', 'unavailable'), listing('ana', 'emma')],
    chats: {
      ana_ben: { messages: { m2: { senderId: 'ben', text: 'Send money first', sentAt: 20 }, m1: { senderId: 'ana', text: 'Hi', sentAt: 10 } } },
      ben_root: { messages: { z: { senderId: 'ben', text: 'unrelated', sentAt: 1 } } },
    },
    reports: [
      // A forged chatId must not choose which conversation the admin reads.
      report('r1', 'ana', 'ben', { chatId: 'ben_root' }),
      report('r2', 'root', 'ben', { createdAt: 200, reason: 'spam', status: 'dismissed' }),
      report('r3', 'ana', 'gone', { createdAt: 50 }),
    ],
    blocks: [{ blockerId: 'ana', blockedId: 'ben', at: 5 }],
  });
  const app = createApp({
    store,
    accounts: withAccounts ? accounts : undefined,
    adminLogin,
    bookProvider: { getBook: async () => null },
    verifyToken: async token => {
      if (!TOKENS[token]) throw new Error('bad token');
      return TOKENS[token];
    },
    now: () => clock,
  });
  const server = await new Promise(resolve => {
    const s = app.listen(0, () => resolve(s));
  });
  servers.push(server);

  let adminToken = null;
  const call = (method, path, { token = adminToken, body } = {}) =>
    new Promise((resolve, reject) => {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const headers = {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(payload ? { 'content-type': 'application/json' } : {}),
      };
      const req = http.request({ port: server.address().port, method, path, headers }, res => {
        let data = '';
        res.on('data', c => (data += c));
        res.on('end', () => {
          const isJson = /json/.test(res.headers['content-type'] || '');
          resolve({ status: res.statusCode, json: isJson ? JSON.parse(data) : null, text: data, headers: res.headers });
        });
      });
      req.on('error', reject);
      if (payload) req.write(payload);
      req.end();
    });
  const login = (body = LOGIN) => call('POST', '/v1/admin/login', { token: null, body });
  if (signIn) adminToken = (await login()).json.token || null;
  const advance = ms => (clock += ms);
  const get = path => call('GET', `/v1/admin${path}`);
  const post = (path, body = { note: 'Because.' }) => call('POST', `/v1/admin${path}`, { body });
  return { call, get, post, login, advance, store, people };
};

const ROUTES = [
  ['GET', '/me'], ['GET', '/overview'], ['GET', '/reports'], ['GET', '/reports/r1'], ['POST', '/reports/r1/resolve'],
  ['POST', '/reports/r1/reopen'], ['GET', '/users'], ['GET', '/users/ben'], ['POST', '/users/ben/suspend'],
  ['POST', '/users/ben/unsuspend'], ['GET', '/listings'], ['POST', '/listings/ben_dune/remove'], ['GET', '/blocks'], ['GET', '/activity'],
];

describe('admin access', () => {
  it('refuses every endpoint without a dashboard session', async () => {
    const { call, people, store } = await setup({ signIn: false });
    for (const [method, route] of ROUTES) {
      const body = method === 'POST' ? { note: 'x', outcome: 'dismissed' } : undefined;
      // An app user's Firebase token is not a dashboard session.
      for (const token of [null, 'tok-ana', 'made-up']) {
        const res = await call(method, `/v1/admin${route}`, { token, body });
        expect([route, res.status]).toEqual([route, 401]);
      }
    }
    expect(people.ben.disabled).toBe(false);
    expect(await store.listAdminActions(10)).toEqual([]);
  });

  it('signs in only with the configured email and password', async () => {
    const { login, call } = await setup({ signIn: false });
    expect((await login({ ...LOGIN, password: 'wrong-password' })).status).toBe(401);
    expect((await login({ ...LOGIN, email: 'other@x.test' })).status).toBe(401);
    expect((await login({ email: LOGIN.email })).status).toBe(400);
    const ok = await login({ ...LOGIN, email: ' Boss@X.test ' });
    expect(ok.status).toBe(200);
    expect((await call('GET', '/v1/admin/me', { token: ok.json.token })).json).toEqual({ email: LOGIN.email });
  });

  it('does not give an admin session access to the app API', async () => {
    const { call } = await setup();
    expect((await call('GET', '/v1/feed')).status).toBe(401);
    expect((await call('GET', '/v1/feed', { token: 'tok-ana' })).status).toBe(200);
  });

  it('ends sessions on sign-out and after 8 hours', async () => {
    const first = await setup();
    expect((await first.call('POST', '/v1/admin/logout')).status).toBe(204);
    expect((await first.get('/me')).status).toBe(401);

    const second = await setup();
    second.advance(8 * 60 * 60 * 1000 - 1);
    expect((await second.get('/me')).status).toBe(200);
    second.advance(1);
    expect((await second.get('/me')).status).toBe(401);
  });

  it('limits sign-in attempts', async () => {
    const { login, advance } = await setup({ signIn: false });
    for (let i = 0; i < 10; i += 1) await login({ ...LOGIN, password: 'wrong-password' });
    expect((await login()).status).toBe(429);
    advance(15 * 60 * 1000);
    expect((await login()).status).toBe(200);
  });

  it('stays closed until a long enough password is configured', async () => {
    for (const adminLogin of [undefined, { email: 'boss@x.test' }, { email: 'boss@x.test', password: 'short' }]) {
      const { login, get } = await setup({ adminLogin: adminLogin || {}, signIn: false });
      expect((await login({ email: 'boss@x.test', password: 'short' })).status).toBe(503);
      expect((await get('/overview')).status).toBe(503);
    }
  });

  it('reports when accounts are not configured', async () => {
    const { get } = await setup({ withAccounts: false });
    expect((await get('/overview')).status).toBe(503);
  });

  it("sends the site's address to the dashboard", async () => {
    const { call } = await setup({ signIn: false });
    const res = await call('GET', '/', { token: null });
    expect([res.status, res.headers.location]).toEqual([302, '/admin/']);
  });

  it('serves the dashboard with a strict content policy', async () => {
    const { call } = await setup();
    const page = await call('GET', '/admin/', { token: null });
    expect(page.status).toBe(200);
    expect(page.text).toContain('TaleTrade Admin');
    expect(page.headers['content-security-policy']).toContain("default-src 'self'");
    expect(page.headers['content-security-policy']).not.toContain('unsafe-inline');
    expect((await call('GET', '/admin/app.js', { token: null })).status).toBe(200);
  });
});

describe('overview and reports', () => {
  it('counts what needs attention', async () => {
    const { get } = await setup();
    expect((await get('/overview')).json).toMatchObject({
      users: 3, suspended: 0, listings: 3, chats: 2, blocks: 1, oldestOpenReportAt: 50, oldestOpenReportId: 'r3',
      reports: { total: 3, open: 2, openByReason: { scam: 2 } },
    });
  });

  it('lists open reports newest first, treating a report without a status as open', async () => {
    const { get } = await setup();
    const { items } = (await get('/reports')).json;
    expect(items.map(r => r.id)).toEqual(['r1', 'r3']);
    expect(items[0]).toMatchObject({ status: 'open', reportsAgainstReported: 2, reporter: { username: 'Ana' }, reported: { email: 'ben@x.test' } });
    expect(items[1].reported).toMatchObject({ id: 'gone', deleted: true });
    expect((await get('/reports?status=all')).json.items).toHaveLength(3);
    expect((await get('/reports?status=nope')).status).toBe(400);
  });

  it('shows the case with the conversation between the two people, and logs the access', async () => {
    const { get, store } = await setup();
    const { json } = await get('/reports/r1');
    expect(json.messages.map(m => m.text)).toEqual(['Hi', 'Send money first']);
    expect(json.history).toMatchObject({ blockedByCount: 1, reporterBlockedReported: true, reportedBlockedReporter: false, reportsMadeByReporter: 2 });
    expect(json.history.reportsAgainstReported.map(r => r.id)).toEqual(['r2']);
    expect(json.listings).toHaveLength(2);
    expect(await store.listAdminActions(1)).toMatchObject([{ action: 'view_conversation', adminId: 'boss@x.test', targetId: 'ana_ben' }]);
    expect((await get('/reports/nope')).status).toBe(404);
  });

  it('needs a note and a valid outcome', async () => {
    const { post } = await setup();
    expect((await post('/reports/r1/resolve', { outcome: 'dismissed', note: '  ' })).status).toBe(400);
    expect((await post('/reports/r1/resolve', { outcome: 'maybe', note: 'x' })).status).toBe(400);
    expect((await post('/reports/r1/resolve', { outcome: 'dismissed', suspend: true, note: 'x' })).status).toBe(400);
    expect((await post('/reports/r1/resolve', { outcome: 'dismissed', note: 'x'.repeat(501) })).status).toBe(400);
  });

  it('dismisses, refuses a second decision, and reopens', async () => {
    const { post, store, people } = await setup();
    expect((await post('/reports/r1/resolve', { outcome: 'dismissed', note: 'No evidence' })).status).toBe(200);
    expect(await store.getReport('r1')).toMatchObject({ status: 'dismissed', resolution: { note: 'No evidence', by: 'boss@x.test', suspended: false } });
    expect(people.ben.disabled).toBe(false);
    expect((await post('/reports/r1/resolve', { outcome: 'actioned', note: 'x' })).status).toBe(409);
    expect((await post('/reports/r1/reopen')).status).toBe(200);
    expect((await store.getReport('r1')).status).toBe('open');
    expect((await post('/reports/r1/reopen')).status).toBe(409);
  });

  it('suspends while closing a report', async () => {
    const { post, store, people } = await setup();
    expect((await post('/reports/r1/resolve', { outcome: 'actioned', suspend: true, note: 'Scam' })).status).toBe(200);
    expect(people.ben.disabled).toBe(true);
    expect(Object.keys(await store.listSuspended())).toEqual(['ben']);
    expect((await store.listAdminActions(10)).map(a => a.action)).toEqual(['action_report', 'suspend_user']);
  });
});

describe('accounts and listings', () => {
  it('suspends an account, hides its listings, then restores it', async () => {
    const { post, get, store, people } = await setup();
    expect((await post('/users/ben/suspend')).status).toBe(200);
    expect(people.ben.disabled).toBe(true);
    expect((await store.getListing('ben_dune')).status).toBe('unavailable');
    expect((await store.getListing('ana_emma')).status).toBe('available');
    expect((await get('/users/ben')).json.user).toMatchObject({ suspended: true, suspension: { reason: 'Because.', by: 'boss@x.test' } });

    expect((await post('/users/ben/unsuspend')).status).toBe(200);
    expect(people.ben.disabled).toBe(false);
    expect(await store.listSuspended()).toEqual({});
    // The owner decides when to show them again.
    expect((await store.getListing('ben_dune')).status).toBe('unavailable');
  });

  it('needs a known account and a note', async () => {
    const { post } = await setup();
    expect((await post('/users/gone/suspend')).status).toBe(404);
    expect((await post('/users/ben/suspend', {})).status).toBe(400);
  });

  it('puts the most reported users first', async () => {
    const { get } = await setup();
    const { items } = (await get('/users')).json;
    expect(items[0]).toMatchObject({ id: 'ben', openReportCount: 1, reportCount: 2, blockedByCount: 1 });
    expect((await get('/users/nobody')).status).toBe(404);
  });

  it('removes a listing and records why', async () => {
    const { post, get, store } = await setup();
    expect((await post('/listings/ben_dune/remove', { note: 'Fake book' })).status).toBe(200);
    expect(await store.getListing('ben_dune')).toBeNull();
    expect((await post('/listings/ben_dune/remove')).status).toBe(404);
    const { items } = (await get('/activity')).json;
    expect(items[0]).toMatchObject({ action: 'remove_listing', note: 'Fake book', targets: [{ id: 'ben' }] });
  });

  it('summarises blocks', async () => {
    const { get } = await setup();
    const { json } = await get('/blocks');
    expect(json.items[0]).toMatchObject({ blocker: { username: 'Ana' }, blocked: { username: 'Ben' } });
    expect(json.mostBlocked[0]).toMatchObject({ blockedByCount: 1, reportCount: 2 });
  });
});

describe('inactive accounts', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const NOW = 1000 * DAY;
  const account = (uid, over) => ({ uid, createdAt: NOW - 900 * DAY, disabled: false, ...over });

  it('goes by the latest sign of use, from 180 days', () => {
    expect(isInactive(account('a', { lastSignInAt: NOW - 180 * DAY }), NOW)).toBe(true);
    expect(isInactive(account('a', { lastSignInAt: NOW - 180 * DAY + 1 }), NOW)).toBe(false);
    // Signed in long ago, but still using the app.
    expect(isInactive(account('a', { lastSignInAt: NOW - 400 * DAY, lastRefreshAt: NOW - DAY }), NOW)).toBe(false);
    // A new account that has not come back yet is judged by when it was created.
    expect(isInactive(account('a', { createdAt: NOW - DAY }), NOW)).toBe(false);
    expect(lastActiveAt({ uid: 'a' })).toBeNull();
    expect(isInactive(null, NOW)).toBe(false);
  });

  it('notices a returning reader at once and hides nobody when the lookup fails', async () => {
    const people = { old: account('old'), busy: account('busy', { lastRefreshAt: NOW }) };
    const accounts = { get: jest.fn(async uid => people[uid]) };
    const check = createInactivityCheck({ accounts, now: () => NOW });
    expect([...(await check(['old', 'busy', 'old']))]).toEqual(['old']);
    people.old.lastRefreshAt = NOW;
    expect((await check(['old', 'busy'])).size).toBe(0);
    // "busy" was cached as active, so only "old" was looked up again.
    expect(accounts.get).toHaveBeenCalledTimes(3);

    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
    const failing = createInactivityCheck({ accounts: { get: async () => { throw new Error('down'); } } });
    expect((await failing(['old'])).size).toBe(0);
    quiet.mockRestore();
  });

  it('leaves suspended owners out of owner lists until they are restored', async () => {
    const store = createMemoryStore({
      myBooks: { ana: [{ bookId: 'dune', title: 'Dune' }], ben: [{ bookId: 'dune', title: 'Dune' }] },
    });
    const service = createService({ store, bookProvider: { getBook: async () => null }, now: () => NOW });
    const owners = async () => (await service.availability('ana')).works[0].owners.map(o => o.id);

    await store.setSuspended('ben', { reason: 'spam', by: 'admin', at: NOW });
    expect(await owners()).toEqual(['ana']);
    expect(await service.hiddenOwners('ana')).toEqual({ ids: ['ben'] });

    await store.setSuspended('ben', null);
    expect(await owners()).toEqual(['ana', 'ben']);
    expect(await service.hiddenOwners('ana')).toEqual({ ids: [] });
  });

  it("hides an inactive owner's listings from others but not from the owner", async () => {
    const people = { ana: account('ana', { lastRefreshAt: NOW }), ben: account('ben') };
    const spot = { id: 's', name: 'Spot', type: 'mall', lat: 1, lng: 1, active: true };
    const own = (ownerId, bookId) => ({ ...listing(ownerId, bookId), spotIds: ['s'] });
    const store = createMemoryStore({
      spots: [spot],
      myBooks: { ana: [{ bookId: 'emma', title: 'Emma' }], ben: [{ bookId: 'dune', title: 'Dune' }] },
      listings: [own('ana', 'emma'), own('ben', 'dune')],
    });
    const findInactive = createInactivityCheck({ accounts: { get: async uid => people[uid] }, now: () => NOW });
    const service = createService({ store, bookProvider: { getBook: async () => null }, now: () => NOW, findInactive });
    const query = { filter: 'all', limit: 20, cursor: null };

    expect((await service.feed('ana', query)).items.map(i => i.id)).toEqual(['ana_emma']);
    expect((await service.userListings('ana', 'ben')).length).toBe(0);
    expect((await service.getSpot('s', { uid: 'ana' })).listings.map(i => i.id)).toEqual(['ana_emma']);
    expect((await service.listSpots({}))[0].listingCount).toBe(1);
    expect((await service.getBook('dune', { uid: 'ana' })).community.listingCount).toBe(0);
    // Ben's only book disappears from owner lists, but Ben still sees it.
    expect((await service.availability('ana')).works.map(w => w.title)).toEqual(['Emma']);
    expect((await service.availability('ben')).works.map(w => w.title)).toContain('Dune');
    expect(await service.hiddenOwners('ana')).toEqual({ ids: ['ben'] });
    expect(await service.hiddenOwners('ben')).toEqual({ ids: [] });
    expect((await service.myListings('ben')).items.map(i => i.id)).toEqual(['ben_dune']);
    // Nothing was changed or removed.
    expect(await store.getListing('ben_dune')).toMatchObject({ status: 'available' });

    people.ben.lastRefreshAt = NOW;
    expect((await service.feed('ana', query)).items).toHaveLength(2);
  });

  it('shows up in the dashboard counts and user list', async () => {
    const { get, people } = await setup({ start: NOW });
    people.ben.lastSignInAt = NOW - 200 * DAY;
    expect((await get('/overview')).json).toMatchObject({ inactive: 1, inactiveAfterDays: 180 });
    const { items } = (await get('/users')).json;
    expect(items.find(u => u.id === 'ben')).toMatchObject({ inactive: true, lastActiveAt: NOW - 200 * DAY });
    expect(items.find(u => u.id === 'ana')).toMatchObject({ inactive: false, lastActiveAt: null });
  });

  it('reads many accounts in batches of 100', async () => {
    const auth = { getUsers: jest.fn(async ids => ({ users: ids.map(({ uid }) => ({ uid, metadata: {} })) })) };
    const found = await createFirebaseAccounts(auth).getMany(Array.from({ length: 150 }, (_, i) => `u${i}`));
    expect(found).toHaveLength(150);
    expect(auth.getUsers.mock.calls.map(c => c[0].length)).toEqual([100, 50]);
  });
});

describe('Firebase accounts', () => {
  const record = { uid: 'u', disabled: false, metadata: { creationTime: 'Mon, 30 Nov 2026 00:00:00 GMT' } };

  it('signs devices out when disabling', async () => {
    const auth = { updateUser: jest.fn(), revokeRefreshTokens: jest.fn() };
    const accounts = createFirebaseAccounts(auth);
    await accounts.setDisabled('u', true);
    expect(auth.revokeRefreshTokens).toHaveBeenCalledWith('u');
    await accounts.setDisabled('u', false);
    expect(auth.revokeRefreshTokens).toHaveBeenCalledTimes(1);
  });

  it('maps users and treats a missing one as null', async () => {
    const auth = {
      getUser: jest.fn(async uid => {
        if (uid !== 'u') throw Object.assign(new Error('missing'), { code: 'auth/user-not-found' });
        return record;
      }),
    };
    const accounts = createFirebaseAccounts(auth);
    expect(await accounts.get('u')).toMatchObject({ disabled: false, createdAt: Date.UTC(2026, 10, 30), lastSignInAt: null });
    expect(await accounts.get('x')).toBeNull();
  });
});
