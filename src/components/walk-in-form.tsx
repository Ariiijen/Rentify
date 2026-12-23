/**
 * The counter's walk-in booking form.
 *
 * Lives here rather than on a screen because the calendar takes walk-ins on
 * the same page as the grid, and the dedicated walk-in screen is still the
 * route staff reach from the status board. Both render this, so there is one
 * form to keep correct.
 *
 * It goes through the same `createBooking` transaction as an online
 * reservation, so a walk-in and a website request for the same dates cannot
 * both succeed. Walk-ins start confirmed because the customer is standing
 * there.
 */
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { notify } from '@/components/ui/alert-host';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DateField } from '@/components/ui/DateField';
import { EmptyState } from '@/components/ui/EmptyState';
import { TextField } from '@/components/ui/TextField';
import { colors, radius, spacing } from '@/constants/rentify-theme';
import { categoryLabel } from '@/domain/categories';
import { createBooking, InvalidBookingError, UnavailableError } from '@/domain/bookings';
import { isValidDateKey } from '@/domain/dates';
import { formatPeso, formatPesoPerDay } from '@/domain/money';
import { useAuthUser } from '@/hooks/use-auth-user';
import {
  RETURN_GRACE_DAYS,
  blockedUntil,
  rentalDays,
  rentalTotal,
  returnDeadline,
  rulesForType,
} from '@/domain/rules';
import type { TypeRulesMap } from '@/domain/rules';
import type { Item } from '@/types';

interface WalkInFormProps {
  items: Item[];
  typeRules: TypeRulesMap;
  /** Pre-selected when staff tapped a free cell on the calendar. */
  initialItemId?: string | null;
  initialStartDate: string;
  initialEndDate?: string;
  onCreated: (bookingId: string) => void;
}

export function WalkInForm({
  items,
  typeRules,
  initialItemId = null,
  initialStartDate,
  initialEndDate,
  onCreated,
}: WalkInFormProps) {
  const user = useAuthUser();

  const [itemId, setItemId] = useState<string | null>(initialItemId);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [startDate, setStartDate] = useState(initialStartDate);
  const [endDate, setEndDate] = useState(initialEndDate ?? initialStartDate);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState<string | null>(null);

  const selected = useMemo(
    () => items.find((item) => item.id === itemId) ?? null,
    [items, itemId],
  );

  const quote = useMemo(() => {
    if (!selected || !isValidDateKey(startDate) || !isValidDateKey(endDate)) return null;
    const days = rentalDays(startDate, endDate);
    if (days <= 0) return null;
    const rules = rulesForType(selected.type, typeRules);
    return {
      days,
      rules,
      total: rentalTotal(selected.price, startDate, endDate),
      feesStart: returnDeadline(endDate),
      clearedOn: blockedUntil(endDate, rules.bufferDays),
    };
  }, [selected, startDate, endDate, typeRules]);

  const submit = async () => {
    if (!user) {
      notify('Sign in required', 'Sign in again before taking a booking.');
      return;
    }
    if (!selected) {
      notify('Pick an item', 'Choose the item the customer is renting.');
      return;
    }
    if (!customerName.trim()) {
      notify('Customer name', "Enter the customer's name for the counter record.");
      return;
    }

    setSaving(true);
    setConflict(null);
    try {
      const bookingId = await createBooking({
        userId: user.uid,
        shopId: user.uid,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim() || undefined,
        startDate,
        endDate,
        source: 'walkin',
        status: 'confirmed',
        allowPast: true,
        typeRules,
        lines: [
          {
            itemId: selected.id,
            name: selected.name,
            type: String(selected.type),
            price: selected.price,
            deposit: selected.deposit ?? 0,
            size: selected.size ?? selected.sizes?.[0] ?? 'One size',
            photoUrl: selected.photoUrl,
            setPieces: selected.setPieces,
            replacementPrice: selected.replacementPrice,
          },
        ],
      });
      onCreated(bookingId);
    } catch (error) {
      if (error instanceof UnavailableError) {
        // Shown inline rather than as an alert so staff can read the reason
        // while they pick different dates.
        setConflict(error.message);
        return;
      }
      if (error instanceof InvalidBookingError) {
        notify('Check the booking', error.message);
        return;
      }
      console.error('Could not create the walk-in booking:', error);
      notify('Not saved', 'We could not save this booking. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.form}>
      <Card style={styles.section}>
        <Text style={styles.sectionTitle}>Item</Text>
        {items.length === 0 ? (
          <EmptyState
            icon="shirt-outline"
            title="No items yet"
            description="Add an item to the catalog before taking a booking."
          />
        ) : (
          items.map((item) => {
            const isSelected = item.id === itemId;
            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                onPress={() => {
                  setItemId(item.id);
                  setConflict(null);
                }}
                style={[styles.itemRow, isSelected && styles.itemRowSelected]}
              >
                <View style={styles.itemText}>
                  <Text style={styles.itemName} numberOfLines={1}>
                    {item.name}
                  </Text>
                  <Text style={styles.itemMeta}>
                    {categoryLabel(item.type)} · {formatPesoPerDay(item.price)}
                  </Text>
                </View>
                {isSelected ? <Badge label="Selected" tone="success" /> : null}
              </Pressable>
            );
          })
        )}
      </Card>

      <Card style={styles.section}>
        <Text style={styles.sectionTitle}>Customer</Text>
        <TextField
          label="Name"
          value={customerName}
          onChangeText={setCustomerName}
          placeholder="Walk-in customer name"
          maxLength={70}
          editable={!saving}
        />
        <TextField
          label="Contact number (optional)"
          value={customerPhone}
          onChangeText={setCustomerPhone}
          placeholder="09XX XXX XXXX"
          keyboardType="phone-pad"
          maxLength={20}
          editable={!saving}
        />
      </Card>

      <Card style={styles.section}>
        <Text style={styles.sectionTitle}>Rental dates</Text>
        <DateField
          label="Pickup date"
          value={startDate}
          onChangeText={(value) => {
            setStartDate(value);
            setConflict(null);
          }}
        />
        <DateField
          label="Return date"
          value={endDate}
          onChangeText={(value) => {
            setEndDate(value);
            setConflict(null);
          }}
        />
      </Card>

      {quote ? (
        <Card style={styles.section}>
          <Text style={styles.sectionTitle}>Summary</Text>
          <Row label={`Rental (${quote.days} ${quote.days === 1 ? 'day' : 'days'})`}>
            {formatPeso(quote.total)}
          </Row>
          <Row label="Deposit">{formatPeso(selected?.deposit ?? 0)}</Row>
          <Row label={`Free return window (${RETURN_GRACE_DAYS} days)`}>
            {`until ${quote.feesStart}`}
          </Row>
          <Row label="Late fee after that">{formatPesoPerDay(quote.rules.lateFeePerDay)}</Row>
          <Row label="Back on the shelf">{quote.clearedOn}</Row>
        </Card>
      ) : null}

      {conflict ? (
        <Card style={styles.conflict}>
          <Text style={styles.conflictTitle}>Those dates are taken</Text>
          <Text style={styles.conflictText}>{conflict}</Text>
        </Card>
      ) : null}

      <Button
        title="Save walk-in booking"
        loading={saving}
        disabled={!selected || items.length === 0}
        onPress={() => void submit()}
      />
    </View>
  );
}

function Row({ label, children }: { label: string; children: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: spacing.lg },
  section: { padding: spacing.md, gap: spacing.sm },
  sectionTitle: { color: colors.text, fontSize: 13, fontWeight: '800' },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 52,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sharp,
    borderWidth: 1,
    borderColor: colors.border,
  },
  itemRowSelected: { borderColor: colors.primary, backgroundColor: colors.lavender },
  itemText: { flex: 1, minWidth: 0, gap: 3 },
  itemName: { color: colors.text, fontSize: 13, fontWeight: '700' },
  itemMeta: { color: colors.muted, fontSize: 11 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  rowLabel: { color: colors.muted, fontSize: 12 },
  rowValue: { color: colors.text, fontSize: 13, fontWeight: '700' },
  conflict: { padding: spacing.md, gap: 5, backgroundColor: '#FDECEA' },
  conflictTitle: { color: colors.danger, fontSize: 13, fontWeight: '800' },
  conflictText: { color: colors.danger, fontSize: 12, lineHeight: 18 },
});
