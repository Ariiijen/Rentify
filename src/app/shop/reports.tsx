/**
 * The shop's figures at a glance.
 *
 * Deliberately a summary, not a second ledger: the sales tracker is still
 * where a rental is read line by line and costs are still recorded on the
 * costs screen. This answers "how are we doing" and then points at whichever
 * of those two has the detail.
 */
import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { Href } from 'expo-router';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { Stat, StatRow } from '@/components/ui/Stat';
import { colors, spacing } from '@/constants/rentify-theme';
import { startOfMonth, todayKey } from '@/domain/dates';
import { formatPeso } from '@/domain/money';
import {
  RETURN_GRACE_DAYS,
  daysLate,
  stageForBooking,
} from '@/domain/rules';
import {
  bookingIncome,
  incomeDate,
  isCountedAsIncome,
  profitByItem,
  summariseExpenses,
} from '@/domain/sales';
import { useShopBookings } from '@/hooks/use-shop-bookings';
import { useShopExpenses } from '@/hooks/use-shop-expenses';

/** How many rows the most-rented table shows before it stops being skimmable. */
const TOP_ROWS = 8;

export default function ShopReportsScreen() {
  const today = todayKey();
  const monthStart = startOfMonth(today);
  const { bookings, loading, error, retry } = useShopBookings();
  const { expenses, loading: expensesLoading } = useShopExpenses();

  const figures = useMemo(() => {
    const completed = bookings.filter(isCountedAsIncome);
    const thisMonth = completed.filter((booking) => incomeDate(booking) >= monthStart);

    const income = completed.reduce((sum, booking) => sum + bookingIncome(booking), 0);
    const monthIncome = thisMonth.reduce((sum, booking) => sum + bookingIncome(booking), 0);
    const fees = completed.reduce(
      (sum, booking) => sum + (booking.lateFee ?? 0) + (booking.damageFee ?? 0),
      0,
    );

    const overdue = bookings.filter((booking) => {
      if (booking.status === 'returned' || booking.status === 'cancelled') return false;
      if (stageForBooking(booking) !== 'out') return false;
      return daysLate(booking.endDate, today, booking.graceDays ?? RETURN_GRACE_DAYS) > 0;
    }).length;

    const pending = bookings.filter((booking) => booking.status === 'pending').length;
    const costs = summariseExpenses(expenses);

    return {
      rentals: completed.length,
      monthRentals: thisMonth.length,
      income,
      monthIncome,
      fees,
      overdue,
      pending,
      costs: costs.total,
      profit: income - costs.total,
    };
  }, [bookings, expenses, monthStart, today]);

  const mostRented = useMemo(
    () =>
      profitByItem(bookings.filter(isCountedAsIncome), expenses)
        .filter((row) => row.rentals > 0)
        .sort((left, right) => right.rentals - left.rentals)
        .slice(0, TOP_ROWS),
    [bookings, expenses],
  );

  if (loading || expensesLoading) return <Loading fullScreen message="Working out the figures…" />;

  if (error) {
    return (
      <ErrorState
        fullScreen
        title="Reports unavailable"
        message="We could not load your bookings. Check your connection and try again."
        onRetry={retry}
      />
    );
  }

  return (
    <Screen contained>
      <ScrollView contentContainerStyle={styles.page}>
        <View>
          <Text style={styles.title}>Reports</Text>
          <Text style={styles.subtitle}>
            Completed rentals only. A rental counts on the day it came back.
          </Text>
        </View>

        <StatRow>
          <Stat
            label="Income"
            value={formatPeso(figures.income)}
            hint={`${formatPeso(figures.monthIncome)} this month`}
          />
          <Stat label="Costs" value={formatPeso(figures.costs)} />
          <Stat
            label="Profit"
            value={formatPeso(figures.profit)}
            tone={figures.profit < 0 ? 'danger' : 'success'}
          />
        </StatRow>

        <StatRow>
          <Stat
            label="Completed rentals"
            value={String(figures.rentals)}
            hint={`${figures.monthRentals} this month`}
          />
          <Stat label="Late and damage fees" value={formatPeso(figures.fees)} />
          <Stat
            label="Overdue now"
            value={String(figures.overdue)}
            tone={figures.overdue > 0 ? 'danger' : 'default'}
          />
          <Stat label="Requests waiting" value={String(figures.pending)} />
        </StatRow>

        <Card style={styles.table}>
          <Text style={styles.tableTitle}>Most rented pieces</Text>
          {mostRented.length === 0 ? (
            <EmptyState
              icon="bar-chart-outline"
              title="Nothing to rank yet"
              description="Pieces appear here once their first rental has been returned."
            />
          ) : (
            <>
              <View style={[styles.tableRow, styles.headRow]}>
                <Text style={[styles.cell, styles.nameCell, styles.headCell]}>Piece</Text>
                <Text style={[styles.cell, styles.headCell]}>Rentals</Text>
                <Text style={[styles.cell, styles.headCell]}>Income</Text>
                <Text style={[styles.cell, styles.headCell]}>Profit</Text>
              </View>
              {mostRented.map((row) => (
                <View key={row.itemId ?? row.itemName} style={styles.tableRow}>
                  <View style={[styles.cell, styles.nameCell]}>
                    <Text style={styles.itemName} numberOfLines={1}>
                      {row.itemName}
                    </Text>
                    <Text style={styles.itemType}>{row.type}</Text>
                  </View>
                  <Text style={[styles.cell, styles.figure]}>{row.rentals}</Text>
                  <Text style={[styles.cell, styles.figure]}>{formatPeso(row.income)}</Text>
                  <Text
                    style={[
                      styles.cell,
                      styles.figure,
                      row.profit < 0 && styles.negative,
                    ]}
                  >
                    {formatPeso(row.profit)}
                  </Text>
                </View>
              ))}
            </>
          )}
        </Card>

        <View style={styles.links}>
          <Button
            title="Sales tracker"
            variant="secondary"
            onPress={() => router.push('/shop/sales' as Href)}
            style={styles.link}
          />
          <Button
            title="Costs"
            variant="secondary"
            onPress={() => router.push('/shop/costs' as Href)}
            style={styles.link}
          />
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.lg },
  title: { color: colors.text, fontSize: 21, fontWeight: '800' },
  subtitle: { color: colors.muted, fontSize: 12, marginTop: 3, lineHeight: 18 },
  table: { padding: spacing.md, gap: 2 },
  tableTitle: { color: colors.text, fontSize: 14, fontWeight: '800', marginBottom: spacing.sm },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairlineSoft,
  },
  headRow: { borderBottomWidth: 2, borderBottomColor: colors.border },
  cell: { width: 70, color: colors.text, fontSize: 12 },
  nameCell: { flex: 1, minWidth: 0, gap: 2 },
  headCell: { color: colors.muted, fontSize: 10, fontWeight: '800', letterSpacing: 0.4 },
  itemName: { color: colors.text, fontSize: 12, fontWeight: '700' },
  itemType: { color: colors.muted, fontSize: 10 },
  figure: { textAlign: 'right', fontWeight: '700' },
  negative: { color: colors.danger },
  links: { flexDirection: 'row', gap: spacing.sm },
  link: { flex: 1 },
});
