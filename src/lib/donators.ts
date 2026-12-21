import donatorsJson from '../data/donators.json';

export const CREATOR_NAME = donatorsJson.recipient.name;
export const CREATOR_TORN_ID = donatorsJson.recipient.tornId;
export const XANAX_ITEM_ID = donatorsJson.item.id;

export type DonatorTier = 'founding' | 'benefactor' | 'patron' | 'supporter';

export interface DonatorSyncState {
  readonly minLogTimestamp?: number | null;
  readonly lastSyncedAt: number | null;
  readonly latestLogTimestamp: number | null;
  readonly seenLogIds: readonly string[];
}

export interface StoredDonatorRecord {
  readonly tornId: number;
  readonly name: string;
  readonly xanaxCount: number;
  readonly firstDonatedAt?: number;
  readonly lastDonatedAt?: number;
  readonly note?: string;
  readonly tier?: DonatorTier;
}

export interface DonatorsDataFile {
  readonly version: number;
  readonly recipient: {
    readonly name: string;
    readonly tornId: number;
  };
  readonly item: {
    readonly id: number;
    readonly name: string;
  };
  readonly syncState: DonatorSyncState;
  readonly donators: readonly StoredDonatorRecord[];
}

export interface DonatorEntry {
  rank?: number;
  name: string;
  tornId: number;
  xanaxCount: number;
  firstDonatedAt?: number;
  lastDonatedAt?: number;
  note?: string;
  tier?: DonatorTier;
  since?: string;
}

export interface RankedDonatorEntry extends Omit<DonatorEntry, 'rank'> {
  rank: number;
}

const DONATOR_TIER_LABELS: Readonly<Record<DonatorTier, string>> = {
  founding: 'Founding Patron',
  benefactor: 'Press Benefactor',
  patron: 'Lead Patron',
  supporter: 'Patron',
};

/**
 * Formats a Torn City player profile URL for a positive integer player XID.
 */
export function formatTornProfileUrl(tornId: number | string): string {
  const normalized =
    typeof tornId === 'number'
      ? Number.isSafeInteger(tornId) && tornId > 0
        ? String(tornId)
        : ''
      : tornId.trim();

  if (!/^[1-9]\d*$/.test(normalized)) {
    throw new RangeError(`Invalid Torn player ID: ${String(tornId)}`);
  }

  return `https://www.torn.com/profiles.php?XID=${normalized}`;
}

export const CREATOR_TORN_PROFILE_URL = formatTornProfileUrl(CREATOR_TORN_ID);

/**
 * Formats a Unix timestamp (seconds) as a short UTC month/year string for the Honor Roll.
 */
export function formatDonationSince(unixSeconds?: number): string | undefined {
  if (typeof unixSeconds !== 'number' || !Number.isFinite(unixSeconds) || unixSeconds <= 0) {
    return undefined;
  }
  const date = new Date(unixSeconds * 1000);
  if (Number.isNaN(date.getTime())) return undefined;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

/**
 * Static patronage leaderboard & sync metadata imported from src/data/donators.json.
 * Zero runtime API calls in the browser — updated locally via scripts/sync-donators.mjs.
 */
export const DONATORS_DATA: DonatorsDataFile = donatorsJson as DonatorsDataFile;

/**
 * Verified Xanax supporters featured on the /thank-you Honor Roll.
 * Populated statically from src/data/donators.json (empty until real donations are synced).
 */
export const TOP_DONATORS: readonly DonatorEntry[] = DONATORS_DATA.donators.map((record) => ({
  name: record.name,
  tornId: record.tornId,
  xanaxCount: record.xanaxCount,
  ...(record.firstDonatedAt !== undefined ? { firstDonatedAt: record.firstDonatedAt } : {}),
  ...(record.lastDonatedAt !== undefined ? { lastDonatedAt: record.lastDonatedAt } : {}),
  ...(record.note ? { note: record.note } : {}),
  ...(record.tier ? { tier: record.tier } : {}),
  ...(record.firstDonatedAt !== undefined
    ? { since: formatDonationSince(record.firstDonatedAt) }
    : {}),
}));

/**
 * Sorts donators by Xanax donated (descending), then alphabetically by Torn name (case-insensitive),
 * with Torn ID ascending as a deterministic final tie-breaker, and assigns 1-based ranks.
 */
export function sortDonators(entries: readonly DonatorEntry[]): RankedDonatorEntry[] {
  return [...entries]
    .sort((a, b) => {
      const countDiff = b.xanaxCount - a.xanaxCount;
      if (countDiff !== 0) return countDiff;

      const nameDiff = a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
      if (nameDiff !== 0) return nameDiff;

      return a.tornId - b.tornId;
    })
    .map((entry, index) => ({
      ...entry,
      rank: index + 1,
    }));
}

/**
 * Sums total Xanax donated across a list of donator entries, ignoring non-finite or negative values.
 */
export function getTotalDonatedXanax(entries: readonly DonatorEntry[]): number {
  return entries.reduce((sum, entry) => {
    if (!Number.isFinite(entry.xanaxCount) || entry.xanaxCount <= 0) return sum;
    return sum + entry.xanaxCount;
  }, 0);
}

/**
 * Formats a Xanax count with grouped thousands (e.g., "1,250 Xanax").
 */
export function formatXanaxCount(count: number): string {
  const safeCount = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  return `${safeCount.toLocaleString('en-US')} Xanax`;
}

/**
 * Returns the editorial broadsheet label for an optional patronage tier.
 */
export function getDonatorTierLabel(tier?: DonatorTier): string | null {
  if (!tier) return null;
  return DONATOR_TIER_LABELS[tier] ?? null;
}
