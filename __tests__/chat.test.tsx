import React from 'react';
import { Text, TextInput } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import { getAuth } from '@react-native-firebase/auth';
import { doc, getDoc, onSnapshot, setDoc, writeBatch } from '@react-native-firebase/firestore';
import ChatScreen from '../src/screens/chat/ChatScreen';
import {
  MAX_MESSAGE_LENGTH,
  chatIdFor,
  cleanMessage,
  clockTime,
  countUnread,
  dayLabel,
  isUnread,
  newestFirst,
  peerIdOf,
  quickReplies,
} from '../src/services/chatHelpers';
import { sendMessage, toChatSummary } from '../src/services/chatService';
import { blockUser, reportUser } from '../src/services/safetyService';
import ListingCard from '../src/component/feed/ListingCard';
import { Chip } from '../src/component/feed/ui';
import {
  finishPendingUnregister,
  parseMessageNotification,
  unregisterPush,
} from '../src/services/notificationService';
import { deleteToken } from '@react-native-firebase/messaging';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ChatSummary } from '../src/types';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));

const chat = (over: Partial<ChatSummary> = {}): ChatSummary => ({
  id: 'ana_ben',
  participants: ['ana', 'ben'],
  lastMessage: { id: 'm1', text: 'Hi', senderId: 'ben' },
  lastMessageAt: 1000,
  readAt: {},
  ...over,
});

describe('chat helpers', () => {
  it('gives both readers the same chat id', () => {
    expect(chatIdFor('ben', 'ana')).toBe('ana_ben');
    expect(chatIdFor('ana', 'ben')).toBe('ana_ben');
    // Plain code-unit order, which is what the security rules compare.
    expect(chatIdFor('abc', 'Zed')).toBe('Zed_abc');
    expect(peerIdOf(['ana', 'ben'], 'ana')).toBe('ben');
  });

  it('only sends non-empty text within the limit', () => {
    expect(cleanMessage('  hello \n')).toBe('hello');
    expect(cleanMessage('   ')).toBeNull();
    expect(cleanMessage('a'.repeat(MAX_MESSAGE_LENGTH))).toHaveLength(MAX_MESSAGE_LENGTH);
    expect(cleanMessage('a'.repeat(MAX_MESSAGE_LENGTH + 1))).toBeNull();
  });

  it('marks a chat unread only for incoming messages newer than my last visit', () => {
    expect(isUnread(chat(), 'ana')).toBe(true);
    expect(isUnread(chat({ readAt: { ana: 999 } }), 'ana')).toBe(true);
    expect(isUnread(chat({ readAt: { ana: 1000 } }), 'ana')).toBe(false);
    expect(isUnread(chat(), 'ben')).toBe(false);
    expect(countUnread([chat(), chat({ readAt: { ana: 2000 } })], 'ana')).toBe(1);
  });

  it('sorts by latest message', () => {
    const sorted = newestFirst([chat({ id: 'old', lastMessageAt: 1 }), chat({ id: 'new', lastMessageAt: 2 })]);
    expect(sorted.map(c => c.id)).toEqual(['new', 'old']);
  });

  it('labels times and days', () => {
    const now = new Date(2026, 10, 30, 15, 5).getTime();
    expect(clockTime(now)).toBe('3:05 PM');
    expect(clockTime(new Date(2026, 10, 30, 0, 9).getTime())).toBe('12:09 AM');
    expect(dayLabel(now, now)).toBe('Today');
    expect(dayLabel(new Date(2026, 10, 29, 23).getTime(), now)).toBe('Yesterday');
    expect(dayLabel(new Date(2026, 10, 3).getTime(), now)).toBe('Nov 3');
    expect(dayLabel(new Date(2025, 0, 2).getTime(), now)).toBe('Jan 2, 2025');
  });

  it('offers ready-made messages that name the book when known', () => {
    expect(quickReplies()[0]).toBe('Is this still available?');
    expect(quickReplies()[1]).toBe('Are you willing to sell it?');
    expect(quickReplies('Dune')[0]).toBe('Is “Dune” still available?');
    quickReplies('x'.repeat(5000)).forEach(reply => expect(cleanMessage(reply)).not.toBeNull());
  });

  it('reads Firestore timestamps into milliseconds', () => {
    const at = (ms: number) => ({ toMillis: () => ms });
    const summary = toChatSummary('ana_ben', {
      participants: ['ana', 'ben'],
      lastMessage: { id: 'm', text: 'x', senderId: 'ana' },
      lastMessageAt: at(5),
      readAt: { ana: at(5) },
    });
    expect(summary).toMatchObject({ lastMessageAt: 5, readAt: { ana: 5 } });
  });
});

describe('message notifications', () => {
  const remote = {
    notification: { title: 'Ben', body: 'Hi' },
    data: { type: 'new_message', chatId: 'ana_ben', senderId: 'ben', recipientId: 'ana' },
  };

  it('reads a chat notification for the signed-in reader', () => {
    expect(parseMessageNotification(remote, 'ana')).toEqual({ senderId: 'ben', chatId: 'ana_ben', title: 'Ben', body: 'Hi' });
  });

  it('ignores other accounts and other notification types', () => {
    expect(parseMessageNotification(remote, 'carl')).toBeNull();
    expect(parseMessageNotification({ data: { type: 'other' } }, 'ana')).toBeNull();
    expect(parseMessageNotification(null, 'ana')).toBeNull();
  });
});

const batch = { set: jest.fn(), commit: jest.fn(() => Promise.resolve()) };

beforeEach(() => {
  jest.clearAllMocks();
  (writeBatch as jest.Mock).mockReturnValue(batch);
  (doc as jest.Mock).mockImplementation((...path: unknown[]) =>
    path.length === 1 ? { id: 'msg1' } : { id: path[path.length - 1], path: path.slice(1).join('/') },
  );
});

describe('signing out offline', () => {
  it('remembers an unfinished token removal and completes it later', async () => {
    (deleteToken as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    await unregisterPush('ana');
    expect(await AsyncStorage.getItem('push_unregister_pending')).toBe('1');
    await finishPendingUnregister();
    expect(await AsyncStorage.getItem('push_unregister_pending')).toBeNull();
  });

  it('leaves nothing pending after a normal sign-out', async () => {
    await unregisterPush('ana');
    expect(await AsyncStorage.getItem('push_unregister_pending')).toBeNull();
  });
});

describe('sendMessage', () => {
  it('writes the message and the chat summary in one batch', async () => {
    await sendMessage('ben', 'ana', 'Hello');
    expect(batch.set).toHaveBeenCalledTimes(2);
    expect(batch.set.mock.calls[0][1]).toMatchObject({ senderId: 'ben', text: 'Hello' });
    expect(batch.set.mock.calls[1][0].path).toBe('Chats/ana_ben');
    expect(batch.set.mock.calls[1][1]).toMatchObject({
      participants: ['ana', 'ben'],
      lastMessage: { id: 'msg1', text: 'Hello', senderId: 'ben' },
    });
    expect(batch.commit).toHaveBeenCalledTimes(1);
  });
});

describe('blocking and reporting', () => {
  it('stores a block under the blocker', async () => {
    await blockUser('ana', 'ben');
    expect((setDoc as jest.Mock).mock.calls[0][0].path).toBe('Users/ana/blocked/ben');
  });

  it('files a report with trimmed, limited details', async () => {
    await reportUser('ben', 'ana', 'spam', `  ${'y'.repeat(600)}  `);
    const report = (setDoc as jest.Mock).mock.calls[0][1];
    expect(report).toMatchObject({ reporterId: 'ben', reportedId: 'ana', chatId: 'ana_ben', reason: 'spam' });
    expect(report.details).toHaveLength(500);
  });
});

describe('Feed message shortcut', () => {
  const item: any = {
    id: 'ben_dune', status: 'available', condition: 'good', exchange: ['trade'], availableTimes: '', note: '',
    createdAt: 0, updatedAt: 0, isMine: false, wishlisted: false, nearestDistanceKm: null, spots: [],
    owner: { id: 'ben', username: 'Ben', photoURL: null },
    book: { id: 'dune', title: 'Dune', author: 'Frank Herbert', authors: [], thumbnail: null },
  };
  const noop = () => {};
  const render = async (isMine: boolean, onMessage: () => void) => {
    let card!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      card = ReactTestRenderer.create(
        <ListingCard item={{ ...item, isMine }} onOpenBook={noop} onOpenOwner={noop} onRequestMeetup={noop} onSave={noop} onMessage={onMessage} />,
      );
    });
    return card.root.findAll(n => n.props.testID === 'message-ben_dune' && !!n.props.onPress);
  };

  it("messages the owner of someone else's post", async () => {
    const onMessage = jest.fn();
    const [button] = await render(false, onMessage);
    button.props.onPress();
    expect(onMessage).toHaveBeenCalledWith(expect.objectContaining({ id: 'ben_dune' }));
  });

  it('is not offered on my own post', async () => {
    expect(await render(true, noop)).toHaveLength(0);
  });
});

describe('ChatScreen', () => {
  const at = (ms: number) => ({ toMillis: () => ms });

  it('replaces the text box with a notice when the reader is blocked', async () => {
    (getAuth as jest.Mock).mockReturnValue({ currentUser: { uid: 'ana' } });
    (getDoc as jest.Mock).mockResolvedValue({ data: () => ({ username: 'Cara' }) });
    (onSnapshot as jest.Mock).mockImplementation((ref, second, third) => {
      if (typeof second !== 'function') third({ docs: [] });
      else second({ data: () => (ref.path === 'Users/ana/blocked/cara' ? { at: 1 } : undefined) });
      return jest.fn();
    });

    let screen!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      screen = ReactTestRenderer.create(<ChatScreen route={{ params: { peerId: 'cara' } }} navigation={{}} />);
    });
    expect(screen.root.findAllByType(TextInput)).toHaveLength(0);
    expect(screen.root.findAllByType(Chip)).toHaveLength(0);
    await ReactTestRenderer.act(async () => screen.unmount());
  });

  it('fills the box from a ready-made message without sending it', async () => {
    (getAuth as jest.Mock).mockReturnValue({ currentUser: { uid: 'ana' } });
    (getDoc as jest.Mock).mockResolvedValue({ data: () => ({ username: 'Dan' }) });
    (onSnapshot as jest.Mock).mockImplementation((_ref, second, third) => {
      if (typeof second !== 'function') third({ docs: [] });
      else second({ data: () => undefined });
      return jest.fn();
    });

    let screen!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      screen = ReactTestRenderer.create(
        <ChatScreen route={{ params: { peerId: 'dan', bookTitle: 'Dune' } }} navigation={{}} />,
      );
    });
    await ReactTestRenderer.act(async () => screen.root.findAllByType(Chip)[0].props.onPress());
    expect(screen.root.findByType(TextInput).props.value).toBe('Is “Dune” still available?');
    expect(batch.set).not.toHaveBeenCalled();
    await ReactTestRenderer.act(async () => screen.unmount());
  });

  it('shows messages and sends the draft', async () => {
    (getAuth as jest.Mock).mockReturnValue({ currentUser: { uid: 'ana' } });
    (getDoc as jest.Mock).mockResolvedValue({ data: () => ({ username: 'Ben' }) });
    // Message queries have options as the second argument; document listeners do not.
    (onSnapshot as jest.Mock).mockImplementation((_ref, second, third) => {
      if (typeof second !== 'function') {
        third({
          docs: [{ id: 'm1', metadata: { hasPendingWrites: false }, data: () => ({ senderId: 'ben', text: 'Is Dune free?', sentAt: at(1000) }) }],
        });
      } else {
        second({ data: () => undefined });
      }
      return jest.fn();
    });

    let screen!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      screen = ReactTestRenderer.create(<ChatScreen route={{ params: { peerId: 'ben' } }} navigation={{}} />);
    });
    const texts = () => screen.root.findAllByType(Text).map(t => [t.props.children].flat().join(''));
    expect(texts()).toEqual(expect.arrayContaining(['Ben', 'Is Dune free?']));

    const input = () => screen.root.findByType(TextInput);
    const send = () => screen.root.findAll(n => n.props.accessibilityLabel === 'Send' && !!n.props.onPress)[0];
    expect(send().props.disabled).toBe(true);

    await ReactTestRenderer.act(async () => input().props.onChangeText('  Yes!  '));
    await ReactTestRenderer.act(async () => send().props.onPress());
    expect(batch.set.mock.calls[0][1]).toMatchObject({ senderId: 'ana', text: 'Yes!' });
    expect(input().props.value).toBe('');

    await ReactTestRenderer.act(async () => screen.unmount());
  });
});
