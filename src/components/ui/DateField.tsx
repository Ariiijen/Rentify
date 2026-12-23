import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { DatePickerButton } from '@/components/ui/date-picker-button';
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
 * Date entry as a `YYYY-MM-DD` field. The text stays typable everywhere, and
 * the calendar button beside it opens the system picker on a phone or the
 * browser's own calendar on the website.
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

  return (
    <View style={[styles.container, style]}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.inputRow}>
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
          style={[
            styles.input,
            styles.inputWithPicker,
            focused && styles.focused,
            message && styles.invalid,
          ]}
        />
        <DatePickerButton label={label} value={value} onChange={onChangeText} />
      </View>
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
  inputRow: {
    justifyContent: 'center',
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
  /** Room for the calendar button, which sits over the right-hand edge. */
  inputWithPicker: {
    paddingRight: 44,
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
