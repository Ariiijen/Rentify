import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { Button } from '@/components/ui/Button';
import { colors, radius, spacing } from '@/constants/rentify-theme';

interface ErrorStateProps {
  title?: string;
  /** Plain-language explanation. Avoid raw error codes here. */
  message?: string;
  /** Renders a retry button when provided. */
  onRetry?: () => void;
  retryLabel?: string;
  fullScreen?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function ErrorState({
  title = 'Something went wrong',
  message = 'Check your internet connection and try again.',
  onRetry,
  retryLabel = 'Try again',
  fullScreen = false,
  style,
}: ErrorStateProps) {
  return (
    <View
      accessibilityRole="alert"
      style={[styles.container, fullScreen && styles.fullScreen, style]}
    >
      <View style={styles.iconCircle}>
        <Ionicons name="cloud-offline-outline" size={28} color={colors.danger} />
      </View>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.message}>{message}</Text>
      {onRetry ? (
        <Button
          title={retryLabel}
          variant="secondary"
          icon="refresh"
          onPress={onRetry}
          style={styles.retry}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.xl,
  },
  fullScreen: {
    flex: 1,
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: radius.pill,
    backgroundColor: colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  title: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  message: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
    marginTop: spacing.xs + 3,
  },
  retry: {
    marginTop: spacing.lg,
    alignSelf: 'center',
    paddingHorizontal: spacing.xl,
  },
});
