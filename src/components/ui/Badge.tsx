import { StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { colors, palette, radius, spacing } from '@/constants/rentify-theme';

export type BadgeTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

const tones: Record<BadgeTone, { background: string; text: string }> = {
  neutral: { background: colors.lavender, text: colors.text },
  // A deeper pink than neutral, so the two tones stay tellable apart.
  info: { background: palette.returned, text: colors.text },
  success: { background: '#E4F2EA', text: colors.success },
  warning: { background: '#FDF1DC', text: colors.warning },
  danger: { background: '#FBE6E4', text: colors.danger },
};

interface BadgeProps {
  label: string;
  tone?: BadgeTone;
  style?: StyleProp<ViewStyle>;
}

export function Badge({ label, tone = 'neutral', style }: BadgeProps) {
  const { background, text } = tones[tone];

  return (
    <View style={[styles.badge, { backgroundColor: background }, style]}>
      <Text style={[styles.label, { color: text }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    borderRadius: radius.sharp,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
  },
});
