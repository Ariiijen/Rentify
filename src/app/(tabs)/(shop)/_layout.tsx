import { Tabs } from 'expo-router';
import type { Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ShopHeader } from '@/components/shop-header';
import { SHOP_HOME } from '@/components/ui/BackButton';
import { TabBarIcon } from '@/components/ui/TabBarIcon';
import { colors } from '@/constants/rentify-theme';

/**
 * Closing any of the shop's stack screens — Today, Customers, Reports, edit
 * item and the rest — used to drop the attendant on Profile, because with no
 * anchor declared the tab state fell back to the last tab in the list. The
 * dashboard is this section's home and is where those screens are opened
 * from. `backBehavior` has to be `initialRoute` for a tab layout to honour
 * the anchor at all.
 */
export const unstable_settings = {
  anchor: 'dashboard',
};

/**
 * The files here are named `board` and `settings` rather than `bookings` and
 * `profile`, which is what their tabs are called.
 *
 * A folder in parentheses is a group and does not appear in the URL, so a
 * shop `profile.tsx` and the customer's `profile.tsx` would both answer to
 * `/profile`. Coming back from a pushed screen, the router picked whichever
 * it liked: the owner landed on a customer route, the role guard in the
 * layout above bounced them, and every form ended on the dashboard. Distinct
 * file names leave nothing to pick between.
 */

export default function ShopTabsLayout() {
  const insets = useSafeAreaInsets();

  return (
    <Tabs
      backBehavior="initialRoute"
      screenOptions={{
        // The same bar the pushed shop screens use, so the arrow never moves.
        header: ({ route }) => (
          <ShopHeader
            fallback={route.name === 'dashboard' ? ('/' as Href) : SHOP_HOME}
          />
        ),
        tabBarActiveTintColor: colors.primaryDark,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          height: 64 + insets.bottom,
          paddingTop: 7,
          paddingBottom: insets.bottom + 7,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
        },
      }}
    >
      <Tabs.Screen
        name="dashboard"
        options={{
          title: 'Dashboard',
          tabBarIcon: ({ color, size }) => (
            <TabBarIcon name="grid-outline" color={color} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="inventory"
        options={{
          title: 'Inventory',
          tabBarIcon: ({ color, size }) => (
            <TabBarIcon name="shirt-outline" color={color} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="board"
        options={{
          title: 'Board',
          tabBarIcon: ({ color, size }) => (
            <TabBarIcon name="albums-outline" color={color} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Profile',
          tabBarIcon: ({ color, size }) => (
            <TabBarIcon name="person-outline" color={color} size={size} />
          ),
        }}
      />
    </Tabs>
  );
}
