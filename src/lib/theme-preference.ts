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
    base100: '#17171B',
    base200: '#0E0E10',
    base300: '#222228',
    baseContent: '#EFECE4',
    textMuted: '#A8A399',
    separator: '#3A3A42',
    border: '#5C5953',
    focus: '#E2C278',
    primary: '#C9A45C',
    primaryContent: '#0E0E10',
    secondary: '#6EB5B8',
    secondaryContent: '#0E0E10',
    accent: '#E0524D',
    accentContent: '#0E0E10',
    error: '#E8645E',
    errorContent: '#0E0E10',
    success: '#5EB37A',
    successContent: '#0E0E10',
    warning: '#E5A93B',
    warningContent: '#0E0E10',
    info: '#6EB5B8',
    infoContent: '#0E0E10',
  },
  'torn-newsprint': {
    colorScheme: 'light',
    label: 'Newsprint',
    base100: '#FAF6EE',
    base200: '#F4EFE6',
    base300: '#EAE2D3',
    baseContent: '#141311',
    textMuted: '#575148',
    separator: '#C8BFA8',
    border: '#8E8575',
    focus: '#1F5F64',
    primary: '#8C6214',
    primaryContent: '#FAF6EE',
    secondary: '#21666B',
    secondaryContent: '#FAF6EE',
    accent: '#A61C1C',
    accentContent: '#FAF6EE',
    error: '#A61C1C',
    errorContent: '#FAF6EE',
    success: '#236B3E',
    successContent: '#FAF6EE',
    warning: '#8A5205',
    warningContent: '#FAF6EE',
    info: '#21666B',
    infoContent: '#FAF6EE',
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
