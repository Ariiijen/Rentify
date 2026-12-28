/**
 * The customer header, on the phone as well as the website.
 *
 * One component serves both, sized for the narrower one: 54pt tall with a
 * 36pt tap target per icon, rather than the 68pt bar and 80px link gaps the
 * desktop design uses. The three help links and the customer's name only
 * appear once there is width for them; on a phone the wordmark and the icon
 * row are all that fit, and the bottom tab bar carries the rest.
 */
import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import type { Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { doc, onSnapshot } from 'firebase/firestore';

import { db } from '../../firebaseConfig';
import { NotificationBell } from '@/components/notification-bell';
import { BackButton } from '@/components/ui/BackButton';
import { colors, maxContentWidth, radius, spacing } from '@/constants/rentify-theme';
import { useAuthUser } from '@/hooks/use-auth-user';
import { useBreakpoint } from '@/hooks/use-breakpoint';

export const ANNOUNCEMENT = 'Your next occasion, your perfect outfit.';

const NAV_LINKS: { label: string; href: Href }[] = [
  { label: 'FAQ', href: '/info/faq' as Href },
  { label: 'How It Works', href: '/info/how-it-works' as Href },
  { label: 'Book A Fitting', href: '/info/book-a-fitting' as Href },
];

/** True when there is room for the help links and the announcement bar. */
export function useWideHeader(): boolean {
  const { isCompact } = useBreakpoint();
  return Platform.OS === 'web' && !isCompact;
}

/** The customer's first name, for the greeting on a wide header. */
function useFirstName(userId: string | undefined): string {
  const [name, setName] = useState('');

  useEffect(() => {
    if (!userId) return;
    return onSnapshot(
      doc(db, 'users', userId),
      (snapshot) => {
        const full = snapshot.data()?.fullName;
        setName(typeof full === 'string' ? full.trim().split(/\s+/)[0] : '');
      },
      (error) => {
        console.error('Could not load the name for the header:', error);
      },
    );
  }, [userId]);

  return name;
}

export function AppHeader() {
  const wide = useWideHeader();
  const insets = useSafeAreaInsets();
  const user = useAuthUser();
  const firstName = useFirstName(user?.uid);

  return (
    <View>
      {wide ? (
        <View style={styles.announcement}>
          <Text style={styles.announcementText}>{ANNOUNCEMENT}</Text>
        </View>
      ) : null}

      <View
        style={[
          styles.bar,
          Platform.OS !== 'web' && { paddingTop: insets.top },
        ]}
      >
        <View style={[styles.inner, wide && styles.innerWide]}>
          {/* The cart, the profile and the bookings all open from the icon
              row, and the tab bar is the only way out of them otherwise. */}
          <BackButton hideWhenRoot />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Rentify home"
            onPress={() => router.push('/(tabs)/(customer)/home' as Href)}
            style={styles.brandButton}
          >
            <Text style={styles.brand}>Rentify.</Text>
          </Pressable>

          {wide ? (
            <View style={styles.links}>
              {NAV_LINKS.map((link) => (
                <Pressable
                  key={link.label}
                  accessibilityRole="link"
                  onPress={() => router.push(link.href)}
                  style={styles.link}
                >
                  <Text style={styles.linkText}>{link.label}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          <View style={styles.icons}>
            {wide && firstName ? <Text style={styles.name}>{firstName}</Text> : null}
            {user ? <NotificationBell userId={user.uid} /> : null}
            <IconButton label="Messages" icon="chatbubble-ellipses-outline" href={'/messages' as Href} />
            {wide ? (
              <>
                <IconButton
                  label="My profile"
                  icon="person-outline"
                  href={'/(tabs)/(customer)/profile' as Href}
                />
                <IconButton
                  label="My bookings"
                  icon="receipt-outline"
                  href={'/(tabs)/(customer)/bookings' as Href}
                />
              </>
            ) : null}
            <IconButton
              label="My cart"
              icon="bag-outline"
              href={'/(tabs)/(customer)/cart' as Href}
            />
          </View>
        </View>
      </View>
    </View>
  );
}

function IconButton({
  label,
  icon,
  href,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  href: Href;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => router.push(href)}
      style={({ pressed }) => [styles.iconButton, pressed && styles.iconPressed]}
    >
      <Ionicons name={icon} size={19} color={colors.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  announcement: {
    backgroundColor: colors.accentBar,
    paddingVertical: spacing.sm,
    alignItems: 'center',
  },
  announcementText: {
    color: colors.primaryDark,
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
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
    gap: spacing.xl,
  },
  brandButton: { minHeight: 44, justifyContent: 'center' },
  brand: {
    color: colors.text,
    fontFamily: 'serif',
    fontSize: 21,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  links: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.xl },
  link: { minHeight: 40, justifyContent: 'center' },
  linkText: { color: colors.text, fontSize: 13, fontWeight: '600' },
  icons: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 2 },
  name: { color: colors.text, fontSize: 13, fontWeight: '600', marginRight: spacing.sm },
  iconButton: {
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconPressed: { opacity: 0.6 },
});
