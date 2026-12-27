import type { ImageSourcePropType } from 'react-native';
import type { Ionicons } from '@expo/vector-icons';

/**
 * The only clothing types Rentify sells. This list is the single source of
 * truth: the customer home, browse filters, the catalog form and the per-type
 * rules screen all read from here so a renamed category cannot drift between
 * the website, the app and existing Firestore documents.
 */
export const CATEGORIES = ['Gown', 'Formal Wear', 'Costume', 'Barong'] as const;

export type Category = (typeof CATEGORIES)[number];

/** `All` is a filter affordance, not a storable category. */
export const CATEGORY_FILTERS = ['All', ...CATEGORIES] as const;

export type CategoryFilter = (typeof CATEGORY_FILTERS)[number];

export const CATEGORY_ICONS: Record<Category, keyof typeof Ionicons.glyphMap> = {
  Gown: 'sparkles-outline',
  'Formal Wear': 'business-outline',
  Costume: 'color-palette-outline',
  Barong: 'shirt-outline',
};

/** Card artwork for "Rent by Category". Bundled, so it works offline. */
export const CATEGORY_IMAGES: Record<Category, ImageSourcePropType> = {
  Gown: require('../../assets/images/categories/gown.jpg'),
  'Formal Wear': require('../../assets/images/categories/formal-wear.jpg'),
  Costume: require('../../assets/images/categories/costume.jpg'),
  Barong: require('../../assets/images/categories/barong.jpg'),
};

/** One-line pitch under each category card. */
export const CATEGORY_TAGLINES: Record<Category, string> = {
  Gown: 'Floor-length looks for weddings and galas',
  'Formal Wear': 'Suits and cocktail dresses for every occasion',
  Costume: 'Themed and theatrical pieces, head to toe',
  Barong: 'Traditional Filipino formalwear, finely embroidered',
};

/**
 * Categories used by earlier builds, mapped onto the canonical four.
 * `Filipiniana` and `Traditional` both described traditional Filipino attire,
 * which is now `Barong`. Keys are compared lowercased.
 */
const LEGACY_ALIASES: Record<string, Category> = {
  traditional: 'Barong',
  filipiniana: 'Barong',
  barong: 'Barong',
  gown: 'Gown',
  gowns: 'Gown',
  formal: 'Formal Wear',
  formalwear: 'Formal Wear',
  'formal wear': 'Formal Wear',
  suit: 'Formal Wear',
  costume: 'Costume',
  costumes: 'Costume',
};

export function isCategory(value: unknown): value is Category {
  return typeof value === 'string' && CATEGORIES.includes(value as Category);
}

/**
 * Resolves a stored `item.type` to a canonical category.
 *
 * Returns null for values with no sensible home, such as the old
 * `Accessories` and `Other` buckets, so callers can surface them as
 * needing re-categorisation rather than silently filing them wrongly.
 */
export function normalizeCategory(value: unknown): Category | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (isCategory(trimmed)) return trimmed;
  return LEGACY_ALIASES[trimmed.toLowerCase()] ?? null;
}

/** Label for a stored type, falling back to the raw value when unmapped. */
export function categoryLabel(value: unknown): string {
  const category = normalizeCategory(value);
  if (category) return category;
  if (typeof value !== 'string') return 'Uncategorised';
  return value.trim() || 'Uncategorised';
}
