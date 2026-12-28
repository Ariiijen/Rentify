import { useEffect, useMemo, useState } from 'react';
import { FlatList, Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  arrayRemove,
  arrayUnion,
  collection,
  doc,
  onSnapshot,
  query,
  updateDoc,
  where,
} from 'firebase/firestore';

import { db } from '../../../../firebaseConfig';
import { notify } from '@/components/ui/alert-host';
import { DateField } from '@/components/ui/DateField';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { Select } from '@/components/ui/Select';
import { TabLinks } from '@/components/ui/TabLinks';
import { colors, panelShadow, radius, spacing } from '@/constants/rentify-theme';
import { isListed } from '@/domain/catalog';
import { CATEGORY_FILTERS, normalizeCategory } from '@/domain/categories';
import { formatDisplayDate } from '@/domain/dates';
import { formatPeso } from '@/domain/money';
import { useAuthUser } from '@/hooks/use-auth-user';
import { useAvailability } from '@/hooks/use-availability';
import { useBreakpoint } from '@/hooks/use-breakpoint';
import { useTypeRules } from '@/hooks/use-type-rules';
import type { Item } from '@/types';

const categoryTabs = CATEGORY_FILTERS.map((category) => ({
  value: category,
  label: category,
}));

const SORT_OPTIONS = [
  { value: 'newest', label: 'Newest' },
  { value: 'priceLow', label: 'Price: low to high' },
  { value: 'priceHigh', label: 'Price: high to low' },
  { value: 'name', label: 'Name A–Z' },
] as const;

type SortKey = (typeof SORT_OPTIONS)[number]['value'];

/**
 * Items added before `createdAt` existed sort as oldest rather than newest, so
 * a document with no timestamp cannot jump the queue ahead of a real arrival.
 */
function addedAt(item: Item): number {
  return item.createdAt?.toMillis?.() ?? 0;
}

/** Parses a price box, treating anything non-numeric as "no limit". */
function priceBound(value: string): number | null {
  const parsed = Number(value.replace(/[^0-9.]/g, ''));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}


export default function BrowseScreen() {
  const { category } = useLocalSearchParams<{ category?: string }>();
  const { isPhone } = useBreakpoint();
  const columns = isPhone ? 2 : 4;
  const user = useAuthUser();
  const [items, setItems] = useState<Item[]>([]);
  const [selectedCategory, setSelectedCategory] = useState(category ?? 'All');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortKey>('newest');
  const [selectedSize, setSelectedSize] = useState('All');
  const [selectedColor, setSelectedColor] = useState('All');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [favorites, setFavorites] = useState<Set<string>>(() => new Set());
  // Size and dates live behind a toggle: the design keeps one quiet filter
  // line above the grid, and a phone has no room for the full panel.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);

  /** Everything except the category, which the tabs and the route own. */
  const resetFilters = () => {
    setSearch('');
    setSort('newest');
    setSelectedSize('All');
    setSelectedColor('All');
    setMinPrice('');
    setMaxPrice('');
    setStartDate('');
    setEndDate('');
  };

  // Home opens this tab with a category attached, and the tab is never
  // unmounted once visited, so without this the search text and filters from
  // the last visit would still be narrowing the category just picked. Only a
  // named category counts as an arrival: returning to the tab on its own
  // leaves the params empty and must not wipe what the customer set up.
  const [arrivedWith, setArrivedWith] = useState(category);
  if (category && category !== arrivedWith) {
    setArrivedWith(category);
    setSelectedCategory(category);
    setFiltersOpen(false);
    resetFilters();
  }

  const { rules: typeRules } = useTypeRules();
  const { isFree, loading: checkingDates, error: dateError } = useAvailability(
    startDate,
    endDate,
    typeRules,
  );

  useEffect(() => {
    // Keyed on the account so the listener closes when it changes.
    if (!user) return;
    return onSnapshot(
      query(collection(db, 'items'), where('status', '==', 'available')),
      (snapshot) => {
        const rows = snapshot.docs.map((document) => ({
          id: document.id,
          ...document.data(),
        })) as Item[];
        setItems(rows.filter(isListed));
        setLoading(false);
        setLoadError(false);
      },
      (error) => {
        console.error('Could not load available items:', error);
        setLoading(false);
        setLoadError(true);
      },
    );
  }, [user, reloadCount]);

  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      doc(db, 'users', user.uid),
      (snapshot) => {
        const saved = snapshot.data()?.wishlist;
        setFavorites(new Set(Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : []));
      },
      (error) => {
        // Only the heart icons depend on this, so a failure here should not
        // interrupt browsing with a dialog.
        console.error('Could not load customer wishlist:', error);
      },
    );
  }, [user]);

  /** Every size the shop actually stocks, so the chips match the rack. */
  const sizeOptions = useMemo(() => {
    const sizes = new Set<string>();
    items.forEach((item) => {
      (item.sizes ?? (item.size ? [item.size] : [])).forEach((size) => {
        const trimmed = size.trim();
        if (trimmed) sizes.add(trimmed.toUpperCase());
      });
    });
    return ['All', ...Array.from(sizes).sort()];
  }, [items]);

  /**
   * Colours are free text on the item form, so they are grouped by their
   * lowercased spelling and shown with the first capitalisation seen.
   */
  const colorOptions = useMemo(() => {
    const colorsSeen = new Map<string, string>();
    items.forEach((item) => {
      const trimmed = item.color?.trim();
      if (trimmed && !colorsSeen.has(trimmed.toLowerCase())) {
        colorsSeen.set(trimmed.toLowerCase(), trimmed);
      }
    });
    return ['All', ...Array.from(colorsSeen.values()).sort((a, b) => a.localeCompare(b))];
  }, [items]);

  const filteredItems = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    const floor = priceBound(minPrice);
    const ceiling = priceBound(maxPrice);
    const matches = items.filter((item) => {
      // Compared through normalizeCategory so items still stored under a
      // legacy type (Filipiniana, Traditional) match the canonical category.
      const matchesCategory =
        selectedCategory === 'All' || normalizeCategory(item.type) === selectedCategory;
      const itemSizes = (item.sizes ?? (item.size ? [item.size] : [])).map((size) =>
        size.trim().toUpperCase(),
      );
      // The name and nothing else. Searching the category, colour and size
      // too meant "gown" returned every gown in the shop rather than the
      // pieces actually called that, and each of those has its own control
      // in the row above.
      const matchesSearch =
        !normalizedSearch || (item.name ?? '').toLowerCase().includes(normalizedSearch);
      const matchesSize = selectedSize === 'All' || itemSizes.includes(selectedSize);
      const matchesColor =
        selectedColor === 'All' ||
        (item.color ?? '').trim().toLowerCase() === selectedColor.toLowerCase();
      const price = item.price ?? 0;
      const matchesPrice = (floor === null || price >= floor) && (ceiling === null || price <= ceiling);
      // Only applied once both dates are valid; isFree is null until then.
      const matchesDates = !isFree || isFree(item.id, item.type);
      return (
        matchesCategory && matchesSearch && matchesSize && matchesColor && matchesPrice && matchesDates
      );
    });

    // Sorted on a copy: `items` is the live snapshot and must keep its order.
    return [...matches].sort((left, right) => {
      switch (sort) {
        case 'priceLow':
          return (left.price ?? 0) - (right.price ?? 0);
        case 'priceHigh':
          return (right.price ?? 0) - (left.price ?? 0);
        case 'name':
          return (left.name ?? '').localeCompare(right.name ?? '');
        default:
          return addedAt(right) - addedAt(left);
      }
    });
  }, [items, search, sort, selectedCategory, selectedSize, selectedColor, minPrice, maxPrice, isFree]);

  const datesApplied = isFree !== null;
  const activeFilterCount =
    (selectedSize === 'All' ? 0 : 1) +
    (selectedColor === 'All' ? 0 : 1) +
    (priceBound(minPrice) === null && priceBound(maxPrice) === null ? 0 : 1) +
    (datesApplied ? 1 : 0);
  // The search box and the sort order narrow the grid just as much as the
  // chips do, so the way out has to clear them too.
  const anythingApplied = activeFilterCount > 0 || sort !== 'newest' || search.trim() !== '';
  const browseAll = () => {
    setSelectedCategory('All');
    resetFilters();
    setFiltersOpen(false);
  };

  /**
   * Cells stretch to fill their row, so a half-empty last row would show
   * double-width cards. Padding it with blanks keeps every card the same size.
   */
  const gridItems = useMemo(() => {
    const remainder = filteredItems.length % columns;
    if (filteredItems.length === 0 || remainder === 0) return filteredItems;
    return [...filteredItems, ...Array<null>(columns - remainder).fill(null)];
  }, [filteredItems, columns]);

  const toggleFavorite = async (id: string) => {
    if (!user) {
      notify('Sign in required', 'Sign in to save rentals to your wishlist.');
      return;
    }
    try {
      const profileRef = doc(db, 'users', user.uid);
      await updateDoc(profileRef, {
        wishlist: favorites.has(id) ? arrayRemove(id) : arrayUnion(id),
      });
    } catch (error) {
      console.error('Could not update customer wishlist:', error);
      notify('Wishlist not updated', 'Please try saving this rental again.');
    }
  };

  return (
    <Screen edges={['left', 'right']} style={styles.screen}>
      <FlatList
        data={gridItems}
        keyExtractor={(item, index) => item?.id ?? `blank-${index}`}
        // FlatList cannot change its column count in place, so the key forces
        // a fresh list when the window crosses a breakpoint.
        key={`columns-${columns}`}
        numColumns={columns}
        columnWrapperStyle={styles.gridRow}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View>
            <TabLinks
              options={categoryTabs}
              value={selectedCategory}
              onChange={setSelectedCategory}
              style={styles.categoryTabs}
            />

            <View style={styles.filterRow}>
              <Text style={styles.filterLabel}>FILTERS AND SORT</Text>
              <Text style={styles.filterCount}>
                {checkingDates ? 'Checking dates…' : `${filteredItems.length} products`}
              </Text>
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search by name"
                placeholderTextColor={colors.muted}
                accessibilityLabel="Search rentals by name"
                returnKeyType="search"
                style={styles.searchPill}
              />
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: filtersOpen }}
              onPress={() => setFiltersOpen((open) => !open)}
              style={styles.filterToggle}
            >
              <Ionicons
                name={filtersOpen ? 'chevron-up' : 'options-outline'}
                size={15}
                color={colors.text}
              />
              <Text style={styles.filterToggleText}>
                {filtersOpen ? 'Hide filters' : 'Sort and filter'}
              </Text>
              {activeFilterCount > 0 ? (
                <View style={styles.filterCountPip}>
                  <Text style={styles.filterCountPipText}>{activeFilterCount}</Text>
                </View>
              ) : null}
            </Pressable>

            {filtersOpen ? (
              <View style={styles.filterPanel}>
                <Select
                  horizontal
                  label="Sort by"
                  options={SORT_OPTIONS}
                  value={sort}
                  onChange={setSort}
                />

                {sizeOptions.length > 1 ? (
                  <Select
                    horizontal
                    label="Size"
                    options={sizeOptions}
                    value={selectedSize}
                    onChange={setSelectedSize}
                  />
                ) : null}

                {colorOptions.length > 1 ? (
                  <Select
                    horizontal
                    label="Colour"
                    options={colorOptions}
                    value={selectedColor}
                    onChange={setSelectedColor}
                  />
                ) : null}

                <View style={styles.priceRange}>
                  <Text style={styles.filterFieldLabel}>Price per day</Text>
                  <View style={styles.priceFields}>
                    <TextInput
                      value={minPrice}
                      onChangeText={setMinPrice}
                      placeholder="Min ₱"
                      placeholderTextColor={colors.muted}
                      accessibilityLabel="Lowest price per day"
                      keyboardType="numeric"
                      style={styles.priceInput}
                    />
                    <Text style={styles.priceDash}>–</Text>
                    <TextInput
                      value={maxPrice}
                      onChangeText={setMaxPrice}
                      placeholder="Max ₱"
                      placeholderTextColor={colors.muted}
                      accessibilityLabel="Highest price per day"
                      keyboardType="numeric"
                      style={styles.priceInput}
                    />
                  </View>
                </View>

                <View style={styles.dateFields}>
                  <DateField
                    label="Pickup date"
                    value={startDate}
                    onChangeText={setStartDate}
                    hideHint
                    style={styles.dateField}
                  />
                  <DateField
                    label="Return date"
                    value={endDate}
                    onChangeText={setEndDate}
                    hideHint
                    style={styles.dateField}
                  />
                </View>

                {datesApplied ? (
                  <View style={styles.dateFilterFoot}>
                    <Text style={styles.dateFilterNote}>
                      Showing pieces free from {formatDisplayDate(startDate)} to{' '}
                      {formatDisplayDate(endDate)}, cleaning days included.
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        setStartDate('');
                        setEndDate('');
                      }}
                      style={styles.clearDates}
                    >
                      <Text style={styles.clearDatesText}>Clear dates</Text>
                    </Pressable>
                  </View>
                ) : (
                  <Text style={styles.dateFilterNote}>
                    Enter both dates to hide anything already booked.
                  </Text>
                )}
                {dateError ? (
                  <Text style={styles.dateFilterError}>
                    We could not check those dates. Availability is confirmed again when you book.
                  </Text>
                ) : null}

                {anythingApplied ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={resetFilters}
                    style={styles.clearAll}
                  >
                    <Ionicons name="close-circle-outline" size={15} color={colors.text} />
                    <Text style={styles.clearAllText}>Clear search and filters</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <Loading message="Loading rentals…" />
          ) : loadError ? (
            <ErrorState
              title="Catalog unavailable"
              message="We could not load rentals. Check your connection and try again."
              onRetry={() => {
                setLoading(true);
                setLoadError(false);
                setReloadCount((count) => count + 1);
              }}
            />
          ) : (
            <EmptyState
              icon="search-outline"
              title={
                datesApplied
                  ? 'No rentals are free for these dates'
                  : search.trim()
                    ? `No rentals named “${search.trim()}”`
                    : 'No rentals match these filters'
              }
              description={
                datesApplied
                  ? 'Try a nearby pickup or return date, or remove the date filter to see more options.'
                  : search.trim()
                    ? 'Try a shorter name, another category, or remove your current filters.'
                    : 'Remove a size, colour, price or category filter to broaden your results.'
              }
              primaryAction={{
                label: datesApplied ? 'Clear dates' : 'Clear search and filters',
                icon: 'close-circle-outline',
                onPress: datesApplied
                  ? () => {
                      setStartDate('');
                      setEndDate('');
                    }
                  : browseAll,
              }}
              secondaryAction={
                selectedCategory !== 'All'
                  ? {
                      label: 'Browse all rentals',
                      icon: 'grid-outline',
                      onPress: browseAll,
                    }
                  : undefined
              }
            />
          )
        }
        renderItem={({ item }) => {
          if (!item) return <View style={styles.cardWrap} />;
          const favorite = favorites.has(item.id);
          return (
            // The favourite button is a sibling, not a child: a button inside a
            // button is invalid DOM on the website.
            <View style={styles.cardWrap}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`View ${item.name}`}
                onPress={() => router.push({ pathname: '/item/[id]', params: { id: item.id } })}
              >
                <View style={styles.photoWrap}>
                  {item.photoUrl ? (
                    <Image source={{ uri: item.photoUrl }} style={styles.photo} resizeMode="cover" />
                  ) : (
                    <View style={styles.photoFallback}>
                      <Ionicons name="shirt-outline" size={36} color={colors.primaryDark} />
                    </View>
                  )}
                </View>
                <Text style={styles.itemName} numberOfLines={1}>{item.name}</Text>
                <Text style={styles.price}>
                  <Text style={styles.rate}>{formatPeso(item.price)}</Text>
                  {' + '}
                  {formatPeso(item.deposit)} deposit
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={favorite ? 'Remove favorite' : 'Add to favorites'}
                onPress={() => void toggleFavorite(item.id)}
                style={styles.favorite}
              >
                <Ionicons
                  name={favorite ? 'heart' : 'heart-outline'}
                  size={17}
                  color={favorite ? colors.primaryDark : colors.text}
                />
              </Pressable>
            </View>
          );
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: {
    paddingHorizontal: 16,
  },
  list: {
    paddingTop: 17,
    paddingBottom: 22,
    flexGrow: 1,
  },
  categoryTabs: { marginBottom: spacing.lg },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  filterLabel: { color: colors.text, fontSize: 12, letterSpacing: 0.4 },
  filterCount: { color: colors.muted, fontSize: 12 },
  searchPill: {
    minHeight: 32,
    width: 112,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    color: colors.text,
    fontSize: 13,
  },
  filterToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: 6,
    minHeight: 38,
    marginTop: spacing.xs,
  },
  filterToggleText: { color: colors.text, fontSize: 12, fontWeight: '600' },
  filterCountPip: {
    minWidth: 17,
    height: 17,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  filterCountPipText: { color: colors.onPrimary, fontSize: 10, fontWeight: '700' },
  filterPanel: {
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.hairlineSoft,
    marginTop: spacing.sm,
  },
  priceRange: { gap: spacing.sm - 1 },
  filterFieldLabel: { color: colors.muted, fontSize: 13, fontWeight: '500' },
  priceFields: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  priceInput: {
    flex: 1,
    minHeight: 38,
    borderRadius: radius.sharp,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    color: colors.text,
    fontSize: 13,
  },
  priceDash: { color: colors.muted, fontSize: 13 },
  dateFields: { flexDirection: 'row', gap: spacing.sm },
  dateField: { flex: 1 },
  dateFilterFoot: { gap: spacing.xs },
  dateFilterNote: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  dateFilterError: { color: colors.danger, fontSize: 11, lineHeight: 16 },
  clearDates: { minHeight: 36, justifyContent: 'center', alignSelf: 'flex-start' },
  clearDatesText: { color: colors.primaryDark, fontSize: 12, fontWeight: '700' },
  clearAll: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
  },
  clearAllText: { color: colors.text, fontSize: 12, fontWeight: '700' },
  gridRow: {
    gap: spacing.lg,
  },
  cardWrap: {
    flex: 1,
    marginBottom: spacing.lg,
  },
  photoWrap: {
    aspectRatio: 3 / 4,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    marginBottom: spacing.sm,
    ...panelShadow,
  },
  photo: {
    width: '100%',
    height: '100%',
  },
  photoFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.peach,
  },
  favorite: {
    position: 'absolute',
    right: 6,
    top: 6,
    width: 32,
    height: 32,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemName: {
    color: colors.text,
    fontSize: 13,
  },
  price: {
    color: colors.text,
    fontSize: 13,
    marginTop: 2,
  },
  // See the home screen: `booked` pink is a fill, not a legible text colour.
  rate: { color: colors.primaryDark, fontWeight: '600' },
});
