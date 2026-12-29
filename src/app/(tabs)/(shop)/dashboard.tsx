import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { collection, onSnapshot, query, where } from 'firebase/firestore';

import { db } from '../../../../firebaseConfig';
import { notify } from '@/components/ui/alert-host';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { colors } from '@/constants/rentify-theme';
import {
  confirmBooking,
  InvalidBookingError,
  UnavailableError,
} from '@/domain/bookings';
import { formatDateRange } from '@/domain/dates';
import { useAuthUser } from '@/hooks/use-auth-user';
import { notifyCustomer } from '@/lib/notifications';
import { formatPeso } from '@/domain/money';
import type { Booking } from '@/types';


export default function ShopDashboardScreen() {
  const user = useAuthUser();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [itemCount, setItemCount] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const [workingId, setWorkingId] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let loadedBookings = false;
    let loadedItems = false;
    const finishLoading = () => {
      if (loadedBookings && loadedItems) setLoading(false);
    };

    const unsubscribeBookings = onSnapshot(
      query(collection(db, 'bookings'), where('shopId', '==', user.uid)),
      (snapshot) => {
        setBookings(
          snapshot.docs.map((entry) => ({
            id: entry.id,
            ...entry.data(),
          })) as Booking[],
        );
        loadedBookings = true;
        setLoadError(false);
        finishLoading();
      },
      (error) => {
        console.error('Could not load shop dashboard bookings:', error);
        loadedBookings = true;
        setLoadError(true);
        setLoading(false);
      },
    );
    const unsubscribeItems = onSnapshot(
      query(collection(db, 'items'), where('shopId', '==', user.uid)),
      (snapshot) => {
        setItemCount(snapshot.size);
        loadedItems = true;
        finishLoading();
      },
      (error) => {
        console.error('Could not count shop inventory:', error);
        loadedItems = true;
        setLoadError(true);
        setLoading(false);
      },
    );

    return () => {
      unsubscribeBookings();
      unsubscribeItems();
    };
  }, [user, reloadCount]);

  useEffect(() => {
    // Keyed on the account so the listener closes when it changes.
    if (!user) return;
    return onSnapshot(
      collection(db, 'conversations'),
      (snapshot) => {
        setUnreadMessages(
          snapshot.docs.reduce(
            (total, entry) => total + Number(entry.data().unreadForShop ?? 0),
            0,
          ),
        );
      },
      (error) => {
        // Only the inbox badge depends on this, so the dashboard still loads.
        console.error('Could not count unread customer messages:', error);
      },
    );
  }, [user]);

  const pending = useMemo(
    () => bookings.filter((booking) => booking.status === 'pending'),
    [bookings],
  );
  const outToday = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return bookings.filter(
      (booking) =>
        booking.status === 'pickedUp' &&
        booking.startDate <= today &&
        booking.endDate >= today,
    ).length;
  }, [bookings]);
  const earnings = useMemo(
    () =>
      bookings
        .filter((booking) => booking.status === 'returned')
        .reduce((total, booking) => total + (booking.total ?? 0), 0),
    [bookings],
  );

  /**
   * Accepting goes through `confirmBooking` so availability is re-checked: a
   * request can sit here while a walk-in claims the same dates.
   */
  const accept = async (bookingId: string) => {
    setWorkingId(bookingId);
    try {
      await confirmBooking(bookingId);
      const booking = bookings.find((entry) => entry.id === bookingId);
      if (booking) {
        void notifyCustomer({
          userId: booking.userId,
          type: 'bookingConfirmed',
          title: 'Your booking is confirmed',
          body: `Your dates ${formatDateRange(booking.startDate, booking.endDate)} are reserved.`,
          href: '/(tabs)/(customer)/bookings',
        });
      }
    } catch (error) {
      if (error instanceof UnavailableError) {
        notify('Cannot accept these dates', error.message);
        return;
      }
      if (error instanceof InvalidBookingError) {
        notify('Cannot accept', error.message);
        return;
      }
      console.error('Could not confirm the booking request:', error);
      notify('Request not updated', 'Please try again.');
    } finally {
      setWorkingId(null);
    }
  };

  return (
    <Screen edges={['left', 'right']} style={styles.screen}>
      <FlatList
        data={pending.slice(0, 5)}
        keyExtractor={(booking) => booking.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View>
            <View style={styles.headingRow}>
              <View>
                <Text style={styles.eyebrow}>SHOP OVERVIEW</Text>
                <Text style={styles.title}>Dashboard</Text>
                <Text style={styles.subtitle}>Here&apos;s what&apos;s happening today.</Text>
              </View>
              <View style={styles.logo}>
                <Ionicons name="storefront-outline" size={23} color={colors.primaryDark} />
              </View>
            </View>
            <View style={styles.statsGrid}>
              <Card style={styles.statCard}>
                <View style={[styles.statIcon, { backgroundColor: '#FFF4D9' }]}>
                  <Ionicons name="time-outline" size={19} color="#9A6700" />
                </View>
                <Text style={styles.statValue}>{loading ? '—' : pending.length}</Text>
                <Text style={styles.statLabel}>Pending requests</Text>
              </Card>
              <Card style={styles.statCard}>
                <View style={[styles.statIcon, { backgroundColor: '#E6F2FF' }]}>
                  <Ionicons name="shirt-outline" size={19} color="#2867A8" />
                </View>
                <Text style={styles.statValue}>{loading ? '—' : outToday}</Text>
                <Text style={styles.statLabel}>Items out today</Text>
              </Card>
              <Card style={[styles.statCard, styles.statWide]}>
                <View style={[styles.statIcon, { backgroundColor: '#E7F7EF' }]}>
                  <Ionicons name="trending-up-outline" size={19} color="#168653" />
                </View>
                <Text style={styles.statValue}>{loading ? '—' : formatPeso(earnings)}</Text>
                <Text style={styles.statLabel}>Completed rental earnings</Text>
              </Card>
            </View>
            <View style={styles.sectionHeading}>
              <View>
                <Text style={styles.sectionTitle}>New booking requests</Text>
                <Text style={styles.sectionSub}>{pending.length} waiting for your response</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/(tabs)/(shop)/board' as Href)}
                style={styles.seeAll}
              >
                <Text style={styles.seeAllText}>See all</Text>
                <Ionicons name="chevron-forward" size={15} color={colors.primaryDark} />
              </Pressable>
            </View>
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <Loading message="Loading today's requests…" />
          ) : loadError ? (
            <ErrorState
              title="Dashboard unavailable"
              message="We could not load your shop records. Check your connection and try again."
              onRetry={() => {
                setLoading(true);
                setLoadError(false);
                setReloadCount((count) => count + 1);
              }}
            />
          ) : (
            <EmptyState
              icon="calendar-clear-outline"
              title="All caught up"
              description="New booking requests will appear here."
            />
          )
        }
        renderItem={({ item }) => (
          <Card style={styles.requestCard}>
            <View style={styles.requestTop}>
              <View style={styles.requestIcon}>
                <Ionicons name="person-outline" size={19} color={colors.primaryDark} />
              </View>
              <View style={styles.requestInfo}>
                <Text style={styles.customerName} numberOfLines={1}>
                  {item.customerName || 'Customer'}
                </Text>
                <Text style={styles.requestDates}>
                  {formatDateRange(item.startDate, item.endDate)}
                </Text>
              </View>
              <Text style={styles.requestTotal}>{formatPeso(item.total ?? 0)}</Text>
            </View>
            <View style={styles.actions}>
              {/* Rejecting needs a reason, which is collected on the booking screen. */}
              <Button
                title="Review"
                variant="secondary"
                disabled={workingId === item.id}
                onPress={() => router.push(`/shop/booking-details/${item.id}` as Href)}
                style={styles.actionButton}
              />
              <Button
                title="Accept"
                loading={workingId === item.id}
                onPress={() => void accept(item.id)}
                style={styles.actionButton}
              />
            </View>
          </Card>
        )}
        ListFooterComponent={
          !loading ? (
            <View style={styles.quickLinks}>
              <QuickLink
                title="Today"
                detail="Pick-ups, returns and anything overdue"
                onPress={() => router.push('/shop/today' as Href)}
              />
              <QuickLink
                title="Your inventory"
                detail={`${itemCount} listed pieces`}
                onPress={() => router.push('/(tabs)/(shop)/inventory' as Href)}
              />
              <QuickLink
                title="Customers"
                detail="Rental history and who owes what"
                onPress={() => router.push('/shop/customers' as Href)}
              />
              <QuickLink
                title="Customer messages"
                detail={
                  unreadMessages > 0
                    ? `${unreadMessages} unread`
                    : 'Read and reply to customers'
                }
                highlight={unreadMessages > 0}
                onPress={() => router.push('/shop/messages' as Href)}
              />
              <QuickLink
                title="Reports"
                detail="Income, profit and your most rented pieces"
                onPress={() => router.push('/shop/reports' as Href)}
              />
              <QuickLink
                title="Sales tracker"
                detail="Every completed rental, line by line"
                onPress={() => router.push('/shop/sales' as Href)}
              />
              <QuickLink
                title="Costs"
                detail="Cleaning, repairs, garments, rent and staff"
                onPress={() => router.push('/shop/costs' as Href)}
              />
            </View>
          ) : undefined
        }
      />
    </Screen>
  );
}

interface QuickLinkProps {
  title: string;
  detail: string;
  /** Draws attention to something waiting, such as unread messages. */
  highlight?: boolean;
  onPress: () => void;
}

function QuickLink({ title, detail, highlight = false, onPress }: QuickLinkProps) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.quickLink}>
      <Text style={styles.quickLinkTitle}>{title}</Text>
      <Text style={[styles.quickLinkDetail, highlight && styles.quickLinkHighlight]}>
        {detail}
      </Text>
      <Ionicons name="arrow-forward" size={19} color={colors.primaryDark} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: 17 },
  list: { flexGrow: 1, paddingTop: 21, paddingBottom: 24 },
  headingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 18,
  },
  eyebrow: { color: colors.primaryDark, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  title: { color: colors.text, fontSize: 27, fontWeight: '800', marginTop: 5 },
  subtitle: { color: colors.muted, fontSize: 13, marginTop: 4 },
  logo: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  statCard: { flex: 1, minWidth: '46%', padding: 13 },
  statWide: { flexBasis: '100%' },
  statIcon: {
    width: 37,
    height: 37,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  statValue: { color: colors.text, fontSize: 21, fontWeight: '800' },
  statLabel: { color: colors.muted, fontSize: 11, marginTop: 3 },
  sectionHeading: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 24,
    marginBottom: 12,
  },
  sectionTitle: { color: colors.text, fontSize: 17, fontWeight: '700' },
  sectionSub: { color: colors.muted, fontSize: 11, marginTop: 4 },
  seeAll: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 2 },
  seeAllText: { color: colors.primaryDark, fontSize: 12, fontWeight: '700' },
  requestCard: { padding: 13, marginBottom: 10 },
  requestTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  requestIcon: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
  },
  requestInfo: { flex: 1, minWidth: 0 },
  customerName: { color: colors.text, fontSize: 13, fontWeight: '700' },
  requestDates: { color: colors.muted, fontSize: 10, marginTop: 4 },
  requestTotal: { color: colors.text, fontSize: 13, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 9, marginTop: 12 },
  actionButton: { flex: 1, minHeight: 44 },
  quickLinks: { gap: 9, marginTop: 7 },
  quickLink: {
    minHeight: 66,
    paddingHorizontal: 15,
    borderRadius: 16,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  quickLinkTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  quickLinkDetail: { color: colors.muted, fontSize: 11, marginLeft: 'auto', marginRight: 7 },
  quickLinkHighlight: { color: colors.primaryDark, fontWeight: '800' },
});
