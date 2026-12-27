/**
 * Availability maths for a single item.
 *
 * A booking occupies its rental days, the return grace period, and the
 * cleaning buffer days that follow. Each is represented as an `itemLocks`
 * document per calendar day, so "is this item free?" is a set-membership
 * question rather than a range comparison that each screen could get subtly
 * wrong.
 */
import { addDays, eachDay, formatDateRange, isValidDateKey, todayKey } from '@/domain/dates';
import { RETURN_GRACE_DAYS, blockedUntil, returnDeadline } from '@/domain/rules';
import { itemLockId } from '@/types';
import type { Booking, ItemLock } from '@/types';

export interface RequestedRange {
  startDate: string;
  endDate: string;
  /** Cleaning days held after the grace period. */
  bufferDays: number;
  /** Free days the customer has to return, held because the piece may be out. */
  graceDays?: number;
}

export interface PlannedLock {
  id: string;
  date: string;
  kind: ItemLock['kind'];
}

/**
 * Every lock a booking needs: its rental days, then the grace days the
 * customer has to bring it back, then the cleaning buffer.
 *
 * Grace days are held because the piece may genuinely still be with the
 * customer during them — a free return window is not an available window.
 * The ids are deterministic, which is what lets a transaction check for
 * conflicts by document id instead of running a query.
 */
export function planLocks(itemId: string, range: RequestedRange): PlannedLock[] {
  const rentalDayKeys = eachDay(range.startDate, range.endDate);
  const grace = Math.max(0, range.graceDays ?? RETURN_GRACE_DAYS);
  const buffer = Math.max(0, range.bufferDays);

  const deadline = returnDeadline(range.endDate, grace);
  const graceDayKeys = grace > 0 ? eachDay(addDays(range.endDate, 1), deadline) : [];
  const bufferDayKeys =
    buffer > 0 ? eachDay(addDays(deadline, 1), blockedUntil(range.endDate, buffer, grace)) : [];

  return [
    ...rentalDayKeys.map((date) => ({ id: itemLockId(itemId, date), date, kind: 'rental' as const })),
    ...graceDayKeys.map((date) => ({ id: itemLockId(itemId, date), date, kind: 'grace' as const })),
    ...bufferDayKeys.map((date) => ({ id: itemLockId(itemId, date), date, kind: 'buffer' as const })),
  ];
}

export type RangeProblem =
  | 'invalid-start'
  | 'invalid-end'
  | 'end-before-start'
  | 'start-in-past';

/** Validates a requested range before any network call. */
export function validateRange(
  startDate: string,
  endDate: string,
  options: { allowPast?: boolean; reference?: string } = {},
): RangeProblem | null {
  if (!isValidDateKey(startDate)) return 'invalid-start';
  if (!isValidDateKey(endDate)) return 'invalid-end';
  if (endDate < startDate) return 'end-before-start';
  if (!options.allowPast && startDate < (options.reference ?? todayKey())) {
    return 'start-in-past';
  }
  return null;
}

export function describeRangeProblem(problem: RangeProblem): string {
  switch (problem) {
    case 'invalid-start':
      return 'Enter a valid pickup date using YYYY-MM-DD.';
    case 'invalid-end':
      return 'Enter a valid return date using YYYY-MM-DD.';
    case 'end-before-start':
      return 'The return date must be on or after the pickup date.';
    case 'start-in-past':
      return 'Pick a pickup date from today onwards.';
    default:
      return 'Check the dates and try again.';
  }
}

export interface Conflict {
  /** Dates the item is already committed to, within the requested range. */
  dates: string[];
  /** Ids of the bookings holding those dates, when known. */
  bookingIds: string[];
  /**
   * True when the clash is only with the days held after a rental — the
   * grace week or the cleaning buffer — rather than with the rental itself.
   */
  holdOnly: boolean;
}

/**
 * Compares the planned locks against locks that already exist.
 * `existing` normally comes from reading the planned ids inside a transaction.
 */
export function findConflict(
  planned: PlannedLock[],
  existing: Pick<ItemLock, 'date' | 'bookingId' | 'kind'>[],
  options: { ignoreBookingId?: string } = {},
): Conflict | null {
  const relevant = existing.filter(
    (lock) => !options.ignoreBookingId || lock.bookingId !== options.ignoreBookingId,
  );
  if (relevant.length === 0) return null;

  const plannedDates = new Set(planned.map((lock) => lock.date));
  const clashes = relevant.filter((lock) => plannedDates.has(lock.date));
  if (clashes.length === 0) return null;

  return {
    dates: [...new Set(clashes.map((lock) => lock.date))].sort(),
    bookingIds: [...new Set(clashes.map((lock) => lock.bookingId).filter(Boolean))],
    holdOnly: clashes.every((lock) => lock.kind === 'buffer' || lock.kind === 'grace'),
  };
}

/** Staff-facing reason a booking was rejected. */
export function describeConflict(conflict: Conflict): string {
  const span =
    conflict.dates.length === 1
      ? conflict.dates[0]
      : formatDateRange(conflict.dates[0], conflict.dates[conflict.dates.length - 1]);

  return conflict.holdOnly
    ? `Those dates fall in the return window and cleaning days held after another rental (${span}). Choose a later pickup.`
    : `Those dates overlap an existing booking (${span}). Choose another range.`;
}

/** Statuses that no longer hold any dates. */
const RELEASED_STATUSES: Booking['status'][] = ['cancelled'];

export function holdsDates(booking: Pick<Booking, 'status'>): boolean {
  return !RELEASED_STATUSES.includes(booking.status);
}

/** A booking covers an item through either its single itemId or its lines. */
export function bookingCoversItem(
  booking: Pick<Booking, 'itemId' | 'items'>,
  itemId: string,
): boolean {
  if (booking.itemId === itemId) return true;
  return (booking.items ?? []).some((line) => line.itemId === itemId);
}

/**
 * Earliest pickup date of a later booking for the same item, used by the
 * at-risk check. Bookings that no longer hold dates are ignored.
 */
export function nextPickupAfter(
  bookings: Pick<Booking, 'id' | 'itemId' | 'items' | 'startDate' | 'status'>[],
  itemId: string,
  afterDate: string,
  excludeBookingId?: string,
): string | null {
  const upcoming = bookings
    .filter(
      (booking) =>
        bookingCoversItem(booking, itemId) &&
        booking.id !== excludeBookingId &&
        holdsDates(booking) &&
        booking.startDate > afterDate,
    )
    .map((booking) => booking.startDate)
    .sort();

  return upcoming[0] ?? null;
}

/** Date keys that are unavailable, for greying out a calendar. */
export function blockedDateSet(locks: Pick<ItemLock, 'date'>[]): Set<string> {
  return new Set(locks.map((lock) => lock.date));
}

/** What happens to a booking on one calendar day, for the shop calendar. */
export type DayRole = 'pickup' | 'return' | 'out' | 'grace' | 'cleaning';

export const DAY_ROLES: readonly DayRole[] = [
  'pickup',
  'return',
  'out',
  'grace',
  'cleaning',
] as const;

type CalendarBooking = Pick<
  Booking,
  'startDate' | 'endDate' | 'blockedUntil' | 'bufferDays' | 'graceDays' | 'status' | 'stage'
>;

/**
 * Where `dateKey` falls inside a booking, or null when the booking does not
 * touch that day. Grace days are the free return window; cleaning days are
 * the buffer held after it.
 */
export function dayRole(booking: CalendarBooking, dateKey: string): DayRole | null {
  if (!holdsDates(booking)) return null;
  if (dateKey === booking.startDate) return 'pickup';
  if (dateKey === booking.endDate) return 'return';
  if (dateKey > booking.startDate && dateKey < booking.endDate) return 'out';
  if (dateKey < booking.startDate) return null;

  const grace = booking.graceDays ?? RETURN_GRACE_DAYS;
  const deadline = returnDeadline(booking.endDate, grace);
  if (dateKey <= deadline) return 'grace';

  const clearedOn =
    booking.blockedUntil ?? blockedUntil(booking.endDate, booking.bufferDays ?? 0, grace);
  if (dateKey <= clearedOn) return 'cleaning';
  return null;
}

/** Groups a shop's bookings by what each one is doing on `dateKey`. */
export function activityForDay<T extends CalendarBooking>(
  bookings: T[],
  dateKey: string,
): Record<DayRole, T[]> {
  const grouped: Record<DayRole, T[]> = {
    pickup: [],
    return: [],
    out: [],
    grace: [],
    cleaning: [],
  };
  bookings.forEach((booking) => {
    const role = dayRole(booking, dateKey);
    if (role) grouped[role].push(booking);
  });
  return grouped;
}

/**
 * The colour a calendar cell takes for one booking on one day.
 *
 * Keyed to `stageColors`, so the grid, the legend and the status board all
 * speak the same visual language.
 */
export type CalendarTone =
  | 'pending'
  | 'reserved'
  | 'out'
  | 'returned'
  | 'grace'
  | 'cleaning'
  | 'late';

export function calendarTone(
  booking: CalendarBooking,
  dateKey: string,
  reference: string = todayKey(),
): CalendarTone | null {
  const role = dayRole(booking, dateKey);
  if (!role) return null;
  if (booking.status === 'pending') return 'pending';
  if (booking.status === 'returned') return role === 'cleaning' ? 'cleaning' : 'returned';
  if (role === 'cleaning') return 'cleaning';

  if (role === 'grace') {
    // Past the free window and still not back: the piece is late from here.
    const deadline = returnDeadline(booking.endDate, booking.graceDays ?? RETURN_GRACE_DAYS);
    return reference > deadline ? 'late' : 'grace';
  }

  const out =
    booking.stage === 'out' ||
    booking.status === 'pickedUp' ||
    booking.status === 'ongoing';
  return out ? 'out' : 'reserved';
}

/** True when none of the requested days appear in `blocked`. */
export function isRangeFree(
  itemId: string,
  range: RequestedRange,
  blocked: Set<string>,
): boolean {
  return planLocks(itemId, range).every((lock) => !blocked.has(lock.date));
}
