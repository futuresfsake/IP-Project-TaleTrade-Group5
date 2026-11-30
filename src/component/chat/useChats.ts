import { useCallback, useEffect, useState } from 'react';
import { getAuth } from '@react-native-firebase/auth';
import { subscribeToChats } from '../../services/chatService';
import type { ChatSummary } from '../../types';

/** Live list of my conversations; `chats` is null while loading. */
export const useChats = () => {
  const uid = getAuth().currentUser?.uid;
  const [chats, setChats] = useState<ChatSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!uid) return;
    setFailed(false);
    return subscribeToChats(uid, setChats, error => {
      console.warn('Could not load chats:', error.message);
      setFailed(true);
    });
  }, [uid, attempt]);

  const retry = useCallback(() => setAttempt(n => n + 1), []);
  return { uid, chats, failed, retry };
};
