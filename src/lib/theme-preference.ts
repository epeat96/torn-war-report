export type BroadsheetTheme = 'torn-noir' | 'torn-newsprint';
export type ThemePreference = 'noir' | 'newsprint' | 'system';

export const DEFAULT_THEME: BroadsheetTheme = 'torn-noir';
export const DEFAULT_THEME_PREFERENCE: ThemePreference = 'noir';
export const THEME_STORAGE_KEY = 'torn-pages:theme';
export const THEME_CHANGE_EVENT = 'torn-pages:theme-change';
export const SYSTEM_LIGHT_MEDIA_QUERY = '(prefers-color-scheme: light)';

export interface ThemeModeOption {
  readonly mode: ThemePreference;
  readonly label: string;
  readonly description: string;
}

export const THEME_MODE_OPTIONS: readonly ThemeModeOption[] = [
  { mode: 'noir', label: 'Dark', description: 'Dark Noir edition' },
  { mode: 'newsprint', label: 'Light', description: 'Aged Newsprint light edition' },
  { mode: 'system', label: 'System', description: 'Follow system appearance' },
];

export interface ThemePalette {
  readonly colorScheme: 'dark' | 'light';
  readonly label: string;
  readonly base100: string;
  readonly base200: string;
  readonly base300: string;
  readonly inputBg: string;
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
    inputBg: '#121211',
    mastheadBg: '#171716',
    baseContent: '#F0ECE1',
    textMuted: '#A8A398',
    separator: '#34322E',
    border: '#847E73',
    focus: '#F0ECE1',
    primary: '#F0ECE1',
    primaryContent: '#111110',
    secondary: '#C9C3B7',
    secondaryContent: '#111110',
    accent: '#EE7A75',
    accentContent: '#0E0E0D',
    error: '#EE7A75',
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
    inputBg: '#FAF7EF',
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
    accent: '#8F1D1D',
    accentContent: '#F5F0E4',
    error: '#8F1D1D',
    errorContent: '#F5F0E4',
    success: '#1F5434',
    successContent: '#F5F0E4',
    warning: '#6E410B',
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

export interface MediaQueryListLike {
  readonly matches: boolean;
  addEventListener?: (type: 'change', listener: (event: { matches: boolean }) => void) => void;
  removeEventListener?: (type: 'change', listener: (event: { matches: boolean }) => void) => void;
  addListener?: (listener: (event: { matches: boolean }) => void) => void;
  removeListener?: (listener: (event: { matches: boolean }) => void) => void;
}

export function isBroadsheetTheme(value: unknown): value is BroadsheetTheme {
  return value === 'torn-noir' || value === 'torn-newsprint';
}

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'noir' || value === 'newsprint' || value === 'system';
}

/**
 * Normalizes both current 3-mode preference values ('noir' | 'newsprint' | 'system')
 * and legacy 2-mode values ('torn-noir' | 'torn-newsprint') to a ThemePreference.
 */
export function normalizeThemePreference(value: unknown): ThemePreference {
  if (value === 'noir' || value === 'torn-noir') return 'noir';
  if (value === 'newsprint' || value === 'torn-newsprint') return 'newsprint';
  if (value === 'system') return 'system';
  return DEFAULT_THEME_PREFERENCE;
}

export function resolveThemeForPreference(
  preference: ThemePreference,
  systemPrefersLight = false,
): BroadsheetTheme {
  if (preference === 'newsprint') return 'torn-newsprint';
  if (preference === 'noir') return 'torn-noir';
  return systemPrefersLight ? 'torn-newsprint' : 'torn-noir';
}

function getDefaultStorage(): Storage | null {
  try {
    return typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : null;
  } catch {
    return null;
  }
}

export function detectSystemPrefersLight(
  matchMediaFn?: ((query: string) => MediaQueryListLike) | null,
): boolean {
  const matcher =
    matchMediaFn === undefined
      ? typeof globalThis.matchMedia === 'function'
        ? globalThis.matchMedia.bind(globalThis)
        : null
      : matchMediaFn;
  if (!matcher) return false;
  try {
    return Boolean(matcher(SYSTEM_LIGHT_MEDIA_QUERY)?.matches);
  } catch {
    return false;
  }
}

export function resolveStoredPreference(
  storage?: Pick<Storage, 'getItem'> | null,
): ThemePreference {
  const targetStorage = storage === undefined ? getDefaultStorage() : storage;
  if (!targetStorage) return DEFAULT_THEME_PREFERENCE;
  try {
    const saved = targetStorage.getItem(THEME_STORAGE_KEY);
    return normalizeThemePreference(saved);
  } catch {
    return DEFAULT_THEME_PREFERENCE;
  }
}

export function resolveInitialTheme(
  storage?: Pick<Storage, 'getItem'> | null,
  systemPrefersLight?: boolean,
): BroadsheetTheme {
  const preference = resolveStoredPreference(storage);
  const prefersLight =
    systemPrefersLight === undefined
      ? preference === 'system'
        ? detectSystemPrefersLight()
        : false
      : systemPrefersLight;
  return resolveThemeForPreference(preference, prefersLight);
}

export function saveThemePreference(
  preferenceOrTheme: ThemePreference | BroadsheetTheme,
  storage?: Pick<Storage, 'setItem'> | null,
  allowPersist = true,
): boolean {
  if (!allowPersist) return false;
  const targetStorage = storage === undefined ? getDefaultStorage() : storage;
  if (!targetStorage) return false;
  try {
    targetStorage.setItem(THEME_STORAGE_KEY, preferenceOrTheme);
    return true;
  } catch {
    return false;
  }
}

export function applyTheme(
  theme: BroadsheetTheme,
  doc?: ThemeDocumentLike | null,
  preference?: ThemePreference,
): BroadsheetTheme {
  const targetDoc =
    doc === undefined
      ? typeof globalThis.document !== 'undefined'
        ? globalThis.document
        : null
      : doc;

  const resolvedPreference =
    preference ?? (theme === 'torn-newsprint' ? 'newsprint' : 'noir');

  if (targetDoc?.documentElement) {
    targetDoc.documentElement.setAttribute('data-theme', theme);
    targetDoc.documentElement.setAttribute('data-theme-preference', resolvedPreference);
    if (targetDoc.documentElement.style) {
      targetDoc.documentElement.style.colorScheme = THEME_PALETTES[theme].colorScheme;
    }
  }

  if (
    typeof globalThis.CustomEvent === 'function' &&
    typeof globalThis.dispatchEvent === 'function'
  ) {
    globalThis.dispatchEvent(
      new globalThis.CustomEvent(THEME_CHANGE_EVENT, {
        detail: { theme, preference: resolvedPreference },
      }),
    );
  }

  return theme;
}

export function applyThemePreference(
  preference: ThemePreference,
  doc?: ThemeDocumentLike | null,
  systemPrefersLight?: boolean,
): BroadsheetTheme {
  const prefersLight =
    systemPrefersLight === undefined
      ? preference === 'system'
        ? detectSystemPrefersLight()
        : false
      : systemPrefersLight;
  const theme = resolveThemeForPreference(preference, prefersLight);
  return applyTheme(theme, doc, preference);
}

export function subscribeToSystemTheme(
  onChange: (prefersLight: boolean) => void,
  matchMediaFn?: ((query: string) => MediaQueryListLike) | null,
): () => void {
  const matcher =
    matchMediaFn === undefined
      ? typeof globalThis.matchMedia === 'function'
        ? globalThis.matchMedia.bind(globalThis)
        : null
      : matchMediaFn;
  if (!matcher) return () => {};

  let mediaQuery: MediaQueryListLike;
  try {
    mediaQuery = matcher(SYSTEM_LIGHT_MEDIA_QUERY);
  } catch {
    return () => {};
  }

  const handler = (event: { matches: boolean }) => {
    onChange(Boolean(event.matches));
  };

  if (typeof mediaQuery.addEventListener === 'function') {
    mediaQuery.addEventListener('change', handler);
    return () => {
      mediaQuery.removeEventListener?.('change', handler);
    };
  }

  if (typeof mediaQuery.addListener === 'function') {
    mediaQuery.addListener(handler);
    return () => {
      mediaQuery.removeListener?.(handler);
    };
  }

  return () => {};
}

export function toggleTheme(current: BroadsheetTheme): BroadsheetTheme {
  return current === 'torn-noir' ? 'torn-newsprint' : 'torn-noir';
}
