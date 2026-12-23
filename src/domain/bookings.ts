/**
 * The only way a booking is created or moved through its lifecycle.
 *
 * Both the customer reservation flow and the staff walk-in form call
 * `createBooking`, so the website, the app and the shop counter cannot drift
 * apart. Availability is enforced inside a Firestore transaction over
 * `itemLocks`: the locks are read by document id and written in the same
 * transaction, so two simultaneous requests for the same day cannot both
 * succeed - the loser is retried by Firestore and then sees the conflict.
 */
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { DocumentReference, Transaction } from 'firebase/firestore';

import { db } from '../../firebaseConfig';
import {
  describeConflict,
  describeRangeProblem,
  findConflict,
  planLocks,
  validateRange,
} from '@/domain/availability';
import type { Conflict } from '@/domain/availability';
import { addDays, todayKey } from '@/domain/dates';
import {
  RETURN_GRACE_DAYS,
  blockedUntil,
  calcLateFee,
  checklistFromSetPieces,
  daysLate,
  missingPieces,
  nextStage,
  rentalDays,
  rulesForType,
  settleDeposit,
  stageForBooking,
} from '@/domain/rules';
import type { TypeRulesMap } from '@/domain/rules';
import type {
  Booking,
  BookingPiece,
  BookingSource,
  BookingStage,
  BookingStatus,
  CartItem,
  DepositMethod,
  ItemLock,
} from '@/types';
import { itemLockId } from '@/types';

/** Firestore allows 500 writes per transaction; stay clear of the ceiling. */
const MAX_LOCKS_PER_BOOKING = 450;
/** Guards against a typo such as a year-long rental locking the calendar. */
const MAX_RENTAL_DAYS = 90;

export interface BookingLineInput {
  itemId: string;
  name: string;
  /** Clothing type, used to resolve the late-fee and buffer rules. */
  type: string;
  /** Price per day. */
  price: number;
  deposit: number;
  size: string;
  photoUrl?: string;
  setPieces?: string[];
  /** What the whole set costs to replace, split across its pieces. */
  replacementPrice?: number;
}

export interface CreateBookingInput {
  userId: string;
  shopId: string;
  customerName: string;
  customerPhone?: string;
  startDate: string;
  endDate: string;
  lines: BookingLineInput[];
  /** What the customer wants the shop to know about this rental. */
  note?: string;
  source: BookingSource;
  typeRules: TypeRulesMap;
  /** Walk-ins are taken at the counter, so they start confirmed. */
  status?: BookingStatus;
  /** Staff may back-date a walk-in that started earlier today. */
  allowPast?: boolean;
}

export interface LineConflict {
  itemId: string;
  itemName: string;
  conflict: Conflict;
}

/** Thrown when requested dates are already taken. Carries a staff-readable reason. */
export class UnavailableError extends Error {
  readonly conflicts: LineConflict[];

  constructor(conflicts: LineConflict[]) {
    const detail = conflicts
      .map(({ itemName, conflict }) => `${itemName}: ${describeConflict(conflict)}`)
      .join('\n');
    super(detail || 'Those dates are no longer available.');
    this.name = 'UnavailableError';
    this.conflicts = conflicts;
  }
}

/** Thrown for input the user can fix, such as a backwards date range. */
export class InvalidBookingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidBookingError';
  }
}

/** Resolves each line's rules and the locks it needs. */
function planBooking(input: CreateBookingInput) {
  const problem = validateRange(input.startDate, input.endDate, {
    allowPast: input.allowPast,
  });
  if (problem) throw new InvalidBookingError(describeRangeProblem(problem));

  if (input.lines.length === 0) {
    throw new InvalidBookingError('Add at least one item to the booking.');
  }
  const days = rentalDays(input.startDate, input.endDate);
  if (days > MAX_RENTAL_DAYS) {
    throw new InvalidBookingError(
      `A single booking cannot run longer than ${MAX_RENTAL_DAYS} days.`,
    );
  }

  const planned = input.lines.map((line) => {
    const rules = rulesForType(line.type, input.typeRules);
    return {
      line,
      rules,
      locks: planLocks(line.itemId, {
        startDate: input.startDate,
        endDate: input.endDate,
        bufferDays: rules.bufferDays,
        graceDays: RETURN_GRACE_DAYS,
      }),
    };
  });

  const lockCount = planned.reduce((total, entry) => total + entry.locks.length, 0);
  if (lockCount > MAX_LOCKS_PER_BOOKING) {
    throw new InvalidBookingError(
      'That booking covers too many item-days at once. Split it into separate bookings.',
    );
  }

  return { planned, days };
}

/**
 * Creates a pending reservation (or a confirmed walk-in) and claims every
 * calendar day it occupies, atomically.
 *
 * @throws {UnavailableError} when any day is already taken
 * @throws {InvalidBookingError} when the request itself is malformed
 */
export async function createBooking(input: CreateBookingInput): Promise<string> {
  const { planned, days } = planBooking(input);

  return runTransaction(db, async (transaction) => {
    // Every read happens before any write, as Firestore requires.
    const conflicts: LineConflict[] = [];

    for (const entry of planned) {
      const snapshots = await Promise.all(
        entry.locks.map((lock) => transaction.get(doc(db, 'itemLocks', lock.id))),
      );
      const existing = snapshots
        .filter((snapshot) => snapshot.exists())
        .map((snapshot) => snapshot.data() as ItemLock);

      const conflict = findConflict(entry.locks, existing);
      if (conflict) {
        conflicts.push({
          itemId: entry.line.itemId,
          itemName: entry.line.name,
          conflict,
        });
      }
    }

    if (conflicts.length > 0) throw new UnavailableError(conflicts);

    // Taken once, here, so the receipt can say where the money goes without
    // a second read wherever it is shown, and so a receipt pulled up a year
    // later still quotes the instructions that applied on the day. Read
    // before the writes below, as Firestore transactions require.
    const shopSnapshot = await transaction.get(doc(db, 'users', input.shopId));
    const shopPolicies = (shopSnapshot.data()?.policies ?? {}) as Record<string, unknown>;
    const paymentDetails =
      typeof shopPolicies.paymentDetails === 'string' ? shopPolicies.paymentDetails.trim() : '';

    const bookingRef = doc(collection(db, 'bookings'));

    const items: CartItem[] = planned.map(({ line, rules }) => ({
      itemId: line.itemId,
      name: line.name,
      type: line.type,
      price: line.price,
      deposit: line.deposit,
      size: line.size,
      photoUrl: line.photoUrl ?? '',
      shopId: input.shopId,
      startDate: input.startDate,
      endDate: input.endDate,
      setPieces: line.setPieces ?? [],
      ...(line.replacementPrice ? { replacementPrice: line.replacementPrice } : {}),
      lateFeePerDay: rules.lateFeePerDay,
      bufferDays: rules.bufferDays,
      graceDays: RETURN_GRACE_DAYS,
    }));

    const rentalSubtotal = items.reduce((sum, item) => sum + item.price * days, 0);
    const depositTotal = items.reduce((sum, item) => sum + (item.deposit ?? 0), 0);

    // Keeping two items late costs both daily rates, so the booking-level
    // rate is the sum of its lines.
    const lateFeePerDay = planned.reduce(
      (sum, entry) => sum + entry.rules.lateFeePerDay,
      0,
    );
    // The item that needs the longest cleaning hold decides when the whole
    // booking clears.
    const bufferDays = planned.reduce(
      (longest, entry) => Math.max(longest, entry.rules.bufferDays),
      0,
    );

    const pieces: BookingPiece[] = planned.flatMap(({ line }) =>
      checklistFromSetPieces(line.setPieces, line.replacementPrice).map((piece) => ({
        ...piece,
        name: planned.length > 1 ? `${line.name} - ${piece.name}` : piece.name,
      })),
    );

    const status: BookingStatus = input.status ?? 'pending';

    transaction.set(bookingRef, {
      userId: input.userId,
      shopId: input.shopId,
      customerName: input.customerName,
      ...(input.customerPhone ? { customerPhone: input.customerPhone } : {}),
      // Kept for the single-item screens that still read `itemId`.
      itemId: items[0].itemId,
      items,
      startDate: input.startDate,
      endDate: input.endDate,
      status,
      stage: 'reserved' satisfies BookingStage,
      source: input.source,
      total: rentalSubtotal,
      deposit: depositTotal,
      lateFeePerDay,
      bufferDays,
      graceDays: RETURN_GRACE_DAYS,
      ...(paymentDetails ? { paymentDetails } : {}),
      ...(input.note?.trim() ? { customerNote: input.note.trim() } : {}),
      blockedUntil: blockedUntil(input.endDate, bufferDays, RETURN_GRACE_DAYS),
      pieces,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (const entry of planned) {
      for (const lock of entry.locks) {
        transaction.set(doc(db, 'itemLocks', lock.id), {
          itemId: entry.line.itemId,
          bookingId: bookingRef.id,
          shopId: input.shopId,
          date: lock.date,
          kind: lock.kind,
          createdAt: serverTimestamp(),
        });
      }
    }

    return bookingRef.id;
  });
}

/**
 * Throws if any day this booking needs has since been claimed by another.
 *
 * A request can sit pending while another booking takes overlapping days, so
 * nobody - staff or admin - may confirm it without this check.
 *
 * @throws {UnavailableError} when another booking holds an overlapping day
 */
async function assertStillAvailable(bookingId: string): Promise<void> {
  const snapshot = await getDoc(doc(db, 'bookings', bookingId));
  if (!snapshot.exists()) throw new InvalidBookingError('That booking no longer exists.');
  const booking = { id: snapshot.id, ...snapshot.data() } as Booking;

  const conflicts: LineConflict[] = [];

  for (const line of booking.items ?? []) {
    const locks = planLocks(line.itemId, {
      startDate: booking.startDate,
      endDate: booking.endDate,
      bufferDays: line.bufferDays ?? booking.bufferDays ?? 0,
      graceDays: line.graceDays ?? booking.graceDays ?? RETURN_GRACE_DAYS,
    });
    const snapshots = await Promise.all(
      locks.map((lock) => getDoc(doc(db, 'itemLocks', lock.id))),
    );
    const existing = snapshots
      .filter((entry) => entry.exists())
      .map((entry) => entry.data() as ItemLock);

    // The booking's own locks are expected; only other bookings are a clash.
    const conflict = findConflict(locks, existing, { ignoreBookingId: bookingId });
    if (conflict) {
      conflicts.push({ itemId: line.itemId, itemName: line.name, conflict });
    }
  }

  if (conflicts.length > 0) throw new UnavailableError(conflicts);
}

/**
 * Re-checks availability before a reservation is confirmed.
 */
export async function confirmBooking(bookingId: string): Promise<void> {
  await assertStillAvailable(bookingId);

  const batch = writeBatch(db);
  batch.update(doc(db, 'bookings', bookingId), {
    status: 'confirmed' satisfies BookingStatus,
    stage: 'reserved' satisfies BookingStage,
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

/** Deletes every lock a booking holds, freeing those dates. */
async function releaseLocks(bookingId: string): Promise<void> {
  const held = await getDocs(
    query(collection(db, 'itemLocks'), where('bookingId', '==', bookingId)),
  );
  if (held.empty) return;

  const batch = writeBatch(db);
  held.docs.forEach((entry) => batch.delete(entry.ref));
  await batch.commit();
}

/** Declines a request and frees the dates it was holding. */
export async function declineBooking(bookingId: string, reason: string): Promise<void> {
  const trimmed = reason.trim();
  if (!trimmed) {
    throw new InvalidBookingError('Choose a reason so the customer knows why.');
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'bookings', bookingId), {
    status: 'cancelled' satisfies BookingStatus,
    declineReason: trimmed,
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
  await releaseLocks(bookingId);
}

export async function cancelBooking(bookingId: string, reason = 'Cancelled'): Promise<void> {
  await declineBooking(bookingId, reason);
}

/**
 * Takes back every calendar day a booking needs, creating any that are
 * missing, inside one transaction.
 *
 * Used when a cancelled booking is reinstated: its locks were deleted when it
 * was cancelled, so simply flipping the status would leave it holding nothing.
 *
 * @throws {UnavailableError} when another booking already holds one of the days
 */
async function reclaimLocks(bookingId: string): Promise<void> {
  const snapshot = await getDoc(doc(db, 'bookings', bookingId));
  if (!snapshot.exists()) throw new InvalidBookingError('That booking no longer exists.');
  const booking = { id: snapshot.id, ...snapshot.data() } as Booking;

  const planned = (booking.items ?? []).map((line) => ({
    line,
    locks: planLocks(line.itemId, {
      startDate: booking.startDate,
      endDate: booking.endDate,
      bufferDays: line.bufferDays ?? booking.bufferDays ?? 0,
      graceDays: line.graceDays ?? booking.graceDays ?? RETURN_GRACE_DAYS,
    }),
  }));

  await runTransaction(db, async (transaction) => {
    const conflicts: LineConflict[] = [];
    const missing: { id: string; itemId: string; date: string; kind: string }[] = [];

    for (const entry of planned) {
      const snapshots = await Promise.all(
        entry.locks.map((lock) => transaction.get(doc(db, 'itemLocks', lock.id))),
      );
      const existing = snapshots
        .filter((lockDoc) => lockDoc.exists())
        .map((lockDoc) => lockDoc.data() as ItemLock);

      const conflict = findConflict(entry.locks, existing, { ignoreBookingId: bookingId });
      if (conflict) {
        conflicts.push({ itemId: entry.line.itemId, itemName: entry.line.name, conflict });
        continue;
      }

      entry.locks.forEach((lock, index) => {
        if (snapshots[index].exists()) return;
        missing.push({
          id: lock.id,
          itemId: entry.line.itemId,
          date: lock.date,
          kind: lock.kind,
        });
      });
    }

    if (conflicts.length > 0) throw new UnavailableError(conflicts);

    for (const lock of missing) {
      transaction.set(doc(db, 'itemLocks', lock.id), {
        itemId: lock.itemId,
        bookingId,
        shopId: booking.shopId,
        date: lock.date,
        kind: lock.kind,
        createdAt: serverTimestamp(),
      });
    }
  });
}

/** The statuses an admin may force a booking into. */
export type OverrideStatus = Extract<BookingStatus, 'pending' | 'confirmed' | 'cancelled'>;

export interface OverrideBookingInput {
  bookingId: string;
  status: OverrideStatus;
  /** Why the shop's decision is being changed. Required, and kept on the booking. */
  reason: string;
  adminId: string;
}

/** The shortest reason worth recording; the security rules enforce the same floor. */
const MIN_OVERRIDE_REASON = 4;

/**
 * Changes a booking the shop has got wrong, on an admin's authority.
 *
 * This goes through the same lock handling as the shop's own actions rather
 * than writing the status straight to Firestore: cancelling has to free the
 * dates, and confirming has to re-check that nobody else has taken them, or
 * an override would quietly create the double booking the rest of the system
 * exists to prevent.
 *
 * The reason is not optional. It is written onto the booking itself, so the
 * record carries its own explanation even if the audit log is never read.
 *
 * @throws {InvalidBookingError} when the reason is missing or too short
 * @throws {UnavailableError} when confirming would clash with another booking
 */
export async function overrideBooking(input: OverrideBookingInput): Promise<void> {
  const reason = input.reason.trim();
  if (reason.length < MIN_OVERRIDE_REASON) {
    throw new InvalidBookingError('Write a short reason for this override.');
  }

  // Reinstating a booking has to take the calendar days back. A booking the
  // shop cancelled no longer holds any, so checking availability is not
  // enough on its own - the locks have to be written again, and atomically,
  // or two admins reinstating at once could both succeed.
  if (input.status !== 'cancelled') await reclaimLocks(input.bookingId);

  const stamp = {
    overrideReason: reason,
    overriddenBy: input.adminId,
    overriddenAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.update(doc(db, 'bookings', input.bookingId), {
    status: input.status,
    // An overridden booking goes back to the start of the board: it has not
    // been handed over, whatever the shop had marked.
    stage: 'reserved' satisfies BookingStage,
    ...(input.status === 'cancelled' ? { declineReason: reason } : {}),
    ...stamp,
  });
  await batch.commit();

  if (input.status === 'cancelled') await releaseLocks(input.bookingId);
}

/** Records the handover and moves the booking to Out. */
export async function markPickedUp(
  bookingId: string,
  pieces: BookingPiece[],
  depositMethod?: DepositMethod,
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'bookings', bookingId), {
    status: 'pickedUp' satisfies BookingStatus,
    stage: 'out' satisfies BookingStage,
    pieces,
    ...(depositMethod ? { depositMethod } : {}),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

export interface RecordReturnInput {
  bookingId: string;
  /** Defaults to today at the shop. */
  returnedOn?: string;
  pieces: BookingPiece[];
  conditionNotes?: string;
  /** Charged on top of the automatic late fee. */
  damageFee?: number;
  /**
   * The daily rate staff settled on at the counter, when it differs from the
   * booking's snapshot. Used for the one-off cases a rule cannot anticipate.
   */
  lateFeePerDay?: number;
  /** The fee staff decided on, after any discount or waiver. */
  lateFee?: number;
  lateFeeWaived?: boolean;
  /** Why the fee was reduced or waived. Required whenever it was. */
  lateFeeNote?: string;
}

export interface ReturnOutcome {
  daysLate: number;
  /** What the rules worked out, before any counter adjustment. */
  lateFeeComputed: number;
  /** What the customer was actually charged. */
  lateFee: number;
  missing: string[];
  /** Deposit settlement, so the counter can hand back the right amount. */
  depositRefunded: number;
  depositWithheld: number;
  stillOwed: number;
}

/**
 * Records a return, computing the late fee from the booking's own rule
 * snapshot rather than asking staff to work it out.
 *
 * Staff may reduce or waive that fee at the counter, but they cannot raise
 * it: both figures are kept, so the books show what the rules said as well as
 * what the shop decided.
 */
export async function recordReturn(input: RecordReturnInput): Promise<ReturnOutcome> {
  const snapshot = await getDoc(doc(db, 'bookings', input.bookingId));
  if (!snapshot.exists()) throw new InvalidBookingError('That booking no longer exists.');
  const booking = { id: snapshot.id, ...snapshot.data() } as Booking;

  const returnedOn = input.returnedOn ?? todayKey();
  const grace = booking.graceDays ?? RETURN_GRACE_DAYS;
  const perDay = Math.max(0, input.lateFeePerDay ?? booking.lateFeePerDay ?? 0);

  const late = daysLate(booking.endDate, returnedOn, grace);
  const computed = calcLateFee(booking.endDate, returnedOn, perDay, grace);

  const waived = input.lateFeeWaived === true;
  const charged = waived ? 0 : Math.min(computed, Math.max(0, input.lateFee ?? computed));
  if (charged < computed && !input.lateFeeNote?.trim()) {
    throw new InvalidBookingError('Write a short reason for reducing the late fee.');
  }

  const damageFee = Math.max(0, input.damageFee ?? 0);
  const missing = missingPieces(input.pieces);
  const settlement = settleDeposit({
    deposit: booking.deposit ?? 0,
    lateFee: charged,
    damageFee,
  });

  const batch = writeBatch(db);
  batch.update(doc(db, 'bookings', input.bookingId), {
    status: 'returned' satisfies BookingStatus,
    // A return goes to the Returned column; staff then move it on to Cleaning.
    stage: 'returned' satisfies BookingStage,
    returnedOn,
    daysLate: late,
    lateFeePerDay: perDay,
    lateFeeComputed: computed,
    lateFee: charged,
    lateFeeWaived: waived,
    lateFeeDiscount: computed - charged,
    ...(input.lateFeeNote?.trim() ? { lateFeeNote: input.lateFeeNote.trim() } : {}),
    damageFee,
    depositWithheld: settlement.withheld,
    depositRefunded: settlement.refund,
    pieces: input.pieces,
    ...(input.conditionNotes ? { conditionNotes: input.conditionNotes } : {}),
    total: (booking.total ?? 0) + charged + damageFee,
    updatedAt: serverTimestamp(),
  });
  await batch.commit();

  // After the return is safely written, never as part of it. The count is
  // the storefront's "3 rented" line, and a piece the shop has since deleted
  // must not be able to fail a handover at the counter.
  await Promise.allSettled(
    (booking.items ?? []).map((line) =>
      updateDoc(doc(db, 'items', line.itemId), { rentedCount: increment(1) }),
    ),
  ).then((results) => {
    results.forEach((result) => {
      if (result.status === 'rejected') {
        console.error('Could not add to the rental count:', result.reason);
      }
    });
  });

  return {
    daysLate: late,
    lateFeeComputed: computed,
    lateFee: charged,
    missing,
    depositRefunded: settlement.refund,
    depositWithheld: settlement.withheld,
    stillOwed: settlement.stillOwed,
  };
}

/**
 * Pushes a booking's return date out by a day, taking the extra calendar day
 * for every item on it.
 *
 * The whole hold shifts with the return date, so the grace week and the
 * cleaning buffer move too. Done in a transaction against the same locks as
 * everything else: if the next customer already holds the new day, the
 * extension fails rather than overlapping two rentals.
 *
 * @throws {UnavailableError} when the extra day is already taken
 */
export async function extendBooking(bookingId: string, days = 1): Promise<string> {
  const extra = Math.max(1, Math.round(days));
  const snapshot = await getDoc(doc(db, 'bookings', bookingId));
  if (!snapshot.exists()) throw new InvalidBookingError('That booking no longer exists.');
  const booking = { id: snapshot.id, ...snapshot.data() } as Booking;

  if (booking.status === 'returned' || booking.status === 'cancelled') {
    throw new InvalidBookingError('That booking is already finished.');
  }

  const endDate = addDays(booking.endDate, extra);
  const lines = booking.items ?? [];
  const planned = lines.map((line) => ({
    line,
    locks: planLocks(line.itemId, {
      startDate: booking.startDate,
      endDate,
      bufferDays: line.bufferDays ?? booking.bufferDays ?? 0,
      graceDays: line.graceDays ?? booking.graceDays ?? RETURN_GRACE_DAYS,
    }),
  }));

  await runTransaction(db, async (transaction) => {
    const conflicts: LineConflict[] = [];
    const missing: { id: string; itemId: string; date: string; kind: ItemLock['kind'] }[] = [];

    for (const entry of planned) {
      const snapshots = await Promise.all(
        entry.locks.map((lock) => transaction.get(doc(db, 'itemLocks', lock.id))),
      );
      const existing = snapshots
        .filter((lockDoc) => lockDoc.exists())
        .map((lockDoc) => lockDoc.data() as ItemLock);

      const conflict = findConflict(entry.locks, existing, { ignoreBookingId: bookingId });
      if (conflict) {
        conflicts.push({ itemId: entry.line.itemId, itemName: entry.line.name, conflict });
        continue;
      }

      entry.locks.forEach((lock, index) => {
        if (snapshots[index].exists()) return;
        missing.push({
          id: lock.id,
          itemId: entry.line.itemId,
          date: lock.date,
          kind: lock.kind,
        });
      });
    }

    if (conflicts.length > 0) throw new UnavailableError(conflicts);

    for (const lock of missing) {
      transaction.set(doc(db, 'itemLocks', lock.id), {
        itemId: lock.itemId,
        bookingId,
        shopId: booking.shopId,
        date: lock.date,
        kind: lock.kind,
        createdAt: serverTimestamp(),
      });
    }
  });

  const billableDays = rentalDays(booking.startDate, endDate);
  const perDay = lines.reduce((sum, line) => sum + (line.price ?? 0), 0);

  const batch = writeBatch(db);
  batch.update(doc(db, 'bookings', bookingId), {
    endDate,
    // Each line carries the dates it was booked for, so they move too.
    items: lines.map((line) => ({ ...line, endDate })),
    extendedDays: (booking.extendedDays ?? 0) + extra,
    total: perDay * billableDays,
    blockedUntil: blockedUntil(
      endDate,
      booking.bufferDays ?? 0,
      booking.graceDays ?? RETURN_GRACE_DAYS,
    ),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();

  return endDate;
}

/**
 * Moves a card one column along the status board.
 *
 * Reaching Ready means the item is back on the shelf, so its remaining
 * cleaning locks are released early.
 */
export async function advanceStage(booking: Booking): Promise<BookingStage> {
  const current = stageForBooking(booking);
  const next = nextStage(current);
  if (!next) throw new InvalidBookingError('That booking is already Ready.');

  const updates: Record<string, unknown> = {
    stage: next,
    updatedAt: serverTimestamp(),
  };

  // Keep the approval status in step with the board.
  if (next === 'out') updates.status = 'pickedUp' satisfies BookingStatus;
  if (next === 'returned') {
    updates.status = 'returned' satisfies BookingStatus;
    updates.returnedOn = booking.returnedOn ?? todayKey();
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'bookings', booking.id), updates);
  await batch.commit();

  if (next === 'ready') await releaseLocks(booking.id);

  return next;
}

/** Frees a single day, used when staff shorten a hold by hand. */
export async function releaseLockDay(itemId: string, date: string): Promise<void> {
  await deleteDoc(doc(db, 'itemLocks', itemLockId(itemId, date)));
}

/** Typed reference helper for screens that need the raw document. */
export function bookingRef(bookingId: string): DocumentReference {
  return doc(db, 'bookings', bookingId);
}

export type { Transaction };
