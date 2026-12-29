/**
 * The shop's shared booking calendar: one row per item, one column per day.
 *
 * Reading down a column answers "what is happening today"; reading across a
 * row answers "when is this piece free", which is the question staff actually
 * have when someone is standing at the counter. Tapping a free cell starts a
 * walk-in for that piece on that day, so the answer and the action are on the
 * same screen.
 *
 * Every booking is one record, so walk-ins and online reservations share the
 * grid for whoever is on shift.
 */
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { collection, onSnapshot, query, where } from 'firebase/firestore';

import { db } from '../../../firebaseConfig';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { WalkInForm } from '@/components/walk-in-form';
import { colors, radius, spacing, stageColors } from '@/constants/rentify-theme';
import type { StageColorKey } from '@/constants/rentify-theme';
import { bookingCoversItem, calendarTone } from '@/domain/availability';
import type { CalendarTone } from '@/domain/availability';
import {
  addMonths,
  daysInMonth,
  formatDisplayDate,
  formatMonthLabel,
  startOfMonth,
  todayKey,
  weekdayIndex,
} from '@/domain/dates';
import { useAuthUser } from '@/hooks/use-auth-user';
import { useShopItems } from '@/hooks/use-shop-items';
import { useTypeRules } from '@/hooks/use-type-rules';
import type { Booking } from '@/types';

const WEEKDAY_INITIALS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/** Cell geometry. Narrow enough that a 31-day month is two swipes wide. */
const CELL_WIDTH = 30;
const ROW_HEIGHT = 36;
const NAME_WIDTH = 132;

const TONE_LABELS: Record<CalendarTone, string> = {
  pending: 'Pending',
  reserved: 'Reserved',
  out: 'Out',
  returned: 'Returned',
  grace: 'Return window',
  cleaning: 'Cleaning',
  late: 'Late',
};

const LEGEND: CalendarTone[] = [
  'pending',
  'reserved',
  'out',
  'grace',
  'returned',
  'cleaning',
  'late',
];

export default function ShopCalendarScreen() {
  const user = useAuthUser();
  const today = todayKey();
  const { items, loading: itemsLoading, error: itemsError, retry } = useShopItems();
  const { rules: typeRules, loading: rulesLoading } = useTypeRules();

  const [month, setMonth] = useState(() => startOfMonth(today));
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  /** The free cell staff tapped, which seeds the walk-in form below. */
  const [picked, setPicked] = useState<{ itemId: string; date: string } | null>(null);

  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      query(collection(db, 'bookings'), where('shopId', '==', user.uid)),
      (snapshot) => {
        setBookings(
          snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() }) as Booking),
        );
        setLoading(false);
        setLoadError(false);
      },
      (error) => {
        console.error('Could not load the booking calendar:', error);
        setLoading(false);
        setLoadError(true);
      },
    );
  }, [user, reloadCount]);

  const days = useMemo(() => {
    const total = daysInMonth(month);
    return Array.from(
      { length: total },
      (_, index) => `${month.slice(0, 7)}-${String(index + 1).padStart(2, '0')}`,
    );
  }, [month]);

  const activeBookings = useMemo(
    () => bookings.filter((booking) => booking.status !== 'cancelled'),
    [bookings],
  );

  /**
   * One lookup of `itemId -> date -> booking` for the whole month, built once
   * instead of scanning every booking inside every cell.
   */
  const grid = useMemo(() => {
    const map = new Map<string, Map<string, { booking: Booking; tone: CalendarTone }>>();
    items.forEach((item) => map.set(item.id, new Map()));

    activeBookings.forEach((booking) => {
      items.forEach((item) => {
        if (!bookingCoversItem(booking, item.id)) return;
        const row = map.get(item.id);
        if (!row) return;
        days.forEach((date) => {
          const tone = calendarTone(booking, date, today);
          if (tone) row.set(date, { booking, tone });
        });
      });
    });

    return map;
  }, [items, activeBookings, days, today]);

  const monthLoad = useMemo(() => {
    let occupied = 0;
    grid.forEach((row) => {
      days.forEach((date) => {
        if (row.has(date)) occupied += 1;
      });
    });
    const capacity = items.length * days.length;
    return capacity === 0 ? 0 : Math.round((occupied / capacity) * 100);
  }, [grid, days, items.length]);

  if (loading || itemsLoading || rulesLoading) {
    return <Loading fullScreen message="Loading the calendar…" />;
  }

  if (loadError || itemsError) {
    return (
      <ErrorState
        fullScreen
        title="Calendar unavailable"
        message="We could not load the shop's bookings. Check your connection and try again."
        onRetry={() => {
          setLoading(true);
          setLoadError(false);
          setReloadCount((count) => count + 1);
          retry();
        }}
      />
    );
  }

  const pickedItem = picked ? items.find((item) => item.id === picked.itemId) : null;

  return (
    <Screen contained edges={['left', 'right']}>
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <View style={styles.monthBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous month"
            onPress={() => setMonth(addMonths(month, -1))}
            style={styles.monthButton}
          >
            <Ionicons name="chevron-back" size={18} color={colors.text} />
          </Pressable>
          <View style={styles.monthText}>
            <Text style={styles.monthLabel}>{formatMonthLabel(month)}</Text>
            <Text style={styles.monthSub}>
              {items.length} {items.length === 1 ? 'piece' : 'pieces'} · {monthLoad}% booked
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next month"
            onPress={() => setMonth(addMonths(month, 1))}
            style={styles.monthButton}
          >
            <Ionicons name="chevron-forward" size={18} color={colors.text} />
          </Pressable>
        </View>

        <View style={styles.legend}>
          {LEGEND.map((tone) => (
            <View key={tone} style={styles.legendItem}>
              <View style={[styles.swatch, { backgroundColor: stageColors[tone].fill }]} />
              <Text style={styles.legendLabel}>{TONE_LABELS[tone]}</Text>
            </View>
          ))}
        </View>

        {items.length === 0 ? (
          <EmptyState
            icon="shirt-outline"
            title="No pieces to show"
            description="Add an item to the catalog and it will get a row here."
          />
        ) : (
          <Card style={styles.gridCard}>
            <View style={styles.gridRow}>
              {/* The item column stays put while the days scroll under it. */}
              <View style={styles.nameColumn}>
                <View style={[styles.nameCell, styles.headCell]}>
                  <Text style={styles.headText}>Piece</Text>
                </View>
                {items.map((item) => (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    onPress={() => router.push(`/item/${item.id}` as Href)}
                    style={styles.nameCell}
                  >
                    <Text style={styles.itemName} numberOfLines={2}>
                      {item.name}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <ScrollView horizontal showsHorizontalScrollIndicator>
                <View>
                  <View style={styles.dayHeaderRow}>
                    {days.map((date) => {
                      const isToday = date === today;
                      return (
                        <View
                          key={date}
                          style={[styles.dayHead, isToday && styles.dayHeadToday]}
                        >
                          <Text style={styles.dayHeadWeekday}>
                            {WEEKDAY_INITIALS[weekdayIndex(date)]}
                          </Text>
                          <Text style={[styles.dayHeadNum, isToday && styles.dayHeadNumToday]}>
                            {Number(date.slice(8))}
                          </Text>
                        </View>
                      );
                    })}
                  </View>

                  {items.map((item) => {
                    const row = grid.get(item.id);
                    return (
                      <View key={item.id} style={styles.cellRow}>
                        {days.map((date) => {
                          const entry = row?.get(date);
                          const isPicked =
                            picked?.itemId === item.id && picked.date === date;

                          if (entry) {
                            const tone = stageColors[entry.tone as StageColorKey];
                            return (
                              <Pressable
                                key={date}
                                accessibilityRole="button"
                                accessibilityLabel={`${item.name}, ${formatDisplayDate(date)}, ${TONE_LABELS[entry.tone]}`}
                                onPress={() =>
                                  router.push(
                                    `/shop/booking-details/${entry.booking.id}` as Href,
                                  )
                                }
                                style={[styles.cell, { backgroundColor: tone.fill }]}
                              />
                            );
                          }

                          return (
                            <Pressable
                              key={date}
                              accessibilityRole="button"
                              accessibilityLabel={`${item.name} is free on ${formatDisplayDate(date)}. Start a walk-in.`}
                              onPress={() => setPicked({ itemId: item.id, date })}
                              style={[
                                styles.cell,
                                styles.cellFree,
                                date === today && styles.cellToday,
                                isPicked && styles.cellPicked,
                              ]}
                            />
                          );
                        })}
                      </View>
                    );
                  })}
                </View>
              </ScrollView>
            </View>
          </Card>
        )}

        <View style={styles.walkIn}>
          <Text style={styles.walkInTitle}>Walk-in booking</Text>
          <Text style={styles.walkInSub}>
            {pickedItem && picked
              ? `${pickedItem.name}, starting ${formatDisplayDate(picked.date)}. Tap another free square to change it.`
              : 'Tap any free square above to start one, or fill this in directly.'}
          </Text>
          <WalkInForm
            // Remounting on a new pick is what seeds the form with that cell,
            // which keeps the form's own state simple and uncoupled.
            key={picked ? `${picked.itemId}-${picked.date}` : 'blank'}
            items={items}
            typeRules={typeRules}
            initialItemId={picked?.itemId ?? null}
            initialStartDate={picked?.date ?? today}
            onCreated={(bookingId) => router.push(`/shop/booking-details/${bookingId}` as Href)}
          />
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.lg },
  monthBar: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  monthText: { flex: 1, alignItems: 'center', gap: 2 },
  monthButton: {
    width: 42,
    height: 42,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  monthLabel: { color: colors.text, fontSize: 17, fontWeight: '800' },
  monthSub: { color: colors.muted, fontSize: 11, fontWeight: '600' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendLabel: { color: colors.muted, fontSize: 11, fontWeight: '600' },
  swatch: { width: 11, height: 11, borderRadius: radius.sharp },
  gridCard: { padding: spacing.sm },
  gridRow: { flexDirection: 'row' },
  nameColumn: {
    width: NAME_WIDTH,
    borderRightWidth: 1,
    borderRightColor: colors.hairlineSoft,
  },
  nameCell: {
    height: ROW_HEIGHT,
    justifyContent: 'center',
    paddingRight: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairlineSoft,
  },
  headCell: { borderBottomWidth: 2, borderBottomColor: colors.border },
  headText: { color: colors.muted, fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  itemName: { color: colors.text, fontSize: 11, fontWeight: '700', lineHeight: 14 },
  dayHeaderRow: {
    flexDirection: 'row',
    height: ROW_HEIGHT,
    borderBottomWidth: 2,
    borderBottomColor: colors.border,
  },
  dayHead: { width: CELL_WIDTH, alignItems: 'center', justifyContent: 'center' },
  dayHeadToday: { backgroundColor: colors.lavender },
  dayHeadWeekday: { color: colors.muted, fontSize: 8, fontWeight: '700' },
  dayHeadNum: { color: colors.text, fontSize: 11, fontWeight: '700' },
  dayHeadNumToday: { color: colors.primaryDark, fontWeight: '800' },
  cellRow: {
    flexDirection: 'row',
    height: ROW_HEIGHT,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairlineSoft,
  },
  cell: { width: CELL_WIDTH, height: ROW_HEIGHT - 1 },
  cellFree: { borderRightWidth: 1, borderRightColor: colors.hairlineSoft },
  cellToday: { backgroundColor: colors.background },
  cellPicked: { backgroundColor: colors.primary },
  walkIn: { gap: spacing.sm, marginTop: spacing.md },
  walkInTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  walkInSub: { color: colors.muted, fontSize: 12, lineHeight: 18 },
});
