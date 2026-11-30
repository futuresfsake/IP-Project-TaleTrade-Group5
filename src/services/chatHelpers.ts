// Pure helpers for messaging: ids, validation, unread state and time labels.
import type { ChatSummary } from '../types';

export const MAX_MESSAGE_LENGTH = 2000;

/** One conversation per pair of readers: both ids, sorted, joined with "_". */
export const chatIdFor = (a: string, b: string): string => [a, b].sort().join('_');

export const peerIdOf = (participants: string[], myUid: string): string | undefined =>
  participants.find(id => id !== myUid);

/** The text to send, or null when there is nothing sendable. */
export const cleanMessage = (input: string): string | null => {
  const text = input.trim();
  return text.length > 0 && text.length <= MAX_MESSAGE_LENGTH ? text : null;
};

/** The last message is from the other reader and I have not opened the chat since. */
export const isUnread = (chat: ChatSummary, myUid: string): boolean => {
  if (chat.lastMessage.senderId === myUid) return false;
  const read = chat.readAt[myUid];
  return read === undefined || read < chat.lastMessageAt;
};

export const countUnread = (chats: ChatSummary[], myUid: string): number =>
  chats.filter(chat => isUnread(chat, myUid)).length;

export const newestFirst = (chats: ChatSummary[]): ChatSummary[] =>
  [...chats].sort((a, b) => b.lastMessageAt - a.lastMessageAt);

const MAX_TITLE_IN_REPLY = 80;

/** Ready-made messages offered above the text box; they name the book when the chat came from one. */
export const quickReplies = (bookTitle?: string): string[] => {
  const full = bookTitle?.trim();
  const short = full && full.length > MAX_TITLE_IN_REPLY ? `${full.slice(0, MAX_TITLE_IN_REPLY - 1)}…` : full;
  const book = short ? `“${short}”` : null;
  return [
    `Is ${book ?? 'this'} still available?`,
    `Are you willing to sell ${book ?? 'it'}?`,
    `Would you trade ${book ?? 'it'}?`,
    `Can I borrow ${book ?? 'it'}?`,
    'When and where can we meet?',
  ];
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "3:05 PM" */
export const clockTime = (ms: number): string => {
  const d = new Date(ms);
  const hours = d.getHours() % 12 || 12;
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
};

export const isSameDay = (a: number, b: number): boolean =>
  new Date(a).toDateString() === new Date(b).toDateString();

/** "Today", "Yesterday" or "Nov 3" (with the year when it is not the current one). */
export const dayLabel = (ms: number, now: number = Date.now()): string => {
  if (isSameDay(ms, now)) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (isSameDay(ms, yesterday.getTime())) return 'Yesterday';
  const d = new Date(ms);
  const label = `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  return d.getFullYear() === new Date(now).getFullYear() ? label : `${label}, ${d.getFullYear()}`;
};

/** Chat list timestamp: the time for today, otherwise the day. */
export const listTime = (ms: number, now: number = Date.now()): string =>
  isSameDay(ms, now) ? clockTime(ms) : dayLabel(ms, now);
