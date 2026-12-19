/**
 * Date helpers shared by the website and the app.
 *
 * Bookings are stored as plain `YYYY-MM-DD` keys rather than timestamps: a
 * rental day is a calendar day at the shop, not an instant. Every conversion
 * here is anchored to Asia/Manila so a customer booking late at night and staff
 * opening the board the next morning agree on which day it is.
 */

export const SHOP_TIME_ZONE = 'Asia/Manila';

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const displayFormatter = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'UTC',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

const weekdayFormatter = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'UTC',
  weekday: 'short',
});

const monthFormatter = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'UTC',
  month: 'long',
  year: 'numeric',
});

/** True when `value` is a real calendar date written as `YYYY-MM-DD`. */
export function isValidDateKey(value: string | null | undefined): value is string {
  if (!value || !DATE_KEY_PATTERN.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  if (month < 1 || month > 12 || day < 1) return false;
  // Round-tripping catches impossible dates such as 2026-02-31.
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function assertDateKey(value: string, label = 'date'): void {
  if (!isValidDateKey(value)) {
    throw new Error(`Invalid ${label}: expected YYYY-MM-DD, received "${value}"`);
  }
}

/**
 * Parsed to UTC midnight. Date keys carry no time, so anchoring them to UTC
 * keeps arithmetic free of daylight-saving and local-offset drift.
 */
export function parseDateKey(key: string): Date {
  assertDateKey(key);
  const [year, month, day] = key.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

export function formatDateKey(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Today's calendar date at the shop, regardless of the device's time zone. */
export function todayKey(now: Date = new Date()): string {
  // en-CA renders as YYYY-MM-DD, which is already the key format.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: SHOP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function addDays(key: string, days: number): string {
  const date = parseDateKey(key);
  date.setUTCDate(date.getUTCDate() + days);
  return formatDateKey(date);
}

/** Whole days from `fromKey` to `toKey`. Negative when `toKey` is earlier. */
export function diffDays(fromKey: string, toKey: string): number {
  const from = parseDateKey(fromKey).getTime();
  const to = parseDateKey(toKey).getTime();
  return Math.round((to - from) / 86_400_000);
}

/**
 * Every date key from `startKey` to `endKey` inclusive. Both ends count as
 * occupied days because the item is off the shelf on its return day too.
 */
export function eachDay(startKey: string, endKey: string): string[] {
  assertDateKey(startKey, 'start date');
  assertDateKey(endKey, 'end date');
  if (diffDays(startKey, endKey) < 0) return [];

  const days: string[] = [];
  let cursor = startKey;
  while (diffDays(cursor, endKey) >= 0) {
    days.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return days;
}

/** Inclusive day count, so a same-day rental is 1 day and not 0. */
export function inclusiveDayCount(startKey: string, endKey: string): number {
  const span = diffDays(startKey, endKey);
  return span < 0 ? 0 : span + 1;
}

/** True when the two inclusive ranges share at least one day. */
export function rangesOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string,
): boolean {
  return startA <= endB && endA >= startB;
}

/** e.g. "Nov 28, 2026" */
export function formatDisplayDate(key: string): string {
  if (!isValidDateKey(key)) return key ?? '';
  return displayFormatter.format(parseDateKey(key));
}

/** e.g. "Sat, Nov 28, 2026" */
export function formatDisplayDateWithWeekday(key: string): string {
  if (!isValidDateKey(key)) return key ?? '';
  const date = parseDateKey(key);
  return `${weekdayFormatter.format(date)}, ${displayFormatter.format(date)}`;
}

/** e.g. "Nov 28 - Dec 1, 2026" */
export function formatDateRange(startKey: string, endKey: string): string {
  if (!isValidDateKey(startKey) || !isValidDateKey(endKey)) {
    return `${startKey ?? ''} - ${endKey ?? ''}`;
  }
  return `${formatDisplayDate(startKey)} - ${formatDisplayDate(endKey)}`;
}

/** The first day of the month containing `key`. */
export function startOfMonth(key: string): string {
  assertDateKey(key);
  return `${key.slice(0, 7)}-01`;
}

/** Moves whole months, clamping to the first of the month. */
export function addMonths(key: string, months: number): string {
  const date = parseDateKey(startOfMonth(key));
  date.setUTCMonth(date.getUTCMonth() + months);
  return formatDateKey(date);
}

export function daysInMonth(key: string): number {
  const date = parseDateKey(startOfMonth(key));
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
}

/** 0 for Sunday through 6 for Saturday, used to pad a calendar grid. */
export function weekdayIndex(key: string): number {
  return parseDateKey(key).getUTCDay();
}

/** e.g. "December 2026" */
export function formatMonthLabel(key: string): string {
  if (!isValidDateKey(key)) return key ?? '';
  return monthFormatter.format(parseDateKey(key));
}

/** Every date key of the month containing `key`. */
export function eachDayOfMonth(key: string): string[] {
  const first = startOfMonth(key);
  return eachDay(first, addDays(first, daysInMonth(key) - 1));
}
