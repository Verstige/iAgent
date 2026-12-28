import type { AppearanceMode, ThemeId } from '../types';

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  subtitle: string;
  description: string;
  isDark: boolean;
  themeColor: string;
  statusBarStyle: 'black-translucent' | 'default';
}

export const THEME_ORDER: readonly ThemeId[] = ['standard', 'black', 'white'] as const;

export const THEME_OPTIONS: readonly ThemeMeta[] = [
  {
    id: 'standard',
    name: 'Standard',
    subtitle: 'Gray glass',
    description: 'Layered Apple-gray Liquid Glass',
    isDark: true,
    themeColor: '#000000',
    statusBarStyle: 'black-translucent',
  },
  {
    id: 'black',
    name: 'Black',
    subtitle: 'Pure OLED',
    description: 'True #000000 black with crisp hairline glass',
    isDark: true,
    themeColor: '#000000',
    statusBarStyle: 'black-translucent',
  },
  {
    id: 'white',
    name: 'White',
    subtitle: 'Pure light',
    description: 'Crisp luminous white Liquid Glass',
    isDark: false,
    themeColor: '#ffffff',
    statusBarStyle: 'default',
  },
] as const;

const THEME_META_MAP: Record<ThemeId, ThemeMeta> = {
  standard: THEME_OPTIONS[0],
  black: THEME_OPTIONS[1],
  white: THEME_OPTIONS[2],
};

export function normalizeAppearance(value?: unknown): AppearanceMode {
  if (value === 'standard' || value === 'black' || value === 'white' || value === 'system') {
    return value;
  }
  if (value === 'dark') return 'standard';
  if (value === 'light') return 'white';
  return 'system';
}

export function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function resolveTheme(
  mode: AppearanceMode | string | undefined,
  systemDark?: boolean
): ThemeId {
  const normalized = normalizeAppearance(mode);
  if (normalized === 'standard' || normalized === 'black' || normalized === 'white') {
    return normalized;
  }
  const prefersDark = systemDark ?? getSystemPrefersDark();
  return prefersDark ? 'standard' : 'white';
}

export function resolveAppearance(
  mode: AppearanceMode | string | undefined,
  systemDark?: boolean
): 'light' | 'dark' {
  return resolveTheme(mode, systemDark) === 'white' ? 'light' : 'dark';
}

export function isDarkTheme(theme: ThemeId): boolean {
  return theme !== 'white';
}

export function getThemeMeta(theme: ThemeId): ThemeMeta {
  return THEME_META_MAP[theme];
}

export function getThemeLabel(
  mode: AppearanceMode | string | undefined,
  systemDark?: boolean
): string {
  return THEME_META_MAP[resolveTheme(mode, systemDark)].name;
}

export function cycleTheme(
  mode: AppearanceMode | string | undefined,
  systemDark?: boolean
): ThemeId {
  const current = resolveTheme(mode, systemDark);
  const idx = THEME_ORDER.indexOf(current);
  return THEME_ORDER[(idx + 1) % THEME_ORDER.length];
}

export function getThemeColor(theme: ThemeId): string {
  return THEME_META_MAP[theme].themeColor;
}

export function getStatusBarStyle(theme: ThemeId): 'black-translucent' | 'default' {
  return THEME_META_MAP[theme].statusBarStyle;
}

export function applyThemeToDocument(
  mode: AppearanceMode | string | undefined,
  systemDark?: boolean
): ThemeId {
  const normalized = normalizeAppearance(mode);
  const theme = resolveTheme(normalized, systemDark);
  const meta = getThemeMeta(theme);

  if (typeof document === 'undefined') return theme;

  const root = document.documentElement;
  root.classList.toggle('dark', meta.isDark);
  root.classList.toggle('theme-standard', theme === 'standard');
  root.classList.toggle('theme-black', theme === 'black');
  root.classList.toggle('theme-white', theme === 'white');
  root.dataset.theme = theme;
  root.dataset.themePreference = normalized;
  root.style.colorScheme = meta.isDark ? 'dark' : 'light';

  const themeMetas = document.querySelectorAll('meta[name="theme-color"]:not([media])');
  if (themeMetas.length > 0) {
    themeMetas.forEach((el) => el.setAttribute('content', meta.themeColor));
  } else {
    document
      .querySelectorAll('meta[name="theme-color"]')
      .forEach((el) => el.setAttribute('content', meta.themeColor));
  }

  const appleMeta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (appleMeta) {
    appleMeta.setAttribute('content', meta.statusBarStyle);
  }

  return theme;
}
