/**
 * @format
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import App from '../App';

const auth = require('@react-native-firebase/auth');

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('../src/screens/PickAGenreScreen', () => {
  const { Text } = require('react-native');
  return () => <Text>pick-genres</Text>;
});
jest.mock('../src/navigation/TabNavigator', () => {
  const { Text } = require('react-native');
  return () => <Text>app-tabs</Text>;
});

test('renders correctly', async () => {
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<App />);
  });
});

test('leaves onboarding once picking genres sets the display name', async () => {
  let profileChanged: (user: object | null) => void = () => {};
  auth.getAuth.mockReturnValue({
    currentUser: null,
    onUserChanged: jest.fn(cb => {
      profileChanged = cb;
      return jest.fn();
    }),
  });
  auth.onAuthStateChanged.mockImplementation((_a: unknown, cb: (u: object) => void) => {
    cb({ uid: 'u1', displayName: null });
    return jest.fn();
  });

  let root!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    root = ReactTestRenderer.create(<App />);
  });
  expect(JSON.stringify(root.toJSON())).toContain('pick-genres');

  // updateProfile + reload raise onUserChanged only.
  await ReactTestRenderer.act(async () => {
    profileChanged({ uid: 'u1', displayName: 'Ana' });
  });
  expect(JSON.stringify(root.toJSON())).toContain('app-tabs');
  expect(JSON.stringify(root.toJSON())).not.toContain('pick-genres');

  auth.getAuth.mockImplementation(() => ({ currentUser: null, onUserChanged: jest.fn(() => jest.fn()) }));
  auth.onAuthStateChanged.mockImplementation((_a: unknown, cb: (u: null) => void) => {
    cb(null);
    return jest.fn();
  });
});
