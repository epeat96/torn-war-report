export const LAST_SEEN_VERSION_STORAGE_KEY = 'torn-pages:last-seen-version';

export type ChangelogCategory = 'new' | 'updated' | 'fixed' | 'migration';

export interface ChangelogCategoryMeta {
  readonly label: string;
  readonly description: string;
}

export const CHANGELOG_CATEGORY_META: Readonly<Record<ChangelogCategory, ChangelogCategoryMeta>> = {
  new: {
    label: 'New',
    description: 'New pages, reports, or workflow capabilities.',
  },
  updated: {
    label: 'Updated',
    description: 'Refinements to existing tools, styling, or clarity.',
  },
  fixed: {
    label: 'Fixed',
    description: 'Bug fixes and Torn API edge-case corrections.',
  },
  migration: {
    label: 'Migration',
    description: 'Architectural or storage changes worth noting.',
  },
};

export interface ChangelogEntry {
  readonly category: ChangelogCategory;
  readonly title: string;
  readonly summary: string;
}

export interface ChangelogRelease {
  readonly version: string;
  readonly date: string;
  readonly headline: string;
  readonly summary: string;
  readonly entries: readonly ChangelogEntry[];
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

/**
 * Chronological release history for The Torn Pages, ordered newest-first.
 */
export const CHANGELOG_RELEASES: readonly ChangelogRelease[] = [
  {
    version: '0.2.0',
    date: '2026-12-20',
    headline: 'Community Patronage, Release Notes & Pressroom Polish',
    summary:
      'Introduces a built-in What\'s New changelog with once-per-version update notices, alongside dedicated community patronage and top donator recognition pages.',
    entries: [
      {
        category: 'new',
        title: "What's New changelog and once-per-version release notice",
        summary:
          'Added /whats-new to track features, updates, fixes, and migrations chronologically, paired with a quiet dismissible notice shown once per version.',
      },
      {
        category: 'new',
        title: 'Support the Press (/donate) and Top Donators Honor Roll (/thank-you)',
        summary:
          'Added a broadsheet patronage notice inviting players to support free, client-only development with Xanax sent to Epeat [3633222], plus a ranked Thank You honor roll.',
      },
      {
        category: 'updated',
        title: 'Monochrome broadsheet themes and Phosphor ink-stamp icons',
        summary:
          'Refined Noir dark and Aged Newsprint light editions with UnifrakturMaguntia masthead display type, tabular IBM Plex Mono ledgers, and crisp MIT-licensed Phosphor icons.',
      },
    ],
  },
  {
    version: '0.1.0',
    date: '2026-12-20',
    headline: 'The Torn Pages Launch: Direct Browser Ranked War Dispatch',
    summary:
      'First public release of The Torn Pages — a 100% static, browser-only Ranked War report, verified assist ledger, and faction payout calculator for any Torn faction.',
    entries: [
      {
        category: 'new',
        title: 'Direct Torn API v2 browser client and Ranked War picker',
        summary:
          'Connect directly from your browser to Torn API v2 with zero backend servers, automatically discover recent or live faction Ranked Wars, and generate full war ledgers.',
      },
      {
        category: 'new',
        title: 'Verified assists, custom scoring weights, Discord dispatch & CSV export',
        summary:
          'Separate verified assists from unverified ones, tune point weights live, inspect score deviation and loss charts, copy formatted Discord war dispatches, and export detailed CSV breakdowns.',
      },
      {
        category: 'new',
        title: 'Local treasury payout calculator, opt-in IndexedDB & JSON snapshots',
        summary:
          'Calculate custom faction payout cuts locally, keep API keys in session storage by default, opt into browser war caching, and share portable JSON war snapshots.',
      },
      {
        category: 'fixed',
        title: 'Torn revivesFull faction ID shape and roster name attribution',
        summary:
          'Handled nested faction ID fields from Torn API v2 revive logs and cross-referenced faction rosters so offensive and defensive revives attribute accurately.',
      },
      {
        category: 'migration',
        title: 'Fully static client-only Astro + React architecture',
        summary:
          'Removed server-side API key storage and databases so every faction can run war reports privately from a static build with zero external infrastructure.',
      },
    ],
  },
];

export const APP_VERSION: string = CHANGELOG_RELEASES[0].version;

const SEMVER_PATTERN = /^(\d+)\.(\d+)\.(\d+)$/;

/**
 * Validates a strict MAJOR.MINOR.PATCH semantic version string.
 */
export function isValidSemver(version: string): boolean {
  return SEMVER_PATTERN.test(version.trim());
}

/**
 * Compares two MAJOR.MINOR.PATCH semantic versions.
 * Returns a positive number if a > b, negative if a < b, or 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const matchA = SEMVER_PATTERN.exec(a.trim());
  const matchB = SEMVER_PATTERN.exec(b.trim());
  if (!matchA || !matchB) {
    throw new RangeError(`Expected MAJOR.MINOR.PATCH versions, received "${a}" and "${b}"`);
  }

  for (let i = 1; i <= 3; i += 1) {
    const diff = Number(matchA[i]) - Number(matchB[i]);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * Returns the most recent release from a changelog list (defaults to CHANGELOG_RELEASES).
 */
export function getLatestRelease(
  releases: readonly ChangelogRelease[] = CHANGELOG_RELEASES,
): ChangelogRelease | null {
  return releases.length > 0 ? releases[0] : null;
}

/**
 * Formats an ISO calendar date (YYYY-MM-DD) in UTC for broadsheet datelines.
 */
export function formatReleaseDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(date.getTime())) return isoDate;

  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

function getDefaultStorage(): StorageLike | null {
  try {
    return typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : null;
  } catch {
    return null;
  }
}

/**
 * Reads the last acknowledged release version from storage, or null if unseen/unavailable.
 */
export function getLastSeenVersion(
  storage?: Pick<StorageLike, 'getItem'> | null,
): string | null {
  const targetStorage = storage === undefined ? getDefaultStorage() : storage;
  if (!targetStorage) return null;

  try {
    const raw = targetStorage.getItem(LAST_SEEN_VERSION_STORAGE_KEY);
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

/**
 * Determines whether the once-per-version release toast should be displayed.
 * Returns false if storage is unavailable or throws so visitors without persistent storage
 * are not repeatedly prompted on every page load.
 */
export function shouldShowReleaseNotice(
  currentVersion: string = APP_VERSION,
  storage?: Pick<StorageLike, 'getItem'> | null,
): boolean {
  const normalizedVersion = currentVersion.trim();
  if (!normalizedVersion) return false;

  const targetStorage = storage === undefined ? getDefaultStorage() : storage;
  if (!targetStorage) return false;

  try {
    const lastSeen = targetStorage.getItem(LAST_SEEN_VERSION_STORAGE_KEY);
    return (lastSeen?.trim() ?? null) !== normalizedVersion;
  } catch {
    return false;
  }
}

/**
 * Persists the acknowledged release version so the notice will not appear again for this version.
 */
export function markReleaseNoticeDismissed(
  version: string = APP_VERSION,
  storage?: Pick<StorageLike, 'setItem'> | null,
): boolean {
  const normalizedVersion = version.trim();
  if (!normalizedVersion) return false;

  const targetStorage = storage === undefined ? getDefaultStorage() : storage;
  if (!targetStorage) return false;

  try {
    targetStorage.setItem(LAST_SEEN_VERSION_STORAGE_KEY, normalizedVersion);
    return true;
  } catch {
    return false;
  }
}
