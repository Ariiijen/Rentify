/**
 * What a rental earned, what the shop spent, and what is left.
 *
 * Pure functions over booking and expense documents, so the shop's sales
 * tracker and the customer's rental history always quote the same figure for
 * the same rental.
 */
import { categoryLabel } from '@/domain/categories';
import { rentalDays } from '@/domain/rules';
import type { Booking, CartItem, Expense, ExpenseCategory } from '@/types';
import { EXPENSE_CATEGORIES, isItemChargeable } from '@/types';

/**
 * Income counts the rental plus any late and damage fees, and never the
 * deposit: a deposit is the customer's money held in trust and given back on
 * return, so counting it would both overstate takings and imply a refund was
 * a loss.
 */
export function bookingIncome(
  booking: Pick<Booking, 'total' | 'lateFee' | 'damageFee'>,
): number {
  return (booking.total ?? 0) + (booking.lateFee ?? 0) + (booking.damageFee ?? 0);
}

/** A rental is counted on the day it came back, so takings follow completions. */
export function incomeDate(booking: Pick<Booking, 'returnedOn' | 'endDate'>): string {
  return booking.returnedOn || booking.endDate || '';
}

/** Only completed rentals have earned anything; the rest are still in flight. */
export function isCountedAsIncome(booking: Pick<Booking, 'status'>): boolean {
  return booking.status === 'returned';
}

const UNCATEGORISED = 'Uncategorised';

interface IncomeLine {
  itemId: string | null;
  itemName: string;
  type: string;
  rental: number;
  fees: number;
}

/**
 * Splits one booking into its lines, with the money attributed to each.
 *
 * A booking can hold several pieces, so its rental is divided line by line
 * and its late and damage fees are shared out in the same proportion: fees
 * are charged against the rental as a whole, and nothing records which piece
 * came back late. Bookings written before carts existed have no lines, so
 * they become a single uncategorised line rather than being dropped.
 */
function splitBooking(booking: Booking): IncomeLine[] {
  const fees = (booking.lateFee ?? 0) + (booking.damageFee ?? 0);
  const lines: CartItem[] = booking.items ?? [];

  if (lines.length === 0) {
    return [
      {
        itemId: booking.itemId || null,
        itemName: 'Rental item',
        type: UNCATEGORISED,
        rental: booking.total ?? 0,
        fees,
      },
    ];
  }

  const lineValues = lines.map(
    (line) => (line.price ?? 0) * rentalDays(line.startDate, line.endDate),
  );
  const lineSum = lineValues.reduce((sum, value) => sum + value, 0);

  // The booking's recorded total is the authority on what was charged, so the
  // line values only decide the split, never the amount.
  const rentalTotal = booking.total ?? lineSum;

  return lines.map((line, index) => {
    // An all-zero booking (a freebie, or bad data) is split evenly rather
    // than divided by zero.
    const share = lineSum > 0 ? lineValues[index] / lineSum : 1 / lines.length;
    return {
      itemId: line.itemId || null,
      itemName: line.name || 'Rental item',
      type: categoryLabel(line.type ?? UNCATEGORISED),
      rental: rentalTotal * share,
      fees: fees * share,
    };
  });
}

export interface TypeIncome {
  /** The clothing type, or `Uncategorised` for lines that never had one. */
  type: string;
  rental: number;
  fees: number;
  total: number;
  rentals: number;
}

/** Income grouped by clothing type, largest earner first. */
export function incomeByType(bookings: Booking[]): TypeIncome[] {
  const totals = new Map<string, TypeIncome>();

  const entry = (type: string): TypeIncome =>
    totals.get(type) ?? { type, rental: 0, fees: 0, total: 0, rentals: 0 };

  bookings.forEach((booking) => {
    const lines = splitBooking(booking);
    lines.forEach((line) => {
      const current = entry(line.type);
      current.rental += line.rental;
      current.fees += line.fees;
      current.total = current.rental + current.fees;
      totals.set(line.type, current);
    });

    // A booking counts once per type it contains, not once per piece.
    new Set(lines.map((line) => line.type)).forEach((type) => {
      const current = entry(type);
      current.rentals += 1;
      totals.set(type, current);
    });
  });

  return Array.from(totals.values()).sort((left, right) => right.total - left.total);
}

export interface ItemProfit {
  itemId: string | null;
  itemName: string;
  type: string;
  income: number;
  /** Cleaning and repair booked directly against this piece. */
  cost: number;
  profit: number;
  rentals: number;
}

/**
 * Income, cost and profit for each piece the shop has rented out.
 *
 * Only costs charged to a piece are subtracted here. Rent, utilities and
 * wages are not divided between items, so an item's profit is what it earned
 * less what was spent on it, and the shop's overall profit is lower by the
 * overhead that `summariseExpenses` reports separately. Showing it any other
 * way would mean inventing a share-out rule.
 */
export function profitByItem(bookings: Booking[], expenses: Expense[]): ItemProfit[] {
  const rows = new Map<string, ItemProfit>();

  // Lines with no item id cannot be told apart, so they share one row.
  const keyFor = (itemId: string | null) => itemId ?? '__unlinked__';

  const entry = (itemId: string | null, itemName: string, type: string): ItemProfit =>
    rows.get(keyFor(itemId)) ?? {
      itemId,
      itemName,
      type,
      income: 0,
      cost: 0,
      profit: 0,
      rentals: 0,
    };

  bookings.forEach((booking) => {
    splitBooking(booking).forEach((line) => {
      const current = entry(line.itemId, line.itemName, line.type);
      current.income += line.rental + line.fees;
      current.rentals += 1;
      // A renamed piece should read by its latest name.
      current.itemName = line.itemName;
      rows.set(keyFor(line.itemId), current);
    });
  });

  expenses.forEach((expense) => {
    if (!expense.itemId) return;
    const current = entry(expense.itemId, expense.itemName || 'Rental item', UNCATEGORISED);
    current.cost += expense.amount ?? 0;
    rows.set(keyFor(expense.itemId), current);
  });

  return Array.from(rows.values())
    .map((row) => ({ ...row, profit: row.income - row.cost }))
    .sort((left, right) => right.profit - left.profit);
}

export interface ExpenseSummary {
  total: number;
  byCategory: { category: ExpenseCategory; total: number; count: number }[];
  /** Cleaning and repair charged to a particular piece. */
  chargedToItems: number;
  /** Rent, utilities and wages, which belong to no single piece. */
  overhead: number;
}

export function summariseExpenses(expenses: Expense[]): ExpenseSummary {
  const byCategory = EXPENSE_CATEGORIES.map((category) => ({
    category,
    total: 0,
    count: 0,
  }));

  let total = 0;
  let chargedToItems = 0;

  expenses.forEach((expense) => {
    const amount = expense.amount ?? 0;
    total += amount;
    if (expense.itemId && isItemChargeable(expense.category)) chargedToItems += amount;
    const row = byCategory.find((entry) => entry.category === expense.category);
    if (row) {
      row.total += amount;
      row.count += 1;
    }
  });

  return { total, byCategory, chargedToItems, overhead: total - chargedToItems };
}
