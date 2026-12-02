/**
 * @format
 * Regressions: private profile fields, signing out when the profile can't load, the map's
 * owner lists, listing edits, Google Books failures, Feed paging and sign-up validation.
 */
import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { FlatList, Text, TextInput } from 'react-native';
import { deleteAccountProblem, validateRegistration } from '../src/services/accountHelpers';
import { fetchBooksByGenre, searchBooks } from '../src/services/bookService';
import { getSpotAvailability, getSpotIdsForBook } from '../src/services/map/meetupService';
import * as meetup from '../src/services/map/meetupService';
import { fetchUserProfile } from '../src/services/userService';
import { getFeed, getSpotListings } from '../src/services/feedService';
import { registerUser } from '../src/services/authService';
import SettingScreen from '../src/screens/SettingScreen';
import SpotSheet from '../src/component/map/SpotSheet';
import EditListingSheet from '../src/component/feed/EditListingSheet';
import FeedScreen from '../src/screens/feed/FeedScreen';
import SearchScreen from '../src/screens/SearchScreen';
import { AppButton } from '../src/component/feed/ui';

const { movePrivateFields } = require('../scripts/movePrivateUserFields');
const { moveLowercaseUsers } = require('../scripts/moveLowercaseUsers');
const firestore = require('@react-native-firebase/firestore');
const auth = require('@react-native-firebase/auth');

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@react-navigation/native', () => {
  const { useEffect } = require('react');
  return {
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
    useIsFocused: () => true,
    usePreventRemove: () => {},
  };
});
jest.mock('react-native-image-picker', () => ({ launchImageLibrary: jest.fn() }));
jest.mock('../src/component/useNearby', () => ({ useNearby: () => null }));
jest.mock('../src/services/userService', () => ({
  ...jest.requireActual('../src/services/userService'),
  fetchUserProfile: jest.fn(),
}));
jest.mock('../src/services/feedService', () => ({
  ...jest.requireActual('../src/services/feedService'),
  getFeed: jest.fn(),
  getSpotListings: jest.fn(),
}));

const navigation = { navigate: jest.fn(), goBack: jest.fn(), setParams: jest.fn(), dispatch: jest.fn() };

const render = async (element: React.ReactElement) => {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = ReactTestRenderer.create(element);
  });
  return tree;
};
const textOf = (tree: ReactTestRenderer.ReactTestRenderer) =>
  tree.root
    .findAllByType(Text)
    .map(node => [node.props.children].flat().join(''))
    .join('\n');
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => (resolve = done));
  return { promise, resolve };
};
const snapshotOf = (rows: object[]) => ({ docs: rows.map((row, i) => ({ id: `d${i}`, data: () => row })) });

beforeEach(() => jest.clearAllMocks());

describe('private account details', () => {
  it('keeps email and birthday out of the public profile', async () => {
    const batch = { set: jest.fn(), commit: jest.fn() };
    firestore.writeBatch.mockReturnValue(batch);
    firestore.doc.mockImplementation((_db: unknown, ...path: string[]) => path.join('/'));
    auth.createUserWithEmailAndPassword.mockResolvedValue({ user: { uid: 'u1' } });

    await registerUser('a@b.test', 'secret1', 'Ana', '01-02-2000');

    const written = Object.fromEntries(batch.set.mock.calls);
    expect(written['Users/u1']).not.toHaveProperty('email');
    expect(written['Users/u1']).not.toHaveProperty('birthday');
    expect(written['Users/u1/private/account']).toEqual({ email: 'a@b.test', birthday: '01-02-2000' });
    expect(batch.commit).toHaveBeenCalledTimes(1);
  });

  it('moves them out of existing profiles, changing nothing in a dry run', async () => {
    const batch = { set: jest.fn(), update: jest.fn(), commit: jest.fn() };
    const profile = (data: object) => ({ data: () => data, ref: { collection: () => ({ doc: () => 'private' }) } });
    const docs = [profile({ username: 'Ana', email: 'a@b.test', birthday: '01-02-2000' }), profile({ username: 'Ben' })];
    const db = { collection: () => ({ get: async () => ({ docs }) }), batch: () => batch };
    const deleteField = () => 'DELETE';

    expect(await movePrivateFields({ db, deleteField, apply: false })).toEqual({ total: 2, pending: 1, moved: 0 });
    expect(batch.commit).not.toHaveBeenCalled();

    expect(await movePrivateFields({ db, deleteField, apply: true })).toMatchObject({ moved: 1 });
    expect(batch.set).toHaveBeenCalledWith('private', { email: 'a@b.test', birthday: '01-02-2000' }, { merge: true });
    expect(batch.update).toHaveBeenCalledWith(docs[0].ref, { email: 'DELETE', birthday: 'DELETE' });
  });
});

describe('moving data from the old lowercase users collection', () => {
  // A tiny path-keyed Firestore: enough for get, listDocuments and batched set.
  const fakeDb = (seed: Record<string, object>) => {
    const data = new Map(Object.entries(seed));
    const docRef = (path: string): any => ({
      id: path.split('/').pop(),
      path,
      get: async () => ({ exists: data.has(path), data: () => data.get(path) }),
      collection: (name: string) => colRef(`${path}/${name}`),
    });
    const colRef = (path: string): any => ({
      doc: (id: string) => docRef(`${path}/${id}`),
      get: async () => ({
        docs: [...data.keys()]
          .filter(k => k.startsWith(`${path}/`) && !k.slice(path.length + 1).includes('/'))
          .map(k => ({ id: k.split('/').pop(), data: () => data.get(k) })),
      }),
      listDocuments: async () => {
        const ids = new Set([...data.keys()].filter(k => k.startsWith(`${path}/`)).map(k => k.split('/')[1]));
        return [...ids].map(id => docRef(`${path}/${id}`));
      },
    });
    const commits: number[] = [];
    const db = {
      collection: colRef,
      batch: () => {
        const ops: Array<() => void> = [];
        return {
          set: (ref: any, value: object, opts?: { merge?: boolean }) =>
            ops.push(() => data.set(ref.path, opts?.merge ? { ...(data.get(ref.path) || {}), ...value } : value)),
          commit: async () => {
            commits.push(ops.length);
            ops.forEach(op => op());
          },
        };
      },
    };
    return { db, data, commits };
  };

  const seed = () => ({
    'users/ana': { genres: ['Fantasy'] },
    'users/ana/myBooks/b1': { title: 'Dune', status: 'owned' },
    'users/ana/wishlist/b2': { title: 'Emma' },
    // Ben has only a subcollection under users/, no document of his own.
    'users/ben/myBooks/b3': { title: 'Old copy' },
    'Users/ana': { username: 'Ana' },
    'Users/ben': { username: 'Ben', genres: ['Horror'] },
    'Users/ben/myBooks/b3': { title: 'New copy' },
  });

  it('counts in a dry run and changes nothing', async () => {
    const { db, commits } = fakeDb(seed());
    expect(await moveLowercaseUsers({ db, apply: false })).toEqual({ readers: 2, pending: 3, copied: 0 });
    expect(commits).toEqual([]);
  });

  it('copies genres and books without overwriting newer data, and is safe to run again', async () => {
    const { db, data } = fakeDb(seed());
    expect(await moveLowercaseUsers({ db, apply: true })).toMatchObject({ copied: 3 });

    expect(data.get('Users/ana')).toEqual({ username: 'Ana', genres: ['Fantasy'] });
    expect(data.get('Users/ana/myBooks/b1')).toEqual({ title: 'Dune', status: 'owned' });
    expect(data.get('Users/ana/wishlist/b2')).toEqual({ title: 'Emma' });
    expect(data.get('Users/ben/myBooks/b3')).toEqual({ title: 'New copy' });
    expect(data.get('users/ana/myBooks/b1')).toBeDefined();

    expect(await moveLowercaseUsers({ db, apply: true })).toMatchObject({ pending: 0 });
  });
});

describe('settings', () => {
  it('offers Log out and Delete account when the profile cannot load', async () => {
    auth.getAuth.mockReturnValueOnce({ currentUser: { uid: 'u1' } });
    (fetchUserProfile as jest.Mock).mockRejectedValue(new Error('offline'));
    jest.spyOn(meetup, 'getActiveSpots').mockResolvedValue([]);
    const quiet = jest.spyOn(console, 'warn').mockImplementation(() => {});
    auth.getAuth.mockReturnValue({ currentUser: { uid: 'u1' } });

    const tree = await render(<SettingScreen navigation={navigation} />);

    expect(textOf(tree)).toContain('Couldn’t load your profile');
    expect(textOf(tree)).toContain('Log out');
    expect(textOf(tree)).toContain('Delete account');
    expect(textOf(tree)).not.toContain('Save changes');
    auth.getAuth.mockReturnValue({ currentUser: null });
    quiet.mockRestore();
  });

  it('opens an empty form for an account that has no profile yet', async () => {
    auth.getAuth.mockReturnValue({ currentUser: { uid: 'u1', displayName: 'Ana' } });
    (fetchUserProfile as jest.Mock).mockResolvedValue(null);
    jest.spyOn(meetup, 'getActiveSpots').mockResolvedValue([]);

    const tree = await render(<SettingScreen navigation={navigation} />);

    expect(tree.root.findAllByType(TextInput)[0].props.value).toBe('Ana');
    expect(textOf(tree)).toContain('Log out');
    auth.getAuth.mockReturnValue({ currentUser: null });
  });

  it('says what really happened when deleting the account fails', () => {
    expect(deleteAccountProblem({ code: 'auth/requires-recent-login' }, true).title).toBe('Security Check');
    expect(deleteAccountProblem({ code: 'network' }, false).message).toBe(
      'Your account was not deleted. Check your connection and try again.',
    );
    expect(deleteAccountProblem(new Error('boom'), true).message).toBe(
      'Some of your data was removed, but your account still exists. Please try again later.',
    );
  });
});

describe('sign-up validation', () => {
  const form = { username: 'Ana', email: 'a@b.test', birthday: '02-28-2000', password: 'secret1', confirmPassword: 'secret1' };
  const now = new Date(2026, 10, 30);
  const check = (changes: Partial<typeof form>) => validateRegistration({ ...form, ...changes }, now)?.message ?? null;

  it('accepts real past dates, including leap days', () => {
    expect(check({})).toBeNull();
    expect(check({ birthday: '02-29-2000' })).toBeNull();
  });

  it('rejects impossible dates, odd years and short usernames', () => {
    expect(check({ birthday: '02-31-2000' })).toBe('That month does not have that many days');
    expect(check({ birthday: '02-29-2001' })).toBe('That month does not have that many days');
    expect(check({ birthday: '13-01-2000' })).toBe('Month must be between 01 and 12');
    expect(check({ birthday: '01-01-0099' })).toBe('Year must be 1900 or later');
    expect(check({ birthday: '12-01-2026' })).toBe('Your birthday can’t be in the future');
    expect(check({ birthday: '01-01-20' })).toBe('Use MM-DD-YYYY format');
    expect(check({ username: ' ab ' })).toBe('Username must be at least 3 characters');
    expect(check({ confirmPassword: 'other' })).toBe('Passwords do not match');
  });
});

describe('meetup map', () => {
  const rows = [
    { userId: 'ok', bookId: 'dune', spotIds: ['sm'] },
    { userId: 'banned', bookId: 'dune', spotIds: ['sm', 'ayala'] },
  ];

  it('leaves hidden owners out of spot counts and book spots', async () => {
    const spots = [{ id: 'sm' }, { id: 'ayala' }];
    firestore.getDocs.mockResolvedValueOnce({ docs: spots.map(s => ({ id: s.id, data: () => ({}) })) });
    firestore.getDocs.mockResolvedValueOnce(snapshotOf(rows));
    const { counts } = await getSpotAvailability([], 'me', new Set(['banned']));
    expect(counts).toEqual({ sm: 1, ayala: 0 });

    firestore.getDocs.mockResolvedValueOnce(snapshotOf(rows));
    expect(await getSpotIdsForBook('dune', new Set(['banned']))).toEqual(['sm']);
  });

  const spot = (id: string) => ({ id, name: id, type: 'mall', lat: 1, lng: 1 }) as any;
  const owned = (title: string, userId: string) => ({ userId, bookId: title, title, author: 'A' });
  const sheet = (id: string, hidden?: Set<string>) => (
    <SpotSheet
      spot={spot(id)}
      wishlistIds={[]}
      hiddenOwnerIds={hidden}
      bottomOffset={0}
      onClose={() => {}}
      onOpenBook={() => {}}
      onOpenOwner={() => {}}
    />
  );

  it('ignores a slow answer for a previously opened spot', async () => {
    const slow = deferred<object>();
    firestore.getDocs.mockReturnValueOnce(slow.promise);
    firestore.getDocs.mockResolvedValueOnce(snapshotOf([owned('Emma', 'u2')]));
    (getSpotListings as jest.Mock).mockResolvedValue([]);

    const tree = await render(sheet('first'));
    await act(async () => tree.update(sheet('second')));
    await act(async () => slow.resolve(snapshotOf([owned('Dune', 'u1')])));

    expect(textOf(tree)).toContain('Emma');
    expect(textOf(tree)).not.toContain('Dune');
  });

  it('shows saved books without waiting for the API, minus hidden owners', async () => {
    firestore.getDocs.mockResolvedValueOnce(snapshotOf([owned('Emma', 'u2'), owned('Dune', 'banned')]));
    (getSpotListings as jest.Mock).mockReturnValue(new Promise(() => {}));

    const tree = await render(sheet('sm', new Set(['banned'])));

    expect(textOf(tree)).toContain('Emma');
    expect(textOf(tree)).not.toContain('Dune');
  });
});

describe('listing editor', () => {
  it('keeps a curated spot whose id starts with "pin-"', async () => {
    const spots = [
      { id: 'pin-cafe', name: 'Pin Cafe', lat: 1, lng: 1 },
      { id: 'sm', name: 'SM', lat: 2, lng: 2 },
      { id: 'pin-1', name: 'My corner', lat: 3, lng: 3, custom: true },
    ];
    const item = { id: 'l1', status: 'available', availableTimes: '', spots, book: { title: 'Dune', author: 'A' } } as any;
    const onSave = jest.fn();
    const tree = await render(
      <EditListingSheet item={item} spots={[]} onClose={() => {}} onSave={onSave} onRemove={() => {}} />,
    );

    await act(async () => tree.root.findByProps({ accessibilityLabel: 'Remove SM' }).props.onPress());
    await act(async () => tree.root.findAllByType(AppButton).find(b => b.props.label === 'Save changes')!.props.onPress());

    expect(onSave).toHaveBeenCalledWith(item, {
      spotIds: ['pin-cafe'],
      customSpots: [{ name: 'My corner', lat: 3, lng: 3 }],
    });
  });
});

describe('Google Books', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
    jest.useRealTimers();
  });

  it('reports a failed request instead of returning no results', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue({ ok: false, status: 429 }) as any;
    await expect(searchBooks('dune')).rejects.toThrow('429');
    await expect(fetchBooksByGenre('Fantasy')).rejects.toThrow('429');
    globalThis.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({}) }) as any;
    expect(await searchBooks('dune')).toEqual([]);
  });

  it('searches once after typing pauses, and says when it fails', async () => {
    jest.useFakeTimers();
    const quiet = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = jest.fn().mockRejectedValue(new Error('offline'));
    globalThis.fetch = fetchMock as any;
    const tree = await render(<SearchScreen navigation={navigation} />);
    const type = (text: string) => act(async () => tree.root.findByType(TextInput).props.onChangeText(text));

    await type('dun');
    await type('dune');
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => jest.advanceTimersByTime(500));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(textOf(tree)).toContain('Couldn’t search right now');
    quiet.mockRestore();
  });
});

describe('feed paging', () => {
  it('requests each next page only once', async () => {
    const next = deferred<object>();
    (getFeed as jest.Mock)
      .mockResolvedValueOnce({ items: [], nextCursor: 5 })
      .mockReturnValueOnce(next.promise)
      .mockResolvedValue({ items: [], nextCursor: null });
    const tree = await render(<FeedScreen navigation={navigation} route={{}} />);
    // Not awaited: the second page stays in flight until `next` resolves.
    const reachEnd = () =>
      act(async () => {
        tree.root.findByType(FlatList).props.onEndReached();
      });

    await reachEnd();
    await reachEnd();
    expect(getFeed).toHaveBeenCalledTimes(2);

    await act(async () => next.resolve({ items: [], nextCursor: 3 }));
    await reachEnd();
    expect(getFeed).toHaveBeenCalledTimes(3);
  });
});
