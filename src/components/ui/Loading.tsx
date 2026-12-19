import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { colors, spacing } from '@/constants/rentify-theme';

interface LoadingProps {
  /** Shown under the spinner so slow connections explain themselves. */
  message?: string;
  /** Fills the remaining space instead of sitting inline. */
  fullScreen?: boolean;
  size?: 'small' | 'large';
  style?: StyleProp<ViewStyle>;
}

export function Loading({
  message,
  fullScreen = false,
  size = 'large',
  style,
}: LoadingProps) {
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={message ?? 'Loading'}
      style={[styles.container, fullScreen && styles.fullScreen, style]}
    >
      <ActivityIndicator size={size} color={colors.primaryDark} />
      {message ? <Text style={styles.message}>{message}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xxl,
    gap: spacing.md,
  },
  fullScreen: {
    flex: 1,
  },
  message: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
});
