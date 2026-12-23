/**
 * Admin staff account management.
 *
 * Attendants and owners share the single `shop` role, so an account created
 * here can do everything on the shop side. Two things are worth knowing:
 *
 * - Creating an account runs on a second Firebase app so the admin is not
 *   signed out; see `src/lib/staff-accounts.ts`.
 * - An admin cannot set someone else's password without a server, so "reset
 *   password" sends the account holder a reset link instead.
 */
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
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
import { TextField } from '@/components/ui/TextField';
import { colors, spacing } from '@/constants/rentify-theme';
import { useAuthUser } from '@/hooks/use-auth-user';
import { recordAudit } from '@/lib/audit';
import { StaffAccountError, createStaffAccount, sendStaffPasswordReset } from '@/lib/staff-accounts';
import type { UserProfile } from '@/types';

const MIN_PASSWORD_LENGTH = 6;

export default function AdminStaffScreen() {
  const user = useAuthUser();
  const [staff, setStaff] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const [working, setWorking] = useState<string | null>(null);

  const [creating, setCreating] = useState(false);
  const [newAccount, setNewAccount] = useState({
    email: '',
    password: '',
    fullName: '',
    shopName: '',
  });
  const [createError, setCreateError] = useState<string | null>(null);
  const [savingAccount, setSavingAccount] = useState(false);

  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState({ fullName: '', phone: '', shopName: '' });

  useEffect(() => {
    // Keyed on the account so the listener closes when it changes.
    if (!user) return;
    return onSnapshot(
      collection(db, 'users'),
      (snapshot) => {
        const rows = snapshot.docs.map((entry) => ({
          id: entry.id,
          ...entry.data(),
        })) as UserProfile[];
        setStaff(rows.filter((profile) => profile.role === 'shop'));
        setLoadError(false);
        setLoading(false);
      },
      (error) => {
        console.error('Could not load staff accounts:', error);
        setLoadError(true);
        setLoading(false);
      },
    );
  }, [user, reloadCount]);

  const sorted = useMemo(
    () =>
      [...staff].sort((left, right) =>
        (left.fullName || left.email || '').localeCompare(right.fullName || right.email || ''),
      ),
    [staff],
  );

  const create = async () => {
    const email = newAccount.email.trim();
    if (!email || !newAccount.fullName.trim()) {
      setCreateError('Enter a name and an email address.');
      return;
    }
    if (newAccount.password.length < MIN_PASSWORD_LENGTH) {
      setCreateError(`The starting password needs at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }

    setCreateError(null);
    setSavingAccount(true);
    try {
      const uid = await createStaffAccount(newAccount);
      void recordAudit({
        action: 'accountCreated',
        actorRole: 'admin',
        targetId: uid,
        targetLabel: email,
        summary: 'Created a shop account.',
      });
      setNewAccount({ email: '', password: '', fullName: '', shopName: '' });
      setCreating(false);
      notify(
        'Staff account created',
        `${email} can sign in now. Ask them to change the starting password.`,
      );
    } catch (error) {
      setCreateError(
        error instanceof StaffAccountError
          ? error.message
          : 'We could not create this account. Please try again.',
      );
    } finally {
      setSavingAccount(false);
    }
  };

  const saveDetails = async (profile: UserProfile) => {
    setWorking(profile.id);
    try {
      await updateDoc(doc(db, 'users', profile.id), {
        fullName: draft.fullName.trim(),
        phone: draft.phone.trim(),
        shopName: draft.shopName.trim(),
        updatedAt: serverTimestamp(),
      });
      void recordAudit({
        action: 'accountUpdated',
        actorRole: 'admin',
        targetId: profile.id,
        targetLabel: profile.email || profile.id,
        summary: 'Edited a shop account.',
      });
      setEditing(null);
      notify('Account updated', 'The staff details have been saved.');
    } catch (error) {
      console.error('Could not update the staff account:', error);
      notify('Not updated', 'We could not save those changes. Please try again.');
    } finally {
      setWorking(null);
    }
  };

  const toggleSuspension = async (profile: UserProfile) => {
    const deactivating = !profile.suspended;
    const confirmed = await confirmAction(
      deactivating ? 'Deactivate this staff account?' : 'Reactivate this staff account?',
      deactivating
        ? `${profile.email || 'This account'} will lose access to the shop screens until you reactivate it.`
        : `${profile.email || 'This account'} will be able to run the shop again.`,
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
        summary: deactivating ? 'Deactivated a shop account.' : 'Reactivated a shop account.',
      });
    } catch (error) {
      console.error('Could not change the staff account status:', error);
      notify('Not updated', 'We could not change this account. Please try again.');
    } finally {
      setWorking(null);
    }
  };

  const resetPassword = async (profile: UserProfile) => {
    if (!profile.email) {
      notify('No email on file', 'This account has no email address to send a reset link to.');
      return;
    }
    const confirmed = await confirmAction(
      'Send a password reset?',
      `${profile.email} will get an email with a link to choose a new password. Their current password keeps working until they use it.`,
      { confirmLabel: 'Send reset email' },
    );
    if (!confirmed) return;

    setWorking(profile.id);
    try {
      await sendStaffPasswordReset(profile.email);
      void recordAudit({
        action: 'passwordResetSent',
        actorRole: 'admin',
        targetId: profile.id,
        targetLabel: profile.email,
        summary: 'Sent a password reset link to a shop account.',
      });
      notify('Reset email sent', `${profile.email} can now choose a new password.`);
    } catch (error) {
      notify(
        'Reset email not sent',
        error instanceof StaffAccountError ? error.message : 'Please try again in a moment.',
      );
    } finally {
      setWorking(null);
    }
  };

  if (loading) return <Loading fullScreen message="Loading staff accounts…" />;

  if (loadError) {
    return (
      <ErrorState
        fullScreen
        title="Staff accounts unavailable"
        message="We could not load the staff list. Check your connection and try again."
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
          active="staff"
          title="Staff accounts"
          subtitle="Attendants and owners share one shop role, with the same access."
        />

        {creating ? (
          <Card style={styles.createCard}>
            <Text style={styles.cardTitle}>New shop account</Text>
            <TextField
              label="Full name"
              value={newAccount.fullName}
              onChangeText={(value) =>
                setNewAccount((current) => ({ ...current, fullName: value }))
              }
              placeholder="The attendant or owner's name"
              editable={!savingAccount}
            />
            <TextField
              label="Email"
              value={newAccount.email}
              onChangeText={(value) => setNewAccount((current) => ({ ...current, email: value }))}
              placeholder="name@example.com"
              autoCapitalize="none"
              keyboardType="email-address"
              editable={!savingAccount}
            />
            <TextField
              label="Starting password"
              value={newAccount.password}
              onChangeText={(value) =>
                setNewAccount((current) => ({ ...current, password: value }))
              }
              placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
              autoCapitalize="none"
              secureTextEntry
              editable={!savingAccount}
            />
            <TextField
              label="Shop name (optional)"
              value={newAccount.shopName}
              onChangeText={(value) =>
                setNewAccount((current) => ({ ...current, shopName: value }))
              }
              placeholder="Shown to customers"
              editable={!savingAccount}
            />
            <Text style={styles.hint}>
              Give them the starting password in person, then ask them to change it. You can also
              send a reset link once the account exists.
            </Text>
            {createError ? <Text style={styles.error}>{createError}</Text> : null}
            <View style={styles.createActions}>
              <Button
                title="Cancel"
                variant="secondary"
                disabled={savingAccount}
                onPress={() => {
                  setCreating(false);
                  setCreateError(null);
                }}
                style={styles.createAction}
              />
              <Button
                title="Create account"
                loading={savingAccount}
                onPress={() => void create()}
                style={styles.createAction}
              />
            </View>
          </Card>
        ) : (
          <Button
            title="Add a staff account"
            icon="person-add-outline"
            onPress={() => setCreating(true)}
          />
        )}

        {sorted.length === 0 ? (
          <EmptyState
            icon="person-outline"
            title="No staff accounts yet"
            description="Create one so the shop can take bookings and manage the catalog."
          />
        ) : (
          sorted.map((profile) => {
            const isEditing = editing === profile.id;
            return (
              <Card key={profile.id} style={styles.row}>
                <View style={styles.rowHead}>
                  <View style={styles.rowIcon}>
                    <Ionicons name="storefront-outline" size={18} color={colors.primaryDark} />
                  </View>
                  <View style={styles.rowCopy}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {profile.fullName?.trim() || profile.email || profile.id}
                    </Text>
                    <Text style={styles.rowMeta} numberOfLines={1}>
                      {profile.email || 'No email'}
                      {profile.shopName ? ` · ${profile.shopName}` : ''}
                    </Text>
                  </View>
                  <Badge
                    label={profile.suspended ? 'Deactivated' : 'Active'}
                    tone={profile.suspended ? 'danger' : 'success'}
                  />
                </View>

                {isEditing ? (
                  <View style={styles.detail}>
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
                      label="Shop name"
                      value={draft.shopName}
                      onChangeText={(value) =>
                        setDraft((current) => ({ ...current, shopName: value }))
                      }
                    />
                    <View style={styles.actions}>
                      <Button
                        title="Cancel"
                        variant="secondary"
                        onPress={() => setEditing(null)}
                        style={styles.action}
                      />
                      <Button
                        title="Save"
                        loading={working === profile.id}
                        onPress={() => void saveDetails(profile)}
                        style={styles.action}
                      />
                    </View>
                  </View>
                ) : (
                  <View style={styles.actions}>
                    <Button
                      title="Edit"
                      variant="secondary"
                      onPress={() => {
                        setDraft({
                          fullName: profile.fullName ?? '',
                          phone: profile.phone ?? '',
                          shopName: profile.shopName ?? '',
                        });
                        setEditing(profile.id);
                      }}
                      style={styles.action}
                    />
                    <Button
                      title="Reset password"
                      variant="secondary"
                      loading={working === profile.id}
                      onPress={() => void resetPassword(profile)}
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
                )}
              </Card>
            );
          })
        )}

        <View style={styles.noteBox}>
          <Text style={styles.noteTitle}>About passwords</Text>
          <Text style={styles.noteBody}>
            Rentify runs without a server, so nobody — including an admin — can read or set
            another account&apos;s password. Resetting sends the account holder a link to choose
            their own.
          </Text>
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  createCard: { gap: spacing.md },
  cardTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  hint: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  error: { color: colors.danger, fontSize: 12, lineHeight: 17 },
  createActions: { flexDirection: 'row', gap: spacing.sm },
  createAction: { flex: 1, minHeight: 44 },
  row: { padding: spacing.md, gap: spacing.sm },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  rowIcon: {
    width: 38,
    height: 38,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowCopy: { flex: 1, minWidth: 0, gap: 3 },
  rowTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  rowMeta: { color: colors.muted, fontSize: 11 },
  detail: {
    gap: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.hairlineSoft,
    paddingTop: spacing.md,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  action: { flexGrow: 1, flexBasis: '30%', minHeight: 42 },
  noteBox: {
    gap: 4,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.hairlineSoft,
  },
  noteTitle: { color: colors.text, fontSize: 12, fontWeight: '700' },
  noteBody: { color: colors.muted, fontSize: 11, lineHeight: 16 },
});
