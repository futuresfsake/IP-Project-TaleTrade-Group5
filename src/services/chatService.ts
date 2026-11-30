// Real-time 1-to-1 messaging on Firestore (rules: firestore.rules → Chats).
//
//   Chats/{uidA_uidB}                 participants, lastMessage, lastMessageAt, readAt.{uid}
//   Chats/{chatId}/Messages/{id}      senderId, text, sentAt
//   Chats/{chatId}/typing/{uid}       at
//
// Push notifications and conversation cleanup go through the TaleTrade API (server/).
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  orderBy,
  limit,
  writeBatch,
  serverTimestamp,
} from '@react-native-firebase/firestore';
import { apiRequest } from './apiClient';
import { chatIdFor, newestFirst } from './chatHelpers';
import type { ChatMessage, ChatPeer, ChatSummary } from '../types';

/** A server timestamp is null until the write is confirmed; read it as "now". */
const millis = (value: any): number => value?.toMillis?.() ?? Date.now();

export const toChatSummary = (id: string, data: any): ChatSummary => ({
  id,
  participants: data.participants ?? [],
  lastMessage: {
    id: data.lastMessage?.id ?? '',
    text: data.lastMessage?.text ?? '',
    senderId: data.lastMessage?.senderId ?? '',
  },
  lastMessageAt: millis(data.lastMessageAt),
  readAt: Object.fromEntries(Object.entries(data.readAt ?? {}).map(([uid, at]) => [uid, millis(at)])),
});

/** All of my conversations, newest first. Sorted here, so no composite index is needed. */
export const subscribeToChats = (
  uid: string,
  onChats: (chats: ChatSummary[]) => void,
  onError: (error: Error) => void,
) =>
  onSnapshot(
    query(collection(getFirestore(), 'Chats'), where('participants', 'array-contains', uid)),
    (snapshot: any) => onChats(newestFirst(snapshot.docs.map((d: any) => toChatSummary(d.id, d.data())))),
    onError,
  );

/** One conversation; null until the first message is sent. */
export const subscribeToChat = (
  chatId: string,
  onChat: (chat: ChatSummary | null) => void,
  onError: (error: Error) => void,
) =>
  onSnapshot(
    doc(getFirestore(), 'Chats', chatId),
    (snapshot: any) => {
      const data = snapshot.data();
      onChat(data ? toChatSummary(chatId, data) : null);
    },
    onError,
  );

/** The latest `count` messages, newest first (the order an inverted list wants). */
export const subscribeToMessages = (
  chatId: string,
  count: number,
  onMessages: (messages: ChatMessage[]) => void,
  onError: (error: Error) => void,
) =>
  onSnapshot(
    query(collection(getFirestore(), 'Chats', chatId, 'Messages'), orderBy('sentAt', 'desc'), limit(count)),
    // Metadata changes tell us when a pending message reaches the server.
    { includeMetadataChanges: true },
    (snapshot: any) =>
      onMessages(
        snapshot.docs.map((d: any) => {
          const data = d.data();
          return {
            id: d.id,
            senderId: data.senderId,
            text: data.text,
            sentAt: millis(data.sentAt),
            pending: !!d.metadata?.hasPendingWrites,
          };
        }),
      ),
    onError,
  );

/**
 * Writes the message and the conversation summary together (the rules require both), then asks
 * the API to notify the other reader. Resolves once the server has accepted the message.
 */
export const sendMessage = async (myUid: string, peerId: string, text: string): Promise<void> => {
  const db = getFirestore();
  const chatId = chatIdFor(myUid, peerId);
  const message = doc(collection(db, 'Chats', chatId, 'Messages'));
  const batch = writeBatch(db);
  batch.set(message, { senderId: myUid, text, sentAt: serverTimestamp() });
  batch.set(
    doc(db, 'Chats', chatId),
    {
      participants: [myUid, peerId].sort(),
      lastMessage: { id: message.id, text, senderId: myUid },
      lastMessageAt: serverTimestamp(),
      readAt: { [myUid]: serverTimestamp() },
    },
    { merge: true },
  );
  await batch.commit();

  // Best effort: the message is delivered in the app even if the notification fails.
  apiRequest('POST', `/v1/chats/${encodeURIComponent(chatId)}/notify`, {
    body: { messageId: message.id },
  }).catch(() => {});
};

export const markChatRead = (chatId: string, uid: string) =>
  updateDoc(doc(getFirestore(), 'Chats', chatId), { [`readAt.${uid}`]: serverTimestamp() });

const typingRef = (chatId: string, uid: string) => doc(getFirestore(), 'Chats', chatId, 'typing', uid);

/** Typing indicators are a nicety, so failures are ignored. */
export const setTyping = (chatId: string, uid: string, typing: boolean): void => {
  const ref = typingRef(chatId, uid);
  const write = typing ? setDoc(ref, { at: serverTimestamp() }) : deleteDoc(ref);
  Promise.resolve(write).catch(() => {});
};

export const TYPING_TIMEOUT_MS = 5000;

/** Reports whether the other reader is typing; goes quiet 5 s after their last keystroke. */
export const subscribeToTyping = (chatId: string, peerId: string, onTyping: (typing: boolean) => void) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  // The first snapshot may be a leftover from an earlier visit; only changes after it count.
  let first = true;
  const unsubscribe = onSnapshot(
    typingRef(chatId, peerId),
    (snapshot: any) => {
      const fresh = !first && !!snapshot.data();
      first = false;
      clearTimeout(timer);
      onTyping(fresh);
      if (fresh) timer = setTimeout(() => onTyping(false), TYPING_TIMEOUT_MS);
    },
    () => onTyping(false),
  );
  return () => {
    clearTimeout(timer);
    unsubscribe();
  };
};

const peerCache = new Map<string, ChatPeer>();

/** Name and photo of the other reader. null when the account no longer exists. */
export const getChatPeer = async (uid: string, { fresh = false } = {}): Promise<ChatPeer | null> => {
  const cached = fresh ? undefined : peerCache.get(uid);
  if (cached) return cached;
  const snapshot: any = await getDoc(doc(getFirestore(), 'Users', uid));
  const data = snapshot.data();
  if (!data) {
    peerCache.delete(uid);
    return null;
  }
  const peer: ChatPeer = {
    id: uid,
    username: data.username || 'Reader',
    photoURL: data.photoURL?.replace('http://', 'https://') || null,
  };
  peerCache.set(uid, peer);
  return peer;
};

export const clearChatPeerCache = () => peerCache.clear();

/** Used by Delete account: removes my conversations (for both readers) and my push tokens. */
export const deleteMyChats = () => apiRequest<void>('DELETE', '/v1/me/chats');
