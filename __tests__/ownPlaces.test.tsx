/**
 * @format
 * A reader's own meetup places: pinned on the map, saved straight away (no admin approval),
 * empty for a new account, and editable in Settings.
 */
import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Text, TextInput, TouchableOpacity } from 'react-native';
import {
  cleanPins,
  MAX_PLACES,
  nameTheBlanks,
  pinSpotId,
  placesLeft,
} from '../src/services/placeHelpers';
import { setPickedPlaces, takePickedPlaces } from '../src/services/placePicker';
import { buildNearby } from '../src/services/nearbyService';
import * as meetup from '../src/services/map/meetupService';
import { fetchUserProfile } from '../src/services/userService';
import { registerUser } from '../src/services/authService';
import SettingScreen from '../src/screens/SettingScreen';
import { dialog } from '../src/component/ui/AppDialog';

const firestore = require('@react-native-firebase/firestore');
const auth = require('@react-native-firebase/auth');

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@react-navigation/native', () => {
  const { useEffect } = require('react');
  return {
    // A test bumps __focusTick to act as if the screen came back into view.
    useFocusEffect: (effect: () => void) =>
      useEffect(effect, [effect, (globalThis as any).__focusTick]),
    usePreventRemove: () => {},
  };
});
jest.mock('react-native-image-picker', () => ({
  launchImageLibrary: jest.fn(),
}));
jest.mock('../src/services/userService', () => ({
  ...jest.requireActual('../src/services/userService'),
  fetchUserProfile: jest.fn(),
}));

const navigation = {
  navigate: jest.fn(),
  goBack: jest.fn(),
  dispatch: jest.fn(),
};
const SPOTS = [
  {
    id: 'ayala',
    name: 'Ayala Center Cebu',
    type: 'mall',
    city: 'Cebu City',
    lat: 10.3187,
    lng: 123.9053,
    active: true,
  },
  {
    id: 'sm',
    name: 'SM City Cebu',
    type: 'mall',
    city: 'Cebu City',
    lat: 10.3115,
    lng: 123.9181,
    active: true,
  },
];
const profile = (extra: object = {}) => ({
  username: 'Ana',
  bio: 'Hi',
  socialLink: '',
  ...extra,
});

const render = async () => {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = ReactTestRenderer.create(<SettingScreen navigation={navigation} />);
  });
  return tree;
};
const text = (tree: ReactTestRenderer.ReactTestRenderer) =>
  tree.root
    .findAllByType(Text)
    .map(n => [n.props.children].flat().join(''))
    .join('\n');
const button = (tree: ReactTestRenderer.ReactTestRenderer, label: string) =>
  tree.root
    .findAllByType(TouchableOpacity)
    .find(
      n => n.props.accessibilityLabel === label || n.props.testID === label,
    )!;
const saveButton = (tree: ReactTestRenderer.ReactTestRenderer) =>
  tree.root.findAll(
    n =>
      n.props.accessibilityRole === 'button' &&
      !!n.props.onPress &&
      n.findAllByType(Text).some(t => t.props.children === 'Save changes'),
  )[0];

beforeEach(() => {
  jest.clearAllMocks();
  takePickedPlaces();
  auth.getAuth.mockReturnValue({
    currentUser: { uid: 'u1', displayName: 'Ana' },
  });
  jest.spyOn(meetup, 'getActiveSpots').mockResolvedValue(SPOTS as any);
  jest.spyOn(meetup, 'setPreferredSpots').mockResolvedValue(undefined);
  jest.spyOn(dialog, 'alert').mockImplementation(() => {});
});
afterEach(() => auth.getAuth.mockReturnValue({ currentUser: null }));

describe('own places helpers', () => {
  it('keeps only well-formed places, at most three', () => {
    const good = { name: ' Corner Cafe ', lat: 10.3, lng: 123.9 };
    expect(cleanPins([good])).toEqual([
      { name: 'Corner Cafe', lat: 10.3, lng: 123.9 },
    ]);
    expect(cleanPins('nope')).toEqual([]);
    expect(cleanPins(undefined)).toEqual([]);
    expect(
      cleanPins([
        null,
        {},
        { ...good, name: '  ' },
        { ...good, lat: 91 },
        { ...good, lng: -181 },
        { ...good, lat: '10' },
        { ...good, lat: NaN },
      ]),
    ).toEqual([]);
    expect(
      cleanPins(Array.from({ length: 6 }, (_, i) => ({ ...good, lat: i }))),
    ).toHaveLength(MAX_PLACES);
    expect(
      cleanPins([{ ...good, name: 'x'.repeat(100) }])[0].name,
    ).toHaveLength(60);
  });

  it('names blanks, counts what is left and ids places like the API', () => {
    expect(
      nameTheBlanks([
        { name: ' ', lat: 1, lng: 2 },
        { name: 'Park', lat: 3, lng: 4 },
      ]).map(p => p.name),
    ).toEqual(['Pinned location 1', 'Park']);
    expect([placesLeft(0, 0), placesLeft(2, 1), placesLeft(3, 2)]).toEqual([
      3, 0, 0,
    ]);
    expect(pinSpotId({ lat: 10.3, lng: 123.9 })).toBe('pin-10.3,123.9');
  });

  it('hands a choice over once', () => {
    setPickedPlaces({ spotIds: ['ayala'], pins: [] });
    expect(takePickedPlaces()).toEqual({ spotIds: ['ayala'], pins: [] });
    expect(takePickedPlaces()).toBeNull();
  });

  it('counts a place the reader pinned as nearby', () => {
    const work: any = {
      key: 'dune',
      bookIds: ['d'],
      title: 'Dune',
      author: 'FH',
      thumbnail: null,
      owners: [
        {
          id: 'ben',
          username: 'Ben',
          photoURL: null,
          listing: null,
          spots: [{ id: 'pin-1', lat: 10.32, lng: 123.905 }],
        },
      ],
    };
    const own = [
      {
        id: pinSpotId({ lat: 10.3201, lng: 123.9051 }),
        lat: 10.3201,
        lng: 123.9051,
      },
    ];
    expect(
      buildNearby([work], { preferred: own, coords: null }, 'ana').countFor({
        id: 'd',
      }),
    ).toBe(1);
    expect(
      buildNearby([work], { preferred: [], coords: null }, 'ana').countFor({
        id: 'd',
      }),
    ).toBe(0);
  });
});

describe('a new account', () => {
  it('starts with no preferred places', async () => {
    const batch = { set: jest.fn(), commit: jest.fn() };
    firestore.writeBatch.mockReturnValue(batch);
    firestore.doc.mockImplementation((_db: unknown, ...path: string[]) =>
      path.join('/'),
    );
    auth.createUserWithEmailAndPassword.mockResolvedValue({
      user: { uid: 'u1' },
    });
    await registerUser('a@b.test', 'secret1', 'Ana', '01-02-2000');
    const written = Object.fromEntries(batch.set.mock.calls)['Users/u1'];
    expect(written).not.toHaveProperty('preferredSpots');
    expect(written).not.toHaveProperty('preferredPins');
  });

  it('shows an empty Meetup preferences card in Settings', async () => {
    (fetchUserProfile as jest.Mock).mockResolvedValue(profile());
    const tree = await render();
    expect(text(tree)).toContain('0/3 places');
    expect(text(tree)).toContain('You haven’t added any places yet');
    // The ready-made spots are not listed: the reader adds their own through the map chooser.
    expect(text(tree)).not.toContain('Ayala Center Cebu');
    expect(text(tree)).not.toContain('SM City Cebu');
    expect(text(tree)).toContain('Add a place');
  });
});

describe('own places in Settings', () => {
  it('shows saved places and lets the reader rename and remove them', async () => {
    (fetchUserProfile as jest.Mock).mockResolvedValue(
      profile({
        preferredSpots: ['ayala'],
        preferredPins: [
          { name: 'Corner Cafe', lat: 10.3, lng: 123.9 },
          { name: '', lat: 1, lng: 2 },
        ],
      }),
    );
    const tree = await render();
    const names = () =>
      tree.root
        .findAllByType(TextInput)
        .filter(n =>
          /Name of your place/.test(n.props.accessibilityLabel || ''),
        );
    // The malformed one is ignored; the good one counts towards the limit.
    expect(names().map(n => n.props.value)).toEqual(['Corner Cafe']);
    expect(text(tree)).toContain('2/3 places');

    await act(async () => names()[0].props.onChangeText('Corner Library'));
    expect(names()[0].props.value).toBe('Corner Library');

    await act(async () =>
      button(tree, 'Remove Corner Library').props.onPress(),
    );
    const [title, , buttons] = (dialog.alert as jest.Mock).mock.calls[0];
    expect(title).toBe('Remove this place?');
    await act(async () =>
      buttons.find((b: any) => b.text === 'Remove').onPress(),
    );
    expect(names()).toHaveLength(0);
    expect(text(tree)).toContain('1/3 places');
  });

  it('saves the places straight away, with no approval step', async () => {
    (fetchUserProfile as jest.Mock).mockResolvedValue(
      profile({
        preferredSpots: ['ayala'],
        preferredPins: [{ name: 'Corner Cafe', lat: 10.3, lng: 123.9 }],
      }),
    );
    const tree = await render();
    await act(async () =>
      tree.root
        .findAllByType(TextInput)
        .find(n => /Name of your place 1/.test(n.props.accessibilityLabel))!
        .props.onChangeText('  '),
    );
    await act(async () => saveButton(tree).props.onPress());
    expect(meetup.setPreferredSpots).toHaveBeenCalledWith(
      'u1',
      ['ayala'],
      [{ name: 'Pinned location 1', lat: 10.3, lng: 123.9 }],
    );
  });

  it('lists only the spots the reader chose, and lets them remove one', async () => {
    (fetchUserProfile as jest.Mock).mockResolvedValue(
      profile({
        preferredSpots: ['ayala'],
        preferredPins: [
          { name: 'A', lat: 1, lng: 2 },
          { name: 'B', lat: 3, lng: 4 },
        ],
      }),
    );
    const tree = await render();
    expect(text(tree)).toContain('3/3 places');
    expect(text(tree)).toContain('Ayala Center Cebu');
    expect(text(tree)).not.toContain('SM City Cebu');
    // Full: the button now changes the places instead of adding another.
    expect(text(tree)).toContain('Change my places');

    await act(async () =>
      button(tree, 'Remove Ayala Center Cebu').props.onPress(),
    );
    expect(text(tree)).not.toContain('Ayala Center Cebu');
    expect(text(tree)).toContain('2/3 places');
    expect(text(tree)).toContain('Add a place');
    await act(async () => saveButton(tree).props.onPress());
    expect(meetup.setPreferredSpots).toHaveBeenCalledWith(
      'u1',
      [],
      [
        { name: 'A', lat: 1, lng: 2 },
        { name: 'B', lat: 3, lng: 4 },
      ],
    );
  });

  it('opens the map chooser with the current places, and takes the choice back', async () => {
    (fetchUserProfile as jest.Mock).mockResolvedValue(
      profile({ preferredSpots: ['ayala'] }),
    );
    const tree = await render();
    await act(async () => button(tree, 'add-own-place').props.onPress());
    expect(navigation.navigate).toHaveBeenCalledWith('ChooseSpots', {
      selected: ['ayala'],
      pins: [],
      max: 3,
      returnTo: 'Settings',
    });

    // Back from the map with a new place: shown at once and kept unsaved until Save.
    await act(async () => {
      setPickedPlaces({
        spotIds: ['ayala', 'sm'],
        pins: [{ name: 'New Place', lat: 10.4, lng: 123.8 }],
      });
      (globalThis as any).__focusTick =
        ((globalThis as any).__focusTick ?? 0) + 1;
      tree.update(<SettingScreen navigation={{ ...navigation }} />);
    });
    expect(text(tree)).toContain('3/3 places');
    expect(
      tree.root
        .findAllByType(TextInput)
        .some(n => n.props.value === 'New Place'),
    ).toBe(true);
    expect(meetup.setPreferredSpots).not.toHaveBeenCalled();
  });
});

describe('saving places', () => {
  const setDoc = firestore.setDoc as jest.Mock;
  it('stores curated spots and own places together, never more than three', async () => {
    jest.restoreAllMocks();
    firestore.getDocs.mockResolvedValue({ docs: [] });
    firestore.doc.mockImplementation((_db: unknown, ...path: string[]) =>
      path.join('/'),
    );
    firestore.collection.mockImplementation((_db: unknown, ...path: string[]) =>
      path.join('/'),
    );
    const pins = [
      { name: ' Cafe ', lat: 10.3, lng: 123.9 },
      { name: 'bad', lat: 999, lng: 0 },
    ];
    await meetup
      .setPreferredSpots('u1', ['ayala', 'ayala', 'sm'], pins as any)
      .catch(() => null);
    // Two distinct spots plus one valid place is three: allowed.
    const saved = setDoc.mock.calls.find(([ref]) => ref === 'Users/u1')![1];
    expect(saved.preferredSpots).toEqual(['ayala', 'sm']);
    expect(saved.preferredPins).toEqual([
      { name: 'Cafe', lat: 10.3, lng: 123.9 },
    ]);
    await expect(
      meetup.setPreferredSpots(
        'u1',
        ['a', 'b'],
        [
          { name: 'x', lat: 1, lng: 2 },
          { name: 'y', lat: 3, lng: 4 },
        ],
      ),
    ).rejects.toThrow('at most 3');
  });
});
