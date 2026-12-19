import { StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { colors, spacing } from '@/constants/rentify-theme';

interface SectionHeadingProps {
  title: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * The design's section marker: centred, uppercase, with a short rule beneath.
 * Every catalog section on the home screen is introduced this way.
 */
export function SectionHeading({ title, style }: SectionHeadingProps) {
  return (
    <View style={[styles.container, style]}>
      <Text style={styles.title}>{title.toUpperCase()}</Text>
      <View style={styles.rule} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    marginBottom: spacing.lg,
  },
  title: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 1.2,
    textAlign: 'center',
  },
  rule: {
    marginTop: 5,
    width: 96,
    height: 1,
    backgroundColor: colors.text,
  },
});
