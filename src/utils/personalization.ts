export type AccentPaletteId =
  | 'blue'
  | 'pink'
  | 'instagram'
  | 'violet'
  | 'emerald'
  | 'amber'
  | 'coral'
  | 'cyan';

export interface AccentPalette {
  id: AccentPaletteId;
  label: string;
  swatch: string;
  accent: string;
  hover: string;
  soft: string;
  softDark: string;
  textDark: string;
  gradient: string;
}

export const ACCENT_PALETTES: AccentPalette[] = [
  {
    id: 'blue',
    label: 'Ikirezi Blue',
    swatch: 'linear-gradient(135deg, #0066FF, #38BDF8)',
    accent: '#0066FF',
    hover: '#1D4ED8',
    soft: '#EFF6FF',
    softDark: 'rgba(23, 37, 84, 0.55)',
    textDark: '#60A5FA',
    gradient: 'linear-gradient(135deg, #0066FF 0%, #38BDF8 55%, #1D4ED8 100%)',
  },
  {
    id: 'pink',
    label: 'Rose Pink',
    swatch: 'linear-gradient(135deg, #EC4899, #F472B6)',
    accent: '#EC4899',
    hover: '#DB2777',
    soft: '#FDF2F8',
    softDark: 'rgba(131, 24, 67, 0.45)',
    textDark: '#F472B6',
    gradient: 'linear-gradient(135deg, #EC4899 0%, #F472B6 55%, #BE185D 100%)',
  },
  {
    id: 'instagram',
    label: 'IG Sunset',
    swatch: 'linear-gradient(135deg, #F58529 0%, #DD2A7B 50%, #8134AF 100%)',
    accent: '#DD2A7B',
    hover: '#C11E68',
    soft: '#FFF1F5',
    softDark: 'rgba(112, 26, 75, 0.48)',
    textDark: '#F472B6',
    gradient: 'linear-gradient(135deg, #F58529 0%, #DD2A7B 50%, #8134AF 100%)',
  },
  {
    id: 'violet',
    label: 'Royal Violet',
    swatch: 'linear-gradient(135deg, #7C3AED, #A78BFA)',
    accent: '#7C3AED',
    hover: '#6D28D9',
    soft: '#F5F3FF',
    softDark: 'rgba(76, 29, 149, 0.48)',
    textDark: '#A78BFA',
    gradient: 'linear-gradient(135deg, #7C3AED 0%, #A78BFA 60%, #5B21B6 100%)',
  },
  {
    id: 'emerald',
    label: 'Emerald',
    swatch: 'linear-gradient(135deg, #10B981, #34D399)',
    accent: '#10B981',
    hover: '#059669',
    soft: '#ECFDF5',
    softDark: 'rgba(6, 78, 59, 0.5)',
    textDark: '#34D399',
    gradient: 'linear-gradient(135deg, #10B981 0%, #34D399 60%, #047857 100%)',
  },
  {
    id: 'amber',
    label: 'Golden Glow',
    swatch: 'linear-gradient(135deg, #F59E0B, #FBBF24)',
    accent: '#D97706',
    hover: '#B45309',
    soft: '#FFFBEB',
    softDark: 'rgba(120, 53, 15, 0.48)',
    textDark: '#FBBF24',
    gradient: 'linear-gradient(135deg, #F59E0B 0%, #FBBF24 55%, #EA580C 100%)',
  },
  {
    id: 'coral',
    label: 'Coral Peach',
    swatch: 'linear-gradient(135deg, #F97316, #FB7185)',
    accent: '#F97316',
    hover: '#EA580C',
    soft: '#FFF7ED',
    softDark: 'rgba(124, 45, 18, 0.48)',
    textDark: '#FB923C',
    gradient: 'linear-gradient(135deg, #F97316 0%, #FB7185 100%)',
  },
  {
    id: 'cyan',
    label: 'Ocean Cyan',
    swatch: 'linear-gradient(135deg, #06B6D4, #38BDF8)',
    accent: '#0891B2',
    hover: '#0E7490',
    soft: '#ECFEFF',
    softDark: 'rgba(22, 78, 99, 0.5)',
    textDark: '#22D3EE',
    gradient: 'linear-gradient(135deg, #06B6D4 0%, #38BDF8 60%, #0284C7 100%)',
  },
];

export type CornerStyle = 'crisp' | 'rounded' | 'soft';
export type TextScale = 'compact' | 'default' | 'large';

export interface PersonalizationPrefs {
  palette: AccentPaletteId;
  corners: CornerStyle;
  textScale: TextScale;
}

const STORAGE_KEY = 'ikirezi_personalization_v1';

export const DEFAULT_PERSONALIZATION: PersonalizationPrefs = {
  palette: 'blue',
  corners: 'rounded',
  textScale: 'default',
};

export function loadPersonalization(): PersonalizationPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PERSONALIZATION;
    const parsed = JSON.parse(raw) as Partial<PersonalizationPrefs>;
    const validPalette = ACCENT_PALETTES.some((p) => p.id === parsed.palette)
      ? (parsed.palette as AccentPaletteId)
      : 'blue';
    const validCorners =
      parsed.corners === 'crisp' || parsed.corners === 'soft' || parsed.corners === 'rounded'
        ? parsed.corners
        : 'rounded';
    const validScale =
      parsed.textScale === 'compact' || parsed.textScale === 'large' || parsed.textScale === 'default'
        ? parsed.textScale
        : 'default';
    return { palette: validPalette, corners: validCorners, textScale: validScale };
  } catch {
    return DEFAULT_PERSONALIZATION;
  }
}

export function savePersonalization(prefs: PersonalizationPrefs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Applies accent theme variables cleanly without touching Light/Dark mode (html.dark).
 */
export function applyPersonalization(prefs: PersonalizationPrefs) {
  const palette = ACCENT_PALETTES.find((p) => p.id === prefs.palette) || ACCENT_PALETTES[0];
  const root = document.documentElement;
  root.style.setProperty('--app-accent', palette.accent);
  root.style.setProperty('--app-accent-hover', palette.hover);
  root.style.setProperty('--app-accent-soft', palette.soft);
  root.style.setProperty('--app-accent-soft-dark', palette.softDark);
  root.style.setProperty('--app-accent-text-dark', palette.textDark);
  root.style.setProperty('--app-accent-grad', palette.gradient);

  root.dataset.accent = palette.id;
  root.dataset.corners = prefs.corners;

  const fontSize =
    prefs.textScale === 'compact' ? '15px' : prefs.textScale === 'large' ? '17px' : '16px';
  root.style.fontSize = fontSize;

  // Keep mobile browser status bar color matched smoothly
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', palette.accent);
  }
}
