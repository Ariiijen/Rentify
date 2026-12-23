/**
 * The shop's inbox: every customer thread, newest first, with unread first.
 *
 * On a wide screen the list and the conversation sit side by side, because
 * answering messages means moving between people and a round trip through a
 * second screen for each one is the slow way to clear an inbox. A phone has
 * no room for two panes, so it still opens the conversation as its own
 * screen.
 */
import { useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { collection, onSnapshot } from 'firebase/firestore';

import { db } from '../../../firebaseConfig';
import { ChatThread } from '@/components/chat-thread';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { colors, radius, spacing } from '@/constants/rentify-theme';
import { useAuthUser } from '@/hooks/use-auth-user';
import { useBreakpoint } from '@/hooks/use-breakpoint';
import type { Conversation } from '@/types';

/** "Today", "Yesterday", or a short date, for the right-hand column. */
function formatWhen(conversation: Conversation): string {
  const sent = conversation.lastMessageAt?.toDate?.();
  if (!sent) return '';
  const now = new Date();
  const sameDay = sent.toDateString() === now.toDateString();
  if (sameDay) return sent.toLocaleTimeString('en-PH', { hour: '2-digit', minute: '2-digit' });
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sent.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return sent.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
}

function threadName(thread: Conversation): string {
  return thread.customerName?.trim() || thread.customerEmail || 'Customer';
}

export default function ShopMessagesScreen() {
  const user = useAuthUser();
  const { isCompact } = useBreakpoint();
  const [threads, setThreads] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    // Keyed on the account so the listener closes when it changes.
    if (!user) return;
    // Ordered on the client: a thread whose first message is still in flight
    // has no server timestamp yet, and an ordered query would hide it.
    return onSnapshot(
      collection(db, 'conversations'),
      (snapshot) => {
        const rows = snapshot.docs.map((entry) => ({
          id: entry.id,
          ...entry.data(),
        })) as Conversation[];
        rows.sort((left, right) => {
          const unread = Number(right.unreadForShop ?? 0) - Number(left.unreadForShop ?? 0);
          if (unread !== 0) return unread;
          return (
            (right.lastMessageAt?.toMillis?.() ?? 0) - (left.lastMessageAt?.toMillis?.() ?? 0)
          );
        });
        setThreads(rows);
        setLoadError(false);
        setLoading(false);
      },
      (error) => {
        console.error('Could not load the shop inbox:', error);
        setLoadError(true);
        setLoading(false);
      },
    );
  }, [user, reloadCount]);

  if (loading) return <Loading fullScreen message="Loading messages…" />;

  if (loadError) {
    return (
      <ErrorState
        fullScreen
        title="Inbox unavailable"
        message="We could not load customer messages. Check your connection and try again."
        onRetry={() => {
          setLoading(true);
          setLoadError(false);
          setReloadCount((count) => count + 1);
        }}
      />
    );
  }

  const open = threads.find((thread) => thread.id === openId) ?? null;

  const list = (
    <FlatList
      data={threads}
      keyExtractor={(thread) => thread.id}
      contentContainerStyle={styles.list}
      ListEmptyComponent={
        <EmptyState
          icon="chatbubbles-outline"
          title="No messages yet"
          description="When a customer writes in, their conversation will appear here."
        />
      }
      renderItem={({ item }) => {
        const unread = Number(item.unreadForShop ?? 0);
        const name = threadName(item);
        const selected = !isCompact && item.id === openId;
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={`Open the conversation with ${name}`}
            onPress={() => {
              if (isCompact) {
                router.push({
                  pathname: '/shop/chat/[customerId]',
                  params: { customerId: item.id, name },
                } as Href);
                return;
              }
              setOpenId(item.id);
            }}
            style={({ pressed }) => [
              styles.row,
              pressed && styles.rowPressed,
              selected && styles.rowSelected,
            ]}
          >
            <View style={styles.avatar}>
              <Ionicons name="person-outline" size={19} color={colors.primaryDark} />
            </View>
            <View style={styles.copy}>
              <Text style={[styles.name, unread > 0 && styles.unreadText]} numberOfLines={1}>
                {name}
              </Text>
              <Text style={styles.preview} numberOfLines={1}>
                {item.lastSenderRole === 'shop' ? 'You: ' : ''}
                {item.lastMessage || 'No messages yet'}
              </Text>
            </View>
            <View style={styles.meta}>
              <Text style={styles.when}>{formatWhen(item)}</Text>
              {unread > 0 ? (
                <View style={styles.unreadPip}>
                  <Text style={styles.unreadPipText}>{unread > 9 ? '9+' : unread}</Text>
                </View>
              ) : null}
            </View>
          </Pressable>
        );
      }}
    />
  );

  if (isCompact) return <Screen contained>{list}</Screen>;

  return (
    <Screen>
      <View style={styles.panes}>
        <View style={styles.listPane}>{list}</View>
        <View style={styles.threadPane}>
          {open ? (
            <>
              <View style={styles.threadHead}>
                <Text style={styles.threadName}>{threadName(open)}</Text>
                {open.customerEmail ? (
                  <Text style={styles.threadEmail}>{open.customerEmail}</Text>
                ) : null}
              </View>
              <ChatThread
                // Remounting on a new thread is what resets the composer and
                // the read receipt to the customer now on screen.
                key={open.id}
                customerId={open.id}
                role="shop"
                senderName="Shop"
                emptyDescription="Start the conversation with a question or an update about their booking."
              />
            </>
          ) : (
            <EmptyState
              icon="chatbubble-ellipses-outline"
              title="Pick a conversation"
              description="Choose someone on the left to read and reply to their messages."
            />
          )}
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { padding: spacing.lg, gap: spacing.sm, flexGrow: 1 },
  panes: { flex: 1, flexDirection: 'row' },
  listPane: {
    width: 320,
    borderRightWidth: 1,
    borderRightColor: colors.hairlineSoft,
  },
  threadPane: { flex: 1, minWidth: 0 },
  threadHead: {
    gap: 2,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairlineSoft,
  },
  threadName: { color: colors.text, fontSize: 15, fontWeight: '800' },
  threadEmail: { color: colors.muted, fontSize: 11 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.hairlineSoft,
    borderRadius: radius.sharp,
  },
  rowPressed: { opacity: 0.9 },
  rowSelected: { borderColor: colors.primary, backgroundColor: colors.lavender },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: { flex: 1, minWidth: 0, gap: 3 },
  name: { color: colors.text, fontSize: 14, fontWeight: '600' },
  unreadText: { fontWeight: '800' },
  preview: { color: colors.muted, fontSize: 12 },
  meta: { alignItems: 'flex-end', gap: 5 },
  when: { color: colors.muted, fontSize: 10 },
  unreadPip: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadPipText: { color: colors.onPrimary, fontSize: 10, fontWeight: '700' },
});
