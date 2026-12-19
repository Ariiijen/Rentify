/**
 * The day sheet: what has to happen at the counter today.
 *
 * Nothing here is new data. It is the same bookings the status board shows,
 * grouped by what today demands of them, so whoever opens the shop can work
 * down one list instead of reading a board and doing the dates in their head.
 *
 * The reminder sends a real notification to the customer rather than
 * simulating one. Rentify has no server, so it is written by this screen the
 * same way every other notification is.
 */
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { Href } from 'expo-router';

import { notify } from '@/components/ui/alert-host';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { Stat, StatRow } from '@/components/ui/Stat';
import { colors, radius, spacing, stageColors } from '@/constants/rentify-theme';
import { formatDateRange, formatDisplayDate, todayKey } from '@/domain/dates';
import { formatPeso } from '@/domain/money';
import {
  RETURN_GRACE_DAYS,
  calcLateFee,
  daysLate,
  graceDaysLeft,
  returnDeadline,
  stageForBooking,
} from '@/domain/rules';
import { useShopBookings } from '@/hooks/use-shop-bookings';
import { notifyCustomer } from '@/lib/notifications';
import type { Booking } from '@/types';

type GroupId = 'overdue' | 'dueToday' | 'grace' | 'pickups' | 'outstanding';

interface Group {
  id: GroupId;
  title: string;
  blurb: string;
  tone: keyof typeof stageColors;
  bookings: Booking[];
}

function itemNames(booking: Booking): string {
  if (booking.items?.length) return booking.items.map((line) => line.name).join(', ');
  return 'Rental item';
}

/** Rentals still with a customer, which are the ones today can act on. */
function isOut(booking: Booking): boolean {
  if (booking.status === 'cancelled' || booking.status === 'returned') return false;
  return booking.status !== 'pending';
}

export default function ShopTodayScreen() {
  const today = todayKey();
  const { bookings, loading, error, retry } = useShopBookings();
  const [reminding, setReminding] = useState<string | null>(null);

  const groups = useMemo<Group[]>(() => {
    const live = bookings.filter(isOut);

    const overdue: Booking[] = [];
    const grace: Booking[] = [];
    const dueToday: Booking[] = [];
    const pickups: Booking[] = [];

    live.forEach((booking) => {
      const stage = stageForBooking(booking);
      if (stage === 'reserved' && booking.startDate <= today) {
        pickups.push(booking);
        return;
      }
      if (stage !== 'out') return;

      if (booking.endDate === today) {
        dueToday.push(booking);
      } else if (booking.endDate < today) {
        const late = daysLate(booking.endDate, today, booking.graceDays ?? RETURN_GRACE_DAYS);
        if (late > 0) overdue.push(booking);
        else grace.push(booking);
      }
    });

    const outstanding = bookings.filter(
      (booking) =>
        booking.status === 'returned' &&
        (booking.lateFee ?? 0) + (booking.damageFee ?? 0) > (booking.deposit ?? 0),
    );

    return [
      {
        id: 'overdue',
        title: 'Overdue',
        blurb: 'Past the free return window. A late fee is running.',
        tone: 'late',
        bookings: overdue,
      },
      {
        id: 'dueToday',
        title: 'Due back today',
        blurb: 'Expected at the counter before closing.',
        tone: 'out',
        bookings: dueToday,
      },
      {
        id: 'grace',
        title: 'In the return window',
        blurb: `Past the return date but still free, for up to ${RETURN_GRACE_DAYS} days.`,
        tone: 'grace',
        bookings: grace,
      },
      {
        id: 'pickups',
        title: 'Waiting to be collected',
        blurb: 'Reserved and due to go out.',
        tone: 'reserved',
        bookings: pickups,
      },
      {
        id: 'outstanding',
        title: 'Charges above the deposit',
        blurb: 'Returned, but the fees came to more than the deposit held.',
        tone: 'pending',
        bookings: outstanding,
      },
    ];
  }, [bookings, today]);

  const sendReminder = async (booking: Booking, group: GroupId) => {
    setReminding(booking.id);
    const deadline = returnDeadline(booking.endDate, booking.graceDays ?? RETURN_GRACE_DAYS);

    const body =
      group === 'pickups'
        ? `Your rental is ready to collect. We have it reserved from ${formatDisplayDate(booking.startDate)}.`
        : group === 'overdue'
          ? `Your return was due on ${formatDisplayDate(booking.endDate)} and the free window ended on ${formatDisplayDate(deadline)}. A late fee is now running.`
          : `Please bring your rental back. The free return window runs to ${formatDisplayDate(deadline)}.`;

    try {
      await notifyCustomer({
        userId: booking.userId,
        type: group === 'pickups' ? 'readyForPickup' : 'bookingConfirmed',
        title: group === 'pickups' ? 'Ready to collect' : 'A reminder about your rental',
        body,
        href: '/(tabs)/(customer)/bookings',
      });
      notify('Reminder sent', `${booking.customerName || 'The customer'} has been notified.`);
    } finally {
      setReminding(null);
    }
  };

  if (loading) return <Loading fullScreen message="Loading today…" />;

  if (error) {
    return (
      <ErrorState
        fullScreen
        title="Today unavailable"
        message="We could not load your bookings. Check your connection and try again."
        onRetry={retry}
      />
    );
  }

  const counts = Object.fromEntries(
    groups.map((group) => [group.id, group.bookings.length]),
  ) as Record<GroupId, number>;
  const nothingToDo = groups.every((group) => group.bookings.length === 0);

  return (
    <Screen contained>
      <ScrollView contentContainerStyle={styles.page}>
        <View>
          <Text style={styles.title}>{formatDisplayDate(today)}</Text>
          <Text style={styles.subtitle}>Everything the counter has to deal with today.</Text>
        </View>

        <StatRow>
          <Stat
            label="Overdue"
            value={String(counts.overdue)}
            tone={counts.overdue > 0 ? 'danger' : 'default'}
          />
          <Stat label="Due back today" value={String(counts.dueToday)} />
          <Stat label="In the return window" value={String(counts.grace)} />
          <Stat label="To collect" value={String(counts.pickups)} />
        </StatRow>

        {nothingToDo ? (
          <EmptyState
            icon="sunny-outline"
            title="Nothing outstanding"
            description="No pick-ups, no returns due and nothing overdue."
          />
        ) : null}

        {groups.map((group) => {
          if (group.bookings.length === 0) return null;
          return (
            <View key={group.id} style={styles.group}>
              <View style={styles.groupHead}>
                <View style={[styles.swatch, { backgroundColor: stageColors[group.tone].fill }]} />
                <View style={styles.groupText}>
                  <Text style={styles.groupTitle}>
                    {group.title} ({group.bookings.length})
                  </Text>
                  <Text style={styles.groupBlurb}>{group.blurb}</Text>
                </View>
              </View>

              {group.bookings.map((booking) => {
                const grace = booking.graceDays ?? RETURN_GRACE_DAYS;
                const late = daysLate(booking.endDate, today, grace);
                const runningFee = calcLateFee(
                  booking.endDate,
                  today,
                  booking.lateFeePerDay ?? 0,
                  grace,
                );
                const owed =
                  (booking.lateFee ?? 0) + (booking.damageFee ?? 0) - (booking.deposit ?? 0);

                return (
                  <Card key={booking.id} style={styles.row}>
                    <View style={styles.rowTop}>
                      <Text style={styles.customer} numberOfLines={1}>
                        {booking.customerName || 'Customer'}
                      </Text>
                      {group.id === 'overdue' ? (
                        <Badge
                          label={`${late} ${late === 1 ? 'day' : 'days'} late · ${formatPeso(runningFee)}`}
                          tone="danger"
                        />
                      ) : group.id === 'grace' ? (
                        <Badge
                          label={`${graceDaysLeft(booking.endDate, today, grace)} free days left`}
                          tone="warning"
                        />
                      ) : group.id === 'outstanding' ? (
                        <Badge label={`Owes ${formatPeso(owed)}`} tone="danger" />
                      ) : null}
                    </View>
                    <Text style={styles.item} numberOfLines={1}>
                      {itemNames(booking)}
                    </Text>
                    <Text style={styles.dates}>
                      {formatDateRange(booking.startDate, booking.endDate)}
                    </Text>

                    <View style={styles.actions}>
                      <Button
                        title="Open"
                        variant="secondary"
                        onPress={() =>
                          router.push(`/shop/booking-details/${booking.id}` as Href)
                        }
                        style={styles.action}
                      />
                      {group.id === 'pickups' || group.id === 'overdue' || group.id === 'grace' ? (
                        <>
                          <Button
                            title="Counter"
                            variant="secondary"
                            onPress={() => router.push(`/shop/handover/${booking.id}` as Href)}
                            style={styles.action}
                          />
                          <Button
                            title="Remind"
                            loading={reminding === booking.id}
                            onPress={() => void sendReminder(booking, group.id)}
                            style={styles.action}
                          />
                        </>
                      ) : null}
                    </View>
                  </Card>
                );
              })}
            </View>
          );
        })}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.lg },
  title: { color: colors.text, fontSize: 21, fontWeight: '800' },
  subtitle: { color: colors.muted, fontSize: 12, marginTop: 3 },
  group: { gap: spacing.sm },
  groupHead: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  swatch: { width: 11, height: 11, borderRadius: radius.sharp, marginTop: 4 },
  groupText: { flex: 1, minWidth: 0, gap: 2 },
  groupTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  groupBlurb: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  row: { padding: spacing.md, gap: 4 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  customer: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '700' },
  item: { color: colors.muted, fontSize: 12 },
  dates: { color: colors.text, fontSize: 12, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  action: { flex: 1, minHeight: 40 },
});
