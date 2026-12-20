import { Tabs } from 'expo-router';

import { AppHeader } from '@/components/app-header';
import { TabBarIcon } from '@/components/ui/TabBarIcon';
import { colors } from '@/constants/rentify-theme';

/** Same reason as the shop tabs: without this, closing a pushed screen
 *  lands on whichever tab happens to be last in the list. */
export const unstable_settings = {
  anchor: 'home',
};

export default function CustomerTabsLayout() {
  return (
    <Tabs
      backBehavior="initialRoute"
      screenOptions={{
        // The header belongs to the navigator rather than to each screen, so
        // the wordmark and the icon row do not shift as tabs change.
        header: () => <AppHeader />,
        tabBarActiveTintColor: colors.primaryDark,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          height: 64,
          paddingTop: 7,
          paddingBottom: 7,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
        },
      }}
    >
      <Tabs.Screen
        name="home"
        options={{
          title: 'Home',
          tabBarIcon: ({ color, size }) => (
            <TabBarIcon name="home-outline" color={color} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="browse"
        options={{
          title: 'Browse',
          tabBarIcon: ({ color, size }) => (
            <TabBarIcon name="search-outline" color={color} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="bookings"
        options={{
          title: 'My Bookings',
          tabBarIcon: ({ color, size }) => (
            <TabBarIcon name="receipt-outline" color={color} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="wishlist"
        options={{
          title: 'Saved',
          tabBarIcon: ({ color, size }) => (
            <TabBarIcon name="heart-outline" color={color} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ color, size }) => (
            <TabBarIcon name="person-outline" color={color} size={size} />
          ),
        }}
      />
      <Tabs.Screen name="cart" options={{ href: null }} />
    </Tabs>
  );
}
