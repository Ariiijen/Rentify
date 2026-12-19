import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Stack, usePathname, router } from 'expo-router';
import type { Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { onAuthStateChanged, type User } from 'firebase/auth';

import { auth } from '../../firebaseConfig';
import { AlertHost } from '@/components/ui/alert-host';
import { BackButton } from '@/components/ui/BackButton';
import { Button } from '@/components/ui/Button';
import { colors } from '@/constants/rentify-theme';

export default function RootLayout() {
  const [session, setSession] = useState<{ user: User | null; restoredAtLaunch: boolean } | null>(
    null,
  );
  const user = session?.user ?? null;
  const [authResolved, setAuthResolved] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [introComplete, setIntroComplete] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    return onAuthStateChanged(
      auth,
      (currentUser) => {
        setSession((previous) => ({
          user: currentUser,
          // Only the first callback can carry a session the app did not just
          // create: anything later is a sign-in or sign-out made in the app.
          restoredAtLaunch: previous === null && currentUser !== null,
        }));
        setAuthError(null);
        setAuthResolved(true);
      },
      (error) => {
        // Without this callback a dropped connection leaves authResolved false
        // forever, so the splash screen never clears.
        console.error('Could not resolve the signed-in account:', error);
        setAuthError(
          'We could not reach Rentify. Check your internet connection and try again.',
        );
        setAuthResolved(true);
      },
    );
  }, [retryCount]);

  useEffect(() => {
    const timeout = setTimeout(() => setIntroComplete(true), 1800);
    return () => clearTimeout(timeout);
  }, []);

  // A session restored at launch has nobody to route it, so the layout does it.
  // A sign-in made in the app belongs to the sign-in screen instead: it checks
  // the account role first, and redirecting mid-check would unmount it before it
  // could say why the sign-in failed.
  const awaitingRestoredSession = session?.restoredAtLaunch === true && pathname === '/';

  useEffect(() => {
    if (!authResolved) return;
    if (session?.restoredAtLaunch && pathname === '/') {
      router.replace('/(tabs)/(customer)/home' as Href);
    } else if (!user && pathname !== '/') {
      router.replace('/');
    }
  }, [authResolved, pathname, session, user]);

  const showIntro =
    !authResolved || !introComplete || awaitingRestoredSession || (!user && pathname !== '/');

  if (authError || showIntro) {
    return (
      <View style={styles.intro}>
        <View style={styles.brandMark}>
          <Ionicons name="shirt" size={44} color={colors.onPrimary} />
        </View>
        <Text style={styles.brand}>Rentify</Text>
        <Text style={styles.tagline}>WARDROBE RENTALS, REIMAGINED</Text>
        {authError ? (
          <View style={styles.errorBlock}>
            <Text style={styles.errorText}>{authError}</Text>
            <Button
              title="Try again"
              variant="secondary"
              icon="refresh"
              onPress={() => {
                setAuthError(null);
                setAuthResolved(false);
                setRetryCount((count) => count + 1);
              }}
              style={styles.retryAction}
            />
          </View>
        ) : !introComplete || !authResolved ? (
          <ActivityIndicator size="small" color={colors.primaryDark} style={styles.indicator} />
        ) : null}
      </View>
    );
  }

  return (
    <>
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.text,
          headerTitleStyle: { fontWeight: '700' },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.background },
          // The stack's own arrow hides itself when the history is empty,
          // which strands anyone who opened one of these by link or refresh.
          headerBackVisible: false,
          headerLeft: () => <BackButton />,
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="item/[id]" options={{ title: 'Item details' }} />
        <Stack.Screen name="booking/[itemId]" options={{ title: 'Book item' }} />
        <Stack.Screen name="shop-profile/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="account/edit" options={{ title: 'Edit profile' }} />
        <Stack.Screen name="account/history" options={{ title: 'Rental history' }} />
        <Stack.Screen name="messages" options={{ title: 'Messages' }} />
        <Stack.Screen name="info/faq" options={{ title: 'FAQ' }} />
        <Stack.Screen name="info/how-it-works" options={{ title: 'How it works' }} />
        <Stack.Screen name="info/book-a-fitting" options={{ title: 'Book a fitting' }} />
        <Stack.Screen name="shop" options={{ headerShown: false }} />
        <Stack.Screen name="admin" options={{ headerShown: false }} />
      </Stack>
      {/* Dialogs are rendered here because Alert.alert does nothing on the web. */}
      <AlertHost />
    </>
  );
}

const styles = StyleSheet.create({
  intro: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  brandMark: {
    width: 92,
    height: 92,
    borderRadius: 30,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  brand: {
    color: colors.text,
    fontFamily: 'serif',
    fontSize: 38,
    fontWeight: '700',
    letterSpacing: 1.2,
  },
  tagline: {
    color: colors.primaryDark,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 2,
    marginTop: 8,
  },
  indicator: {
    position: 'absolute',
    bottom: 54,
  },
  errorBlock: {
    position: 'absolute',
    bottom: 40,
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 24,
  },
  errorText: {
    color: colors.danger,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  retryAction: {
    paddingHorizontal: 28,
  },
});
