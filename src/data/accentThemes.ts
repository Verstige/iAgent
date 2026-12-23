export interface AccentThemePreset {
  id: string;
  name: string;
  accent: string;
  strong: string;
  btnTop: string;
  btnBottom: string;
  softDark: string;
  softLight: string;
  glow: string;
  orb1: string;
  orb2: string;
}

export const ACCENT_THEMES: AccentThemePreset[] = [
  {
    id: 'blue',
    name: 'Electric Blue',
    accent: '#0a84ff',
    strong: '#0071e3',
    btnTop: '#2694ff',
    btnBottom: '#0066eb',
    softDark: 'rgba(10, 132, 255, 0.18)',
    softLight: 'rgba(0, 122, 255, 0.13)',
    glow: 'rgba(10, 132, 255, 0.30)',
    orb1: 'rgba(10, 132, 255, 0.18)',
    orb2: 'rgba(0, 102, 255, 0.12)',
  },
  {
    id: 'emerald',
    name: 'Emerald Mint',
    accent: '#10b981',
    strong: '#059669',
    btnTop: '#34d399',
    btnBottom: '#059669',
    softDark: 'rgba(16, 185, 129, 0.18)',
    softLight: 'rgba(5, 150, 105, 0.13)',
    glow: 'rgba(16, 185, 129, 0.30)',
    orb1: 'rgba(16, 185, 129, 0.18)',
    orb2: 'rgba(5, 150, 105, 0.12)',
  },
  {
    id: 'violet',
    name: 'Royal Violet',
    accent: '#8b5cf6',
    strong: '#7c3aed',
    btnTop: '#a78bfa',
    btnBottom: '#6d28d9',
    softDark: 'rgba(139, 92, 246, 0.20)',
    softLight: 'rgba(124, 58, 237, 0.13)',
    glow: 'rgba(139, 92, 246, 0.32)',
    orb1: 'rgba(139, 92, 246, 0.18)',
    orb2: 'rgba(109, 40, 217, 0.12)',
  },
  {
    id: 'coral',
    name: 'Sunset Coral',
    accent: '#f97316',
    strong: '#ea580c',
    btnTop: '#fb923c',
    btnBottom: '#ea580c',
    softDark: 'rgba(249, 115, 22, 0.20)',
    softLight: 'rgba(234, 88, 12, 0.13)',
    glow: 'rgba(249, 115, 22, 0.30)',
    orb1: 'rgba(249, 115, 22, 0.17)',
    orb2: 'rgba(234, 88, 12, 0.11)',
  },
  {
    id: 'rose',
    name: 'Crimson Rose',
    accent: '#f43f5e',
    strong: '#e11d48',
    btnTop: '#fb7185',
    btnBottom: '#e11d48',
    softDark: 'rgba(244, 63, 94, 0.20)',
    softLight: 'rgba(225, 29, 72, 0.13)',
    glow: 'rgba(244, 63, 94, 0.32)',
    orb1: 'rgba(244, 63, 94, 0.18)',
    orb2: 'rgba(190, 18, 60, 0.12)',
  },
  {
    id: 'cyan',
    name: 'Cyber Cyan',
    accent: '#06b6d4',
    strong: '#0891b2',
    btnTop: '#22d3ee',
    btnBottom: '#0891b2',
    softDark: 'rgba(6, 182, 212, 0.19)',
    softLight: 'rgba(8, 145, 178, 0.13)',
    glow: 'rgba(6, 182, 212, 0.30)',
    orb1: 'rgba(6, 182, 212, 0.18)',
    orb2: 'rgba(8, 145, 178, 0.12)',
  },
  {
    id: 'gold',
    name: 'Champagne Gold',
    accent: '#eab308',
    strong: '#ca8a04',
    btnTop: '#facc15',
    btnBottom: '#ca8a04',
    softDark: 'rgba(234, 179, 8, 0.20)',
    softLight: 'rgba(202, 138, 4, 0.13)',
    glow: 'rgba(234, 179, 8, 0.28)',
    orb1: 'rgba(234, 179, 8, 0.15)',
    orb2: 'rgba(161, 98, 7, 0.10)',
  },
  {
    id: 'indigo',
    name: 'Indigo Glow',
    accent: '#6366f1',
    strong: '#4f46e5',
    btnTop: '#818cf8',
    btnBottom: '#4f46e5',
    softDark: 'rgba(99, 102, 241, 0.20)',
    softLight: 'rgba(79, 70, 229, 0.13)',
    glow: 'rgba(99, 102, 241, 0.32)',
    orb1: 'rgba(99, 102, 241, 0.18)',
    orb2: 'rgba(67, 56, 202, 0.12)',
  },
  {
    id: 'magenta',
    name: 'Hot Magenta',
    accent: '#ec4899',
    strong: '#db2777',
    btnTop: '#f472b6',
    btnBottom: '#db2777',
    softDark: 'rgba(236, 72, 153, 0.20)',
    softLight: 'rgba(219, 39, 119, 0.13)',
    glow: 'rgba(236, 72, 153, 0.32)',
    orb1: 'rgba(236, 72, 153, 0.18)',
    orb2: 'rgba(190, 24, 93, 0.12)',
  },
  {
    id: 'slate',
    name: 'Silver Titanium',
    accent: '#94a3b8',
    strong: '#475569',
    btnTop: '#64748b',
    btnBottom: '#334155',
    softDark: 'rgba(148, 163, 184, 0.20)',
    softLight: 'rgba(71, 85, 105, 0.13)',
    glow: 'rgba(148, 163, 184, 0.26)',
    orb1: 'rgba(148, 163, 184, 0.14)',
    orb2: 'rgba(100, 116, 139, 0.10)',
  },
];

export function getAccentTheme(id?: string): AccentThemePreset {
  return ACCENT_THEMES.find((t) => t.id === id) || ACCENT_THEMES[0];
}
