/**
 * The bar across the top of every owner screen.
 *
 * The owner used to get an arrow in the navigator's header on pushed screens
 * and nothing at all on the four tabs, so the way back changed shape
 * depending on where you were. One component for both navigators means one
 * arrow, in one place, on every screen the owner can reach.
 */
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackButton, SHOP_HOME } from '@/components/ui/BackButton';
import { colors, maxContentWidth, spacing } from '@/constants/rentify-theme';
import { useBreakpoint } from '@/hooks/use-breakpoint';

interface ShopHeaderProps {
  /** A pushed screen's title. The tabs show the wordmark instead, because
   *  each one already writes its own heading down the page. */
  title?: string;
  fallback?: Href;
}

export function ShopHeader({ title, fallback = SHOP_HOME }: ShopHeaderProps) {
  const { isCompact } = useBreakpoint();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.bar,
        Platform.OS !== 'web' && { paddingTop: insets.top },
      ]}
    >
      <View style={[styles.inner, !isCompact && styles.innerWide]}>
        <BackButton fallback={fallback} />
        {title ? (
          <Text style={styles.title} numberOfLines={1}>{title}</Text>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Shop dashboard"
            onPress={() => router.push(SHOP_HOME as Href)}
            style={styles.brandButton}
          >
            <Text style={styles.brand}>Rentify.</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: spacing.lg,
  },
  inner: {
    width: '100%',
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  innerWide: {
    maxWidth: maxContentWidth,
    marginHorizontal: 'auto',
    minHeight: 68,
  },
  brandButton: { minHeight: 44, justifyContent: 'center' },
  brand: {
    color: colors.text,
    fontFamily: 'serif',
    fontSize: 21,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  title: {
    flex: 1,
    minWidth: 0,
    color: colors.text,
    fontSize: 17,
    fontWeight: '700',
  },
});
