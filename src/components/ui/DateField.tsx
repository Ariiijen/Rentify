import { useState } from 'react';
import { Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { colors, radius, spacing } from '@/constants/rentify-theme';
import { formatDisplayDateWithWeekday, isValidDateKey } from '@/domain/dates';

interface DateFieldProps {
  label: string;
  /** A `YYYY-MM-DD` key, or an empty string while the field is incomplete. */
  value: string;
  onChangeText: (value: string) => void;
  onBlur?: () => void;
  error?: string;
  /** Hides the parsed-date confirmation line. */
  hideHint?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Date entry as a plain `YYYY-MM-DD` text field. On the web this renders a
 * native `<input type="date">` picker; on phones it stays a keyboard field so
 * no extra native module is required.
 */
export function DateField({
  label,
  value,
  onChangeText,
  onBlur,
  error,
  hideHint = false,
  style,
}: DateFieldProps) {
  const [focused, setFocused] = useState(false);

  const touched = value.length > 0;
  const malformed = touched && !isValidDateKey(value);
  const message = error ?? (malformed ? 'Use the format YYYY-MM-DD.' : undefined);

  // react-native-web forwards unknown props to the DOM node, which lets one
  // component give the website a real date picker.
  const webProps =
    Platform.OS === 'web' ? ({ type: 'date' } as unknown as Record<string, unknown>) : {};

  return (
    <View style={[styles.container, style]}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          onBlur?.();
        }}
        placeholder="YYYY-MM-DD"
        placeholderTextColor={colors.muted}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="numbers-and-punctuation"
        maxLength={10}
        style={[styles.input, focused && styles.focused, message && styles.invalid]}
        {...webProps}
      />
      {message ? (
        <Text style={styles.error}>{message}</Text>
      ) : !hideHint && isValidDateKey(value) ? (
        <Text style={styles.hint}>{formatDisplayDateWithWeekday(value)}</Text>
      ) : null}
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
  input: {
    minHeight: 44,
    borderRadius: radius.sharp,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.sm + 2,
    color: colors.text,
    fontSize: 14,
  },
  focused: {
    borderColor: colors.text,
  },
  invalid: {
    borderColor: colors.danger,
  },
  error: {
    color: colors.danger,
    fontSize: 13,
  },
  hint: {
    color: colors.muted,
    fontSize: 12,
  },
});
