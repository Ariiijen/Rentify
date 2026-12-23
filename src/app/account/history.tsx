/**
 * The customer's rental history.
 *
 * A table of everything that has been through the shop for this account, in
 * the order it was picked up. "Paid" uses the same sum as the shop's sales
 * tracker, so a customer and an attendant looking at the same rental see the
 * same number.
 */
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { collection, onSnapshot, query, where } from 'firebase/firestore';

import { db } from '../../../firebaseConfig';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { colors, spacing } from '@/constants/rentify-theme';
import { formatDateRange } from '@/domain/dates';
import { formatPeso } from '@/domain/money';
import { bookingIncome } from '@/domain/sales';
import { useAuthUser } from '@/hooks/use-auth-user';
import { BOOKING_STATUS_LABELS } from '@/types';
import type { Booking, BookingStatus } from '@/types';

function statusTone(status: BookingStatus): 'success' | 'warning' | 'danger' | 'info' {
  if (status === 'returned') return 'success';
  if (status === 'cancelled') return 'danger';
  if (status === 'pending') return 'warning';
  return 'info';
}

export default function RentalHistoryScreen() {
  const user = useAuthUser();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    if (!user) return;
    // Sorted on the client so this needs no composite index; one customer's
    // history is a short list.
    return onSnapshot(
      query(collection(db, 'bookings'), where('userId', '==', user.uid)),
      (snapshot) => {
        const rows = snapshot.docs.map((entry) => ({
          id: entry.id,
          ...entry.data(),
        })) as Booking[];
        rows.sort((left, right) => (right.startDate ?? '').localeCompare(left.startDate ?? ''));
        setBookings(rows);
        setLoadError(false);
        setLoading(false);
      },
      (error) => {
        console.error('Could not load the rental history:', error);
        setLoadError(true);
        setLoading(false);
      },
    );
  }, [user, reloadCount]);

  if (loading) return <Loading fullScreen message="Loading your rentals…" />;

  if (loadError) {
    return (
      <ErrorState
        fullScreen
        title="History unavailable"
        message="We could not load your rentals. Check your connection and try again."
        onRetry={() => {
          setLoading(true);
          setLoadError(false);
          setReloadCount((count) => count + 1);
        }}
      />
    );
  }

  if (bookings.length === 0) {
    return (
      <Screen contained>
        <EmptyState
          icon="time-outline"
          title="No rentals yet"
          description="Once you have rented something, it will be listed here with its dates and total."
        />
      </Screen>
    );
  }

  const lifetime = bookings
    .filter((booking) => booking.status === 'returned')
    .reduce((sum, booking) => sum + bookingIncome(booking), 0);

  return (
    <Screen contained>
      <ScrollView contentContainerStyle={styles.page}>
        <Text style={styles.summary}>
          {bookings.length} {bookings.length === 1 ? 'rental' : 'rentals'} · {formatPeso(lifetime)}{' '}
          paid on completed rentals
        </Text>

        <View style={styles.table}>
          <View style={[styles.row, styles.headerRow]}>
            <Text style={[styles.cell, styles.itemCell, styles.headerCell]}>Item</Text>
            <Text style={[styles.cell, styles.dateCell, styles.headerCell]}>Dates</Text>
            <Text style={[styles.cell, styles.amountCell, styles.headerCell]}>Paid</Text>
            <Text style={[styles.cell, styles.statusCell, styles.headerCell]}>Status</Text>
          </View>

          {bookings.map((booking) => {
            const names = (booking.items ?? []).map((line) => line.name).filter(Boolean);
            const status = booking.status ?? 'pending';
            return (
              <View key={booking.id} style={styles.row}>
                <View style={[styles.cell, styles.itemCell]}>
                  <Text style={styles.itemName} numberOfLines={2}>
                    {names.join(', ') || 'Rental item'}
                  </Text>
                  {names.length > 1 ? (
                    <Text style={styles.itemMeta}>{names.length} pieces</Text>
                  ) : null}
                </View>
                <Text style={[styles.cell, styles.dateCell, styles.bodyText]}>
                  {formatDateRange(booking.startDate, booking.endDate)}
                </Text>
                <View style={[styles.cell, styles.amountCell]}>
                  <Text style={styles.amount}>{formatPeso(bookingIncome(booking))}</Text>
                  {booking.lateFee ? (
                    <Text style={styles.feeNote}>incl. {formatPeso(booking.lateFee)} late</Text>
                  ) : null}
                  {booking.damageFee ? (
                    <Text style={styles.feeNote}>incl. {formatPeso(booking.damageFee)} damage</Text>
                  ) : null}
                </View>
                <View style={[styles.cell, styles.statusCell]}>
                  <Badge
                    label={BOOKING_STATUS_LABELS[status] ?? status}
                    tone={statusTone(status)}
                  />
                </View>
              </View>
            );
          })}
        </View>

        <Text style={styles.footnote}>
          Deposits are not included: they are returned to you when the piece comes back in good
          condition.
        </Text>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  summary: { color: colors.muted, fontSize: 12 },
  table: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.hairlineSoft,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairlineSoft,
  },
  headerRow: { backgroundColor: colors.background },
  cell: { minWidth: 0 },
  headerCell: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  itemCell: { flex: 2.2, gap: 2 },
  dateCell: { flex: 2 },
  amountCell: { flex: 1.4, alignItems: 'flex-end', gap: 2 },
  statusCell: { flex: 1.3, alignItems: 'flex-end' },
  itemName: { color: colors.text, fontSize: 12, fontWeight: '700', lineHeight: 17 },
  itemMeta: { color: colors.muted, fontSize: 10 },
  bodyText: { color: colors.text, fontSize: 12, lineHeight: 17 },
  amount: { color: colors.text, fontSize: 12, fontWeight: '800' },
  feeNote: { color: colors.muted, fontSize: 9, textAlign: 'right' },
  footnote: { color: colors.muted, fontSize: 11, lineHeight: 16 },
});
