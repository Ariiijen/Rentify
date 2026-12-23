import { createElement, useRef } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { colors, radius } from '@/constants/rentify-theme';
import type { DatePickerButtonProps } from './date-picker-button';

/**
 * The calendar shortcut beside a date field on the website.
 *
 * react-native-web does not forward an arbitrary `type` to the DOM node, so a
 * TextInput can never become `<input type="date">` however it is asked. This
 * renders a real one instead — one pixel across and invisible, parked under
 * the button so the browser's calendar drops open beneath the field — and the
 * button asks it to open. Typing in the field beside it still works.
 *
 * The input has to stay rendered rather than hidden: a browser refuses to
 * open a calendar for something it is not drawing.
 */
export function DatePickerButton({ label, value, onChange }: DatePickerButtonProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  const openCalendar = () => {
    const input = inputRef.current;
    if (!input) return;
    // Every current browser has `showPicker`; focusing is what the rest get,
    // which at least puts the caret in a field the browser knows is a date.
    if (typeof input.showPicker === 'function') {
      input.showPicker();
    } else {
      input.focus();
    }
  };

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Pick ${label.toLowerCase()} from a calendar`}
        onPress={openCalendar}
        hitSlop={8}
        style={styles.button}
      >
        <Ionicons name="calendar-outline" size={18} color={colors.muted} />
      </Pressable>

      {createElement('input', {
        ref: inputRef,
        type: 'date',
        // A half-typed key is not a date the input can hold, so it shows
        // empty until the field beside it makes sense.
        value: /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '',
        onChange: (event: { target: { value: string } }) => onChange(event.target.value),
        tabIndex: -1,
        'aria-hidden': true,
        style: {
          position: 'absolute',
          right: 12,
          bottom: 0,
          width: 1,
          height: 1,
          padding: 0,
          border: 'none',
          opacity: 0,
          pointerEvents: 'none',
        },
      })}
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
