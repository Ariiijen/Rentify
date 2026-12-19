/**
 * The Rentify palette, named as the design names it. Screens should use the
 * `colors` tokens below; reach for a palette stop directly only for gradients,
 * where a token pair would hide which two stops belong together.
 */
export const palette = {
  cream: '#FFFFFF',
  ink: '#37343A',
  /** `ink` at 60% over white, for secondary copy. */
  inkMuted: '#878589',
  reserved: '#FFCED8',
  booked: '#FFB1B1',
  returned: '#E6B4C5',
  cleaning: '#B95F78',
  late: '#F08D8D',
  cell: '#FFF4F6',
  blush: '#FFCED8',
  peach: '#FFCED8',
} as const;

export const colors = {
  primary: palette.booked,
  primaryPressed: palette.returned,
  primaryDark: palette.cleaning,
  onPrimary: palette.ink,
  background: palette.cell,
  surface: palette.cream,
  text: palette.ink,
  muted: palette.inkMuted,
  border: palette.reserved,
  /** `ink` at 25%: the hairline the design draws around inputs and panels. */
  hairline: 'rgba(55, 52, 58, 0.25)',
  /** `ink` at 15%, for rules that should barely register. */
  hairlineSoft: 'rgba(55, 52, 58, 0.15)',
  // Green and amber sit outside the palette: the catalog and the status board
  // need an "available" and a "waiting" colour that pink cannot carry.
  success: '#4F8A6B',
  warning: '#C08A2E',
  danger: palette.cleaning,
  // Soft tints used for chips, photo placeholders and secondary surfaces.
  peach: palette.peach,
  lavender: palette.blush,
  // Pink announcement bar that sits above the web navigation.
  accentBar: palette.reserved,
} as const;

/**
 * Data colours for the status board, the calendar and the day sheet.
 *
 * These deliberately sit outside `palette`: the chrome is pink on purpose,
 * but five stages drawn in five pinks cannot be told apart at a glance, which
 * is the one thing a board has to do. `text` is the readable foreground for
 * each fill, and `soft` is the tint used for large areas such as grid cells.
 */
export const stageColors = {
  pending: { fill: '#E7E4EA', soft: '#F4F2F6', text: palette.ink },
  reserved: { fill: '#E879A5', soft: '#FBE4EE', text: palette.ink },
  out: { fill: '#F2C14E', soft: '#FDF1D6', text: palette.ink },
  returned: { fill: '#4FB7A1', soft: '#DFF3EE', text: palette.ink },
  cleaning: { fill: '#6F5AA6', soft: '#E6E1F1', text: palette.cream },
  ready: { fill: '#3E7D5A', soft: '#DEEBE4', text: palette.cream },
  /** The free days after the return date, before any fee starts. */
  grace: { fill: '#F0E2C2', soft: '#FAF3E4', text: palette.ink },
  late: { fill: '#D94A4A', soft: '#F8DEDE', text: palette.cream },
} as const;

export type StageColorKey = keyof typeof stageColors;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

export const radius = {
  /**
   * The design is square-cornered, so there is no stepped scale: `sharp` is
   * the 2px nick shared by cards, buttons, chips and inputs, and `pill` is
   * kept for the few genuinely round shapes (search fields, avatars, dots).
   */
  sharp: 2,
  pill: 999,
} as const;

/**
 * The design's hard drop shadow. It sits directly under the shape with almost
 * no blur, which is what gives buttons and tiles their pressed-card look.
 */
export const hardShadow = {
  shadowColor: '#000000',
  shadowOffset: { width: 0, height: 2 },
  shadowOpacity: 0.35,
  shadowRadius: 3,
  elevation: 3,
};

/** The softer shadow carried by panels and photo cards. */
export const panelShadow = {
  shadowColor: '#37343A',
  shadowOffset: { width: 0, height: 1 },
  shadowOpacity: 0.12,
  shadowRadius: 3,
  elevation: 2,
};

export const typography = {
  display: { fontSize: 34, lineHeight: 40, fontWeight: '800' },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700' },
  heading: { fontSize: 18, lineHeight: 24, fontWeight: '700' },
  body: { fontSize: 15, lineHeight: 22, fontWeight: '500' },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  caption: { fontSize: 12, lineHeight: 17, fontWeight: '600' },
  // Letter-spaced uppercase used by the announcement bar and section eyebrows.
  eyebrow: { fontSize: 11, lineHeight: 16, fontWeight: '700', letterSpacing: 1.4 },
} as const;

/** Width breakpoints shared by the web layout and the phone layout. */
export const breakpoints = {
  phone: 0,
  tablet: 768,
  desktop: 1024,
} as const;

/** Maximum content width so the website does not stretch on wide monitors. */
export const maxContentWidth = 1200;
