export interface AccentThemePreset {
  id: string;
  name: string;
  /** Flat accent color used for light appearance (text, active indicator, primary fill) */
  accent: string;
  /** Hover/pressed tone for light appearance */
  strong: string;
  /** Foreground text on solid accent fill in light appearance */
  fg: string;
  /** Flat accent color used for dark appearance (WCAG AA on #1c1c1e / #000) */
  accentDark: string;
  /** Hover/pressed tone for dark appearance */
  strongDark: string;
  /** Foreground text on solid accent fill in dark appearance */
  fgDark: string;
  /** Subtle selection wash for light & dark */
  softLight: string;
  softDark: string;
  /** Swatch display color (kept calm and desaturated) */
  swatch: string;
}

/**
 * Curated, quiet Apple-standard accent presets.
 * Flat tones, low-to-moderate saturation, zero neon glows or gradients.
 * Default is Graphite (monochrome ink in light mode, crisp soft white in dark mode).
 */
export const ACCENT_THEMES: AccentThemePreset[] = [
  {
    id: 'graphite',
    name: 'Graphite',
    accent: '#1d1d1f',
    strong: '#3a3a3c',
    fg: '#ffffff',
    accentDark: '#f5f5f7',
    strongDark: '#e5e5ea',
    fgDark: '#1d1d1f',
    softLight: 'rgba(29, 29, 31, 0.08)',
    softDark: 'rgba(255, 255, 255, 0.12)',
    swatch: '#3a3a3c',
  },
  {
    id: 'blue',
    name: 'Slate Blue',
    accent: '#2c5b85',
    strong: '#224768',
    fg: '#ffffff',
    accentDark: '#8ab4d8',
    strongDark: '#a3c6e4',
    fgDark: '#101b24',
    softLight: 'rgba(44, 91, 133, 0.10)',
    softDark: 'rgba(138, 180, 216, 0.16)',
    swatch: '#3d6e99',
  },
  {
    id: 'sage',
    name: 'Sage',
    accent: '#356352',
    strong: '#294d40',
    fg: '#ffffff',
    accentDark: '#8bb8a6',
    strongDark: '#a3c9ba',
    fgDark: '#0f1f19',
    softLight: 'rgba(53, 99, 82, 0.10)',
    softDark: 'rgba(139, 184, 166, 0.16)',
    swatch: '#437864',
  },
  {
    id: 'teal',
    name: 'Harbor',
    accent: '#2a626b',
    strong: '#204c53',
    fg: '#ffffff',
    accentDark: '#80b6bf',
    strongDark: '#9bc7ce',
    fgDark: '#0d1d20',
    softLight: 'rgba(42, 98, 107, 0.10)',
    softDark: 'rgba(128, 182, 191, 0.16)',
    swatch: '#357882',
  },
  {
    id: 'indigo',
    name: 'Dusk',
    accent: '#484f78',
    strong: '#383e5e',
    fg: '#ffffff',
    accentDark: '#9aa2cf',
    strongDark: '#b2b8dc',
    fgDark: '#131524',
    softLight: 'rgba(72, 79, 120, 0.10)',
    softDark: 'rgba(154, 162, 207, 0.16)',
    swatch: '#5a6191',
  },
  {
    id: 'plum',
    name: 'Plum',
    accent: '#6b4968',
    strong: '#543952',
    fg: '#ffffff',
    accentDark: '#c09cbd',
    strongDark: '#d1b3ce',
    fgDark: '#1f131e',
    softLight: 'rgba(107, 73, 104, 0.10)',
    softDark: 'rgba(192, 156, 189, 0.16)',
    swatch: '#7d577a',
  },
  {
    id: 'clay',
    name: 'Clay',
    accent: '#854d3b',
    strong: '#693c2e',
    fg: '#ffffff',
    accentDark: '#d19885',
    strongDark: '#deaf9f',
    fgDark: '#23130e',
    softLight: 'rgba(133, 77, 59, 0.10)',
    softDark: 'rgba(209, 152, 133, 0.16)',
    swatch: '#9c5d48',
  },
  {
    id: 'bronze',
    name: 'Bronze',
    accent: '#6e593d',
    strong: '#56452f',
    fg: '#ffffff',
    accentDark: '#c6af8d',
    strongDark: '#d5c2a6',
    fgDark: '#1f1810',
    softLight: 'rgba(110, 89, 61, 0.10)',
    softDark: 'rgba(198, 175, 141, 0.16)',
    swatch: '#856c4b',
  },
];

// Graceful migration from legacy saturated preset IDs
const LEGACY_PRESET_MAP: Record<string, string> = {
  emerald: 'sage',
  violet: 'indigo',
  coral: 'clay',
  rose: 'plum',
  cyan: 'teal',
  gold: 'bronze',
  magenta: 'plum',
  slate: 'graphite',
};

export function getAccentTheme(id?: string): AccentThemePreset {
  if (!id) return ACCENT_THEMES[0];
  const mappedId = LEGACY_PRESET_MAP[id] || id;
  return ACCENT_THEMES.find((t) => t.id === mappedId) || ACCENT_THEMES[0];
}
