/**
 * Admin dashboard: counts only.
 *
 * Deliberately shallow. An admin oversees the pilot rather than running it,
 * so this screen answers "how big is the shop right now" and hands off to the
 * management screens for anything that changes a record.
 */
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { collection, onSnapshot } from 'firebase/firestore';

import { db } from '../../../firebaseConfig';
import { AdminHeader } from '@/components/admin-header';
import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { colors, radius, spacing } from '@/constants/rentify-theme';
import { useAuthUser } from '@/hooks/use-auth-user';
import type { Booking, UserProfile } from '@/types';

interface CountCardProps {
  icon: keyof typeof Ionicons.glyphMap;
  value: number;
  label: string;
  detail?: string;
}

function CountCard({ icon, value, label, detail }: CountCardProps) {
  return (
    <Card style={styles.countCard}>
      <View style={styles.countIcon}>
        <Ionicons name={icon} size={19} color={colors.primaryDark} />
      </View>
      <Text style={styles.countValue}>{value}</Text>
      <Text style={styles.countLabel}>{label}</Text>
      {detail ? <Text style={styles.countDetail}>{detail}</Text> : null}
    </Card>
  );
}

export default function AdminOverviewScreen() {
  const user = useAuthUser();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    // Keyed on the account so the listeners close when it changes.
    if (!user) return;
    let settled = 0;
    const done = () => {
      settled += 1;
      if (settled >= 2) setLoading(false);
    };
    const fail = (label: string) => (reason: unknown) => {
      console.error(`Could not load ${label} for the admin dashboard:`, reason);
      setLoadError(true);
      setLoading(false);
    };

    const stopBookings = onSnapshot(
      collection(db, 'bookings'),
      (snapshot) => {
        setBookings(
          snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })) as Booking[],
        );
        done();
      },
      fail('bookings'),
    );
    const stopUsers = onSnapshot(
      collection(db, 'users'),
      (snapshot) => {
        setUsers(
          snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })) as UserProfile[],
        );
        done();
      },
      fail('accounts'),
    );

    return () => {
      stopBookings();
      stopUsers();
    };
  }, [user, reloadCount]);

  const counts = useMemo(() => {
    const customers = users.filter((profile) => profile.role === 'customer');
    const staff = users.filter((profile) => profile.role === 'shop');
    return {
      customers: customers.length,
      suspendedCustomers: customers.filter((profile) => profile.suspended).length,
      flaggedCustomers: customers.filter((profile) => profile.flagged).length,
      staff: staff.length,
      suspendedStaff: staff.filter((profile) => profile.suspended).length,
      // Active means the shop currently has an obligation: confirmed and
      // waiting, or already out with a customer.
      active: bookings.filter(
        (booking) =>
          booking.status === 'confirmed' ||
          booking.status === 'pickedUp' ||
          booking.status === 'ongoing',
      ).length,
      pending: bookings.filter((booking) => booking.status === 'pending').length,
    };
  }, [bookings, users]);

  if (loading) return <Loading fullScreen message="Loading the shop records…" />;

  if (loadError) {
    return (
      <ErrorState
        fullScreen
        title="Records unavailable"
        message="We could not load the shop's records. Check your connection and try again."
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
      <ScrollView contentContainerStyle={styles.page}>
        <AdminHeader
          active="overview"
          title="Dashboard"
          subtitle="How the pilot shop stands right now."
        />

        <View style={styles.grid}>
          <CountCard
            icon="people-outline"
            value={counts.customers}
            label="Customers"
            detail={
              counts.suspendedCustomers || counts.flaggedCustomers
                ? `${counts.suspendedCustomers} deactivated · ${counts.flaggedCustomers} flagged`
                : undefined
            }
          />
          <CountCard
            icon="person-outline"
            value={counts.staff}
            label="Staff accounts"
            detail={counts.suspendedStaff ? `${counts.suspendedStaff} deactivated` : undefined}
          />
          <CountCard
            icon="shirt-outline"
            value={counts.active}
            label="Active bookings"
            detail="Confirmed or already out"
          />
          <CountCard
            icon="time-outline"
            value={counts.pending}
            label="Pending reservations"
            detail="Waiting on the shop"
          />
        </View>

        <Card style={styles.nextCard}>
          <Text style={styles.nextTitle}>Where to go next</Text>
          <Text style={styles.nextBody}>
            Accounts, the catalog, bookings and the help pages are each managed on their own
            screen. Everything an admin or an attendant changes is written to the audit log.
          </Text>
          <View style={styles.nextLinks}>
            <NextLink label="Manage customers" href="/admin/customers" />
            <NextLink label="Manage staff" href="/admin/staff" />
            <NextLink label="Catalog oversight" href="/admin/catalog" />
            <NextLink label="Override a booking" href="/admin/bookings" />
            <NextLink label="Edit the help pages" href="/admin/content" />
            <NextLink label="Shop settings" href="/admin/settings" />
            <NextLink label="Export and backup" href="/admin/export" />
            <NextLink label="View audit log" href="/admin/audit" />
          </View>
        </Card>
      </ScrollView>
    </Screen>
  );
}

function NextLink({ label, href }: { label: string; href: string }) {
  return (
    <Text
      accessibilityRole="link"
      onPress={() => router.replace(href as Href)}
      style={styles.nextLink}
    >
      {label}
    </Text>
  );
}

const styles = StyleSheet.create({
  page: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  countCard: { flexGrow: 1, flexBasis: '44%', minWidth: 0, gap: 3, padding: spacing.md },
  countIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.sharp,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  countValue: { color: colors.text, fontSize: 24, fontWeight: '800' },
  countLabel: { color: colors.text, fontSize: 12, fontWeight: '600' },
  countDetail: { color: colors.muted, fontSize: 10, lineHeight: 15 },
  nextCard: { gap: spacing.sm },
  nextTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  nextBody: { color: colors.muted, fontSize: 12, lineHeight: 18 },
  nextLinks: { gap: 2 },
  nextLink: {
    color: colors.primaryDark,
    fontSize: 13,
    fontWeight: '700',
    paddingVertical: 9,
  },
});
