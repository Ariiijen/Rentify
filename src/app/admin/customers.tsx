/**
 * Admin customer management.
 *
 * An admin can correct a customer's contact details, flag an account to keep
 * an eye on, or deactivate one entirely. Measurements and bookings are the
 * customer's and the shop's business respectively, so neither is editable
 * here; the security rules enforce that, not just this screen.
 */
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { collection, doc, onSnapshot, serverTimestamp, updateDoc } from 'firebase/firestore';

import { db } from '../../../firebaseConfig';
import { AdminHeader } from '@/components/admin-header';
import { confirmAction, notify } from '@/components/ui/alert-host';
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
import { formatDisplayDate } from '@/domain/dates';
import { useAuthUser } from '@/hooks/use-auth-user';
import { recordAudit } from '@/lib/audit';
import { PICKUP_PREFERENCE_LABELS } from '@/types';
import type { Booking, UserProfile } from '@/types';

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'flagged', label: 'Flagged' },
  { value: 'deactivated', label: 'Deactivated' },
] as const;

type Filter = (typeof FILTERS)[number]['value'];

export default function AdminCustomersScreen() {
  const user = useAuthUser();
  const [customers, setCustomers] = useState<UserProfile[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState({ fullName: '', phone: '', address: '' });
  const [working, setWorking] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    // Keyed on the account so the listeners close when it changes.
    if (!user) return;
    const stopUsers = onSnapshot(
      collection(db, 'users'),
      (snapshot) => {
        const rows = snapshot.docs
          .map((entry) => ({ id: entry.id, ...entry.data() })) as UserProfile[];
        setCustomers(rows.filter((profile) => profile.role === 'customer'));
        setLoadError(false);
        setLoading(false);
      },
      (error) => {
        console.error('Could not load customers:', error);
        setLoadError(true);
        setLoading(false);
      },
    );
    const stopBookings = onSnapshot(
      collection(db, 'bookings'),
      (snapshot) => {
        setBookings(
          snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })) as Booking[],
        );
      },
      (error) => {
        // Only the per-customer rental count depends on this.
        console.error('Could not load bookings for the customer list:', error);
      },
    );
    return () => {
      stopUsers();
      stopBookings();
    };
  }, [user, reloadCount]);

  const bookingCounts = useMemo(() => {
    const counts = new Map<string, number>();
    bookings.forEach((booking) => {
      if (!booking.userId) return;
      counts.set(booking.userId, (counts.get(booking.userId) ?? 0) + 1);
    });
    return counts;
  }, [bookings]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return customers
      .filter((profile) => {
        if (filter === 'active' && (profile.suspended || profile.flagged)) return false;
        if (filter === 'flagged' && !profile.flagged) return false;
        if (filter === 'deactivated' && !profile.suspended) return false;
        if (!needle) return true;
        return `${profile.fullName ?? ''} ${profile.email ?? ''} ${profile.phone ?? ''}`
          .toLowerCase()
          .includes(needle);
      })
      .sort((left, right) =>
        (left.fullName || left.email || '').localeCompare(right.fullName || right.email || ''),
      );
  }, [customers, filter, search]);

  const saveDetails = async (profile: UserProfile) => {
    setWorking(profile.id);
    try {
      await updateDoc(doc(db, 'users', profile.id), {
        fullName: draft.fullName.trim(),
        phone: draft.phone.trim(),
        address: draft.address.trim(),
        updatedAt: serverTimestamp(),
      });
      void recordAudit({
        action: 'accountUpdated',
        actorRole: 'admin',
        targetId: profile.id,
        targetLabel: profile.email || profile.id,
        summary: 'Edited a customer\u2019s contact details.',
      });
      setEditing(null);
      notify('Customer updated', 'The contact details have been saved.');
    } catch (error) {
      console.error('Could not update the customer:', error);
      notify('Not updated', 'We could not save those changes. Please try again.');
    } finally {
      setWorking(null);
    }
  };

  const toggleSuspension = async (profile: UserProfile) => {
    const deactivating = !profile.suspended;
    const confirmed = await confirmAction(
      deactivating ? 'Deactivate this account?' : 'Reactivate this account?',
      deactivating
        ? `${profile.email || 'This customer'} will not be able to sign in or book until you reactivate them.`
        : `${profile.email || 'This customer'} will be able to sign in and book again.`,
      { confirmLabel: deactivating ? 'Deactivate' : 'Reactivate', destructive: deactivating },
    );
    if (!confirmed) return;

    setWorking(profile.id);
    try {
      await updateDoc(doc(db, 'users', profile.id), {
        suspended: deactivating,
        updatedAt: serverTimestamp(),
      });
      void recordAudit({
        action: deactivating ? 'accountDeactivated' : 'accountReactivated',
        actorRole: 'admin',
        targetId: profile.id,
        targetLabel: profile.email || profile.id,
        summary: deactivating
          ? 'Deactivated a customer account.'
          : 'Reactivated a customer account.',
      });
    } catch (error) {
      console.error('Could not change the account status:', error);
      notify('Not updated', 'We could not change this account. Please try again.');
    } finally {
      setWorking(null);
    }
  };

  const toggleFlag = async (profile: UserProfile) => {
    const flagging = !profile.flagged;
    setWorking(profile.id);
    try {
      await updateDoc(doc(db, 'users', profile.id), {
        flagged: flagging,
        // The reason is cleared with the flag so a stale note cannot outlive it.
        flagReason: flagging ? 'Flagged by an administrator for review.' : '',
        updatedAt: serverTimestamp(),
      });
      void recordAudit({
        action: flagging ? 'accountFlagged' : 'accountUnflagged',
        actorRole: 'admin',
        targetId: profile.id,
        targetLabel: profile.email || profile.id,
        summary: flagging ? 'Flagged a customer for review.' : 'Cleared a customer flag.',
      });
    } catch (error) {
      console.error('Could not change the account flag:', error);
      notify('Not updated', 'We could not flag this account. Please try again.');
    } finally {
      setWorking(null);
    }
  };

  if (loading) return <Loading fullScreen message="Loading customers…" />;

  if (loadError) {
    return (
      <ErrorState
        fullScreen
        title="Customers unavailable"
        message="We could not load the customer list. Check your connection and try again."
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
          active="customers"
          title="Customers"
          subtitle={`${customers.length} ${customers.length === 1 ? 'account' : 'accounts'} on the pilot.`}
        />

        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search by name, email or mobile"
          placeholderTextColor={colors.muted}
          accessibilityLabel="Search customers"
          style={styles.search}
        />
        <Select horizontal options={FILTERS} value={filter} onChange={setFilter} />

        {visible.length === 0 ? (
          <EmptyState
            icon="people-outline"
            title="No customers match"
            description="Try a different search or filter."
          />
        ) : (
          visible.map((profile) => {
            const open = expanded === profile.id;
            const isEditing = editing === profile.id;
            return (
              <Card key={profile.id} style={styles.row}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: open }}
                  onPress={() => {
                    setExpanded(open ? null : profile.id);
                    setEditing(null);
                  }}
                  style={styles.rowHead}
                >
                  <View style={styles.rowCopy}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {profile.fullName?.trim() || profile.email || profile.id}
                    </Text>
                    <Text style={styles.rowMeta} numberOfLines={1}>
                      {profile.email || 'No email'} ·{' '}
                      {bookingCounts.get(profile.id) ?? 0} bookings
                    </Text>
                  </View>
                  {profile.flagged ? <Badge label="Flagged" tone="warning" /> : null}
                  {profile.suspended ? <Badge label="Deactivated" tone="danger" /> : null}
                  <Ionicons
                    name={open ? 'chevron-up' : 'chevron-down'}
                    size={17}
                    color={colors.muted}
                  />
                </Pressable>

                {open ? (
                  <View style={styles.detail}>
                    {isEditing ? (
                      <>
                        <TextField
                          label="Full name"
                          value={draft.fullName}
                          onChangeText={(value) =>
                            setDraft((current) => ({ ...current, fullName: value }))
                          }
                        />
                        <TextField
                          label="Mobile number"
                          value={draft.phone}
                          onChangeText={(value) =>
                            setDraft((current) => ({ ...current, phone: value }))
                          }
                          keyboardType="phone-pad"
                        />
                        <TextField
                          label="Address"
                          value={draft.address}
                          onChangeText={(value) =>
                            setDraft((current) => ({ ...current, address: value }))
                          }
                          multiline
                          textAlignVertical="top"
                          style={styles.addressInput}
                        />
                        <View style={styles.editActions}>
                          <Button
                            title="Cancel"
                            variant="secondary"
                            onPress={() => setEditing(null)}
                            style={styles.editAction}
                          />
                          <Button
                            title="Save"
                            loading={working === profile.id}
                            onPress={() => void saveDetails(profile)}
                            style={styles.editAction}
                          />
                        </View>
                      </>
                    ) : (
                      <>
                        <DetailLine label="Mobile" value={profile.phone || 'Not added'} />
                        <DetailLine label="Address" value={profile.address || 'Not added'} />
                        <DetailLine
                          label="Preferred pickup"
                          value={PICKUP_PREFERENCE_LABELS[profile.pickupPreference ?? 'inStore']}
                        />
                        <DetailLine
                          label="Event date"
                          value={
                            profile.eventDate ? formatDisplayDate(profile.eventDate) : 'Not set'
                          }
                        />
                        {profile.flagged && profile.flagReason ? (
                          <DetailLine label="Flag" value={profile.flagReason} />
                        ) : null}

                        <View style={styles.actions}>
                          <Button
                            title="Edit details"
                            variant="secondary"
                            onPress={() => {
                              setDraft({
                                fullName: profile.fullName ?? '',
                                phone: profile.phone ?? '',
                                address: profile.address ?? '',
                              });
                              setEditing(profile.id);
                            }}
                            style={styles.action}
                          />
                          <Button
                            title={profile.flagged ? 'Clear flag' : 'Flag account'}
                            variant="secondary"
                            loading={working === profile.id}
                            onPress={() => void toggleFlag(profile)}
                            style={styles.action}
                          />
                          <Button
                            title={profile.suspended ? 'Reactivate' : 'Deactivate'}
                            variant={profile.suspended ? 'primary' : 'secondary'}
                            loading={working === profile.id}
                            onPress={() => void toggleSuspension(profile)}
                            style={styles.action}
                          />
                        </View>
                      </>
                    )}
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
  addressInput: { minHeight: 70, paddingTop: 11 },
  editActions: { flexDirection: 'row', gap: spacing.sm },
  editAction: { flex: 1, minHeight: 42 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: 4 },
  action: { flexGrow: 1, flexBasis: '30%', minHeight: 42 },
});
