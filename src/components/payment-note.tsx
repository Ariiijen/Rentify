/**
 * How to pay, in the shop's own words.
 *
 * Rentify records payments but never moves money, so without this the
 * customer reaches a total with nowhere to send it. When the shop has not
 * written its instructions yet, say so plainly instead of showing a blank.
 */
import { StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Card } from '@/components/ui/Card';
import { colors, spacing } from '@/constants/rentify-theme';

interface PaymentNoteProps {
  paymentDetails: string;
  depositPolicy?: string;
  style?: StyleProp<ViewStyle>;
}

export function PaymentNote({ paymentDetails, depositPolicy, style }: PaymentNoteProps) {
  const details = paymentDetails.trim();
  const deposit = (depositPolicy ?? '').trim();

  return (
    <Card style={[styles.card, style]}>
      <View style={styles.header}>
        <Ionicons name="wallet-outline" size={16} color={colors.primaryDark} />
        <Text style={styles.title}>How to pay</Text>
      </View>
      <Text style={details ? styles.body : styles.bodyMuted}>
        {details ||
          'The shop has not posted payment instructions yet. They will tell you how to pay when they confirm your request.'}
      </Text>

      {deposit ? (
        <View style={styles.block}>
          <Text style={styles.subtitle}>Deposit</Text>
          <Text style={styles.body}>{deposit}</Text>
        </View>
      ) : null}

      <Text style={styles.footnote}>
        Rentify does not collect payment. You settle directly with the shop.
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { color: colors.text, fontSize: 14, fontWeight: '800' },
  subtitle: { color: colors.text, fontSize: 11, fontWeight: '800' },
  block: {
    gap: 3,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.sm,
  },
  body: { color: colors.text, fontSize: 12, lineHeight: 18 },
  bodyMuted: { color: colors.muted, fontSize: 12, lineHeight: 18 },
  footnote: { color: colors.muted, fontSize: 10, lineHeight: 15 },
});
