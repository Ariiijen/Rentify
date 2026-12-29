import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { collection, onSnapshot, query, where } from 'firebase/firestore';

import { db } from '../../../../firebaseConfig';
import { notify } from '@/components/ui/alert-host';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { colors, radius, spacing, stageColors } from '@/constants/rentify-theme';
import { nextPickupAfter } from '@/domain/availability';
import { advanceStage, InvalidBookingError } from '@/domain/bookings';
import { formatDateRange } from '@/domain/dates';
import { formatPeso } from '@/domain/money';
import {
  BOARD_COLUMNS,
  BOARD_COLUMN_LABELS,
  columnForBooking,
  describeAtRisk,
  isAtRisk,
  isInGracePeriod,
  nextStageLabel,
  stageForBooking,
} from '@/domain/rules';
import type { BoardColumn } from '@/domain/rules';
import { useAuthUser } from '@/hooks/use-auth-user';
import { useBreakpoint } from '@/hooks/use-breakpoint';
import type { Booking } from '@/types';

function itemNames(booking: Booking) {
  if (booking.items?.length) return booking.items.map((item) => item.name).join(', ');
  return booking.itemId ? 'Rental item' : 'Booking request';
}

export default function ShopStatusBoardScreen() {
  const user = useAuthUser();
  const { isDesktop } = useBreakpoint();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [column, setColumn] = useState<BoardColumn>('pending');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [advancing, setAdvancing] = useState<string | null>(null);
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      query(collection(db, 'bookings'), where('shopId', '==', user.uid)),
      (snapshot) => {
        const next = snapshot.docs.map((entry) => ({
          id: entry.id,
          ...entry.data(),
        })) as Booking[];
        next.sort((left, right) => (left.startDate ?? '').localeCompare(right.startDate ?? ''));
        setBookings(next);
        setLoading(false);
        setLoadError(false);
      },
      (error) => {
        console.error('Could not load the status board:', error);
        setLoading(false);
        setLoadError(true);
      },
    );
  }, [user, reloadCount]);

  const byColumn = useMemo(() => {
    const grouped = new Map<BoardColumn, Booking[]>(
      BOARD_COLUMNS.map((value) => [value, [] as Booking[]]),
    );
    bookings.forEach((booking) => {
      const target = columnForBooking(booking);
      if (target) grouped.get(target)?.push(booking);
    });
    return grouped;
  }, [bookings]);

  const moveNext = async (booking: Booking) => {
    // Hand-over and return need the piece checklist, so those two steps open
    // the pick-up and return screen instead of moving the card blindly.
    const current = stageForBooking(booking);
    if (current === 'reserved' || current === 'out') {
      router.push(`/shop/handover/${booking.id}` as Href);
      return;
    }

    setAdvancing(booking.id);
    try {
      const moved = await advanceStage(booking);
      if (moved === 'ready') {
        notify(
          'Back on the shelf',
          'This item is Ready. Its remaining cleaning days have been released, so it can be booked again.',
        );
      }
    } catch (error) {
      if (error instanceof InvalidBookingError) {
        notify('Cannot move this card', error.message);
        return;
      }
      console.error('Could not move the booking to the next stage:', error);
      notify('Not updated', 'We could not move this booking. Please try again.');
    } finally {
      setAdvancing(null);
    }
  };

  const renderCard = (booking: Booking) => {
    const home = columnForBooking(booking) ?? 'reserved';
    const label = home === 'pending' ? null : nextStageLabel(stageForBooking(booking));
    const firstItemId = booking.items?.[0]?.itemId ?? booking.itemId ?? '';
    const nextPickup = nextPickupAfter(bookings, firstItemId, booking.endDate, booking.id);
    const atRisk = isAtRisk(booking, nextPickup);
    const inGrace = isInGracePeriod(booking);

    return (
      <Card key={booking.id} style={styles.card}>
        {/* A stripe in the column's own colour, so a card stays readable once
            it has been dragged out of context onto a phone's single list. */}
        <View style={[styles.stripe, { backgroundColor: stageColors[home].fill }]} />
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push(`/shop/booking-details/${booking.id}` as Href)}
        >
          <View style={styles.cardHeader}>
            <Text style={styles.customer} numberOfLines={1}>
              {booking.customerName || 'Customer'}
            </Text>
            {booking.source === 'walkin' ? <Badge label="Walk-in" tone="info" /> : null}
          </View>
          <Text style={styles.itemName} numberOfLines={2}>
            {itemNames(booking)}
          </Text>
          <Text style={styles.dates}>{formatDateRange(booking.startDate, booking.endDate)}</Text>
          <View style={styles.moneyRow}>
            <Text style={styles.total}>{formatPeso(booking.total ?? 0)}</Text>
            {booking.lateFee ? (
              <Badge label={`Late ${formatPeso(booking.lateFee)}`} tone="danger" />
            ) : inGrace ? (
              <Badge label="In grace period" tone="warning" />
            ) : null}
          </View>
        </Pressable>

        {atRisk && nextPickup ? (
          <View style={styles.riskBanner}>
            <Ionicons name="warning-outline" size={15} color={colors.warning} />
            <Text style={styles.riskText}>
              At risk. {describeAtRisk(booking, nextPickup)}
            </Text>
          </View>
        ) : null}

        {home === 'pending' ? (
          <Button
            title="Review request"
            variant="secondary"
            onPress={() => router.push(`/shop/booking-details/${booking.id}` as Href)}
            style={styles.advance}
          />
        ) : label ? (
          <Button
            title={label}
            variant="secondary"
            loading={advancing === booking.id}
            onPress={() => void moveNext(booking)}
            style={styles.advance}
          />
        ) : (
          <Text style={styles.readyNote}>Back on the shelf.</Text>
        )}
      </Card>
    );
  };

  if (loading) {
    return (
      <Screen edges={['left', 'right']} style={styles.screen}>
        <Loading fullScreen message="Loading the status board…" />
      </Screen>
    );
  }

  if (loadError) {
    return (
      <Screen edges={['left', 'right']} style={styles.screen}>
        <ErrorState
          fullScreen
          title="Board unavailable"
          message="We could not load your bookings. Check your connection and try again."
          onRetry={() => {
            setLoading(true);
            setLoadError(false);
            setReloadCount((count) => count + 1);
          }}
        />
      </Screen>
    );
  }

  const header = (
    <View>
      <Text style={styles.eyebrow}>RENTAL ACTIVITY</Text>
      <Text style={styles.title}>Status board</Text>
      <Text style={styles.subtitle}>
        Every rental from request to shelf, moved along as it is handed over, returned and cleaned.
      </Text>

      <View style={styles.legend}>
        {BOARD_COLUMNS.map((value) => (
          <View key={value} style={styles.legendItem}>
            <View style={[styles.swatch, { backgroundColor: stageColors[value].fill }]} />
            <Text style={styles.legendText}>{BOARD_COLUMN_LABELS[value]}</Text>
          </View>
        ))}
      </View>

      <View style={styles.actions}>
        <Button
          title="Walk-in booking"
          icon="add"
          onPress={() => router.push('/shop/walk-in' as Href)}
          style={styles.actionButton}
        />
        <Button
          title="Calendar"
          icon="calendar-outline"
          variant="secondary"
          onPress={() => router.push('/shop/calendar' as Href)}
          style={styles.actionButton}
        />
      </View>
    </View>
  );

  // Desktop shows every column at once; phones show one at a time. Six columns
  // are too many to share a wide screen, so they scroll sideways at a width
  // that keeps a card readable.
  if (isDesktop) {
    return (
      <Screen edges={['left', 'right']} style={styles.screen}>
        <ScrollView contentContainerStyle={styles.page}>
          {header}
          <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.columns}>
            {BOARD_COLUMNS.map((value) => {
              const cards = byColumn.get(value) ?? [];
              return (
                <View key={value} style={styles.column}>
                  <View
                    style={[
                      styles.columnHeader,
                      { borderBottomColor: stageColors[value].fill },
                    ]}
                  >
                    <View style={[styles.swatch, { backgroundColor: stageColors[value].fill }]} />
                    <Text style={styles.columnTitle}>{BOARD_COLUMN_LABELS[value]}</Text>
                    <Text style={styles.columnCount}>{cards.length}</Text>
                  </View>
                  {cards.length === 0 ? (
                    <Text style={styles.columnEmpty}>Nothing here</Text>
                  ) : (
                    cards.map(renderCard)
                  )}
                </View>
              );
            })}
          </ScrollView>
        </ScrollView>
      </Screen>
    );
  }

  const visible = byColumn.get(column) ?? [];

  return (
    <Screen edges={['left', 'right']} style={styles.screen}>
      <ScrollView contentContainerStyle={styles.page}>
        {header}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.stageTabs}
        >
          {BOARD_COLUMNS.map((value) => {
            const selected = value === column;
            const count = (byColumn.get(value) ?? []).length;
            return (
              <Pressable
                key={value}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setColumn(value)}
                style={[
                  styles.stageTab,
                  selected && {
                    backgroundColor: stageColors[value].fill,
                    borderColor: stageColors[value].fill,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.stageTabText,
                    selected && { color: stageColors[value].text },
                  ]}
                >
                  {BOARD_COLUMN_LABELS[value]}
                </Text>
                <Text
                  style={[
                    styles.stageTabCount,
                    selected && { color: stageColors[value].text },
                  ]}
                >
                  {count}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {visible.length === 0 ? (
          <EmptyState
            icon="calendar-clear-outline"
            title={`Nothing in ${BOARD_COLUMN_LABELS[column]}`}
            description="Bookings appear here as staff move them along."
          />
        ) : (
          visible.map(renderCard)
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: 17 },
  page: { paddingTop: spacing.xl, paddingBottom: spacing.xxl },
  eyebrow: { color: colors.primaryDark, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  title: { color: colors.text, fontSize: 27, fontWeight: '800', marginTop: 5 },
  subtitle: { color: colors.muted, fontSize: 13, marginTop: 4, lineHeight: 19 },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.md,
    marginTop: spacing.lg,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendText: { color: colors.muted, fontSize: 11, fontWeight: '700' },
  swatch: { width: 11, height: 11, borderRadius: radius.sharp },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
  actionButton: { flex: 1 },
  stageTabs: { flexDirection: 'row', gap: spacing.sm, paddingVertical: spacing.lg },
  stageTab: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  stageTabText: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  stageTabCount: { color: colors.muted, fontSize: 11 },
  columns: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.xl },
  column: { width: 240 },
  columnHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingBottom: spacing.sm,
    marginBottom: spacing.sm,
    borderBottomWidth: 2,
  },
  columnTitle: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '800' },
  columnCount: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  columnEmpty: { color: colors.muted, fontSize: 11, paddingVertical: spacing.md },
  card: {
    padding: spacing.md,
    paddingTop: spacing.md + 4,
    marginBottom: spacing.md,
    gap: spacing.sm,
    overflow: 'hidden',
  },
  stripe: { position: 'absolute', top: 0, left: 0, right: 0, height: 4 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  customer: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '700' },
  itemName: { color: colors.muted, fontSize: 12, marginTop: 4, lineHeight: 17 },
  dates: { color: colors.text, fontSize: 12, marginTop: 6, fontWeight: '600' },
  moneyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginTop: 6,
  },
  total: { color: colors.text, fontSize: 14, fontWeight: '800' },
  riskBanner: {
    flexDirection: 'row',
    gap: 6,
    alignItems: 'flex-start',
    backgroundColor: '#FDF1DC',
    borderRadius: radius.sharp,
    padding: spacing.sm,
  },
  riskText: { flex: 1, color: colors.warning, fontSize: 11, lineHeight: 16, fontWeight: '600' },
  advance: { minHeight: 42 },
  readyNote: { color: colors.success, fontSize: 11, fontWeight: '700' },
});
