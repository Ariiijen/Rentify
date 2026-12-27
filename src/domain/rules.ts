/**
 * Rentify's business rules, in one place.
 *
 * Everything here is a pure function over plain data so the website, the app
 * and the booking transaction all compute the same answer. Screens must never
 * re-implement these sums inline.
 */
import { addDays, diffDays, inclusiveDayCount, todayKey } from '@/domain/dates';
import type { Category } from '@/domain/categories';
import type {
  Booking,
  BookingPiece,
  BookingStage,
  ItemTypeRules,
} from '@/types';
import { BOOKING_STAGE_LABELS, BOOKING_STAGES } from '@/types';

/** Applied when a clothing type has no saved rule yet. */
export const DEFAULT_TYPE_RULES: Omit<ItemTypeRules, 'type'> = {
  lateFeePerDay: 200,
  bufferDays: 1,
};

export type TypeRulesMap = Partial<Record<Category | string, ItemTypeRules>>;

/** The saved rule for a clothing type, or the default when none exists. */
export function rulesForType(
  type: string | null | undefined,
  rules: TypeRulesMap,
): Omit<ItemTypeRules, 'type'> {
  const saved = type ? rules[type] : undefined;
  return {
    lateFeePerDay: saved?.lateFeePerDay ?? DEFAULT_TYPE_RULES.lateFeePerDay,
    bufferDays: saved?.bufferDays ?? DEFAULT_TYPE_RULES.bufferDays,
  };
}

/** Billable days for a rental. Inclusive, so a same-day rental is 1 day. */
export function rentalDays(startDate: string, endDate: string): number {
  return inclusiveDayCount(startDate, endDate);
}

export function rentalTotal(
  pricePerDay: number,
  startDate: string,
  endDate: string,
): number {
  return pricePerDay * rentalDays(startDate, endDate);
}

/**
 * Free days after the return date before any late fee starts.
 *
 * The shop gives every rental the same week, so this is one shop-wide number
 * rather than a per-type rule. Bookings snapshot it like their other rules,
 * so changing it here never re-prices a rental that already ran.
 */
export const RETURN_GRACE_DAYS = 7;

/**
 * Last day a return is still free. The first chargeable day is the one after.
 */
export function returnDeadline(
  endDate: string,
  graceDays: number = RETURN_GRACE_DAYS,
): string {
  return addDays(endDate, Math.max(0, graceDays));
}

/**
 * Last day the item stays off the shelf: the grace week, then the cleaning
 * buffer. Another booking may not start on or before this day, because until
 * the grace period is up the piece might still be with the last customer.
 */
export function blockedUntil(
  endDate: string,
  bufferDays: number,
  graceDays: number = RETURN_GRACE_DAYS,
): string {
  return addDays(returnDeadline(endDate, graceDays), Math.max(0, bufferDays));
}

/**
 * Days a return is overdue, counted from the end of the grace period. Zero
 * when returned on time, early or inside the grace week.
 */
export function daysLate(
  endDate: string,
  returnedOn: string,
  graceDays: number = RETURN_GRACE_DAYS,
): number {
  return Math.max(0, diffDays(returnDeadline(endDate, graceDays), returnedOn));
}

/** days late x the daily fee for that clothing type. */
export function calcLateFee(
  endDate: string,
  returnedOn: string,
  lateFeePerDay: number,
  graceDays: number = RETURN_GRACE_DAYS,
): number {
  const late = daysLate(endDate, returnedOn, graceDays);
  if (late === 0) return 0;
  return late * Math.max(0, lateFeePerDay);
}

/** Days of grace still left, or 0 once the deadline has passed. */
export function graceDaysLeft(
  endDate: string,
  reference: string = todayKey(),
  graceDays: number = RETURN_GRACE_DAYS,
): number {
  return Math.max(0, diffDays(reference, returnDeadline(endDate, graceDays)));
}

/** True when a rental is past its return date but still inside the grace week. */
export function isInGracePeriod(
  booking: Pick<Booking, 'endDate' | 'graceDays' | 'status'>,
  reference: string = todayKey(),
): boolean {
  if (booking.status === 'returned' || booking.status === 'cancelled') return false;
  if (reference <= booking.endDate) return false;
  return daysLate(booking.endDate, reference, booking.graceDays ?? RETURN_GRACE_DAYS) === 0;
}

/**
 * Days until pickup (positive), 0 on the pickup day, negative once started.
 * `reference` defaults to today at the shop.
 */
export function daysUntil(dateKey: string, reference: string = todayKey()): number {
  return diffDays(reference, dateKey);
}

/**
 * Days the customer still has before the return date is reached.
 * Negative means the rental is already overdue.
 */
export function daysLeft(endDate: string, reference: string = todayKey()): number {
  return diffDays(reference, endDate);
}

/** Human summary for a customer's booking card. */
export function describeDaysLeft(
  endDate: string,
  reference: string = todayKey(),
  graceDays: number = RETURN_GRACE_DAYS,
): string {
  const left = daysLeft(endDate, reference);
  if (left > 1) return `${left} days left`;
  if (left === 1) return '1 day left';
  if (left === 0) return 'Due back today';

  const late = daysLate(endDate, reference, graceDays);
  if (late === 0) {
    // Past the return date but still free: say so, rather than calling it
    // overdue and worrying a customer who owes nothing.
    const grace = graceDaysLeft(endDate, reference, graceDays);
    return grace === 1 ? 'Grace period, 1 day left' : `Grace period, ${grace} days left`;
  }
  return late === 1 ? '1 day overdue' : `${late} days overdue`;
}

/**
 * A booking is at risk when it is still out and its return grace and cleaning
 * buffer would collide with the next booking's pickup. `nextPickupDate` is
 * the earliest start date of a later booking for the same item.
 */
export function isAtRisk(
  booking: Pick<Booking, 'endDate' | 'bufferDays' | 'graceDays' | 'stage' | 'status'>,
  nextPickupDate: string | null | undefined,
  reference: string = todayKey(),
): boolean {
  if (!nextPickupDate) return false;
  if (booking.status === 'returned' || booking.status === 'cancelled') return false;
  if (booking.stage === 'ready' || booking.stage === 'cleaning') return false;

  return diffDays(clearedOnFor(booking, reference), nextPickupDate) <= 0;
}

/**
 * The day this booking would free the item up, assuming an overdue rental
 * comes back today.
 */
function clearedOnFor(
  booking: Pick<Booking, 'endDate' | 'bufferDays' | 'graceDays'>,
  reference: string,
): string {
  const projectedReturn =
    diffDays(reference, booking.endDate) < 0 ? reference : booking.endDate;
  return blockedUntil(
    projectedReturn,
    booking.bufferDays ?? DEFAULT_TYPE_RULES.bufferDays,
    booking.graceDays ?? RETURN_GRACE_DAYS,
  );
}

/** Explains the at-risk warning to staff. */
export function describeAtRisk(
  booking: Pick<Booking, 'endDate' | 'bufferDays' | 'graceDays'>,
  nextPickupDate: string,
  reference: string = todayKey(),
): string {
  const clearedOn = clearedOnFor(booking, reference);
  return `The grace period and cleaning run to ${clearedOn} but the next pickup is ${nextPickupDate}.`;
}

/** The stage after `stage`, or null when already at the end of the board. */
export function nextStage(stage: BookingStage): BookingStage | null {
  const index = BOOKING_STAGES.indexOf(stage);
  if (index < 0 || index === BOOKING_STAGES.length - 1) return null;
  return BOOKING_STAGES[index + 1];
}

/** Label for the button that advances a card, e.g. "Mark Out". */
export function nextStageLabel(stage: BookingStage): string | null {
  const next = nextStage(stage);
  if (!next) return null;
  switch (next) {
    case 'out':
      return 'Hand over, mark Out';
    case 'returned':
      return 'Mark Returned';
    case 'cleaning':
      return 'Send to Cleaning';
    case 'ready':
      return 'Mark Ready';
    default:
      return 'Move to next stage';
  }
}

/** The board stage implied by a booking's approval status. */
export function stageForBooking(booking: Pick<Booking, 'status' | 'stage'>): BookingStage {
  if (booking.stage) return booking.stage;
  switch (booking.status) {
    case 'pickedUp':
    case 'ongoing':
      return 'out';
    case 'returned':
      return 'returned';
    default:
      return 'reserved';
  }
}

/**
 * Columns on the shop's status board.
 *
 * `pending` is not a stage — a request has not been approved yet, so it has no
 * place in the physical flow — but it belongs on the board so staff can see
 * the whole queue in one place rather than two screens.
 */
export type BoardColumn = 'pending' | BookingStage;

export const BOARD_COLUMNS: readonly BoardColumn[] = ['pending', ...BOOKING_STAGES] as const;

export const BOARD_COLUMN_LABELS: Record<BoardColumn, string> = {
  pending: 'Pending',
  ...BOOKING_STAGE_LABELS,
};

/** Which column a booking belongs in, or null when it is off the board. */
export function columnForBooking(
  booking: Pick<Booking, 'status' | 'stage'>,
): BoardColumn | null {
  if (booking.status === 'cancelled') return null;
  if (booking.status === 'pending') return 'pending';
  return stageForBooking(booking);
}

/** Pieces the customer did not bring back. */
export function missingPieces(pieces: BookingPiece[] | undefined): string[] {
  if (!pieces) return [];
  return pieces
    .filter((piece) => piece.presentOnReturn === false || piece.condition === 'missing')
    .map((piece) => piece.name);
}

export function damagedPieces(pieces: BookingPiece[] | undefined): string[] {
  if (!pieces) return [];
  return pieces.filter((piece) => piece.condition === 'damaged').map((piece) => piece.name);
}

/**
 * Builds a fresh checklist from an item's set pieces.
 *
 * `replacementPrice` is the cost of replacing the whole set. It is split
 * evenly across the pieces, with any remainder on the first, so staff have a
 * figure to quote when one piece of a set does not come back.
 */
export function checklistFromSetPieces(
  setPieces: string[] | undefined,
  replacementPrice?: number,
): BookingPiece[] {
  const names = setPieces?.filter((name) => name.trim().length > 0) ?? [];
  // An item with no recorded pieces is still one physical garment.
  const effective = names.length > 0 ? names : ['Main garment'];

  const total = Math.max(0, Math.round(replacementPrice ?? 0));
  const share = Math.floor(total / effective.length);
  const remainder = total - share * effective.length;

  return effective.map((name, index) => ({
    name,
    presentAtPickup: false,
    presentOnReturn: false,
    ...(total > 0 ? { replacementPrice: share + (index === 0 ? remainder : 0) } : {}),
  }));
}

/** What the pieces that did not come back would cost to replace. */
export function replacementTotal(pieces: BookingPiece[] | undefined): number {
  return (pieces ?? [])
    .filter((piece) => piece.presentOnReturn === false || piece.condition === 'missing')
    .reduce((sum, piece) => sum + Math.max(0, piece.replacementPrice ?? 0), 0);
}

export interface BookingCharges {
  rentalDays: number;
  rental: number;
  deposit: number;
  lateFee: number;
  damageFee: number;
  /** What the customer owes in total, excluding the refundable deposit. */
  total: number;
}

/** The single place a booking's money is added up. */
export function calcCharges(input: {
  pricePerDay: number;
  deposit: number;
  startDate: string;
  endDate: string;
  returnedOn?: string | null;
  lateFeePerDay: number;
  graceDays?: number;
  damageFee?: number;
  /**
   * What staff settled on at the counter, after any discount or waiver. When
   * present it replaces the computed fee, because the shop's decision is the
   * one the customer actually pays.
   */
  lateFeeOverride?: number | null;
}): BookingCharges {
  const days = rentalDays(input.startDate, input.endDate);
  const rental = input.pricePerDay * days;
  const computed = input.returnedOn
    ? calcLateFee(input.endDate, input.returnedOn, input.lateFeePerDay, input.graceDays)
    : 0;
  const lateFee =
    input.lateFeeOverride === null || input.lateFeeOverride === undefined
      ? computed
      : Math.max(0, input.lateFeeOverride);
  const damageFee = Math.max(0, input.damageFee ?? 0);
  return {
    rentalDays: days,
    rental,
    deposit: input.deposit,
    lateFee,
    damageFee,
    total: rental + lateFee + damageFee,
  };
}

/**
 * The late fee after the counter's adjustments: a percentage off, a peso
 * amount off, or waived entirely. Staff can only ever reduce a fee here.
 */
export function adjustLateFee(
  computed: number,
  adjustment: { waived?: boolean; discountPercent?: number; discountAmount?: number },
): number {
  if (adjustment.waived) return 0;
  const percent = Math.min(100, Math.max(0, adjustment.discountPercent ?? 0));
  const afterPercent = computed * (1 - percent / 100);
  const amount = Math.max(0, adjustment.discountAmount ?? 0);
  return Math.max(0, Math.round(afterPercent - amount));
}

/**
 * What the shop keeps back from the deposit, and what goes home with the
 * customer. A fee larger than the deposit leaves a balance still owed.
 */
export function settleDeposit(input: {
  deposit: number;
  lateFee: number;
  damageFee: number;
}): { withheld: number; refund: number; stillOwed: number } {
  const owed = Math.max(0, input.lateFee) + Math.max(0, input.damageFee);
  const deposit = Math.max(0, input.deposit);
  const withheld = Math.min(deposit, owed);
  return { withheld, refund: deposit - withheld, stillOwed: owed - withheld };
}
