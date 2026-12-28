/**
 * The customer home: hero banner, then Rent by Category.
 *
 * Category-first, because that is how the shop talks about its stock. The
 * same screen serves the website and the app; only the layout changes with
 * the breakpoint.
 */
import { useEffect, useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { collection, onSnapshot, query, where } from 'firebase/firestore';

import { db } from '../../../../firebaseConfig';
import { useWideHeader } from '@/components/app-header';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { SectionHeading } from '@/components/ui/SectionHeading';
import {
  colors,
  hardShadow,
  maxContentWidth,
  palette,
  panelShadow,
  radius,
  spacing,
} from '@/constants/rentify-theme';
import { CATEGORIES, CATEGORY_IMAGES, normalizeCategory } from '@/domain/categories';
import type { Category } from '@/domain/categories';
import { isListed } from '@/domain/catalog';
import { formatPeso } from '@/domain/money';
import { useAuthUser } from '@/hooks/use-auth-user';
import { useBreakpoint } from '@/hooks/use-breakpoint';
import { useCategoryCovers } from '@/hooks/use-category-covers';
import type { Item } from '@/types';

export default function CustomerHomeScreen() {
  const user = useAuthUser();
  const { isPhone } = useBreakpoint();
  // The shop's own artwork where it has uploaded any; the bundled photos
  // stand in for the rest.
  const covers = useCategoryCovers();
  const wideHeader = useWideHeader();
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    // Keyed on the account so the listener closes when it changes.
    if (!user) return;
    return onSnapshot(
      query(collection(db, 'items'), where('status', '==', 'available')),
      (snapshot) => {
        const rows = snapshot.docs.map(
          (entry) => ({ id: entry.id, ...entry.data() }) as Item,
        );
        setItems(rows.filter(isListed));
        setLoading(false);
        setLoadError(false);
      },
      (error) => {
        console.error('Could not load the rental catalog:', error);
        setLoading(false);
        setLoadError(true);
      },
    );
  }, [user, reloadCount]);

  const counts = useMemo(() => {
    const tally = new Map<Category, number>();
    items.forEach((item) => {
      const category = normalizeCategory(item.type);
      if (category) tally.set(category, (tally.get(category) ?? 0) + 1);
    });
    return tally;
  }, [items]);

  // A scrolling strip, so it can carry more than a grid row would.
  const featured = useMemo(() => items.slice(0, 8), [items]);

  const openCategory = (category: Category) => {
    router.push({
      pathname: '/(tabs)/(customer)/browse',
      params: { category },
    });
  };

  if (loading) return <Loading fullScreen message="Loading the collection…" />;

  if (loadError) {
    return (
      <ErrorState
        fullScreen
        title="Collection unavailable"
        message="We could not load the rentals. Check your internet connection and try again."
        onRetry={() => {
          setLoading(true);
          setLoadError(false);
          setReloadCount((count) => count + 1);
        }}
      />
    );
  }

  return (
    <Screen contained={false} edges={['left', 'right']} style={styles.screen}>
      <ScrollView contentContainerStyle={styles.page}>
        {/* The hero is a full-bleed colour band, so it sits outside the
            padded content column the rest of the screen uses. */}
        <View style={styles.heroBand}>
          <View style={[styles.heroInner, wideHeader && styles.contentWeb]}>
            <Text style={[styles.heroTitle, isPhone && styles.heroTitlePhone]}>
              Dress for the moment,
            </Text>
            <Text style={[styles.heroTitle, isPhone && styles.heroTitlePhone]}>
              Rent it with <Text style={styles.heroScript}>Rentify.</Text>
            </Text>
            <Text style={styles.heroCopy}>
              Find your perfect outfit for every occasion.
            </Text>
            <Button
              title="Browse Rentals  →"
              variant="dark"
              magnetic
              onPress={() => router.push('/(tabs)/(customer)/browse' as Href)}
              style={styles.heroButton}
            />
          </View>
        </View>

        <View style={[styles.inner, wideHeader && styles.contentWeb]}>
          <View style={styles.section}>
            <SectionHeading title="Rent by category" />
            <View style={styles.categoryGrid}>
              {CATEGORIES.map((category) => {
                const count = counts.get(category) ?? 0;
                return (
                  <View
                    key={category}
                    style={[
                      styles.categoryCell,
                      isPhone ? styles.categoryCellPhone : styles.categoryCellWide,
                    ]}
                  >
                    <View style={styles.categoryCard}>
                      <Image
                        source={
                          covers[category]
                            ? { uri: covers[category] }
                            : CATEGORY_IMAGES[category]
                        }
                        style={styles.categoryImage}
                        resizeMode="cover"
                        accessibilityIgnoresInvertColors
                      />
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Browse ${category}, ${count} available`}
                        onPress={() => openCategory(category)}
                        style={({ pressed }) => [
                          styles.categoryButton,
                          pressed && styles.categoryButtonPressed,
                        ]}
                      >
                        <Text style={styles.categoryButtonText}>{category}</Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })}
            </View>
          </View>

          {featured.length > 0 ? (
            <View style={[styles.section, styles.sectionRuled]}>
              <SectionHeading title="New arrivals" />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.featuredRow}
              >
                {featured.map((item) => (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    accessibilityLabel={`View ${item.name}`}
                    onPress={() => router.push({ pathname: '/item/[id]', params: { id: item.id } })}
                    style={styles.featuredCell}
                  >
                    <View style={styles.featuredPhoto}>
                      {item.photoUrl ? (
                        <Image
                          source={{ uri: item.photoUrl }}
                          style={styles.featuredImage}
                          resizeMode="cover"
                        />
                      ) : (
                        <View style={styles.featuredFallback}>
                          <Ionicons name="shirt-outline" size={30} color={colors.primaryDark} />
                        </View>
                      )}
                    </View>
                    <Text style={styles.featuredName} numberOfLines={1}>
                      {item.name}
                    </Text>
                    <Text style={styles.featuredPrice}>
                      <Text style={styles.featuredRate}>{formatPeso(item.price)}</Text>
                      {' + '}
                      {formatPeso(item.deposit ?? 0)} deposit
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          ) : null}
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: 0 },
  page: { paddingBottom: spacing.xxxl },
  inner: { paddingHorizontal: spacing.lg },
  contentWeb: {
    width: '100%',
    maxWidth: maxContentWidth,
    marginHorizontal: 'auto',
    paddingHorizontal: spacing.xl,
  },
  heroBand: { backgroundColor: palette.reserved },
  heroInner: { paddingHorizontal: spacing.lg, paddingVertical: spacing.xxl },
  heroTitle: {
    color: colors.text,
    fontSize: 28,
    lineHeight: 36,
    fontWeight: '700',
  },
  heroTitlePhone: { fontSize: 24, lineHeight: 32 },
  // Stands in for the design's script face until a font is bundled.
  heroScript: { fontFamily: 'serif', fontSize: 30, fontWeight: '400', fontStyle: 'italic' },
  heroCopy: {
    color: colors.text,
    fontSize: 13,
    lineHeight: 20,
    marginTop: spacing.md,
  },
  heroButton: {
    marginTop: spacing.lg,
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.xl,
  },
  section: { marginTop: spacing.xxl },
  sectionRuled: {
    borderTopWidth: 1,
    borderTopColor: colors.hairlineSoft,
    paddingTop: spacing.xxl,
  },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  categoryCell: { minWidth: 0 },
  categoryCellPhone: { flexGrow: 1, flexBasis: '45%' },
  categoryCellWide: { flexGrow: 1, flexBasis: '22%' },
  categoryCard: {
    height: 208,
    borderRadius: radius.sharp,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    justifyContent: 'flex-end',
    padding: spacing.md,
    ...panelShadow,
  },
  categoryImage: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },
  categoryButton: {
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sharp,
    backgroundColor: colors.primary,
    ...hardShadow,
  },
  categoryButtonPressed: { opacity: 0.85 },
  categoryButtonText: { color: colors.onPrimary, fontSize: 13, fontWeight: '600' },
  featuredRow: { flexDirection: 'row', gap: spacing.lg, paddingBottom: spacing.lg },
  featuredCell: { width: 160 },
  featuredPhoto: {
    aspectRatio: 3 / 4,
    backgroundColor: colors.surface,
    marginBottom: spacing.sm,
    ...panelShadow,
  },
  featuredImage: { width: '100%', height: '100%' },
  featuredFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.peach,
  },
  featuredName: { color: colors.text, fontSize: 13 },
  featuredPrice: { color: colors.text, fontSize: 13 },
  // The design prints the rate in `booked` pink; that fill is too pale to read
  // as text, so the darker stop of the same hue carries it.
  featuredRate: { color: colors.primaryDark, fontWeight: '600' },
});
