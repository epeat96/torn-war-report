import { flattenAttackToDrizzle, flattenReviveToDrizzle } from './import-mappers';
import { getFromParam, getNextUrl, isExhausted, validatePaginationUrl } from './torn-pagination';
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
  phase: 'attacks' | 'revives';
  page: number;
  rowsFetched: number;
  message: string;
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
  const { signal } = opts;

  for (let attempt = 0; ; attempt++) {
    if (signal?.aborted) {
      throw new TornApiError('Request cancelled.', { kind: 'aborted' });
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
      if (attempt < maxRetries) {
        const retryAfterMs = parseRetryAfterMs(response.headers.get('Retry-After'));
        const delayMs = retryAfterMs ?? retryBaseDelayMs * 2 ** attempt;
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
