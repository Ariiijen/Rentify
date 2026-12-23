/**
 * Admin routes.
 *
 * Oversight of the pilot shop: accounts, the catalog, bookings, the help
 * pages and the shop's own settings.
 *
 * The gate here is convenience only; the real enforcement is in
 * `firestore.rules`, which is what a tampered client cannot get around.
 */
import { useEffect, useState } from 'react';
import { Redirect, Stack } from 'expo-router';
import type { Href } from 'expo-router';
import { doc, onSnapshot } from 'firebase/firestore';

import { db } from '../../../firebaseConfig';
import { useAuthUser } from '@/hooks/use-auth-user';
import { ADMIN_HOME, BackButton } from '@/components/ui/BackButton';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { colors } from '@/constants/rentify-theme';

export default function AdminLayout() {
  const user = useAuthUser();
  const [role, setRole] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      doc(db, 'users', user.uid),
      (snapshot) => {
        const value = snapshot.data()?.role;
        setRole(typeof value === 'string' ? value : null);
        setLoading(false);
        setError(false);
      },
      (reason) => {
        console.error('Could not verify admin access:', reason);
        setError(true);
        setLoading(false);
      },
    );
  }, [user]);

  if (loading) return <Loading fullScreen message="Checking your access…" />;

  if (error) {
    return (
      <ErrorState
        fullScreen
        title="Access could not be verified"
        message="We could not reach Rentify to check your account. Check your connection and try again."
      />
    );
  }

  if (role !== 'admin') {
    if (role === 'customer') return <Redirect href={'/(tabs)/(customer)/home' as Href} />;
    if (role === 'shop') return <Redirect href={'/(tabs)/(shop)/dashboard' as Href} />;
    return (
      <ErrorState
        fullScreen
        title="Admins only"
        message="This area is for Rentify administrators."
      />
    );
  }

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.text,
        headerTitleStyle: { fontWeight: '700' },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.background },
        headerBackVisible: false,
        headerLeft: () => <BackButton fallback={ADMIN_HOME} />,
      }}
    >
      <Stack.Screen name="overview" options={{ headerShown: false }} />
      <Stack.Screen name="customers" options={{ headerShown: false }} />
      <Stack.Screen name="staff" options={{ headerShown: false }} />
      <Stack.Screen name="catalog" options={{ headerShown: false }} />
      <Stack.Screen name="bookings" options={{ headerShown: false }} />
      <Stack.Screen name="messages" options={{ headerShown: false }} />
      <Stack.Screen name="content" options={{ headerShown: false }} />
      <Stack.Screen name="settings" options={{ headerShown: false }} />
      <Stack.Screen name="export" options={{ headerShown: false }} />
      <Stack.Screen name="audit" options={{ headerShown: false }} />
    </Stack>
  );
}
