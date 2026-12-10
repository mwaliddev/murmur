/**
 * Curated room identities. Only palette keys are persisted; the CSS tokens are
 * derived here so light and dark themes stay consistent across web and server.
 *
 * Every accent/onAccent pair targets WCAG 2.2 AA (>= 4.5:1). The `soft` and
 * `onSoft` pair is used for tinted surfaces and also targets >= 4.5:1.
 *
 * @typedef {object} RoomColorVariant
 * @property {string} accent Solid accent, safe as a background.
 * @property {string} onAccent Text/icon colour on `accent`.
 * @property {string} soft Subtle tinted surface.
 * @property {string} onSoft Text/icon colour on `soft`.
 * @property {string} border Hairline border tint.
 * @property {string} glow Translucent accent for focus rings and pixels.
 *
 * @typedef {object} RoomColor
 * @property {string} key
 * @property {string} label
 * @property {RoomColorVariant} light
 * @property {RoomColorVariant} dark
 */

/** @type {RoomColor[]} */
export const ROOM_COLORS = [
  {
    key: 'indigo',
    label: 'Indigo',
    light: {
      accent: '#4338ca',
      onAccent: '#ffffff',
      soft: '#eef2ff',
      onSoft: '#312e81',
      border: '#c7d2fe',
      glow: 'rgba(67, 56, 202, 0.28)',
    },
    dark: {
      accent: '#a5b4fc',
      onAccent: '#17153a',
      soft: '#242254',
      onSoft: '#e0e7ff',
      border: '#4f4a9a',
      glow: 'rgba(165, 180, 252, 0.35)',
    },
  },
  {
    key: 'teal',
    label: 'Teal',
    light: {
      accent: '#0f766e',
      onAccent: '#ffffff',
      soft: '#ecfdf5',
      onSoft: '#134e4a',
      border: '#99f6e4',
      glow: 'rgba(15, 118, 110, 0.26)',
    },
    dark: {
      accent: '#5eead4',
      onAccent: '#082f2c',
      soft: '#123f3a',
      onSoft: '#ccfbf1',
      border: '#2b7a70',
      glow: 'rgba(94, 234, 212, 0.32)',
    },
  },
  {
    key: 'amber',
    label: 'Amber',
    light: {
      accent: '#92400e',
      onAccent: '#ffffff',
      soft: '#fffbeb',
      onSoft: '#78350f',
      border: '#fcd34d',
      glow: 'rgba(146, 64, 14, 0.24)',
    },
    dark: {
      accent: '#fcd34d',
      onAccent: '#3b2503',
      soft: '#4a3510',
      onSoft: '#fef3c7',
      border: '#a97c18',
      glow: 'rgba(252, 211, 77, 0.3)',
    },
  },
  {
    key: 'rose',
    label: 'Rose',
    light: {
      accent: '#9f1239',
      onAccent: '#ffffff',
      soft: '#fff1f2',
      onSoft: '#881337',
      border: '#fecdd3',
      glow: 'rgba(159, 18, 57, 0.24)',
    },
    dark: {
      accent: '#fda4af',
      onAccent: '#4c0519',
      soft: '#4d1a2a',
      onSoft: '#ffe4e6',
      border: '#9f3b52',
      glow: 'rgba(253, 164, 175, 0.32)',
    },
  },
  {
    key: 'violet',
    label: 'Violet',
    light: {
      accent: '#6d28d9',
      onAccent: '#ffffff',
      soft: '#f5f3ff',
      onSoft: '#4c1d95',
      border: '#ddd6fe',
      glow: 'rgba(109, 40, 217, 0.26)',
    },
    dark: {
      accent: '#c4b5fd',
      onAccent: '#2e1065',
      soft: '#322159',
      onSoft: '#ede9fe',
      border: '#6d5a9c',
      glow: 'rgba(196, 181, 253, 0.32)',
    },
  },
  {
    key: 'lime',
    label: 'Lime',
    light: {
      accent: '#3f6212',
      onAccent: '#ffffff',
      soft: '#f7fee7',
      onSoft: '#365314',
      border: '#d9f99d',
      glow: 'rgba(63, 98, 18, 0.24)',
    },
    dark: {
      accent: '#bef264',
      onAccent: '#1a2e05',
      soft: '#2c3d12',
      onSoft: '#ecfccb',
      border: '#6b8d23',
      glow: 'rgba(190, 242, 100, 0.3)',
    },
  },
  {
    key: 'sky',
    label: 'Sky',
    light: {
      accent: '#075985',
      onAccent: '#ffffff',
      soft: '#f0f9ff',
      onSoft: '#0c4a6e',
      border: '#bae6fd',
      glow: 'rgba(7, 89, 133, 0.24)',
    },
    dark: {
      accent: '#7dd3fc',
      onAccent: '#082f49',
      soft: '#163c52',
      onSoft: '#e0f2fe',
      border: '#2e7da3',
      glow: 'rgba(125, 211, 252, 0.32)',
    },
  },
  {
    key: 'clay',
    label: 'Clay',
    light: {
      accent: '#9a3412',
      onAccent: '#ffffff',
      soft: '#fff7ed',
      onSoft: '#7c2d12',
      border: '#fed7aa',
      glow: 'rgba(154, 52, 18, 0.24)',
    },
    dark: {
      accent: '#fdba74',
      onAccent: '#431407',
      soft: '#4a2a17',
      onSoft: '#ffedd5',
      border: '#9c5a2d',
      glow: 'rgba(253, 186, 116, 0.32)',
    },
  },
];

/** @type {string[]} */
export const ROOM_COLOR_KEYS = ROOM_COLORS.map((color) => color.key);

/** @type {Record<string, RoomColor>} */
export const ROOM_COLORS_BY_KEY = Object.fromEntries(
  ROOM_COLORS.map((color) => [color.key, color]),
);

/**
 * @param {string} key
 * @returns {RoomColor}
 */
export function roomColor(key) {
  return ROOM_COLORS_BY_KEY[key] ?? ROOM_COLORS_BY_KEY.indigo;
}

/**
 * Relative luminance of a #rrggbb colour.
 * @param {string} hex
 * @returns {number}
 */
export function relativeLuminance(hex) {
  const normalized = hex.replace('#', '');
  const channels = [0, 2, 4].map((offset) => {
    const value = Number.parseInt(normalized.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

/**
 * WCAG contrast ratio between two #rrggbb colours.
 * @param {string} foreground
 * @param {string} background
 * @returns {number}
 */
export function contrastRatio(foreground, background) {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * CSS custom properties for a room colour in one theme.
 * @param {string} key
 * @param {'light' | 'dark'} theme
 * @returns {Record<string, string>}
 */
export function roomCssVariables(key, theme) {
  const variant = roomColor(key)[theme];
  return {
    '--room-accent': variant.accent,
    '--room-on-accent': variant.onAccent,
    '--room-soft': variant.soft,
    '--room-on-soft': variant.onSoft,
    '--room-border': variant.border,
    '--room-glow': variant.glow,
  };
}
