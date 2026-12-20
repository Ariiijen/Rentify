/**
 * The digital receipt, shared by the customer and the shop.
 *
 * Both sides read the same booking fields and the same `calcCharges` maths, so
 * the website, the app and the counter always quote the same figures.
 */
import { StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { Card } from '@/components/ui/Card';
import { colors, radius, spacing } from '@/constants/rentify-theme';
import { formatDisplayDate, inclusiveDayCount } from '@/domain/dates';
import { formatPeso, formatPesoPerDay } from '@/domain/money';
import { RETURN_GRACE_DAYS, missingPieces } from '@/domain/rules';
import type { Booking } from '@/types';

interface ReceiptProps {
  booking: Booking;
  /** Title above the figures. */
  title?: string;
  style?: StyleProp<ViewStyle>;
}

function Line({
  label,
  value,
  hint,
  strong,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  strong?: boolean;
  tone?: 'danger' | 'muted';
}) {
  return (
    <View style={styles.line}>
      <View style={styles.lineLabel}>
        <Text style={[styles.label, strong && styles.labelStrong]}>{label}</Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
      <Text
        style={[
          styles.value,
          strong && styles.valueStrong,
          tone === 'danger' && styles.valueDanger,
          tone === 'muted' && styles.valueMuted,
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

export function Receipt({ booking, title = 'Receipt', style }: ReceiptProps) {
  const lines = booking.items ?? [];
  const days = inclusiveDayCount(booking.startDate, booking.endDate);
  const deposit =
    booking.deposit ?? lines.reduce((total, line) => total + (line.deposit ?? 0), 0);
  const lateFee = booking.lateFee ?? 0;
  const damageFee = booking.damageFee ?? 0;
  const rental = Math.max(0, (booking.total ?? 0) - lateFee - damageFee);
  const missing = missingPieces(booking.pieces);
  const pieces = booking.pieces ?? [];

  return (
    <Card style={[styles.card, style]}>
      <View style={styles.header}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.reference}>#{booking.id.slice(0, 10).toUpperCase()}</Text>
      </View>

      {lines.length > 0 ? (
        <View style={styles.block}>
          {lines.map((line) => (
            <Line
              key={line.itemId}
              label={line.name}
              hint={line.size ? `Size ${line.size}` : undefined}
              value={formatPesoPerDay(line.price)}
            />
          ))}
        </View>
      ) : null}

      <View style={styles.divider} />

      <View style={styles.block}>
        <Line
          label="Rental"
          hint={`${days} ${days === 1 ? 'day' : 'days'}`}
          value={formatPeso(rental)}
        />
        <Line
          label="Deposit"
          hint="Refundable when the set comes back complete"
          value={formatPeso(deposit)}
        />
        <Line label="Pick-up" value={formatDisplayDate(booking.startDate)} />
        <Line label="Return by" value={formatDisplayDate(booking.endDate)} />
        <Line
          label={`Late fee after ${booking.graceDays ?? RETURN_GRACE_DAYS} free days`}
          hint="Charged per day past the return date"
          value={`${formatPesoPerDay(booking.lateFeePerDay ?? 0)}`}
        />
      </View>

      {booking.returnedOn ? (
        <>
          <View style={styles.divider} />
          <View style={styles.block}>
            <Line label="Returned on" value={formatDisplayDate(booking.returnedOn)} />
            {booking.daysLate ? (
              <Line
                label="Days late"
                value={String(booking.daysLate)}
                tone="danger"
              />
            ) : null}
            {lateFee > 0 ? (
              <Line label="Late fee charged" value={formatPeso(lateFee)} tone="danger" />
            ) : null}
            {damageFee > 0 ? (
              <Line label="Damage fee" value={formatPeso(damageFee)} tone="danger" />
            ) : null}
          </View>
        </>
      ) : null}

      <View style={styles.divider} />
      <Line label="Total" value={formatPeso(booking.total ?? 0)} strong />
      <Text style={styles.footnote}>
        The {formatPeso(deposit)} deposit is handled separately from this total.
      </Text>

      {booking.paymentDetails ? (
        <View style={styles.payment}>
          <Text style={styles.paymentTitle}>How to pay</Text>
          <Text style={styles.paymentText}>{booking.paymentDetails}</Text>
        </View>
      ) : null}

      {pieces.length > 0 ? (
        <View style={styles.pieces}>
          <Text style={styles.piecesTitle}>Pieces in this set</Text>
          <Text style={styles.piecesList}>
            {pieces.map((piece) => piece.name).join(' · ')}
          </Text>
        </View>
      ) : null}

      {missing.length > 0 ? (
        <View style={styles.missing}>
          <Text style={styles.missingTitle}>Not returned</Text>
          <Text style={styles.missingText}>{missing.join(', ')}</Text>
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm },
  header: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  title: { color: colors.text, fontSize: 16, fontWeight: '800' },
  reference: { color: colors.muted, fontSize: 11 },
  block: { gap: 7 },
  line: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  lineLabel: { flex: 1, gap: 2 },
  label: { color: colors.text, fontSize: 12, fontWeight: '600' },
  labelStrong: { fontSize: 14, fontWeight: '800' },
  hint: { color: colors.muted, fontSize: 10, lineHeight: 14 },
  value: { color: colors.text, fontSize: 12, fontWeight: '700' },
  valueStrong: { color: colors.primaryDark, fontSize: 17, fontWeight: '800' },
  valueDanger: { color: colors.danger },
  valueMuted: { color: colors.muted },
  divider: { height: 1, backgroundColor: colors.border, marginVertical: 2 },
  footnote: { color: colors.muted, fontSize: 10, lineHeight: 15 },
  payment: {
    gap: 3,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.sm,
  },
  paymentTitle: { color: colors.text, fontSize: 11, fontWeight: '800' },
  paymentText: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  pieces: {
    gap: 3,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.sm,
  },
  piecesTitle: { color: colors.text, fontSize: 11, fontWeight: '800' },
  piecesList: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  missing: {
    gap: 3,
    backgroundColor: '#FDECEA',
    borderRadius: radius.sharp,
    padding: spacing.sm,
  },
  missingTitle: { color: colors.danger, fontSize: 11, fontWeight: '800' },
  missingText: { color: colors.danger, fontSize: 11, lineHeight: 16 },
});
