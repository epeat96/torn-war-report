export const CREATOR_NAME = 'Epeat';
export const CREATOR_TORN_ID = 3633222;

export type DonatorTier = 'founding' | 'benefactor' | 'patron' | 'supporter';

export interface DonatorEntry {
  rank?: number;
  name: string;
  tornId: number;
  xanaxCount: number;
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
 * Verified Xanax supporters featured on the /thank-you Honor Roll.
 * Intentionally empty until real community donations are recorded — never populate with placeholder data.
 */
export const TOP_DONATORS: readonly DonatorEntry[] = [];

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
