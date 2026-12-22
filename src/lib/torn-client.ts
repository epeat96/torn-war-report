import { flattenAttackToDrizzle, flattenReviveToDrizzle } from './import-mappers';
import { getFromParam, getNextUrl, isExhausted, validatePaginationUrl } from './torn-pagination';
import { sharedTornRateLimiter, type TornRateLimiter } from './torn-rate-limiter';
import type { RawAttack, RawRevive } from './warMetrics';

export const TORN_API_BASE_URL = 'https://api.torn.com/v2';
export const DEFAULT_PACING_MS = 650;
export const DEFAULT_MAX_RETRIES = 4;
export const DEFAULT_RETRY_BASE_DELAY_MS = 1000;
const ATTACKS_PAGE_LIMIT = 100;
const REVIVES_FULL_PAGE_LIMIT = 1000;

export type TornApiErrorKind =
  | 'invalid_key'
  | 'no_faction_access'
  | 'rate_limited'
  | 'network'
  | 'aborted'
  | 'api_error';

export class TornApiError extends Error {
  readonly kind: TornApiErrorKind;
  readonly code?: number;
  readonly status?: number;

  constructor(
    message: string,
    options: {
      kind: TornApiErrorKind;
      code?: number;
      status?: number;
      cause?: unknown;
    },
  ) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'TornApiError';
    this.kind = options.kind;
    this.code = options.code;
    this.status = options.status;
  }
}

export interface TornUserSession {
  userId: number;
  userName: string;
  factionId: number;
  factionName: string;
}

export interface RankedWarSummary {
  warId: number;
  start: number;
  end: number;
  isLive: boolean;
  target: number;
  winnerId: number | null;
  ourFactionId: number;
  ourFactionName: string;
  ourScore: number;
  opposingFactionId: number;
  opposingFactionName: string;
  opposingScore: number;
}

export interface FactionRosterMember {
  id: number;
  name: string;
  position: string;
  level?: number;
}

export interface FetchProgress {
  phase: 'attacks' | 'revives' | 'chains';
  page: number;
  rowsFetched: number;
  message: string;
}

export interface RankedWarRewardItem {
  id: number;
  name: string;
  quantity: number;
}

export interface RankedWarFactionRewards {
  respect: number;
  points: number;
  items: RankedWarRewardItem[];
}

export interface RankedWarReportMember {
  id: number;
  name: string;
  level: number | null;
  attacks: number;
  score: number;
}

export interface RankedWarReportFaction {
  id: number;
  name: string;
  score: number;
  attacks: number;
  rankBefore: string | null;
  rankAfter: string | null;
  rewards: RankedWarFactionRewards;
  members: RankedWarReportMember[];
}

export interface RankedWarReport {
  warId: number;
  start: number;
  end: number;
  isLive: boolean;
  target: number;
  winnerId: number | null;
  forfeit: boolean;
  factions: RankedWarReportFaction[];
}

export interface FactionChainSummary {
  id: number;
  chain: number;
  respect: number;
  start: number;
  end: number;
}

export interface ChainReportAttacker {
  id: number;
  attacks: {
    total: number;
    leave: number;
    mug: number;
    hospitalize: number;
    assists: number;
    retaliations: number;
    overseas: number;
    draws: number;
    escape: number;
    losses: number;
  };
  respect: {
    total: number;
    average: number;
    best: number;
  };
}

export interface ChainReportBonus {
  attackerId: number;
  defenderId: number;
  chain: number;
  respect: number;
}

export interface ChainReport {
  id: number;
  factionId: number;
  start: number;
  end: number;
  details: {
    chain: number;
    respect: number;
    members: number;
    targets: number;
    war: number;
    best: number;
    leave: number;
    mug: number;
    hospitalize: number;
    assists: number;
    retaliations: number;
    overseas: number;
    draws: number;
    escapes: number;
    losses: number;
  };
  bonuses: ChainReportBonus[];
  attackers: ChainReportAttacker[];
}

export interface ItemPriceQuote {
  itemId: number;
  name: string | null;
  averagePrice: number | null;
  lowestListingPrice: number | null;
  price: number | null;
  error?: string;
}

export interface WarRewardPricesResult {
  pointsPrice: number | null;
  pointsError?: string;
  items: Record<number, ItemPriceQuote>;
  hasErrors: boolean;
}

export interface FetchWarRewardPricesOptions extends TornClientOptions {
  includePointsPrice?: boolean;
}

export type ChainLoadStatus = 'pending' | 'loading' | 'loaded' | 'error' | 'mismatched';

export interface ChainLoadEntry {
  summary: FactionChainSummary;
  status: ChainLoadStatus;
  report: ChainReport | null;
  error: string | null;
  errorKind?: TornApiErrorKind;
  errorCode?: number;
  mismatchReason?: string | null;
  attempts: number;
}

export interface ProgressiveChainLoadState {
  entries: ChainLoadEntry[];
  total: number;
  completedCount: number;
  loadedCount: number;
  failedCount: number;
  mismatchedCount: number;
  isLoading: boolean;
  hasFailures: boolean;
  failedChainIds: number[];
}

export interface ProgressiveChainLoadOptions extends TornClientOptions {
  expectedFactionId?: number;
  previousState?: ProgressiveChainLoadState;
  retryOnlyFailed?: boolean;
  onUpdate?: (state: ProgressiveChainLoadState) => void;
  fetchChainReportFn?: (
    apiKey: string,
    chainId: number,
    opts: TornClientOptions,
  ) => Promise<ChainReport>;
}

export interface TornTimeRangeParams {
  from: number;
  to: number;
}

export interface TornClientOptions {
  fetchFn?: typeof fetch;
  signal?: AbortSignal;
  pacingMs?: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  onProgress?: (progress: FetchProgress) => void;
  sleepFn?: (ms: number, signal?: AbortSignal) => Promise<void>;
  rateLimiter?: TornRateLimiter | null;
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
  if (typeof DOMException !== 'undefined' && err instanceof DOMException && err.name === 'AbortError') return true;
  return false;
}

export function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new TornApiError('Request cancelled.', { kind: 'aborted' }));
  }
  if (ms <= 0) return Promise.resolve();

  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new TornApiError('Request cancelled.', { kind: 'aborted' }));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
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

function mapTornErrorPayload(
  code: number | undefined,
  apiMessage: string | undefined,
  status: number | undefined,
): TornApiError {
  if (code === 2) {
    return new TornApiError(
      'Invalid Torn API key (error 2). Verify that you pasted a valid Limited Access API key.',
      { kind: 'invalid_key', code, status },
    );
  }
  if (code === 7) {
    return new TornApiError(
      'Missing faction API access (error 7). Ask a faction leader or co-leader to grant Faction API access for your account.',
      { kind: 'no_faction_access', code, status },
    );
  }
  if (code === 5 || status === 429) {
    return new TornApiError(
      'Torn API rate limit reached (too many requests). Wait a moment and try again.',
      { kind: 'rate_limited', code: code ?? 5, status },
    );
  }

  const detail = apiMessage ? `${apiMessage}${code !== undefined ? ` (error ${code})` : ''}` : `HTTP ${status ?? 'unknown'}`;
  return new TornApiError(`Torn API request failed: ${detail}.`, {
    kind: 'api_error',
    code,
    status,
  });
}

function extractTornError(data: unknown): { code?: number; message?: string } | null {
  const root = asRecord(data);
  if (!root || !('error' in root) || root.error == null) return null;
  const errObj = asRecord(root.error);
  if (!errObj) {
    return { message: typeof root.error === 'string' ? root.error : 'Unknown Torn API error' };
  }
  const code = toFiniteNumber(errObj.code) ?? undefined;
  const message = typeof errObj.error === 'string' ? errObj.error : typeof errObj.message === 'string' ? errObj.message : undefined;
  return { code, message };
}

function normalizeApiKey(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    throw new TornApiError('Enter a Torn Limited Access API key to connect.', {
      kind: 'invalid_key',
    });
  }
  return trimmed;
}

function buildAuthHeaders(apiKey: string): Record<string, string> {
  return {
    Authorization: `ApiKey ${apiKey}`,
    'X-Http-Status-Codes': 'true',
    Accept: 'application/json',
  };
}

async function tornGetJson(url: string, apiKey: string, opts: TornClientOptions = {}): Promise<Record<string, unknown>> {
  const cleanKey = normalizeApiKey(apiKey);
  const fetchFn = opts.fetchFn ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new TornApiError('Fetch API is not available in this environment.', { kind: 'network' });
  }
  const sleepFn = opts.sleepFn ?? abortableSleep;
  const maxRetries = Math.max(0, opts.maxRetries ?? DEFAULT_MAX_RETRIES);
  const retryBaseDelayMs = Math.max(0, opts.retryBaseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS);
  const activeLimiter =
    opts.rateLimiter !== undefined
      ? opts.rateLimiter
      : opts.fetchFn === undefined
        ? sharedTornRateLimiter
        : null;
  const { signal } = opts;

  for (let attempt = 0; ; attempt++) {
    if (signal?.aborted) {
      throw new TornApiError('Request cancelled.', { kind: 'aborted' });
    }

    if (activeLimiter) {
      try {
        await activeLimiter.acquire('foreground', signal);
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
      throw new TornApiError(`Network error contacting Torn API: ${message}`, {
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
      const delayMs = retryAfterMs ?? retryBaseDelayMs * 2 ** attempt;
      activeLimiter?.notifyRateLimited(retryAfterMs ?? delayMs);
      if (attempt < maxRetries) {
        try {
          await sleepFn(delayMs, signal);
        } catch (err) {
          if (signal?.aborted || isAbortException(err)) {
            throw new TornApiError('Request cancelled.', { kind: 'aborted', cause: err });
          }
          throw err;
        }
        continue;
      }
      throw mapTornErrorPayload(tornErr?.code ?? 5, tornErr?.message, response.status);
    }

    if (tornErr) {
      throw mapTornErrorPayload(tornErr.code, tornErr.message, response.status);
    }

    if (!response.ok) {
      throw mapTornErrorPayload(undefined, response.statusText || undefined, response.status);
    }

    const root = asRecord(parsedBody);
    if (!root) {
      throw new TornApiError('Unexpected non-object JSON response from Torn API.', {
        kind: 'api_error',
        status: response.status,
      });
    }

    return root;
  }
}

function validateRevivesFullPaginationUrl(next: string, range: TornTimeRangeParams): string {
  const expected = `${TORN_API_BASE_URL}/faction/revivesFull`;
  let url: URL;
  try {
    url = new URL(next, expected);
  } catch {
    throw new TornApiError('Invalid Torn pagination URL.', { kind: 'api_error' });
  }

  if (
    url.origin !== 'https://api.torn.com' ||
    (url.pathname !== '/v2/faction/revivesFull' && url.pathname !== '/v2/faction/revives') ||
    url.username ||
    url.password ||
    url.hash
  ) {
    throw new TornApiError('Invalid Torn pagination origin or endpoint.', { kind: 'api_error' });
  }

  const cursors = url.searchParams.getAll('from');
  const cursor = Number(cursors[0]);
  if (
    cursors.length !== 1 ||
    !/^\d+$/.test(cursors[0]) ||
    !Number.isSafeInteger(cursor) ||
    cursor < range.from
  ) {
    throw new TornApiError('Invalid Torn pagination cursor.', { kind: 'api_error' });
  }

  const trusted = new URL(expected);
  trusted.search = new URLSearchParams({
    from: String(cursor),
    to: String(range.to),
    sort: 'ASC',
    limit: String(REVIVES_FULL_PAGE_LIMIT),
  }).toString();
  return trusted.toString();
}

function validateTimeRange(params: TornTimeRangeParams): TornTimeRangeParams {
  if (
    !Number.isSafeInteger(params.from) ||
    !Number.isSafeInteger(params.to) ||
    params.from <= 0 ||
    params.to <= params.from
  ) {
    throw new TornApiError('Invalid time range: "to" must be a Unix timestamp greater than "from".', {
      kind: 'api_error',
    });
  }
  return { from: params.from, to: params.to };
}

function extractCollection(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  const record = asRecord(value);
  if (!record) return [];
  return Object.entries(record).map(([key, item]) => {
    const obj = asRecord(item);
    if (!obj) return item;
    if (obj.id !== undefined) return obj;
    const numericId = toFiniteNumber(key);
    return numericId !== null ? { id: numericId, ...obj } : obj;
  });
}

export async function validateApiKey(apiKey: string, opts: TornClientOptions = {}): Promise<TornUserSession> {
  const url = `${TORN_API_BASE_URL}/user?selections=basic,faction`;
  const data = await tornGetJson(url, apiKey, opts);

  const profile = asRecord(data.profile) ?? asRecord(data.basic) ?? data;
  const faction = asRecord(data.faction);

  const userId = toFiniteNumber(profile.id ?? profile.player_id ?? data.id ?? data.player_id);
  const rawUserName = profile.name ?? data.name;
  const userName = typeof rawUserName === 'string' && rawUserName.trim() ? rawUserName.trim() : null;

  const factionId = toFiniteNumber(faction?.id ?? faction?.faction_id);
  const rawFactionName = faction?.name ?? faction?.faction_name;
  const factionName = typeof rawFactionName === 'string' && rawFactionName.trim() ? rawFactionName.trim() : null;

  if (userId === null || userId <= 0 || !userName) {
    throw new TornApiError('Unable to read player profile from Torn API response.', { kind: 'api_error' });
  }

  if (factionId === null || factionId <= 0 || !factionName) {
    throw new TornApiError(
      'This Torn account is not currently in a faction, or faction details were unavailable.',
      { kind: 'no_faction_access' },
    );
  }

  return {
    userId,
    userName,
    factionId,
    factionName,
  };
}

interface ParsedWarFaction {
  id: number;
  name: string;
  score: number;
}

function parseWarFactions(rawFactions: unknown): ParsedWarFaction[] {
  if (Array.isArray(rawFactions)) {
    const result: ParsedWarFaction[] = [];
    for (const item of rawFactions) {
      const rec = asRecord(item);
      if (!rec) continue;
      const id = toFiniteNumber(rec.id ?? rec.faction_id);
      if (id === null) continue;
      const name = typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : `Faction #${id}`;
      const score = toFiniteNumber(rec.score) ?? 0;
      result.push({ id, name, score });
    }
    return result;
  }

  const map = asRecord(rawFactions);
  if (!map) return [];
  const result: ParsedWarFaction[] = [];
  for (const [key, item] of Object.entries(map)) {
    const rec = asRecord(item);
    if (!rec) continue;
    const id = toFiniteNumber(rec.id ?? rec.faction_id ?? key);
    if (id === null) continue;
    const name = typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : `Faction #${id}`;
    const score = toFiniteNumber(rec.score) ?? 0;
    result.push({ id, name, score });
  }
  return result;
}

export async function fetchRankedWars(
  apiKey: string,
  ourFactionId: number,
  opts: TornClientOptions = {},
): Promise<RankedWarSummary[]> {
  const url = `${TORN_API_BASE_URL}/faction/rankedwars?limit=20`;
  const data = await tornGetJson(url, apiKey, opts);

  const rawEntries: Array<{ fallbackId: number | null; record: Record<string, unknown> }> = [];
  const rawWars = data.rankedwars;
  if (Array.isArray(rawWars)) {
    for (const item of rawWars) {
      const record = asRecord(item);
      if (record) rawEntries.push({ fallbackId: null, record });
    }
  } else {
    const map = asRecord(rawWars);
    if (map) {
      for (const [key, item] of Object.entries(map)) {
        const record = asRecord(item);
        if (record) rawEntries.push({ fallbackId: toFiniteNumber(key), record });
      }
    }
  }

  const summaries: RankedWarSummary[] = [];

  for (const { fallbackId, record } of rawEntries) {
    const warMeta = asRecord(record.war) ?? record;
    const warId = toFiniteNumber(record.id ?? warMeta.id ?? fallbackId);
    const start = toFiniteNumber(warMeta.start ?? record.start);
    if (warId === null || start === null) continue;

    const rawEnd = toFiniteNumber(warMeta.end ?? record.end);
    const end = rawEnd !== null && rawEnd > 0 ? rawEnd : 0;
    const isLive = end === 0;
    const target = toFiniteNumber(warMeta.target ?? record.target) ?? 0;

    const rawWinner = toFiniteNumber(warMeta.winner ?? record.winner);
    const winnerId = rawWinner !== null && rawWinner > 0 ? rawWinner : null;

    const factions = parseWarFactions(record.factions);
    const ours = factions.find((f) => f.id === ourFactionId) ?? factions[0];
    const opponent = factions.find((f) => f.id !== (ours?.id ?? ourFactionId)) ?? factions[1];

    summaries.push({
      warId,
      start,
      end,
      isLive,
      target,
      winnerId,
      ourFactionId: ours?.id ?? ourFactionId,
      ourFactionName: ours?.name ?? `Faction #${ourFactionId}`,
      ourScore: ours?.score ?? 0,
      opposingFactionId: opponent?.id ?? 0,
      opposingFactionName: opponent?.name ?? 'Unknown opponent',
      opposingScore: opponent?.score ?? 0,
    });
  }

  summaries.sort((a, b) => {
    if (a.isLive !== b.isLive) return a.isLive ? -1 : 1;
    if (b.start !== a.start) return b.start - a.start;
    return b.warId - a.warId;
  });

  return summaries;
}

export async function fetchFactionMembers(
  apiKey: string,
  factionId: number,
  opts: TornClientOptions = {},
): Promise<FactionRosterMember[]> {
  if (!Number.isSafeInteger(factionId) || factionId <= 0) {
    throw new TornApiError('Invalid faction ID for roster lookup.', { kind: 'api_error' });
  }

  const url = `${TORN_API_BASE_URL}/faction/${factionId}/members`;
  const data = await tornGetJson(url, apiKey, opts);
  const rawMembers = extractCollection(data.members);

  const members: FactionRosterMember[] = [];
  for (const item of rawMembers) {
    const rec = asRecord(item);
    if (!rec) continue;
    const id = toFiniteNumber(rec.id);
    if (id === null || id <= 0) continue;
    const name = typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : `Player #${id}`;
    const position = typeof rec.position === 'string' && rec.position.trim() ? rec.position.trim() : 'Member';
    const level = toFiniteNumber(rec.level);
    members.push(level !== null ? { id, name, position, level } : { id, name, position });
  }

  return members;
}

export async function fetchFactionAttacks(
  apiKey: string,
  params: TornTimeRangeParams,
  opts: TornClientOptions = {},
): Promise<RawAttack[]> {
  const range = validateTimeRange(params);
  const pacingMs = Math.max(0, opts.pacingMs ?? DEFAULT_PACING_MS);
  const sleepFn = opts.sleepFn ?? abortableSleep;

  let currentUrl = `${TORN_API_BASE_URL}/faction/attacks?${new URLSearchParams({
    from: String(range.from),
    to: String(range.to),
    sort: 'ASC',
    limit: String(ATTACKS_PAGE_LIMIT),
  }).toString()}`;

  const byId = new Map<number, RawAttack>();
  let page = 0;

  while (true) {
    const previousFrom = getFromParam(currentUrl);
    const data = await tornGetJson(currentUrl, apiKey, opts);
    page++;

    const rawItems = extractCollection(data.attacks);
    for (const item of rawItems) {
      const rec = asRecord(item);
      const itemId = rec ? toFiniteNumber(rec.id) : null;
      if (!rec || itemId === null) continue;
      const flattened = flattenAttackToDrizzle({
        ...rec,
        id: itemId,
      } as Parameters<typeof flattenAttackToDrizzle>[0]);
      byId.set(flattened.id, flattened);
    }

    opts.onProgress?.({
      phase: 'attacks',
      page,
      rowsFetched: byId.size,
      message: `Fetched attacks page ${page} (${byId.size} unique rows)`,
    });

    const rawNext = getNextUrl(data);
    if (!rawNext) break;

    const validatedNext = validatePaginationUrl(rawNext, 'attacks', range);
    if (isExhausted(validatedNext, range.to)) break;

    const nextFrom = getFromParam(validatedNext);
    if (nextFrom === null || (previousFrom !== null && nextFrom <= previousFrom)) break;

    currentUrl = validatedNext;

    if (pacingMs > 0) {
      try {
        await sleepFn(pacingMs, opts.signal);
      } catch (err) {
        if (opts.signal?.aborted || isAbortException(err)) {
          throw new TornApiError('Request cancelled.', { kind: 'aborted', cause: err });
        }
        throw err;
      }
    }
  }

  return Array.from(byId.values());
}

export async function fetchFactionRevivesFull(
  apiKey: string,
  params: TornTimeRangeParams,
  opts: TornClientOptions = {},
): Promise<RawRevive[]> {
  const range = validateTimeRange(params);
  const pacingMs = Math.max(0, opts.pacingMs ?? DEFAULT_PACING_MS);
  const sleepFn = opts.sleepFn ?? abortableSleep;

  let currentUrl = `${TORN_API_BASE_URL}/faction/revivesFull?${new URLSearchParams({
    from: String(range.from),
    to: String(range.to),
    sort: 'ASC',
    limit: String(REVIVES_FULL_PAGE_LIMIT),
  }).toString()}`;

  const byId = new Map<number, RawRevive>();
  let page = 0;

  while (true) {
    const previousFrom = getFromParam(currentUrl);
    const data = await tornGetJson(currentUrl, apiKey, opts);
    page++;

    const rawItems = extractCollection(data.revives);
    for (const item of rawItems) {
      const rec = asRecord(item);
      const itemId = rec ? toFiniteNumber(rec.id) : null;
      if (!rec || itemId === null) continue;
      const flattened = flattenReviveToDrizzle({
        ...rec,
        id: itemId,
      } as Parameters<typeof flattenReviveToDrizzle>[0]);
      byId.set(flattened.id, flattened);
    }

    opts.onProgress?.({
      phase: 'revives',
      page,
      rowsFetched: byId.size,
      message: `Fetched revives page ${page} (${byId.size} unique rows)`,
    });

    const rawNext = getNextUrl(data);
    if (!rawNext) break;

    const validatedNext = validateRevivesFullPaginationUrl(rawNext, range);
    if (isExhausted(validatedNext, range.to)) break;

    const nextFrom = getFromParam(validatedNext);
    if (nextFrom === null || (previousFrom !== null && nextFrom <= previousFrom)) break;

    currentUrl = validatedNext;

    if (pacingMs > 0) {
      try {
        await sleepFn(pacingMs, opts.signal);
      } catch (err) {
        if (opts.signal?.aborted || isAbortException(err)) {
          throw new TornApiError('Request cancelled.', { kind: 'aborted', cause: err });
        }
        throw err;
      }
    }
  }

  return Array.from(byId.values());
}

export function computeIncrementalFrom(
  windowFrom: number,
  cachedMaxTs: number | null | undefined,
): number {
  if (cachedMaxTs === null || cachedMaxTs === undefined || !Number.isFinite(cachedMaxTs)) {
    return windowFrom;
  }
  return Math.max(windowFrom, cachedMaxTs - 5);
}

export function mergeById<T extends { id: number }>(
  existing: readonly T[],
  incoming: readonly T[],
): T[] {
  const byId = new Map<number, T>();
  for (const item of existing) byId.set(item.id, item);
  for (const item of incoming) byId.set(item.id, item);
  return Array.from(byId.values());
}

function validateChainsPaginationUrl(next: string, range?: TornTimeRangeParams): string {
  const expected = `${TORN_API_BASE_URL}/faction/chains`;
  let url: URL;
  try {
    url = new URL(next, expected);
  } catch {
    throw new TornApiError('Invalid Torn pagination URL.', { kind: 'api_error' });
  }

  if (
    url.origin !== 'https://api.torn.com' ||
    url.pathname !== '/v2/faction/chains' ||
    url.username ||
    url.password ||
    url.hash
  ) {
    throw new TornApiError('Invalid Torn pagination origin or endpoint.', { kind: 'api_error' });
  }

  const cursors = url.searchParams.getAll('from');
  const cursor = Number(cursors[0]);
  if (
    cursors.length !== 1 ||
    !/^\d+$/.test(cursors[0]) ||
    !Number.isSafeInteger(cursor) ||
    (range && cursor < range.from)
  ) {
    throw new TornApiError('Invalid Torn pagination cursor.', { kind: 'api_error' });
  }

  const params = new URLSearchParams({
    from: String(cursor),
    sort: 'ASC',
    limit: '100',
  });
  if (range) {
    params.set('to', String(range.to));
  }
  const trusted = new URL(expected);
  trusted.search = params.toString();
  return trusted.toString();
}

function parseRewardItems(rawItems: unknown): RankedWarRewardItem[] {
  const collection = extractCollection(rawItems);
  const items: RankedWarRewardItem[] = [];
  for (const item of collection) {
    const rec = asRecord(item);
    if (!rec) continue;
    const id = toFiniteNumber(rec.id ?? rec.item_id);
    if (id === null || id <= 0) continue;
    const name = typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : `Item #${id}`;
    const quantity = toFiniteNumber(rec.quantity ?? rec.qty) ?? 1;
    items.push({ id, name, quantity });
  }
  return items;
}

function parseReportMembers(rawMembers: unknown): RankedWarReportMember[] {
  const collection = extractCollection(rawMembers);
  const members: RankedWarReportMember[] = [];
  for (const item of collection) {
    const rec = asRecord(item);
    if (!rec) continue;
    const id = toFiniteNumber(rec.id ?? rec.player_id);
    if (id === null || id <= 0) continue;
    const name = typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : `Player #${id}`;
    const level = toFiniteNumber(rec.level);
    const attacks = toFiniteNumber(rec.attacks) ?? 0;
    const score = toFiniteNumber(rec.score) ?? 0;
    members.push({ id, name, level, attacks, score });
  }
  return members;
}

function parseReportFactions(rawFactions: unknown): RankedWarReportFaction[] {
  const entries = extractCollection(rawFactions);
  const factions: RankedWarReportFaction[] = [];
  for (const item of entries) {
    const rec = asRecord(item);
    if (!rec) continue;
    const id = toFiniteNumber(rec.id ?? rec.faction_id);
    if (id === null || id <= 0) continue;
    const name = typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : `Faction #${id}`;
    const score = toFiniteNumber(rec.score) ?? 0;
    const attacks = toFiniteNumber(rec.attacks) ?? 0;
    const rankObj = asRecord(rec.rank);
    const rankBefore =
      typeof rankObj?.before === 'string'
        ? rankObj.before
        : typeof rec.rank_before === 'string'
          ? rec.rank_before
          : null;
    const rankAfter =
      typeof rankObj?.after === 'string'
        ? rankObj.after
        : typeof rec.rank_after === 'string'
          ? rec.rank_after
          : null;
    const rewardsObj = asRecord(rec.rewards);
    const rewards: RankedWarFactionRewards = {
      respect: toFiniteNumber(rewardsObj?.respect) ?? 0,
      points: toFiniteNumber(rewardsObj?.points) ?? 0,
      items: parseRewardItems(rewardsObj?.items),
    };
    const members = parseReportMembers(rec.members);
    factions.push({
      id,
      name,
      score,
      attacks,
      rankBefore,
      rankAfter,
      rewards,
      members,
    });
  }
  return factions;
}

/**
 * Fetches a single Ranked War report by war ID (`rankID`) from Torn API v2,
 * including faction scores, members, and war rewards (caches/items/points/respect).
 */
export async function fetchRankedWarReport(
  apiKey: string,
  warId: number,
  opts: TornClientOptions = {},
): Promise<RankedWarReport> {
  if (!Number.isSafeInteger(warId) || warId <= 0) {
    throw new TornApiError('Ranked War ID must be a positive whole number.', { kind: 'api_error' });
  }

  const url = `${TORN_API_BASE_URL}/faction/${warId}/rankedwarreport`;
  const data = await tornGetJson(url, apiKey, opts);

  const reportRoot = asRecord(data.rankedwarreport) ?? data;
  const warMeta = asRecord(reportRoot.war) ?? reportRoot;

  const resolvedId = toFiniteNumber(reportRoot.id ?? warMeta.id) ?? warId;
  const start = toFiniteNumber(warMeta.start ?? reportRoot.start);
  if (start === null || start <= 0) {
    throw new TornApiError(`Ranked War report #${warId} did not include a valid start timestamp.`, {
      kind: 'api_error',
    });
  }

  const rawEnd = toFiniteNumber(warMeta.end ?? reportRoot.end);
  const end = rawEnd !== null && rawEnd > 0 ? rawEnd : 0;
  const target = toFiniteNumber(warMeta.target ?? reportRoot.target) ?? 0;
  const rawWinner = toFiniteNumber(warMeta.winner ?? reportRoot.winner);
  const winnerId = rawWinner !== null && rawWinner > 0 ? rawWinner : null;
  const forfeit = Boolean(warMeta.forfeit ?? reportRoot.forfeit ?? false);
  const factions = parseReportFactions(reportRoot.factions);

  return {
    warId: resolvedId,
    start,
    end,
    isLive: end === 0,
    target,
    winnerId,
    forfeit,
    factions,
  };
}

/**
 * Converts a `RankedWarReport` (loaded via direct War ID lookup) into a `RankedWarSummary`.
 */
export function rankedWarReportToSummary(
  report: RankedWarReport,
  ourFactionId: number,
): RankedWarSummary {
  const ours = report.factions.find((f) => f.id === ourFactionId) ?? report.factions[0];
  const opponent =
    report.factions.find((f) => f.id !== (ours?.id ?? ourFactionId)) ?? report.factions[1];

  return {
    warId: report.warId,
    start: report.start,
    end: report.end,
    isLive: report.isLive,
    target: report.target,
    winnerId: report.winnerId,
    ourFactionId: ours?.id ?? ourFactionId,
    ourFactionName: ours?.name ?? `Faction #${ourFactionId}`,
    ourScore: ours?.score ?? 0,
    opposingFactionId: opponent?.id ?? 0,
    opposingFactionName: opponent?.name ?? 'Unknown opponent',
    opposingScore: opponent?.score ?? 0,
  };
}

/**
 * Fetches faction chain summaries from `/v2/faction/chains` over an optional UTC range,
 * maintaining pagination validation, pacing, backoff, and AbortSignal cancellation.
 */
export async function fetchFactionChains(
  apiKey: string,
  params?: TornTimeRangeParams,
  opts: TornClientOptions = {},
): Promise<FactionChainSummary[]> {
  const range = params ? validateTimeRange(params) : undefined;
  const pacingMs = Math.max(0, opts.pacingMs ?? DEFAULT_PACING_MS);
  const sleepFn = opts.sleepFn ?? abortableSleep;

  const query = new URLSearchParams({ sort: 'ASC', limit: '100' });
  if (range) {
    query.set('from', String(range.from));
    query.set('to', String(range.to));
  }

  let currentUrl = `${TORN_API_BASE_URL}/faction/chains?${query.toString()}`;
  const byId = new Map<number, FactionChainSummary>();
  let page = 0;

  while (true) {
    const previousFrom = getFromParam(currentUrl);
    const data = await tornGetJson(currentUrl, apiKey, opts);
    page++;

    const rawItems = extractCollection(data.chains);
    for (const item of rawItems) {
      const rec = asRecord(item);
      if (!rec) continue;
      const id = toFiniteNumber(rec.id ?? rec.chain_id);
      const start = toFiniteNumber(rec.start);
      const end = toFiniteNumber(rec.end);
      if (id === null || id <= 0 || start === null) continue;
      const chain = toFiniteNumber(rec.chain ?? rec.length) ?? 0;
      const respect = toFiniteNumber(rec.respect) ?? 0;
      byId.set(id, {
        id,
        chain,
        respect,
        start,
        end: end !== null && end > 0 ? end : start,
      });
    }

    opts.onProgress?.({
      phase: 'chains',
      page,
      rowsFetched: byId.size,
      message: `Fetched chains page ${page} (${byId.size} unique chains)`,
    });

    const rawNext = getNextUrl(data);
    if (!rawNext) break;

    const validatedNext = validateChainsPaginationUrl(rawNext, range);
    if (range && isExhausted(validatedNext, range.to)) break;

    const nextFrom = getFromParam(validatedNext);
    if (nextFrom === null || (previousFrom !== null && nextFrom <= previousFrom)) break;

    currentUrl = validatedNext;

    if (pacingMs > 0) {
      try {
        await sleepFn(pacingMs, opts.signal);
      } catch (err) {
        if (opts.signal?.aborted || isAbortException(err)) {
          throw new TornApiError('Request cancelled.', { kind: 'aborted', cause: err });
        }
        throw err;
      }
    }
  }

  return Array.from(byId.values()).sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    return a.id - b.id;
  });
}

function parseChainReportAttackers(rawAttackers: unknown): ChainReportAttacker[] {
  const items = extractCollection(rawAttackers);
  const attackers: ChainReportAttacker[] = [];
  for (const item of items) {
    const rec = asRecord(item);
    if (!rec) continue;
    const id = toFiniteNumber(rec.id ?? rec.user_id ?? rec.attacker_id);
    if (id === null || id <= 0) continue;

    const attacksObj = asRecord(rec.attacks) ?? rec;
    const respectObj = asRecord(rec.respect);

    attackers.push({
      id,
      attacks: {
        total: toFiniteNumber(attacksObj.total) ?? 0,
        leave: toFiniteNumber(attacksObj.leave) ?? 0,
        mug: toFiniteNumber(attacksObj.mug) ?? 0,
        hospitalize: toFiniteNumber(attacksObj.hospitalize ?? attacksObj.hosp) ?? 0,
        assists: toFiniteNumber(attacksObj.assists ?? attacksObj.assist) ?? 0,
        retaliations: toFiniteNumber(attacksObj.retaliations ?? attacksObj.retal) ?? 0,
        overseas: toFiniteNumber(attacksObj.overseas) ?? 0,
        draws: toFiniteNumber(attacksObj.draws ?? attacksObj.draw) ?? 0,
        escape: toFiniteNumber(attacksObj.escape ?? attacksObj.escapes) ?? 0,
        losses: toFiniteNumber(attacksObj.losses ?? attacksObj.loss) ?? 0,
      },
      respect: {
        total: toFiniteNumber(respectObj?.total ?? rec.respect) ?? 0,
        average: toFiniteNumber(respectObj?.average ?? rec.avg) ?? 0,
        best: toFiniteNumber(respectObj?.best ?? rec.best) ?? 0,
      },
    });
  }
  return attackers;
}

function parseChainReportBonuses(rawBonuses: unknown): ChainReportBonus[] {
  const items = extractCollection(rawBonuses);
  const bonuses: ChainReportBonus[] = [];
  for (const item of items) {
    const rec = asRecord(item);
    if (!rec) continue;
    const attackerId = toFiniteNumber(rec.attacker_id ?? rec.attackerId);
    const defenderId = toFiniteNumber(rec.defender_id ?? rec.defenderId) ?? 0;
    const chain = toFiniteNumber(rec.chain) ?? 0;
    const respect = toFiniteNumber(rec.respect) ?? 0;
    if (attackerId === null || attackerId <= 0 || chain <= 0) continue;
    bonuses.push({ attackerId, defenderId, chain, respect });
  }
  return bonuses;
}

/**
 * Fetches an individual chain report (`/v2/faction/{chainId}/chainreport`).
 */
export async function fetchChainReport(
  apiKey: string,
  chainId: number,
  opts: TornClientOptions = {},
): Promise<ChainReport> {
  if (!Number.isSafeInteger(chainId) || chainId <= 0) {
    throw new TornApiError('Chain ID must be a positive whole number.', { kind: 'api_error' });
  }

  const url = `${TORN_API_BASE_URL}/faction/${chainId}/chainreport`;
  const data = await tornGetJson(url, apiKey, opts);
  const report = asRecord(data.chainreport) ?? data;
  const detailsObj = asRecord(report.details) ?? report;

  const id = toFiniteNumber(report.id ?? report.chain_id) ?? chainId;
  const factionId = toFiniteNumber(report.faction_id ?? report.factionId) ?? 0;
  const start = toFiniteNumber(report.start) ?? 0;
  const end = toFiniteNumber(report.end) ?? start;

  return {
    id,
    factionId,
    start,
    end,
    details: {
      chain: toFiniteNumber(detailsObj.chain) ?? 0,
      respect: toFiniteNumber(detailsObj.respect) ?? 0,
      members: toFiniteNumber(detailsObj.members) ?? 0,
      targets: toFiniteNumber(detailsObj.targets) ?? 0,
      war: toFiniteNumber(detailsObj.war) ?? 0,
      best: toFiniteNumber(detailsObj.best) ?? 0,
      leave: toFiniteNumber(detailsObj.leave) ?? 0,
      mug: toFiniteNumber(detailsObj.mug) ?? 0,
      hospitalize: toFiniteNumber(detailsObj.hospitalize ?? detailsObj.hosp) ?? 0,
      assists: toFiniteNumber(detailsObj.assists) ?? 0,
      retaliations: toFiniteNumber(detailsObj.retaliations) ?? 0,
      overseas: toFiniteNumber(detailsObj.overseas) ?? 0,
      draws: toFiniteNumber(detailsObj.draws) ?? 0,
      escapes: toFiniteNumber(detailsObj.escapes ?? detailsObj.escape) ?? 0,
      losses: toFiniteNumber(detailsObj.losses) ?? 0,
    },
    bonuses: parseChainReportBonuses(report.bonuses),
    attackers: parseChainReportAttackers(report.attackers),
  };
}

/**
 * Fetches Torn item market prices (`/v2/market/{itemId}/itemmarket`) and Torn points
 * average cost (`/v2/torn/stats`) gracefully for ranked war reward valuation.
 * Individual lookup errors are captured per item without aborting remaining quotes.
 */
export async function fetchWarRewardPrices(
  apiKey: string,
  itemIds: readonly number[],
  opts: FetchWarRewardPricesOptions = {},
): Promise<WarRewardPricesResult> {
  const pacingMs = Math.max(0, opts.pacingMs ?? DEFAULT_PACING_MS);
  const sleepFn = opts.sleepFn ?? abortableSleep;
  const includePointsPrice = opts.includePointsPrice !== false;

  const uniqueIds = Array.from(
    new Set(itemIds.filter((id) => Number.isSafeInteger(id) && id > 0)),
  );

  let pointsPrice: number | null = null;
  let pointsError: string | undefined;
  let hasErrors = false;
  const items: Record<number, ItemPriceQuote> = {};
  let requestsMade = 0;

  if (includePointsPrice) {
    try {
      const statsData = await tornGetJson(`${TORN_API_BASE_URL}/torn/stats`, apiKey, opts);
      requestsMade++;
      const statsObj = asRecord(statsData.stats) ?? statsData;
      const avgCost = toFiniteNumber(
        statsObj.points_averagecost ?? statsObj.points_average_cost ?? statsObj.pointsPrice,
      );
      if (avgCost !== null && avgCost > 0) {
        pointsPrice = avgCost;
      } else {
        pointsError = 'Points average price was unavailable in Torn stats response.';
        hasErrors = true;
      }
    } catch (err) {
      if (opts.signal?.aborted || isAbortException(err)) {
        throw err instanceof TornApiError ? err : new TornApiError('Request cancelled.', { kind: 'aborted', cause: err });
      }
      pointsError = err instanceof Error ? err.message : 'Unable to fetch Torn points price.';
      hasErrors = true;
      requestsMade++;
    }
  }

  for (let i = 0; i < uniqueIds.length; i++) {
    const itemId = uniqueIds[i];
    if (requestsMade > 0 && pacingMs > 0) {
      try {
        await sleepFn(pacingMs, opts.signal);
      } catch (err) {
        if (opts.signal?.aborted || isAbortException(err)) {
          throw new TornApiError('Request cancelled.', { kind: 'aborted', cause: err });
        }
        throw err;
      }
    }

    try {
      const marketData = await tornGetJson(
        `${TORN_API_BASE_URL}/market/${itemId}/itemmarket`,
        apiKey,
        opts,
      );
      requestsMade++;

      const marketObj = asRecord(marketData.itemmarket) ?? marketData;
      const itemObj = asRecord(marketObj.item);
      const name = typeof itemObj?.name === 'string' && itemObj.name.trim() ? itemObj.name.trim() : null;
      const averagePrice = toFiniteNumber(itemObj?.average_price ?? marketObj.average_price);

      const listings = extractCollection(marketObj.listings);
      let lowestListingPrice: number | null = null;
      for (const listing of listings) {
        const listingRec = asRecord(listing);
        const listingPrice = toFiniteNumber(listingRec?.price);
        if (listingPrice !== null && listingPrice > 0) {
          lowestListingPrice =
            lowestListingPrice === null ? listingPrice : Math.min(lowestListingPrice, listingPrice);
        }
      }

      const price = lowestListingPrice ?? (averagePrice !== null && averagePrice > 0 ? averagePrice : null);
      items[itemId] = {
        itemId,
        name,
        averagePrice: averagePrice !== null && averagePrice > 0 ? averagePrice : null,
        lowestListingPrice,
        price,
      };
    } catch (err) {
      if (opts.signal?.aborted || isAbortException(err)) {
        throw err instanceof TornApiError ? err : new TornApiError('Request cancelled.', { kind: 'aborted', cause: err });
      }
      requestsMade++;
      hasErrors = true;
      items[itemId] = {
        itemId,
        name: null,
        averagePrice: null,
        lowestListingPrice: null,
        price: null,
        error: err instanceof Error ? err.message : `Unable to fetch market price for item #${itemId}.`,
      };
    }
  }

  return {
    pointsPrice,
    ...(pointsError ? { pointsError } : {}),
    items,
    hasErrors,
  };
}

export function validateChainReportMatch(
  summary: FactionChainSummary,
  report: ChainReport,
  expectedFactionId?: number,
): string | null {
  if (report.id !== summary.id) {
    return `Chain report ID mismatch: expected chain #${summary.id}, received #${report.id}.`;
  }
  if (expectedFactionId && report.factionId > 0 && report.factionId !== expectedFactionId) {
    return `Chain #${summary.id} report belongs to faction #${report.factionId}, expected #${expectedFactionId}.`;
  }
  if (summary.chain > 0 && report.details.chain > 0 && report.details.chain !== summary.chain) {
    return `Chain #${summary.id} hit count mismatch: summary reports ${summary.chain} hits, chain report has ${report.details.chain}.`;
  }
  if (summary.chain > 0 && report.attackers.length === 0) {
    return `Chain #${summary.id} report returned no attacker breakdown for a ${summary.chain}-hit chain.`;
  }
  return null;
}

export function summarizeProgressiveChainState(
  entries: readonly ChainLoadEntry[],
  isLoading: boolean,
): ProgressiveChainLoadState {
  const cloned = entries.map((entry) => ({ ...entry }));
  let loadedCount = 0;
  let failedCount = 0;
  let mismatchedCount = 0;
  const failedChainIds: number[] = [];

  for (const entry of cloned) {
    if (entry.status === 'loaded') {
      loadedCount++;
    } else if (entry.status === 'error') {
      failedCount++;
      failedChainIds.push(entry.summary.id);
    } else if (entry.status === 'mismatched') {
      mismatchedCount++;
      failedChainIds.push(entry.summary.id);
    }
  }

  return {
    entries: cloned,
    total: cloned.length,
    completedCount: loadedCount + failedCount + mismatchedCount,
    loadedCount,
    failedCount,
    mismatchedCount,
    isLoading,
    hasFailures: failedCount > 0 || mismatchedCount > 0,
    failedChainIds,
  };
}

export function createInitialChainLoadState(
  chains: readonly FactionChainSummary[],
): ProgressiveChainLoadState {
  const entries: ChainLoadEntry[] = chains.map((summary) => ({
    summary,
    status: 'pending',
    report: null,
    error: null,
    mismatchReason: null,
    attempts: 0,
  }));
  return summarizeProgressiveChainState(entries, false);
}

/**
 * Loads chain reports progressively one-by-one, emitting per-chain state updates via `onUpdate`.
 * Failed or mismatched chain reports are marked explicitly with error details (never silently estimated).
 * Passing `previousState` with `retryOnlyFailed: true` retries ONLY failed/mismatched/pending chains
 * while keeping already-loaded chain reports intact.
 */
export async function loadChainsProgressively(
  apiKey: string,
  chains: readonly FactionChainSummary[],
  opts: ProgressiveChainLoadOptions = {},
): Promise<ProgressiveChainLoadState> {
  const pacingMs = Math.max(0, opts.pacingMs ?? DEFAULT_PACING_MS);
  const sleepFn = opts.sleepFn ?? abortableSleep;
  const fetchReport = opts.fetchChainReportFn ?? fetchChainReport;

  const prevById = new Map<number, ChainLoadEntry>();
  if (opts.previousState) {
    for (const entry of opts.previousState.entries) {
      prevById.set(entry.summary.id, entry);
    }
  }

  const entries: ChainLoadEntry[] = chains.map((summary) => {
    const existing = prevById.get(summary.id);
    if (opts.retryOnlyFailed && existing && existing.status === 'loaded' && existing.report) {
      return { ...existing, summary };
    }
    return {
      summary,
      status: 'pending',
      report: null,
      error: null,
      mismatchReason: null,
      attempts: existing?.attempts ?? 0,
    };
  });

  const targetIndices = entries
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => entry.status !== 'loaded')
    .map(({ index }) => index);

  if (targetIndices.length === 0) {
    const settled = summarizeProgressiveChainState(entries, false);
    opts.onUpdate?.(settled);
    return settled;
  }

  opts.onUpdate?.(summarizeProgressiveChainState(entries, true));

  for (let pos = 0; pos < targetIndices.length; pos++) {
    const idx = targetIndices[pos];
    const current = entries[idx];

    if (opts.signal?.aborted) {
      opts.onUpdate?.(summarizeProgressiveChainState(entries, false));
      throw new TornApiError('Request cancelled.', { kind: 'aborted' });
    }

    entries[idx] = {
      ...current,
      status: 'loading',
      error: null,
      mismatchReason: null,
      attempts: current.attempts + 1,
    };
    opts.onUpdate?.(summarizeProgressiveChainState(entries, true));

    try {
      const report = await fetchReport(apiKey, current.summary.id, opts);
      const mismatchReason = validateChainReportMatch(
        current.summary,
        report,
        opts.expectedFactionId,
      );

      if (mismatchReason) {
        entries[idx] = {
          ...entries[idx],
          status: 'mismatched',
          report: null,
          error: mismatchReason,
          mismatchReason,
        };
      } else {
        entries[idx] = {
          ...entries[idx],
          status: 'loaded',
          report,
          error: null,
          mismatchReason: null,
        };
      }
    } catch (err) {
      if (opts.signal?.aborted || isAbortException(err)) {
        entries[idx] = {
          ...entries[idx],
          status: 'pending',
          report: null,
        };
        opts.onUpdate?.(summarizeProgressiveChainState(entries, false));
        throw err instanceof TornApiError
          ? err
          : new TornApiError('Request cancelled.', { kind: 'aborted', cause: err });
      }

      const tornErr = err instanceof TornApiError ? err : null;
      entries[idx] = {
        ...entries[idx],
        status: 'error',
        report: null,
        error: err instanceof Error ? err.message : `Failed to fetch chain #${current.summary.id}.`,
        ...(tornErr ? { errorKind: tornErr.kind } : {}),
        ...(tornErr?.code !== undefined ? { errorCode: tornErr.code } : {}),
      };
    }

    const hasMore = pos < targetIndices.length - 1;
    opts.onUpdate?.(summarizeProgressiveChainState(entries, hasMore));

    if (hasMore && pacingMs > 0) {
      try {
        await sleepFn(pacingMs, opts.signal);
      } catch (err) {
        if (opts.signal?.aborted || isAbortException(err)) {
          opts.onUpdate?.(summarizeProgressiveChainState(entries, false));
          throw new TornApiError('Request cancelled.', { kind: 'aborted', cause: err });
        }
        throw err;
      }
    }
  }

  return summarizeProgressiveChainState(entries, false);
}
