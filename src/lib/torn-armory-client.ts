import {
  ARMORY_CATEGORIES,
  extractItemMarketValues,
  normalizeArmoryData,
  type ArmorySnapshot,
} from './armory';
import {
  abortableSleep,
  DEFAULT_MAX_RETRIES,
  DEFAULT_PACING_MS,
  DEFAULT_RETRY_BASE_DELAY_MS,
  fetchFactionMembers,
  TORN_API_BASE_URL,
  TornApiError,
  validateApiKey,
  type FactionRosterMember,
  type TornClientOptions,
  type TornUserSession,
} from './torn-client';
import { TORN_API_ORIGIN } from './torn-api-origin';
import { sharedTornRateLimiter, type TornRateLimiter } from './torn-rate-limiter';

export const TORN_API_V1_BASE_URL = TORN_API_ORIGIN;
export const ARMORY_SELECTIONS_QUERY = ARMORY_CATEGORIES.join(',');

export type ArmoryFetchPhase =
  | 'session'
  | 'armory'
  | 'balance'
  | 'members'
  | 'market'
  | 'normalize';

export interface ArmoryFetchProgress {
  phase: ArmoryFetchPhase;
  step: number;
  totalSteps: number;
  message: string;
}

export interface TornArmoryClientOptions extends Omit<TornClientOptions, 'onProgress'> {
  onProgress?: (progress: ArmoryFetchProgress) => void;
  rateLimiter?: TornRateLimiter | null;
}

export interface ArmoryFetchResult {
  session: TornUserSession;
  snapshot: ArmorySnapshot;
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
  if (typeof DOMException !== 'undefined' && err instanceof DOMException && err.name === 'AbortError') {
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
    return { message: typeof root.error === 'string' ? root.error : 'Unknown Torn API error' };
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

function mapArmoryTornError(
  code: number | undefined,
  apiMessage: string | undefined,
  status: number | undefined,
): TornApiError {
  if (code === 2) {
    return new TornApiError(
      'Invalid Torn API key (error 2). Verify that you pasted a valid Limited Access or Custom API key.',
      { kind: 'invalid_key', code, status },
    );
  }
  if (code === 7) {
    return new TornApiError(
      'Missing faction API access (error 7). Ask a faction leader or co-leader to grant Faction API access (AA) for your account.',
      { kind: 'no_faction_access', code, status },
    );
  }
  if (code === 16) {
    return new TornApiError(
      'API key access level is too low (error 16). Create a Limited Access or custom key with faction armory, balance, and Torn items permissions.',
      { kind: 'no_faction_access', code, status },
    );
  }
  if (code === 5 || status === 429) {
    return new TornApiError(
      'Torn API rate limit reached (too many requests). Wait a moment and try again.',
      { kind: 'rate_limited', code: code ?? 5, status },
    );
  }

  const detail = apiMessage
    ? `${apiMessage}${code !== undefined ? ` (error ${code})` : ''}`
    : `HTTP ${status ?? 'unknown'}`;
  return new TornApiError(`Torn API request failed: ${detail}.`, {
    kind: 'api_error',
    code,
    status,
  });
}

function normalizeApiKey(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    throw new TornApiError('Enter a Torn API key to fetch armory data.', {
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

async function tornArmoryGetJson(
  url: string,
  apiKey: string,
  opts: TornArmoryClientOptions = {},
): Promise<Record<string, unknown>> {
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
      throw mapArmoryTornError(tornErr?.code ?? 5, tornErr?.message, response.status);
    }

    if (tornErr) {
      throw mapArmoryTornError(tornErr.code, tornErr.message, response.status);
    }

    if (!response.ok) {
      throw mapArmoryTornError(undefined, response.statusText || undefined, response.status);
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

async function pace(opts: TornArmoryClientOptions): Promise<void> {
  const pacingMs = Math.max(0, opts.pacingMs ?? DEFAULT_PACING_MS);
  if (pacingMs <= 0) return;
  const sleepFn = opts.sleepFn ?? abortableSleep;
  try {
    await sleepFn(pacingMs, opts.signal);
  } catch (err) {
    if (opts.signal?.aborted || isAbortException(err)) {
      throw new TornApiError('Request cancelled.', { kind: 'aborted', cause: err });
    }
    throw err;
  }
}

function hasAnyArmorySelectionKey(data: Record<string, unknown>): boolean {
  return ARMORY_CATEGORIES.some(cat => cat in data) || 'inventory' in data;
}

/**
 * Fetches faction armory selections (`weapons`, `armor`, `drugs`, `boosters`,
 * `medical`, `temporary`, `caches`, `cesium`). Torn currently serves these
 * armory item selections on API v1 (`https://api.torn.com/faction/?selections=...`),
 * which accepts `Authorization: ApiKey <key>` header auth without putting the
 * key in query parameters. Automatically falls back to `/v2/faction/inventory`
 * if Torn deprecates the v1 selections (error code 4 or 19).
 */
export async function fetchFactionArmoryRaw(
  apiKey: string,
  opts: TornArmoryClientOptions = {},
): Promise<Record<string, unknown>> {
  const v1SelectionsUrl = `${TORN_API_V1_BASE_URL}/faction/?selections=${ARMORY_SELECTIONS_QUERY}`;
  try {
    const data = await tornArmoryGetJson(v1SelectionsUrl, apiKey, opts);
    if (hasAnyArmorySelectionKey(data)) {
      return data;
    }
    return await tornArmoryGetJson(`${TORN_API_BASE_URL}/faction/inventory`, apiKey, opts);
  } catch (err) {
    if (err instanceof TornApiError && (err.code === 4 || err.code === 19)) {
      return await tornArmoryGetJson(`${TORN_API_BASE_URL}/faction/inventory`, apiKey, opts);
    }
    throw err;
  }
}

/**
 * Fetches faction vault & member balances via `/v2/faction/balance`,
 * falling back to Torn API v1 (`currency,donations`) if Torn returns error 22.
 */
export async function fetchFactionBalanceRaw(
  apiKey: string,
  opts: TornArmoryClientOptions = {},
): Promise<Record<string, unknown>> {
  const url = `${TORN_API_BASE_URL}/faction/balance`;
  try {
    return await tornArmoryGetJson(url, apiKey, opts);
  } catch (err) {
    if (err instanceof TornApiError && err.code === 22) {
      return await tornArmoryGetJson(
        `${TORN_API_V1_BASE_URL}/faction/?selections=currency,donations`,
        apiKey,
        opts,
      );
    }
    throw err;
  }
}

/**
 * Fetches global Torn item market valuations in a single request via `/v2/torn/items`,
 * falling back to Torn API v1 (`torn/?selections=items`) if Torn returns error 22.
 */
export async function fetchTornItemMarketValues(
  apiKey: string,
  opts: TornArmoryClientOptions = {},
): Promise<Map<number, number>> {
  const url = `${TORN_API_BASE_URL}/torn/items`;
  try {
    const data = await tornArmoryGetJson(url, apiKey, opts);
    return extractItemMarketValues(data);
  } catch (err) {
    if (err instanceof TornApiError && err.code === 22) {
      const data = await tornArmoryGetJson(
        `${TORN_API_V1_BASE_URL}/torn/?selections=items`,
        apiKey,
        opts,
      );
      return extractItemMarketValues(data);
    }
    throw err;
  }
}

/**
 * Fetches a single item's market valuation via `/v2/market/{id}/itemmarket`.
 */
export async function fetchItemMarketValue(
  apiKey: string,
  itemId: number,
  opts: TornArmoryClientOptions = {},
): Promise<number | null> {
  if (!Number.isSafeInteger(itemId) || itemId <= 0) {
    throw new TornApiError('Invalid Torn item ID for market lookup.', { kind: 'api_error' });
  }
  const url = `${TORN_API_BASE_URL}/market/${itemId}/itemmarket`;
  const data = await tornArmoryGetJson(url, apiKey, opts);
  const prices = extractItemMarketValues(data);
  return prices.get(itemId) ?? null;
}

/**
 * End-to-end client-side armory fetch pipeline:
 * 1. Validate API key & read faction session
 * 2. Fetch faction armory categories
 * 3. Fetch faction & member balances (graceful warning if banking permission is restricted)
 * 4. Fetch faction roster for borrower name resolution (graceful fallback if unavailable)
 * 5. Fetch Torn item market prices (graceful fallback if unavailable)
 * 6. Normalize, categorize, and value everything in memory.
 */
export async function fetchArmorySnapshot(
  apiKey: string,
  opts: TornArmoryClientOptions = {},
): Promise<ArmoryFetchResult> {
  const totalSteps = 5;
  const extraWarnings: string[] = [];

  const baseClientOpts: TornClientOptions = {
    fetchFn: opts.fetchFn,
    signal: opts.signal,
    pacingMs: opts.pacingMs,
    maxRetries: opts.maxRetries,
    retryBaseDelayMs: opts.retryBaseDelayMs,
    sleepFn: opts.sleepFn,
    rateLimiter: opts.rateLimiter,
  };

  opts.onProgress?.({
    phase: 'session',
    step: 1,
    totalSteps,
    message: 'Verifying Torn API key and faction membership…',
  });
  const session = await validateApiKey(apiKey, baseClientOpts);

  await pace(opts);
  opts.onProgress?.({
    phase: 'armory',
    step: 2,
    totalSteps,
    message: `Fetching ${session.factionName} armory inventory…`,
  });
  const armoryPayload = await fetchFactionArmoryRaw(apiKey, opts);

  await pace(opts);
  opts.onProgress?.({
    phase: 'balance',
    step: 3,
    totalSteps,
    message: 'Fetching faction vault & member balances…',
  });
  let balancePayload: Record<string, unknown> | null = null;
  try {
    balancePayload = await fetchFactionBalanceRaw(apiKey, opts);
  } catch (err) {
    if (err instanceof TornApiError && (err.kind === 'aborted' || err.kind === 'invalid_key')) {
      throw err;
    }
    if (err instanceof TornApiError && err.kind === 'no_faction_access') {
      extraWarnings.push(
        'Faction & member balances were unavailable: your faction role or API key lacks balance permission.',
      );
    } else {
      const detail = err instanceof Error ? err.message : 'Unknown error';
      extraWarnings.push(`Faction & member balances could not be loaded: ${detail}`);
    }
  }

  await pace(opts);
  opts.onProgress?.({
    phase: 'members',
    step: 4,
    totalSteps,
    message: 'Resolving faction roster for borrower names…',
  });
  const memberNames = new Map<number, string>();
  try {
    const roster: FactionRosterMember[] = await fetchFactionMembers(
      apiKey,
      session.factionId,
      baseClientOpts,
    );
    for (const member of roster) {
      memberNames.set(member.id, member.name);
    }
  } catch (err) {
    if (err instanceof TornApiError && (err.kind === 'aborted' || err.kind === 'invalid_key')) {
      throw err;
    }
    extraWarnings.push(
      'Faction roster could not be loaded; loaned items will display borrower player IDs where names are unavailable.',
    );
  }

  await pace(opts);
  opts.onProgress?.({
    phase: 'market',
    step: 5,
    totalSteps,
    message: 'Loading Torn item market valuations…',
  });
  let marketValues: Map<number, number> | undefined;
  try {
    marketValues = await fetchTornItemMarketValues(apiKey, opts);
  } catch (err) {
    if (err instanceof TornApiError && (err.kind === 'aborted' || err.kind === 'invalid_key')) {
      throw err;
    }
    extraWarnings.push(
      'Item market valuations could not be loaded from Torn; values are shown as unavailable.',
    );
  }

  opts.onProgress?.({
    phase: 'normalize',
    step: totalSteps,
    totalSteps,
    message: 'Organizing armory ledger and calculating totals…',
  });

  const snapshot = normalizeArmoryData({
    armoryPayload,
    balancePayload,
    marketValues,
    memberNames,
    factionId: session.factionId,
    factionName: session.factionName,
    extraWarnings,
  });

  return { session, snapshot };
}
