import { useEffect, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import type { Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors } from '@/constants/rentify-theme';

interface TabRoute {
  key: string;
  name: string;
}

interface CustomerTabBarProps {
  state: {
    index: number;
    routes: TabRoute[];
  };
}

const tabs: Record<string, { label: string; icon: keyof typeof Ionicons.glyphMap }> = {
  home: { label: 'Home', icon: 'home-outline' },
  browse: { label: 'Browse', icon: 'search-outline' },
  bookings: { label: 'Bookings', icon: 'receipt-outline' },
  wishlist: { label: 'Saved', icon: 'heart-outline' },
  profile: { label: 'Profile', icon: 'person-outline' },
};

export function CustomerTabBar({ state }: CustomerTabBarProps) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const bottomInset = insets.bottom;
  const visibleRoutes = state.routes.filter((route) => tabs[route.name]);
  const selectedRouteKey = state.routes[state.index]?.key;
  const selectedIndex = visibleRoutes.findIndex((route) => route.key === selectedRouteKey);
  const activeIndex = selectedIndex < 0 ? 0 : selectedIndex;
  const tabWidth = width / visibleRoutes.length;
  const [pillX] = useState(() => new Animated.Value(activeIndex * tabWidth));
  const [hovered, setHovered] = useState<string | null>(null);

  useEffect(() => {
    Animated.spring(pillX, {
      toValue: activeIndex * tabWidth,
      damping: 18,
      stiffness: 220,
      mass: 0.7,
      useNativeDriver: true,
    }).start();
  }, [activeIndex, pillX, tabWidth]);

  return (
    <View style={[styles.safeArea, { paddingBottom: bottomInset }]}>
      <View style={styles.bar}>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.activePill,
            {
              width: tabWidth - 12,
              transform: [{ translateX: Animated.add(pillX, 6) }],
            },
          ]}
        />
        {visibleRoutes.map((route, index) => {
          const tab = tabs[route.name];
          const active = activeIndex === index;
          const isHovered = hovered === route.key;

          const onPress = () => {
            if (active) return;
            router.navigate(`/(tabs)/(customer)/${route.name}` as Href);
          };

          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={onPress}
              onHoverIn={() => setHovered(route.key)}
              onHoverOut={() => setHovered(null)}
              style={[
                styles.tab,
                { width: tabWidth },
                isHovered && !active && styles.hoveredTab,
              ]}
            >
              <Ionicons
                name={tab.icon}
                size={20}
                color={active ? colors.surface : isHovered ? colors.text : colors.muted}
              />
              <Text
                numberOfLines={1}
                style={[
                  styles.label,
                  { color: active ? colors.surface : isHovered ? colors.text : colors.muted },
                ]}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    backgroundColor: colors.surface,
  },
  bar: {
    height: 64,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  activePill: {
    position: 'absolute',
    top: 7,
    bottom: 7,
    left: 0,
    borderRadius: 14,
    backgroundColor: colors.primary,
  },
  tab: {
    height: 50,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  hoveredTab: {
    transform: [{ scale: 1.04 }],
  },
  label: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '700',
  },
});
