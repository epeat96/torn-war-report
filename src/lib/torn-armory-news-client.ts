import {
  parseArmoryNewsEntry,
  type ArmoryLedgerEvent,
  type RawTornNewsEntry,
} from './armory-news-parser';
import {
  isRangeCovered,
  type ArmoryLedgerMeta,
  type LocalDb,
} from './local-db';
import {
  abortableSleep,
  DEFAULT_MAX_RETRIES,
  DEFAULT_RETRY_BASE_DELAY_MS,
  TORN_API_BASE_URL,
  TornApiError,
} from './torn-client';
import {
  sharedTornRateLimiter,
  type RateLimitCooldownEvent,
  type TornRateLimiter,
  type TornRequestPriority,
} from './torn-rate-limiter';

export const ARMORY_NEWS_ENDPOINT = `${TORN_API_BASE_URL}/faction/news`;
export const ARMORY_NEWS_CATEGORIES = 'armoryAction,armoryDeposit';
export const ARMORY_REWARD_NEWS_CATEGORIES = ['crime', 'rankedWar'] as const;
export const ARMORY_NEWS_PAGE_LIMIT = 100;

const INCREMENTAL_OVERLAP_SECONDS = 60;

export interface ArmoryNewsSyncProgress {
  mode: 'war-window' | 'backfill' | 'incremental';
  pagesLoaded: number;
  eventsFetched: number;
  totalSavedEvents: number;
  oldestTsReached: number | null;
  newestTsReached: number | null;
  cooldownWaitMs: number | null;
  message: string;
}

export interface ArmoryNewsClientOptions {
  apiKey: string;
  factionId: number;
  db?: LocalDb;
  rateLimiter?: TornRateLimiter | null;
  fetchFn?: typeof fetch;
  signal?: AbortSignal;
  onProgress?: (progress: ArmoryNewsSyncProgress) => void;
  maxPages?: number;
  nowTs?: number;
  /**
   * When true, historical backfill and incremental sync also pull faction `crime` and
   * `rankedWar` news (keeping only entries that deposit items into the faction armory,
   * such as Stage Fright Xanax and Ranked War Caches). Defaults to true for live browser
   * calls (`fetchFn === undefined`) and false when a custom test `fetchFn` is provided
   * unless explicitly opted in.
   */
  includeRewardCategories?: boolean;
  /**
   * When true, `runArmoryHistoricalBackfill` walks full history from `nowTs` backward even
   * if `fullHistoryComplete` was previously marked true (useful after parser/source updates).
   */
  forceFullReload?: boolean;
}

export interface WarArmoryWindowResult {
  events: ArmoryLedgerEvent[];
  fromCache: boolean;
  meta: ArmoryLedgerMeta | null;
}

export interface ArmoryHistoricalBackfillResult {
  meta: ArmoryLedgerMeta;
  completed: boolean;
  paused: boolean;
}

export interface IncrementalArmorySyncResult {
  meta: ArmoryLedgerMeta;
  addedCount: number;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function isAbortException(err: unknown): boolean {
  if (err instanceof TornApiError && err.kind === 'aborted') return true;
  if (err instanceof Error && err.name === 'AbortError') return true;
  if (
    typeof DOMException !== 'undefined' &&
    err instanceof DOMException &&
    err.name === 'AbortError'
  ) {
    return true;
  }
  return false;
}

function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;

  const numericSeconds = Number(trimmed);
  if (Number.isFinite(numericSeconds) && numericSeconds >= 0) {
    return Math.ceil(numericSeconds * 1000);
  }

  const parsedDateMs = Date.parse(trimmed);
  if (Number.isFinite(parsedDateMs)) {
    return Math.max(0, parsedDateMs - Date.now());
  }

  return null;
}

function extractTornError(data: unknown): { code?: number; message?: string } | null {
  const root = asRecord(data);
  if (!root || !('error' in root) || root.error == null) return null;
  const errObj = asRecord(root.error);
  if (!errObj) {
    return { message: typeof root.error === 'string' ? root.error : 'Unknown Torn error' };
  }
  const code = toFiniteNumber(errObj.code) ?? undefined;
  const message =
    typeof errObj.error === 'string'
      ? errObj.error
      : typeof errObj.message === 'string'
        ? errObj.message
        : undefined;
  return { code, message };
}

function mapArmoryNewsError(
  code: number | undefined,
  apiMessage: string | undefined,
  status: number | undefined,
): TornApiError {
  if (code === 2) {
    return new TornApiError(
      'Your Torn API key did not work (error 2). Check that you pasted the right key and try again.',
      { kind: 'invalid_key', code, status },
    );
  }
  if (code === 7) {
    return new TornApiError(
      'Your account does not have faction armory news access (error 7). Ask a faction leader or co-leader to turn on Faction API access for you.',
      { kind: 'no_faction_access', code, status },
    );
  }
  if (code === 16) {
    return new TornApiError(
      'This API key does not have permission to read faction armory news (error 16). Create a key with faction armory news access and try again.',
      { kind: 'no_faction_access', code, status },
    );
  }
  if (code === 5 || status === 429) {
    return new TornApiError(
      'Torn asked us to slow down because too many requests were sent. Wait a moment and try again.',
      { kind: 'rate_limited', code: code ?? 5, status },
    );
  }

  const detail = apiMessage
    ? `${apiMessage}${code !== undefined ? ` (error ${code})` : ''}`
    : `HTTP ${status ?? 'unknown'}`;
  return new TornApiError(`Torn request failed: ${detail}.`, {
    kind: 'api_error',
    code,
    status,
  });
}

function normalizeApiKey(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    throw new TornApiError('Enter your Torn API key to load armory news.', {
      kind: 'invalid_key',
    });
  }
  return trimmed;
}

function assertValidFactionId(factionId: number): void {
  if (!Number.isSafeInteger(factionId) || factionId <= 0) {
    throw new TornApiError('Invalid faction ID for armory news sync.', {
      kind: 'api_error',
    });
  }
}

function buildAuthHeaders(apiKey: string): Record<string, string> {
  return {
    Authorization: `ApiKey ${apiKey}`,
    'X-Http-Status-Codes': 'true',
    Accept: 'application/json',
  };
}

function buildArmoryNewsUrl(params: {
  cat?: string;
  direction: 'asc' | 'desc';
  from?: number | null;
  to?: number | null;
  nanostamp?: string | null;
}): string {
  const search = new URLSearchParams({
    cat: params.cat ?? ARMORY_NEWS_CATEGORIES,
    limit: String(ARMORY_NEWS_PAGE_LIMIT),
    sort: params.direction === 'asc' ? 'ASC' : 'DESC',
    striptags: 'false',
  });
  if (params.nanostamp) {
    search.set('nanostamp', params.nanostamp);
  } else {
    if (params.from !== undefined && params.from !== null) {
      search.set('from', String(params.from));
    }
    if (params.to !== undefined && params.to !== null) {
      search.set('to', String(params.to));
    }
  }
  const url = new URL(ARMORY_NEWS_ENDPOINT);
  url.search = search.toString();
  return url.toString();
}

function parseCursorSeconds(raw: string): number {
  if (!/^\d+$/.test(raw)) {
    throw new TornApiError('Invalid Torn pagination cursor.', { kind: 'api_error' });
  }
  // Torn API v2 news endpoints can return standard 10-digit Unix seconds OR
  // higher-precision timestamps (13-digit ms, 16-digit µs, 19-digit nanostamps).
  let seconds: number;
  if (raw.length >= 19) {
    seconds = Number(BigInt(raw) / 1_000_000_000n);
  } else if (raw.length >= 16) {
    seconds = Number(BigInt(raw) / 1_000_000n);
  } else if (raw.length >= 13) {
    seconds = Number(BigInt(raw) / 1_000n);
  } else {
    seconds = Number(raw);
  }
  if (!Number.isSafeInteger(seconds) || seconds < 0) {
    throw new TornApiError('Invalid Torn pagination cursor.', { kind: 'api_error' });
  }
  return seconds;
}

function parseOptionalIntParam(url: URL, name: 'from' | 'to'): number | null {
  const values = url.searchParams.getAll(name);
  if (values.length === 0) return null;
  if (values.length > 1) {
    throw new TornApiError('Invalid Torn pagination cursor.', { kind: 'api_error' });
  }
  const trimmed = values[0].trim();
  if (!trimmed) return null;
  return parseCursorSeconds(trimmed);
}

function assertTrustedNewsUrl(rawUrl: string): URL {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new TornApiError('Invalid Torn pagination URL.', { kind: 'api_error' });
  }
  if (rawUrl.includes('#')) {
    throw new TornApiError('Invalid Torn pagination URL.', { kind: 'api_error' });
  }

  let url: URL;
  try {
    url = new URL(rawUrl, ARMORY_NEWS_ENDPOINT);
  } catch {
    throw new TornApiError('Invalid Torn pagination URL.', { kind: 'api_error' });
  }

  if (
    url.origin !== 'https://api.torn.com' ||
    url.pathname !== '/v2/faction/news' ||
    url.username ||
    url.password ||
    url.hash
  ) {
    throw new TornApiError('Invalid Torn pagination origin or endpoint.', {
      kind: 'api_error',
    });
  }

  return url;
}

export function validateArmoryNewsPaginationUrl(
  rawUrl: string,
  direction: 'asc' | 'desc',
  bounds?: { from?: number; to?: number },
): string {
  const url = assertTrustedNewsUrl(rawUrl);

  const parsedFrom = parseOptionalIntParam(url, 'from');
  const parsedTo = parseOptionalIntParam(url, 'to');

  if (direction === 'asc') {
    if (parsedFrom === null) {
      throw new TornApiError('Invalid Torn pagination cursor.', { kind: 'api_error' });
    }
    if (bounds?.from !== undefined && parsedFrom < bounds.from) {
      throw new TornApiError('Invalid Torn pagination cursor.', { kind: 'api_error' });
    }
    const resolvedTo = bounds?.to !== undefined ? bounds.to : parsedTo;
    return buildArmoryNewsUrl({
      direction: 'asc',
      from: parsedFrom,
      to: resolvedTo,
    });
  }

  if (parsedTo === null) {
    throw new TornApiError('Invalid Torn pagination cursor.', { kind: 'api_error' });
  }
  if (bounds?.to !== undefined && parsedTo > bounds.to) {
    throw new TornApiError('Invalid Torn pagination cursor.', { kind: 'api_error' });
  }
  const resolvedFrom = bounds?.from !== undefined ? bounds.from : parsedFrom;
  return buildArmoryNewsUrl({
    direction: 'desc',
    from: resolvedFrom,
    to: parsedTo,
  });
}

/**
 * Extracts a trusted directional pagination cursor from `_metadata.links`.
 *
 * Torn API v2 `sort=DESC` returns newer entries in `prev` (`from=...`) and older
 * entries in `next` (`to=...`) — whereas `sort=ASC` and older fixtures may swap
 * `prev`/`next`. This inspects both links, enforces strict origin/path security on
 * every link, tolerates opposite-direction links cleanly, and supports nanostamps.
 */
function extractDirectionalLinkCursor(
  data: Record<string, unknown>,
  direction: 'asc' | 'desc',
  bounds: { from?: number; to?: number },
): number | null {
  const keys: ReadonlyArray<'next' | 'prev'> = direction === 'desc' ? ['next', 'prev'] : ['next', 'prev'];

  for (const key of keys) {
    const { url: rawUrl } = extractMetadataLink(data, key);
    if (rawUrl === null) continue;

    // Always enforce origin/endpoint/credential/hash security on any returned link.
    const parsedUrl = assertTrustedNewsUrl(rawUrl);

    if (direction === 'asc') {
      const candidateFrom = parseOptionalIntParam(parsedUrl, 'from');
      if (candidateFrom === null) continue;
      if (bounds.from !== undefined && candidateFrom < bounds.from) continue;
      if (bounds.to !== undefined && candidateFrom > bounds.to) continue;
      return candidateFrom;
    }

    const candidateTo = parseOptionalIntParam(parsedUrl, 'to');
    if (candidateTo === null) continue;
    if (bounds.to !== undefined && candidateTo > bounds.to) continue;
    if (bounds.from !== undefined && candidateTo < bounds.from) continue;
    return candidateTo;
  }

  return null;
}

function extractDirectionalNanostamp(
  data: Record<string, unknown>,
  direction: 'asc' | 'desc',
): string | null {
  const keys: ReadonlyArray<'prev' | 'next'> = direction === 'desc' ? ['prev', 'next'] : ['next', 'prev'];
  for (const key of keys) {
    const { url: rawUrl } = extractMetadataLink(data, key);
    if (rawUrl === null) continue;
    const parsedUrl = assertTrustedNewsUrl(rawUrl);
    const values = parsedUrl.searchParams.getAll('nanostamp');
    if (values.length === 1) {
      const trimmed = values[0].trim();
      if (/^\d+$/.test(trimmed)) {
        return trimmed;
      }
    }
  }
  return null;
}

function shouldIncludeRewardCategories(options: ArmoryNewsClientOptions): boolean {
  if (options.includeRewardCategories !== undefined) {
    return options.includeRewardCategories;
  }
  return options.fetchFn === undefined;
}

async function syncSupplementaryRewardCategories(params: {
  mode: 'backfill' | 'incremental';
  factionId: number;
  db: LocalDb;
  options: ArmoryNewsClientOptions;
  activeLimiter: TornRateLimiter | null;
  tracker: ReturnType<typeof createProgressTracker>;
  priority: TornRequestPriority;
  fromTs?: number | null;
  toTs?: number | null;
  pagesLoadedRef: { count: number };
  eventsFetchedRef: { count: number };
  latestMetaRef: { meta: ArmoryLedgerMeta };
}): Promise<{ paused: boolean }> {
  const {
    mode,
    factionId,
    db,
    options,
    activeLimiter,
    tracker,
    priority,
    fromTs,
    toTs,
    pagesLoadedRef,
    eventsFetchedRef,
    latestMetaRef,
  } = params;

  const maxPages =
    options.maxPages !== undefined && Number.isFinite(options.maxPages)
      ? Math.max(1, Math.floor(options.maxPages))
      : Number.POSITIVE_INFINITY;

  for (const cat of ARMORY_REWARD_NEWS_CATEGORIES) {
    const label = cat === 'crime' ? 'organized crime armory rewards' : 'ranked war cache rewards';
    const seenIds = new Set<string>();
    let nanostamp: string | null = null;
    let cursorTo: number | null = mode === 'incremental' ? (toTs ?? null) : null;
    const stopBeforeTs = mode === 'incremental' && typeof fromTs === 'number' ? fromTs : null;
    const seenNanostamps = new Set<string>();

    while (pagesLoadedRef.count < maxPages) {
      if (options.signal?.aborted || !db.isStorageOptedIn()) {
        return { paused: true };
      }

      const url = buildArmoryNewsUrl({
        cat,
        direction: 'desc',
        ...(nanostamp ? { nanostamp } : cursorTo !== null ? { to: cursorTo } : {}),
      });

      let data: Record<string, unknown>;
      try {
        data = await fetchArmoryNewsPage(url, priority, options, activeLimiter, tracker);
      } catch (err) {
        if (options.signal?.aborted || isAbortException(err)) {
          return { paused: true };
        }
        // Gracefully skip supplementary category if this key lacks access or category is unavailable
        if (err instanceof TornApiError && (err.kind === 'no_faction_access' || err.code === 21)) {
          break;
        }
        throw err;
      }

      if (!db.isStorageOptedIn()) {
        return { paused: true };
      }

      pagesLoadedRef.count += 1;
      const rawEntries = extractRawNewsEntries(data);
      if (rawEntries.length === 0) {
        break;
      }

      const armoryDeposits: ArmoryLedgerEvent[] = [];
      let newRawCount = 0;
      let minTs: number | null = null;

      for (const raw of rawEntries) {
        if (!seenIds.has(raw.id)) {
          seenIds.add(raw.id);
          newRawCount += 1;
        }
        if (minTs === null || raw.timestamp < minTs) {
          minTs = raw.timestamp;
        }
        const parsed = parseArmoryNewsEntry(raw);
        if (parsed.action === 'deposited' && parsed.itemKey !== null && parsed.quantity > 0) {
          armoryDeposits.push(parsed);
        }
      }

      if (armoryDeposits.length > 0) {
        eventsFetchedRef.count += armoryDeposits.length;
        const savedMeta = await db.putArmoryLedgerBatch(factionId, armoryDeposits);
        if (!savedMeta) {
          return { paused: true };
        }
        latestMetaRef.meta = savedMeta;
      }

      tracker.emit({
        pagesLoaded: pagesLoadedRef.count,
        eventsFetched: eventsFetchedRef.count,
        totalSavedEvents: latestMetaRef.meta.totalEvents,
        oldestTsReached: latestMetaRef.meta.oldestSyncedTs,
        newestTsReached: latestMetaRef.meta.newestSyncedTs,
        cooldownWaitMs: null,
        message: `Checking ${label} (page ${pagesLoadedRef.count}, ${latestMetaRef.meta.totalEvents} entries saved)…`,
      });

      if (stopBeforeTs !== null && minTs !== null && minTs < stopBeforeTs) {
        break;
      }

      const nextNano = extractDirectionalNanostamp(data, 'desc');
      if (nextNano && !seenNanostamps.has(nextNano)) {
        seenNanostamps.add(nextNano);
        nanostamp = nextNano;
        cursorTo = null;
        continue;
      }

      const linkTo = extractDirectionalLinkCursor(data, 'desc', {
        ...(cursorTo !== null ? { to: cursorTo } : {}),
      });
      if (newRawCount === 0) {
        break;
      }
      if (rawEntries.length >= ARMORY_NEWS_PAGE_LIMIT) {
        const nextTo =
          linkTo !== null && (cursorTo === null || linkTo < cursorTo)
            ? linkTo
            : minTs !== null && (cursorTo === null || minTs < cursorTo)
              ? minTs
              : minTs !== null && minTs > 1
                ? minTs - 1
                : null;
        if (nextTo === null || nextTo <= 0 || (cursorTo !== null && nextTo >= cursorTo)) {
          break;
        }
        nanostamp = null;
        cursorTo = nextTo;
        continue;
      }

      if (linkTo !== null && (cursorTo === null || linkTo < cursorTo)) {
        nanostamp = null;
        cursorTo = linkTo;
        continue;
      }

      break;
    }
  }

  return { paused: false };
}

function extractMetadataLink(
  data: Record<string, unknown>,
  key: 'next' | 'prev',
): { hasLinksObject: boolean; url: string | null } {
  const meta = asRecord(data._metadata);
  const links = asRecord(meta?.links);
  if (!links) {
    return { hasLinksObject: false, url: null };
  }
  const raw = links[key];
  if (raw === null || raw === undefined) {
    return { hasLinksObject: true, url: null };
  }
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new TornApiError('Invalid Torn pagination metadata.', { kind: 'api_error' });
  }
  return { hasLinksObject: true, url: raw };
}

function extractRawNewsEntries(data: Record<string, unknown>): RawTornNewsEntry[] {
  const rawNews = data.news;
  const entries: RawTornNewsEntry[] = [];

  const pushIfValid = (item: unknown, fallbackId?: string) => {
    const rec = asRecord(item);
    if (!rec) return;
    const rawId = rec.id ?? fallbackId;
    const id =
      typeof rawId === 'string'
        ? rawId.trim()
        : typeof rawId === 'number' && Number.isFinite(rawId)
          ? String(rawId)
          : '';
    const timestamp = toFiniteNumber(rec.timestamp);
    const text = typeof rec.text === 'string' ? rec.text : null;
    if (!id || timestamp === null || timestamp < 0 || text === null) return;
    entries.push({ id, timestamp, text });
  };

  if (Array.isArray(rawNews)) {
    for (const item of rawNews) {
      pushIfValid(item);
    }
  } else {
    const map = asRecord(rawNews);
    if (map) {
      for (const [key, item] of Object.entries(map)) {
        pushIfValid(item, key);
      }
    }
  }

  return entries;
}

function compareArmoryEvents(a: ArmoryLedgerEvent, b: ArmoryLedgerEvent): number {
  if (a.timestamp !== b.timestamp) return a.timestamp - b.timestamp;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function resolveRateLimiter(options: ArmoryNewsClientOptions): TornRateLimiter | null {
  if (options.rateLimiter !== undefined) {
    return options.rateLimiter;
  }
  return options.fetchFn === undefined ? sharedTornRateLimiter : null;
}

function formatCooldownMessage(waitMs: number, reason: 'rate_limit' | 'budget'): string {
  const seconds = Math.max(1, Math.ceil(waitMs / 1000));
  if (reason === 'rate_limit') {
    return `Torn asked us to slow down — waiting ${seconds}s…`;
  }
  return `Pacing requests to stay under Torn's limit — waiting ${seconds}s…`;
}

function createProgressTracker(
  mode: ArmoryNewsSyncProgress['mode'],
  limiter: TornRateLimiter | null,
  onProgress?: (progress: ArmoryNewsSyncProgress) => void,
) {
  let latest: ArmoryNewsSyncProgress = {
    mode,
    pagesLoaded: 0,
    eventsFetched: 0,
    totalSavedEvents: 0,
    oldestTsReached: null,
    newestTsReached: null,
    cooldownWaitMs: null,
    message: '',
  };
  let inCooldown = false;

  const unsubscribe =
    limiter && onProgress
      ? limiter.subscribe((event: RateLimitCooldownEvent) => {
          if (event.active && event.waitMs > 0) {
            inCooldown = true;
            onProgress({
              ...latest,
              cooldownWaitMs: event.waitMs,
              message: formatCooldownMessage(event.waitMs, event.reason),
            });
          } else if (!event.active && inCooldown) {
            inCooldown = false;
            onProgress({
              ...latest,
              cooldownWaitMs: null,
            });
          }
        })
      : () => {};

  return {
    emit(update: Partial<ArmoryNewsSyncProgress>) {
      latest = {
        ...latest,
        ...update,
        mode,
      };
      if (update.cooldownWaitMs === null) {
        inCooldown = false;
      }
      onProgress?.({ ...latest });
    },
    emitCooldown(waitMs: number, reason: 'rate_limit' | 'budget') {
      inCooldown = true;
      onProgress?.({
        ...latest,
        cooldownWaitMs: waitMs,
        message: formatCooldownMessage(waitMs, reason),
      });
    },
    clearCooldown() {
      if (!inCooldown) return;
      inCooldown = false;
      onProgress?.({
        ...latest,
        cooldownWaitMs: null,
      });
    },
    dispose() {
      unsubscribe();
    },
  };
}

async function fetchArmoryNewsPage(
  url: string,
  priority: TornRequestPriority,
  options: ArmoryNewsClientOptions,
  activeLimiter: TornRateLimiter | null,
  tracker: ReturnType<typeof createProgressTracker>,
): Promise<Record<string, unknown>> {
  const cleanKey = normalizeApiKey(options.apiKey);
  const fetchFn = options.fetchFn ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new TornApiError('Network requests are not available in this environment.', {
      kind: 'network',
    });
  }
  const { signal } = options;

  for (let attempt = 0; ; attempt++) {
    if (signal?.aborted) {
      throw new TornApiError('Request cancelled.', { kind: 'aborted' });
    }

    if (activeLimiter) {
      try {
        await activeLimiter.acquire(priority, signal);
      } catch (err) {
        if (signal?.aborted || isAbortException(err)) {
          throw new TornApiError('Request cancelled.', { kind: 'aborted', cause: err });
        }
        throw err;
      }
    }

    let response: Response;
    try {
      response = await fetchFn(url, {
        method: 'GET',
        headers: buildAuthHeaders(cleanKey),
        signal,
      });
    } catch (err) {
      if (signal?.aborted || isAbortException(err)) {
        throw new TornApiError('Request cancelled.', { kind: 'aborted', cause: err });
      }
      const message = err instanceof Error ? err.message : 'Network error';
      throw new TornApiError(`Could not reach Torn: ${message}`, {
        kind: 'network',
        cause: err,
      });
    }

    let parsedBody: unknown = null;
    try {
      parsedBody = await response.json();
    } catch {
      parsedBody = null;
    }

    const tornErr = extractTornError(parsedBody);
    const isRateLimited = response.status === 429 || tornErr?.code === 5;

    if (isRateLimited) {
      const retryAfterMs = parseRetryAfterMs(response.headers.get('Retry-After'));
      const delayMs = retryAfterMs ?? DEFAULT_RETRY_BASE_DELAY_MS * 2 ** attempt;
      if (activeLimiter) {
        activeLimiter.notifyRateLimited(delayMs);
      }

      if (attempt < DEFAULT_MAX_RETRIES) {
        if (!activeLimiter) {
          tracker.emitCooldown(delayMs, 'rate_limit');
          try {
            await abortableSleep(delayMs, signal);
          } catch (err) {
            if (signal?.aborted || isAbortException(err)) {
              throw new TornApiError('Request cancelled.', { kind: 'aborted', cause: err });
            }
            throw err;
          } finally {
            tracker.clearCooldown();
          }
        }
        continue;
      }

      throw mapArmoryNewsError(tornErr?.code ?? 5, tornErr?.message, response.status);
    }

    if (tornErr) {
      throw mapArmoryNewsError(tornErr.code, tornErr.message, response.status);
    }

    if (!response.ok) {
      throw mapArmoryNewsError(undefined, response.statusText || undefined, response.status);
    }

    const root = asRecord(parsedBody);
    if (!root) {
      throw new TornApiError('Received an unexpected response from Torn.', {
        kind: 'api_error',
        status: response.status,
      });
    }

    return root;
  }
}

function createEmptyMeta(factionId: number): ArmoryLedgerMeta {
  return {
    factionId,
    oldestSyncedTs: null,
    newestSyncedTs: null,
    fullHistoryComplete: false,
    coveredRanges: [],
    totalEvents: 0,
    updatedAt: Date.now(),
  };
}

function resolveForwardNextCursor(params: {
  cursorFrom: number;
  toTs: number;
  fromBound: number;
  pageCount: number;
  newCount: number;
  pageMaxTs: number | null;
  linkFrom: number | null;
}): number | null {
  const { cursorFrom, toTs, pageCount, newCount, pageMaxTs, linkFrom } = params;

  if (pageCount === 0) return null;

  if (newCount === 0) {
    if (
      pageCount >= ARMORY_NEWS_PAGE_LIMIT &&
      pageMaxTs !== null &&
      pageMaxTs === cursorFrom &&
      pageMaxTs < toTs
    ) {
      return pageMaxTs + 1;
    }
    return null;
  }

  let nextFrom: number | null = null;
  if (pageCount >= ARMORY_NEWS_PAGE_LIMIT) {
    if (pageMaxTs !== null && pageMaxTs > cursorFrom) {
      nextFrom = pageMaxTs;
    } else if (pageMaxTs !== null) {
      nextFrom = pageMaxTs + 1;
    } else if (linkFrom !== null && linkFrom > cursorFrom) {
      nextFrom = linkFrom;
    }
  } else if (linkFrom !== null) {
    if (linkFrom > cursorFrom) {
      nextFrom = linkFrom;
    } else if (pageMaxTs !== null && pageMaxTs > cursorFrom) {
      nextFrom = pageMaxTs;
    } else if (pageMaxTs !== null) {
      nextFrom = pageMaxTs + 1;
    }
  } else {
    return null;
  }

  if (nextFrom === null || nextFrom <= cursorFrom || nextFrom > toTs) {
    return null;
  }
  return nextFrom;
}

export async function fetchWarArmoryWindow(
  options: ArmoryNewsClientOptions & { fromTs: number; toTs: number },
): Promise<WarArmoryWindowResult> {
  const { factionId, fromTs, toTs, db } = options;
  assertValidFactionId(factionId);
  if (
    !Number.isSafeInteger(fromTs) ||
    !Number.isSafeInteger(toTs) ||
    fromTs < 0 ||
    toTs < fromTs
  ) {
    throw new TornApiError('Invalid time range for armory news.', { kind: 'api_error' });
  }

  const optedIn = Boolean(db?.isStorageOptedIn());
  if (optedIn && db) {
    const existingMeta = await db.getArmoryLedgerMeta(factionId);
    if (existingMeta && isRangeCovered(existingMeta.coveredRanges, fromTs, toTs)) {
      const cachedEvents = await db.getArmoryLedgerEventsInRange(factionId, fromTs, toTs);
      options.onProgress?.({
        mode: 'war-window',
        pagesLoaded: 0,
        eventsFetched: cachedEvents.length,
        totalSavedEvents: existingMeta.totalEvents,
        oldestTsReached: existingMeta.oldestSyncedTs,
        newestTsReached: existingMeta.newestSyncedTs,
        cooldownWaitMs: null,
        message: 'Loaded armory history from saved browser data.',
      });
      return {
        events: cachedEvents,
        fromCache: true,
        meta: existingMeta,
      };
    }
  }

  const activeLimiter = resolveRateLimiter(options);
  const tracker = createProgressTracker('war-window', activeLimiter, options.onProgress);
  const maxPages =
    options.maxPages !== undefined && Number.isFinite(options.maxPages)
      ? Math.max(1, Math.floor(options.maxPages))
      : Number.POSITIVE_INFINITY;

  const byId = new Map<string, ArmoryLedgerEvent>();
  const seenIds = new Set<string>();
  let cursorFrom = fromTs;
  let pagesLoaded = 0;
  let oldestTsReached: number | null = null;
  let newestTsReached: number | null = null;
  let windowCompleted = false;

  try {
    while (pagesLoaded < maxPages && cursorFrom <= toTs) {
      const url = buildArmoryNewsUrl({
        direction: 'asc',
        from: cursorFrom,
        to: toTs,
      });
      const data = await fetchArmoryNewsPage(
        url,
        'foreground',
        options,
        activeLimiter,
        tracker,
      );
      pagesLoaded += 1;

      const rawEntries = extractRawNewsEntries(data);
      const pageEvents = rawEntries.map(parseArmoryNewsEntry);
      let newCount = 0;
      let pageMaxTs: number | null = null;

      for (const event of pageEvents) {
        if (!seenIds.has(event.id)) {
          seenIds.add(event.id);
          newCount += 1;
        }
        byId.set(event.id, event);
        if (oldestTsReached === null || event.timestamp < oldestTsReached) {
          oldestTsReached = event.timestamp;
        }
        if (newestTsReached === null || event.timestamp > newestTsReached) {
          newestTsReached = event.timestamp;
        }
        if (pageMaxTs === null || event.timestamp > pageMaxTs) {
          pageMaxTs = event.timestamp;
        }
      }

      const linkFrom = extractDirectionalLinkCursor(data, 'asc', {
        from: fromTs,
        to: toTs,
      });
      const nextFrom = resolveForwardNextCursor({
        cursorFrom,
        toTs,
        fromBound: fromTs,
        pageCount: pageEvents.length,
        newCount,
        pageMaxTs,
        linkFrom,
      });

      tracker.emit({
        pagesLoaded,
        eventsFetched: byId.size,
        totalSavedEvents: byId.size,
        oldestTsReached,
        newestTsReached,
        cooldownWaitMs: null,
        message: `Loaded armory news page ${pagesLoaded} (${byId.size} entries)…`,
      });

      if (nextFrom === null) {
        windowCompleted = true;
        break;
      }

      cursorFrom = nextFrom;
    }
  } finally {
    tracker.dispose();
  }

  const allFetchedEvents = [...byId.values()].sort(compareArmoryEvents);

  if (db?.isStorageOptedIn()) {
    const coveredRange = windowCompleted
      ? { from: fromTs, to: toTs }
      : newestTsReached !== null && newestTsReached >= fromTs
        ? { from: fromTs, to: Math.min(toTs, newestTsReached) }
        : undefined;
    const savedMeta = await db.putArmoryLedgerBatch(factionId, allFetchedEvents, {
      ...(coveredRange ? { addCoveredRange: coveredRange } : {}),
    });
    if (savedMeta) {
      const rangeEvents = await db.getArmoryLedgerEventsInRange(factionId, fromTs, toTs);
      return {
        events: rangeEvents,
        fromCache: false,
        meta: savedMeta,
      };
    }
  }

  const inRangeEvents = allFetchedEvents.filter(
    event => event.timestamp >= fromTs && event.timestamp <= toTs,
  );
  return {
    events: inRangeEvents,
    fromCache: false,
    meta: null,
  };
}

export async function syncIncrementalArmoryNews(
  options: ArmoryNewsClientOptions,
): Promise<IncrementalArmorySyncResult> {
  const { factionId, db } = options;
  assertValidFactionId(factionId);

  if (!db || !db.isStorageOptedIn()) {
    throw new Error('Turn on browser saving first before checking for new armory entries.');
  }

  const nowTs = Math.max(0, Math.floor(options.nowTs ?? Date.now() / 1000));
  const initialMeta = await db.getArmoryLedgerMeta(factionId);
  const initialTotal = initialMeta?.totalEvents ?? 0;
  const fromTs = Math.max(0, (initialMeta?.newestSyncedTs ?? nowTs) - INCREMENTAL_OVERLAP_SECONDS);
  const toTs = Math.max(fromTs, nowTs);

  const overlapExisting = await db.getArmoryLedgerEventsInRange(factionId, fromTs, toTs);
  const seenIds = new Set<string>(overlapExisting.map(e => e.id));

  const activeLimiter = resolveRateLimiter(options);
  const tracker = createProgressTracker('incremental', activeLimiter, options.onProgress);
  const maxPages =
    options.maxPages !== undefined && Number.isFinite(options.maxPages)
      ? Math.max(1, Math.floor(options.maxPages))
      : Number.POSITIVE_INFINITY;

  let latestMeta: ArmoryLedgerMeta = initialMeta ?? createEmptyMeta(factionId);
  let cursorFrom = fromTs;
  let pagesLoaded = 0;
  let eventsFetched = 0;
  let reachedEnd = false;

  try {
    while (pagesLoaded < maxPages && cursorFrom <= toTs) {
      if (!db.isStorageOptedIn()) {
        break;
      }
      const url = buildArmoryNewsUrl({
        direction: 'asc',
        from: cursorFrom,
        to: toTs,
      });
      const data = await fetchArmoryNewsPage(
        url,
        'foreground',
        options,
        activeLimiter,
        tracker,
      );
      pagesLoaded += 1;

      const rawEntries = extractRawNewsEntries(data);
      const pageEvents = rawEntries.map(parseArmoryNewsEntry);
      let newCount = 0;
      let pageMaxTs: number | null = null;

      for (const event of pageEvents) {
        if (!seenIds.has(event.id)) {
          seenIds.add(event.id);
          newCount += 1;
        }
        if (pageMaxTs === null || event.timestamp > pageMaxTs) {
          pageMaxTs = event.timestamp;
        }
      }
      eventsFetched += newCount;

      const linkFrom = extractDirectionalLinkCursor(data, 'asc', {
        from: fromTs,
        to: toTs,
      });
      const nextFrom = resolveForwardNextCursor({
        cursorFrom,
        toTs,
        fromBound: fromTs,
        pageCount: pageEvents.length,
        newCount,
        pageMaxTs,
        linkFrom,
      });

      reachedEnd = nextFrom === null;
      const coveredRange = reachedEnd
        ? { from: fromTs, to: toTs }
        : pageMaxTs !== null && pageMaxTs >= fromTs
          ? { from: fromTs, to: Math.min(toTs, pageMaxTs) }
          : undefined;

      const savedMeta = await db.putArmoryLedgerBatch(factionId, pageEvents, {
        ...(coveredRange ? { addCoveredRange: coveredRange } : {}),
      });
      if (!savedMeta) {
        break;
      }
      latestMeta = savedMeta;

      tracker.emit({
        pagesLoaded,
        eventsFetched,
        totalSavedEvents: latestMeta.totalEvents,
        oldestTsReached: latestMeta.oldestSyncedTs,
        newestTsReached: latestMeta.newestSyncedTs,
        cooldownWaitMs: null,
        message: reachedEnd
          ? `Finished checking for new armory entries (${latestMeta.totalEvents} saved).`
          : `Checking for new armory entries (page ${pagesLoaded})…`,
      });

      if (reachedEnd || nextFrom === null) {
        break;
      }
      cursorFrom = nextFrom;
    }

    if (shouldIncludeRewardCategories(options) && db.isStorageOptedIn() && !options.signal?.aborted) {
      const pagesLoadedRef = { count: pagesLoaded };
      const eventsFetchedRef = { count: eventsFetched };
      const latestMetaRef = { meta: latestMeta };
      await syncSupplementaryRewardCategories({
        mode: 'incremental',
        factionId,
        db,
        options,
        activeLimiter,
        tracker,
        priority: 'foreground',
        fromTs,
        toTs,
        pagesLoadedRef,
        eventsFetchedRef,
        latestMetaRef,
      });
      latestMeta = latestMetaRef.meta;
    }
  } finally {
    tracker.dispose();
  }

  const addedCount = Math.max(0, latestMeta.totalEvents - initialTotal);
  return {
    meta: latestMeta,
    addedCount,
  };
}

export async function runArmoryHistoricalBackfill(
  options: ArmoryNewsClientOptions,
): Promise<ArmoryHistoricalBackfillResult> {
  const { factionId, db } = options;
  assertValidFactionId(factionId);

  if (!db || !db.isStorageOptedIn()) {
    throw new Error('Turn on browser saving first before loading all historical armory data.');
  }

  const nowTs = Math.max(0, Math.floor(options.nowTs ?? Date.now() / 1000));
  let latestMeta: ArmoryLedgerMeta =
    (await db.getArmoryLedgerMeta(factionId)) ?? createEmptyMeta(factionId);

  if (options.signal?.aborted) {
    return { meta: latestMeta, completed: false, paused: true };
  }

  const maxPages =
    options.maxPages !== undefined && Number.isFinite(options.maxPages)
      ? Math.max(1, Math.floor(options.maxPages))
      : Number.POSITIVE_INFINITY;

  const forceFullReload = Boolean(options.forceFullReload);

  // Step 1 (optional top-up): capture newer entries first if we already synced up to some timestamp
  if (
    !forceFullReload &&
    latestMeta.newestSyncedTs !== null &&
    !isRangeCovered(latestMeta.coveredRanges, latestMeta.newestSyncedTs, nowTs)
  ) {
    try {
      const topUp = await syncIncrementalArmoryNews({
        ...options,
        nowTs,
      });
      latestMeta = topUp.meta;
    } catch (err) {
      if (options.signal?.aborted || isAbortException(err)) {
        const refreshed = (await db.getArmoryLedgerMeta(factionId)) ?? latestMeta;
        return { meta: refreshed, completed: false, paused: true };
      }
      throw err;
    }
  }

  if (!forceFullReload && latestMeta.fullHistoryComplete) {
    return { meta: latestMeta, completed: true, paused: false };
  }

  if (options.signal?.aborted) {
    return { meta: latestMeta, completed: false, paused: true };
  }

  // Step 2: walk backward from oldestSyncedTs (or nowTs on first run / forceFullReload)
  const activeLimiter = resolveRateLimiter(options);
  const tracker = createProgressTracker('backfill', activeLimiter, options.onProgress);

  let cursorTo = forceFullReload ? nowTs : (latestMeta.oldestSyncedTs ?? nowTs);
  let cursorNanostamp: string | null = null;
  const seenNanostamps = new Set<string>();
  const boundaryExisting =
    !forceFullReload && cursorTo > 0
      ? await db.getArmoryLedgerEventsInRange(factionId, cursorTo, cursorTo)
      : [];
  const seenIds = new Set<string>(boundaryExisting.map(e => e.id));

  let pagesLoaded = 0;
  let eventsFetched = 0;

  try {
    while (pagesLoaded < maxPages && (cursorNanostamp !== null || cursorTo > 0)) {
      if (options.signal?.aborted || !db.isStorageOptedIn()) {
        return { meta: latestMeta, completed: false, paused: true };
      }

      const url = buildArmoryNewsUrl({
        direction: 'desc',
        ...(cursorNanostamp ? { nanostamp: cursorNanostamp } : { to: cursorTo }),
      });

      let data: Record<string, unknown>;
      try {
        data = await fetchArmoryNewsPage(
          url,
          'backfill',
          options,
          activeLimiter,
          tracker,
        );
      } catch (err) {
        if (options.signal?.aborted || isAbortException(err)) {
          return { meta: latestMeta, completed: false, paused: true };
        }
        throw err;
      }

      if (!db.isStorageOptedIn()) {
        return { meta: latestMeta, completed: false, paused: true };
      }

      pagesLoaded += 1;
      const rawEntries = extractRawNewsEntries(data);
      const pageEvents = rawEntries.map(parseArmoryNewsEntry);

      if (pageEvents.length === 0) {
        if (shouldIncludeRewardCategories(options)) {
          const pagesLoadedRef = { count: pagesLoaded };
          const eventsFetchedRef = { count: eventsFetched };
          const latestMetaRef = { meta: latestMeta };
          const sup = await syncSupplementaryRewardCategories({
            mode: 'backfill',
            factionId,
            db,
            options,
            activeLimiter,
            tracker,
            priority: 'backfill',
            pagesLoadedRef,
            eventsFetchedRef,
            latestMetaRef,
          });
          pagesLoaded = pagesLoadedRef.count;
          eventsFetched = eventsFetchedRef.count;
          latestMeta = latestMetaRef.meta;
          if (sup.paused) {
            return { meta: latestMeta, completed: false, paused: true };
          }
        }
        const doneTop = Math.max(cursorTo, latestMeta.newestSyncedTs ?? nowTs);
        const finalMeta = await db.putArmoryLedgerBatch(factionId, [], {
          fullHistoryComplete: true,
          addCoveredRange: { from: 0, to: doneTop },
        });
        if (!finalMeta) {
          return { meta: latestMeta, completed: false, paused: true };
        }
        latestMeta = finalMeta;
        tracker.emit({
          pagesLoaded,
          eventsFetched,
          totalSavedEvents: latestMeta.totalEvents,
          oldestTsReached: latestMeta.oldestSyncedTs,
          newestTsReached: latestMeta.newestSyncedTs,
          cooldownWaitMs: null,
          message: `Finished loading all armory history (${latestMeta.totalEvents} entries saved).`,
        });
        return { meta: latestMeta, completed: true, paused: false };
      }

      let newCount = 0;
      let minTs: number | null = null;
      let maxTs: number | null = null;

      for (const event of pageEvents) {
        if (!seenIds.has(event.id)) {
          seenIds.add(event.id);
          newCount += 1;
        }
        if (minTs === null || event.timestamp < minTs) minTs = event.timestamp;
        if (maxTs === null || event.timestamp > maxTs) maxTs = event.timestamp;
      }
      eventsFetched += newCount;

      const nextNano = extractDirectionalNanostamp(data, 'desc');
      const linkTo = extractDirectionalLinkCursor(data, 'desc', {
        to: cursorTo,
      });

      // Prefer Torn's exact sub-second nanostamp cursor when available so dense same-second
      // bulk deposits are never truncated across page boundaries. Otherwise fall back to
      // strict monotonic second-precision `to` pagination.
      let reachedEnd = false;
      let nextNanostamp: string | null = null;
      let nextTo: number | null = null;

      if (nextNano && !seenNanostamps.has(nextNano)) {
        seenNanostamps.add(nextNano);
        nextNanostamp = nextNano;
        nextTo = minTs ?? cursorTo;
      } else if (newCount === 0) {
        if (
          pageEvents.length >= ARMORY_NEWS_PAGE_LIMIT &&
          minTs !== null &&
          minTs === cursorTo &&
          minTs > 1
        ) {
          // Dense single-second burst at cursorTo: step strictly older by 1s to recover earlier entries.
          nextTo = minTs - 1;
        } else {
          reachedEnd = true;
        }
      } else if (pageEvents.length >= ARMORY_NEWS_PAGE_LIMIT) {
        if (minTs !== null && minTs < cursorTo) {
          // Overlap at minTs first so sibling entries sharing minTs are never skipped.
          nextTo = minTs;
        } else if (minTs !== null && minTs > 1) {
          nextTo = minTs - 1;
        } else {
          reachedEnd = true;
        }
      } else if (linkTo !== null) {
        if (linkTo < cursorTo) {
          nextTo = linkTo;
        } else if (minTs !== null && minTs < cursorTo) {
          nextTo = minTs;
        } else if (minTs !== null && minTs > 1) {
          nextTo = minTs - 1;
        } else {
          reachedEnd = true;
        }
      } else {
        reachedEnd = true;
      }

      if (
        !reachedEnd &&
        nextNanostamp === null &&
        (nextTo === null || nextTo <= 0 || nextTo >= cursorTo)
      ) {
        reachedEnd = true;
      }

      const nextOldestTs =
        minTs !== null
          ? latestMeta.oldestSyncedTs !== null
            ? Math.min(latestMeta.oldestSyncedTs, minTs)
            : minTs
          : latestMeta.oldestSyncedTs;
      const nextNewestTs =
        maxTs !== null
          ? latestMeta.newestSyncedTs !== null
            ? Math.max(latestMeta.newestSyncedTs, maxTs)
            : maxTs
          : latestMeta.newestSyncedTs;

      const coveredRange = reachedEnd
        ? { from: 0, to: Math.max(cursorTo, nextNewestTs ?? nowTs) }
        : { from: Math.min(cursorTo, minTs ?? cursorTo), to: cursorTo };

      const savedMeta = await db.putArmoryLedgerBatch(factionId, pageEvents, {
        oldestSyncedTs: nextOldestTs,
        newestSyncedTs: nextNewestTs,
        fullHistoryComplete: reachedEnd && !shouldIncludeRewardCategories(options) ? true : undefined,
        addCoveredRange: coveredRange,
      });

      if (!savedMeta) {
        return { meta: latestMeta, completed: false, paused: true };
      }

      latestMeta = savedMeta;
      tracker.emit({
        pagesLoaded,
        eventsFetched,
        totalSavedEvents: latestMeta.totalEvents,
        oldestTsReached: latestMeta.oldestSyncedTs,
        newestTsReached: latestMeta.newestSyncedTs,
        cooldownWaitMs: null,
        message: reachedEnd && !shouldIncludeRewardCategories(options)
          ? `Finished loading all armory history (${latestMeta.totalEvents} entries saved).`
          : `Loaded page ${pagesLoaded} (${latestMeta.totalEvents} entries saved)…`,
      });

      if (reachedEnd) {
        if (shouldIncludeRewardCategories(options)) {
          const pagesLoadedRef = { count: pagesLoaded };
          const eventsFetchedRef = { count: eventsFetched };
          const latestMetaRef = { meta: latestMeta };
          const sup = await syncSupplementaryRewardCategories({
            mode: 'backfill',
            factionId,
            db,
            options,
            activeLimiter,
            tracker,
            priority: 'backfill',
            pagesLoadedRef,
            eventsFetchedRef,
            latestMetaRef,
          });
          pagesLoaded = pagesLoadedRef.count;
          eventsFetched = eventsFetchedRef.count;
          latestMeta = latestMetaRef.meta;
          if (sup.paused) {
            return { meta: latestMeta, completed: false, paused: true };
          }
          const finalMeta = await db.putArmoryLedgerBatch(factionId, [], {
            fullHistoryComplete: true,
            addCoveredRange: coveredRange,
          });
          if (finalMeta) {
            latestMeta = finalMeta;
          }
          tracker.emit({
            pagesLoaded,
            eventsFetched,
            totalSavedEvents: latestMeta.totalEvents,
            oldestTsReached: latestMeta.oldestSyncedTs,
            newestTsReached: latestMeta.newestSyncedTs,
            cooldownWaitMs: null,
            message: `Finished loading all armory history (${latestMeta.totalEvents} entries saved).`,
          });
        }
        return { meta: latestMeta, completed: true, paused: false };
      }

      cursorNanostamp = nextNanostamp;
      if (nextTo !== null) {
        cursorTo = nextTo;
      }
    }
  } finally {
    tracker.dispose();
  }

  return { meta: latestMeta, completed: false, paused: true };
}
