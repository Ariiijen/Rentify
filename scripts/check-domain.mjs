// Sanity checks for the booking rules. Run with:
//   node --experimental-strip-types --import ./scripts/register-alias.mjs scripts/check-domain.mjs
import assert from 'node:assert/strict';

const dates = await import('@/domain/dates');
const money = await import('@/domain/money');
const rules = await import('@/domain/rules');
const availability = await import('@/domain/availability');

// Node does not load the bundled images, but category labels are pure logic.
const originalRequire = globalThis.require;
if (!originalRequire) globalThis.require = () => ({});
const categories = await import('@/domain/categories');
if (!originalRequire) delete globalThis.require;

let passed = 0;
function check(label, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ok   ${label}`);
  } catch (error) {
    console.log(`  FAIL ${label}\n       ${error.message}`);
    process.exitCode = 1;
  }
}

console.log('dates');
check('inclusive day count treats a same-day rental as 1 day', () => {
  assert.equal(dates.inclusiveDayCount('2026-12-12', '2026-12-12'), 1);
});
check('eachDay spans both ends inclusively', () => {
  assert.deepEqual(dates.eachDay('2026-12-30', '2027-01-02'), [
    '2026-12-30',
    '2026-12-31',
    '2027-01-01',
    '2027-01-02',
  ]);
});
check('addDays crosses a month boundary', () => {
  assert.equal(dates.addDays('2026-02-28', 1), '2026-03-01');
});
check('leap day is valid in 2028 but not 2026', () => {
  assert.equal(dates.isValidDateKey('2028-02-29'), true);
  assert.equal(dates.isValidDateKey('2026-02-29'), false);
});
check('impossible dates are rejected', () => {
  assert.equal(dates.isValidDateKey('2026-13-01'), false);
  assert.equal(dates.isValidDateKey('2026-02-31'), false);
  assert.equal(dates.isValidDateKey('12/12/2026'), false);
});
check('diffDays is signed', () => {
  assert.equal(dates.diffDays('2026-12-01', '2026-12-04'), 3);
  assert.equal(dates.diffDays('2026-12-04', '2026-12-01'), -3);
});
check('month helpers drive the calendar grid', () => {
  assert.equal(dates.startOfMonth('2026-12-25'), '2026-12-01');
  assert.equal(dates.addMonths('2026-12-25', 1), '2027-01-01');
  assert.equal(dates.addMonths('2026-01-31', -1), '2025-12-01');
  assert.equal(dates.daysInMonth('2026-02-10'), 28);
  assert.equal(dates.daysInMonth('2028-02-10'), 29);
  assert.equal(dates.daysInMonth('2026-12-10'), 31);
  // 2026-12-01 is a Tuesday, so the grid pads two cells before it.
  assert.equal(dates.weekdayIndex('2026-12-01'), 2);
  assert.equal(dates.eachDayOfMonth('2026-02-10').length, 28);
});

console.log('categories');
check('category labels normalize aliases and trim unknown labels', () => {
  assert.equal(categories.categoryLabel('  formal  '), 'Formal Wear');
  assert.equal(categories.categoryLabel('  Accessories  '), 'Accessories');
});
check('empty category values display as uncategorised', () => {
  assert.equal(categories.categoryLabel('   '), 'Uncategorised');
  assert.equal(categories.categoryLabel(null), 'Uncategorised');
});

console.log('money');
check('amount parser accepts formatted non-negative currency values', () => {
  assert.equal(money.parseAmount('₱1,250.50'), 1250.5);
});
check('amount parser rejects negative values instead of making them positive', () => {
  assert.equal(money.parseAmount('-250'), null);
  assert.equal(money.parseAmount('−250'), null);
});

console.log('rules');
check('rental total multiplies the inclusive day count', () => {
  // Nov 28 to Nov 29 is 2 days at 2500 = 5000.
  assert.equal(rules.rentalTotal(2500, '2026-11-28', '2026-11-29'), 5000);
});
check('grace and buffer days extend the hold past the return date', () => {
  assert.equal(rules.blockedUntil('2026-11-29', 2), '2026-12-08');
  assert.equal(rules.blockedUntil('2026-11-29', 2, 0), '2026-12-01');
  assert.equal(rules.blockedUntil('2026-11-29', 0), '2026-12-06');
});
check('late fee starts after grace and multiplies chargeable days by the rate', () => {
  assert.equal(rules.calcLateFee('2026-12-06', '2026-12-13', 200), 0);
  assert.equal(rules.calcLateFee('2026-12-06', '2026-12-16', 200), 600);
});
check('an early or on-time return is never a credit', () => {
  assert.equal(rules.calcLateFee('2026-12-06', '2026-12-06', 200), 0);
  assert.equal(rules.calcLateFee('2026-12-06', '2026-12-01', 200), 0);
});
check('days left goes negative once overdue', () => {
  assert.equal(rules.daysLeft('2026-12-15', '2026-12-12'), 3);
  assert.equal(rules.describeDaysLeft('2026-12-12', '2026-12-12'), 'Due back today');
  assert.equal(rules.describeDaysLeft('2026-12-10', '2026-12-12'), 'Grace period, 5 days left');
  assert.equal(rules.describeDaysLeft('2026-12-10', '2026-12-19'), '2 days overdue');
});
check('stage advances through the board and stops at ready', () => {
  assert.equal(rules.nextStage('reserved'), 'out');
  assert.equal(rules.nextStage('out'), 'returned');
  assert.equal(rules.nextStage('cleaning'), 'ready');
  assert.equal(rules.nextStage('ready'), null);
});
check('unsaved clothing types fall back to the default rule', () => {
  assert.deepEqual(rules.rulesForType('Gown', {}), rules.DEFAULT_TYPE_RULES);
  assert.equal(
    rules.rulesForType('Gown', { Gown: { type: 'Gown', lateFeePerDay: 350, bufferDays: 3 } })
      .lateFeePerDay,
    350,
  );
});
check('at-risk fires when cleaning would run into the next pickup', () => {
  // Seven grace days and 2 cleaning days clear Dec 15; pickup is Dec 7.
  const booking = { endDate: '2026-12-06', bufferDays: 2, status: 'pickedUp', stage: 'out' };
  assert.equal(rules.isAtRisk(booking, '2026-12-07', '2026-12-05'), true);
  assert.equal(rules.isAtRisk(booking, '2026-12-20', '2026-12-05'), false);
});
check('at-risk ignores returned bookings and missing next pickups', () => {
  const returned = { endDate: '2026-12-06', bufferDays: 2, status: 'returned', stage: 'returned' };
  assert.equal(rules.isAtRisk(returned, '2026-12-07', '2026-12-05'), false);
  assert.equal(
    rules.isAtRisk({ endDate: '2026-12-06', bufferDays: 2, status: 'pickedUp' }, null),
    false,
  );
});
check('missing pieces are detected from the return checklist', () => {
  const pieces = [
    { name: 'Gown', presentOnReturn: true },
    { name: 'Belt', presentOnReturn: false },
    { name: 'Veil', condition: 'missing' },
  ];
  assert.deepEqual(rules.missingPieces(pieces), ['Belt', 'Veil']);
});
check('an item with no recorded pieces still yields one checklist line', () => {
  assert.deepEqual(rules.checklistFromSetPieces([]), [
    { name: 'Main garment', presentAtPickup: false, presentOnReturn: false },
  ]);
});
check('charges add late and damage fees but keep deposit separate', () => {
  const charges = rules.calcCharges({
    pricePerDay: 2500,
    deposit: 800,
    startDate: '2026-11-28',
    endDate: '2026-11-29',
    returnedOn: '2026-12-08',
    lateFeePerDay: 200,
    damageFee: 150,
  });
  assert.equal(charges.rentalDays, 2);
  assert.equal(charges.rental, 5000);
  assert.equal(charges.lateFee, 400);
  assert.equal(charges.total, 5550);
  assert.equal(charges.deposit, 800);
});

console.log('availability');
check('planned locks cover rental days, grace days, and buffer days', () => {
  const locks = availability.planLocks('item1', {
    startDate: '2026-11-28',
    endDate: '2026-11-29',
    bufferDays: 2,
  });
  assert.deepEqual(
    locks.map((lock) => [lock.date, lock.kind]),
    [
      ['2026-11-28', 'rental'],
      ['2026-11-29', 'rental'],
      ['2026-11-30', 'grace'],
      ['2026-12-01', 'grace'],
      ['2026-12-02', 'grace'],
      ['2026-12-03', 'grace'],
      ['2026-12-04', 'grace'],
      ['2026-12-05', 'grace'],
      ['2026-12-06', 'grace'],
      ['2026-12-07', 'buffer'],
      ['2026-12-08', 'buffer'],
    ],
  );
  assert.equal(locks[0].id, 'item1_2026-11-28');
});
check('zero buffer days plans no buffer locks', () => {
  const locks = availability.planLocks('item1', {
    startDate: '2026-11-28',
    endDate: '2026-11-28',
    bufferDays: 0,
    graceDays: 0,
  });
  assert.equal(locks.length, 1);
  assert.equal(locks[0].kind, 'rental');
});
check('overlapping rental days are reported as a conflict', () => {
  const planned = availability.planLocks('item1', {
    startDate: '2026-11-29',
    endDate: '2026-11-30',
    bufferDays: 1,
  });
  const conflict = availability.findConflict(planned, [
    { date: '2026-11-29', bookingId: 'b1', kind: 'rental' },
  ]);
  assert.ok(conflict);
  assert.deepEqual(conflict.dates, ['2026-11-29']);
  assert.deepEqual(conflict.bookingIds, ['b1']);
  assert.equal(conflict.holdOnly, false);
  assert.match(availability.describeConflict(conflict), /overlap/i);
});
check('a clash with only buffer days is reported as cleaning days', () => {
  const planned = availability.planLocks('item1', {
    startDate: '2026-11-30',
    endDate: '2026-11-30',
    bufferDays: 0,
  });
  const conflict = availability.findConflict(planned, [
    { date: '2026-11-30', bookingId: 'b1', kind: 'buffer' },
  ]);
  assert.ok(conflict);
  assert.equal(conflict.holdOnly, true);
  assert.match(availability.describeConflict(conflict), /cleaning/i);
});
check('a free range reports no conflict', () => {
  const planned = availability.planLocks('item1', {
    startDate: '2026-12-20',
    endDate: '2026-12-21',
    bufferDays: 1,
  });
  assert.equal(availability.findConflict(planned, []), null);
  assert.equal(
    availability.findConflict(planned, [
      { date: '2026-11-29', bookingId: 'b1', kind: 'rental' },
    ]),
    null,
  );
});
check('editing a booking ignores its own locks', () => {
  const planned = availability.planLocks('item1', {
    startDate: '2026-11-29',
    endDate: '2026-11-29',
    bufferDays: 0,
  });
  const existing = [{ date: '2026-11-29', bookingId: 'b1', kind: 'rental' }];
  assert.equal(availability.findConflict(planned, existing, { ignoreBookingId: 'b1' }), null);
});
check('range validation catches bad input', () => {
  assert.equal(availability.validateRange('2026-12-20', '2026-12-21', { allowPast: true }), null);
  assert.equal(availability.validateRange('nope', '2026-12-21'), 'invalid-start');
  assert.equal(
    availability.validateRange('2026-12-21', '2026-12-20', { allowPast: true }),
    'end-before-start',
  );
  assert.equal(
    availability.validateRange('2020-01-01', '2020-01-02', { reference: '2026-12-12' }),
    'start-in-past',
  );
});
check('next pickup finds the earliest later booking for the item', () => {
  const bookings = [
    { id: 'a', itemId: 'item1', startDate: '2026-12-20', status: 'confirmed' },
    { id: 'b', itemId: 'item1', startDate: '2026-12-15', status: 'confirmed' },
    { id: 'c', itemId: 'item1', startDate: '2026-12-13', status: 'cancelled' },
    { id: 'd', itemId: 'item2', startDate: '2026-12-14', status: 'confirmed' },
  ];
  assert.equal(availability.nextPickupAfter(bookings, 'item1', '2026-12-12'), '2026-12-15');
  assert.equal(availability.nextPickupAfter(bookings, 'item1', '2026-12-25'), null);
});
check('next pickup also sees items inside a multi-line booking', () => {
  const bookings = [
    { id: 'a', items: [{ itemId: 'item9' }], startDate: '2026-12-18', status: 'pending' },
  ];
  assert.equal(availability.nextPickupAfter(bookings, 'item9', '2026-12-12'), '2026-12-18');
});
check('the calendar labels each day of a booking', () => {
  const booking = {
    startDate: '2026-12-20',
    endDate: '2026-12-22',
    blockedUntil: '2026-12-23',
    bufferDays: 1,
    graceDays: 0,
    status: 'confirmed',
  };
  assert.equal(availability.dayRole(booking, '2026-12-19'), null);
  assert.equal(availability.dayRole(booking, '2026-12-20'), 'pickup');
  assert.equal(availability.dayRole(booking, '2026-12-21'), 'out');
  assert.equal(availability.dayRole(booking, '2026-12-22'), 'return');
  assert.equal(availability.dayRole(booking, '2026-12-23'), 'cleaning');
  assert.equal(availability.dayRole(booking, '2026-12-24'), null);
  assert.equal(availability.dayRole({ ...booking, status: 'cancelled' }, '2026-12-20'), null);
});
check('a day groups the bookings that touch it', () => {
  const bookings = [
    { startDate: '2026-12-20', endDate: '2026-12-22', bufferDays: 0, status: 'confirmed' },
    { startDate: '2026-12-22', endDate: '2026-12-24', bufferDays: 0, status: 'pending' },
  ];
  const day = availability.activityForDay(bookings, '2026-12-22');
  assert.equal(day.return.length, 1);
  assert.equal(day.pickup.length, 1);
  assert.equal(day.out.length, 0);
});

console.log(`\n${passed} checks passed${process.exitCode ? ', with failures above' : ''}.`);
