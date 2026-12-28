/**
 * My Bookings.
 *
 * Shows the status, the dates, how long is left, the pieces in the set, the
 * deposit and the late-fee rule, with the shared receipt expanded in place.
 */
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { collection, onSnapshot, query, where } from 'firebase/firestore';

import { db } from '../../../../firebaseConfig';
import { Receipt } from '@/components/receipt';
import { confirmAction, notify } from '@/components/ui/alert-host';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { TabLinks } from '@/components/ui/TabLinks';
import { colors, radius, spacing } from '@/constants/rentify-theme';
import { cancelBooking, InvalidBookingError } from '@/domain/bookings';
import { formatDateRange, formatDisplayDate } from '@/domain/dates';
import { formatPeso, formatPesoPerDay } from '@/domain/money';
import { describeDaysLeft, returnDeadline, stageForBooking } from '@/domain/rules';
import { useAuthUser } from '@/hooks/use-auth-user';
import { BOOKING_STAGE_LABELS } from '@/types';
import type { Booking, CartItem } from '@/types';

type Tone = React.ComponentProps<typeof Badge>['tone'];

/** What the customer should call this booking right now. */
function describeStatus(booking: Booking): { label: string; tone: Tone } {
  if (booking.status === 'pending') return { label: 'Pending shop approval', tone: 'warning' };
  if (booking.status === 'cancelled') {
    return { label: booking.declineReason ? 'Declined' : 'Cancelled', tone: 'danger' };
  }
  const stage = stageForBooking(booking);
  if (stage === 'reserved') return { label: 'Reserved', tone: 'info' };
  if (stage === 'out') return { label: 'With you now', tone: 'info' };
  return { label: BOOKING_STAGE_LABELS[stage], tone: 'success' };
}

/**
 * A rental is history once it is back on the rack or never went out. Keeping
 * those out of the main list stops a year of finished rentals from burying
 * the one piece the customer actually has booked.
 */
const FINISHED: Booking['status'][] = ['returned', 'cancelled'];

const VIEW_OPTIONS = [
  { value: 'active', label: 'Active' },
  { value: 'history', label: 'History' },
];

function bookingLines(booking: Booking): CartItem[] {
  if (booking.items?.length) return booking.items;
  if (booking.itemId) {
    return [{ itemId: booking.itemId, name: 'Rental item' } as CartItem];
  }
  return [];
}

export default function MyBookingsScreen() {
  const user = useAuthUser();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [view, setView] = useState('active');

  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      query(collection(db, 'bookings'), where('userId', '==', user.uid)),
      (snapshot) => {
        const results = snapshot.docs.map((document) => ({
          id: document.id,
          ...document.data(),
        })) as Booking[];
        results.sort((a, b) => (b.startDate ?? '').localeCompare(a.startDate ?? ''));
        setBookings(results);
        setLoading(false);
        setLoadError(false);
      },
      (error) => {
        console.error('Could not load bookings:', error);
        setLoading(false);
        setLoadError(true);
      },
    );
  }, [user, reloadCount]);

  const active = useMemo(
    () => bookings.filter((booking) => !FINISHED.includes(booking.status)),
    [bookings],
  );
  const history = useMemo(
    () => bookings.filter((booking) => FINISHED.includes(booking.status)),
    [bookings],
  );
  const showingHistory = view === 'history';
  const visible = showingHistory ? history : active;

  const cancel = async (booking: Booking) => {
    const confirmed = await confirmAction(
      'Cancel this request?',
      'The dates you were holding are released so another customer can book them.',
      { confirmLabel: 'Cancel booking', cancelLabel: 'Keep it', destructive: true },
    );
    if (!confirmed) return;

    setCancelling(booking.id);
    try {
      await cancelBooking(booking.id, 'Cancelled by the customer');
    } catch (error) {
      if (error instanceof InvalidBookingError) {
        notify('Cannot cancel', error.message);
        return;
      }
      console.error('Could not cancel the booking:', error);
      notify('Not cancelled', 'We could not cancel this booking. Please try again.');
    } finally {
      setCancelling(null);
    }
  };

  if (loading) return <Loading fullScreen message="Loading your bookings…" />;

  if (loadError) {
    return (
      <ErrorState
        fullScreen
        title="Bookings unavailable"
        message="We could not load your bookings. Check your internet connection and try again."
        onRetry={() => {
          setLoading(true);
          setLoadError(false);
          setReloadCount((count) => count + 1);
        }}
      />
    );
  }

  return (
    <Screen edges={['left', 'right']} style={styles.screen} contained>
      <FlatList
        data={visible}
        keyExtractor={(booking) => booking.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.header}>
            <SectionHeading title="My bookings" />
            <Text style={styles.subtitle}>
              {showingHistory
                ? history.length === 0
                  ? 'Rentals you have finished will be kept here.'
                  : `${history.length} past ${history.length === 1 ? 'rental' : 'rentals'}.`
                : active.length === 0
                  ? 'Reserve a piece and it will show up here.'
                  : `${active.length} active ${active.length === 1 ? 'booking' : 'bookings'}.`}
            </Text>
            <TabLinks
              options={VIEW_OPTIONS}
              value={view}
              onChange={setView}
              style={styles.viewTabs}
            />
          </View>
        }
        ListEmptyComponent={
          showingHistory ? (
            <EmptyState
              icon="time-outline"
              title="No past rentals yet"
              description="Once a rental is returned it moves here, receipt and all."
            />
          ) : (
            <EmptyState
              icon="calendar-outline"
              title="No bookings yet"
              description="Your rental requests and receipts will appear here."
            />
          )
        }
        renderItem={({ item }) => {
          const status = describeStatus(item);
          const lines = bookingLines(item);
          const deposit =
            item.deposit ?? lines.reduce((total, line) => total + (line.deposit ?? 0), 0);
          const pieces = item.pieces?.map((piece) => piece.name) ?? [];
          const isOpen = expanded === item.id;
          const active = item.status !== 'cancelled' && item.status !== 'returned';
          const canCancel = item.status === 'pending' || item.status === 'confirmed';

          const photoUrl = lines.find((line) => line.photoUrl)?.photoUrl;

          return (
            <Card style={styles.bookingCard}>
              <View style={styles.cardBody}>
                <View style={styles.thumbnail}>
                  {photoUrl ? (
                    <Image
                      source={{ uri: photoUrl }}
                      style={styles.thumbnailImage}
                      resizeMode="cover"
                    />
                  ) : (
                    <Ionicons name="shirt-outline" size={24} color={colors.primaryDark} />
                  )}
                </View>

                <View style={styles.bookingMain}>
                  <View style={styles.titleRow}>
                    <Text style={styles.bookingTitle} numberOfLines={1}>
                      {lines.length > 0
                        ? lines.map((line) => line.name).join(', ')
                        : 'Rental booking'}
                    </Text>
                    <Badge label={status.label} tone={status.tone} />
                  </View>
                  <Text style={styles.bookingId}>#{item.id.slice(0, 8).toUpperCase()}</Text>

                  <Text style={styles.fact}>
                    {formatDateRange(item.startDate, item.endDate)}
                    {active ? ` · ${describeDaysLeft(item.endDate)}` : ''}
                  </Text>
                  {pieces.length > 0 ? (
                    <Text style={styles.fact} numberOfLines={2}>
                      {pieces.length} {pieces.length === 1 ? 'piece' : 'pieces'}: {pieces.join(', ')}
                    </Text>
                  ) : null}
                  <Text style={styles.fact}>
                    {formatPeso(deposit)} deposit · free to return until{' '}
                    {formatDisplayDate(returnDeadline(item.endDate, item.graceDays))}, then{' '}
                    {formatPesoPerDay(item.lateFeePerDay ?? 0)}
                  </Text>
                  <Text style={styles.totalLine}>
                    Total <Text style={styles.total}>{formatPeso(item.total ?? 0)}</Text>
                  </Text>
                </View>

                <View style={styles.actions}>
                  {canCancel ? (
                    <Button
                      title="Cancel booking"
                      variant="secondary"
                      loading={cancelling === item.id}
                      onPress={() => void cancel(item)}
                      style={styles.actionButton}
                    />
                  ) : null}
                  <Button
                    title="Message shop"
                    variant="secondary"
                    icon="chatbubble-ellipses-outline"
                    onPress={() =>
                      router.push({
                        pathname: '/messages',
                        params: {
                          bookingId: item.id,
                          about: lines.map((line) => line.name).join(', ') || 'this booking',
                        },
                      })
                    }
                    style={styles.actionButton}
                  />
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setExpanded(isOpen ? null : item.id)}
                    style={styles.receiptButton}
                  >
                    <Text style={styles.receiptText}>
                      {isOpen ? 'Hide receipt' : 'View receipt'}
                    </Text>
                    <Ionicons
                      name={isOpen ? 'chevron-up' : 'chevron-forward'}
                      size={15}
                      color={colors.primaryDark}
                    />
                  </Pressable>
                </View>
              </View>

              {item.declineReason ? (
                <View style={styles.reasonBox}>
                  <Text style={styles.reasonTitle}>The shop said</Text>
                  <Text style={styles.reasonText}>{item.declineReason}</Text>
                </View>
              ) : null}

              {isOpen ? <Receipt booking={item} title="Digital receipt" style={styles.receipt} /> : null}
            </Card>
          );
        }}
        ListFooterComponent={
          bookings.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/(tabs)/(customer)/browse')}
              style={styles.browseMore}
            >
              <Text style={styles.browseMoreText}>Browse more rentals</Text>
              <Ionicons name="arrow-forward" size={15} color={colors.primaryDark} />
            </Pressable>
          ) : undefined
        }
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: 17 },
  list: { paddingTop: 21, paddingBottom: 22, flexGrow: 1 },
  header: { marginBottom: spacing.md },
  subtitle: { color: colors.muted, fontSize: 13, textAlign: 'center' },
  viewTabs: { marginTop: spacing.md },
  bookingCard: { padding: spacing.lg, marginBottom: spacing.md, gap: spacing.md },
  cardBody: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.lg,
  },
  thumbnail: {
    width: 84,
    height: 98,
    backgroundColor: colors.peach,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  thumbnailImage: { width: '100%', height: '100%' },
  // 200 keeps the details column from collapsing before the action column
  // wraps underneath it on a phone.
  bookingMain: { flex: 1, minWidth: 200, gap: 3 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  bookingTitle: { flexShrink: 1, color: colors.text, fontSize: 14, fontWeight: '700' },
  bookingId: { color: colors.muted, fontSize: 10 },
  fact: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  totalLine: { color: colors.text, fontSize: 12, marginTop: 2 },
  reasonBox: {
    backgroundColor: '#FDECEA',
    borderRadius: radius.sharp,
    padding: spacing.sm,
    gap: 2,
    marginTop: 4,
  },
  reasonTitle: { color: colors.danger, fontSize: 10, fontWeight: '800', letterSpacing: 0.4 },
  reasonText: { color: colors.danger, fontSize: 12, lineHeight: 17 },
  total: { color: colors.text, fontSize: 14, fontWeight: '700' },
  receipt: { marginTop: 0 },
  actions: { width: 176, gap: spacing.sm },
  actionButton: { minHeight: 38 },
  receiptButton: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  receiptText: { color: colors.primaryDark, fontSize: 13, fontWeight: '700' },
  browseMore: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  browseMoreText: { color: colors.primaryDark, fontSize: 13, fontWeight: '700' },
});
