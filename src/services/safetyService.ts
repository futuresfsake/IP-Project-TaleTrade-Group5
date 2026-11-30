// Blocking and reporting readers (rules: firestore.rules).
//
//   Users/{myUid}/blocked/{otherUid}   at          — private to the blocker
//   Reports/{id}                       who, why    — write-only; reviewed in the Firebase console
import {
  getFirestore,
  collection,
  doc,
  getDocs,
  setDoc,
  deleteDoc,
  onSnapshot,
  serverTimestamp,
} from '@react-native-firebase/firestore';
import { chatIdFor } from './chatHelpers';
import type { ReportReason } from '../types';

export const MAX_REPORT_DETAILS = 500;

export const REPORT_REASONS: Array<{ value: ReportReason; label: string }> = [
  { value: 'spam', label: 'Spam' },
  { value: 'scam', label: 'Scam or fraud' },
  { value: 'harassment', label: 'Harassment' },
  { value: 'inappropriate', label: 'Inappropriate content' },
  { value: 'other', label: 'Something else' },
];

const blockedRef = (myUid: string, otherUid: string) => doc(getFirestore(), 'Users', myUid, 'blocked', otherUid);

/** Stops messages in both directions. */
export const blockUser = (myUid: string, otherUid: string) =>
  setDoc(blockedRef(myUid, otherUid), { at: serverTimestamp() });

export const unblockUser = (myUid: string, otherUid: string) => deleteDoc(blockedRef(myUid, otherUid));

/** Whether I have blocked this reader. Whether they blocked me is private to them. */
export const subscribeToBlocked = (myUid: string, otherUid: string, onBlocked: (blocked: boolean) => void) =>
  onSnapshot(
    blockedRef(myUid, otherUid),
    (snapshot: any) => onBlocked(!!snapshot.data()),
    () => onBlocked(false),
  );

export const reportUser = (myUid: string, reportedId: string, reason: ReportReason, details: string) =>
  setDoc(doc(collection(getFirestore(), 'Reports')), {
    reporterId: myUid,
    reportedId,
    chatId: chatIdFor(myUid, reportedId),
    reason,
    details: details.trim().slice(0, MAX_REPORT_DETAILS),
    createdAt: serverTimestamp(),
  });

/** Used by Delete account. Reports are kept. */
export const deleteMyBlockList = async (myUid: string): Promise<void> => {
  const snapshot: any = await getDocs(collection(getFirestore(), 'Users', myUid, 'blocked'));
  await Promise.all(snapshot.docs.map((d: any) => deleteDoc(d.ref)));
};
