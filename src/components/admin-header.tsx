/**
 * The heading and section tabs shared by the admin screens, so oversight
 * reads as one area rather than four unrelated pages.
 */
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { signOut } from 'firebase/auth';

import { auth } from '../../firebaseConfig';
import { confirmAction } from '@/components/ui/alert-host';
import { ADMIN_HOME, BackButton } from '@/components/ui/BackButton';
import { colors, radius, spacing } from '@/constants/rentify-theme';

const SECTIONS = [
  { key: 'overview', label: 'Dashboard', href: '/admin/overview' },
  { key: 'customers', label: 'Customers', href: '/admin/customers' },
  { key: 'staff', label: 'Staff', href: '/admin/staff' },
  { key: 'catalog', label: 'Catalog', href: '/admin/catalog' },
  { key: 'bookings', label: 'Bookings', href: '/admin/bookings' },
  { key: 'messages', label: 'Messages', href: '/admin/messages' },
  { key: 'content', label: 'Content', href: '/admin/content' },
  { key: 'settings', label: 'Shop settings', href: '/admin/settings' },
  { key: 'export', label: 'Export', href: '/admin/export' },
  { key: 'audit', label: 'Audit log', href: '/admin/audit' },
] as const;

export type AdminSection = (typeof SECTIONS)[number]['key'];

interface AdminHeaderProps {
  active: AdminSection;
  title: string;
  subtitle: string;
}

export function AdminHeader({ active, title, subtitle }: AdminHeaderProps) {
  return (
    <View style={styles.container}>
      <View style={styles.row}>
        {/* The sections replace one another, so this only appears when
            something was genuinely pushed on top of them. */}
        <BackButton fallback={ADMIN_HOME} hideWhenRoot />
        <View style={styles.copy}>
          <Text style={styles.eyebrow}>ADMIN</Text>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.subtitle}>{subtitle}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Sign out"
          onPress={() => {
            void (async () => {
              const confirmed = await confirmAction(
                'Log out of Rentify?',
                'You will need to sign in again to manage the shop.',
                { confirmLabel: 'Log out', destructive: true },
              );
              if (!confirmed) return;
              try {
                await signOut(auth);
              } catch (error) {
                console.error('Could not sign out:', error);
              }
            })();
          }}
          style={styles.signOut}
        >
          <Ionicons name="log-out-outline" size={20} color={colors.text} />
        </Pressable>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabs}
      >
        {SECTIONS.map((section) => {
          const selected = section.key === active;
          return (
            <Pressable
              key={section.key}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              // Replace rather than push: the sections are peers, so moving
              // between them should not stack up a back history.
              onPress={() => !selected && router.replace(section.href as Href)}
              style={[styles.tab, selected && styles.tabSelected]}
            >
              <Text style={[styles.tabText, selected && styles.tabTextSelected]}>
                {section.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: spacing.md },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  copy: { flex: 1, gap: 4 },
  eyebrow: { color: colors.primaryDark, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  title: { color: colors.text, fontSize: 25, fontWeight: '800' },
  subtitle: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  signOut: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tabs: { flexDirection: 'row', gap: spacing.sm, paddingRight: spacing.xs },
  tab: {
    minHeight: 38,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.sharp,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  tabSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  tabText: { color: colors.muted, fontSize: 13, fontWeight: '600' },
  tabTextSelected: { color: colors.onPrimary },
});
