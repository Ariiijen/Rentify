/**
 * Recording what the shop spends.
 *
 * Cleaning, repair, buying a garment and anything filed under Other can be
 * charged to a particular piece, which is what makes per-item profit
 * possible. Rent, utilities and wages stay as overhead because no honest rule
 * divides them between garments.
 */
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';

import { db } from '../../../firebaseConfig';
import { confirmAction, notify } from '@/components/ui/alert-host';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DateField } from '@/components/ui/DateField';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { Select } from '@/components/ui/Select';
import { Stat, StatRow } from '@/components/ui/Stat';
import { TextField } from '@/components/ui/TextField';
import { colors, spacing } from '@/constants/rentify-theme';
import { formatDisplayDate, isValidDateKey, todayKey } from '@/domain/dates';
import { formatPeso, parseAmount } from '@/domain/money';
import { summariseExpenses } from '@/domain/sales';
import { useAuthUser } from '@/hooks/use-auth-user';
import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  isItemChargeable,
} from '@/types';
import type { Expense, ExpenseCategory, Item } from '@/types';

const CATEGORY_OPTIONS = EXPENSE_CATEGORIES.map((category) => ({
  value: category,
  label: EXPENSE_CATEGORY_LABELS[category],
}));

/** Newest first, so the latest entry is at the top of the list. */
function byNewest(left: Expense, right: Expense): number {
  return (right.date ?? '').localeCompare(left.date ?? '');
}

export default function ShopCostsScreen() {
  const user = useAuthUser();
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);

  const [category, setCategory] = useState<ExpenseCategory>('cleaning');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayKey());
  const [note, setNote] = useState('');
  const [itemId, setItemId] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    const stopExpenses = onSnapshot(
      query(collection(db, 'expenses'), where('shopId', '==', user.uid)),
      (snapshot) => {
        setExpenses(
          snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })) as Expense[],
        );
        setLoadError(false);
        setLoading(false);
      },
      (error) => {
        console.error('Could not load shop costs:', error);
        setLoadError(true);
        setLoading(false);
      },
    );
    const stopItems = onSnapshot(
      query(collection(db, 'items'), where('shopId', '==', user.uid)),
      (snapshot) => {
        setItems(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })) as Item[]);
      },
      (error) => {
        // Only the "charge to a piece" picker depends on this.
        console.error('Could not load items for the cost form:', error);
      },
    );
    return () => {
      stopExpenses();
      stopItems();
    };
  }, [user, reloadCount]);

  const chargeable = isItemChargeable(category);

  const itemOptions = useMemo(
    () => [
      { value: '', label: 'Not charged to a piece' },
      ...[...items]
        .sort((left, right) => (left.name ?? '').localeCompare(right.name ?? ''))
        .map((item) => ({ value: item.id, label: item.name || 'Rental item' })),
    ],
    [items],
  );

  const sorted = useMemo(() => [...expenses].sort(byNewest), [expenses]);
  const summary = useMemo(() => summariseExpenses(expenses), [expenses]);

  const save = async () => {
    if (!user) {
      notify('Sign in required', 'Sign in again before recording a cost.');
      return;
    }
    const value = parseAmount(amount);
    if (value === null || value <= 0) {
      setFormError('Enter the amount spent.');
      return;
    }
    if (!isValidDateKey(date)) {
      setFormError('Enter the date as YYYY-MM-DD.');
      return;
    }

    setFormError(null);
    setSaving(true);
    try {
      const linked = chargeable && itemId ? items.find((item) => item.id === itemId) : undefined;
      await addDoc(collection(db, 'expenses'), {
        category,
        amount: value,
        date,
        note: note.trim(),
        // Only item-chargeable categories carry an item, so switching category
        // after picking a piece cannot leave a stray link behind.
        ...(linked ? { itemId: linked.id, itemName: linked.name || 'Rental item' } : {}),
        shopId: user.uid,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
      });
      setAmount('');
      setNote('');
      setItemId('');
      notify('Cost recorded', 'It now counts against your profit for that period.');
    } catch (error) {
      console.error('Could not record the cost:', error);
      notify('Not recorded', 'We could not save this cost. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (expense: Expense) => {
    const confirmed = await confirmAction(
      'Delete this cost?',
      `${formatPeso(expense.amount)} on ${formatDisplayDate(expense.date)} will no longer count against your profit.`,
      { confirmLabel: 'Delete', destructive: true },
    );
    if (!confirmed) return;

    setRemoving(expense.id);
    try {
      await deleteDoc(doc(db, 'expenses', expense.id));
    } catch (error) {
      console.error('Could not delete the cost:', error);
      notify('Not deleted', 'We could not remove this cost. Please try again.');
    } finally {
      setRemoving(null);
    }
  };

  if (loading) return <Loading fullScreen message="Loading costs…" />;

  if (loadError) {
    return (
      <ErrorState
        fullScreen
        title="Costs unavailable"
        message="We could not load your recorded costs. Check your connection and try again."
        onRetry={() => {
          setLoading(true);
          setLoadError(false);
          setReloadCount((count) => count + 1);
        }}
      />
    );
  }

  return (
    <Screen contained>
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <Card style={styles.card}>
          <Text style={styles.cardTitle}>Record a cost</Text>
          <Select
            label="Category"
            options={CATEGORY_OPTIONS}
            value={category}
            onChange={(next) => {
              setCategory(next);
              if (!isItemChargeable(next)) setItemId('');
            }}
          />
          <View style={styles.pair}>
            <TextField
              label="Amount"
              value={amount}
              onChangeText={setAmount}
              placeholder="0.00"
              keyboardType="decimal-pad"
              editable={!saving}
              style={styles.pairField}
            />
            <DateField label="Date" value={date} onChangeText={setDate} hideHint style={styles.pairItem} />
          </View>
          <TextField
            label="Note (optional)"
            value={note}
            onChangeText={setNote}
            placeholder="What was it for?"
            editable={!saving}
          />
          {chargeable ? (
            <Select
              label="Charge to a piece"
              options={itemOptions}
              value={itemId}
              onChange={setItemId}
            />
          ) : (
            <Text style={styles.hint}>
              {EXPENSE_CATEGORY_LABELS[category]} keeps the whole shop running, so it is counted
              as overhead rather than charged to one piece.
            </Text>
          )}
          {formError ? <Text style={styles.error}>{formError}</Text> : null}
          <Button title="Record cost" loading={saving} onPress={() => void save()} />
        </Card>

        <StatRow>
          <Stat label="Total spent" value={formatPeso(summary.total)} />
          <Stat label="Charged to pieces" value={formatPeso(summary.chargedToItems)} />
          <Stat label="Overhead" value={formatPeso(summary.overhead)} />
        </StatRow>

        <Card style={styles.card}>
          <Text style={styles.cardTitle}>By category</Text>
          <View style={styles.table}>
            <View style={[styles.tableRow, styles.headRow]}>
              <Text style={[styles.catCell, styles.headCell]}>Category</Text>
              <Text style={[styles.countCell, styles.headCell]}>Entries</Text>
              <Text style={[styles.amountCell, styles.headCell]}>Total</Text>
            </View>
            {summary.byCategory.map((row) => (
              <View key={row.category} style={styles.tableRow}>
                <Text style={styles.catCell}>{EXPENSE_CATEGORY_LABELS[row.category]}</Text>
                <Text style={styles.countCell}>{row.count}</Text>
                <Text style={styles.amountCell}>{formatPeso(row.total)}</Text>
              </View>
            ))}
          </View>
        </Card>

        {sorted.length === 0 ? (
          <EmptyState
            icon="receipt-outline"
            title="No costs recorded yet"
            description="Record cleaning, repairs, rent and wages to see your profit rather than just your income."
          />
        ) : (
          sorted.map((expense) => (
            <Card key={expense.id} style={styles.expenseRow}>
              <View style={styles.expenseCopy}>
                <Text style={styles.expenseTitle}>
                  {EXPENSE_CATEGORY_LABELS[expense.category] ?? expense.category}
                  {expense.itemName ? ` · ${expense.itemName}` : ''}
                </Text>
                <Text style={styles.expenseMeta}>
                  {formatDisplayDate(expense.date)}
                  {expense.note ? ` · ${expense.note}` : ''}
                </Text>
              </View>
              <Text style={styles.expenseAmount}>{formatPeso(expense.amount)}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Delete this cost"
                disabled={removing === expense.id}
                onPress={() => void remove(expense)}
                style={styles.deleteButton}
              >
                <Ionicons name="trash-outline" size={17} color={colors.danger} />
              </Pressable>
            </Card>
          ))
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  card: { gap: spacing.md },
  cardTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  pair: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  pairField: { flex: 1 },
  pairItem: { flex: 1 },
  hint: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  error: { color: colors.danger, fontSize: 12, lineHeight: 17 },
  table: { gap: 0 },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairlineSoft,
  },
  headRow: { borderBottomWidth: 2, borderBottomColor: colors.border },
  headCell: { color: colors.muted, fontSize: 10, fontWeight: '800', letterSpacing: 0.4 },
  catCell: { flex: 1, minWidth: 0, color: colors.text, fontSize: 12, fontWeight: '600' },
  countCell: { width: 56, textAlign: 'right', color: colors.muted, fontSize: 12 },
  amountCell: {
    width: 96,
    textAlign: 'right',
    color: colors.text,
    fontSize: 12,
    fontWeight: '700',
  },
  expenseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
  },
  expenseCopy: { flex: 1, minWidth: 0, gap: 3 },
  expenseTitle: { color: colors.text, fontSize: 13, fontWeight: '700' },
  expenseMeta: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  expenseAmount: { color: colors.text, fontSize: 14, fontWeight: '800' },
  deleteButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
});
