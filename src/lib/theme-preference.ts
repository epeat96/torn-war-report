export type BroadsheetTheme = 'torn-noir' | 'torn-newsprint';

export const DEFAULT_THEME: BroadsheetTheme = 'torn-noir';
export const THEME_STORAGE_KEY = 'torn-pages:theme';
export const THEME_CHANGE_EVENT = 'torn-pages:theme-change';

export interface ThemePalette {
  readonly colorScheme: 'dark' | 'light';
  readonly label: string;
  readonly base100: string;
  readonly base200: string;
  readonly base300: string;
  readonly mastheadBg: string;
  readonly baseContent: string;
  readonly textMuted: string;
  readonly separator: string;
  readonly border: string;
  readonly focus: string;
  readonly primary: string;
  readonly primaryContent: string;
  readonly secondary: string;
  readonly secondaryContent: string;
  readonly accent: string;
  readonly accentContent: string;
  readonly error: string;
  readonly errorContent: string;
  readonly success: string;
  readonly successContent: string;
  readonly warning: string;
  readonly warningContent: string;
  readonly info: string;
  readonly infoContent: string;
}

export const THEME_PALETTES: Record<BroadsheetTheme, ThemePalette> = {
  'torn-noir': {
    colorScheme: 'dark',
    label: 'Noir',
    base100: '#171716',
    base200: '#0E0E0D',
    base300: '#22211F',
    mastheadBg: '#171716',
    baseContent: '#F0ECE1',
    textMuted: '#A8A398',
    separator: '#34322E',
    border: '#6B665D',
    focus: '#F0ECE1',
    primary: '#F0ECE1',
    primaryContent: '#111110',
    secondary: '#C9C3B7',
    secondaryContent: '#111110',
    accent: '#D9534F',
    accentContent: '#0E0E0D',
    error: '#E0635E',
    errorContent: '#0E0E0D',
    success: '#7EB88A',
    successContent: '#0E0E0D',
    warning: '#D4A259',
    warningContent: '#0E0E0D',
    info: '#B8B3A8',
    infoContent: '#0E0E0D',
  },
  'torn-newsprint': {
    colorScheme: 'light',
    label: 'Newsprint',
    base100: '#F5F0E4',
    base200: '#E2DACB',
    base300: '#EAE2D2',
    mastheadBg: '#F5F0E4',
    baseContent: '#161513',
    textMuted: '#545049',
    separator: '#C2B9A7',
    border: '#23211E',
    focus: '#161513',
    primary: '#1C1B18',
    primaryContent: '#F5F0E4',
    secondary: '#46433D',
    secondaryContent: '#F5F0E4',
    accent: '#9E2222',
    accentContent: '#F5F0E4',
    error: '#9E2222',
    errorContent: '#F5F0E4',
    success: '#265C3B',
    successContent: '#F5F0E4',
    warning: '#7D4E12',
    warningContent: '#F5F0E4',
    info: '#4A4740',
    infoContent: '#F5F0E4',
  },
};

export interface ThemeDocumentLike {
  documentElement: {
    setAttribute(name: string, value: string): void;
    style?: {
      colorScheme?: string;
    };
  };
}

export function isBroadsheetTheme(value: unknown): value is BroadsheetTheme {
  return value === 'torn-noir' || value === 'torn-newsprint';
}

function getDefaultStorage(): Storage | null {
  try {
    return typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : null;
  } catch {
    return null;
  }
}

export function resolveInitialTheme(
  storage?: Pick<Storage, 'getItem'> | null,
): BroadsheetTheme {
  const targetStorage = storage === undefined ? getDefaultStorage() : storage;
  if (!targetStorage) return DEFAULT_THEME;
  try {
    const saved = targetStorage.getItem(THEME_STORAGE_KEY);
    return isBroadsheetTheme(saved) ? saved : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

export function saveThemePreference(
  theme: BroadsheetTheme,
  storage?: Pick<Storage, 'setItem'> | null,
  allowPersist = true,
): boolean {
  if (!allowPersist) return false;
  const targetStorage = storage === undefined ? getDefaultStorage() : storage;
  if (!targetStorage) return false;
  try {
    targetStorage.setItem(THEME_STORAGE_KEY, theme);
    return true;
  } catch {
    return false;
  }
}

export function applyTheme(
  theme: BroadsheetTheme,
  doc?: ThemeDocumentLike | null,
): BroadsheetTheme {
  const targetDoc =
    doc === undefined
      ? typeof globalThis.document !== 'undefined'
        ? globalThis.document
        : null
      : doc;

  if (targetDoc?.documentElement) {
    targetDoc.documentElement.setAttribute('data-theme', theme);
    if (targetDoc.documentElement.style) {
      targetDoc.documentElement.style.colorScheme = THEME_PALETTES[theme].colorScheme;
    }
  }

  if (
    typeof globalThis.CustomEvent === 'function' &&
    typeof globalThis.dispatchEvent === 'function'
  ) {
    globalThis.dispatchEvent(
      new globalThis.CustomEvent(THEME_CHANGE_EVENT, { detail: { theme } }),
    );
  }

  return theme;
}

export function toggleTheme(current: BroadsheetTheme): BroadsheetTheme {
  return current === 'torn-noir' ? 'torn-newsprint' : 'torn-noir';
}
