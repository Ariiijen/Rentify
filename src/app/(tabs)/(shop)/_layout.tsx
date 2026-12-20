import { Tabs } from 'expo-router';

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

export default function ShopTabsLayout() {
  return (
    <Tabs
      backBehavior="initialRoute"
      screenOptions={{
        headerShown: false,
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
        name="bookings"
        options={{
          title: 'Board',
          tabBarIcon: ({ color, size }) => (
            <TabBarIcon name="albums-outline" color={color} size={size} />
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
    </Tabs>
  );
}
