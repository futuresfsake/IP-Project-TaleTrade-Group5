import React from 'react';
import { TextInput, TouchableOpacity } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import SuggestSpotScreen from '../src/screens/SuggestSpotScreen';
import { getPlace } from '../src/services/feedService';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@react-navigation/native', () => ({ usePreventRemove: jest.fn() }));
jest.mock('../src/services/feedService', () => ({ getPlace: jest.fn() }));
jest.mock('../src/services/map/meetupService', () => ({
  getActiveSpots: jest.fn(() => Promise.resolve([])),
  computeMapView: () => ({ center: [123.9, 10.3], zoom: 12 }),
}));
jest.mock('../src/services/suggestionService', () => ({
  ...jest.requireActual('../src/services/suggestionService'),
  getMySpotSuggestions: jest.fn(() => Promise.resolve([])),
}));

const act = ReactTestRenderer.act;
const lookup = getPlace as jest.Mock;

const open = async () => {
  let screen!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    screen = ReactTestRenderer.create(<SuggestSpotScreen navigation={{}} />);
  });
  await act(async () =>
    screen.root
      .findAllByType(TouchableOpacity)
      .find(
        n => n.props.accessibilityLabel === 'Open the map to mark the place',
      )!
      .props.onPress(),
  );
  const map = () =>
    screen.root.findAll(n => String(n.type) === 'Map' && !!n.props.onPress)[0];
  const tap = (lat: number) =>
    // Not waiting for the name lookup, so a test can answer it later.
    act(async () => {
      map().props.onPress({
        nativeEvent: { lngLat: [123.9, lat], point: [0, 0] },
      });
    });
  const nameBox = () => screen.root.findAllByType(TextInput)[0];
  const cityBox = () => screen.root.findAllByType(TextInput)[1];
  return { screen, tap, nameBox, cityBox };
};

beforeEach(() => lookup.mockReset());

test('the name and city follow the pin', async () => {
  const { screen, tap, nameBox, cityBox } = await open();
  lookup
    .mockResolvedValueOnce({ name: 'First Cafe', city: 'Cebu City' })
    .mockResolvedValueOnce({ name: 'Second Library', city: 'Mandaue' })
    .mockRejectedValueOnce(new Error('none'));
  await tap(10.1);
  expect(nameBox().props.value).toBe('First Cafe');
  expect(cityBox().props.value).toBe('Cebu City');
  await tap(10.2);
  expect(nameBox().props.value).toBe('Second Library');
  expect(cityBox().props.value).toBe('Mandaue');
  // Nothing known there: the previous place's details must not stay.
  await tap(10.3);
  expect(nameBox().props.value).toBe('');
  expect(cityBox().props.value).toBe('');
  await act(async () => screen.unmount());
});

test('a typed name and city are kept when the pin moves', async () => {
  const { screen, tap, nameBox, cityBox } = await open();
  lookup.mockResolvedValue({ name: 'Map Name', city: 'Map City' });
  await tap(10.1);
  await act(async () => nameBox().props.onChangeText('My own name'));
  await act(async () => cityBox().props.onChangeText('My own city'));
  await tap(10.2);
  expect(nameBox().props.value).toBe('My own name');
  expect(cityBox().props.value).toBe('My own city');
  await act(async () => screen.unmount());
});

test('a late answer for an earlier pin is ignored', async () => {
  const { screen, tap, nameBox, cityBox } = await open();
  let finishFirst!: (place: { name: string; city: string }) => void;
  lookup
    .mockImplementationOnce(
      () => new Promise(resolve => (finishFirst = resolve)),
    )
    .mockResolvedValueOnce({ name: 'Newer Place', city: 'New City' });
  await tap(10.1);
  await tap(10.2);
  await act(async () => finishFirst({ name: 'Older Place', city: 'Old City' }));
  expect(nameBox().props.value).toBe('Newer Place');
  expect(cityBox().props.value).toBe('New City');
  await act(async () => screen.unmount());
});
