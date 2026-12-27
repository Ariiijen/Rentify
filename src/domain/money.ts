/** Rentify prices are always Philippine pesos. */
export const CURRENCY_CODE = 'PHP';
export const CURRENCY_SYMBOL = '\u20B1';

/** e.g. "₱3,000.00". Non-numeric input renders as zero rather than "NaN". */
export function formatPeso(value: number | null | undefined): string {
  const amount = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  const [whole, decimals] = amount.toFixed(2).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${CURRENCY_SYMBOL}${grouped}.${decimals}`;
}

/** e.g. "₱3,000" for dense rows where centavos add noise. */
export function formatPesoWhole(value: number | null | undefined): string {
  const amount = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  const grouped = Math.round(amount)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${CURRENCY_SYMBOL}${grouped}`;
}

/** e.g. "₱200/day", used for late-fee rules. */
export function formatPesoPerDay(value: number | null | undefined): string {
  return `${formatPesoWhole(value)}/day`;
}

/**
 * Parses a user-typed amount. Returns null when the text is not a usable
 * non-negative number, so callers can show a validation message.
 */
export function parseAmount(text: string): number | null {
  if (/[-−]/.test(text)) return null;
  const cleaned = text.replace(/[^\d.]/g, '');
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.round(parsed * 100) / 100;
}
