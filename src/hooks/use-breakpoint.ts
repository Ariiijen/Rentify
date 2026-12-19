import { useWindowDimensions } from 'react-native';

import { breakpoints } from '@/constants/rentify-theme';

export type Breakpoint = 'phone' | 'tablet' | 'desktop';

/**
 * Width-based breakpoint shared by the website and the app, so a narrow
 * browser window gets the same single-column layout as a phone.
 */
export function useBreakpoint() {
  const { width } = useWindowDimensions();

  const breakpoint: Breakpoint =
    width >= breakpoints.desktop
      ? 'desktop'
      : width >= breakpoints.tablet
        ? 'tablet'
        : 'phone';

  return {
    width,
    breakpoint,
    isPhone: breakpoint === 'phone',
    isTablet: breakpoint === 'tablet',
    isDesktop: breakpoint === 'desktop',
    /** Phone layout rules also apply to narrow tablet windows. */
    isCompact: breakpoint !== 'desktop',
  };
}
