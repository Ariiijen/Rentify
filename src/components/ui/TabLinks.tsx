import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { colors, spacing } from '@/constants/rentify-theme';

interface TabLinksProps<T extends string> {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  /** Stacks the tabs instead of laying them in a row, for side navigation. */
  vertical?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Text tabs underlined in ink, the design's navigation for categories and for
 * the account pages. Deliberately not the chip picker in `Select`: these pick
 * a view to look at, not a value to submit.
 */
export function TabLinks<T extends string>({
  options,
  value,
  onChange,
  vertical = false,
  style,
}: TabLinksProps<T>) {
  const tabs = options.map((option) => {
    const active = option.value === value;
    return (
      <Pressable
        key={option.value}
        accessibilityRole="tab"
        accessibilityState={{ selected: active }}
        onPress={() => onChange(option.value)}
        style={[styles.tab, active && styles.tabActive, vertical && styles.tabVertical]}
      >
        <Text style={[styles.label, active && styles.labelActive]}>{option.label}</Text>
      </Pressable>
    );
  });

  if (vertical) {
    return <View style={[styles.column, style]}>{tabs}</View>;
  }

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
      style={style}
    >
      {tabs}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: {
    flexGrow: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: spacing.xl,
    paddingHorizontal: spacing.xs,
  },
  column: {
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  tab: {
    minHeight: 38,
    justifyContent: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabVertical: { minHeight: 32 },
  tabActive: {
    borderBottomColor: colors.text,
  },
  label: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: '500',
  },
  labelActive: {
    color: colors.text,
    fontWeight: '700',
  },
});
