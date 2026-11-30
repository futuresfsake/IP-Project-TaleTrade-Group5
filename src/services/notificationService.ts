// Push notifications (Firebase Cloud Messaging). This file registers the device and reads
// incoming notifications; the TaleTrade API (server/) is what sends them.
import { PermissionsAndroid, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  getMessaging,
  getToken,
  deleteToken,
  onTokenRefresh,
  requestPermission,
} from '@react-native-firebase/messaging';
import { getFirestore, doc, setDoc, deleteDoc, serverTimestamp } from '@react-native-firebase/firestore';

const SIGN_OUT_TIMEOUT_MS = 3000;
const PENDING_KEY = 'push_unregister_pending';

/** Invalidates a token left over from a sign-out that could not reach the server. */
export const finishPendingUnregister = async (): Promise<void> => {
  try {
    if (!(await AsyncStorage.getItem(PENDING_KEY))) return;
    await deleteToken(getMessaging());
    await AsyncStorage.removeItem(PENDING_KEY);
  } catch {
    // Still offline: the flag stays, so the next launch tries again.
  }
};

const tokenRef = (uid: string, token: string) => doc(getFirestore(), 'Users', uid, 'fcmTokens', token);

const saveToken = (uid: string, token: string) =>
  setDoc(tokenRef(uid, token), { token, platform: Platform.OS, updatedAt: serverTimestamp() });

const askPermission = async (): Promise<boolean> => {
  if (Platform.OS === 'android') {
    if (Number(Platform.Version) < 33) return true;
    const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    return result === PermissionsAndroid.RESULTS.GRANTED;
  }
  // 1 = authorized, 2 = provisional.
  return (await requestPermission(getMessaging())) >= 1;
};

/**
 * Asks for permission and stores this device's token under the user. Returns a function that
 * stops listening for token changes. Never throws: the app works without notifications.
 */
export const registerForPush = (uid: string): (() => void) => {
  let stopped = false;
  let unsubscribe: (() => void) | undefined;

  (async () => {
    await finishPendingUnregister();
    if (!(await askPermission()) || stopped) return;
    const token = await getToken(getMessaging());
    if (stopped) return;
    await saveToken(uid, token);
    if (stopped) return;
    unsubscribe = onTokenRefresh(getMessaging(), next => {
      saveToken(uid, next).catch(() => {});
    });
  })().catch(error => console.warn('Push notifications unavailable:', error?.message));

  return () => {
    stopped = true;
    unsubscribe?.();
  };
};

/**
 * Call before signing out so this device stops receiving the account's notifications.
 * Gives up after a few seconds (e.g. offline) rather than blocking sign-out.
 */
export const unregisterPush = async (uid: string): Promise<void> => {
  const work = (async () => {
    await AsyncStorage.setItem(PENDING_KEY, '1');
    const token = await getToken(getMessaging());
    // Not awaited together: invalidating the token still helps if the delete cannot reach the server.
    await Promise.allSettled([
      deleteDoc(tokenRef(uid, token)),
      deleteToken(getMessaging()).then(() => AsyncStorage.removeItem(PENDING_KEY)),
    ]);
  })().catch(() => {});
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([work, new Promise<void>(resolve => (timer = setTimeout(resolve, SIGN_OUT_TIMEOUT_MS)))]);
  clearTimeout(timer);
};

export interface MessageNotification {
  senderId: string;
  chatId: string;
  title: string;
  body: string;
}

/** The chat notification inside a push, if it is one meant for this signed-in user. */
export const parseMessageNotification = (remote: any, myUid: string): MessageNotification | null => {
  const data = remote?.data;
  if (data?.type !== 'new_message' || data.recipientId !== myUid || !data.senderId || !data.chatId) return null;
  return {
    senderId: String(data.senderId),
    chatId: String(data.chatId),
    title: remote.notification?.title || 'New message',
    body: remote.notification?.body || '',
  };
};
