/**
 * Sales tracker: what the shop earned, what it spent, and what is left.
 *
 * A rental is counted on the day it came back, and only once it has come
 * back, so the figures move when money is actually earned rather than when a
 * booking is taken. Costs are counted on the day they were paid. Deposits are
 * excluded from both; see `src/domain/sales.ts`.
 */
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { Href } from 'expo-router';
import { collection, onSnapshot } from 'firebase/firestore';

import { db } from '../../../firebaseConfig';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DateField } from '@/components/ui/DateField';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { Select } from '@/components/ui/Select';
import { TabLinks } from '@/components/ui/TabLinks';
import { addDays, formatDisplayDate, isValidDateKey, startOfMonth, todayKey } from '@/domain/dates';
import { formatPeso } from '@/domain/money';
import { useAuthUser } from '@/hooks/use-auth-user';
import {
  bookingIncome,
  incomeByType,
  incomeDate,
  isCountedAsIncome,
  profitByItem,
  summariseExpenses,
} from '@/domain/sales';
import { colors, palette, radius, spacing } from '@/constants/rentify-theme';
import { EXPENSE_CATEGORY_LABELS } from '@/types';
import type { Booking, Expense } from '@/types';

const VIEWS = [
  { value: 'type', label: 'By clothing type' },
  { value: 'item', label: 'By item' },
] as const;

type ViewKey = (typeof VIEWS)[number]['value'];

const RANGE_OPTIONS = [
  { value: 'month', label: 'This month' },
  { value: 'last30', label: 'Last 30 days' },
  { value: 'year', label: 'This year' },
  { value: 'all', label: 'All time' },
  { value: 'custom', label: 'Custom' },
] as const;

type RangeKey = (typeof RANGE_OPTIONS)[number]['value'];

/** The `YYYY-MM-DD` bounds for a preset, inclusive. Empty means unbounded. */
function presetRange(range: RangeKey): { from: string; to: string } {
  const today = todayKey();
  switch (range) {
    case 'month':
      return { from: startOfMonth(today), to: today };
    case 'last30':
      return { from: addDays(today, -29), to: today };
    case 'year':
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
    default:
      return { from: '', to: '' };
  }
}

export default function ShopSalesScreen() {
  const user = useAuthUser();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [range, setRange] = useState<RangeKey>('month');
  const [view, setView] = useState<ViewKey>('type');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    // Keyed on the account so the listeners close when it changes. Left
    // running, they outlive the session and the rules refuse them, which is
    // where "Missing or insufficient permissions" came from.
    if (!user) return;
    const stopBookings = onSnapshot(
      collection(db, 'bookings'),
      (snapshot) => {
        setBookings(
          snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })) as Booking[],
        );
        setLoadError(false);
        setLoading(false);
      },
      (error) => {
        console.error('Could not load bookings for the sales tracker:', error);
        setLoadError(true);
        setLoading(false);
      },
    );
    const stopExpenses = onSnapshot(
      collection(db, 'expenses'),
      (snapshot) => {
        setExpenses(
          snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })) as Expense[],
        );
      },
      (error) => {
        // Income still reads without costs, so this does not block the screen.
        console.error('Could not load costs for the sales tracker:', error);
      },
    );
    return () => {
      stopBookings();
      stopExpenses();
    };
  }, [user, reloadCount]);

  const { from, to } = useMemo(() => {
    if (range !== 'custom') return presetRange(range);
    return {
      from: isValidDateKey(customFrom) ? customFrom : '',
      to: isValidDateKey(customTo) ? customTo : '',
    };
  }, [range, customFrom, customTo]);

  const counted = useMemo(() => {
    return bookings.filter((booking) => {
      if (!isCountedAsIncome(booking)) return false;
      const when = incomeDate(booking);
      if (!when) return false;
      if (from && when < from) return false;
      if (to && when > to) return false;
      return true;
    });
  }, [bookings, from, to]);

  /** Costs land in the period they were paid, matching how income is dated. */
  const spent = useMemo(() => {
    return expenses.filter((expense) => {
      const when = expense.date;
      if (!when) return false;
      if (from && when < from) return false;
      if (to && when > to) return false;
      return true;
    });
  }, [expenses, from, to]);

  const byType = useMemo(() => incomeByType(counted), [counted]);
  const byItem = useMemo(() => profitByItem(counted, spent), [counted, spent]);
  const costs = useMemo(() => summariseExpenses(spent), [spent]);
  const total = useMemo(
    () => counted.reduce((sum, booking) => sum + bookingIncome(booking), 0),
    [counted],
  );
  const profit = total - costs.total;
  const deposits = useMemo(
    () => counted.reduce((sum, booking) => sum + (booking.deposit ?? 0), 0),
    [counted],
  );

  if (loading) return <Loading fullScreen message="Loading sales…" />;

  if (loadError) {
    return (
      <ErrorState
        fullScreen
        title="Sales unavailable"
        message="We could not load the shop's bookings. Check your connection and try again."
        onRetry={() => {
          setLoading(true);
          setLoadError(false);
          setReloadCount((count) => count + 1);
        }}
      />
    );
  }

  const rangeLabel =
    !from && !to
      ? 'All time'
      : `${from ? formatDisplayDate(from) : 'the beginning'} to ${
          to ? formatDisplayDate(to) : 'today'
        }`;
  const widest = byType[0]?.total ?? 0;

  return (
    <Screen contained>
      <ScrollView contentContainerStyle={styles.page}>
        <Select
          horizontal
          label="Period"
          options={RANGE_OPTIONS}
          value={range}
          onChange={setRange}
        />

        {range === 'custom' ? (
          <View style={styles.customRange}>
            <DateField
              label="From"
              value={customFrom}
              onChangeText={setCustomFrom}
              hideHint
              style={styles.customField}
            />
            <DateField
              label="To"
              value={customTo}
              onChangeText={setCustomTo}
              hideHint
              style={styles.customField}
            />
          </View>
        ) : null}

        <Card style={styles.totalCard}>
          <Text style={styles.totalLabel}>Profit, {rangeLabel.toLowerCase()}</Text>
          <Text style={[styles.totalValue, profit < 0 && styles.negative]}>
            {formatPeso(profit)}
          </Text>
          <View style={styles.ledger}>
            <LedgerLine label="Income" value={formatPeso(total)} />
            <LedgerLine label="Costs" value={`− ${formatPeso(costs.total)}`} />
          </View>
          <Text style={styles.totalMeta}>
            {counted.length} completed {counted.length === 1 ? 'rental' : 'rentals'} ·{' '}
            {formatPeso(deposits)} in deposits held and returned, not counted here
          </Text>
        </Card>

        <Card style={styles.breakdown}>
          <View style={styles.breakdownHead}>
            <Text style={styles.breakdownTitle}>Costs</Text>
            <Button
              title="Record a cost"
              variant="secondary"
              onPress={() => router.push('/shop/costs' as Href)}
              style={styles.recordButton}
            />
          </View>
          {costs.total === 0 ? (
            <Text style={styles.typeMeta}>
              Nothing recorded for this period, so profit is the same as income.
            </Text>
          ) : (
            <>
              <View style={styles.costGrid}>
                {costs.byCategory.map((row) => (
                  <View key={row.category} style={styles.costCell}>
                    <Text style={styles.costLabel}>
                      {EXPENSE_CATEGORY_LABELS[row.category]}
                    </Text>
                    <Text style={styles.costValue}>{formatPeso(row.total)}</Text>
                  </View>
                ))}
              </View>
              <Text style={styles.typeMeta}>
                {formatPeso(costs.chargedToItems)} charged to particular pieces ·{' '}
                {formatPeso(costs.overhead)} overhead across the whole shop
              </Text>
            </>
          )}
        </Card>

        <TabLinks options={VIEWS} value={view} onChange={setView} />

        {view === 'type' ? (
          byType.length === 0 ? (
            <EmptyState
              icon="bar-chart-outline"
              title="Nothing completed yet"
              description="Income appears here once a rental has been returned and checked in."
            />
          ) : (
            <Card style={styles.breakdown}>
              <Text style={styles.breakdownTitle}>By clothing type</Text>
              {byType.map((row) => (
                <View key={row.type} style={styles.typeRow}>
                  <View style={styles.typeHead}>
                    <Text style={styles.typeName}>{row.type}</Text>
                    <Text style={styles.typeTotal}>{formatPeso(row.total)}</Text>
                  </View>
                  {/* A bar relative to the best-performing type, so the ranking
                      reads at a glance without a charting library. */}
                  <View style={styles.barTrack}>
                    <View
                      style={[
                        styles.barFill,
                        { width: `${widest > 0 ? (row.total / widest) * 100 : 0}%` },
                      ]}
                    />
                  </View>
                  <Text style={styles.typeMeta}>
                    {row.rentals} {row.rentals === 1 ? 'rental' : 'rentals'} ·{' '}
                    {formatPeso(row.rental)} rental
                    {row.fees > 0 ? ` · ${formatPeso(row.fees)} late and damage fees` : ''}
                  </Text>
                </View>
              ))}
            </Card>
          )
        ) : byItem.length === 0 ? (
          <EmptyState
            icon="shirt-outline"
            title="Nothing completed yet"
            description="Once a piece has been rented and returned, its income and profit appear here."
          />
        ) : (
          <Card style={styles.table}>
            <View style={[styles.itemRow, styles.itemHeaderRow]}>
              <Text style={[styles.itemName, styles.itemHeaderCell]}>Item</Text>
              <Text style={[styles.itemFigure, styles.itemHeaderCell]}>Income</Text>
              <Text style={[styles.itemFigure, styles.itemHeaderCell]}>Cost</Text>
              <Text style={[styles.itemFigure, styles.itemHeaderCell]}>Profit</Text>
            </View>
            {byItem.map((row) => (
              <View key={row.itemId ?? row.itemName} style={styles.itemRow}>
                <View style={styles.itemNameCell}>
                  <Text style={styles.itemName} numberOfLines={2}>
                    {row.itemName}
                  </Text>
                  <Text style={styles.itemMeta}>
                    {row.rentals} {row.rentals === 1 ? 'rental' : 'rentals'}
                  </Text>
                </View>
                <Text style={styles.itemFigure}>{formatPeso(row.income)}</Text>
                <Text style={styles.itemFigure}>{formatPeso(row.cost)}</Text>
                <Text style={[styles.itemFigure, styles.itemProfit, row.profit < 0 && styles.negative]}>
                  {formatPeso(row.profit)}
                </Text>
              </View>
            ))}
          </Card>
        )}

        <Text style={styles.footnote}>
          A rental counts on the day it was returned, and a cost on the day it was paid. Per-item
          profit subtracts only the cleaning and repairs charged to that piece; rent, utilities and
          wages keep the whole shop open, so they are counted once against the total rather than
          divided between garments. Bookings taken before the catalog recorded clothing types are
          grouped under Uncategorised.
        </Text>

        <Button
          title="Reset to this month"
          variant="secondary"
          onPress={() => {
            setRange('month');
            setCustomFrom('');
            setCustomTo('');
          }}
        />
      </ScrollView>
    </Screen>
  );
}

function LedgerLine({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.ledgerLine}>
      <Text style={styles.ledgerLabel}>{label}</Text>
      <Text style={styles.ledgerValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  customRange: { flexDirection: 'row', gap: spacing.sm },
  customField: { flex: 1 },
  totalCard: { gap: 5, backgroundColor: palette.reserved },
  totalLabel: { color: colors.text, fontSize: 11, fontWeight: '700', letterSpacing: 0.4 },
  totalValue: { color: colors.text, fontSize: 30, fontWeight: '800' },
  negative: { color: colors.danger },
  totalMeta: { color: colors.text, fontSize: 11, lineHeight: 16 },
  ledger: { gap: 2, paddingVertical: 4 },
  ledgerLine: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  ledgerLabel: { color: colors.text, fontSize: 12 },
  ledgerValue: { color: colors.text, fontSize: 12, fontWeight: '700' },
  breakdown: { gap: spacing.lg },
  breakdownHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  breakdownTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  recordButton: { minHeight: 38 },
  costGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  costCell: {
    flexGrow: 1,
    flexBasis: '44%',
    minWidth: 0,
    gap: 2,
    padding: spacing.sm,
    backgroundColor: colors.background,
  },
  costLabel: { color: colors.muted, fontSize: 10 },
  costValue: { color: colors.text, fontSize: 13, fontWeight: '700' },
  table: { padding: 0 },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairlineSoft,
  },
  itemHeaderRow: { backgroundColor: colors.background },
  itemHeaderCell: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  itemNameCell: { flex: 2.2, minWidth: 0, gap: 2 },
  itemName: { flex: 2.2, color: colors.text, fontSize: 12, fontWeight: '700', lineHeight: 17 },
  itemMeta: { color: colors.muted, fontSize: 10 },
  itemFigure: { flex: 1.2, color: colors.text, fontSize: 11, textAlign: 'right' },
  itemProfit: { fontWeight: '800' },
  typeRow: { gap: 6 },
  typeHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  typeName: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '700' },
  typeTotal: { color: colors.text, fontSize: 13, fontWeight: '800' },
  barTrack: {
    height: 8,
    backgroundColor: colors.background,
    borderRadius: radius.sharp,
    overflow: 'hidden',
  },
  barFill: { height: '100%', backgroundColor: colors.primary },
  typeMeta: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  footnote: { color: colors.muted, fontSize: 11, lineHeight: 16 },
});
