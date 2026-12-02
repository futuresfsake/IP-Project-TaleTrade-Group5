/* eslint-env jest, node */
const http = require('http');
const { createApp } = require('../src/app');
const { createMemoryStore } = require('../src/store/memoryStore');

const book = { bookId: 'dune', title: 'Dune', author: 'Frank Herbert', thumbnail: null };
const SPOT = { id: 'ayala', name: 'Ayala Center Cebu', type: 'mall', city: 'Cebu City', lat: 10.3187, lng: 123.9053, active: true };
const good = { name: ' Corner Cafe ', lat: 10.3, lng: 123.9 };

const servers = [];
afterEach(() => Promise.all(servers.splice(0).map(s => new Promise(resolve => s.close(resolve)))));

const availabilityOf = async preferredPins => {
  const store = createMemoryStore({
    spots: [SPOT],
    users: { ben: { username: 'Ben', preferredSpots: ['ayala'], preferredPins }, ana: { username: 'Ana' } },
    myBooks: { ben: [book] },
  });
  const app = createApp({
    store,
    bookProvider: { getBook: async () => null },
    verifyToken: async () => ({ uid: 'ana' }),
  });
  const server = await new Promise(resolve => {
    const s = app.listen(0, () => resolve(s));
  });
  servers.push(server);
  const json = await new Promise((resolve, reject) => {
    http.get({ port: server.address().port, path: '/v1/availability', headers: { authorization: 'Bearer t' } }, res => {
      let data = '';
      res.on('data', c => (data += c));
      res.on('end', () => resolve(JSON.parse(data)));
    }).on('error', reject);
  });
  return json.works[0].owners[0].spots;
};

describe("a reader's own meetup places", () => {
  it('are offered to other readers next to the curated spots', async () => {
    const spots = await availabilityOf([good]);
    expect(spots.map(s => s.id).sort()).toEqual(['ayala', 'pin-10.3,123.9']);
    expect(spots.find(s => s.custom)).toMatchObject({ name: 'Corner Cafe', lat: 10.3, lng: 123.9 });
  });

  it('ignore anything malformed and cap the number', async () => {
    const junk = [null, 'x', {}, { ...good, name: '  ' }, { ...good, lat: 91 }, { ...good, lng: '5' }];
    expect((await availabilityOf(junk)).map(s => s.id)).toEqual(['ayala']);
    expect((await availabilityOf('not a list')).map(s => s.id)).toEqual(['ayala']);
    const many = Array.from({ length: 6 }, (_, i) => ({ name: `P${i}`, lat: i, lng: i }));
    expect((await availabilityOf(many)).filter(s => s.custom)).toHaveLength(3);
    expect((await availabilityOf([{ ...good, name: 'x'.repeat(200) }])).find(s => s.custom).name).toHaveLength(60);
  });

  it('are optional: readers without any still show their curated spots', async () => {
    expect((await availabilityOf(undefined)).map(s => s.id)).toEqual(['ayala']);
  });
});
