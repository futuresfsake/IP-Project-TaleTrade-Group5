// A 1-to-1 conversation: live messages, typing indicator and read receipts.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  FlatList,
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getAuth } from '@react-native-firebase/auth';
import { Ban, EllipsisVertical, Flag, Send } from 'lucide-react-native';
import { colors } from '../../theme/colors';
import { AppButton, Avatar, BackButton, Chip } from '../../component/feed/ui';
import ActionMenu from '../../component/ui/ActionMenu';
import type { MenuAnchor, MenuItem } from '../../component/ui/ActionMenu';
import ReportSheet from '../../component/chat/ReportSheet';
import { blockUser, reportUser, subscribeToBlocked, unblockUser } from '../../services/safetyService';
import { dialog } from '../../component/ui/AppDialog';
import {
  getChatPeer,
  markChatRead,
  sendMessage,
  setTyping,
  subscribeToChat,
  subscribeToMessages,
  subscribeToTyping,
} from '../../services/chatService';
import {
  MAX_MESSAGE_LENGTH,
  chatIdFor,
  cleanMessage,
  clockTime,
  dayLabel,
  isSameDay,
  isUnread,
  quickReplies,
} from '../../services/chatHelpers';
import { setActiveChat } from '../../services/activeChat';
import type { ChatMessage, ChatPeer, ChatSummary, ReportReason } from '../../types';

const PAGE_SIZE = 30;
/** The rules reject messages sent less than half a second apart. */
const SEND_COOLDOWN_MS = 1000;
const TYPING_REFRESH_MS = 3000;
/** A report written offline is queued; stop waiting for the server after this long. */
const REPORT_WAIT_MS = 8000;

const ChatScreen = ({ route, navigation }: any) => {
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  const peerId: string = route.params.peerId;
  // Set when the chat was opened from a book, so ready-made messages can name it.
  const bookTitle: string | undefined = route.params.bookTitle;
  const myUid = getAuth().currentUser?.uid ?? '';
  const chatId = chatIdFor(myUid, peerId);

  // undefined while loading, null when the account no longer exists.
  const [peer, setPeer] = useState<ChatPeer | null | undefined>(undefined);
  const [chat, setChat] = useState<ChatSummary | null>(null);
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [count, setCount] = useState(PAGE_SIZE);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState('');
  const [coolingDown, setCoolingDown] = useState(false);
  const [peerTyping, setPeerTyping] = useState(false);
  const [appActive, setAppActive] = useState(AppState.currentState !== 'background');
  const [blocked, setBlocked] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<MenuAnchor | null>(null);
  const [reporting, setReporting] = useState(false);
  const [sendingReport, setSendingReport] = useState(false);
  const menuButton = useRef<View>(null);
  const typedAt = useRef(0);
  const cooldown = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    let active = true;
    getChatPeer(peerId, { fresh: true })
      .then(result => active && setPeer(result))
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
    };
  }, [peerId, attempt]);

  const onError = useCallback((error: Error) => {
    console.warn('Chat unavailable:', error.message);
    setFailed(true);
  }, []);

  useEffect(() => subscribeToChat(chatId, setChat, onError), [chatId, attempt, onError]);
  useEffect(() => subscribeToMessages(chatId, count, setMessages, onError), [chatId, count, attempt, onError]);
  useEffect(() => subscribeToTyping(chatId, peerId, setPeerTyping), [chatId, peerId]);
  useEffect(() => subscribeToBlocked(myUid, peerId, setBlocked), [myUid, peerId]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setAppActive(state === 'active'));
    return () => subscription.remove();
  }, []);

  const visible = isFocused && appActive;

  const stopTyping = useCallback(() => {
    if (!typedAt.current) return;
    typedAt.current = 0;
    setTyping(chatId, myUid, false);
  }, [chatId, myUid]);

  useEffect(() => {
    if (!visible) return;
    setActiveChat(chatId);
    return () => {
      setActiveChat(null);
      stopTyping();
    };
  }, [visible, chatId, stopTyping]);

  useEffect(() => () => clearTimeout(cooldown.current), []);

  // Seeing the conversation marks it read.
  const unread = chat ? isUnread(chat, myUid) : false;
  const lastMessageId = chat?.lastMessage.id;
  useEffect(() => {
    if (visible && unread) markChatRead(chatId, myUid).catch(() => {});
  }, [visible, unread, lastMessageId, chatId, myUid]);

  const onChangeDraft = (text: string) => {
    setDraft(text);
    if (!text) {
      stopTyping();
    } else if (!blocked && Date.now() - typedAt.current > TYPING_REFRESH_MS) {
      typedAt.current = Date.now();
      setTyping(chatId, myUid, true);
    }
  };

  // One message in flight at a time, so queued offline messages are not rejected on reconnect.
  const sending = messages?.some(m => m.pending && m.senderId === myUid) ?? false;
  const text = cleanMessage(draft);
  const canSend = !!text && !!peer && !failed && !blocked && !sending && !coolingDown;

  const onSend = async () => {
    if (!canSend || !text) return;
    setDraft('');
    stopTyping();
    setCoolingDown(true);
    cooldown.current = setTimeout(() => setCoolingDown(false), SEND_COOLDOWN_MS);
    try {
      await sendMessage(myUid, peerId, text);
    } catch (error: any) {
      // Put the text back unless the reader has started typing something else.
      setDraft(current => current || text);
      // The rules refuse messages when either reader has blocked the other.
      dialog.alert(
        'Message not sent',
        error?.code === 'firestore/permission-denied'
          ? 'You can’t send messages to this reader.'
          : 'Check your connection and try again.',
      );
    }
  };

  const unblock = () => {
    unblockUser(myUid, peerId).catch(() => dialog.alert('Could not unblock', 'Please try again.'));
  };

  const confirmBlock = () => {
    dialog.alert(`Block ${peer?.username ?? 'this reader'}?`, 'Neither of you will be able to send messages until you unblock.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Block',
        style: 'destructive',
        onPress: () => {
          stopTyping();
          blockUser(myUid, peerId).catch(() => dialog.alert('Could not block', 'Please try again.'));
        },
      },
    ]);
  };

  const submitReport = async (reason: ReportReason, details: string) => {
    setSendingReport(true);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        reportUser(myUid, peerId, reason, details),
        new Promise<void>(resolve => (timer = setTimeout(resolve, REPORT_WAIT_MS))),
      ]);
      setReporting(false);
      dialog.alert(
        'Report sent',
        blocked ? 'Thanks for letting us know.' : 'Thanks for letting us know. Do you also want to block this reader?',
        blocked
          ? undefined
          : [
              { text: 'Not now', style: 'cancel' },
              { text: 'Block', style: 'destructive', onPress: confirmBlock },
            ],
      );
    } catch {
      dialog.alert('Could not send the report', 'Please try again.');
    } finally {
      clearTimeout(timer);
      setSendingReport(false);
    }
  };

  const openMenu = () => {
    menuButton.current?.measureInWindow((x, y, width, height) => setMenuAnchor({ x, y, width, height }));
  };

  const menuItems: MenuItem[] = [
    blocked
      ? { label: 'Unblock', icon: <Ban color={colors.accent} size={18} />, onPress: unblock }
      : { label: 'Block', icon: <Ban color={colors.danger} size={18} />, destructive: true, onPress: confirmBlock },
    { label: 'Report', icon: <Flag color={colors.danger} size={18} />, destructive: true, onPress: () => setReporting(true) },
  ];

  // The newest of my messages the other reader has opened.
  const peerReadAt = chat?.readAt[peerId] ?? 0;
  const newestMine = messages?.find(m => m.senderId === myUid);
  const seenId = newestMine && !newestMine.pending && newestMine.sentAt <= peerReadAt ? newestMine.id : null;

  const renderMessage = ({ item, index }: { item: ChatMessage; index: number }) => {
    const mine = item.senderId === myUid;
    const older = messages![index + 1];
    const newDay = !older || !isSameDay(older.sentAt, item.sentAt);
    const status = item.pending ? 'Sending…' : item.id === seenId ? 'Seen' : null;
    return (
      <View>
        {newDay ? <Text style={styles.day}>{dayLabel(item.sentAt)}</Text> : null}
        <View style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
          <Text style={[styles.messageText, mine && styles.mineText]} selectable>{item.text}</Text>
          <Text style={[styles.time, mine && styles.mineTime]}>
            {clockTime(item.sentAt)}
            {mine && status ? ` · ${status}` : ''}
          </Text>
        </View>
      </View>
    );
  };

  const name = peer?.username ?? (peer === null ? 'Deleted account' : '…');

  const body = () => {
    if (failed) {
      return (
        <View style={styles.center}>
          <Text style={styles.hint}>Couldn’t load this conversation. Check your connection.</Text>
          <AppButton
            label="Try again"
            onPress={() => {
              setFailed(false);
              setAttempt(n => n + 1);
            }}
          />
        </View>
      );
    }
    if (!messages) {
      return (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      );
    }
    if (messages.length === 0) {
      return (
        <View style={styles.center}>
          <Text style={styles.hint}>
            {peer === null ? 'This reader is no longer on TaleTrade.' : 'Say hello and agree on a book and a public place to meet.'}
          </Text>
        </View>
      );
    }
    return (
      <FlatList<ChatMessage>
        inverted
        data={messages}
        keyExtractor={m => m.id}
        renderItem={renderMessage}
        extraData={seenId}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        onEndReachedThreshold={0.3}
        onEndReached={() => {
          // A full page means there may be older messages.
          if (messages.length >= count) setCount(count + PAGE_SIZE);
        }}
      />
    );
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <BackButton onPress={() => navigation.goBack()} />
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`Open ${name}’s profile`}
          style={styles.peer}
          disabled={!peer}
          onPress={() => navigation.navigate('UserProfileView', { userId: peerId, hideHeader: true })}
        >
          <Avatar name={name} uri={peer?.photoURL} size={40} />
          <View style={styles.flex}>
            <Text style={styles.peerName} numberOfLines={1}>{name}</Text>
            {peerTyping && !blocked ? <Text style={styles.typing} accessibilityLiveRegion="polite">typing…</Text> : null}
          </View>
        </TouchableOpacity>
        {peer ? (
          // collapsable={false} keeps the native view so it can be measured on Android.
          <View ref={menuButton} collapsable={false}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Block or report" style={styles.menuButton} onPress={openMenu}>
              <EllipsisVertical color={colors.accent} size={22} />
            </TouchableOpacity>
          </View>
        ) : null}
      </View>

      <View style={styles.flex}>{body()}</View>

      {blocked ? (
        <View style={[styles.blocked, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <Text style={styles.hint}>You blocked {name}. Unblock to send messages.</Text>
          <AppButton small variant="secondary" label="Unblock" onPress={unblock} />
        </View>
      ) : (
        <>
          {!draft && peer && !failed ? (
            <ScrollView
              horizontal
              style={styles.quickRow}
              contentContainerStyle={styles.quick}
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {/* Fills the box rather than sending, so the reader can edit first. */}
              {quickReplies(bookTitle).map(reply => (
                <Chip key={reply} label={reply} onPress={() => onChangeDraft(reply)} />
              ))}
            </ScrollView>
          ) : null}

          <View style={[styles.composer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
            <TextInput
              accessibilityLabel="Message"
              style={styles.input}
              value={draft}
              onChangeText={onChangeDraft}
              placeholder="Write a message"
              placeholderTextColor={colors.muted}
              multiline
              maxLength={MAX_MESSAGE_LENGTH}
              editable={peer !== null}
            />
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Send"
              accessibilityState={{ disabled: !canSend }}
              disabled={!canSend}
              onPress={onSend}
              style={[styles.send, !canSend && styles.sendDisabled]}
            >
              <Send color={colors.white} size={20} />
            </TouchableOpacity>
          </View>
        </>
      )}

      <ActionMenu anchor={menuAnchor} items={menuItems} onClose={() => setMenuAnchor(null)} />
      <ReportSheet
        visible={reporting}
        name={name}
        sending={sendingReport}
        onClose={() => setReporting(false)}
        onSubmit={submitReport}
      />
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1, backgroundColor: colors.cream },
  header: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12 },
  peer: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  peerName: { fontSize: 18, fontWeight: '800', color: colors.heading },
  typing: { fontSize: 12, color: colors.muted, fontStyle: 'italic' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 36, gap: 16 },
  hint: { fontSize: 14, color: colors.muted, textAlign: 'center', lineHeight: 21 },
  list: { paddingHorizontal: 16, paddingVertical: 8 },
  menuButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  blocked: { alignItems: 'center', gap: 10, paddingHorizontal: 24, paddingTop: 12 },
  quickRow: { flexGrow: 0 },
  quick: { paddingHorizontal: 16, paddingTop: 6, gap: 8 },
  day: { alignSelf: 'center', fontSize: 12, fontWeight: '700', color: colors.muted, marginVertical: 10 },
  bubble: { maxWidth: '82%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9, marginVertical: 3 },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.primary, borderBottomRightRadius: 6 },
  theirs: { alignSelf: 'flex-start', backgroundColor: colors.white, borderBottomLeftRadius: 6 },
  messageText: { fontSize: 15, color: colors.ink, lineHeight: 21 },
  mineText: { color: colors.white },
  time: { fontSize: 11, color: colors.muted, alignSelf: 'flex-end', marginTop: 3 },
  mineTime: { color: 'rgba(255, 255, 255, 0.75)' },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingHorizontal: 16, paddingTop: 8 },
  input: {
    flex: 1,
    minHeight: 48,
    maxHeight: 120,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: 18,
    paddingVertical: 12,
    fontSize: 15,
    color: colors.ink,
  },
  send: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  sendDisabled: { opacity: 0.4 },
});

export default ChatScreen;
