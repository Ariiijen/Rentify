import { useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Ionicons } from '@expo/vector-icons';

import { colors, radius } from '@/constants/rentify-theme';

export interface DatePickerButtonProps {
  label: string;
  /** A `YYYY-MM-DD` key, or an empty string while the field is incomplete. */
  value: string;
  onChange: (key: string) => void;
}

/**
 * The system calendar reads and writes dates in the device's own time zone,
 * while `@/domain/dates` anchors every key to UTC midnight so that booking
 * arithmetic cannot drift. Converting through local calendar parts keeps the
 * day the renter tapped the day that gets stored.
 */
function toLocalDate(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function fromLocalDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * The calendar shortcut beside a date field on phones. The website gets a
 * real `<input type="date">` from the browser, so the web build resolves this
 * to a stub and never pulls the native module into the bundle.
 */
export function DatePickerButton({ label, value, onChange }: DatePickerButtonProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Pick ${label.toLowerCase()} from a calendar`}
        onPress={() => setOpen(true)}
        hitSlop={8}
        style={styles.button}
      >
        <Ionicons name="calendar-outline" size={18} color={colors.muted} />
      </Pressable>

      {open ? (
        <DateTimePicker
          mode="date"
          value={/^\d{4}-\d{2}-\d{2}$/.test(value) ? toLocalDate(value) : new Date()}
          onChange={(event, picked) => {
            setOpen(false);
            if (event.type === 'set' && picked) onChange(fromLocalDate(picked));
          }}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  button: {
    position: 'absolute',
    right: 4,
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
