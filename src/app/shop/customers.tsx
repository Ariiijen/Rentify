/**
 * The shop's customers, as the counter knows them.
 *
 * Built from bookings rather than from the users collection, because what
 * staff want is "who has rented from us and what happened" — a customer with
 * no bookings is not yet a customer of this shop. Account administration
 * stays with the admin; this is the counter's view.
 */
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { Stat, StatRow } from '@/components/ui/Stat';
import { TextField } from '@/components/ui/TextField';
import { colors, radius, spacing, stageColors } from '@/constants/rentify-theme';
import { formatDateRange } from '@/domain/dates';
import { formatPeso } from '@/domain/money';
import { BOARD_COLUMN_LABELS, columnForBooking } from '@/domain/rules';
import { bookingIncome, isCountedAsIncome } from '@/domain/sales';
import { useShopBookings } from '@/hooks/use-shop-bookings';
import type { Booking } from '@/types';

interface CustomerRow {
  userId: string;
  name: string;
  phone: string;
  bookings: Booking[];
  rentals: number;
  spent: number;
  /** Fees that came to more than the deposit held, so the customer still owes. */
  owed: number;
  lastRental: string;
}

function itemNames(booking: Booking): string {
  if (booking.items?.length) return booking.items.map((line) => line.name).join(', ');
  return 'Rental item';
}

export default function ShopCustomersScreen() {
  const { bookings, loading, error, retry } = useShopBookings();
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);

  const customers = useMemo<CustomerRow[]>(() => {
    const rows = new Map<string, CustomerRow>();

    bookings.forEach((booking) => {
      if (booking.status === 'cancelled') return;
      const key = booking.userId || booking.id;
      const row =
        rows.get(key) ??
        ({
          userId: key,
          name: booking.customerName || 'Customer',
          phone: booking.customerPhone || '',
          bookings: [],
          rentals: 0,
          spent: 0,
          owed: 0,
          lastRental: '',
        } satisfies CustomerRow);

      row.bookings.push(booking);
      if (booking.customerName) row.name = booking.customerName;
      if (booking.customerPhone) row.phone = booking.customerPhone;
      if (isCountedAsIncome(booking)) {
        row.rentals += 1;
        row.spent += bookingIncome(booking);
        const shortfall =
          (booking.lateFee ?? 0) + (booking.damageFee ?? 0) - (booking.deposit ?? 0);
        if (shortfall > 0) row.owed += shortfall;
      }
      if (booking.startDate > row.lastRental) row.lastRental = booking.startDate;

      rows.set(key, row);
    });

    return Array.from(rows.values())
      .map((row) => ({
        ...row,
        bookings: [...row.bookings].sort((left, right) =>
          (right.startDate ?? '').localeCompare(left.startDate ?? ''),
        ),
      }))
      .sort((left, right) => right.lastRental.localeCompare(left.lastRental));
  }, [bookings]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return customers;
    return customers.filter(
      (row) =>
        row.name.toLowerCase().includes(needle) || row.phone.toLowerCase().includes(needle),
    );
  }, [customers, search]);

  const owing = customers.filter((row) => row.owed > 0).length;

  if (loading) return <Loading fullScreen message="Loading customers…" />;

  if (error) {
    return (
      <ErrorState
        fullScreen
        title="Customers unavailable"
        message="We could not load your bookings. Check your connection and try again."
        onRetry={retry}
      />
    );
  }

  return (
    <Screen contained>
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <View>
          <Text style={styles.title}>Customers</Text>
          <Text style={styles.subtitle}>Everyone who has booked with the shop.</Text>
        </View>

        <StatRow>
          <Stat label="Customers" value={String(customers.length)} />
          <Stat
            label="Owing money"
            value={String(owing)}
            tone={owing > 0 ? 'danger' : 'default'}
          />
        </StatRow>

        <TextField
          label="Search"
          value={search}
          onChangeText={setSearch}
          placeholder="Name or contact number"
        />

        {visible.length === 0 ? (
          <EmptyState
            icon="people-outline"
            title={search ? 'No match' : 'No customers yet'}
            description={
              search
                ? 'No customer matches that name or number.'
                : 'Customers appear here once they have booked.'
            }
          />
        ) : (
          visible.map((row) => {
            const open = openId === row.userId;
            return (
              <Card key={row.userId} style={styles.card}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: open }}
                  onPress={() => setOpenId(open ? null : row.userId)}
                  style={styles.header}
                >
                  <View style={styles.headerText}>
                    <Text style={styles.name} numberOfLines={1}>
                      {row.name}
                    </Text>
                    <Text style={styles.meta}>
                      {row.phone ? `${row.phone} · ` : ''}
                      {row.rentals} {row.rentals === 1 ? 'rental' : 'rentals'} ·{' '}
                      {formatPeso(row.spent)}
                    </Text>
                  </View>
                  {row.owed > 0 ? (
                    <Badge label={`Owes ${formatPeso(row.owed)}`} tone="danger" />
                  ) : null}
                  <Ionicons
                    name={open ? 'chevron-up' : 'chevron-down'}
                    size={16}
                    color={colors.muted}
                  />
                </Pressable>

                {open ? (
                  <View style={styles.history}>
                    {row.bookings.map((booking) => {
                      const home = columnForBooking(booking) ?? 'reserved';
                      return (
                        <Pressable
                          key={booking.id}
                          accessibilityRole="button"
                          onPress={() =>
                            router.push(`/shop/booking-details/${booking.id}` as Href)
                          }
                          style={styles.historyRow}
                        >
                          <View
                            style={[
                              styles.swatch,
                              { backgroundColor: stageColors[home].fill },
                            ]}
                          />
                          <View style={styles.historyText}>
                            <Text style={styles.historyItem} numberOfLines={1}>
                              {itemNames(booking)}
                            </Text>
                            <Text style={styles.historyMeta}>
                              {formatDateRange(booking.startDate, booking.endDate)} ·{' '}
                              {BOARD_COLUMN_LABELS[home]}
                            </Text>
                          </View>
                          <Text style={styles.historyTotal}>
                            {formatPeso(bookingIncome(booking))}
                          </Text>
                        </Pressable>
                      );
                    })}

                    <Pressable
                      accessibilityRole="button"
                      onPress={() => router.push(`/shop/chat/${row.userId}` as Href)}
                      style={styles.messageLink}
                    >
                      <Ionicons
                        name="chatbubble-ellipses-outline"
                        size={15}
                        color={colors.primaryDark}
                      />
                      <Text style={styles.messageText}>Message this customer</Text>
                    </Pressable>
                  </View>
                ) : null}
              </Card>
            );
          })
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  title: { color: colors.text, fontSize: 21, fontWeight: '800' },
  subtitle: { color: colors.muted, fontSize: 12, marginTop: 3 },
  card: { padding: spacing.md, gap: spacing.sm },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
  headerText: { flex: 1, minWidth: 0, gap: 3 },
  name: { color: colors.text, fontSize: 14, fontWeight: '700' },
  meta: { color: colors.muted, fontSize: 11 },
  history: {
    gap: 2,
    borderTopWidth: 1,
    borderTopColor: colors.hairlineSoft,
    paddingTop: spacing.sm,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairlineSoft,
  },
  swatch: { width: 4, height: 28, borderRadius: radius.sharp },
  historyText: { flex: 1, minWidth: 0, gap: 2 },
  historyItem: { color: colors.text, fontSize: 12, fontWeight: '700' },
  historyMeta: { color: colors.muted, fontSize: 10 },
  historyTotal: { color: colors.text, fontSize: 12, fontWeight: '800' },
  messageLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 2,
  },
  messageText: { color: colors.primaryDark, fontSize: 12, fontWeight: '700' },
});
