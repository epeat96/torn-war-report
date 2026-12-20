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
    base100: '#181615',
    base200: '#0D0C0C',
    base300: '#24211F',
    mastheadBg: '#211515',
    baseContent: '#F4EFE6',
    textMuted: '#B3AAA0',
    separator: '#3D3732',
    border: '#6E645B',
    focus: '#F4EFE6',
    primary: '#EC6256',
    primaryContent: '#0D0C0C',
    secondary: '#7AAEF8',
    secondaryContent: '#0D0C0C',
    accent: '#CF8EE0',
    accentContent: '#0D0C0C',
    error: '#F56D62',
    errorContent: '#0D0C0C',
    success: '#5CC788',
    successContent: '#0D0C0C',
    warning: '#EB9A4C',
    warningContent: '#0D0C0C',
    info: '#7AAEF8',
    infoContent: '#0D0C0C',
  },
  'torn-newsprint': {
    colorScheme: 'light',
    label: 'Newsprint',
    base100: '#F8F2E4',
    base200: '#DDD2BE',
    base300: '#ECE2CE',
    mastheadBg: '#EFE4CE',
    baseContent: '#161412',
    textMuted: '#544D44',
    separator: '#C4B69C',
    border: '#2C2722',
    focus: '#1D4B8A',
    primary: '#A31B1B',
    primaryContent: '#F8F2E4',
    secondary: '#1D4B8A',
    secondaryContent: '#F8F2E4',
    accent: '#6B2D82',
    accentContent: '#F8F2E4',
    error: '#B01D24',
    errorContent: '#F8F2E4',
    success: '#1A643B',
    successContent: '#F8F2E4',
    warning: '#8C4206',
    warningContent: '#F8F2E4',
    info: '#1D4B8A',
    infoContent: '#F8F2E4',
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
