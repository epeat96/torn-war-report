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
    version: '0.3.13',
    date: '2026-12-22',
    headline: 'One-Click Sample Demos, Executive War Summary, Upgraded Attacks Table & Payouts',
    summary:
      'Try a full Sample War or Sample Armory with one click before pasting an API key, spot top performers, 0-hit members, and outside-hit waste right on Overview and Attacks & Assists, copy a ready-to-post Discord Payout Summary, override individual slacker exclusions, and save offline Armory backup files.',
    entries: [
      {
        category: 'new',
        title: 'One-Click Try Sample War & Try Sample Armory',
        summary:
          'New faction leaders can explore a full sample Ranked War (Overview, Charts, Attacks, Payouts, and War Movie) and a full sample Armory (including History & Reconciliation) with one click—no Torn API key needed.',
      },
      {
        category: 'new',
        title: 'Overview Executive Summary, Award Stats & Inline Scoring Formula',
        summary:
          'Added a top-of-page executive summary showing headline war score, total respect, active vs. 0-hit participation, top performers, and a Needs Attention box for 0-hit members and non-chain outside hitters. Every Front-Page Award card now shows the winning number, secondary badges include helpful hover notes, and How Scores Work shows your live point formula.',
      },
      {
        category: 'new',
        title: 'Upgraded Attacks & Assists Table + Charts 0-Hit Toggle',
        summary:
          'Other outside hits, Respect, and Avg Fair Fight now show by default on Attacks & Assists while all-zero optional columns stay tucked away until needed. Added member search, quick filters (0 war hits, Below average, Has outside hits), Mugs / Overseas / Retaliations columns, a Totals row, Torn profile links, and an Include 0-hit members switch on Charts.',
      },
      {
        category: 'new',
        title: 'Discord Payout Summary, Slacker Overrides & Waste Penalty Rules',
        summary:
          'Added a one-click Copy Discord Payout Summary button on Payouts, Respect and Avg Fair Fight columns plus a Totals footer row, inline tags showing which bonus or penalty rule fired for each member, an Include anyway override for excused members below the minimum hit count, and new custom rule triggers for Other Outside Hits and Armory Xanax Taken.',
      },
      {
        category: 'new',
        title: 'Offline Armory Backup Files & Consistent TCT Times',
        summary:
          'Save and reload Armory backup files (including saved armory history) directly from the Armory page, show Saved in Browser when viewing an already-saved war report, and display every timestamp across the site, Discord summaries, and Excel spreadsheets in TCT.',
      },
    ],
  },
  {
    version: '0.3.12',
    date: '2026-12-22',
    headline: 'Armory Xanax Audit, Full Armory History, War Charts & Seamless Login',
    summary:
      'Optional Armory Status & History Tracking lets you compare faction armory Xanax against war attacks, build a saved historical ledger of every armory item to reconcile with current stock, view a full leader-ranked war charts suite, and stay logged in across War Report and Armory.',
    entries: [
      {
        category: 'new',
        title: 'Optional Armory Xanax vs. Attacks Audit & Pre-Login Toggle',
        summary:
          'Turn on Armory Status & History Tracking right before logging in (off by default to keep War Reports fast). Compare each member’s faction armory Xanax (with a configurable 72-hour pre-war lookback) against their attacks on a new chart, in the Attacks table, and in CSV, Excel, and Discord exports—with clear notes that personal Xanax and overdoses are not tracked here.',
      },
      {
        category: 'new',
        title: 'Full Armory History Ledger & Current Stock Reconciliation',
        summary:
          'With browser saving turned on, load your faction’s full armory history at a gentle pace that respects Torn’s request limit, pause or resume anytime, check for new entries later in seconds, and reconcile deposited, used, pulled/given, and loaned items against current live armory stock.',
      },
      {
        category: 'new',
        title: 'Full Leader-Ranked War Charts Suite',
        summary:
          'Expanded the Charts tab to chart every key faction count—war target wins, assists, valid chain outside hits, other outside hits, war losses, outside losses for Xanax tracking, defensive/offensive/outside revives, respect earned, tactical actions, and average Fair Fight—ranked from most useful at the top.',
      },
      {
        category: 'new',
        title: 'Stay Logged In Between War Report and Armory',
        summary:
          'Connect your Torn API key once on either War Report or Armory and stay logged in when switching pages or refreshing. Clicking Forget Key immediately logs you out and clears your key across both sections.',
      },
      {
        category: 'updated',
        title: 'Donation Message Commands Right at the Top',
        summary:
          'Moved the optional Xanax message commands (shoutout, anon, and gift) right beside the Patronage Coupon on Support / Donate so you can see every option right away without scrolling.',
      },
      {
        category: 'updated',
        title: 'Faster Access to Loaded Wars, Charts & Armory Stock',
        summary:
          'The setup box now folds away automatically once a war or armory loads so your report sits right at the top, clicking Charts opens your charts in one click, and the Privacy & Storage panel now has a clear Close button with simpler labels.',
      },
      {
        category: 'fixed',
        title: 'Accurate Payout Respect Math, Per-War Drafts & Unified API Key Link',
        summary:
          'Fixed Payouts Respect weight and The Respected award to use actual Respect instead of Score, isolated payout drafts per war so rules never leak across wars, added a confirmation step before Reset to defaults, unified the ready-made Torn API key link across War Report and Armory, kept your loaded war open when switching between Armory and War Report, and aligned cross-tab counts, revives, Fair Fight, and award icons.',
      },
      {
        category: 'fixed',
        title: 'Cleaner Payout Numbers, Tables, Charts & Phone Layout',
        summary:
          'Fixed large payout numbers and usernames breaking onto multiple lines, removed the double sticky header collision on Payouts, reset scroll cleanly on tab switches, fixed chart label clipping and legend spacing, kept player and item names pinned while scrolling wide tables sideways, folded the Attack column picker by default, simplified the Armory tracking switch, and tightened the top bar on phones.',
      },
    ],
  },
  {
    version: '0.3.11',
    date: '2026-12-21',
    headline: 'Donation Item Message Commands for Shout-Outs, Gifts & Anonymity',
    summary:
      'Added a clear message command guide on Support / Donate and the Patrons’ Honor Roll so Xanax supporters can add a shout-out, credit a friend, or stay anonymous automatically.',
    entries: [
      {
        category: 'new',
        title: 'Supported Xanax Item Message Commands',
        summary:
          'When sending Xanax directly to Epeat [3633222], you can now include "shoutout <your text>" (up to 60 characters) to print a short faction or personal shout-out, "anon" to stay off the public Honor Roll, or "gift <playerId>" to credit another Torn player.',
      },
    ],
  },
  {
    version: '0.3.10',
    date: '2026-12-21',
    headline: 'Automatic Patrons’ Honor Roll Refreshes on Every Edition',
    summary:
      'The Thank You page now automatically refreshes with the latest verified Xanax supporters whenever a new edition of The Torn Pages is published.',
    entries: [
      {
        category: 'updated',
        title: 'Automatic Thank You Honor Roll Updates',
        summary:
          'New Xanax donations are now synced into the published Patrons’ Honor Roll automatically with every update, keeping supporter tallies fresh without manual steps.',
      },
    ],
  },
  {
    version: '0.3.9',
    date: '2026-12-21',
    headline: 'Privacy-First Anonymous Visit Counts (Cloudflare Web Analytics)',
    summary:
      'Added cookie-free Cloudflare Web Analytics to understand which tools players use most, with a clear, plain-English disclosure in every page footer and privacy panel.',
    entries: [
      {
        category: 'updated',
        title: 'Transparent Privacy-Respecting Analytics Disclosure',
        summary:
          'We now use Cloudflare Web Analytics for simple, anonymous page-visit counts and load speeds. It uses no cookies, no ads, and no cross-site tracking—and never sees your Torn API key, faction info, or war reports. Blocking it in your browser works fine and never affects any feature.',
      },
    ],
  },
  {
    version: '0.3.8',
    date: '2026-12-21',
    headline: 'Sharper War Movie Theater, Clearer Graph & Keyboard Shortcuts',
    summary:
      'Polished the silent-cinema War Movie screen from top to bottom—fixing missing star/diamond symbols, brightening the opening card, fitting the whole player cleanly on desktop screens, and adding keyboard shortcuts and timeline tooltips.',
    entries: [
      {
        category: 'fixed',
        title: 'Crisp Drawn Stars & Ornaments on Every Title Card',
        summary:
          'Replaced missing symbol boxes on the Opening, Blitz, Tug-of-War Graph, Cast of Honors, and Cinema Ticket cards with clean drawn stars, diamonds, and arrows.',
      },
      {
        category: 'fixed',
        title: 'Bright Opening Frame & Clean Chapter Jumps While Paused',
        summary:
          'The opening title card now loads bright and ready right away, and clicking Graph or Credits while paused jumps straight to a clear frame instead of a dim fade-in.',
      },
      {
        category: 'updated',
        title: 'Full Faction Names & Numbered Axis on the Tug-of-War Graph',
        summary:
          'Moved both faction names onto full horizontal banners above and below the chart so long names never get cut off, and added clear score lead numbers along the left side.',
      },
      {
        category: 'updated',
        title: 'One-Screen Desktop Fit, Numbered Chapters & Keyboard Controls',
        summary:
          'Sized the theater screen and toolbar so the movie, Start button, and timeline fit together on desktop. Chapter buttons now show numbers and Torn times with hover tooltips, Battle Length explains total runtime clearly, and you can use Space, Left/Right arrows, Shift + arrows, M, and F to control playback.',
      },
    ],
  },
  {
    version: '0.3.7',
    date: '2026-12-21',
    headline: 'A Secret Reel in the Pressroom Vault',
    summary:
      'Tucked a hidden classic war screening deep in the archive vault for curious readers who know where it all started.',
    entries: [
      {
        category: 'new',
        title: 'Hidden Archive Screening Reel',
        summary:
          'Added a secret silent-cinema archive screening you can watch anytime with no Torn API key—if you know where to look.',
      },
    ],
  },
  {
    version: '0.3.6',
    date: '2026-12-21',
    headline: 'Smoother War Movie Playback & Clear 1-to-10 Minute Length Presets',
    summary:
      'Replaced jumpy auto pacing with concrete 1m, 2m, 4m, 6m, 8m, and 10m length presets—automatically picking the nearest match for your war size (2m for 500 hits up to 10m for 24,000 hits)—and locked each war to one smooth animation style.',
    entries: [
      {
        category: 'new',
        title: 'Both-Sides Sidewalk Outside-Hit Animation & Rapid Combo Counter',
        summary:
          'Outside hits now appear right on the Torn City sidewalk for both factions—showing a startled bowler-hatted bystander getting bonked! When outside hits come in rapid succession, the outsider stays put with spinning stars while every outside hitter piles in and builds an Outside Combo counter.',
      },
      {
        category: 'updated',
        title: 'Clear 1m to 10m Movie Length presets with smart default selection',
        summary:
          'Removed Auto mode in favor of 1 min, 2 min, 4 min, 6 min, 8 min, and 10 min buttons so you can pick the exact pace you like best. Smaller wars start at 1 min, 500-hit wars start at 2 min, and massive 24,000-hit wars start at 10 min.',
      },
      {
        category: 'fixed',
        title: 'Removed mid-burst animation jumpiness on medium wars',
        summary:
          'Kept one consistent hit animation style across each war so 500-hit wars stay smooth from start to finish without switching styles during fast bursts.',
      },
    ],
  },
  {
    version: '0.3.5',
    date: '2026-12-21',
    headline: 'War Movie Grand Finale: Animated Tug-of-War Graph, Accolades Credits & Big-War Pacing',
    summary:
      'Every War Movie now finishes with an animated Tug-of-War graph and one-by-one Accolades Credits, pulls the Tug-of-War ribbon all the way to the winning side on the final blow, and scales smoothly for massive 24,000-hit wars.',
    entries: [
      {
        category: 'new',
        title: 'Animated Tug-of-War Graph & One-by-One Accolades Credits Ending',
        summary:
          'At the end of every War Movie, watch an animated graph trace how the war swung from start to finish, followed by a Cast of Honors credits scene that shoots out each accolade winner one by one before closing on a full cast poster.',
      },
      {
        category: 'updated',
        title: 'Movie Length picker, smoother big-war animations & Chain Break title cards',
        summary:
          'Huge wars now automatically scale to a longer movie length (plus a new Auto / 1m / 2m / 4m / 8m Length picker), keep all 6 hit lanes flying smoothly across the screen even at thousands of hits, and add dramatic Chain Break title cards.',
      },
      {
        category: 'updated',
        title: 'Tug-of-War ribbon finishes on the winning post & 24k-hit Diamond War demo',
        summary:
          'Calibrated the Tug-of-War meter so the final attack always pulls the ribbon all the way to the winning side\'s finish post, and added a 24,000-hit 100-vs-100 Diamond War demo reel so anyone can test a giant war movie.',
      },
    ],
  },
  {
    version: '0.3.4',
    date: '2026-12-21',
    headline: 'Watch War Movie Highlights Right in the Theater & Simpler Language Across Every Page',
    summary:
      'Switch between Full War and Highlights right inside the War Movie player, see clear hit-count limits for QR tickets and links, and enjoy simpler, easier-to-read English across the whole site.',
    entries: [
      {
        category: 'new',
        title: 'Full War & Highlights switch inside the War Movie theater',
        summary:
          'You can now switch between watching the Full War or just the Highlights right in the player—great for big 600+ hit wars where Highlights spotlights the opening blow, big chain milestones, broken chains, lead swings, top hits, and the exact final score.',
      },
      {
        category: 'new',
        title: 'Clear hit & fighter guide for QR tickets, PDFs, and videos',
        summary:
          'Added a plain-English guide inside the War Movie tab explaining when Highlights is recommended for watching (~600+ hits), when QR codes hold the full war (~1,000–1,200 hits), when clickable PDF tickets hold the full war (~7,000–8,000 hits), and when saving an .mp4 video is best.',
      },
      {
        category: 'updated',
        title: 'Simpler, everyday English across every page',
        summary:
          'Removed unnecessary developer jargon from the War Report, Armory, War Movie, Privacy settings, Donate, Thank You, and What\'s New pages so every button and note is clear and easy to understand.',
      },
    ],
  },
  {
    version: '0.3.3',
    date: '2026-12-21',
    headline: 'Clickable Cinema Ticket PDFs & Much Bigger War Movie QR Capacity',
    summary:
      'Download a vintage Cinema Ticket PDF that opens the full war movie when clicked, and fit up to 4× more war hits inside a single scannable QR code.',
    entries: [
      {
        category: 'new',
        title: 'Clickable Cinema Ticket PDF download',
        summary:
          'Export a crisp vintage Bijou Cinema Ticket as a PDF file with a scannable QR stub and a clickable full-war link built right in—so anyone can click the ticket to watch the movie with no API key.',
      },
      {
        category: 'updated',
        title: 'Smaller share links, bigger QR codes & Highlights Only option',
        summary:
          'Shrank war movie links dramatically so full wars up to about 1,200 hits fit inside a single QR code, and added a Highlights Only option for faster-scanning QR codes on huge wars.',
      },
    ],
  },
  {
    version: '0.3.2',
    date: '2026-12-21',
    headline: 'Vintage Cinema Ticket QR Codes & Smaller Share Links',
    summary:
      'Redesigned War Movie QR sharing as a classic 1920s cinema ticket with the war title, score, and winner stamp, and made share links much shorter.',
    entries: [
      {
        category: 'new',
        title: 'Vintage 1920s Cinema Ticket design & PNG download',
        summary:
          'Styled the War Movie QR panel as a notched sepia cinema ticket showing both factions, Ranked War ID, date, final score, hit count, winner stamp, and QR stub—ready to save as a PNG image.',
      },
      {
        category: 'updated',
        title: 'Much shorter War Movie share links',
        summary:
          'Packed war movie data more tightly so share links are shorter and fit far more hits into every QR code, while older links keep working.',
      },
    ],
  },
  {
    version: '0.3.1',
    date: '2026-12-21',
    headline: 'Shareable War Movie Links & Scannable QR Codes',
    summary:
      'Share any Ranked War movie as a link or QR code so anyone can watch the sepia war movie in their browser without needing a Torn API key.',
    entries: [
      {
        category: 'new',
        title: 'Shareable War Movie links and QR codes',
        summary:
          'Added a Share / QR Code panel inside the War Movie player so you can copy a link or share a QR code for your war. Huge wars automatically pick the biggest highlights for the QR code.',
      },
      {
        category: 'new',
        title: 'Watch shared War Movies with no API key',
        summary:
          'Opening any shared War Movie link or scanning its QR code launches the silent sepia theater right in your browser—complete with projector and ragtime sound, fullscreen mode, and .mp4 video download.',
      },
    ],
  },
  {
    version: '0.3.0',
    date: '2026-12-21',
    headline: 'Silent Sepia War Movie, New Payout Tools & Faction Armory',
    summary:
      'Turns any Ranked War into a playable 1920s silent sepia movie with 1080p .mp4 download, adds the Faction Armory page, upgrades War Payouts with Percentage & Flat Rate modes, and organizes war reports into clean tabs.',
    entries: [
      {
        category: 'new',
        title: 'War Movie — Silent Sepia Newsreel with 1080p .mp4 Download',
        summary:
          'Added a War Movie tab that replays your Ranked War hit by hit in 1920s sepia style with animated fighters, a live Tug-of-War score rope, silent-film title cards, projector and 1916 ragtime piano audio, fullscreen mode, and 1080p .mp4 video saving.',
      },
      {
        category: 'new',
        title: 'Faction Armory page and Excel (.xlsx) export',
        summary:
          'Added /armory to browse faction weapons, armor, drugs, boosters, medical items, loans, total armory worth, and member balances, with one-click Excel workbook downloads.',
      },
      {
        category: 'new',
        title: 'Upgraded War Payout Calculator, Vault Pay Links & Read-Only Sharing',
        summary:
          'Added Percentage and Flat Rate payout modes, Gross minus Expenses math, custom bonus and penalty rules, saved presets, a sticky budget bar, 8 war awards, Torn Faction Vault pay links, Excel exports, and read-only share links.',
      },
      {
        category: 'new',
        title: 'Tabbed War Report, War ID lookup, Chain Picker & TCT cutoff',
        summary:
          'Replaced the long scroll with 6 neat tabs, added direct Ranked War ID lookup, step-by-step chain loading with retry buttons, outside-hit chain selection, a TCT payout cutoff date, and simple contribution filters.',
      },
      {
        category: 'updated',
        title: 'Newspaper styling, clearer buttons & Dark / Light / System themes',
        summary:
          'Redesigned What\'s New, Support the Press, and Thank You to look like real newspaper pages, made checkboxes and buttons easier to see, and added Dark, Light, and System theme switching.',
      },
      {
        category: 'fixed',
        title: 'Fixed Armory loading error and simplified single-faction screens',
        summary:
          'Fixed a Torn API error when loading faction armory items, and removed old multi-faction family, alliance-cut, shares, and role-threshold fields.',
      },
    ],
  },
  {
    version: '0.2.0',
    date: '2026-12-20',
    headline: 'Support the Press, What\'s New & Top Patrons Honor Roll',
    summary:
      'Adds a built-in What\'s New page with a quiet update banner, plus Support the Press and Top Donators Thank You pages.',
    entries: [
      {
        category: 'new',
        title: "What's New page and once-per-update banner",
        summary:
          'Added /whats-new to keep track of every new feature, update, and bug fix, paired with a quiet notice that shows once per update.',
      },
      {
        category: 'new',
        title: 'Support the Press (/donate) and Top Donators Honor Roll (/thank-you)',
        summary:
          'Added a support page inviting players to tip Xanax to Epeat [3633222] to keep the site free, plus a ranked Thank You honor roll.',
      },
      {
        category: 'updated',
        title: 'Dark Noir and Light Newsprint themes',
        summary:
          'Polished both Dark Noir and Light Newsprint editions with newspaper headlines, clean number columns, and crisp ink icons.',
      },
    ],
  },
  {
    version: '0.1.0',
    date: '2026-12-20',
    headline: 'The Torn Pages Launch: Ranked War Reports Right in Your Browser',
    summary:
      'First public release of The Torn Pages — a free Ranked War report, assist tracker, and payout calculator that runs straight in your browser for any Torn faction.',
    entries: [
      {
        category: 'new',
        title: 'Direct Torn connection and Ranked War picker',
        summary:
          'Connect straight from your browser to Torn with no outside servers, find recent or live Ranked Wars automatically, and build full war reports.',
      },
      {
        category: 'new',
        title: 'Verified assists, custom scoring rules, Discord copy & CSV export',
        summary:
          'Separate verified assists from unverified ones, adjust point weights live, view war charts, copy ready-to-post Discord summaries, and download CSV spreadsheets.',
      },
      {
        category: 'new',
        title: 'War payout calculator, optional browser saving & backup files',
        summary:
          'Work out faction war payouts locally, keep your API key cleared on tab close by default, optionally save wars in your browser, and save or open war backup files.',
      },
      {
        category: 'fixed',
        title: 'Accurate revive counting for both factions',
        summary:
          'Matched revive logs against faction member lists so friendly and enemy revives are counted for the right side.',
      },
      {
        category: 'migration',
        title: 'Runs 100% inside your browser with no outside servers',
        summary:
          'Removed all backend servers and databases so every faction can run war reports privately right in their own browser.',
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
