/**
 * One booking, as staff see it.
 *
 * Confirming re-checks availability through `confirmBooking`, because a
 * request can sit pending while a walk-in claims the same days. Rejecting
 * always records a reason so the customer is told why.
 */
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import type { Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { collection, doc, getDocs, onSnapshot, query, where } from 'firebase/firestore';

import { db } from '../../../../firebaseConfig';
import { Receipt } from '@/components/receipt';
import { notify } from '@/components/ui/alert-host';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { Select } from '@/components/ui/Select';
import { TextField } from '@/components/ui/TextField';
import { colors, radius, spacing } from '@/constants/rentify-theme';
import { bookingCoversItem, nextPickupAfter } from '@/domain/availability';
import {
  advanceStage,
  confirmBooking,
  declineBooking,
  InvalidBookingError,
  UnavailableError,
} from '@/domain/bookings';
import { formatDateRange, formatDisplayDate } from '@/domain/dates';
import {
  describeAtRisk,
  describeDaysLeft,
  isAtRisk,
  nextStageLabel,
  stageForBooking,
} from '@/domain/rules';
import { useAuthUser } from '@/hooks/use-auth-user';
import { notifyCustomer } from '@/lib/notifications';
import { BOOKING_STAGE_LABELS } from '@/types';
import type { Booking } from '@/types';

const REJECT_REASONS = [
  'Item is already booked for those dates',
  'Item needs repair or cleaning',
  'Shop is closed on those dates',
  'Could not reach the customer',
  'Other reason',
] as const;

type RejectReason = (typeof REJECT_REASONS)[number];

/** Names the pieces in a booking, short enough for a notification line. */
function itemSummary(booking: Booking): string {
  const names = (booking.items ?? []).map((line) => line.name).filter(Boolean);
  if (names.length === 0) return 'Your booking';
  if (names.length === 1) return names[0];
  return `${names[0]} and ${names.length - 1} more`;
}

export default function ShopBookingDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const user = useAuthUser();
  const [booking, setBooking] = useState<Booking | null>(null);
  const [loading, setLoading] = useState(true);
  const [notOwned, setNotOwned] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);

  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState<RejectReason | null>(null);
  const [otherReason, setOtherReason] = useState('');
  const [nextPickup, setNextPickup] = useState<string | null>(null);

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
        console.error('Could not load shop booking details:', error);
        setLoading(false);
        setLoadError(true);
      },
    );
  }, [id, user, reloadCount]);

  const firstItemId = booking?.items?.[0]?.itemId ?? booking?.itemId ?? '';

  // Only later bookings matter for the at-risk check, so ask for just those.
  useEffect(() => {
    if (!user || !booking || !firstItemId) return;
    let cancelled = false;
    void (async () => {
      try {
        const later = await getDocs(
          query(
            collection(db, 'bookings'),
            where('shopId', '==', user.uid),
            where('startDate', '>', booking.endDate),
          ),
        );
        const rows = later.docs.map((entry) => ({
          id: entry.id,
          ...entry.data(),
        })) as Booking[];
        if (cancelled) return;
        setNextPickup(
          nextPickupAfter(
            rows.filter((row) => bookingCoversItem(row, firstItemId)),
            firstItemId,
            booking.endDate,
            booking.id,
          ),
        );
      } catch (error) {
        console.error('Could not check the next pickup for this item:', error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, booking, firstItemId]);

  const atRisk = useMemo(
    () => (booking ? isAtRisk(booking, nextPickup) : false),
    [booking, nextPickup],
  );

  const confirm = async () => {
    if (!booking) return;
    setSaving(true);
    setConflict(null);
    try {
      await confirmBooking(booking.id);
      void notifyCustomer({
        userId: booking.userId,
        type: 'bookingConfirmed',
        title: 'Your booking is confirmed',
        body: `${itemSummary(booking)} is reserved for ${formatDateRange(booking.startDate, booking.endDate)}.`,
        href: '/(tabs)/(customer)/bookings',
      });
      notify('Reservation confirmed', 'The customer can now pick this up on the start date.');
    } catch (error) {
      if (error instanceof UnavailableError) {
        // Staff need the reason, not just a refusal.
        setConflict(error.message);
        return;
      }
      if (error instanceof InvalidBookingError) {
        notify('Cannot confirm', error.message);
        return;
      }
      console.error('Could not confirm the reservation:', error);
      notify('Not confirmed', 'We could not confirm this reservation. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const reject = async () => {
    if (!booking) return;
    const text = reason === 'Other reason' ? otherReason.trim() : (reason ?? '');
    if (!text) {
      notify('Add a reason', 'Pick a reason so the customer knows why.');
      return;
    }
    setSaving(true);
    try {
      await declineBooking(booking.id, text);
      void notifyCustomer({
        userId: booking.userId,
        type: 'bookingDeclined',
        title: 'Your booking was declined',
        body: `${itemSummary(booking)}: ${text}`,
        href: '/(tabs)/(customer)/bookings',
      });
      setRejecting(false);
      notify('Reservation rejected', 'The dates have been freed up for other customers.');
    } catch (error) {
      if (error instanceof InvalidBookingError) {
        notify('Add a reason', error.message);
        return;
      }
      console.error('Could not reject the reservation:', error);
      notify('Not rejected', 'We could not update this reservation. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const moveOn = async () => {
    if (!booking) return;
    setSaving(true);
    try {
      await advanceStage(booking);
    } catch (error) {
      if (error instanceof InvalidBookingError) {
        notify('Cannot move this booking', error.message);
        return;
      }
      console.error('Could not move the booking to the next stage:', error);
      notify('Not updated', 'We could not move this booking. Please try again.');
    } finally {
      setSaving(false);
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

  const stage = stageForBooking(booking);
  const isPending = booking.status === 'pending';
  const isCancelled = booking.status === 'cancelled';
  const stageAction = isPending || isCancelled ? null : nextStageLabel(stage);

  return (
    <Screen contained>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View>
          <Text style={styles.eyebrow}>BOOKING DETAILS</Text>
          <View style={styles.titleRow}>
            <Text style={styles.title}>
              {booking.source === 'walkin' ? 'Walk-in rental' : 'Rental request'}
            </Text>
            <Badge
              label={isPending ? 'Pending' : isCancelled ? 'Cancelled' : BOOKING_STAGE_LABELS[stage]}
              tone={isPending ? 'warning' : isCancelled ? 'danger' : 'info'}
            />
          </View>
          <Text style={styles.reference}>#{booking.id.slice(0, 10).toUpperCase()}</Text>
        </View>

        {atRisk && nextPickup ? (
          <Card style={styles.riskCard}>
            <View style={styles.riskHead}>
              <Ionicons name="warning-outline" size={18} color={colors.warning} />
              <Text style={styles.riskTitle}>At risk of running into the next pickup</Text>
            </View>
            <Text style={styles.riskText}>{describeAtRisk(booking, nextPickup)}</Text>
          </Card>
        ) : null}

        <Card style={styles.card}>
          <View style={styles.customerRow}>
            <View style={styles.customerIcon}>
              <Ionicons name="person-outline" size={21} color={colors.primaryDark} />
            </View>
            <View style={styles.customerInfo}>
              <Text style={styles.label}>CUSTOMER</Text>
              <Text style={styles.customerName}>{booking.customerName || 'Customer'}</Text>
              {booking.customerPhone ? (
                <Text style={styles.muted}>{booking.customerPhone}</Text>
              ) : null}
            </View>
          </View>
          <View style={styles.divider} />
          <Text style={styles.label}>RENTAL DATES</Text>
          <Text style={styles.value}>{formatDateRange(booking.startDate, booking.endDate)}</Text>
          <Text style={styles.muted}>{describeDaysLeft(booking.endDate)}</Text>
          {booking.blockedUntil && booking.blockedUntil !== booking.endDate ? (
            <Text style={styles.muted}>
              Held for cleaning until {formatDisplayDate(booking.blockedUntil)}
            </Text>
          ) : null}
          {booking.returnedOn ? (
            <Text style={styles.muted}>
              Returned {formatDisplayDate(booking.returnedOn)}
              {booking.daysLate ? ` · ${booking.daysLate} day(s) late` : ''}
            </Text>
          ) : null}
        </Card>

        {booking.customerNote ? (
          <Card style={styles.card}>
            <Text style={styles.label}>NOTE FROM THE CUSTOMER</Text>
            <Text style={styles.value}>{booking.customerNote}</Text>
          </Card>
        ) : null}

        <Receipt booking={booking} title="Digital receipt" />

        {booking.conditionNotes ? (
          <Card style={styles.card}>
            <Text style={styles.label}>CONDITION NOTES</Text>
            <Text style={styles.value}>{booking.conditionNotes}</Text>
          </Card>
        ) : null}

        {conflict ? (
          <Card style={styles.conflictCard}>
            <Text style={styles.conflictTitle}>Cannot confirm, those dates are taken</Text>
            <Text style={styles.conflictText}>{conflict}</Text>
            <Text style={styles.conflictHint}>
              Reject this request with a reason, or ask the customer for different dates.
            </Text>
          </Card>
        ) : null}

        {isPending && !rejecting ? (
          <View style={styles.actions}>
            <Button
              title="Confirm reservation"
              icon="checkmark-circle-outline"
              loading={saving}
              onPress={() => void confirm()}
            />
            <Button
              title="Reject reservation"
              variant="secondary"
              icon="close-circle-outline"
              disabled={saving}
              onPress={() => setRejecting(true)}
            />
          </View>
        ) : null}

        {isPending && rejecting ? (
          <Card style={styles.card}>
            <Text style={styles.sectionTitle}>Reject this request</Text>
            <Text style={styles.muted}>
              The customer sees this reason, and the dates are freed up straight away.
            </Text>
            <Select
              label="Reason"
              options={REJECT_REASONS}
              value={reason}
              onChange={setReason}
            />
            {reason === 'Other reason' ? (
              <TextField
                label="Tell the customer why"
                value={otherReason}
                onChangeText={setOtherReason}
                placeholder="Short explanation"
                maxLength={140}
                multiline
              />
            ) : null}
            <Button
              title="Reject and free the dates"
              loading={saving}
              onPress={() => void reject()}
            />
            <Button
              title="Keep it pending"
              variant="secondary"
              disabled={saving}
              onPress={() => {
                setRejecting(false);
                setReason(null);
                setOtherReason('');
              }}
            />
          </Card>
        ) : null}

        {isCancelled && booking.declineReason ? (
          <Card style={styles.card}>
            <Text style={styles.label}>REASON GIVEN</Text>
            <Text style={styles.value}>{booking.declineReason}</Text>
          </Card>
        ) : null}

        {stageAction ? (
          <View style={styles.actions}>
            {stage === 'reserved' || stage === 'out' ? (
              <Button
                title={stageAction}
                icon={stage === 'reserved' ? 'bag-check-outline' : 'checkmark-done-outline'}
                onPress={() => router.push(`/shop/handover/${booking.id}` as Href)}
              />
            ) : (
              <Button title={stageAction} loading={saving} onPress={() => void moveOn()} />
            )}
          </View>
        ) : null}

        {stage === 'ready' && !isPending && !isCancelled ? (
          <View style={styles.completed}>
            <Ionicons name="checkmark-circle" size={20} color={colors.success} />
            <Text style={styles.completedText}>Finished and back on the shelf</Text>
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  eyebrow: { color: colors.primaryDark, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 4 },
  title: { color: colors.text, fontSize: 25, fontWeight: '800' },
  reference: { color: colors.muted, fontSize: 11, marginTop: 4 },
  card: { gap: 11 },
  riskCard: { gap: 6, backgroundColor: '#FDF1DC' },
  riskHead: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  riskTitle: { flex: 1, color: colors.warning, fontSize: 13, fontWeight: '800' },
  riskText: { color: colors.warning, fontSize: 12, lineHeight: 18 },
  customerRow: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  customerIcon: {
    width: 42,
    height: 42,
    borderRadius: radius.sharp,
    backgroundColor: colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
  },
  customerInfo: { flex: 1, gap: 4 },
  label: { color: colors.muted, fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  customerName: { color: colors.text, fontSize: 14, fontWeight: '700' },
  divider: { height: 1, backgroundColor: colors.border, marginVertical: 3 },
  value: { color: colors.text, fontSize: 14, fontWeight: '600' },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  muted: { color: colors.muted, fontSize: 12, lineHeight: 18 },
  conflictCard: { gap: 5, backgroundColor: '#FDECEA' },
  conflictTitle: { color: colors.danger, fontSize: 13, fontWeight: '800' },
  conflictText: { color: colors.danger, fontSize: 12, lineHeight: 18 },
  conflictHint: { color: colors.danger, fontSize: 11, lineHeight: 16 },
  actions: { gap: spacing.sm },
  completed: {
    minHeight: 48,
    borderRadius: radius.sharp,
    backgroundColor: '#E7F7EF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  completedText: { color: colors.success, fontSize: 14, fontWeight: '700' },
});
