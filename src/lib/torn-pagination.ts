/**
 * Shared Torn API pagination utilities.
 * Ports the pagination guards from fetch_attacks.py / fetch_revives.py.
 */

const REQUEST_DELAY = 500; // ms between requests

export function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Extracts the 'next' pagination URL from the Torn API response metadata.
 */
export function getNextUrl(data: Record<string, unknown>): string | null {
  const meta = data._metadata as Record<string, unknown> | undefined;
  const links = meta?.links as Record<string, unknown> | undefined;
  const next = links?.next;
  if (next === null || next === undefined) return null;
  if (typeof next !== 'string' || !next.trim()) {
    throw new Error('Invalid Torn pagination metadata');
  }
  return next;
}

export type ImportEndpoint = 'attacks' | 'revives';
export interface ImportRange { from: number; to: number }

/** Rebuild a credential-free URL using only the documented timestamp cursor. */
export function validatePaginationUrl(next: string, endpoint: ImportEndpoint, range: ImportRange): string {
  const expected = `https://api.torn.com/v2/faction/${endpoint}`;
  let url: URL;
  try { url = new URL(next, expected); }
  catch { throw new Error('Invalid Torn pagination URL'); }
  if (url.origin !== 'https://api.torn.com' || url.pathname !== `/v2/faction/${endpoint}` ||
      url.username || url.password || url.hash) {
    throw new Error('Invalid Torn pagination origin or endpoint');
  }
  const cursors = url.searchParams.getAll('from');
  const cursor = Number(cursors[0]);
  if (cursors.length !== 1 || !/^\d+$/.test(cursors[0]) || !Number.isSafeInteger(cursor) || cursor < range.from) {
    throw new Error('Invalid Torn pagination cursor');
  }
  const trusted = new URL(expected);
  trusted.search = new URLSearchParams({ from: String(cursor), to: String(range.to), sort: 'ASC', limit: '100' }).toString();
  return trusted.toString();
}

/**
 * Returns true when the next URL's 'from' >= targetToTs, or if the API
 * signals end-of-data by setting from >= to in the URL itself.
 */
export function isExhausted(nextUrl: string, targetToTs: number): boolean {
  try {
    const url = new URL(nextUrl);
    const fromTs = parseInt(url.searchParams.get('from') ?? '', 10);
    if (isNaN(fromTs)) return false;

    const urlTo = url.searchParams.get('to');
    if (urlTo) {
      const toTs = parseInt(urlTo, 10);
      if (!isNaN(toTs) && fromTs >= toTs) return true;
    }

    return fromTs >= targetToTs;
  } catch {
    return false;
  }
}

/**
 * Returns the 'from' query parameter from a URL, or null.
 */
export function getFromParam(url: string): number | null {
  try {
    const u = new URL(url);
    const val = parseInt(u.searchParams.get('from') ?? '', 10);
    return isNaN(val) ? null : val;
  } catch {
    return null;
  }
}

export interface PaginationResult {
  pages: number;
  totalItems: number;
}

export { REQUEST_DELAY };
