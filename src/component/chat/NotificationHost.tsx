// Registers the device for push notifications while signed in, shows an in-app banner for
// messages that arrive while the app is open, and opens the chat when a notification is tapped.
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import {
  getMessaging,
  onMessage,
  onNotificationOpenedApp,
  getInitialNotification,
} from '@react-native-firebase/messaging';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, shadow } from '../../theme/colors';
import { parseMessageNotification, registerForPush } from '../../services/notificationService';
import type { MessageNotification } from '../../services/notificationService';
import { getActiveChat } from '../../services/activeChat';

const BANNER_MS = 4000;

interface Props {
  uid: string;
  onOpenChat: (peerId: string) => void;
}

const NotificationHost = ({ uid, onOpenChat }: Props) => {
  const insets = useSafeAreaInsets();
  const [banner, setBanner] = useState<MessageNotification | null>(null);

  useEffect(() => registerForPush(uid), [uid]);

  useEffect(() => {
    const messaging = getMessaging();
    const open = (remote: unknown) => {
      const note = parseMessageNotification(remote, uid);
      if (note) onOpenChat(note.senderId);
    };
    const stopForeground = onMessage(messaging, remote => {
      const note = parseMessageNotification(remote, uid);
      // No banner for the conversation already on screen.
      if (note && note.chatId !== getActiveChat()) setBanner(note);
    });
    const stopOpened = onNotificationOpenedApp(messaging, open);
    // The tap that launched the app.
    getInitialNotification(messaging).then(open).catch(() => {});
    return () => {
      stopForeground();
      stopOpened();
    };
  }, [uid, onOpenChat]);

  useEffect(() => {
    if (!banner) return;
    const timer = setTimeout(() => setBanner(null), BANNER_MS);
    return () => clearTimeout(timer);
  }, [banner]);

  if (!banner) return null;
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLiveRegion="polite"
      style={[styles.banner, { top: insets.top + 8 }]}
      activeOpacity={0.9}
      onPress={() => {
        setBanner(null);
        onOpenChat(banner.senderId);
      }}
    >
      <Text style={styles.title} numberOfLines={1}>{banner.title}</Text>
      {banner.body ? <Text style={styles.body} numberOfLines={2}>{banner.body}</Text> : null}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    left: 16,
    right: 16,
    backgroundColor: colors.white,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: colors.border,
    paddingHorizontal: 16,
    paddingVertical: 12,
    ...shadow,
    elevation: 10,
  },
  title: { fontSize: 14, fontWeight: '800', color: colors.heading },
  body: { fontSize: 13, color: colors.body, marginTop: 2 },
});

export default NotificationHost;
