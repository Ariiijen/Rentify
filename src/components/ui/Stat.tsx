/**
 * A headline figure with its label underneath.
 *
 * The shop's overview screens all open with a row of these, so the number is
 * the first thing read and the wording is the explanation rather than the
 * other way round. `StatRow` wraps them onto as many lines as the width
 * allows, which is what lets the same row work on a phone and a monitor.
 */
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { Card } from '@/components/ui/Card';
import { colors, spacing } from '@/constants/rentify-theme';

interface StatProps {
  label: string;
  value: string;
  /** A second line under the label, for context such as a comparison. */
  hint?: string;
  /** Draws the figure in a colour, for amounts that are bad news. */
  tone?: 'default' | 'danger' | 'success';
  style?: StyleProp<ViewStyle>;
}

export function Stat({ label, value, hint, tone = 'default', style }: StatProps) {
  return (
    <Card style={[styles.card, style]}>
      <Text
        style={[
          styles.value,
          tone === 'danger' && styles.danger,
          tone === 'success' && styles.success,
        ]}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </Text>
      <Text style={styles.label}>{label}</Text>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </Card>
  );
}

export function StatRow({ children }: { children: ReactNode }) {
  return <View style={styles.row}>{children}</View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  card: {
    flexGrow: 1,
    flexBasis: 150,
    minWidth: 0,
    gap: 3,
    padding: spacing.md,
  },
  value: { color: colors.text, fontSize: 23, fontWeight: '800' },
  danger: { color: colors.danger },
  success: { color: colors.success },
  label: { color: colors.muted, fontSize: 11, fontWeight: '700' },
  hint: { color: colors.muted, fontSize: 10, lineHeight: 14 },
});
