/**
 * The message list and composer, shared by the customer's chat screen and the
 * shop's reply screen. Only the side it is rendered for differs, so the two
 * ends of a conversation can never drift apart in behaviour.
 */
import { useEffect, useRef, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { onSnapshot, orderBy, query } from 'firebase/firestore';

import { notify } from '@/components/ui/alert-host';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { colors, palette, radius, spacing } from '@/constants/rentify-theme';
import { MAX_MESSAGE_LENGTH, markThreadRead, messagesRef, sendMessage } from '@/lib/messaging';
import type { Message } from '@/types';

interface ChatThreadProps {
  customerId: string;
  /** Which end of the conversation this screen is. */
  role: 'customer' | 'shop';
  /** How the sender is named on their messages. */
  senderName?: string;
  /** Carried onto sent messages when the chat was opened from a booking. */
  bookingId?: string;
  customerEmail?: string;
  /** Shown above the composer when a chat is opened from a booking. */
  contextLabel?: string;
  emptyDescription: string;
}

/** "14:05", or an empty string while the server timestamp is still pending. */
function formatSentAt(message: Message): string {
  const sent = message.createdAt?.toDate?.();
  if (!sent) return '';
  return sent.toLocaleTimeString('en-PH', { hour: '2-digit', minute: '2-digit' });
}

export function ChatThread({
  customerId,
  role,
  senderName,
  bookingId,
  customerEmail,
  contextLabel,
  emptyDescription,
}: ChatThreadProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const [sending, setSending] = useState(false);
  const listRef = useRef<FlatList<Message>>(null);

  useEffect(() => {
    return onSnapshot(
      query(messagesRef(customerId), orderBy('createdAt', 'asc')),
      (snapshot) => {
        setMessages(
          snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })) as Message[],
        );
        setLoadError(false);
        setLoading(false);
      },
      (error) => {
        console.error('Could not load the conversation:', error);
        setLoadError(true);
        setLoading(false);
      },
    );
  }, [customerId, reloadCount]);

  // Opening the thread is what marks it read, so the badge clears as soon as
  // the messages are on screen.
  useEffect(() => {
    if (loading) return;
    void markThreadRead(customerId, role);
  }, [customerId, role, loading, messages.length]);

  const send = async () => {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      await sendMessage({ customerId, body, senderRole: role, senderName, bookingId, customerEmail });
      setDraft('');
    } catch (error) {
      console.error('Could not send the message:', error);
      notify('Message not sent', 'We could not send that message. Please try again.');
    } finally {
      setSending(false);
    }
  };

  if (loading) return <Loading fullScreen message="Loading messages…" />;

  if (loadError) {
    return (
      <ErrorState
        fullScreen
        title="Messages unavailable"
        message="We could not load this conversation. Check your connection and try again."
        onRetry={() => {
          setLoading(true);
          setLoadError(false);
          setReloadCount((count) => count + 1);
        }}
      />
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={90}
    >
      <FlatList
        ref={listRef}
        data={messages}
        keyExtractor={(message) => message.id}
        contentContainerStyle={styles.list}
        onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
        ListEmptyComponent={
          <EmptyState
            icon="chatbubble-ellipses-outline"
            title="No messages yet"
            description={emptyDescription}
          />
        }
        renderItem={({ item }) => {
          const mine = item.senderRole === role;
          return (
            <View style={[styles.bubbleRow, mine ? styles.rowMine : styles.rowTheirs]}>
              <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs]}>
                {!mine ? (
                  <Text style={styles.sender}>
                    {item.senderRole === 'shop' ? 'Shop' : item.senderName || 'Customer'}
                  </Text>
                ) : null}
                <Text style={styles.body}>{item.body}</Text>
                <Text style={styles.sentAt}>{formatSentAt(item)}</Text>
              </View>
            </View>
          );
        }}
      />

      <View style={styles.composer}>
        {contextLabel ? <Text style={styles.context}>{contextLabel}</Text> : null}
        <View style={styles.composerRow}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Write a message"
            placeholderTextColor={colors.muted}
            accessibilityLabel="Message"
            multiline
            maxLength={MAX_MESSAGE_LENGTH}
            style={styles.input}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send message"
            disabled={sending || draft.trim().length === 0}
            onPress={() => void send()}
            style={({ pressed }) => [
              styles.send,
              (sending || draft.trim().length === 0) && styles.sendDisabled,
              pressed && styles.sendPressed,
            ]}
          >
            <Ionicons name="send" size={18} color={colors.onPrimary} />
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  list: { padding: spacing.lg, gap: spacing.sm, flexGrow: 1 },
  bubbleRow: { flexDirection: 'row' },
  rowMine: { justifyContent: 'flex-end' },
  rowTheirs: { justifyContent: 'flex-start' },
  bubble: {
    maxWidth: '82%',
    gap: 3,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.sharp,
  },
  bubbleMine: { backgroundColor: palette.reserved },
  bubbleTheirs: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.hairlineSoft,
  },
  sender: { color: colors.muted, fontSize: 10, fontWeight: '700' },
  body: { color: colors.text, fontSize: 13, lineHeight: 19 },
  sentAt: { color: colors.muted, fontSize: 9, alignSelf: 'flex-end' },
  composer: {
    gap: spacing.xs,
    padding: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.hairlineSoft,
    backgroundColor: colors.surface,
  },
  context: { color: colors.muted, fontSize: 11 },
  composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    borderRadius: radius.sharp,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.md,
    paddingTop: 12,
    paddingBottom: 12,
    color: colors.text,
    fontSize: 13,
  },
  send: {
    width: 44,
    height: 44,
    borderRadius: radius.sharp,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendDisabled: { opacity: 0.45 },
  sendPressed: { opacity: 0.85 },
});
