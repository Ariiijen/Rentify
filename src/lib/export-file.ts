/**
 * Turning data into a file the admin actually ends up holding.
 *
 * Rentify is one codebase serving the website and the phone app, and a
 * download means two different things on them: on the web the browser saves
 * the file, on a phone there is nowhere for a file to "go" without the share
 * sheet. Both paths live here so the export screens do not have to care.
 */
import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

export type SaveOutcome =
  | { status: 'saved'; where: 'browser' | 'shared' }
  /** The phone has no way to share, so the file was written but went nowhere. */
  | { status: 'noShareTarget'; path: string };

/** Escapes one value for CSV: quotes it, and doubles any quote inside it. */
function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') {
    // Nested maps and arrays (a booking's items, a profile's measurements)
    // are kept as JSON in the cell rather than silently flattened away.
    return csvCell(JSON.stringify(value));
  }
  const text = String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

/**
 * Builds a CSV from documents that need not share the same fields.
 *
 * Firestore documents in one collection often differ, so the header is the
 * union of every key seen, in first-seen order, and a document missing a
 * field gets an empty cell rather than shifting its row out of line.
 */
export function toCsv(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return '';

  const columns: string[] = [];
  rows.forEach((row) => {
    Object.keys(row).forEach((key) => {
      if (!columns.includes(key)) columns.push(key);
    });
  });

  const lines = [columns.map(csvCell).join(',')];
  rows.forEach((row) => {
    lines.push(columns.map((column) => csvCell(row[column])).join(','));
  });
  // Excel and Google Sheets both read CRLF; plain LF trips up older Excel.
  return lines.join('\r\n');
}

/** Saves text as a file: a browser download on the web, the share sheet on a phone. */
export async function saveTextFile(
  fileName: string,
  contents: string,
  mimeType: string,
): Promise<SaveOutcome> {
  if (Platform.OS === 'web') {
    const blob = new Blob([contents], { type: `${mimeType};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    // Freeing it immediately can cancel the download in some browsers.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return { status: 'saved', where: 'browser' };
  }

  const folder = new Directory(Paths.cache, 'exports');
  if (!folder.exists) folder.create({ intermediates: true });

  const file = new File(folder, fileName);
  // A second export of the same collection should replace the first rather
  // than fail on a name that already exists.
  if (file.exists) file.delete();
  file.create();
  // Awaited because the share sheet below would otherwise open on a file
  // that is still being written.
  await file.write(contents);

  if (!(await Sharing.isAvailableAsync())) {
    return { status: 'noShareTarget', path: file.uri };
  }

  await Sharing.shareAsync(file.uri, {
    mimeType,
    dialogTitle: fileName,
    UTI: mimeType === 'text/csv' ? 'public.comma-separated-values-text' : 'public.json',
  });
  return { status: 'saved', where: 'shared' };
}

/** `rentify-bookings-2026-12-18.csv` */
export function exportFileName(label: string, extension: 'csv' | 'json'): string {
  const today = new Date().toISOString().slice(0, 10);
  return `rentify-${label}-${today}.${extension}`;
}
