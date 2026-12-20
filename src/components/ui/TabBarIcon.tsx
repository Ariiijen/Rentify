/**
 * The icon drawn in a tab bar slot.
 *
 * The navigator hands the tint down as React Native's `ColorValue`, which
 * `@expo/vector-icons` still types the older way, so every tab icon would
 * otherwise need its own cast. The tab bar only ever passes the plain colour
 * strings set in the layout's `tabBarActiveTintColor`, so narrowing it once
 * here is honest as well as tidier.
 */
import type { ColorValue } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

interface TabBarIconProps {
  name: keyof typeof Ionicons.glyphMap;
  color: ColorValue;
  size: number;
}

export function TabBarIcon({ name, color, size }: TabBarIconProps) {
  return <Ionicons name={name} color={color as string} size={size} />;
}
