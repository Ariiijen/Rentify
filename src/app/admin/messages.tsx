/**
 * Admin messages oversight, read-only.
 *
 * An admin can read any thread between a customer and the shop, but cannot
 * post to one: they are not a party to the conversation, and a reply from an
 * unseen third account would be worse than no oversight at all. The security
 * rules enforce it too, so this is not a matter of the screen staying honest.
 *
 * Reading a thread here also leaves the shop's unread count alone, so an
 * admin looking in never makes a customer's message look answered.
 */
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';

import { db } from '../../../firebaseConfig';
import { AdminHeader } from '@/components/admin-header';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { colors, radius, spacing } from '@/constants/rentify-theme';
import { useAuthUser } from '@/hooks/use-auth-user';
import type { Conversation, Message } from '@/types';

/** Enough to see how a conversation has gone without loading years of it. */
const MAX_MESSAGES = 100;

function formatSent(message: Message): string {
  const sent = message.createdAt?.toDate?.();
  if (!sent) return 'Sending…';
  return sent.toLocaleString('en-PH', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function AdminMessagesScreen() {
  const user = useAuthUser();
  const [threads, setThreads] = useState<Conversation[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  // Tagged with the thread it came from, so the previous conversation can
  // never flash up under a newly opened one.
  const [opened, setOpened] = useState<{ id: string; messages: Message[]; error: boolean } | null>(
    null,
  );
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);

  const thread = opened?.id === openId ? opened : null;
  const messages = thread?.messages ?? [];
  const messagesError = thread?.error ?? false;
  const threadLoading = openId !== null && thread === null;

  useEffect(() => {
    // Keyed on the account so the listener closes when it changes.
    if (!user) return;
    return onSnapshot(
      collection(db, 'conversations'),
      (snapshot) => {
        const rows = snapshot.docs.map(
          (entry) => ({ id: entry.id, ...entry.data() }) as Conversation,
        );
        rows.sort(
          (left, right) =>
            (right.lastMessageAt?.toMillis?.() ?? 0) - (left.lastMessageAt?.toMillis?.() ?? 0),
        );
        setThreads(rows);
        setLoadError(false);
        setLoading(false);
      },
      (error) => {
        console.error('Could not load the message threads:', error);
        setLoadError(true);
        setLoading(false);
      },
    );
  }, [user, reloadCount]);

  useEffect(() => {
    if (!user || !openId) return;
    return onSnapshot(
      query(
        collection(db, 'conversations', openId, 'messages'),
        orderBy('createdAt', 'desc'),
        limit(MAX_MESSAGES),
      ),
      (snapshot) => {
        const rows = snapshot.docs.map(
          (entry) => ({ id: entry.id, ...entry.data() }) as Message,
        );
        // Read oldest first, the way the conversation happened.
        setOpened({ id: openId, messages: rows.reverse(), error: false });
      },
      (error) => {
        console.error('Could not load the conversation:', error);
        setOpened({ id: openId, messages: [], error: true });
      },
    );
  }, [user, openId]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return threads;
    return threads.filter((thread) =>
      `${thread.customerName ?? ''} ${thread.customerEmail ?? ''} ${thread.lastMessage ?? ''}`
        .toLowerCase()
        .includes(needle),
    );
  }, [threads, search]);

  if (loading) return <Loading fullScreen message="Loading messages…" />;

  if (loadError) {
    return (
      <ErrorState
        fullScreen
        title="Messages unavailable"
        message="We could not load the customer threads. Check your connection and try again."
        onRetry={() => {
          setLoading(true);
          setLoadError(false);
          setReloadCount((count) => count + 1);
        }}
      />
    );
  }

  return (
    <Screen contained>
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <AdminHeader
          active="messages"
          title="Messages"
          subtitle="Read-only oversight of the conversations between customers and the shop."
        />

        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search by customer or message"
          placeholderTextColor={colors.muted}
          accessibilityLabel="Search conversations"
          style={styles.search}
        />

        {visible.length === 0 ? (
          <EmptyState
            icon="chatbubbles-outline"
            title="No conversations"
            description="When a customer writes to the shop, their thread appears here."
          />
        ) : (
          visible.map((thread) => {
            const open = openId === thread.id;
            const name = thread.customerName?.trim() || thread.customerEmail || 'Customer';
            return (
              <Card key={thread.id} style={styles.row}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: open }}
                  onPress={() => setOpenId(open ? null : thread.id)}
                  style={styles.rowHead}
                >
                  <View style={styles.rowCopy}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {name}
                    </Text>
                    <Text style={styles.rowMeta} numberOfLines={1}>
                      {thread.lastSenderRole === 'shop' ? 'Shop: ' : ''}
                      {thread.lastMessage || 'No messages yet'}
                    </Text>
                  </View>
                  <Ionicons
                    name={open ? 'chevron-up' : 'chevron-down'}
                    size={17}
                    color={colors.muted}
                  />
                </Pressable>

                {open ? (
                  <View style={styles.thread}>
                    {messagesError ? (
                      <Text style={styles.problem}>
                        We could not load this conversation. Try opening it again.
                      </Text>
                    ) : threadLoading ? (
                      <Text style={styles.note}>Loading the conversation…</Text>
                    ) : messages.length === 0 ? (
                      <Text style={styles.note}>No messages in this thread yet.</Text>
                    ) : (
                      <>
                        {messages.length === MAX_MESSAGES ? (
                          <Text style={styles.note}>
                            Showing the most recent {MAX_MESSAGES} messages.
                          </Text>
                        ) : null}
                        {messages.map((message) => (
                          <View key={message.id} style={styles.message}>
                            <Text style={styles.messageWho}>
                              {message.senderRole === 'shop' ? 'Shop' : name} ·{' '}
                              {formatSent(message)}
                            </Text>
                            <Text style={styles.messageBody}>{message.body}</Text>
                          </View>
                        ))}
                      </>
                    )}
                  </View>
                ) : null}
              </Card>
            );
          })
        )}

        <Text style={styles.footnote}>
          Replying is the shop&apos;s job. An admin can read a thread here but cannot post to it,
          and opening one does not mark it read for the shop.
        </Text>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  search: {
    minHeight: 44,
    borderRadius: radius.sharp,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    color: colors.text,
    fontSize: 14,
  },
  row: { padding: spacing.md, gap: spacing.sm },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
  rowCopy: { flex: 1, minWidth: 0, gap: 3 },
  rowTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  rowMeta: { color: colors.muted, fontSize: 11 },
  thread: {
    gap: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.hairlineSoft,
    paddingTop: spacing.md,
  },
  message: { gap: 3, paddingBottom: spacing.xs },
  messageWho: { color: colors.muted, fontSize: 10 },
  messageBody: { color: colors.text, fontSize: 12, lineHeight: 18 },
  note: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  problem: { color: colors.danger, fontSize: 11, lineHeight: 16 },
  footnote: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: spacing.sm },
});
