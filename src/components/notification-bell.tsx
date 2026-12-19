/**
 * The customer's notification bell.
 *
 * The panel is a Modal rather than an absolutely positioned dropdown: on a
 * phone there is no room to hang a panel off the header, and a modal gives
 * the tap-outside-to-close and back-button behaviour for free on both the
 * website and the app.
 */
import { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { onSnapshot } from 'firebase/firestore';

import { colors, hardShadow, radius, spacing } from '@/constants/rentify-theme';
import {
  markAllNotificationsRead,
  markNotificationRead,
  notificationsQuery,
} from '@/lib/notifications';
import type { AppNotification, NotificationType } from '@/types';

const ICONS: Record<NotificationType, keyof typeof Ionicons.glyphMap> = {
  bookingConfirmed: 'checkmark-circle-outline',
  bookingDeclined: 'close-circle-outline',
  bookingOverridden: 'swap-horizontal-outline',
  readyForPickup: 'bag-handle-outline',
  returned: 'archive-outline',
  message: 'chatbubble-ellipses-outline',
};

function formatSent(notification: AppNotification): string {
  const sent = notification.createdAt?.toDate?.();
  if (!sent) return 'Just now';
  return sent.toLocaleString('en-PH', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function NotificationBell({ userId }: { userId: string }) {
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    return onSnapshot(
      notificationsQuery(userId),
      (snapshot) => {
        setNotifications(
          snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() }) as AppNotification),
        );
      },
      (error) => {
        // A bell that cannot load is empty, not broken: nothing else on the
        // screen depends on it, so there is nobody to show an error to.
        console.error('Could not load notifications:', error);
      },
    );
  }, [userId]);

  const unread = useMemo(
    () => notifications.filter((notification) => !notification.readAt),
    [notifications],
  );

  const openNotification = (notification: AppNotification) => {
    setOpen(false);
    if (!notification.readAt) void markNotificationRead(notification.id);
    if (notification.href) router.push(notification.href as Href);
  };

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          unread.length > 0 ? `Notifications, ${unread.length} unread` : 'Notifications'
        }
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(true)}
        style={styles.bellButton}
      >
        <Ionicons name="notifications-outline" size={19} color={colors.text} />
        {unread.length > 0 ? (
          <View style={styles.pip}>
            <Text style={styles.pipText}>{unread.length > 99 ? '99+' : unread.length}</Text>
          </View>
        ) : null}
      </Pressable>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        {/*
          The backdrop carries no accessibility role: on the web a Pressable
          with one renders a <button>, and the panel's own buttons would then
          be nested inside it, which is invalid HTML. Closing is offered by
          the X in the panel and by Escape or the back button through
          onRequestClose, so nothing is lost by making this a plain surface.
        */}
        <Pressable onPress={() => setOpen(false)} style={styles.backdrop}>
          {/* Swallows taps so a press inside the panel does not close it. */}
          <View style={styles.panel} onStartShouldSetResponder={() => true}>
            <View style={styles.panelHead}>
              <Text style={styles.panelTitle}>Notifications</Text>
              <View style={styles.panelTools}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Mark all notifications read"
                  disabled={unread.length === 0}
                  onPress={() => void markAllNotificationsRead(unread.map((entry) => entry.id))}
                  style={styles.markAll}
                >
                  <Ionicons
                    name="checkmark-done"
                    size={14}
                    color={unread.length === 0 ? colors.muted : colors.primaryDark}
                  />
                  <Text
                    style={[styles.markAllText, unread.length === 0 && styles.markAllDisabled]}
                  >
                    Mark all read
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close notifications"
                  onPress={() => setOpen(false)}
                  style={styles.close}
                >
                  <Ionicons name="close" size={16} color={colors.text} />
                </Pressable>
              </View>
            </View>

            <ScrollView style={styles.list}>
              {notifications.length === 0 ? (
                <Text style={styles.empty}>You&apos;re all caught up.</Text>
              ) : (
                notifications.map((notification) => (
                  <Pressable
                    key={notification.id}
                    accessibilityRole="button"
                    onPress={() => openNotification(notification)}
                    style={({ pressed }) => [
                      styles.row,
                      !notification.readAt && styles.rowUnread,
                      pressed && styles.rowPressed,
                    ]}
                  >
                    <Ionicons
                      name={ICONS[notification.type] ?? 'notifications-outline'}
                      size={17}
                      color={notification.readAt ? colors.muted : colors.primaryDark}
                      style={styles.rowIcon}
                    />
                    <View style={styles.rowCopy}>
                      <Text style={styles.rowTitle}>{notification.title}</Text>
                      <Text style={styles.rowBody}>{notification.body}</Text>
                      <Text style={styles.rowWhen}>{formatSent(notification)}</Text>
                    </View>
                  </Pressable>
                ))
              )}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  bellButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pip: {
    position: 'absolute',
    top: 2,
    right: 1,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.primaryDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pipText: { color: colors.surface, fontSize: 9, fontWeight: '800' },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(55, 52, 58, 0.35)',
    alignItems: 'flex-end',
    paddingTop: 76,
    paddingHorizontal: spacing.md,
  },
  panel: {
    width: '100%',
    maxWidth: 340,
    maxHeight: 420,
    backgroundColor: colors.surface,
    borderRadius: radius.sharp,
    ...hardShadow,
  },
  panelHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairlineSoft,
  },
  panelTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  panelTools: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  markAll: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32 },
  close: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  markAllText: { color: colors.primaryDark, fontSize: 11, fontWeight: '700' },
  markAllDisabled: { color: colors.muted },
  list: { maxHeight: 360 },
  row: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairlineSoft,
  },
  rowUnread: { backgroundColor: colors.background },
  rowPressed: { opacity: 0.85 },
  rowIcon: { marginTop: 2 },
  rowCopy: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { color: colors.text, fontSize: 13, fontWeight: '700' },
  rowBody: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  rowWhen: { color: colors.muted, fontSize: 10, marginTop: 1 },
  empty: {
    color: colors.muted,
    fontSize: 12,
    textAlign: 'center',
    paddingVertical: spacing.xxl,
  },
});
