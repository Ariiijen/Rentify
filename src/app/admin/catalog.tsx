/**
 * Admin catalog oversight.
 *
 * The shop owns its catalog, so an admin can do exactly two things here: file
 * a piece under the right clothing type, and archive or restore it. Prices,
 * photos and rental status stay with the shop, and the security rules enforce
 * that rather than relying on this screen staying honest.
 *
 * Archiving hides a piece from the storefront without deleting it, so the
 * bookings and sales figures that reference it keep their history.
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
import { colors, radius, spacing } from '@/constants/rentify-theme';
import { CATEGORIES, CATEGORY_FILTERS, categoryLabel, normalizeCategory } from '@/domain/categories';
import type { CategoryFilter } from '@/domain/categories';
import { formatPeso } from '@/domain/money';
import { useAuthUser } from '@/hooks/use-auth-user';
import { recordAudit } from '@/lib/audit';
import type { Item } from '@/types';

const SHOWN = [
  { value: 'active', label: 'In the catalog' },
  { value: 'archived', label: 'Archived' },
  { value: 'all', label: 'All' },
] as const;

type Shown = (typeof SHOWN)[number]['value'];

const CATEGORY_OPTIONS = CATEGORY_FILTERS.map((category) => ({
  value: category,
  label: category,
}));

const TYPE_OPTIONS = CATEGORIES.map((category) => ({ value: category, label: category }));

export default function AdminCatalogScreen() {
  const user = useAuthUser();
  const [items, setItems] = useState<Item[]>([]);
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState<Shown>('active');
  const [category, setCategory] = useState<CategoryFilter>('All');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    // Keyed on the account so the listener closes when it changes.
    if (!user) return;
    return onSnapshot(
      collection(db, 'items'),
      (snapshot) => {
        setItems(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })) as Item[]);
        setLoadError(false);
        setLoading(false);
      },
      (error) => {
        console.error('Could not load the catalog:', error);
        setLoadError(true);
        setLoading(false);
      },
    );
  }, [user, reloadCount]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return items
      .filter((item) => {
        const archived = item.archived === true;
        if (shown === 'active' && archived) return false;
        if (shown === 'archived' && !archived) return false;
        if (category !== 'All' && normalizeCategory(item.type) !== category) return false;
        if (!needle) return true;
        return `${item.name ?? ''} ${item.type ?? ''} ${item.color ?? ''}`
          .toLowerCase()
          .includes(needle);
      })
      .sort((left, right) => (left.name ?? '').localeCompare(right.name ?? ''));
  }, [items, search, shown, category]);

  /** How many pieces sit under each type, including the unmapped ones. */
  const needsFiling = useMemo(
    () => items.filter((item) => normalizeCategory(item.type) === null).length,
    [items],
  );

  const recategorise = async (item: Item, next: string) => {
    if (normalizeCategory(item.type) === next) return;
    setWorking(item.id);
    try {
      await updateDoc(doc(db, 'items', item.id), { type: next, updatedAt: serverTimestamp() });
      void recordAudit({
        action: 'catalogChanged',
        actorRole: 'admin',
        targetId: item.id,
        targetLabel: item.name || item.id,
        summary: `Re-filed "${item.name || item.id}" from ${categoryLabel(item.type)} to ${next}.`,
      });
    } catch (error) {
      console.error('Could not re-categorise the item:', error);
      notify('Not updated', 'We could not change this item\u2019s category. Please try again.');
    } finally {
      setWorking(null);
    }
  };

  const toggleArchive = async (item: Item) => {
    const archiving = item.archived !== true;
    const confirmed = await confirmAction(
      archiving ? 'Archive this piece?' : 'Restore this piece?',
      archiving
        ? `"${item.name || 'This piece'}" will be hidden from customers. Existing bookings and sales figures keep it.`
        : `"${item.name || 'This piece'}" will be back in the catalog for customers to book.`,
      { confirmLabel: archiving ? 'Archive' : 'Restore', destructive: archiving },
    );
    if (!confirmed) return;

    setWorking(item.id);
    try {
      await updateDoc(doc(db, 'items', item.id), {
        archived: archiving,
        updatedAt: serverTimestamp(),
      });
      void recordAudit({
        action: 'catalogChanged',
        actorRole: 'admin',
        targetId: item.id,
        targetLabel: item.name || item.id,
        summary: archiving
          ? `Archived "${item.name || item.id}" from the catalog.`
          : `Restored "${item.name || item.id}" to the catalog.`,
      });
    } catch (error) {
      console.error('Could not archive the item:', error);
      notify('Not updated', 'We could not change this item. Please try again.');
    } finally {
      setWorking(null);
    }
  };

  if (loading) return <Loading fullScreen message="Loading the catalog…" />;

  if (loadError) {
    return (
      <ErrorState
        fullScreen
        title="Catalog unavailable"
        message="We could not load the catalog. Check your connection and try again."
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
          active="catalog"
          title="Catalog"
          subtitle={
            needsFiling > 0
              ? `${items.length} pieces, ${needsFiling} filed under a type Rentify no longer uses.`
              : `${items.length} ${items.length === 1 ? 'piece' : 'pieces'} in the shop's catalog.`
          }
        />

        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search by name, type or colour"
          placeholderTextColor={colors.muted}
          accessibilityLabel="Search the catalog"
          style={styles.search}
        />
        <Select horizontal options={SHOWN} value={shown} onChange={setShown} />
        <Select horizontal options={CATEGORY_OPTIONS} value={category} onChange={setCategory} />

        {visible.length === 0 ? (
          <EmptyState
            icon="shirt-outline"
            title="No pieces match"
            description="Try a different search, category or filter."
          />
        ) : (
          visible.map((item) => {
            const open = expanded === item.id;
            const resolved = normalizeCategory(item.type);
            return (
              <Card key={item.id} style={styles.row}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: open }}
                  onPress={() => setExpanded(open ? null : item.id)}
                  style={styles.rowHead}
                >
                  <View style={styles.rowCopy}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {item.name || item.id}
                    </Text>
                    <Text style={styles.rowMeta} numberOfLines={1}>
                      {categoryLabel(item.type)} · {formatPeso(item.price)} per day
                    </Text>
                  </View>
                  {item.archived ? <Badge label="Archived" tone="neutral" /> : null}
                  {resolved === null ? <Badge label="Needs filing" tone="warning" /> : null}
                  <Ionicons
                    name={open ? 'chevron-up' : 'chevron-down'}
                    size={17}
                    color={colors.muted}
                  />
                </Pressable>

                {open ? (
                  <View style={styles.detail}>
                    <Text style={styles.detailLabel}>Clothing type</Text>
                    <Select
                      horizontal
                      options={TYPE_OPTIONS}
                      value={resolved}
                      onChange={(next) => void recategorise(item, next)}
                    />
                    {resolved === null ? (
                      <Text style={styles.warning}>
                        This piece is stored as &ldquo;{String(item.type)}&rdquo;, which is not one
                        of Rentify&apos;s four types. Customers browsing by category will not find
                        it until you file it.
                      </Text>
                    ) : null}
                    <Button
                      title={item.archived ? 'Restore to the catalog' : 'Archive this piece'}
                      variant={item.archived ? 'primary' : 'secondary'}
                      loading={working === item.id}
                      onPress={() => void toggleArchive(item)}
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
  detailLabel: { color: colors.muted, fontSize: 11 },
  warning: { color: colors.warning, fontSize: 11, lineHeight: 16 },
});
