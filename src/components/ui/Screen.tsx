import type { ReactNode } from 'react';
import {
  SafeAreaView,
  type Edge,
} from 'react-native-safe-area-context';
import type { StyleProp, ViewStyle } from 'react-native';
import { StyleSheet, View } from 'react-native';

import { colors, maxContentWidth, spacing } from '@/constants/rentify-theme';
import { useBreakpoint } from '@/hooks/use-breakpoint';

interface ScreenProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  edges?: Edge[];
  /**
   * Set false for screens that paint their own full-bleed background, such as
   * a hero banner that should reach the window edges.
   */
  contained?: boolean;
}

export function Screen({
  children,
  style,
  edges = ['top', 'left', 'right'],
  contained = true,
}: ScreenProps) {
  const { isDesktop } = useBreakpoint();

  return (
    <SafeAreaView edges={edges} style={[styles.screen, style]}>
      {contained && isDesktop ? (
        <View style={styles.contentWrapper}>
          <View style={styles.content}>{children}</View>
        </View>
      ) : (
        children
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.xl - 4,
  },
  contentWrapper: {
    flex: 1,
    alignItems: 'center',
  },
  content: {
    flex: 1,
    width: '100%',
    maxWidth: maxContentWidth,
  },
});
