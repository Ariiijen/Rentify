import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { colors, radius, spacing } from '@/constants/rentify-theme';

export interface SelectOption<T extends string> {
  value: T;
  label: string;
}

interface SelectProps<T extends string> {
  label?: string;
  options: readonly SelectOption<T>[] | readonly T[];
  value: T | null;
  onChange: (value: T) => void;
  /** Lays the chips out in a single scrollable row instead of wrapping. */
  horizontal?: boolean;
  error?: string;
  style?: StyleProp<ViewStyle>;
}

function normalize<T extends string>(
  options: readonly SelectOption<T>[] | readonly T[],
): SelectOption<T>[] {
  return options.map((option) =>
    typeof option === 'string' ? { value: option, label: option } : option,
  );
}

/**
 * Chip-style picker. Used instead of a native picker so the same control works
 * on the website and on phones without extra native modules.
 */
export function Select<T extends string>({
  label,
  options,
  value,
  onChange,
  horizontal = false,
  error,
  style,
}: SelectProps<T>) {
  const items = normalize(options);

  const chips = items.map((option) => {
    const selected = option.value === value;
    return (
      <Pressable
        key={option.value}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        onPress={() => onChange(option.value)}
        style={({ pressed }) => [
          styles.chip,
          selected && styles.chipSelected,
          pressed && styles.chipPressed,
        ]}
      >
        <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
          {option.label}
        </Text>
      </Pressable>
    );
  });

  return (
    <View style={[styles.container, style]}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      {horizontal ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.row}
        >
          {chips}
        </ScrollView>
      ) : (
        <View style={styles.wrap}>{chips}</View>
      )}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.sm - 1,
  },
  label: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '500',
  },
  wrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingRight: spacing.xs,
  },
  chip: {
    minHeight: 38,
    justifyContent: 'center',
    borderRadius: radius.sharp,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  chipSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipPressed: {
    opacity: 0.85,
  },
  chipText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '600',
  },
  chipTextSelected: {
    color: colors.onPrimary,
  },
  error: {
    color: colors.danger,
    fontSize: 13,
  },
});
