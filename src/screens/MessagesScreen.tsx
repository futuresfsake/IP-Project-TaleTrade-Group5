// Messages tab: my conversations, newest first. Tapping one opens the chat.
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MessageCircle } from 'lucide-react-native';
import { colors, shadow } from '../theme/colors';
import { AppButton, Avatar, EmptyState, ScreenHeader } from '../component/feed/ui';
import { useChats } from '../component/chat/useChats';
import { getChatPeer } from '../services/chatService';
import { isUnread, listTime, peerIdOf } from '../services/chatHelpers';
import type { ChatPeer, ChatSummary } from '../types';

const ChatRow = ({ chat, myUid, onOpen }: { chat: ChatSummary; myUid: string; onOpen: (peerId: string) => void }) => {
  const peerId = peerIdOf(chat.participants, myUid) ?? '';
  const [peer, setPeer] = useState<ChatPeer | null>(null);

  useEffect(() => {
    let active = true;
    getChatPeer(peerId)
      .then(result => active && setPeer(result))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [peerId]);

  const unread = isUnread(chat, myUid);
  const name = peer?.username ?? 'Reader';
  const preview = `${chat.lastMessage.senderId === myUid ? 'You: ' : ''}${chat.lastMessage.text}`;

  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={`Chat with ${name}${unread ? ', unread' : ''}`}
      style={styles.row}
      activeOpacity={0.8}
      onPress={() => onOpen(peerId)}
    >
      <Avatar name={name} uri={peer?.photoURL} size={48} />
      <View style={styles.text}>
        <View style={styles.line}>
          <Text style={styles.name} numberOfLines={1}>{name}</Text>
          <Text style={[styles.time, unread && styles.timeUnread]}>{listTime(chat.lastMessageAt)}</Text>
        </View>
        <View style={styles.line}>
          <Text style={[styles.preview, unread && styles.previewUnread]} numberOfLines={1}>{preview}</Text>
          {unread ? <View style={styles.dot} /> : null}
        </View>
      </View>
    </TouchableOpacity>
  );
};

const MessagesScreen = ({ navigation }: any) => {
  const insets = useSafeAreaInsets();
  const { uid, chats, failed, retry } = useChats();
  const openChat = (peerId: string) => navigation.navigate('Chat', { peerId });

  const empty = () => {
    const icon = <MessageCircle color={colors.purple} size={48} strokeWidth={1.8} />;
    if (failed) {
      return (
        <EmptyState icon={icon} title="Couldn’t load your messages" body="Check your connection and try again.">
          <AppButton label="Try again" onPress={retry} />
        </EmptyState>
      );
    }
    if (!chats) return <ActivityIndicator size="large" color={colors.primary} style={styles.loader} />;
    return (
      <EmptyState
        icon={icon}
        title="No messages yet"
        body="Open a reader’s profile from the Feed or a book’s owner list, then send them a message."
      >
        <AppButton label="Go to the Feed" onPress={() => navigation.navigate('Feed')} />
      </EmptyState>
    );
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <ScreenHeader title="Messages" subtitle="Chat with other readers" />
      <FlatList<ChatSummary>
        data={failed || !uid ? [] : chats ?? []}
        keyExtractor={chat => chat.id}
        renderItem={({ item }) => <ChatRow chat={item} myUid={uid!} onOpen={openChat} />}
        ListEmptyComponent={empty}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.cream },
  list: { paddingHorizontal: 20, paddingBottom: 130, gap: 10 },
  loader: { marginTop: 40 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.white, borderRadius: 20, padding: 14, ...shadow },
  text: { flex: 1, gap: 3 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.ink },
  time: { fontSize: 12, color: colors.muted },
  timeUnread: { color: colors.primary, fontWeight: '700' },
  preview: { flex: 1, fontSize: 13, color: colors.muted },
  previewUnread: { color: colors.ink, fontWeight: '700' },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
});

export default MessagesScreen;
