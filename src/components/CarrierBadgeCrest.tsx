type CrestShape =
  | 'shield'
  | 'hex'
  | 'pyramid'
  | 'arch'
  | 'octagon'
  | 'crest'
  | 'oval'
  | 'diamond'
  | 'teardrop'
  | 'chevron'
  | 'pillar'
  | 'kite'
  | 'prism';

interface BadgeStyle {
  shape: CrestShape;
  rimLight: string;
  rimDark: string;
  enamel: string;
  accent: string;
  glyph: string;
  shortLabel: string;
}

const BADGE_STYLES: Record<string, BadgeStyle> = {
  americo: {
    shape: 'shield',
    rimLight: '#fdba74',
    rimDark: '#9a3412',
    enamel: '#1f1008',
    accent: '#fb923c',
    glyph: 'A',
    shortLabel: 'Americo',
  },
  mutual_of_omaha: {
    shape: 'hex',
    rimLight: '#5eead4',
    rimDark: '#115e59',
    enamel: '#071b19',
    accent: '#2dd4bf',
    glyph: 'MO',
    shortLabel: 'Omaha',
  },
  transamerica: {
    shape: 'pyramid',
    rimLight: '#fda4af',
    rimDark: '#9f1239',
    enamel: '#1e0810',
    accent: '#fb7185',
    glyph: 'T',
    shortLabel: 'Transam.',
  },
  corebridge: {
    shape: 'arch',
    rimLight: '#93c5fd',
    rimDark: '#1e40af',
    enamel: '#081224',
    accent: '#60a5fa',
    glyph: 'CB',
    shortLabel: 'Corebridge',
  },
  american_amicable: {
    shape: 'octagon',
    rimLight: '#7dd3fc',
    rimDark: '#075985',
    enamel: '#071622',
    accent: '#38bdf8',
    glyph: 'AA',
    shortLabel: 'Am. Amic.',
  },
  national_life: {
    shape: 'crest',
    rimLight: '#86efac',
    rimDark: '#166534',
    enamel: '#071b10',
    accent: '#4ade80',
    glyph: 'NL',
    shortLabel: 'Nat. Life',
  },
  aetna: {
    shape: 'oval',
    rimLight: '#d8b4fe',
    rimDark: '#6b21a8',
    enamel: '#160922',
    accent: '#c084fc',
    glyph: 'AE',
    shortLabel: 'Aetna',
  },
  f_and_g: {
    shape: 'diamond',
    rimLight: '#fde68a',
    rimDark: '#92400e',
    enamel: '#1c1506',
    accent: '#fbbf24',
    glyph: 'FG',
    shortLabel: 'F&G',
  },
  fg: {
    shape: 'diamond',
    rimLight: '#fde68a',
    rimDark: '#92400e',
    enamel: '#1c1506',
    accent: '#fbbf24',
    glyph: 'FG',
    shortLabel: 'F&G',
  },
  ethos: {
    shape: 'teardrop',
    rimLight: '#67e8f9',
    rimDark: '#155e75',
    enamel: '#07191f',
    accent: '#22d3ee',
    glyph: 'E',
    shortLabel: 'Ethos',
  },
  ladder: {
    shape: 'chevron',
    rimLight: '#6ee7b7',
    rimDark: '#065f46',
    enamel: '#071b14',
    accent: '#34d399',
    glyph: 'L',
    shortLabel: 'Ladder',
  },
  athene: {
    shape: 'pillar',
    rimLight: '#a5b4fc',
    rimDark: '#3730a3',
    enamel: '#0d0f24',
    accent: '#818cf8',
    glyph: 'AT',
    shortLabel: 'Athene',
  },
  chubb: {
    shape: 'kite',
    rimLight: '#e2e8f0',
    rimDark: '#475569',
    enamel: '#111318',
    accent: '#cbd5e1',
    glyph: 'CH',
    shortLabel: 'Chubb',
  },
  instabrain: {
    shape: 'prism',
    rimLight: '#c4b5fd',
    rimDark: '#5b21b6',
    enamel: '#140c24',
    accent: '#a78bfa',
    glyph: 'IB',
    shortLabel: 'Instabrain',
  },
};

export function getCarrierShortLabel(key: string, name: string): string {
  if (BADGE_STYLES[key]?.shortLabel) return BADGE_STYLES[key].shortLabel;
  return name.split(/\s+/)[0] || name;
}

export function getCarrierBadgeAccent(key: string, fallback = '#10b981'): string {
  return BADGE_STYLES[key]?.accent || fallback;
}

function shapePath(shape: CrestShape): string {
  switch (shape) {
    case 'shield':
      return 'M24 3 L41 9.5 V23.5 C41 34 33.5 41.2 24 45 C14.5 41.2 7 34 7 23.5 V9.5 Z';
    case 'hex':
      return 'M24 3 L42 13.5 V34.5 L24 45 L6 34.5 V13.5 Z';
    case 'pyramid':
      return 'M24 3 L43 38 L24 44 L5 38 Z';
    case 'arch':
      return 'M8 14 C8 7 15 3.5 24 3.5 C33 3.5 40 7 40 14 V33 C40 39 33 43.5 24 45 C15 43.5 8 39 8 33 Z';
    case 'octagon':
      return 'M15.5 4 H32.5 L44 15.5 V32.5 L32.5 44 H15.5 L4 32.5 V15.5 Z';
    case 'crest':
      return 'M24 3 L40 8 L37 32 L24 45 L11 32 L8 8 Z';
    case 'oval':
      return 'M24 3.5 C35 3.5 42.5 12 42.5 24 C42.5 36 35 44.5 24 44.5 C13 44.5 5.5 36 5.5 24 C5.5 12 13 3.5 24 3.5 Z';
    case 'diamond':
      return 'M24 2.5 L44.5 24 L24 45.5 L3.5 24 Z';
    case 'teardrop':
      return 'M24 3 C24 3 41 19 41 29.5 C41 38.5 33.4 45 24 45 C14.6 45 7 38.5 7 29.5 C7 19 24 3 24 3 Z';
    case 'chevron':
      return 'M8 8 L24 3 L40 8 V30 L24 45 L8 30 Z';
    case 'pillar':
      return 'M11 5 H37 L41 12 V36 L24 45 L7 36 V12 Z';
    case 'kite':
      return 'M24 2.5 L42 18 L24 45.5 L6 18 Z';
    case 'prism':
      return 'M24 2.5 L43 16 L36 41 H12 L5 16 Z';
  }
}

function innerEmblem(key: string, shape: CrestShape, color: string, locked: boolean) {
  const stroke = locked ? 'rgba(255,255,255,0.22)' : color;
  const fill = locked ? 'rgba(255,255,255,0.14)' : color;
  const op = locked ? 0.42 : 1;

  switch (key) {
    case 'americo':
      // Rising apex chevron + star point
      return (
        <g opacity={op}>
          <path d="M15 29 L24 14.5 L33 29" fill="none" stroke={stroke} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M18.5 29 L24 20 L29.5 29" fill="none" stroke={stroke} strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" opacity="0.65" />
          <circle cx="24" cy="31.5" r="1.6" fill={fill} />
        </g>
      );
    case 'mutual_of_omaha':
      // Twin horizon arches + crest dot
      return (
        <g opacity={op}>
          <path d="M14.5 28.5 C16.5 21 20 18 24 18 C28 18 31.5 21 33.5 28.5" fill="none" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" />
          <path d="M18 29.5 C19.5 24 21.5 22.5 24 22.5 C26.5 22.5 28.5 24 30 29.5" fill="none" stroke={stroke} strokeWidth="1.5" strokeLinecap="round" opacity="0.7" />
          <circle cx="24" cy="14.5" r="1.6" fill={fill} />
        </g>
      );
    case 'transamerica':
      // Architectural pyramid spire
      return (
        <g opacity={op}>
          <path d="M24 12 L32.5 33 H15.5 Z" fill="none" stroke={stroke} strokeWidth="1.9" strokeLinejoin="round" />
          <line x1="24" y1="12" x2="24" y2="33" stroke={stroke} strokeWidth="1.2" opacity="0.65" />
          <line x1="19" y1="26" x2="29" y2="26" stroke={stroke} strokeWidth="1.2" opacity="0.7" />
        </g>
      );
    case 'corebridge':
      // Twin bridge arch + peak
      return (
        <g opacity={op}>
          <path d="M14 29 C16 20 32 20 34 29" fill="none" stroke={stroke} strokeWidth="2.1" strokeLinecap="round" />
          <line x1="12" y1="29" x2="36" y2="29" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" opacity="0.75" />
          <path d="M19 20.5 L24 14 L29 20.5" fill="none" stroke={stroke} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" opacity="0.75" />
        </g>
      );
    case 'american_amicable':
      // 8-point compass star
      return (
        <g opacity={op}>
          <path d="M24 13 L26.6 21.4 L35 24 L26.6 26.6 L24 35 L21.4 26.6 L13 24 L21.4 21.4 Z" fill="none" stroke={stroke} strokeWidth="1.8" strokeLinejoin="round" />
          <circle cx="24" cy="24" r="2" fill={fill} />
        </g>
      );
    case 'national_life':
      // Twin alpine peaks / evergreen crest
      return (
        <g opacity={op}>
          <path d="M14.5 30 L21.5 17 L26 24 L29.5 19 L33.5 30 Z" fill="none" stroke={stroke} strokeWidth="1.8" strokeLinejoin="round" />
          <line x1="13" y1="30" x2="35" y2="30" stroke={stroke} strokeWidth="1.5" strokeLinecap="round" opacity="0.7" />
        </g>
      );
    case 'aetna':
      // Sculpted concentric ribbon arc
      return (
        <g opacity={op}>
          <circle cx="24" cy="24" r="8.5" fill="none" stroke={stroke} strokeWidth="1.8" />
          <path d="M16.5 27.5 C20 22 28 22 31.5 27.5" fill="none" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" opacity="0.8" />
          <circle cx="24" cy="19.5" r="1.7" fill={fill} />
        </g>
      );
    case 'f_and_g':
    case 'fg':
      // Faceted gem diamond
      return (
        <g opacity={op}>
          <path d="M24 13 L33 24 L24 35 L15 24 Z" fill="none" stroke={stroke} strokeWidth="1.8" strokeLinejoin="round" />
          <line x1="15" y1="24" x2="33" y2="24" stroke={stroke} strokeWidth="1.2" opacity="0.65" />
          <line x1="24" y1="13" x2="24" y2="35" stroke={stroke} strokeWidth="1.2" opacity="0.65" />
        </g>
      );
    case 'ethos':
      // Clean botanical leaf / spine vein
      return (
        <g opacity={op}>
          <path d="M24 15 C29 19 31.5 24 30 29 C28.5 32.5 24 34 24 34 C24 34 19.5 32.5 18 29 C16.5 24 19 19 24 15 Z" fill="none" stroke={stroke} strokeWidth="1.8" strokeLinejoin="round" />
          <line x1="24" y1="19" x2="24" y2="33.5" stroke={stroke} strokeWidth="1.4" strokeLinecap="round" opacity="0.75" />
        </g>
      );
    case 'ladder':
      // Ascending triple bars
      return (
        <g opacity={op}>
          <line x1="17" y1="30" x2="31" y2="30" stroke={stroke} strokeWidth="2.1" strokeLinecap="round" />
          <line x1="19" y1="24" x2="29" y2="24" stroke={stroke} strokeWidth="2.1" strokeLinecap="round" />
          <line x1="21" y1="18" x2="27" y2="18" stroke={stroke} strokeWidth="2.1" strokeLinecap="round" />
        </g>
      );
    case 'athene':
      // Classical architectural column / pediment
      return (
        <g opacity={op}>
          <path d="M15 17.5 L24 13 L33 17.5" fill="none" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <line x1="19.5" y1="19.5" x2="19.5" y2="29" stroke={stroke} strokeWidth="1.7" strokeLinecap="round" />
          <line x1="24" y1="19.5" x2="24" y2="29" stroke={stroke} strokeWidth="1.7" strokeLinecap="round" opacity="0.8" />
          <line x1="28.5" y1="19.5" x2="28.5" y2="29" stroke={stroke} strokeWidth="1.7" strokeLinecap="round" />
          <line x1="15.5" y1="30.5" x2="32.5" y2="30.5" stroke={stroke} strokeWidth="1.7" strokeLinecap="round" />
        </g>
      );
    case 'chubb':
      // Faceted kite cross-cut
      return (
        <g opacity={op}>
          <path d="M24 12 L32 21 L24 33 L16 21 Z" fill="none" stroke={stroke} strokeWidth="1.8" strokeLinejoin="round" />
          <circle cx="24" cy="21" r="2.2" fill={fill} />
        </g>
      );
    case 'instabrain':
      // Geometric prism facet web (connected triad)
      return (
        <g opacity={op}>
          <path d="M24 14 L33 28 H15 Z" fill="none" stroke={stroke} strokeWidth="1.7" strokeLinejoin="round" />
          <circle cx="24" cy="14" r="2" fill={fill} />
          <circle cx="15" cy="28" r="2" fill={fill} />
          <circle cx="33" cy="28" r="2" fill={fill} />
          <circle cx="24" cy="23.5" r="1.5" fill={fill} opacity="0.8" />
        </g>
      );
    default: {
      // Fallback: clean inner concentric faceted shape — zero letters!
      return (
        <g opacity={op}>
          <path
            d={shapePath(shape)}
            fill="none"
            stroke={stroke}
            strokeWidth="2.4"
            transform="translate(24 24) scale(0.46) translate(-24 -24)"
            strokeLinejoin="round"
          />
          <circle cx="24" cy="24" r="2.1" fill={fill} />
        </g>
      );
    }
  }
}

export function CarrierBadgeCrest({
  carrierKey,
  name,
  size = 48,
  locked = false,
  selected = false,
}: {
  carrierKey: string;
  name: string;
  size?: number;
  locked?: boolean;
  selected?: boolean;
}) {
  const style: BadgeStyle = BADGE_STYLES[carrierKey] || {
    shape: 'shield',
    rimLight: '#d4d4d8',
    rimDark: '#52525b',
    enamel: '#111114',
    accent: '#e4e4e7',
    glyph: name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 2).toUpperCase() || 'CA',
    shortLabel: name,
  };

  const uid = `${carrierKey}-${locked ? 'l' : 'a'}-${size}`;
  const path = shapePath(style.shape);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
      className="block overflow-visible"
    >
      <defs>
        <linearGradient id={`rim-${uid}`} x1="8" y1="3" x2="40" y2="45" gradientUnits="userSpaceOnUse">
          {locked ? (
            <>
              <stop offset="0%" stopColor="#3f3f46" stopOpacity="0.65" />
              <stop offset="50%" stopColor="#27272a" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#18181b" stopOpacity="0.6" />
            </>
          ) : (
            <>
              <stop offset="0%" stopColor={style.rimLight} />
              <stop offset="48%" stopColor={style.accent} />
              <stop offset="100%" stopColor={style.rimDark} />
            </>
          )}
        </linearGradient>
        <radialGradient id={`enamel-${uid}`} cx="34%" cy="24%" r="74%">
          {locked ? (
            <>
              <stop offset="0%" stopColor="#1a1a1f" stopOpacity="0.7" />
              <stop offset="100%" stopColor="#09090b" stopOpacity="0.88" />
            </>
          ) : (
            <>
              <stop offset="0%" stopColor={style.accent} stopOpacity="0.26" />
              <stop offset="48%" stopColor={style.enamel} />
              <stop offset="100%" stopColor="#050507" />
            </>
          )}
        </radialGradient>
        <linearGradient id={`sheen-${uid}`} x1="10" y1="4" x2="32" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity={locked ? 0.05 : 0.34} />
          <stop offset="52%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Active selection aura */}
      {selected && !locked ? (
        <path
          d={path}
          fill="none"
          stroke={style.rimLight}
          strokeWidth="4.5"
          opacity="0.42"
          style={{ filter: `drop-shadow(0 0 8px ${style.accent})` }}
        />
      ) : null}

      {/* Metallic outer rim + deep enamel core */}
      <path
        d={path}
        fill={`url(#enamel-${uid})`}
        stroke={`url(#rim-${uid})`}
        strokeWidth={locked ? '1.6' : '2.7'}
        strokeLinejoin="round"
        style={
          !locked
            ? {
                filter: selected
                  ? `drop-shadow(0 4px 14px ${style.accent}70)`
                  : `drop-shadow(0 3px 8px rgba(0,0,0,0.65))`,
              }
            : undefined
        }
      />

      {/* Specular satin highlight bevel */}
      <path
        d={path}
        fill={`url(#sheen-${uid})`}
        transform="translate(24 24) scale(0.84) translate(-24 -24)"
      />

      {/* Inner hairline engraved border */}
      <path
        d={path}
        fill="none"
        stroke={locked ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.18)'}
        strokeWidth="0.9"
        transform="translate(24 24) scale(0.82) translate(-24 -24)"
      />

      {/* Bespoke carrier mark */}
      {innerEmblem(carrierKey, style.shape, style.rimLight, locked)}
    </svg>
  );
}
