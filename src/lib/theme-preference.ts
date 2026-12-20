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
    base100: '#151412',
    base200: '#0B0A09',
    base300: '#201E1B',
    baseContent: '#F2EDE3',
    textMuted: '#ACA599',
    separator: '#36322D',
    border: '#665E54',
    focus: '#F2EDE3',
    primary: '#E6544C',
    primaryContent: '#0B0A09',
    secondary: '#8BA9DE',
    secondaryContent: '#0B0A09',
    accent: '#F0645A',
    accentContent: '#0B0A09',
    error: '#F0645A',
    errorContent: '#0B0A09',
    success: '#66B87E',
    successContent: '#0B0A09',
    warning: '#E59A4B',
    warningContent: '#0B0A09',
    info: '#8BA9DE',
    infoContent: '#0B0A09',
  },
  'torn-newsprint': {
    colorScheme: 'light',
    label: 'Newsprint',
    base100: '#F7F2E7',
    base200: '#E4DCCB',
    base300: '#EBE3D3',
    baseContent: '#141210',
    textMuted: '#524B42',
    separator: '#C2B7A3',
    border: '#2B2722',
    focus: '#21446E',
    primary: '#9E1B1B',
    primaryContent: '#F7F2E7',
    secondary: '#21446E',
    secondaryContent: '#F7F2E7',
    accent: '#AD1E1E',
    accentContent: '#F7F2E7',
    error: '#A61C1C',
    errorContent: '#F7F2E7',
    success: '#1F6137',
    successContent: '#F7F2E7',
    warning: '#8A4406',
    warningContent: '#F7F2E7',
    info: '#21446E',
    infoContent: '#F7F2E7',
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
