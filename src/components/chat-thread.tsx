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

/** Below this, the counter appears so a long message does not get cut off. */
const COUNTER_SHOWS_AT = 200;

/** "14:05", or an empty string while the server timestamp is still pending. */
function formatSentAt(message: Message): string {
  const sent = message.createdAt?.toDate?.();
  if (!sent) return '';
  return sent.toLocaleTimeString('en-PH', { hour: '2-digit', minute: '2-digit' });
}

function sentOn(message: Message | undefined): Date | undefined {
  return message?.createdAt?.toDate?.();
}

function isSameDay(left: Date, right: Date): boolean {
  return left.toDateString() === right.toDateString();
}

/**
 * The divider above a message, or nothing when it belongs to the same day as
 * the one before it. A message still waiting on its server timestamp has no
 * day yet, so it stays under whichever divider is already above it.
 */
function dayDivider(previous: Message | undefined, current: Message): string | null {
  const sent = sentOn(current);
  if (!sent) return null;
  const before = sentOn(previous);
  if (before && isSameDay(before, sent)) return null;

  const today = new Date();
  if (isSameDay(sent, today)) return 'Today';

  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (isSameDay(sent, yesterday)) return 'Yesterday';

  return sent.toLocaleDateString('en-PH', {
    day: 'numeric',
    month: 'long',
    ...(sent.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }),
  });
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

  const canSend = draft.trim().length > 0 && !sending;
  const remaining = MAX_MESSAGE_LENGTH - draft.length;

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
        renderItem={({ item, index }) => {
          const previous = messages[index - 1];
          const next = messages[index + 1];
          const mine = item.senderRole === role;
          const divider = dayDivider(previous, item);

          // A run of messages from one side reads as a single turn: only the
          // first carries the name and only the last carries the time.
          const startsRun =
            divider !== null || !previous || previous.senderRole !== item.senderRole;
          const endsRun =
            !next || next.senderRole !== item.senderRole || dayDivider(item, next) !== null;

          return (
            <>
              {divider ? (
                <View style={styles.dayRow}>
                  <View style={styles.dayLine} />
                  <Text style={styles.dayLabel}>{divider}</Text>
                  <View style={styles.dayLine} />
                </View>
              ) : null}

              <View
                style={[
                  styles.bubbleRow,
                  mine ? styles.rowMine : styles.rowTheirs,
                  startsRun && styles.rowStartsRun,
                ]}
              >
                {!mine ? (
                  <View style={[styles.avatar, !endsRun && styles.avatarHidden]}>
                    <Ionicons
                      name={item.senderRole === 'shop' ? 'storefront' : 'person'}
                      size={13}
                      color={colors.primaryDark}
                    />
                  </View>
                ) : null}

                <View
                  style={[
                    styles.bubble,
                    mine ? styles.bubbleMine : styles.bubbleTheirs,
                    endsRun && (mine ? styles.tailMine : styles.tailTheirs),
                  ]}
                >
                  {!mine && startsRun ? (
                    <Text style={styles.sender}>
                      {item.senderRole === 'shop' ? 'Shop' : item.senderName || 'Customer'}
                    </Text>
                  ) : null}
                  <Text style={styles.body}>{item.body}</Text>
                  {endsRun ? <Text style={styles.sentAt}>{formatSentAt(item)}</Text> : null}
                </View>
              </View>
            </>
          );
        }}
      />

      <View style={styles.composer}>
        {contextLabel ? (
          <View style={styles.context}>
            <Ionicons name="pricetag-outline" size={12} color={colors.primaryDark} />
            <Text style={styles.contextText}>{contextLabel}</Text>
          </View>
        ) : null}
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
            accessibilityState={{ disabled: !canSend, busy: sending }}
            disabled={!canSend}
            onPress={() => void send()}
            style={({ pressed }) => [
              styles.send,
              !canSend && styles.sendDisabled,
              pressed && canSend && styles.sendPressed,
            ]}
          >
            <Ionicons name="send" size={17} color={colors.onPrimary} />
          </Pressable>
        </View>
        {remaining <= COUNTER_SHOWS_AT ? (
          <Text style={styles.counter}>{remaining} characters left</Text>
        ) : null}
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  list: { padding: spacing.lg, paddingBottom: spacing.md, flexGrow: 1 },

  dayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  dayLine: { flex: 1, height: 1, backgroundColor: colors.hairlineSoft },
  dayLabel: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.3,
  },

  bubbleRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, marginTop: 2 },
  /** Air between one side's turn and the other's, but not within a turn. */
  rowStartsRun: { marginTop: spacing.md },
  rowMine: { justifyContent: 'flex-end' },
  rowTheirs: { justifyContent: 'flex-start' },

  avatar: {
    width: 26,
    height: 26,
    borderRadius: radius.pill,
    backgroundColor: colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
  },
  /** Holds the indent for the rest of a run so the bubbles stay in line. */
  avatarHidden: { opacity: 0 },

  bubble: {
    maxWidth: '78%',
    gap: 2,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 18,
  },
  bubbleMine: { backgroundColor: colors.primary },
  bubbleTheirs: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.hairlineSoft,
  },
  /** The squared-off corner that points the last bubble at its sender. */
  tailMine: { borderBottomRightRadius: 5 },
  tailTheirs: { borderBottomLeftRadius: 5 },

  sender: {
    color: colors.primaryDark,
    fontSize: 11,
    fontWeight: '800',
    marginBottom: 1,
  },
  body: { color: colors.text, fontSize: 14, lineHeight: 20 },
  sentAt: { color: colors.muted, fontSize: 10, alignSelf: 'flex-end', marginTop: 1 },

  composer: {
    gap: spacing.xs,
    padding: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.hairlineSoft,
    backgroundColor: colors.surface,
  },
  context: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: palette.cell,
  },
  contextText: { color: colors.primaryDark, fontSize: 11, fontWeight: '600' },
  composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.background,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    color: colors.text,
    fontSize: 14,
  },
  send: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendDisabled: { opacity: 0.4 },
  sendPressed: { opacity: 0.85 },
  counter: { color: colors.muted, fontSize: 10, alignSelf: 'flex-end' },
});
