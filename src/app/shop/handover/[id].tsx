/**
 * The counter screen for handing an item over and taking it back.
 *
 * Pick-up: tick every piece, record how the deposit was taken, then
 * "Hand over, mark Out".
 * Return: tick what came back, flag condition, and the late fee is worked out
 * from the booking's own rule snapshot - staff never compute it by hand. They
 * may then discount or waive that fee, which is recorded with a reason
 * alongside what the rules originally said.
 */
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';

import { db } from '../../../../firebaseConfig';
import { confirmAction, notify } from '@/components/ui/alert-host';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DateField } from '@/components/ui/DateField';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { Select } from '@/components/ui/Select';
import { TextField } from '@/components/ui/TextField';
import { colors, radius, spacing } from '@/constants/rentify-theme';
import { nextPickupAfter } from '@/domain/availability';
import {
  InvalidBookingError,
  UnavailableError,
  extendBooking,
  markPickedUp,
  recordReturn,
} from '@/domain/bookings';
import {
  addDays,
  formatDateRange,
  formatDisplayDate,
  isValidDateKey,
  todayKey,
} from '@/domain/dates';
import { useAuthUser } from '@/hooks/use-auth-user';
import { notifyCustomer } from '@/lib/notifications';
import { formatPeso, formatPesoPerDay, parseAmount } from '@/domain/money';
import {
  RETURN_GRACE_DAYS,
  adjustLateFee,
  calcLateFee,
  checklistFromSetPieces,
  daysLate,
  describeAtRisk,
  isAtRisk,
  missingPieces,
  replacementTotal,
  returnDeadline,
  settleDeposit,
  stageForBooking,
} from '@/domain/rules';
import { DEPOSIT_METHOD_LABELS } from '@/types';
import type { Booking, BookingPiece, DepositMethod, PieceCondition } from '@/types';

const CONDITIONS: { value: PieceCondition; label: string }[] = [
  { value: 'good', label: 'Good' },
  { value: 'damaged', label: 'Damaged' },
  { value: 'missing', label: 'Missing' },
];

const DEPOSIT_METHODS: { value: DepositMethod; label: string }[] = (
  Object.keys(DEPOSIT_METHOD_LABELS) as DepositMethod[]
).map((value) => ({ value, label: DEPOSIT_METHOD_LABELS[value] }));

/** How staff are taking money off the computed late fee. */
type DiscountMode = 'none' | 'percent' | 'amount';

const DISCOUNT_MODES: { value: DiscountMode; label: string }[] = [
  { value: 'none', label: 'No discount' },
  { value: 'percent', label: 'Percent off' },
  { value: 'amount', label: 'Pesos off' },
];

/** Every piece across every item on the booking, as one checklist. */
function buildChecklist(booking: Booking): BookingPiece[] {
  if (booking.pieces?.length) return booking.pieces;
  const lines = booking.items ?? [];
  if (lines.length === 0) return checklistFromSetPieces(undefined);

  return lines.flatMap((line) => {
    const pieces = checklistFromSetPieces(line.setPieces);
    // Prefix with the item name when a booking covers more than one item, so
    // two "Main garment" lines are still tellable apart at the counter.
    return lines.length > 1
      ? pieces.map((piece) => ({ ...piece, name: `${line.name} - ${piece.name}` }))
      : pieces;
  });
}

export default function HandoverScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const user = useAuthUser();
  const [booking, setBooking] = useState<Booking | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [notOwned, setNotOwned] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);

  // Null until staff touch the checklist, so a live booking update cannot
  // wipe ticked boxes but the saved pieces still show through.
  const [edited, setEdited] = useState<BookingPiece[] | null>(null);
  const [notes, setNotes] = useState<string | null>(null);
  const [returnedOn, setReturnedOn] = useState(todayKey());
  const [damageFee, setDamageFee] = useState('');
  const [saving, setSaving] = useState(false);
  const [extending, setExtending] = useState(false);

  const [depositMethod, setDepositMethod] = useState<DepositMethod>('cash');
  // Null until staff change it, so the booking's own rule shows through.
  const [feePerDay, setFeePerDay] = useState<string | null>(null);
  const [discountMode, setDiscountMode] = useState<DiscountMode>('none');
  const [discountValue, setDiscountValue] = useState('');
  const [waived, setWaived] = useState(false);
  const [feeNote, setFeeNote] = useState('');

  // The shop's other bookings, so the counter can warn when a late return
  // would eat into the next customer's pickup.
  const [shopBookings, setShopBookings] = useState<Booking[]>([]);

  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      query(collection(db, 'bookings'), where('shopId', '==', user.uid)),
      (snapshot) => {
        setShopBookings(
          snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() }) as Booking),
        );
      },
      (error) => console.error('Could not load the shop calendar for the counter:', error),
    );
  }, [user]);

  useEffect(() => {
    if (!id || !user) return;
    return onSnapshot(
      doc(db, 'bookings', id),
      (snapshot) => {
        const data = snapshot.data();
        if (!snapshot.exists() || data?.shopId !== user.uid) {
          setNotOwned(true);
          setBooking(null);
        } else {
          setBooking({ id: snapshot.id, ...data } as Booking);
          setNotOwned(false);
        }
        setLoading(false);
        setLoadError(false);
      },
      (error) => {
        console.error('Could not load the booking for handover:', error);
        setLoading(false);
        setLoadError(true);
      },
    );
  }, [id, user, reloadCount]);

  const pieces = useMemo(
    () => edited ?? (booking ? buildChecklist(booking) : []),
    [edited, booking],
  );
  const conditionNotes = notes ?? booking?.conditionNotes ?? '';

  const stage = booking ? stageForBooking(booking) : 'reserved';
  const isPickup = stage === 'reserved';

  /** The daily rate in force at the counter: the booking's, or staff's override. */
  const effectivePerDay =
    feePerDay === null
      ? (booking?.lateFeePerDay ?? 0)
      : Math.max(0, parseAmount(feePerDay) ?? 0);

  const late = useMemo(() => {
    if (!booking || !isValidDateKey(returnedOn)) {
      return { days: 0, computed: 0, deadline: '' };
    }
    const grace = booking.graceDays ?? RETURN_GRACE_DAYS;
    return {
      days: daysLate(booking.endDate, returnedOn, grace),
      computed: calcLateFee(booking.endDate, returnedOn, effectivePerDay, grace),
      deadline: returnDeadline(booking.endDate, grace),
    };
  }, [booking, returnedOn, effectivePerDay]);

  const discountNumber = Math.max(0, parseAmount(discountValue) ?? 0);
  const chargedFee = adjustLateFee(late.computed, {
    waived,
    discountPercent: discountMode === 'percent' ? discountNumber : 0,
    discountAmount: discountMode === 'amount' ? discountNumber : 0,
  });
  const feeReduced = chargedFee < late.computed;

  const missing = useMemo(() => missingPieces(pieces), [pieces]);
  const replacementDue = useMemo(() => replacementTotal(pieces), [pieces]);

  const nextPickup = booking
    ? nextPickupAfter(
        shopBookings,
        booking.items?.[0]?.itemId ?? booking.itemId ?? '',
        booking.endDate,
        booking.id,
      )
    : null;
  const atRisk = booking ? isAtRisk(booking, nextPickup) : false;

  const setPiece = (index: number, patch: Partial<BookingPiece>) => {
    setEdited(
      pieces.map((piece, position) => (position === index ? { ...piece, ...patch } : piece)),
    );
  };

  const tickAll = () => {
    setEdited(
      pieces.map((piece) =>
        isPickup
          ? { ...piece, presentAtPickup: true }
          : { ...piece, presentOnReturn: true, condition: piece.condition ?? 'good' },
      ),
    );
  };

  const handOver = async () => {
    if (!booking) return;
    const unchecked = pieces.filter((piece) => !piece.presentAtPickup).map((piece) => piece.name);
    if (unchecked.length > 0) {
      notify(
        'Pieces not ticked',
        `Still unticked: ${unchecked.join(', ')}. Tick every piece you are handing over.`,
      );
      return;
    }
    setSaving(true);
    try {
      await markPickedUp(booking.id, pieces, depositMethod);
      void notifyCustomer({
        userId: booking.userId,
        type: 'readyForPickup',
        title: 'Enjoy your rental',
        body: `Your pieces are signed out. Please return them by ${formatDisplayDate(booking.endDate)}. You have ${booking.graceDays ?? RETURN_GRACE_DAYS} days after that before any late fee starts.`,
        href: '/(tabs)/(customer)/bookings',
      });
      notify('Marked Out', 'The rental is now with the customer.');
      router.back();
    } catch (error) {
      console.error('Could not record the handover:', error);
      notify('Not saved', 'We could not record this handover. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const takeBack = async () => {
    if (!booking) return;
    if (!isValidDateKey(returnedOn)) {
      notify('Check the return date', 'Use the format YYYY-MM-DD.');
      return;
    }
    const parsedDamage = damageFee.trim() ? parseAmount(damageFee) : 0;
    if (parsedDamage === null) {
      notify('Check the damage fee', 'Enter a valid amount, or leave it blank.');
      return;
    }
    if (feeReduced && feeNote.trim().length < 4) {
      notify(
        'Say why',
        'Write a short reason for reducing or waiving the late fee, so the books explain themselves.',
      );
      return;
    }
    if (missing.length > 0) {
      const proceed = await confirmMissing(missing);
      if (!proceed) return;
    }

    setSaving(true);
    try {
      const outcome = await recordReturn({
        bookingId: booking.id,
        returnedOn,
        pieces,
        conditionNotes: conditionNotes.trim() || undefined,
        damageFee: parsedDamage,
        lateFeePerDay: effectivePerDay,
        lateFee: chargedFee,
        lateFeeWaived: waived,
        lateFeeNote: feeNote.trim() || undefined,
      });
      void notifyCustomer({
        userId: booking.userId,
        type: 'returned',
        title: 'Return received',
        body:
          outcome.lateFee > 0
            ? `Checked in ${outcome.daysLate} day(s) late. A late fee of ${formatPeso(outcome.lateFee)} was added.`
            : 'Checked in with nothing further to pay. Your deposit has been released.',
        href: '/account/history',
      });
      notify(
        'Return recorded',
        outcome.lateFee > 0
          ? `${outcome.daysLate} day(s) late. Late fee charged: ${formatPeso(outcome.lateFee)}. Refund ${formatPeso(outcome.depositRefunded)} of the deposit.`
          : `No late fee. Refund ${formatPeso(outcome.depositRefunded)} of the deposit.`,
      );
      router.back();
    } catch (error) {
      if (error instanceof InvalidBookingError) {
        notify('Cannot record the return', error.message);
        return;
      }
      console.error('Could not record the return:', error);
      notify('Not saved', 'We could not record this return. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const extendByADay = async () => {
    if (!booking) return;
    const proceed = await confirmAction(
      'Extend by one day',
      `The return date moves to ${formatDisplayDate(addDays(booking.endDate, 1))} and another day is charged. The piece stays off the shelf a day longer.`,
      { confirmLabel: 'Extend', cancelLabel: 'Cancel' },
    );
    if (!proceed) return;

    setExtending(true);
    try {
      const newEnd = await extendBooking(booking.id);
      void notifyCustomer({
        userId: booking.userId,
        type: 'bookingConfirmed',
        title: 'Rental extended',
        body: `Your return date is now ${formatDisplayDate(newEnd)}.`,
        href: '/(tabs)/(customer)/bookings',
      });
      notify('Extended', `The return date is now ${formatDisplayDate(newEnd)}.`);
    } catch (error) {
      if (error instanceof UnavailableError) {
        notify('Cannot extend', error.message);
        return;
      }
      if (error instanceof InvalidBookingError) {
        notify('Cannot extend', error.message);
        return;
      }
      console.error('Could not extend the booking:', error);
      notify('Not extended', 'We could not extend this booking. Please try again.');
    } finally {
      setExtending(false);
    }
  };

  if (loading) return <Loading fullScreen message="Loading the booking…" />;

  if (loadError) {
    return (
      <ErrorState
        fullScreen
        title="Booking unavailable"
        message="We could not load this booking. Check your connection and try again."
        onRetry={() => {
          setLoading(true);
          setLoadError(false);
          setReloadCount((count) => count + 1);
        }}
      />
    );
  }

  if (notOwned || !booking) {
    return (
      <ErrorState
        fullScreen
        title="Not your booking"
        message="This booking is not available in your shop."
      />
    );
  }

  if (stage !== 'reserved' && stage !== 'out') {
    return (
      <ErrorState
        fullScreen
        title="Already handled"
        message="This rental has already been returned. Move it along from the status board."
      />
    );
  }

  const damageTotal = parseAmount(damageFee) ?? 0;
  const settlement = settleDeposit({
    deposit: booking.deposit ?? 0,
    lateFee: chargedFee,
    damageFee: damageTotal,
  });

  return (
    <Screen contained>
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <Card style={styles.header}>
          <View style={styles.headerTop}>
            <Text style={styles.customer}>{booking.customerName || 'Customer'}</Text>
            <Badge label={isPickup ? 'Pick-up' : 'Return'} tone={isPickup ? 'info' : 'success'} />
          </View>
          <Text style={styles.dates}>{formatDateRange(booking.startDate, booking.endDate)}</Text>
          <Text style={styles.muted}>
            Late fee rule: {formatPesoPerDay(booking.lateFeePerDay ?? 0)} per day late
          </Text>
        </Card>

        <View style={styles.listHead}>
          <Text style={styles.sectionTitle}>
            {isPickup ? 'Pieces handed over' : 'Pieces returned'}
          </Text>
          <Pressable accessibilityRole="button" onPress={tickAll} style={styles.tickAll}>
            <Text style={styles.tickAllText}>Tick all</Text>
          </Pressable>
        </View>

        <Card style={styles.checklist}>
          {pieces.map((piece, index) => {
            const ticked = isPickup ? piece.presentAtPickup : piece.presentOnReturn;
            return (
              <View key={`${piece.name}-${index}`} style={styles.pieceBlock}>
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: Boolean(ticked) }}
                  accessibilityLabel={piece.name}
                  onPress={() =>
                    setPiece(
                      index,
                      isPickup
                        ? { presentAtPickup: !ticked }
                        : {
                            presentOnReturn: !ticked,
                            condition: !ticked ? (piece.condition ?? 'good') : 'missing',
                          },
                    )
                  }
                  style={styles.pieceRow}
                >
                  <View style={[styles.box, ticked && styles.boxTicked]}>
                    {ticked ? (
                      <Ionicons name="checkmark" size={15} color={colors.onPrimary} />
                    ) : null}
                  </View>
                  <View style={styles.pieceText}>
                    <Text style={styles.pieceName}>{piece.name}</Text>
                    {piece.replacementPrice ? (
                      <Text style={styles.pieceReplacement}>
                        {formatPeso(piece.replacementPrice)} to replace
                      </Text>
                    ) : null}
                  </View>
                </Pressable>

                {!isPickup && ticked ? (
                  <Select
                    horizontal
                    options={CONDITIONS}
                    value={piece.condition ?? 'good'}
                    onChange={(value) => setPiece(index, { condition: value })}
                    style={styles.conditionRow}
                  />
                ) : null}
              </View>
            );
          })}
        </Card>

        {isPickup ? (
          <>
            <Card style={styles.summary}>
              <Text style={styles.sectionTitle}>Deposit</Text>
              <Row label="Deposit held">{formatPeso(booking.deposit ?? 0)}</Row>
              <Select
                label="Taken by"
                horizontal
                options={DEPOSIT_METHODS}
                value={depositMethod}
                onChange={setDepositMethod}
              />
              <View style={styles.divider} />
              <Row label="Return date">{formatDisplayDate(booking.endDate)}</Row>
              <Row label="Free return window until">
                {formatDisplayDate(
                  returnDeadline(booking.endDate, booking.graceDays ?? RETURN_GRACE_DAYS),
                )}
              </Row>
              <Row label="Rental paid">{formatPeso(booking.total ?? 0)}</Row>
            </Card>
            <Button
              title="Hand over, mark Out"
              icon="bag-check-outline"
              loading={saving}
              onPress={() => void handOver()}
            />
          </>
        ) : (
          <>
            {atRisk && nextPickup ? (
              <Card style={styles.risk}>
                <Text style={styles.riskTitle}>The next pickup is at risk</Text>
                <Text style={styles.riskText}>{describeAtRisk(booking, nextPickup)}</Text>
              </Card>
            ) : null}

            <Card style={styles.summary}>
              <Text style={styles.sectionTitle}>Return details</Text>
              <DateField
                label="Returned on"
                value={returnedOn}
                onChangeText={setReturnedOn}
              />
              <Row label="Free return window until">
                {formatDisplayDate(late.deadline)}
              </Row>
              <Row label="Days late after that">{String(late.days)}</Row>
              <TextField
                label="Late fee per day"
                value={feePerDay ?? String(booking.lateFeePerDay ?? 0)}
                onChangeText={setFeePerDay}
                keyboardType="decimal-pad"
                editable={!saving}
              />
              <Text style={styles.muted}>
                The booking&apos;s own rule, unless you change it for this return.
              </Text>
              <Row label="Late fee by the rules">{formatPeso(late.computed)}</Row>
            </Card>

            <Card style={styles.summary}>
              <Text style={styles.sectionTitle}>Adjust the late fee</Text>
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: waived }}
                accessibilityLabel="Waive the late fee"
                onPress={() => setWaived((current) => !current)}
                style={styles.pieceRow}
              >
                <View style={[styles.box, waived && styles.boxTicked]}>
                  {waived ? (
                    <Ionicons name="checkmark" size={15} color={colors.onPrimary} />
                  ) : null}
                </View>
                <Text style={styles.pieceName}>Waive the late fee entirely</Text>
              </Pressable>

              {!waived ? (
                <>
                  <Select
                    label="Discount"
                    horizontal
                    options={DISCOUNT_MODES}
                    value={discountMode}
                    onChange={setDiscountMode}
                  />
                  {discountMode !== 'none' ? (
                    <TextField
                      label={discountMode === 'percent' ? 'Percent off' : 'Pesos off'}
                      value={discountValue}
                      onChangeText={setDiscountValue}
                      placeholder="0"
                      keyboardType="decimal-pad"
                      editable={!saving}
                    />
                  ) : null}
                </>
              ) : null}

              {feeReduced ? (
                <>
                  <TextField
                    label="Why"
                    value={feeNote}
                    onChangeText={setFeeNote}
                    placeholder="Flooded roads, returned the piece damaged…"
                    maxLength={120}
                    editable={!saving}
                  />
                  <Text style={styles.muted}>
                    Kept on the booking next to what the rules said.
                  </Text>
                </>
              ) : null}

              <View style={styles.divider} />
              <Row label="Late fee charged">{formatPeso(chargedFee)}</Row>
            </Card>

            <Card style={styles.summary}>
              <Text style={styles.sectionTitle}>Damage and missing pieces</Text>
              {replacementDue > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setDamageFee(String(replacementDue))}
                  style={styles.suggest}
                >
                  <Ionicons name="pricetag-outline" size={15} color={colors.primaryDark} />
                  <Text style={styles.suggestText}>
                    Charge {formatPeso(replacementDue)} to replace what did not come back
                  </Text>
                </Pressable>
              ) : null}
              <TextField
                label="Damage fee (optional)"
                value={damageFee}
                onChangeText={setDamageFee}
                placeholder="0"
                keyboardType="decimal-pad"
                editable={!saving}
              />
              <TextField
                label="Condition notes (optional)"
                value={conditionNotes}
                onChangeText={setNotes}
                placeholder="Note any stains, tears or alterations"
                multiline
                textAlignVertical="top"
                style={styles.notes}
                editable={!saving}
              />
            </Card>

            <Card style={styles.summary}>
              <Text style={styles.sectionTitle}>Deposit settlement</Text>
              <Row label="Deposit held">{formatPeso(booking.deposit ?? 0)}</Row>
              <Row label="Charges on return">{formatPeso(chargedFee + damageTotal)}</Row>
              <View style={styles.divider} />
              <Row label="Kept from the deposit">{formatPeso(settlement.withheld)}</Row>
              <Row label="Refund to the customer">{formatPeso(settlement.refund)}</Row>
              {settlement.stillOwed > 0 ? (
                <Row label="Still owed by the customer">
                  {formatPeso(settlement.stillOwed)}
                </Row>
              ) : null}
            </Card>

            {missing.length > 0 ? (
              <Card style={styles.missing}>
                <Text style={styles.missingTitle}>
                  {missing.length} {missing.length === 1 ? 'piece' : 'pieces'} not returned
                </Text>
                <Text style={styles.missingText}>{missing.join(', ')}</Text>
              </Card>
            ) : null}

            <Button
              title="Record return"
              icon="checkmark-done-outline"
              loading={saving}
              onPress={() => void takeBack()}
            />
            <Button
              title="Not back yet — extend by a day"
              variant="secondary"
              icon="calendar-outline"
              loading={extending}
              onPress={() => void extendByADay()}
            />
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

/** Staff must acknowledge missing pieces before the return is recorded. */
function confirmMissing(missing: string[]): Promise<boolean> {
  return confirmAction(
    'Pieces are missing',
    `${missing.join(', ')} ${missing.length === 1 ? 'was' : 'were'} not returned. Record the return anyway?`,
    { confirmLabel: 'Record anyway', cancelLabel: 'Go back', destructive: true },
  );
}

function Row({ label, children }: { label: string; children: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  header: { gap: 6 },
  headerTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  customer: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '800' },
  dates: { color: colors.text, fontSize: 13, fontWeight: '600' },
  muted: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  listHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  tickAll: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 4 },
  tickAllText: { color: colors.primaryDark, fontSize: 12, fontWeight: '700' },
  checklist: { gap: spacing.sm },
  pieceBlock: { gap: 6 },
  pieceRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  box: {
    width: 24,
    height: 24,
    borderRadius: radius.sharp,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxTicked: { backgroundColor: colors.primary, borderColor: colors.primary },
  pieceText: { flex: 1, minWidth: 0 },
  pieceName: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '600' },
  pieceReplacement: { color: colors.muted, fontSize: 11, marginTop: 2 },
  conditionRow: { marginLeft: 34 },
  suggest: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sharp,
    backgroundColor: colors.lavender,
  },
  suggestText: { flex: 1, color: colors.text, fontSize: 12, fontWeight: '700' },
  risk: { gap: 5, backgroundColor: '#FDF1DC' },
  riskTitle: { color: colors.warning, fontSize: 13, fontWeight: '800' },
  riskText: { color: colors.warning, fontSize: 12, lineHeight: 18 },
  summary: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  rowLabel: { flex: 1, color: colors.muted, fontSize: 12 },
  rowValue: { color: colors.text, fontSize: 13, fontWeight: '700' },
  divider: { height: 1, backgroundColor: colors.border, marginVertical: 2 },
  notes: { minHeight: 76 },
  missing: { gap: 5, backgroundColor: '#FDECEA' },
  missingTitle: { color: colors.danger, fontSize: 13, fontWeight: '800' },
  missingText: { color: colors.danger, fontSize: 12, lineHeight: 18 },
});
