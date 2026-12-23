/**
 * The audit log, readable by admins only.
 *
 * Entries are appended by whichever client performed the action and the
 * security rules forbid updating or deleting them, so the log can grow but
 * not be rewritten. Filtering happens on the client, which keeps the query a
 * plain ordered read and needs no composite index.
 */
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';

import { db } from '../../../firebaseConfig';
import { AdminHeader } from '@/components/admin-header';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { Select } from '@/components/ui/Select';
import { colors, radius, spacing } from '@/constants/rentify-theme';
import { useAuthUser } from '@/hooks/use-auth-user';
import { AUDIT_ACTION_LABELS } from '@/types';
import type { AuditEntry } from '@/types';

/** Enough to cover a pilot's whole history without an endless list. */
const MAX_ENTRIES = 300;

const GROUPS = [
  { value: 'all', label: 'Everything' },
  { value: 'logins', label: 'Sign-ins' },
  { value: 'accounts', label: 'Account changes' },
  { value: 'rules', label: 'Rule changes' },
] as const;

type Group = (typeof GROUPS)[number]['value'];

const ACCOUNT_ACTIONS = new Set([
  'accountCreated',
  'accountUpdated',
  'accountDeactivated',
  'accountReactivated',
  'accountFlagged',
  'accountUnflagged',
  'passwordResetSent',
]);

const ACTION_ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  login: 'log-in-outline',
  accountCreated: 'person-add-outline',
  accountUpdated: 'create-outline',
  accountDeactivated: 'close-circle-outline',
  accountReactivated: 'checkmark-circle-outline',
  accountFlagged: 'flag-outline',
  accountUnflagged: 'flag-outline',
  passwordResetSent: 'key-outline',
  ruleChanged: 'options-outline',
  bookingStatusChanged: 'swap-horizontal-outline',
};

/** "17 Dec 2026, 14:05", or a placeholder while the server stamp lands. */
function formatWhen(entry: AuditEntry): string {
  const at = entry.createdAt?.toDate?.();
  if (!at) return 'Just now';
  return at.toLocaleString('en-PH', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function AdminAuditScreen() {
  const user = useAuthUser();
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [group, setGroup] = useState<Group>('all');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    // Keyed on the account so the listener closes when it changes.
    if (!user) return;
    return onSnapshot(
      query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(MAX_ENTRIES)),
      (snapshot) => {
        setEntries(
          snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })) as AuditEntry[],
        );
        setLoadError(false);
        setLoading(false);
      },
      (error) => {
        console.error('Could not load the audit log:', error);
        setLoadError(true);
        setLoading(false);
      },
    );
  }, [user, reloadCount]);

  const visible = useMemo(() => {
    if (group === 'all') return entries;
    return entries.filter((entry) => {
      if (group === 'logins') return entry.action === 'login';
      if (group === 'rules') return entry.action === 'ruleChanged';
      return ACCOUNT_ACTIONS.has(entry.action);
    });
  }, [entries, group]);

  if (loading) return <Loading fullScreen message="Loading the audit log…" />;

  if (loadError) {
    return (
      <ErrorState
        fullScreen
        title="Audit log unavailable"
        message="We could not load the audit log. Check your connection and try again."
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
      <ScrollView contentContainerStyle={styles.page}>
        <AdminHeader
          active="audit"
          title="Audit log"
          subtitle="Who did what, and when. Only administrators can read this."
        />

        <Select horizontal options={GROUPS} value={group} onChange={setGroup} />

        {visible.length === 0 ? (
          <EmptyState
            icon="document-text-outline"
            title="Nothing logged yet"
            description="Sign-ins and account changes are recorded here as they happen."
          />
        ) : (
          <Card style={styles.log}>
            {visible.map((entry, index) => (
              <View
                key={entry.id}
                style={[styles.entry, index > 0 && styles.entryDivided]}
              >
                <View style={styles.entryIcon}>
                  <Ionicons
                    name={ACTION_ICONS[entry.action] ?? 'ellipse-outline'}
                    size={16}
                    color={colors.primaryDark}
                  />
                </View>
                <View style={styles.entryCopy}>
                  <Text style={styles.entryAction}>
                    {AUDIT_ACTION_LABELS[entry.action] ?? entry.action}
                  </Text>
                  <Text style={styles.entrySummary}>
                    {entry.summary || 'No further detail was recorded.'}
                  </Text>
                  <Text style={styles.entryMeta}>
                    {entry.actorEmail || entry.actorId}
                    {entry.actorRole ? ` (${entry.actorRole})` : ''}
                    {entry.targetLabel && entry.targetLabel !== entry.actorEmail
                      ? ` → ${entry.targetLabel}`
                      : ''}
                  </Text>
                </View>
                <Text style={styles.entryWhen}>{formatWhen(entry)}</Text>
              </View>
            ))}
          </Card>
        )}

        <Text style={styles.footnote}>
          Entries are written by the app as each change is made and can never be edited or removed.
          Because Rentify has no server, this is a record of what the app did rather than proof of
          everything that happened. Changes to the Firestore security rules are deployed outside
          the app and are not visible here. Showing the most recent {MAX_ENTRIES} entries.
        </Text>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  log: { padding: 0 },
  entry: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
  },
  entryDivided: { borderTopWidth: 1, borderTopColor: colors.hairlineSoft },
  entryIcon: {
    width: 32,
    height: 32,
    borderRadius: radius.sharp,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  entryCopy: { flex: 1, minWidth: 0, gap: 2 },
  entryAction: { color: colors.text, fontSize: 13, fontWeight: '700' },
  entrySummary: { color: colors.text, fontSize: 11, lineHeight: 16 },
  entryMeta: { color: colors.muted, fontSize: 10, lineHeight: 15 },
  entryWhen: { color: colors.muted, fontSize: 9, textAlign: 'right', maxWidth: 86 },
  footnote: { color: colors.muted, fontSize: 11, lineHeight: 16 },
});
