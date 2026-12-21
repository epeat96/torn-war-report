#!/usr/bin/env node
/**
 * Local maintainer CLI for syncing Xanax (item ID 206) donations received by Epeat [3633222]
 * from Torn API v2 item-receive logs (log type 4103) into src/data/donators.json.
 *
 * Security:
 * - Local maintainer CLI only. The web app itself remains 100% static client-only.
 * - The Full Access API key is sent strictly via the `Authorization: ApiKey <key>` header
 *   (never in query strings) and is never logged, echoed in errors, or written to disk.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const DEFAULT_RECIPIENT_NAME = 'Epeat';
export const DEFAULT_RECIPIENT_ID = 3633222;
export const XANAX_ITEM_ID = 206;
export const XANAX_ITEM_NAME = 'Xanax';
export const ITEM_RECEIVE_LOG_TYPE = 4103;
export const DEFAULT_PAGE_SIZE = 100;
export const DEFAULT_PACE_MS = 650;
export const DEFAULT_BASE_BACKOFF_MS = 1000;
export const DEFAULT_MAX_RETRIES = 4;
export const DEFAULT_MAX_PAGES = 500;
export const TORN_API_BASE_URL = 'https://api.torn.com/v2';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_OUT_PATH = resolve(SCRIPT_DIR, '..', 'src', 'data', 'donators.json');

export function createEmptyDonatorsData(
  recipientName = DEFAULT_RECIPIENT_NAME,
  recipientId = DEFAULT_RECIPIENT_ID,
) {
  return {
    version: 1,
    recipient: {
      name: recipientName,
      tornId: recipientId,
    },
    item: {
      id: XANAX_ITEM_ID,
      name: XANAX_ITEM_NAME,
    },
    syncState: {
      lastSyncedAt: null,
      latestLogTimestamp: null,
      seenLogIds: [],
    },
    donators: [],
  };
}

export function sanitizeSecret(text, apiKey) {
  const raw = String(text ?? '');
  if (!apiKey) return raw;
  return raw.split(apiKey).join('[REDACTED]');
}

export function getHelpText() {
  return [
    'Usage:',
    '  node scripts/sync-donators.mjs --api-key <FULL_ACCESS_KEY> [options]',
    '  node scripts/sync-donators.mjs <FULL_ACCESS_KEY> [options]',
    '  EPEAT_FULL_ACCESS_APIKEY=<FULL_ACCESS_KEY> node scripts/sync-donators.mjs [options]',
    '',
    'Options:',
    '  --api-key <key>    Torn Full Access API key (or set EPEAT_FULL_ACCESS_APIKEY / TORN_API_KEY)',
    '  --from <unixTs>    Start Unix timestamp in seconds (auto-derived from donators.json if omitted)',
    '  --to <unixTs>      End Unix timestamp in seconds (defaults to current time)',
    '  --out <path>       Output JSON file path (default: src/data/donators.json)',
    '  --full             Force a full rescan from scratch while keeping cached names, notes, and tiers',
    '  --refresh-names    Re-fetch player display names via /v2/user/{id}/basic even when cached',
    '  --limit <N>        Keep only the top N ranked donators in the output',
    '  --dry-run          Print ranked summary and API call counts without modifying files',
    '  --help, -h         Show this help message',
  ].join('\n');
}

function parseNonNegativeInt(raw, flagName) {
  const trimmed = String(raw ?? '').trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`Invalid value for ${flagName}: expected a non-negative integer Unix timestamp.`);
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value)) {
    throw new Error(`Invalid value for ${flagName}: integer out of safe range.`);
  }
  return value;
}

function parsePositiveInt(raw, flagName) {
  const trimmed = String(raw ?? '').trim();
  if (!/^[1-9]\d*$/.test(trimmed)) {
    throw new Error(`Invalid value for ${flagName}: expected a positive integer.`);
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value)) {
    throw new Error(`Invalid value for ${flagName}: integer out of safe range.`);
  }
  return value;
}

export function parseCliArgs(argv, env = process.env) {
  const options = {
    apiKey: '',
    from: null,
    to: null,
    out: DEFAULT_OUT_PATH,
    dryRun: false,
    full: false,
    refreshNames: false,
    limit: null,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--help' || token === '-h') {
      options.help = true;
      continue;
    }
    if (token === '--dry-run') {
      options.dryRun = true;
      continue;
    }
    if (token === '--full') {
      options.full = true;
      continue;
    }
    if (token === '--refresh-names') {
      options.refreshNames = true;
      continue;
    }

    const eqIndex = token.indexOf('=');
    const flag = eqIndex >= 0 ? token.slice(0, eqIndex) : token;
    const inlineValue = eqIndex >= 0 ? token.slice(eqIndex + 1) : null;

    const readValue = (flagName) => {
      if (inlineValue !== null) return inlineValue;
      if (i + 1 >= argv.length) {
        throw new Error(`Missing value for ${flagName}.`);
      }
      i += 1;
      return argv[i];
    };

    if (flag === '--api-key') {
      options.apiKey = readValue('--api-key').trim();
      continue;
    }
    if (flag === '--from') {
      options.from = parseNonNegativeInt(readValue('--from'), '--from');
      continue;
    }
    if (flag === '--to') {
      options.to = parseNonNegativeInt(readValue('--to'), '--to');
      continue;
    }
    if (flag === '--out') {
      const outValue = readValue('--out').trim();
      if (!outValue) throw new Error('Missing value for --out.');
      options.out = resolve(outValue);
      continue;
    }
    if (flag === '--limit') {
      options.limit = parsePositiveInt(readValue('--limit'), '--limit');
      continue;
    }
    if (token.startsWith('-')) {
      throw new Error(`Unknown option: ${token}`);
    }
    if (!options.apiKey) {
      options.apiKey = token.trim();
      continue;
    }
    throw new Error(`Unexpected positional argument: ${token}`);
  }

  if (!options.help && !options.apiKey && env) {
    const envKey = String(env.EPEAT_FULL_ACCESS_APIKEY ?? env.TORN_API_KEY ?? '').trim();
    if (envKey) {
      options.apiKey = envKey;
    }
  }

  if (!options.help && !options.apiKey) {
    throw new Error(
      'Missing Torn Full Access API key. Pass --api-key <FULL_ACCESS_KEY>, set EPEAT_FULL_ACCESS_APIKEY, or run with --help.',
    );
  }

  if (options.from !== null && options.to !== null && options.from > options.to) {
    throw new Error('--from timestamp must be less than or equal to --to timestamp.');
  }

  return options;
}

export function isPlaceholderName(name) {
  if (typeof name !== 'string') return true;
  const trimmed = name.trim();
  if (!trimmed) return true;
  return /^Player #\d+$/.test(trimmed);
}

export function loadDonatorsData(filePath) {
  if (!existsSync(filePath)) {
    return createEmptyDonatorsData();
  }
  const raw = readFileSync(filePath, 'utf8');
  const parsed = JSON.parse(raw);
  const defaults = createEmptyDonatorsData();

  const recipientName =
    typeof parsed?.recipient?.name === 'string' && parsed.recipient.name.trim()
      ? parsed.recipient.name.trim()
      : defaults.recipient.name;
  const recipientId =
    Number.isSafeInteger(parsed?.recipient?.tornId) && parsed.recipient.tornId > 0
      ? parsed.recipient.tornId
      : defaults.recipient.tornId;

  const minLogTimestamp =
    typeof parsed?.syncState?.minLogTimestamp === 'number' &&
    Number.isFinite(parsed.syncState.minLogTimestamp) &&
    parsed.syncState.minLogTimestamp > 0
      ? Math.floor(parsed.syncState.minLogTimestamp)
      : null;
  const lastSyncedAt =
    typeof parsed?.syncState?.lastSyncedAt === 'number' && Number.isFinite(parsed.syncState.lastSyncedAt)
      ? parsed.syncState.lastSyncedAt
      : null;
  const latestLogTimestamp =
    typeof parsed?.syncState?.latestLogTimestamp === 'number' &&
    Number.isFinite(parsed.syncState.latestLogTimestamp)
      ? parsed.syncState.latestLogTimestamp
      : null;
  const seenLogIds = Array.isArray(parsed?.syncState?.seenLogIds)
    ? [...new Set(parsed.syncState.seenLogIds.map((id) => String(id).trim()).filter(Boolean))]
    : [];

  const donators = Array.isArray(parsed?.donators)
    ? parsed.donators
        .filter((entry) => Number.isSafeInteger(Number(entry?.tornId)) && Number(entry.tornId) > 0)
        .map((entry) => {
          const tornId = Number(entry.tornId);
          const normalized = {
            tornId,
            name:
              typeof entry.name === 'string' && entry.name.trim()
                ? entry.name.trim()
                : `Player #${tornId}`,
            xanaxCount:
              typeof entry.xanaxCount === 'number' && Number.isFinite(entry.xanaxCount) && entry.xanaxCount > 0
                ? Math.floor(entry.xanaxCount)
                : 0,
          };
          if (typeof entry.firstDonatedAt === 'number' && Number.isFinite(entry.firstDonatedAt)) {
            normalized.firstDonatedAt = entry.firstDonatedAt;
          }
          if (typeof entry.lastDonatedAt === 'number' && Number.isFinite(entry.lastDonatedAt)) {
            normalized.lastDonatedAt = entry.lastDonatedAt;
          }
          if (typeof entry.note === 'string' && entry.note.trim()) {
            normalized.note = entry.note.trim();
          }
          if (typeof entry.tier === 'string' && entry.tier.trim()) {
            normalized.tier = entry.tier.trim();
          }
          return normalized;
        })
    : [];

  return {
    version: 1,
    recipient: {
      name: recipientName,
      tornId: recipientId,
    },
    item: {
      id: XANAX_ITEM_ID,
      name: XANAX_ITEM_NAME,
    },
    syncState: {
      ...(minLogTimestamp !== null ? { minLogTimestamp } : {}),
      lastSyncedAt,
      latestLogTimestamp,
      seenLogIds,
    },
    donators,
  };
}

/**
 * Normalizes Torn user log payloads across both array and object-map response shapes.
 */
export function normalizeLogResponse(payload) {
  const rawLogs = payload?.log ?? payload?.logs;
  if (!rawLogs) return [];

  if (Array.isArray(rawLogs)) {
    return rawLogs
      .map((entry) => {
        if (!entry || typeof entry !== 'object') return null;
        const id = entry.id !== undefined && entry.id !== null ? String(entry.id).trim() : '';
        if (!id) return null;
        return { ...entry, id };
      })
      .filter(Boolean);
  }

  if (typeof rawLogs === 'object') {
    return Object.entries(rawLogs)
      .map(([key, entry]) => {
        if (!entry || typeof entry !== 'object') return null;
        const id = entry.id !== undefined && entry.id !== null ? String(entry.id).trim() : String(key).trim();
        if (!id) return null;
        return { ...entry, id };
      })
      .filter(Boolean);
  }

  return [];
}

function parsePositiveId(value) {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^[1-9]\d*$/.test(trimmed)) {
      const parsed = Number(trimmed);
      return Number.isSafeInteger(parsed) ? parsed : null;
    }
    return null;
  }
  if (value && typeof value === 'object' && 'id' in value) {
    return parsePositiveId(value.id);
  }
  return null;
}

export const MAX_SHOUTOUT_LENGTH = 60;

/**
 * Sanitizes a donor's shout-out note: strips URLs, angle brackets, and control chars,
 * collapses whitespace, and caps length to MAX_SHOUTOUT_LENGTH characters.
 */
export function sanitizeShoutoutText(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f<>]/g, ' ')
    .replace(/https?:\/\/\S+|www\.\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;
  if (cleaned.length <= MAX_SHOUTOUT_LENGTH) return cleaned;
  return cleaned.slice(0, MAX_SHOUTOUT_LENGTH).trim();
}

/**
 * Parses structured commands from a Torn item-send message:
 *   - `anon` / `anonymous`                   -> exclude donation from public Honor Roll
 *   - `shoutout <text>` (or `shout <text>`)  -> attach short shout-out (<= 60 chars)
 *   - `gift <playerId>`                      -> credit donation to another Torn player ID
 *   - `gift <playerId> shoutout <text>`      -> credit player ID + attach shout-out
 */
export function parseDonationMessage(rawMessage) {
  const result = {
    isAnonymous: false,
    giftTornId: null,
    shoutout: null,
  };
  if (typeof rawMessage !== 'string') return result;

  const trimmed = rawMessage.trim();
  if (!trimmed) return result;

  // 1. Leading anonymous command (`anon` or `anonymous`)
  if (/^(?:anon|anonymous)(?:\b|$)/i.test(trimmed)) {
    result.isAnonymous = true;
    return result;
  }

  // 2. Leading `gift <playerId>` with optional trailing `shoutout <text>` or `anon`
  const giftMatch = trimmed.match(/^gift\s+#?\[?([1-9]\d*)\]?(?:\s+(.*))?$/i);
  if (giftMatch) {
    const parsedId = Number(giftMatch[1]);
    if (Number.isSafeInteger(parsedId) && parsedId > 0) {
      result.giftTornId = parsedId;
    }
    const rest = (giftMatch[2] ?? '').trim();
    if (rest) {
      if (/^(?:anon|anonymous)(?:\b|$)/i.test(rest)) {
        result.isAnonymous = true;
        return result;
      }
      const nestedShout = rest.match(/^(?:shoutout|shout|note)[:\s]+(.+)$/i);
      if (nestedShout) {
        result.shoutout = sanitizeShoutoutText(nestedShout[1]);
      }
    }
    return result;
  }

  // 3. Leading `shoutout <text>` (or `shout <text>` / `note <text>`)
  const shoutMatch = trimmed.match(/^(?:shoutout|shout|note)[:\s]+(.+)$/i);
  if (shoutMatch) {
    result.shoutout = sanitizeShoutoutText(shoutMatch[1]);
    return result;
  }

  // 4. Fallback for plain-English anonymous requests (e.g. "keep me anonymous")
  if (/\b(?:anon|anonymous)\b/i.test(trimmed)) {
    result.isAnonymous = true;
  }

  return result;
}

/**
 * Extracts a Xanax (item ID 206) donation from a normalized Torn log entry.
 * Returns null for non-receive logs, non-Xanax items, anonymous sends, or self sends.
 */
export function extractXanaxDonationFromLog(entry, recipientId = DEFAULT_RECIPIENT_ID) {
  if (!entry || typeof entry !== 'object') return null;

  const logId = entry.id !== undefined && entry.id !== null ? String(entry.id).trim() : '';
  if (!logId) return null;

  const logType = entry.details?.id ?? entry.log;
  if (logType !== undefined && logType !== null && Number(logType) !== ITEM_RECEIVE_LOG_TYPE) {
    return null;
  }

  const data = entry.data;
  if (!data || typeof data !== 'object') return null;

  if (data.anonymous === true || data.anonymous === 1 || data.anonymous === '1') {
    return null;
  }

  const rawMessage =
    typeof data.message === 'string'
      ? data.message
      : typeof data.note === 'string'
        ? data.note
        : '';
  const parsedMessage = parseDonationMessage(rawMessage);
  if (parsedMessage.isAnonymous) {
    return null;
  }

  const originalSenderId = parsePositiveId(data.sender);
  if (originalSenderId === null || originalSenderId === recipientId) {
    return null;
  }

  const creditedSenderId =
    parsedMessage.giftTornId !== null && parsedMessage.giftTornId !== recipientId
      ? parsedMessage.giftTornId
      : originalSenderId;

  let xanaxQty = 0;
  if (Array.isArray(data.items) && data.items.length > 0) {
    for (const item of data.items) {
      if (!item || typeof item !== 'object') continue;
      if (Number(item.id) !== XANAX_ITEM_ID) continue;
      const qty = Number(item.qty ?? item.quantity ?? 0);
      if (Number.isFinite(qty) && qty > 0) {
        xanaxQty += Math.floor(qty);
      }
    }
  } else if (data.item !== undefined && data.item !== null) {
    if (Number(data.item) === XANAX_ITEM_ID) {
      const qty = Number(data.qty ?? data.quantity ?? 1);
      if (Number.isFinite(qty) && qty > 0) {
        xanaxQty = Math.floor(qty);
      }
    }
  }

  if (xanaxQty <= 0) return null;

  const timestamp = Number(entry.timestamp);
  if (!Number.isFinite(timestamp) || timestamp <= 0) return null;

  return {
    logId,
    senderId: creditedSenderId,
    xanaxQty,
    timestamp: Math.floor(timestamp),
    ...(parsedMessage.shoutout ? { note: parsedMessage.shoutout } : {}),
  };
}

export function sortStoredDonators(entries) {
  return [...entries].sort((a, b) => {
    const countDiff = b.xanaxCount - a.xanaxCount;
    if (countDiff !== 0) return countDiff;

    const nameDiff = a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
    if (nameDiff !== 0) return nameDiff;

    return a.tornId - b.tornId;
  });
}

function defaultSleep(ms) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolvePromise) => {
    setTimeout(resolvePromise, ms);
  });
}

export function createTornRequester({
  apiKey,
  fetchImpl = globalThis.fetch,
  sleep = defaultSleep,
  paceMs = DEFAULT_PACE_MS,
  baseBackoffMs = DEFAULT_BASE_BACKOFF_MS,
  maxRetries = DEFAULT_MAX_RETRIES,
}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('No fetch implementation available.');
  }

  let requestCount = 0;

  return async function requestJson(url) {
    if (requestCount > 0 && paceMs > 0) {
      await sleep(paceMs);
    }

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      requestCount += 1;
      let response;
      try {
        response = await fetchImpl(url, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            Authorization: `ApiKey ${apiKey}`,
          },
        });
      } catch (error) {
        const safeMsg = sanitizeSecret(error instanceof Error ? error.message : String(error), apiKey);
        if (attempt < maxRetries) {
          await sleep(baseBackoffMs * 2 ** attempt);
          continue;
        }
        throw new Error(`Torn API network error: ${safeMsg}`);
      }

      if (response.status === 429 || response.status >= 500) {
        if (attempt < maxRetries) {
          await sleep(baseBackoffMs * 2 ** attempt);
          continue;
        }
        throw new Error(`Torn API request failed with HTTP ${response.status}.`);
      }

      let payload;
      try {
        payload = await response.json();
      } catch {
        throw new Error(`Torn API returned invalid JSON (HTTP ${response.status}).`);
      }

      if (payload?.error) {
        const code = Number(payload.error.code);
        const errText = sanitizeSecret(payload.error.error ?? 'Unknown Torn API error', apiKey);
        if (code === 5 && attempt < maxRetries) {
          await sleep(baseBackoffMs * 2 ** attempt);
          continue;
        }
        throw new Error(`Torn API error (${Number.isFinite(code) ? code : 'unknown'}): ${errText}`);
      }

      if (!response.ok) {
        throw new Error(`Torn API request failed with HTTP ${response.status}.`);
      }

      return payload;
    }

    throw new Error('Torn API request exhausted retries.');
  };
}

/**
 * Fetches Torn item-receive logs (type 4103) across the minimal required time window,
 * deduplicating by log ID and stopping as soon as no unseen logs remain.
 */
export async function fetchItemReceiveLogs({
  requestJson,
  from = null,
  to,
  existingSeenIds = new Set(),
  full = false,
  pageSize = DEFAULT_PAGE_SIZE,
  maxPages = DEFAULT_MAX_PAGES,
  apiBaseUrl = TORN_API_BASE_URL,
}) {
  const fetchedById = new Map();
  let cursorTo = to;
  let pagesFetched = 0;

  while (pagesFetched < maxPages) {
    const params = new URLSearchParams({
      log: String(ITEM_RECEIVE_LOG_TYPE),
      limit: String(pageSize),
    });
    if (from !== null) {
      params.set('from', String(from));
    }
    if (cursorTo !== null && cursorTo !== undefined) {
      params.set('to', String(cursorTo));
    }

    const url = `${apiBaseUrl}/user/log?${params.toString()}`;
    const payload = await requestJson(url);
    pagesFetched += 1;

    const rows = normalizeLogResponse(payload);
    if (rows.length === 0) break;

    let minTimestamp = Infinity;
    let newIdsInRun = 0;
    let unseenVsExisting = 0;

    for (const row of rows) {
      const ts = Number(row.timestamp);
      if (Number.isFinite(ts) && ts < minTimestamp) {
        minTimestamp = ts;
      }
      if (!fetchedById.has(row.id)) {
        fetchedById.set(row.id, row);
        newIdsInRun += 1;
      }
      if (!existingSeenIds.has(row.id)) {
        unseenVsExisting += 1;
      }
    }

    if (rows.length < pageSize) {
      break;
    }

    if (!full && existingSeenIds.size > 0 && unseenVsExisting === 0) {
      break;
    }

    if (!Number.isFinite(minTimestamp)) {
      break;
    }

    let nextCursorTo;
    if (newIdsInRun === 0) {
      if (minTimestamp < cursorTo) {
        nextCursorTo = minTimestamp - 1;
      } else {
        break;
      }
    } else if (minTimestamp < cursorTo) {
      nextCursorTo = minTimestamp;
    } else {
      nextCursorTo = minTimestamp - 1;
    }

    if (nextCursorTo < 0 || (from !== null && nextCursorTo < from)) {
      break;
    }

    cursorTo = nextCursorTo;
  }

  return {
    logs: [...fetchedById.values()],
    pagesFetched,
  };
}

/**
 * Resolves Torn player display names cache-first so already-known donators trigger zero lookups.
 */
export async function resolvePlayerNames({
  tornIds,
  existingNameCache,
  refreshNames = false,
  requestJson,
  apiBaseUrl = TORN_API_BASE_URL,
}) {
  const resolved = new Map();
  let lookupsMade = 0;

  for (const tornId of new Set(tornIds)) {
    const cachedName = existingNameCache.get(tornId);
    if (!refreshNames && cachedName && !isPlaceholderName(cachedName)) {
      resolved.set(tornId, cachedName);
      continue;
    }

    lookupsMade += 1;
    try {
      const payload = await requestJson(`${apiBaseUrl}/user/${tornId}/basic`);
      const fetchedName =
        typeof payload?.profile?.name === 'string' && payload.profile.name.trim()
          ? payload.profile.name.trim()
          : typeof payload?.name === 'string' && payload.name.trim()
            ? payload.name.trim()
            : typeof payload?.user?.name === 'string' && payload.user.name.trim()
              ? payload.user.name.trim()
              : '';

      if (fetchedName) {
        resolved.set(tornId, fetchedName);
      } else if (cachedName && !isPlaceholderName(cachedName)) {
        resolved.set(tornId, cachedName);
      } else {
        resolved.set(tornId, `Player #${tornId}`);
      }
    } catch {
      resolved.set(
        tornId,
        cachedName && !isPlaceholderName(cachedName) ? cachedName : `Player #${tornId}`,
      );
    }
  }

  return {
    names: resolved,
    lookupsMade,
  };
}

/**
 * Runs a full or incremental sync against Torn API v2, returning updated donators.json data
 * and detailed API usage / delta metrics.
 */
export async function syncDonators({
  apiKey,
  existingData,
  from = null,
  to = null,
  full = false,
  refreshNames = false,
  limit = null,
  nowUnixSeconds = Math.floor(Date.now() / 1000),
  fetchImpl = globalThis.fetch,
  sleep = defaultSleep,
  paceMs = DEFAULT_PACE_MS,
  baseBackoffMs = DEFAULT_BASE_BACKOFF_MS,
  maxRetries = DEFAULT_MAX_RETRIES,
  pageSize = DEFAULT_PAGE_SIZE,
  maxPages = DEFAULT_MAX_PAGES,
  apiBaseUrl = TORN_API_BASE_URL,
}) {
  const baseData = existingData ?? createEmptyDonatorsData();
  const recipientId = baseData.recipient?.tornId ?? DEFAULT_RECIPIENT_ID;
  const recipientName = baseData.recipient?.name ?? DEFAULT_RECIPIENT_NAME;

  const existingSeenIds = new Set(baseData.syncState?.seenLogIds ?? []);
  const existingNameCache = new Map();
  const existingMetadata = new Map();

  for (const entry of baseData.donators ?? []) {
    if (!isPlaceholderName(entry.name)) {
      existingNameCache.set(entry.tornId, entry.name);
    }
    existingMetadata.set(entry.tornId, {
      ...(entry.note ? { note: entry.note } : {}),
      ...(entry.tier ? { tier: entry.tier } : {}),
    });
  }

  const minLogTimestamp =
    typeof baseData.syncState?.minLogTimestamp === 'number' &&
    Number.isFinite(baseData.syncState.minLogTimestamp) &&
    baseData.syncState.minLogTimestamp > 0
      ? Math.floor(baseData.syncState.minLogTimestamp)
      : null;

  const effectiveTo = to ?? nowUnixSeconds;
  let effectiveFrom;
  if (full) {
    effectiveFrom = from ?? minLogTimestamp;
  } else if (from !== null) {
    effectiveFrom = from;
  } else if (
    typeof baseData.syncState?.latestLogTimestamp === 'number' &&
    baseData.syncState.latestLogTimestamp > 0
  ) {
    effectiveFrom =
      minLogTimestamp !== null
        ? Math.max(baseData.syncState.latestLogTimestamp, minLogTimestamp)
        : baseData.syncState.latestLogTimestamp;
  } else {
    effectiveFrom = minLogTimestamp;
  }

  const requestJson = createTornRequester({
    apiKey,
    fetchImpl,
    sleep,
    paceMs,
    baseBackoffMs,
    maxRetries,
  });

  const { logs, pagesFetched } = await fetchItemReceiveLogs({
    requestJson,
    from: effectiveFrom,
    to: effectiveTo,
    existingSeenIds,
    full,
    pageSize,
    maxPages,
    apiBaseUrl,
  });

  const donatorMap = new Map();
  if (!full) {
    for (const entry of baseData.donators ?? []) {
      donatorMap.set(entry.tornId, { ...entry });
    }
  }

  const updatedSeenIds = full ? new Set() : new Set(existingSeenIds);
  let latestLogTimestamp = full ? null : (baseData.syncState?.latestLogTimestamp ?? null);
  let newDonationsCount = 0;
  let newXanaxAdded = 0;
  let skippedDuplicateLogs = 0;

  // Process logs chronologically so newer shoutout commands cleanly supersede older ones.
  const orderedLogs = [...logs].sort((a, b) => Number(a.timestamp ?? 0) - Number(b.timestamp ?? 0));

  for (const logEntry of orderedLogs) {
    const ts = Number(logEntry.timestamp);
    if (Number.isFinite(ts) && ts > 0) {
      const floorTs = Math.floor(ts);
      if (minLogTimestamp !== null && floorTs < minLogTimestamp) {
        continue;
      }
      if (latestLogTimestamp === null || floorTs > latestLogTimestamp) {
        latestLogTimestamp = floorTs;
      }
    }

    const donation = extractXanaxDonationFromLog(logEntry, recipientId);
    if (!donation) continue;

    if (!full && updatedSeenIds.has(donation.logId)) {
      skippedDuplicateLogs += 1;
      continue;
    }

    updatedSeenIds.add(donation.logId);
    newDonationsCount += 1;
    newXanaxAdded += donation.xanaxQty;

    const current = donatorMap.get(donation.senderId);
    if (current) {
      current.xanaxCount += donation.xanaxQty;
      current.firstDonatedAt =
        current.firstDonatedAt !== undefined
          ? Math.min(current.firstDonatedAt, donation.timestamp)
          : donation.timestamp;
      current.lastDonatedAt =
        current.lastDonatedAt !== undefined
          ? Math.max(current.lastDonatedAt, donation.timestamp)
          : donation.timestamp;
      if (donation.note) {
        current.note = donation.note;
      }
    } else {
      const preserved = existingMetadata.get(donation.senderId) ?? {};
      donatorMap.set(donation.senderId, {
        tornId: donation.senderId,
        name: existingNameCache.get(donation.senderId) ?? `Player #${donation.senderId}`,
        xanaxCount: donation.xanaxQty,
        firstDonatedAt: donation.timestamp,
        lastDonatedAt: donation.timestamp,
        ...preserved,
        ...(donation.note ? { note: donation.note } : {}),
      });
    }
  }

  // Also retain boundary log IDs at latestLogTimestamp so non-Xanax or Xanax logs at the exact
  // watermark second are tracked cleanly on the next incremental run.
  if (latestLogTimestamp !== null) {
    for (const logEntry of logs) {
      if (Math.floor(Number(logEntry.timestamp)) === latestLogTimestamp) {
        updatedSeenIds.add(logEntry.id);
      }
    }
  }

  const activeIds = [...donatorMap.keys()];
  const { names, lookupsMade } = await resolvePlayerNames({
    tornIds: activeIds,
    existingNameCache,
    refreshNames,
    requestJson,
    apiBaseUrl,
  });

  const mergedDonators = [];
  for (const [tornId, record] of donatorMap.entries()) {
    if (record.xanaxCount <= 0) continue;
    const preserved = existingMetadata.get(tornId) ?? {};
    const finalRecord = {
      tornId,
      name: names.get(tornId) ?? record.name ?? `Player #${tornId}`,
      xanaxCount: record.xanaxCount,
    };
    if (record.firstDonatedAt !== undefined) {
      finalRecord.firstDonatedAt = record.firstDonatedAt;
    }
    if (record.lastDonatedAt !== undefined) {
      finalRecord.lastDonatedAt = record.lastDonatedAt;
    }
    const note = record.note ?? preserved.note;
    if (note) finalRecord.note = note;
    const tier = record.tier ?? preserved.tier;
    if (tier) finalRecord.tier = tier;
    mergedDonators.push(finalRecord);
  }

  const sortedDonators = sortStoredDonators(mergedDonators);
  const finalDonators = limit !== null ? sortedDonators.slice(0, limit) : sortedDonators;

  const data = {
    version: 1,
    recipient: {
      name: recipientName,
      tornId: recipientId,
    },
    item: {
      id: XANAX_ITEM_ID,
      name: XANAX_ITEM_NAME,
    },
    syncState: {
      ...(minLogTimestamp !== null ? { minLogTimestamp } : {}),
      lastSyncedAt: nowUnixSeconds,
      latestLogTimestamp,
      seenLogIds: [...updatedSeenIds].sort(),
    },
    donators: finalDonators,
  };

  return {
    data,
    stats: {
      mode: full ? 'full' : 'incremental',
      windowFrom: effectiveFrom,
      windowTo: effectiveTo,
      logPagesFetched: pagesFetched,
      nameLookups: lookupsMade,
      totalApiRequests: pagesFetched + lookupsMade,
      logsInspected: logs.length,
      newDonationsCount,
      newXanaxAdded,
      skippedDuplicateLogs,
      totalDonators: finalDonators.length,
    },
  };
}

export function formatSyncSummary(result, { dryRun = false, outPath = DEFAULT_OUT_PATH } = {}) {
  const { data, stats } = result;
  const lines = [
    `The Torn Pages — Xanax Donators Sync (${stats.mode}${dryRun ? ', dry-run' : ''})`,
    `Window: from=${stats.windowFrom ?? 'beginning'} to=${stats.windowTo}`,
    `API Requests: ${stats.totalApiRequests} total (${stats.logPagesFetched} log page${stats.logPagesFetched === 1 ? '' : 's'}, ${stats.nameLookups} name lookup${stats.nameLookups === 1 ? '' : 's'})`,
    `New Donations: ${stats.newDonationsCount} (+${stats.newXanaxAdded} Xanax, ${stats.skippedDuplicateLogs} duplicate log${stats.skippedDuplicateLogs === 1 ? '' : 's'} skipped)`,
    `Output: ${dryRun ? `dry-run (would write ${outPath})` : outPath}`,
  ];

  if (data.donators.length === 0) {
    lines.push('Leaderboard: (empty — no Xanax donations recorded yet)');
  } else {
    lines.push('');
    lines.push('Rank | Patron                          | Xanax');
    lines.push('-----+---------------------------------+--------');
    data.donators.forEach((entry, index) => {
      const rank = `#${index + 1}`.padEnd(4);
      const label = `${entry.name} [${entry.tornId}]`.slice(0, 31).padEnd(31);
      const qty = String(entry.xanaxCount).padStart(6);
      lines.push(`${rank} | ${label} | ${qty}`);
    });
  }

  return lines.join('\n');
}

export function writeDonatorsData(filePath, data) {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

export async function runCli(argv = process.argv.slice(2), deps = {}) {
  const options = parseCliArgs(argv, deps.env ?? process.env);
  const stdout = deps.stdout ?? ((msg) => console.log(msg));

  if (options.help) {
    stdout(getHelpText());
    return { exitCode: 0, help: true };
  }

  const existingData = loadDonatorsData(options.out);
  const result = await syncDonators({
    apiKey: options.apiKey,
    existingData,
    from: options.from,
    to: options.to,
    full: options.full,
    refreshNames: options.refreshNames,
    limit: options.limit,
    nowUnixSeconds: deps.nowUnixSeconds,
    fetchImpl: deps.fetchImpl,
    sleep: deps.sleep,
    paceMs: deps.paceMs,
    baseBackoffMs: deps.baseBackoffMs,
    maxRetries: deps.maxRetries,
    pageSize: deps.pageSize,
    maxPages: deps.maxPages,
    apiBaseUrl: deps.apiBaseUrl,
  });

  if (!options.dryRun) {
    writeDonatorsData(options.out, result.data);
  }

  stdout(formatSyncSummary(result, { dryRun: options.dryRun, outPath: options.out }));
  return { exitCode: 0, result };
}

const isMainModule =
  typeof process !== 'undefined' &&
  typeof process.argv?.[1] === 'string' &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isMainModule) {
  runCli().catch((error) => {
    let message = error instanceof Error ? error.message : String(error);
    const secretsToScrub = [
      process.env.EPEAT_FULL_ACCESS_APIKEY,
      process.env.TORN_API_KEY,
    ];
    try {
      const parsed = parseCliArgs(process.argv.slice(2));
      if (parsed.apiKey) secretsToScrub.push(parsed.apiKey);
    } catch {
      // Ignore parse failures when building scrub list.
    }
    for (const secret of secretsToScrub) {
      if (secret && secret.trim()) {
        message = sanitizeSecret(message, secret.trim());
      }
    }
    console.error(`Error: ${message}`);
    process.exitCode = 1;
  });
}
