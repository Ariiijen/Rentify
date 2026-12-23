import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Redirect, Slot, useSegments } from 'expo-router';
import type { Href } from 'expo-router';
import { signOut } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';

import { auth, db } from '../../../firebaseConfig';
import { Button } from '@/components/ui/Button';
import { Loading } from '@/components/ui/Loading';
import { colors } from '@/constants/rentify-theme';
import { useAuthUser } from '@/hooks/use-auth-user';
import type { UserRole } from '@/types';

export default function RoleTabsLayout() {
  const user = useAuthUser();
  const [role, setRole] = useState<UserRole | null>(null);
  const [suspended, setSuspended] = useState(false);
  const [loading, setLoading] = useState(true);
  const [roleError, setRoleError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const segments = useSegments() as string[];
  /**
   * This layout stays mounted underneath anything pushed on top of it, and
   * `useSegments` reports whatever is on top. Without this check the guards
   * below read a pushed screen's path as "wrong section" and sent the owner
   * home: open Add item, and a redirect to the dashboard was already queued
   * before they had finished the form.
   */
  const inTabs = segments[0] === '(tabs)';
  const isCustomerPath = segments.includes('(customer)');
  const isShopPath = segments.includes('(shop)');

  useEffect(() => {
    if (!user) return;

    return onSnapshot(
      doc(db, 'users', user.uid),
      (snapshot) => {
        const data = snapshot.data();
        const value = data?.role;
        setRole(
          value === 'customer' || value === 'shop' || value === 'admin' ? value : null,
        );
        setSuspended(data?.suspended === true);
        setRoleError(false);
        setLoading(false);
      },
      (error) => {
        console.error('Could not load account role:', error);
        setRole(null);
        setRoleError(true);
        setLoading(false);
      },
    );
  }, [user, reloadCount]);

  if (loading) {
    return <Loading fullScreen message="Loading your account…" />;
  }

  // Suspension is enforced in firestore.rules; this explains it to the user
  // instead of letting every action fail with a permission error.
  if (suspended) {
    return (
      <View style={styles.errorScreen}>
        <Text style={styles.errorTitle}>Account suspended</Text>
        <Text style={styles.errorMessage}>
          This account has been suspended by a Rentify administrator. Contact the shop if you
          think this is a mistake.
        </Text>
        <Button
          title="Sign out"
          variant="secondary"
          icon="log-out-outline"
          onPress={() => {
            void signOut(auth).catch((error: unknown) => {
              console.error('Could not sign out:', error);
            });
          }}
          style={styles.signOut}
        />
      </View>
    );
  }

  if (inTabs && role === 'customer' && !isCustomerPath) {
    return <Redirect href={'/(tabs)/(customer)/home' as Href} />;
  }
  if (inTabs && role === 'shop' && !isShopPath) {
    return <Redirect href={'/(tabs)/(shop)/dashboard' as Href} />;
  }
  // Admin lives outside the tab groups; it is an oversight view, not a shop.
  if (inTabs && role === 'admin') {
    return <Redirect href={'/admin/overview' as Href} />;
  }
  if (!role) {
    return (
      <View style={styles.errorScreen}>
        <Text style={styles.errorTitle}>Account role unavailable</Text>
        <Text style={styles.errorMessage}>
          {roleError
            ? 'We could not load your account details. Check your connection and try again.'
            : 'This account does not have a customer or shop role yet.'}
        </Text>
        {roleError ? (
          <Button
            title="Try again"
            icon="refresh"
            onPress={() => {
              setLoading(true);
              setRoleError(false);
              setReloadCount((count) => count + 1);
            }}
            style={styles.signOut}
          />
        ) : null}
        <Button
          title="Sign out"
          variant="secondary"
          icon="log-out-outline"
          onPress={() => {
            void signOut(auth).catch((error: unknown) => {
              console.error('Could not sign out:', error);
            });
          }}
          style={styles.signOut}
        />
      </View>
    );
  }

  return <Slot />;
}

const styles = StyleSheet.create({
  errorScreen: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  errorTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '700',
    textAlign: 'center',
  },
  errorMessage: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
    marginTop: 9,
  },
  signOut: {
    alignSelf: 'stretch',
    marginTop: 20,
  },
});
