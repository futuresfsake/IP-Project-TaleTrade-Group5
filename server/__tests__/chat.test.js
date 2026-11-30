/* eslint-env jest, node */
const http = require('http');
const { createApp } = require('../src/app');
const { createMemoryStore } = require('../src/store/memoryStore');
const { createFcmPusher } = require('../src/pushProvider');

const NOW = 10 * 60 * 1000;
const FRESH = NOW / 1000 - 10;
const TOKENS = {
  'tok-ana': { uid: 'ana', auth_time: FRESH },
  'tok-ben': { uid: 'ben', auth_time: FRESH },
  'tok-carl': { uid: 'carl', auth_time: FRESH },
  'tok-stale': { uid: 'ana', auth_time: 0 },
};
const PATH = '/v1/chats/ana_ben/notify';

const servers = [];
afterEach(() => Promise.all(servers.splice(0).map(s => new Promise(resolve => s.close(resolve)))));

const setup = async ({ push = true, invalidTokens = [], sentAt = NOW - 1000, text = 'Is Dune still free?', blocks, reports } = {}) => {
  const sent = [];
  const store = createMemoryStore({
    blocks,
    reports,
    users: { ana: { username: 'Ana' }, ben: { username: 'Ben' } },
    chats: {
      ana_ben: { messages: { m1: { senderId: 'ana', text, sentAt } } },
      ben_carl: { messages: {} },
    },
    pushTokens: { ana: ['ana-phone'], ben: ['ben-phone', 'ben-old'] },
  });
  const pusher = push
    ? {
        send: async message => {
          sent.push(message);
          return { delivered: message.tokens.length - invalidTokens.length, invalidTokens };
        },
      }
    : undefined;
  const app = createApp({
    store,
    pusher,
    bookProvider: { getBook: async () => null },
    verifyToken: async token => {
      if (!TOKENS[token]) throw new Error('bad token');
      return TOKENS[token];
    },
    now: () => NOW,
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
  return { call, store, sent };
};

const notify = (call, options = {}) => call('POST', PATH, { body: { messageId: 'm1' }, ...options });

describe('message notifications', () => {
  it('pushes the stored message to the other reader, once', async () => {
    const { call, sent } = await setup();
    expect(await notify(call)).toMatchObject({ status: 200, json: { delivered: 2 } });
    expect(sent).toEqual([
      {
        tokens: ['ben-phone', 'ben-old'],
        title: 'Ana',
        body: 'Is Dune still free?',
        tag: 'ana_ben',
        data: { type: 'new_message', chatId: 'ana_ben', senderId: 'ana', recipientId: 'ben' },
      },
    ]);
    expect((await notify(call)).json).toEqual({ delivered: 0 });
    expect(sent).toHaveLength(1);
  });

  it('shortens long messages', async () => {
    const { call, sent } = await setup({ text: `line one\n${'x'.repeat(500)}` });
    await notify(call);
    expect(sent[0].body).toHaveLength(120);
    expect(sent[0].body.startsWith('line one x')).toBe(true);
    expect(sent[0].body.endsWith('…')).toBe(true);
  });

  it('removes tokens that no longer work', async () => {
    const { call, store } = await setup({ invalidTokens: ['ben-old'] });
    await notify(call);
    expect(await store.listPushTokens('ben')).toEqual(['ben-phone']);
  });

  it('ignores old messages', async () => {
    const { call, sent } = await setup({ sentAt: NOW - 6 * 60 * 1000 });
    expect((await notify(call)).json).toEqual({ delivered: 0 });
    expect(sent).toHaveLength(0);
  });

  it('only lets the sender of an existing message notify', async () => {
    const { call, sent } = await setup();
    expect((await notify(call, { token: null })).status).toBe(401);
    expect((await notify(call, { token: 'tok-carl' })).status).toBe(403);
    expect((await notify(call, { token: 'tok-ben' })).status).toBe(403);
    expect((await notify(call, { body: { messageId: 'nope' } })).status).toBe(404);
    expect((await notify(call, { body: {} })).status).toBe(400);
    expect((await notify(call, { body: { messageId: 'a/b' } })).status).toBe(400);
    expect((await call('POST', '/v1/chats/ana/notify', { body: { messageId: 'm1' } })).status).toBe(400);
    expect(sent).toHaveLength(0);
  });

  it.each([['ana', 'ben'], ['ben', 'ana']])('stays quiet when %s has blocked %s', async (blockerId, blockedId) => {
    const { call, sent } = await setup({ blocks: [{ blockerId, blockedId }] });
    expect((await notify(call)).json).toEqual({ delivered: 0 });
    expect(sent).toHaveLength(0);
  });

  it('reports when push is not configured', async () => {
    const { call } = await setup({ push: false });
    expect((await notify(call)).status).toBe(503);
  });
});

describe('DELETE /v1/me/chats', () => {
  it("removes only the caller's conversations and tokens", async () => {
    const { call, store } = await setup();
    expect((await call('DELETE', '/v1/me/chats')).status).toBe(204);
    expect(store._chatIds()).toEqual(['ben_carl']);
    expect(await store.listPushTokens('ana')).toEqual([]);
    expect(await store.listPushTokens('ben')).toHaveLength(2);
  });
});

describe('DELETE /v1/me/chats safeguards', () => {
  it('needs a recent sign-in', async () => {
    const { call, store } = await setup();
    expect((await call('DELETE', '/v1/me/chats', { token: 'tok-stale' })).status).toBe(403);
    expect(store._chatIds()).toEqual(['ana_ben', 'ben_carl']);
  });

  it('keeps reported conversations', async () => {
    const { call, store } = await setup({ reports: [{ id: 'r1', chatId: 'ana_ben' }] });
    expect((await call('DELETE', '/v1/me/chats')).status).toBe(204);
    expect(store._chatIds()).toEqual(['ana_ben', 'ben_carl']);
  });
});

describe('FCM pusher', () => {
  it('reports dead tokens and keeps ones that failed temporarily', async () => {
    const messaging = {
      sendEachForMulticast: jest.fn(async () => ({
        successCount: 1,
        responses: [
          { success: true },
          { success: false, error: { code: 'messaging/registration-token-not-registered' } },
          { success: false, error: { code: 'messaging/internal-error' } },
        ],
      })),
    };
    const result = await createFcmPusher(messaging).send({ tokens: ['a', 'b', 'c'], title: 't', body: 'b', tag: 'x', data: {} });
    expect(result).toEqual({ delivered: 1, invalidTokens: ['b'] });
  });
});
