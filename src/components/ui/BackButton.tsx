/**
 * The arrow that goes back one screen.
 *
 * `router.back()` on its own is not enough on the web. A page reached from a
 * bookmark, a shared link or a refresh has no history inside the app, so the
 * stack's own arrow hides itself and the screen becomes a dead end — which is
 * exactly what happens to the help pages. This one always has somewhere to
 * go: it pops when it can, and otherwise lands on the section's own home.
 */
import { Pressable, StyleSheet } from 'react-native';
import { router, usePathname } from 'expo-router';
import type { Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { colors, radius } from '@/constants/rentify-theme';

/** Where each section falls back to when there is no history to pop. */
export const CUSTOMER_HOME = '/(tabs)/(customer)/home' as Href;
export const SHOP_HOME = '/(tabs)/(shop)/dashboard' as Href;
export const ADMIN_HOME = '/admin/overview' as Href;

interface BackButtonProps {
  /** Where to go when the history is empty. Defaults to the customer home. */
  fallback?: Href;
  /**
   * Draw nothing instead of falling back. Used by headers that sit on a
   * screen which is already a root, where an arrow would have no meaning.
   */
  hideWhenRoot?: boolean;
  /** Icon colour, for headers that sit on a photo rather than on white. */
  tint?: string;
  size?: number;
}

export function BackButton({
  fallback = CUSTOMER_HOME,
  hideWhenRoot = false,
  tint = colors.text,
  size = 20,
}: BackButtonProps) {
  // `canGoBack` is a plain function rather than a hook, so on its own it
  // would be read once and never again. Subscribing to the pathname
  // re-renders this on every move, which is what keeps the arrow in step
  // with the history behind it.
  usePathname();
  const canGoBack = router.canGoBack();

  if (hideWhenRoot && !canGoBack) return null;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Go back"
      onPress={() => (canGoBack ? router.back() : router.replace(fallback))}
      hitSlop={6}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <Ionicons name="arrow-back" size={size} color={tint} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.6 },
});
