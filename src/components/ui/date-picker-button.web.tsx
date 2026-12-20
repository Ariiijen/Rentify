import type { DatePickerButtonProps } from './date-picker-button';

/**
 * The website renders the field as `<input type="date">`, which already opens
 * the browser's own calendar. Nothing to add, and this keeps the native
 * picker module out of the web bundle.
 */
export function DatePickerButton(_props: DatePickerButtonProps) {
  return null;
}
