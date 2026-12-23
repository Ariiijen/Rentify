import type { Timestamp } from 'firebase/firestore';

import type { Category } from '@/domain/categories';

/**
 * Rentify runs for a single pilot shop. Attendants and owners share the
 * `shop` role with identical access; `admin` oversees the shop.
 */
export type UserRole = 'customer' | 'shop' | 'admin';

/** Where a customer would rather collect a rental. */
export type PickupPreference = 'inStore' | 'delivery';

export const PICKUP_PREFERENCE_LABELS: Record<PickupPreference, string> = {
  inStore: 'Pick up in store',
  delivery: 'Delivery',
};

/**
 * Body measurements, in centimetres, kept as entered rather than as numbers:
 * customers write things like "34B" or "around 70", and a fitting is a
 * conversation with the shop rather than an exact calculation.
 */
export interface Measurements {
  /** Dress or shirt size, such as `M`. */
  size?: string;
  height?: string;
  /** Labelled "chest/bust" in the form; one field serves both. */
  bust?: string;
  waist?: string;
  hips?: string;
}

export interface UserProfile {
  id: string;
  email: string;
  role: UserRole;
  /** Collected at sign-up so staff know who is renting. */
  fullName?: string;
  phone?: string | null;
  shopName?: string;
  /**
   * Shop accounts only: the storefront text customers read before booking.
   * `paymentDetails` is the shop's own wording — Rentify records payments but
   * never moves money, so this is where to send it.
   */
  policies?: { depositPolicy?: string; paymentDetails?: string };
  /** A compressed JPEG data URL, written by `pickCompressedPhoto`. */
  photoUrl?: string;
  address?: string;
  pickupPreference?: PickupPreference;
  /** The occasion the customer is renting for, as `YYYY-MM-DD`. */
  eventDate?: string;
  measurements?: Measurements;
  /** Set by an admin. Suspended accounts are blocked by the security rules. */
  suspended?: boolean;
  /**
   * Raised by an admin to mark an account worth watching. Unlike `suspended`
   * it does not restrict anything, so staff can flag first and decide later.
   */
  flagged?: boolean;
  flagReason?: string;
  wishlist?: string[];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type ItemStatus =
  | 'available'
  | 'reserved'
  | 'booked'
  | 'pickedUp'
  | 'cleaning'
  | 'repair';

export interface Item {
  id: string;
  name: string;
  /** A canonical category. Legacy docs may hold an alias; normalize on read. */
  type: Category | string;
  price: number;
  deposit: number;
  /** First photo. Kept for documents written before `photoUrls` existed. */
  photoUrl: string;
  /** Full gallery, newest schema. Falls back to `[photoUrl]` when absent. */
  photoUrls?: string[];
  /** Named pieces that make up the set, checked off at pickup and return. */
  setPieces?: string[];
  /**
   * What the whole set costs to replace. Split across the pieces on the
   * return checklist, so staff can quote a figure when one does not come back.
   */
  replacementPrice?: number;
  status: ItemStatus;
  size?: string;
  sizes?: string[];
  color?: string;
  shopId?: string;
  /**
   * Archived pieces stay in Firestore so existing bookings and sales figures
   * keep their history, but they are hidden from the storefront. Set by an
   * admin from catalog oversight, and reversible.
   */
  archived?: boolean;
  /**
   * How many completed rentals this piece has had, counted up as each one is
   * returned. Kept on the item because the storefront shows it to customers,
   * who may not read the bookings it would otherwise be counted from: those
   * carry other people's names, numbers and dates.
   */
  rentedCount?: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

/**
 * Editable rules per clothing type, stored at `itemTypeRules/{type}`.
 * The late-fee and buffer-day maths read from here, so changing a rule
 * changes behaviour on the website and the app at once.
 */
export interface ItemTypeRules {
  /** Document id, which is the category name. */
  type: Category;
  lateFeePerDay: number;
  /** Days held after the return date before the item can go out again. */
  bufferDays: number;
  updatedAt?: Timestamp;
}

/** Approval state of a reservation request. */
export type BookingStatus =
  | 'pending'
  | 'confirmed'
  | 'pickedUp'
  | 'returned'
  | 'cancelled'
  | 'ongoing';

export const BOOKING_STATUS_LABELS: Record<BookingStatus, string> = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  pickedUp: 'Picked up',
  ongoing: 'Out',
  returned: 'Returned',
  cancelled: 'Cancelled',
};

/** Where a confirmed booking sits on the shop's status board. */
export type BookingStage = 'reserved' | 'out' | 'returned' | 'cleaning' | 'ready';

export const BOOKING_STAGES: readonly BookingStage[] = [
  'reserved',
  'out',
  'returned',
  'cleaning',
  'ready',
] as const;

export const BOOKING_STAGE_LABELS: Record<BookingStage, string> = {
  reserved: 'Reserved',
  out: 'Out',
  returned: 'Returned',
  cleaning: 'Cleaning',
  ready: 'Ready',
};

/** Online requests come from customers; walk-ins are created by staff. */
export type BookingSource = 'online' | 'walkin';

export type PieceCondition = 'good' | 'damaged' | 'missing';

/** One line of the pickup/return checklist. */
export interface BookingPiece {
  name: string;
  /** Confirmed present when handed to the customer. */
  presentAtPickup?: boolean;
  /** Confirmed present when returned. Absent means the piece is missing. */
  presentOnReturn?: boolean;
  condition?: PieceCondition;
  /** This piece's share of the item's replacement price, in pesos. */
  replacementPrice?: number;
}

/** How a deposit was taken at the counter. Rentify records it, never moves it. */
export type DepositMethod = 'cash' | 'gcash' | 'maya' | 'bankTransfer';

export const DEPOSIT_METHOD_LABELS: Record<DepositMethod, string> = {
  cash: 'Cash',
  gcash: 'GCash',
  maya: 'Maya',
  bankTransfer: 'Bank transfer',
};

export interface Booking {
  id: string;
  itemId: string;
  userId: string;
  shopId?: string;
  items?: CartItem[];
  total?: number;
  /** Pickup date, inclusive, as `YYYY-MM-DD`. */
  startDate: string;
  /** Return date, inclusive, as `YYYY-MM-DD`. */
  endDate: string;
  customerName?: string;
  customerPhone?: string;
  status: BookingStatus;
  stage?: BookingStage;
  source?: BookingSource;
  /** Snapshot of the rules applied, so a later rule change cannot rewrite history. */
  lateFeePerDay?: number;
  bufferDays?: number;
  /** Free days after the return date before late fees start. */
  graceDays?: number;
  /** Last day held for this booking, after grace and cleaning. Inclusive. */
  blockedUntil?: string;
  deposit?: number;
  /**
   * The shop's payment instructions as they read when the booking was made.
   * Snapshotted rather than looked up so an old receipt still says where the
   * money went, even after the shop rewrites its profile.
   */
  paymentDetails?: string;
  /** What the customer asked the shop for when they sent the request. */
  customerNote?: string;
  /** How the deposit was taken, recorded at pickup. */
  depositMethod?: DepositMethod;
  /** What the shop kept back from the deposit, and what went home. */
  depositWithheld?: number;
  depositRefunded?: number;
  /** The fee actually charged, after any counter adjustment. */
  lateFee?: number;
  /** What the rules worked out before staff adjusted it. */
  lateFeeComputed?: number;
  lateFeeWaived?: boolean;
  /** Pesos taken off the computed fee, however staff arrived at the figure. */
  lateFeeDiscount?: number;
  /** Why the fee was reduced or waived. Required when either happens. */
  lateFeeNote?: string;
  damageFee?: number;
  /** Days this booking has been extended at the counter. */
  extendedDays?: number;
  /** Set when staff record the actual return. */
  returnedOn?: string;
  daysLate?: number;
  pieces?: BookingPiece[];
  conditionNotes?: string;
  /** Why staff declined the request, shown back to the customer. */
  declineReason?: string;
  /**
   * Why an admin overrode this booking. Required by the security rules on an
   * admin write, so an override can never be anonymous.
   */
  overrideReason?: string;
  overriddenBy?: string;
  overriddenAt?: Timestamp;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

/** What a shop cost was spent on. */
export type ExpenseCategory =
  | 'cleaning'
  | 'repair'
  | 'garmentPurchase'
  | 'rentUtilities'
  | 'staff'
  | 'other';

export const EXPENSE_CATEGORIES: readonly ExpenseCategory[] = [
  'cleaning',
  'repair',
  'garmentPurchase',
  'rentUtilities',
  'staff',
  'other',
] as const;

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  cleaning: 'Cleaning',
  repair: 'Repair',
  garmentPurchase: 'Garment purchase',
  rentUtilities: 'Rent and utilities',
  staff: 'Staff',
  other: 'Other',
};

/**
 * Cleaning, repair and buying the garment itself are spent on a particular
 * piece, so they can be charged to it; "Other" can go either way, so the shop
 * decides. Rent, utilities and wages keep the whole shop open and belong to no
 * single garment, so they stay as overhead rather than being spread across
 * items by a formula nobody agreed to.
 */
export const ITEM_CHARGEABLE_EXPENSES: readonly ExpenseCategory[] = [
  'cleaning',
  'repair',
  'garmentPurchase',
  'other',
] as const;

export function isItemChargeable(category: ExpenseCategory): boolean {
  return ITEM_CHARGEABLE_EXPENSES.includes(category);
}

/** One recorded shop cost, at `expenses/{autoId}`. */
export interface Expense {
  id: string;
  category: ExpenseCategory;
  amount: number;
  /** The day the money went out, as `YYYY-MM-DD`. */
  date: string;
  note?: string;
  /** Set only for cleaning and repair charged to a specific piece. */
  itemId?: string;
  /** Snapshot of the item's name, so the list reads even if the item is gone. */
  itemName?: string;
  shopId?: string;
  createdBy?: string;
  createdAt?: Timestamp;
}

/** One section of an editable help page. */
export interface ContentSection {
  heading: string;
  body: string;
}

/**
 * An admin-editable help page, at `content/{pageId}`.
 *
 * The app ships with the text built in. A document here replaces it, so the
 * screens still work before an admin has ever opened content management, and
 * keep working if the read fails.
 */
export interface ContentPage {
  id: string;
  intro: string;
  sections: ContentSection[];
  updatedAt?: Timestamp;
  updatedBy?: string;
}

/**
 * One document per occupied calendar day, at `itemLocks/{itemId}_{date}`.
 *
 * Creating these inside a transaction is what makes double-booking
 * impossible: the security rules allow create but never update, so two
 * simultaneous requests for the same day cannot both succeed.
 */
export interface ItemLock {
  id: string;
  itemId: string;
  bookingId: string;
  /** `YYYY-MM-DD` */
  date: string;
  /**
   * Rental days are billable. Grace days are the free week the customer has
   * to bring the piece back, and buffer days are the cleaning hold after
   * that. All three keep the item off the shelf.
   */
  kind: 'rental' | 'grace' | 'buffer';
  shopId?: string;
  createdAt?: Timestamp;
}

/** Builds the deterministic lock document id for an item on a date. */
export function itemLockId(itemId: string, date: string): string {
  return `${itemId}_${date}`;
}

export interface ShopPolicies {
  lateFeePerDay: number;
  depositPolicy: string;
}

export interface CartItem {
  itemId: string;
  name: string;
  price: number;
  deposit: number;
  photoUrl?: string;
  shopId?: string;
  startDate: string;
  endDate: string;
  size: string;
  /** Copied from the item so the booking keeps its own checklist. */
  setPieces?: string[];
  /** Copied from the item, split across the pieces on the return checklist. */
  replacementPrice?: number;
  /** Clothing type, used to look up this line's late-fee and buffer rules. */
  type?: string;
  /** Rules snapshot, so a later rule change cannot rewrite an existing booking. */
  lateFeePerDay?: number;
  bufferDays?: number;
  graceDays?: number;
}

/**
 * One thread between a customer and the shop, at `conversations/{customerId}`.
 *
 * Keying on the customer id gives each customer exactly one thread with the
 * pilot shop, which is all a single-shop pilot needs: the shop's inbox is the
 * whole collection, and a customer can only ever address their own document.
 */
export interface Conversation {
  id: string;
  customerId: string;
  customerName?: string;
  customerEmail?: string;
  shopId?: string;
  /** Preview text for the inbox, so a list does not have to read messages. */
  lastMessage?: string;
  lastSenderRole?: 'customer' | 'shop';
  lastMessageAt?: Timestamp;
  /** Unread counts per side, incremented on send and cleared on open. */
  unreadForShop?: number;
  unreadForCustomer?: number;
  createdAt?: Timestamp;
}

export interface Message {
  id: string;
  body: string;
  senderId: string;
  senderRole: 'customer' | 'shop';
  senderName?: string;
  /** Set when a chat is opened from a booking, to give staff context. */
  bookingId?: string;
  createdAt?: Timestamp;
}

/**
 * What an audit entry describes. `login` is written by the sign-in screen;
 * the rest are written by whichever screen performs the change.
 */
export type AuditAction =
  | 'login'
  | 'accountCreated'
  | 'accountUpdated'
  | 'accountDeactivated'
  | 'accountReactivated'
  | 'accountFlagged'
  | 'accountUnflagged'
  | 'passwordResetSent'
  | 'ruleChanged'
  | 'contentEdited'
  | 'catalogChanged'
  | 'bookingOverridden'
  | 'dataExported'
  | 'bookingStatusChanged';

export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  login: 'Signed in',
  accountCreated: 'Account created',
  accountUpdated: 'Account edited',
  accountDeactivated: 'Account deactivated',
  accountReactivated: 'Account reactivated',
  accountFlagged: 'Account flagged',
  accountUnflagged: 'Flag cleared',
  passwordResetSent: 'Password reset sent',
  ruleChanged: 'Rental rule changed',
  contentEdited: 'Help page edited',
  catalogChanged: 'Catalog changed',
  bookingOverridden: 'Booking overridden',
  dataExported: 'Data exported',
  bookingStatusChanged: 'Booking status changed',
};

export type NotificationType =
  | 'bookingConfirmed'
  | 'bookingDeclined'
  | 'bookingOverridden'
  | 'readyForPickup'
  | 'returned'
  | 'message';

/**
 * Something the shop wants a customer to know, at `notifications/{autoId}`.
 *
 * Written by whoever did the thing — an attendant confirming a booking, an
 * admin overriding one — because Rentify runs without Cloud Functions and has
 * no server to raise them. Read and marked read only by the customer they
 * belong to.
 */
export interface AppNotification {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  /** Where the bell should take the customer, as a route and its params. */
  href?: string;
  /** Null until the customer opens it. */
  readAt?: Timestamp | null;
  createdAt?: Timestamp;
}

/**
 * One line of the admin-only audit log, at `auditLogs/{autoId}`.
 *
 * Entries are written by the client that made the change and the rules allow
 * create but never update or delete, so the log can be appended to but not
 * rewritten. Without Cloud Functions a modified client could still withhold
 * an entry, so treat this as a record of what the app did rather than proof
 * of everything that happened.
 */
export interface AuditEntry {
  id: string;
  action: AuditAction;
  /** Who performed it. */
  actorId: string;
  actorEmail?: string;
  actorRole?: UserRole;
  /** Who or what it was performed on, when that differs from the actor. */
  targetId?: string;
  targetLabel?: string;
  /** One sentence for the log list, written in plain language. */
  summary?: string;
  createdAt?: Timestamp;
}
