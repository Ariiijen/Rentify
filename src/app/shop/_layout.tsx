import { useEffect, useState } from 'react';
import { Redirect, Stack } from 'expo-router';
import type { Href } from 'expo-router';
import { doc, onSnapshot } from 'firebase/firestore';

import { db } from '../../../firebaseConfig';
import { useAuthUser } from '@/hooks/use-auth-user';
import { BackButton, SHOP_HOME } from '@/components/ui/BackButton';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { colors } from '@/constants/rentify-theme';

export default function ShopRoutesLayout() {
  const [role, setRole] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const user = useAuthUser();

  useEffect(() => {
    if (!user) {
      return;
    }
    return onSnapshot(
      doc(db, 'users', user.uid),
      (snapshot) => {
        const nextRole = snapshot.data()?.role;
        setRole(typeof nextRole === 'string' ? nextRole : null);
        setError(false);
        setLoading(false);
      },
      (reason) => {
        console.error('Could not verify shop access:', reason);
        setError(true);
        setLoading(false);
      },
    );
  }, [user, reloadCount]);

  if (loading) {
    return <Loading fullScreen message="Checking your access…" />;
  }

  if (role !== 'shop') {
    if (role === 'customer') {
      return <Redirect href={'/(tabs)/(customer)/home' as Href} />;
    }
    if (role === 'admin') {
      return <Redirect href={'/admin/overview' as Href} />;
    }
    return (
      <ErrorState
        fullScreen
        title={error ? 'Access could not be verified' : 'Shop accounts only'}
        message={
          error
            ? 'We could not check your account. Check your connection and try again.'
            : 'This screen is for shop accounts.'
        }
        onRetry={
          error
            ? () => {
                setLoading(true);
                setError(false);
                setReloadCount((count) => count + 1);
              }
            : undefined
        }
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
        headerLeft: () => <BackButton fallback={SHOP_HOME} />,
      }}
    >
      <Stack.Screen name="add-item" options={{ title: 'Add item' }} />
      <Stack.Screen name="edit-item/[id]" options={{ title: 'Edit item' }} />
      <Stack.Screen name="booking-details/[id]" options={{ title: 'Booking' }} />
      <Stack.Screen name="type-rules" options={{ title: 'Rules per type' }} />
      <Stack.Screen name="calendar" options={{ title: 'Booking calendar' }} />
      <Stack.Screen name="walk-in" options={{ title: 'Walk-in booking' }} />
      <Stack.Screen name="handover/[id]" options={{ title: 'Pick-up and return' }} />
      <Stack.Screen name="messages" options={{ title: 'Customer messages' }} />
      <Stack.Screen name="chat/[customerId]" options={{ title: 'Conversation' }} />
      <Stack.Screen name="today" options={{ title: 'Today' }} />
      <Stack.Screen name="customers" options={{ title: 'Customers' }} />
      <Stack.Screen name="reports" options={{ title: 'Reports' }} />
      <Stack.Screen name="sales" options={{ title: 'Sales tracker' }} />
      <Stack.Screen name="costs" options={{ title: 'Costs' }} />
    </Stack>
  );
}
