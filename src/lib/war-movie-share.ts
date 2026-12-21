import QRCode from 'qrcode';
import type { RawAttack } from './warMetrics';
import {
  buildWarMovieReel,
  type BuildWarMovieReelInput,
  type WarMovieHitEvent,
  type WarMovieReel,
} from './war-movie-timeline';

// ── Public Constants & Contracts ────────────────────────────────────────────

export const MOVIE_DATA_HASH_KEY = 'data';
export const MOVIE_PAYLOAD_PREFIX_COMPRESSED = 'm1.';
export const MOVIE_PAYLOAD_PREFIX_RAW = 'm0.';

/**
 * Comfortable smartphone-scannable QR character budget (Version 40-L holds up to
 * 2,953 bytes; targeting <= 2,150 chars keeps module density cleanly scannable).
 */
export const MAX_QR_URL_CHARS = 2150;
const MAX_DECOMPRESSED_BYTES = 1_500_000;
const MAX_DECODED_HITS = 25_000;

const RESULT_TABLE = [
  'Attacked',
  'Hospitalized',
  'Mugged',
  'Assist',
  'Lost',
  'Stalemate',
  'Escape',
  'Interrupted',
  'Timeout',
] as const;

type CompactHitTuple =
  | [number, number, number, number, number]
  | [number, number, number, number, number, number];

interface CompactMoviePayloadV1 {
  /** Schema version. */
  v: 1;
  /** Our faction name. */
  o: string;
  /** Opposing faction name. */
  e: string;
  /** Ranked war ID if known. */
  w: number | string | null;
  /** War start Unix timestamp (seconds). */
  s: number;
  /** War end Unix timestamp (seconds). */
  t: number;
  /** Optional target score. */
  g: number | null;
  /** Outcome code: 0=unknown, 1=victory, 2=defeat, 3=live. */
  r: 0 | 1 | 2 | 3;
  /** Intertitle PRNG seed. */
  d: number;
  /** Original total war hits before any QR highlight sampling. */
  n: number;
  /** Whether hits were highlight-sampled to fit inside a QR code. */
  q?: 1;
  /** Deduplicated fighter name dictionary. */
  p: string[];
  /** Delta-encoded compact war hit tuples: [dt, flags, attIdx, defIdx, respectCents, chain?]. */
  h: CompactHitTuple[];
}

export interface DecodedSharedWarMovie {
  movieInput: BuildWarMovieReelInput;
  originalHitCount: number;
  includedHitCount: number;
  isHighlightsEdition: boolean;
}

export interface ShareableWarMovieResult {
  fullUrl: string;
  fullPayload: string;
  qrUrl: string;
  qrPayload: string;
  qrIsSampled: boolean;
  qrHitCount: number;
  totalHitCount: number;
}

// ── Base64url & Deflate Helpers ─────────────────────────────────────────────

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  const base64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(input: string): Uint8Array {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);
  if (typeof atob === 'function') {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  return new Uint8Array(Buffer.from(padded, 'base64'));
}

async function compressDeflateRaw(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const stream = new CompressionStream('deflate-raw');
    const writer = stream.writable.getWriter();
    const writePromise = writer
      .write(data as unknown as BufferSource)
      .then(() => writer.close());
    const reader = stream.readable.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        total += value.byteLength;
      }
    }
    await writePromise;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.byteLength;
    }
    return out;
  } catch {
    return null;
  }
}

async function decompressDeflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot decompress shared war movie links (missing DecompressionStream).');
  }
  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  const writePromise = writer
    .write(data as unknown as BufferSource)
    .then(() => writer.close());
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > MAX_DECOMPRESSED_BYTES) {
        await reader.cancel();
        throw new Error('Shared war movie payload exceeds the maximum allowed size.');
      }
      chunks.push(value);
    }
  }
  await writePromise;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

// ── Result & Outcome Code Mappers ───────────────────────────────────────────

function encodeResultCode(result: string): number {
  const lower = result.trim().toLowerCase();
  const idx = RESULT_TABLE.findIndex(r => r.toLowerCase() === lower);
  if (idx >= 0) return idx;
  if (lower.includes('hosp')) return 1;
  if (lower.includes('mug')) return 2;
  if (lower.includes('assist')) return 3;
  if (lower.includes('lost') || lower.includes('lose')) return 4;
  if (lower.includes('stale')) return 5;
  if (lower.includes('escape')) return 6;
  if (lower.includes('interrupt')) return 7;
  if (lower.includes('time')) return 8;
  return 0;
}

function decodeResultCode(code: number): string {
  return RESULT_TABLE[code] ?? 'Attacked';
}

function encodeOutcomeCode(reel: WarMovieReel): 0 | 1 | 2 | 3 {
  if (reel.winnerSide === 'ongoing') return 3;
  if (reel.winnerSide === 'ours') return 1;
  if (reel.winnerSide === 'theirs') return 2;
  return 0;
}

// ── Compact Packing & Highlight Sampling ────────────────────────────────────

function packHitsToPayload(
  reel: WarMovieReel,
  hits: readonly WarMovieHitEvent[],
  seed: number,
  sampled: boolean,
): CompactMoviePayloadV1 {
  const nameToIndex = new Map<string, number>();
  const names: string[] = [];

  const internName = (raw: string): number => {
    const trimmed = raw.trim().slice(0, 32) || 'Fighter';
    const existing = nameToIndex.get(trimmed);
    if (existing !== undefined) return existing;
    const idx = names.length;
    names.push(trimmed);
    nameToIndex.set(trimmed, idx);
    return idx;
  };

  let prevTs = reel.warStart;
  const rows: CompactHitTuple[] = hits.map(hit => {
    const dt = Math.max(0, Math.round(hit.timestamp - prevTs));
    prevTs = hit.timestamp;

    const resultCode = encodeResultCode(hit.result);
    const flags =
      (hit.side === 'ours' ? 1 : 0) |
      (hit.isWin ? 2 : 0) |
      (hit.isStealth ? 4 : 0) |
      (hit.isGroup ? 8 : 0) |
      (hit.isRetaliation ? 16 : 0) |
      (resultCode << 5);

    const attIdx = hit.isStealth ? -1 : internName(hit.attackerName);
    const defIdx = internName(hit.defenderName);
    const respectCents = Math.max(0, Math.round(hit.respectGain * 100));

    if (hit.chain >= 10) {
      return [dt, flags, attIdx, defIdx, respectCents, hit.chain];
    }
    return [dt, flags, attIdx, defIdx, respectCents];
  });

  return {
    v: 1,
    o: reel.ourFactionName.slice(0, 64),
    e: reel.opposingFactionName.slice(0, 64),
    w: reel.warId,
    s: Math.round(reel.warStart),
    t: Math.round(reel.warEnd),
    g: reel.warTarget !== null ? Math.round(reel.warTarget) : null,
    r: encodeOutcomeCode(reel),
    d: seed >>> 0,
    n: reel.totalWarHits,
    ...(sampled ? { q: 1 as const } : {}),
    p: names,
    h: rows,
  };
}

/**
 * Selects a faithful subset of `maxHits` war hits for giant wars so the
 * Tug-of-War curve, quiet gaps, lead changes, big chains, and final score
 * all remain intact inside a scannable QR code.
 */
function sampleHighlightHits(
  hits: readonly WarMovieHitEvent[],
  maxHits: number,
  finalOurScore: number,
  finalTheirScore: number,
): WarMovieHitEvent[] {
  if (hits.length <= maxHits) return [...hits];
  if (maxHits <= 2) return hits.length >= 2 ? [hits[0], hits[hits.length - 1]] : [...hits];

  const mustKeep = new Set<number>([0, hits.length - 1]);
  let prevLeadSign = 0;

  for (let i = 1; i < hits.length - 1; i++) {
    const h = hits[i];
    const prev = hits[i - 1];
    const leadSign = h.leadAfter >= 5 ? 1 : h.leadAfter <= -5 ? -1 : prevLeadSign;

    // Keep quiet-gap boundaries, lead changes, and major chain milestones
    if (h.timestamp - prev.timestamp >= 1800) {
      mustKeep.add(i);
    } else if (prevLeadSign !== 0 && leadSign !== 0 && leadSign !== prevLeadSign) {
      mustKeep.add(i);
    } else if (h.chain === 25 || h.chain === 50 || h.chain === 100 || h.chain === 250 || h.chain === 500) {
      mustKeep.add(i);
    }
    if (leadSign !== 0) prevLeadSign = leadSign;
  }

  // Fill remaining slots evenly across the war timeline
  const selectedIndices = new Set<number>();
  for (const idx of Array.from(mustKeep).slice(0, maxHits)) {
    selectedIndices.add(idx);
  }

  const remaining = maxHits - selectedIndices.size;
  if (remaining > 0) {
    const step = (hits.length - 1) / (remaining + 1);
    for (let k = 1; k <= remaining; k++) {
      let candidate = Math.round(k * step);
      while (selectedIndices.has(candidate) && candidate < hits.length - 1) {
        candidate++;
      }
      selectedIndices.add(Math.min(hits.length - 1, candidate));
    }
  }

  const ordered = Array.from(selectedIndices)
    .sort((a, b) => a - b)
    .map(idx => ({ ...hits[idx] }));

  // Scale sampled winning respect proportionally so the final tug-of-war score matches the real war!
  const sampledOurSum = ordered.reduce(
    (sum, h) => sum + (h.side === 'ours' && h.isWin ? (h.respectGain > 0 ? h.respectGain : 1) : 0),
    0,
  );
  const sampledTheirSum = ordered.reduce(
    (sum, h) => sum + (h.side === 'theirs' && h.isWin ? (h.respectGain > 0 ? h.respectGain : 1) : 0),
    0,
  );

  const ourScale = sampledOurSum > 0 && finalOurScore > 0 ? finalOurScore / sampledOurSum : 1;
  const theirScale = sampledTheirSum > 0 && finalTheirScore > 0 ? finalTheirScore / sampledTheirSum : 1;

  for (const h of ordered) {
    if (!h.isWin) continue;
    const base = h.respectGain > 0 ? h.respectGain : 1;
    const scale = h.side === 'ours' ? ourScale : theirScale;
    h.respectGain = Math.round(base * scale * 100) / 100;
  }

  return ordered;
}

// ── Public Encode / Decode API ──────────────────────────────────────────────

async function encodeCompactPayload(payload: CompactMoviePayloadV1): Promise<string> {
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  const compressed = await compressDeflateRaw(bytes);
  if (compressed && compressed.byteLength < bytes.byteLength) {
    return `${MOVIE_PAYLOAD_PREFIX_COMPRESSED}${bytesToBase64Url(compressed)}`;
  }
  return `${MOVIE_PAYLOAD_PREFIX_RAW}${bytesToBase64Url(bytes)}`;
}

export async function encodeWarMoviePayload(
  reel: WarMovieReel,
  options?: { seed?: number; maxHits?: number },
): Promise<{ payload: string; hitCount: number; sampled: boolean }> {
  const seed = options?.seed ?? ((Number(reel.warId) || 1924) ^ reel.totalWarHits);
  const shouldSample = options?.maxHits !== undefined && reel.hits.length > options.maxHits;
  const selectedHits = shouldSample
    ? sampleHighlightHits(reel.hits, options.maxHits!, reel.finalOurScore, reel.finalTheirScore)
    : reel.hits;

  const compact = packHitsToPayload(reel, selectedHits, seed, shouldSample);
  const payload = await encodeCompactPayload(compact);
  return {
    payload,
    hitCount: selectedHits.length,
    sampled: shouldSample,
  };
}

export function buildMovieShareUrl(basePageUrl: string, payload: string): string {
  const cleanBase = basePageUrl.split('#')[0];
  return `${cleanBase}#${MOVIE_DATA_HASH_KEY}=${payload}`;
}

/**
 * Extracts the `#data=<payload>` value from a URL hash string, or returns null
 * if the hash is not a shared War Movie link.
 */
export function extractMovieDataFromHash(hash: string | null | undefined): string | null {
  if (typeof hash !== 'string') return null;
  const trimmed = hash.trim().replace(/^#/, '');
  if (!trimmed) return null;

  for (const part of trimmed.split('&')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim().toLowerCase();
    const val = part.slice(eqIdx + 1).trim();
    if (key === MOVIE_DATA_HASH_KEY && val.length > 0) {
      return val;
    }
  }
  return null;
}

/**
 * Decodes a `#data=` compressed war movie payload back into a `BuildWarMovieReelInput`
 * ready for immediate playback in `WarMoviePlayer` (zero API key required).
 */
export async function decodeWarMovieDataPayload(
  rawPayload: string,
): Promise<DecodedSharedWarMovie> {
  const trimmed = rawPayload.trim();
  if (!trimmed) {
    throw new Error('Shared war movie link is empty.');
  }

  let jsonText: string;
  if (trimmed.startsWith(MOVIE_PAYLOAD_PREFIX_COMPRESSED)) {
    const bytes = base64UrlToBytes(trimmed.slice(MOVIE_PAYLOAD_PREFIX_COMPRESSED.length));
    const inflated = await decompressDeflateRaw(bytes);
    jsonText = new TextDecoder().decode(inflated);
  } else if (trimmed.startsWith(MOVIE_PAYLOAD_PREFIX_RAW)) {
    const bytes = base64UrlToBytes(trimmed.slice(MOVIE_PAYLOAD_PREFIX_RAW.length));
    jsonText = new TextDecoder().decode(bytes);
  } else {
    throw new Error('Unrecognized war movie link format.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Shared war movie link contains corrupted data.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Shared war movie payload is malformed.');
  }

  const data = parsed as Partial<CompactMoviePayloadV1>;
  if (data.v !== 1 || !Array.isArray(data.p) || !Array.isArray(data.h)) {
    throw new Error('Unsupported shared war movie version or structure.');
  }
  if (data.h.length > MAX_DECODED_HITS) {
    throw new Error('Shared war movie contains too many hits.');
  }

  const ourFactionId = 100001;
  const opposingFactionId = 100002;
  const ourFactionName =
    typeof data.o === 'string' && data.o.trim() ? data.o.trim().slice(0, 64) : 'Our Faction';
  const opposingFactionName =
    typeof data.e === 'string' && data.e.trim() ? data.e.trim().slice(0, 64) : 'Opposing Faction';
  const warStart =
    typeof data.s === 'number' && Number.isFinite(data.s) && data.s > 0
      ? Math.round(data.s)
      : Math.floor(Date.now() / 1000);
  const warEnd =
    typeof data.t === 'number' && Number.isFinite(data.t) && data.t >= warStart
      ? Math.round(data.t)
      : warStart;
  const warTarget =
    typeof data.g === 'number' && Number.isFinite(data.g) && data.g > 0 ? data.g : null;
  const warId =
    typeof data.w === 'number' || typeof data.w === 'string' ? data.w : null;
  const seed = typeof data.d === 'number' && Number.isFinite(data.d) ? data.d : 1924;

  const isLive = data.r === 3;
  const warResult: 'victory' | 'defeat' | 'unknown' =
    data.r === 1 ? 'victory' : data.r === 2 ? 'defeat' : 'unknown';

  const names = data.p.map(n => (typeof n === 'string' ? n.slice(0, 32) : 'Fighter'));
  const attacks: RawAttack[] = [];
  let cursorTs = warStart;

  for (let i = 0; i < data.h.length; i++) {
    const row = data.h[i];
    if (!Array.isArray(row) || row.length < 5) continue;

    const dt = typeof row[0] === 'number' && Number.isFinite(row[0]) && row[0] >= 0 ? row[0] : 0;
    const flags = typeof row[1] === 'number' && Number.isFinite(row[1]) ? row[1] : 0;
    const attIdx = typeof row[2] === 'number' ? row[2] : -1;
    const defIdx = typeof row[3] === 'number' ? row[3] : -1;
    const respectCents = typeof row[4] === 'number' && Number.isFinite(row[4]) ? row[4] : 0;
    const chain = typeof row[5] === 'number' && Number.isFinite(row[5]) ? row[5] : 0;

    cursorTs += Math.round(dt);

    const isOurs = (flags & 1) !== 0;
    const isStealth = (flags & 4) !== 0;
    const isGroup = (flags & 8) !== 0;
    const isRetaliation = (flags & 16) !== 0;
    const resultCode = (flags >> 5) & 0x0f;
    const result = decodeResultCode(resultCode);

    const attName = !isStealth && attIdx >= 0 && attIdx < names.length ? names[attIdx] : null;
    const defName = defIdx >= 0 && defIdx < names.length ? names[defIdx] : 'Defender';

    attacks.push({
      id: i + 1,
      started: Math.max(1, cursorTs - 4),
      ended: cursorTs,
      attacker_id: isStealth ? null : 10_000 + Math.max(0, attIdx),
      attacker_name: attName,
      attacker_faction_id: isStealth ? null : isOurs ? ourFactionId : opposingFactionId,
      defender_id: 20_000 + Math.max(0, defIdx),
      defender_name: defName,
      defender_faction_id: isOurs ? opposingFactionId : ourFactionId,
      defender_faction_name: isOurs ? opposingFactionName : ourFactionName,
      is_ranked_war: true,
      is_interrupted: result === 'Interrupted',
      is_raid: false,
      mod_war: 2,
      chain,
      result,
      respect_gain: respectCents / 100,
      mod_fair_fight: 2.0,
      mod_group: isGroup ? 1.25 : 1,
      mod_retaliation: isRetaliation ? 1.5 : 1,
      mod_overseas: 1,
      mod_chain: 1,
    });
  }

  const originalHitCount =
    typeof data.n === 'number' && Number.isFinite(data.n) && data.n >= attacks.length
      ? Math.round(data.n)
      : attacks.length;

  return {
    movieInput: {
      attacks,
      ourFactionId,
      ourFactionName,
      opposingFactionId,
      opposingFactionName,
      warId,
      warStart,
      warEnd: Math.max(warEnd, cursorTs),
      warTarget,
      warResult,
      isLive,
      seed,
    },
    originalHitCount,
    includedHitCount: attacks.length,
    isHighlightsEdition: data.q === 1 || originalHitCount > attacks.length,
  };
}

/**
 * Generates BOTH the lossless full `#data=` URL and a guaranteed-scannable QR `#data=` URL
 * (which equals the full URL whenever the war fits within `MAX_QR_URL_CHARS`, and otherwise
 * uses smart highlight sampling so any smartphone camera can still scan the QR reliably).
 */
export async function buildShareableWarMovieLinks(
  reel: WarMovieReel,
  basePageUrl: string,
  options?: { seed?: number; maxQrChars?: number },
): Promise<ShareableWarMovieResult> {
  const maxQrChars = options?.maxQrChars ?? MAX_QR_URL_CHARS;
  const full = await encodeWarMoviePayload(reel, { seed: options?.seed });
  const fullUrl = buildMovieShareUrl(basePageUrl, full.payload);

  if (fullUrl.length <= maxQrChars || reel.hits.length <= 2) {
    return {
      fullUrl,
      fullPayload: full.payload,
      qrUrl: fullUrl,
      qrPayload: full.payload,
      qrIsSampled: false,
      qrHitCount: reel.hits.length,
      totalHitCount: reel.hits.length,
    };
  }

  // Binary search the maximum number of sampled hits whose compressed QR URL fits <= maxQrChars
  let lo = 12;
  let hi = Math.min(reel.hits.length - 1, 600);
  let bestPayload = full.payload;
  let bestUrl = fullUrl;
  let bestHitCount = reel.hits.length;

  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const candidate = await encodeWarMoviePayload(reel, {
      seed: options?.seed,
      maxHits: mid,
    });
    const candidateUrl = buildMovieShareUrl(basePageUrl, candidate.payload);
    if (candidateUrl.length <= maxQrChars) {
      bestPayload = candidate.payload;
      bestUrl = candidateUrl;
      bestHitCount = candidate.hitCount;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  // Safety fallback if base URL itself is unusually long
  if (bestUrl.length > maxQrChars) {
    const minimal = await encodeWarMoviePayload(reel, {
      seed: options?.seed,
      maxHits: Math.min(10, reel.hits.length),
    });
    bestPayload = minimal.payload;
    bestUrl = buildMovieShareUrl(basePageUrl, minimal.payload);
    bestHitCount = minimal.hitCount;
  }

  return {
    fullUrl,
    fullPayload: full.payload,
    qrUrl: bestUrl,
    qrPayload: bestPayload,
    qrIsSampled: bestHitCount < reel.hits.length,
    qrHitCount: bestHitCount,
    totalHitCount: reel.hits.length,
  };
}

// ── QR Code SVG & PNG Generators ────────────────────────────────────────────

export async function generateMovieQrSvg(url: string): Promise<string> {
  return QRCode.toString(url, {
    type: 'svg',
    errorCorrectionLevel: 'L',
    margin: 2,
    color: {
      dark: '#1a130b',
      light: '#f5ead0',
    },
  });
}

export async function generateMovieQrDataUrl(url: string, width = 360): Promise<string> {
  return QRCode.toDataURL(url, {
    errorCorrectionLevel: 'L',
    margin: 3,
    width,
    color: {
      dark: '#1a130b',
      light: '#f5ead0',
    },
  });
}

/**
 * Convenience re-export to verify decoded shared reels build cleanly.
 */
export function buildReelFromDecodedMovie(decoded: DecodedSharedWarMovie): WarMovieReel {
  return buildWarMovieReel(decoded.movieInput);
}
