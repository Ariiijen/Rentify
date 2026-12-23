/**
 * Admin booking override.
 *
 * The shop runs its own bookings; an admin steps in only when something has
 * gone wrong — a request declined by mistake, or a booking confirmed that
 * should not have been. Every override needs a written reason, which is kept
 * on the booking itself as well as in the audit log, so the shop can see why
 * their decision changed without having to ask.
 *
 * The write goes through `overrideBooking`, which handles the calendar locks:
 * cancelling frees the dates, reinstating takes them back and fails if
 * someone else has since claimed them.
 */
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { collection, onSnapshot } from 'firebase/firestore';

import { auth, db } from '../../../firebaseConfig';
import { AdminHeader } from '@/components/admin-header';
import { notify } from '@/components/ui/alert-host';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { Select } from '@/components/ui/Select';
import { TextField } from '@/components/ui/TextField';
import { colors, radius, spacing } from '@/constants/rentify-theme';
import { InvalidBookingError, UnavailableError, overrideBooking } from '@/domain/bookings';
import type { OverrideStatus } from '@/domain/bookings';
import { formatDateRange } from '@/domain/dates';
import { formatPeso } from '@/domain/money';
import { useAuthUser } from '@/hooks/use-auth-user';
import { recordAudit } from '@/lib/audit';
import { notifyCustomer } from '@/lib/notifications';
import { BOOKING_STATUS_LABELS } from '@/types';
import type { Booking, BookingStatus } from '@/types';

const FILTERS = [
  { value: 'open', label: 'Open' },
  { value: 'pending', label: 'Pending' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'all', label: 'All' },
] as const;

type Filter = (typeof FILTERS)[number]['value'];

const OVERRIDE_OPTIONS: { value: OverrideStatus; label: string }[] = [
  { value: 'pending', label: 'Back to pending' },
  { value: 'confirmed', label: 'Confirm' },
  { value: 'cancelled', label: 'Cancel' },
];

/** A booking still in play, as opposed to one that has run its course. */
function isOpen(status: BookingStatus): boolean {
  return status === 'pending' || status === 'confirmed' || status === 'pickedUp' ||
    status === 'ongoing';
}

function statusTone(status: BookingStatus): 'success' | 'warning' | 'danger' | 'info' {
  if (status === 'returned') return 'success';
  if (status === 'cancelled') return 'danger';
  if (status === 'pending') return 'warning';
  return 'info';
}

export default function AdminBookingsScreen() {
  const user = useAuthUser();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('open');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [target, setTarget] = useState<OverrideStatus | null>(null);
  const [reason, setReason] = useState('');
  const [working, setWorking] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    // Keyed on the account so the listener closes when it changes.
    if (!user) return;
    return onSnapshot(
      collection(db, 'bookings'),
      (snapshot) => {
        const rows = snapshot.docs.map(
          (entry) => ({ id: entry.id, ...entry.data() }) as Booking,
        );
        rows.sort((left, right) => (right.startDate ?? '').localeCompare(left.startDate ?? ''));
        setBookings(rows);
        setLoadError(false);
        setLoading(false);
      },
      (error) => {
        console.error('Could not load bookings:', error);
        setLoadError(true);
        setLoading(false);
      },
    );
  }, [user, reloadCount]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return bookings.filter((booking) => {
      const status = booking.status ?? 'pending';
      if (filter === 'open' && !isOpen(status)) return false;
      if (filter === 'pending' && status !== 'pending') return false;
      if (filter === 'cancelled' && status !== 'cancelled') return false;
      if (!needle) return true;
      const names = (booking.items ?? []).map((line) => line.name).join(' ');
      return `${booking.customerName ?? ''} ${names} ${booking.id}`
        .toLowerCase()
        .includes(needle);
    });
  }, [bookings, filter, search]);

  const openOverride = (booking: Booking) => {
    const open = expanded === booking.id;
    setExpanded(open ? null : booking.id);
    setTarget(null);
    setReason('');
  };

  const apply = async (booking: Booking) => {
    const admin = auth.currentUser;
    if (!admin) {
      notify('Sign in required', 'Sign in again before overriding a booking.');
      return;
    }
    if (!target) {
      notify('Pick an outcome', 'Choose what this booking should become.');
      return;
    }

    setWorking(true);
    try {
      await overrideBooking({
        bookingId: booking.id,
        status: target,
        reason,
        adminId: admin.uid,
      });
      void notifyCustomer({
        userId: booking.userId,
        type: 'bookingOverridden',
        title:
          target === 'cancelled' ? 'Your booking was cancelled' : 'Your booking has changed',
        body: `${BOOKING_STATUS_LABELS[target]}: ${reason.trim()}`,
        href: '/(tabs)/(customer)/bookings',
      });
      void recordAudit({
        action: 'bookingOverridden',
        actorRole: 'admin',
        targetId: booking.id,
        targetLabel: booking.customerName || booking.id,
        summary: `Overrode a booking from ${BOOKING_STATUS_LABELS[booking.status ?? 'pending']} to ${BOOKING_STATUS_LABELS[target]}: ${reason.trim()}`,
      });
      setExpanded(null);
      setTarget(null);
      setReason('');
      notify('Booking overridden', 'The shop sees the new status and your reason.');
    } catch (error) {
      if (error instanceof InvalidBookingError) {
        notify('Not overridden', error.message);
      } else if (error instanceof UnavailableError) {
        notify(
          'Those dates are taken',
          `This booking cannot be reinstated because another booking now holds the dates.\n\n${error.message}`,
        );
      } else {
        console.error('Could not override the booking:', error);
        notify('Not overridden', 'We could not change this booking. Please try again.');
      }
    } finally {
      setWorking(false);
    }
  };

  if (loading) return <Loading fullScreen message="Loading bookings…" />;

  if (loadError) {
    return (
      <ErrorState
        fullScreen
        title="Bookings unavailable"
        message="We could not load the bookings. Check your connection and try again."
        onRetry={() => {
          setLoading(true);
          setLoadError(false);
          setReloadCount((count) => count + 1);
        }}
      />
    );
  }

  return (
    <Screen contained>
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <AdminHeader
          active="bookings"
          title="Bookings"
          subtitle="Override a booking the shop has got wrong. A reason is required."
        />

        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search by customer, item or booking id"
          placeholderTextColor={colors.muted}
          accessibilityLabel="Search bookings"
          style={styles.search}
        />
        <Select horizontal options={FILTERS} value={filter} onChange={setFilter} />

        {visible.length === 0 ? (
          <EmptyState
            icon="calendar-outline"
            title="No bookings match"
            description="Try a different search or filter."
          />
        ) : (
          visible.map((booking) => {
            const open = expanded === booking.id;
            const status = booking.status ?? 'pending';
            const names = (booking.items ?? []).map((line) => line.name).join(', ');
            return (
              <Card key={booking.id} style={styles.row}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: open }}
                  onPress={() => openOverride(booking)}
                  style={styles.rowHead}
                >
                  <View style={styles.rowCopy}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {booking.customerName || 'Customer'}
                    </Text>
                    <Text style={styles.rowMeta} numberOfLines={1}>
                      {names || 'No items'} · {formatDateRange(booking.startDate, booking.endDate)}
                    </Text>
                  </View>
                  <Badge label={BOOKING_STATUS_LABELS[status] ?? status} tone={statusTone(status)} />
                  <Ionicons
                    name={open ? 'chevron-up' : 'chevron-down'}
                    size={17}
                    color={colors.muted}
                  />
                </Pressable>

                {open ? (
                  <View style={styles.detail}>
                    <DetailLine label="Rental" value={formatPeso(booking.total ?? 0)} />
                    <DetailLine label="Deposit" value={formatPeso(booking.deposit ?? 0)} />
                    <DetailLine
                      label="Source"
                      value={booking.source === 'walkin' ? 'Walk-in' : 'Online'}
                    />
                    {booking.declineReason ? (
                      <DetailLine label="Shop's reason" value={booking.declineReason} />
                    ) : null}
                    {booking.overrideReason ? (
                      <DetailLine label="Last override" value={booking.overrideReason} />
                    ) : null}

                    <Text style={styles.overrideTitle}>Override</Text>
                    <Select
                      options={OVERRIDE_OPTIONS}
                      value={target}
                      onChange={setTarget}
                    />
                    <TextField
                      label="Reason (required)"
                      value={reason}
                      onChangeText={setReason}
                      multiline
                      textAlignVertical="top"
                      placeholder="Why the shop's decision is being changed."
                      style={styles.reasonInput}
                    />
                    <Text style={styles.note}>
                      Cancelling frees the dates. Reinstating takes them back and fails if another
                      booking has since claimed them.
                    </Text>
                    <Button
                      title="Apply override"
                      loading={working}
                      disabled={!target || reason.trim().length < 4}
                      onPress={() => void apply(booking)}
                    />
                  </View>
                ) : null}
              </Card>
            );
          })
        )}
      </ScrollView>
    </Screen>
  );
}

function DetailLine({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailLine}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  search: {
    minHeight: 44,
    borderRadius: radius.sharp,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    color: colors.text,
    fontSize: 14,
  },
  row: { padding: spacing.md, gap: spacing.sm },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
  rowCopy: { flex: 1, minWidth: 0, gap: 3 },
  rowTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  rowMeta: { color: colors.muted, fontSize: 11 },
  detail: {
    gap: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.hairlineSoft,
    paddingTop: spacing.md,
  },
  detailLine: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  detailLabel: { width: 112, color: colors.muted, fontSize: 11 },
  detailValue: { flex: 1, color: colors.text, fontSize: 12, lineHeight: 17 },
  overrideTitle: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
    marginTop: spacing.sm,
  },
  reasonInput: { minHeight: 76, paddingTop: 11 },
  note: { color: colors.muted, fontSize: 11, lineHeight: 16 },
});
