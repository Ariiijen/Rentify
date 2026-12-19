/**
 * Admin export and backup.
 *
 * Two different jobs. A CSV is for reading: one collection, opened in Sheets
 * or Excel, with timestamps written out as plain dates. The backup is for
 * keeping: every collection the admin can read, in one JSON file, with the
 * document ids intact so it can be put back.
 *
 * Restoring is deliberately not here. Writing a whole database back from a
 * phone is how a bad file silently replaces a good one, so a restore is done
 * from the Firebase console, where it can be looked at first.
 */
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Timestamp, collection, getDocs } from 'firebase/firestore';

import { db } from '../../../firebaseConfig';
import { AdminHeader } from '@/components/admin-header';
import { notify } from '@/components/ui/alert-host';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Screen } from '@/components/ui/Screen';
import { colors, spacing } from '@/constants/rentify-theme';
import { recordAudit } from '@/lib/audit';
import { exportFileName, saveTextFile, toCsv } from '@/lib/export-file';

interface Exportable {
  path: string;
  label: string;
  description: string;
}

/**
 * What an admin can export. `carts` is missing on purpose: the rules let a
 * customer read their own cart and nobody else, so an admin cannot read it
 * and a backup that quietly skipped it would be worse than one that says so.
 */
const COLLECTIONS: Exportable[] = [
  { path: 'users', label: 'Accounts', description: 'Customers, shop accounts and admins.' },
  { path: 'items', label: 'Catalog', description: 'Every piece, including archived ones.' },
  { path: 'bookings', label: 'Bookings', description: 'Requests, rentals and returns.' },
  { path: 'expenses', label: 'Costs', description: "The shop's recorded costs." },
  { path: 'itemTypeRules', label: 'Rules', description: 'Late fee and buffer days per type.' },
  { path: 'itemLocks', label: 'Calendar locks', description: 'The days each booking holds.' },
  { path: 'content', label: 'Help pages', description: 'Edited FAQ and guide text.' },
  { path: 'auditLogs', label: 'Audit log', description: 'Who did what and when.' },
];

/** Collections a backup should carry on top of the ones listed above. */
const CONVERSATIONS = 'conversations';

type Plain = string | number | boolean | null | Plain[] | { [key: string]: Plain };

/**
 * Makes a Firestore document safe to write to a file.
 *
 * Timestamps become ISO strings so a spreadsheet shows a date rather than
 * `[object Object]`, and anything else unrecognised is stringified rather
 * than dropped, so an export never loses a field without saying so.
 */
function plain(value: unknown): Plain {
  if (value === null || value === undefined) return null;
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (Array.isArray(value)) return value.map(plain);
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, entry]) => [key, plain(entry)]),
    );
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  return String(value);
}

async function readCollection(path: string): Promise<Record<string, Plain>[]> {
  const snapshot = await getDocs(collection(db, path));
  return snapshot.docs.map((entry) => ({
    id: entry.id,
    ...(plain(entry.data()) as Record<string, Plain>),
  }));
}

export default function AdminExportScreen() {
  const [working, setWorking] = useState<string | null>(null);

  const announce = (fileName: string, outcome: Awaited<ReturnType<typeof saveTextFile>>) => {
    if (outcome.status === 'noShareTarget') {
      notify(
        'Saved to this device',
        `This phone has no app to share the file with, so ${fileName} was written to app storage instead.`,
      );
      return;
    }
    notify(
      'Export ready',
      outcome.where === 'browser'
        ? `${fileName} has been downloaded.`
        : `${fileName} is ready to send or save.`,
    );
  };

  const exportCsv = async (target: Exportable) => {
    setWorking(target.path);
    try {
      const rows = await readCollection(target.path);
      if (rows.length === 0) {
        notify('Nothing to export', `There are no ${target.label.toLowerCase()} yet.`);
        return;
      }
      const fileName = exportFileName(target.path.toLowerCase(), 'csv');
      const outcome = await saveTextFile(fileName, toCsv(rows), 'text/csv');
      void recordAudit({
        action: 'dataExported',
        actorRole: 'admin',
        targetLabel: target.label,
        summary: `Exported ${rows.length} ${target.label.toLowerCase()} rows as CSV.`,
      });
      announce(fileName, outcome);
    } catch (error) {
      console.error(`Could not export ${target.path}:`, error);
      notify('Export failed', 'We could not build that file. Please try again.');
    } finally {
      setWorking(null);
    }
  };

  const backup = async () => {
    setWorking('backup');
    try {
      const data: Record<string, unknown> = {};
      for (const target of COLLECTIONS) {
        data[target.path] = await readCollection(target.path);
      }

      // Messages live under each conversation, so they are fetched thread by
      // thread rather than as one collection.
      const threads = await readCollection(CONVERSATIONS);
      const withMessages = [];
      for (const thread of threads) {
        const messages = await readCollection(`${CONVERSATIONS}/${String(thread.id)}/messages`);
        withMessages.push({ ...thread, messages });
      }
      data[CONVERSATIONS] = withMessages;

      const fileName = exportFileName('backup', 'json');
      const outcome = await saveTextFile(
        fileName,
        JSON.stringify(
          {
            exportedAt: new Date().toISOString(),
            note: 'Restore from the Firebase console. Carts are not included: an admin cannot read them.',
            data,
          },
          null,
          2,
        ),
        'application/json',
      );
      void recordAudit({
        action: 'dataExported',
        actorRole: 'admin',
        targetLabel: 'Full backup',
        summary: 'Downloaded a full JSON backup of every collection.',
      });
      announce(fileName, outcome);
    } catch (error) {
      console.error('Could not build the backup:', error);
      notify('Backup failed', 'We could not build the backup file. Please try again.');
    } finally {
      setWorking(null);
    }
  };

  return (
    <Screen contained>
      <ScrollView contentContainerStyle={styles.page}>
        <AdminHeader
          active="export"
          title="Export"
          subtitle="Spreadsheets for reading, and one backup file for keeping."
        />

        <Card style={styles.card}>
          <Text style={styles.cardTitle}>Full backup</Text>
          <Text style={styles.note}>
            Every collection in one JSON file, document ids included. Put it back from the
            Firebase console if you ever need to; restoring is not done from the app.
          </Text>
          <Button
            title="Download backup"
            icon="cloud-download-outline"
            loading={working === 'backup'}
            disabled={working !== null && working !== 'backup'}
            onPress={() => void backup()}
          />
        </Card>

        <Text style={styles.sectionTitle}>Spreadsheets</Text>

        {COLLECTIONS.map((target) => (
          <Card key={target.path} style={styles.card}>
            <View style={styles.rowHead}>
              <View style={styles.rowCopy}>
                <Text style={styles.rowTitle}>{target.label}</Text>
                <Text style={styles.note}>{target.description}</Text>
              </View>
            </View>
            <Button
              title="Export CSV"
              variant="secondary"
              loading={working === target.path}
              disabled={working !== null && working !== target.path}
              onPress={() => void exportCsv(target)}
            />
          </Card>
        ))}

        <Text style={styles.footnote}>
          Dates are written as full timestamps, and anything stored as a list or a map — a
          booking&apos;s items, a customer&apos;s measurements — is kept as JSON inside its cell
          so nothing is lost on the way into a spreadsheet.
        </Text>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  card: { gap: spacing.md },
  cardTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '700', marginTop: spacing.sm },
  rowHead: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  rowCopy: { flex: 1, minWidth: 0, gap: 4 },
  rowTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  note: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  footnote: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: spacing.sm },
});
