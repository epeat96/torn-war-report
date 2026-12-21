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
    version: '0.3.3',
    date: '2026-12-21',
    headline: 'Clickable Cinema Ticket PDFs & Max-Compression M3 QR Alphanumeric Sharing',
    summary:
      'Upgraded War Movie sharing to a maximum-compression M3 codec using Base41 QR Alphanumeric mode—quadrupling full-hit QR capacity up to 1,200+ hits in a single Version 40-L QR—and added downloadable clickable Cinema Ticket PDFs with zero size limit.',
    entries: [
      {
        category: 'new',
        title: 'Clickable Cinema Ticket PDF export with 100% full-reel link embedded',
        summary:
          'Added a zero-dependency client-side PDF press that exports a high-resolution (2160×880) vintage Bijou Cinema Ticket PDF with both a razor-sharp scannable QR stub and a full-ticket clickable hyperlink pointing to the complete 100%-hits #data war movie URL—even for enormous multi-thousand-hit wars.',
      },
      {
        category: 'updated',
        title: 'M3 max-compression codec, Base41 QR Alphanumeric & Highlights Only toggle',
        summary:
          'Split fighter dictionaries per faction, added auto-selected Move-To-Front (MTF) coding, milestone-only chain storage, 4-tier adaptive lossless-hit-count precision, and URL-safe Base41 multi-segment QR Alphanumeric encoding (5.5 bits/char) so full wars up to ~1,200 hits fit inside a single QR code—plus an always-available Highlights Only toggle that curates chain milestones, broken chains, lead swings, and big retaliations for fast-scanning QRs and massive Diamond slugfests.',
      },
    ],
  },
  {
    version: '0.3.2',
    date: '2026-12-21',
    headline: 'Vintage Cinema Ticket QR Codes & v2 Columnar Binary #data Compression',
    summary:
      'Redesigned War Movie QR sharing as a downloadable 1920s Bijou Cinema admission ticket and replaced JSON payload encoding with a deduplicated columnar binary varint codec that shrinks #data links and fits far more hits into every QR code.',
    entries: [
      {
        category: 'updated',
        title: 'Deduplicated v2 columnar binary varint #data codec (m2.)',
        summary:
          'Replaced the JSON-of-arrays payload with a frequency-sorted fighter dictionary, Structure-of-Arrays binary varint columns, 1-byte hit flags, sparse chain milestones, and deflate-raw compression—powering both shareable #data URLs and QR codes with significantly shorter links while keeping full backwards compatibility with v1 links.',
      },
      {
        category: 'new',
        title: 'Vintage 1920s Cinema Admission Ticket QR display & PNG export',
        summary:
          'Styled the War Movie QR panel as a notched sepia admission ticket displaying the matchup title, Ranked War ID, date, final score, hit count, pressed crimson winner stamp, perforated tear-stub, and scannable QR code—with one-click high-resolution Cinema Ticket PNG download.',
      },
    ],
  },
  {
    version: '0.3.1',
    date: '2026-12-21',
    headline: 'Shareable War Movie #data Links & Scannable QR Tickets',
    summary:
      'Encode any Ranked War movie directly into a compressed #data URL fragment and scannable QR code so anyone can watch the sepia newsreel in their browser with zero API key.',
    entries: [
      {
        category: 'new',
        title: 'Compressed #data War Movie URLs and QR Code Cinema Tickets',
        summary:
          'Added a Share / QR Code ticket panel inside the War Movie player that compresses the war reel with deflate-raw into a #data URL fragment, renders a scannable high-contrast sepia QR code (with PNG download), and automatically distills massive multi-thousand-hit wars into a QR-safe highlights edition while preserving 100% of hits in the full share link.',
      },
      {
        category: 'new',
        title: 'Standalone Shared War Movie playback without an API key',
        summary:
          'Opening any #data=... link or scanning a War Movie QR code immediately launches the silent sepia theater directly in the browser—complete with projector & ragtime audio, fullscreen mode, and 1080p MP4 export.',
      },
    ],
  },
  {
    version: '0.3.0',
    date: '2026-12-21',
    headline: 'Silent Sepia War Movie, Dual-Mode Payouts & Faction Armory',
    summary:
      'Turns any Ranked War into a playable 1920s silent sepia newsreel with 1080p MP4 export, launches the Faction Armory Manager, overhauls payouts with Percentage & Flat Rate modes, and introduces tabbed war navigation.',
    entries: [
      {
        category: 'new',
        title: 'War Movie — Silent Sepia Newsreel with Tug-of-War & 1080p MP4 Export',
        summary:
          'Added a new War Movie tab that replays every Ranked War hit chronologically in vintage sepia cinema style with animated attacker/defender icons, a live Tug-of-War score rope, randomized silent-film intertitle cards, open-license Super-8 projector & 1916 Scott Joplin ragtime audio, fullscreen theater mode, and client-only 1080p HD .mp4/.webm recording.',
      },
      {
        category: 'new',
        title: 'Faction Armory Manager (/armory) and categorized Excel (.xlsx) export',
        summary:
          'Added /armory to inspect categorized faction armory inventory, loan status, total armory worth, and faction/member balances, with one-click multi-sheet .xlsx workbook exports.',
      },
      {
        category: 'new',
        title: 'Dual-mode Payout Calculator (Percentage & Flat Rate), Vault links & snapshot sharing',
        summary:
          'Replaced the legacy share-tier payout flow with a Gross − Expenses = Net engine supporting Percentage Weights and Flat Rates, decimal-threshold bonus/penalty rules, named presets, sticky allocation bar, 8 per-war achievements, Torn Faction Vault single/bulk links, 5-sheet .xlsx exports, and client-only #share= read-only snapshots.',
      },
      {
        category: 'new',
        title: 'Tabbed War Report navigation, direct War ID lookup, Chain Picker & TCT payout cutoff',
        summary:
          'Replaced the long vertical war report scroll with 6 accessible WAI-ARIA tabs, added direct Ranked War ID (rankID) lookup, progressive chain report loading with per-chain retry, outside-hit chain selection, DD/MM/YYYY TCT payout cutoff, and consolidated Included Contributions filters.',
      },
      {
        category: 'updated',
        title: 'Authentic newspaper spreads, WCAG AA control contrast & 3-mode theme',
        summary:
          'Redesigned What\'s New, Support the Press, and Thank You as multi-column broadsheet newspaper spreads with drop caps and tear-out coupons, fixed checkbox/button contrast across Noir and Newsprint themes, and added Dark / Light / System appearance switching.',
      },
      {
        category: 'fixed',
        title: 'Armory API v1 selection routing and single-faction cleanup',
        summary:
          'Routed faction armory item selections through Torn API v1 header authentication to prevent error 22 responses, and stripped remaining multi-faction family, alliance-cut, shares, and role-threshold fields.',
      },
    ],
  },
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
