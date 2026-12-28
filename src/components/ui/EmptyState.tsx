import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, hardShadow, radius, spacing } from '@/constants/rentify-theme';

interface EmptyStateAction {
  label: string;
  onPress: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
}

interface EmptyStateProps {
  icon?: keyof typeof Ionicons.glyphMap;
  title: string;
  description: string;
  primaryAction?: EmptyStateAction;
  secondaryAction?: EmptyStateAction;
}

export function EmptyState({
  icon = 'shirt-outline',
  title,
  description,
  primaryAction,
  secondaryAction,
}: EmptyStateProps) {
  return (
    <View style={styles.container}>
      <View style={styles.iconCircle}>
        <Ionicons name={icon} size={30} color={colors.primaryDark} />
      </View>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.description}>{description}</Text>
      {primaryAction || secondaryAction ? (
        <View style={styles.actions}>
          {primaryAction ? (
            <Pressable
              accessibilityRole="button"
              onPress={primaryAction.onPress}
              style={({ pressed }) => [styles.primaryAction, pressed && styles.actionPressed]}
            >
              {primaryAction.icon ? (
                <Ionicons name={primaryAction.icon} size={17} color={colors.onPrimary} />
              ) : null}
              <Text style={styles.primaryActionText}>{primaryAction.label}</Text>
            </Pressable>
          ) : null}
          {secondaryAction ? (
            <Pressable
              accessibilityRole="button"
              onPress={secondaryAction.onPress}
              style={styles.secondaryAction}
            >
              {secondaryAction.icon ? (
                <Ionicons name={secondaryAction.icon} size={17} color={colors.text} />
              ) : null}
              <Text style={styles.secondaryActionText}>{secondaryAction.label}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 42,
    paddingHorizontal: 24,
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  title: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  description: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
    marginTop: 7,
    maxWidth: 420,
  },
  actions: {
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  primaryAction: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.sharp,
    borderWidth: 1,
    borderColor: colors.primaryDark,
    backgroundColor: colors.primary,
    ...hardShadow,
  },
  actionPressed: {
    opacity: 0.82,
  },
  primaryActionText: {
    color: colors.onPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  secondaryAction: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: spacing.lg,
  },
  secondaryActionText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
});
