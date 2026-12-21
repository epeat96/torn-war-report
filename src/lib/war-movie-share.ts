import QRCode, { type QRCodeSegment } from 'qrcode';
import type { RawAttack } from './warMetrics';
import {
  buildWarMovieReel,
  type BuildWarMovieReelInput,
  type WarMovieHitEvent,
  type WarMovieReel,
} from './war-movie-timeline';

// ── Public Constants & Contracts ────────────────────────────────────────────

export const MOVIE_DATA_HASH_KEY = 'data';
/** v3: Max-compression per-faction MTF columnar binary + deflate-raw + Base41 QR Alphanumeric. */
export const MOVIE_PAYLOAD_PREFIX_V3 = 'M3.';
/** v3 uncompressed fallback (when CompressionStream is unavailable or larger). */
export const MOVIE_PAYLOAD_PREFIX_V3_RAW = 'M3R.';
/** Legacy v2: Columnar binary varint + deflate-raw + base64url (backwards-compatible decoding). */
export const MOVIE_PAYLOAD_PREFIX_V2 = 'm2.';
/** Legacy v2 uncompressed fallback. */
export const MOVIE_PAYLOAD_PREFIX_V2_RAW = 'm2r.';
/** Legacy v1 compressed JSON format. */
export const MOVIE_PAYLOAD_PREFIX_COMPRESSED = 'm1.';
/** Legacy v1 uncompressed JSON format. */
export const MOVIE_PAYLOAD_PREFIX_RAW = 'm0.';

/**
 * Physical QR Version 40-L Alphanumeric ceiling is 4,296 chars (~2,810 compressed bytes
 * after the ~50-byte URL prefix in multi-segment Byte + Alphanumeric mode).
 */
export const MAX_QR_URL_CHARS = 4296;
export const MAX_QR_VERSION = 40;
/** Compact fast-scanning QR ceiling when user explicitly chooses Highlights Edition. */
export const HIGHLIGHTS_QR_MAX_VERSION = 28;
/** Safe URL fragment length ceiling across all browsers, PDF viewers & clipboards (~8,000+ hits). */
export const MAX_FULL_LINK_URL_CHARS = 32_000;
/** Recommended hit count above which watching Highlights gives a clearer movie experience. */
export const RECOMMENDED_HIGHLIGHTS_HIT_THRESHOLD = 600;
/** Default target hit count when watching the Highlights cut directly in the theater. */
export const THEATER_HIGHLIGHTS_MAX_HITS = 260;
const MAX_DECOMPRESSED_BYTES = 2_500_000;
const MAX_DECODED_HITS = 50_000;

/**
 * 41-character URL-fragment-safe & Markdown-safe subset of QR Alphanumeric charset
 * (`0-9 A-Z $ % * + - . / :` minus space, `%`, `*`, and `.`).
 * Since 41^3 = 68,921 >= 65,536, every 2 raw bytes pack into 3 QR Alphanumeric chars
 * (= 16.5 QR bits vs 21.33 QR bits in Base64url Byte mode — +29% raw byte density
 * plus full Version 40-L Alphanumeric capacity!).
 */
const BASE41_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ$+-/:';
const BASE41_DECODE = (() => {
  const table = new Int8Array(128).fill(-1);
  for (let i = 0; i < BASE41_ALPHABET.length; i++) {
    table[BASE41_ALPHABET.charCodeAt(i)] = i;
  }
  return table;
})();

const QR_ALPHANUMERIC_REGEX = /^[0-9A-Z $%*+\-./:]+$/;

const RESULT_TABLE = [
  'Attacked',     // 0 (win)
  'Hospitalized', // 1 (win)
  'Mugged',       // 2 (win)
  'Assist',       // 3 (non-win)
  'Lost',         // 4 (non-win)
  'Stalemate',    // 5 (non-win)
  'Escape',       // 6 (non-win)
  'Interrupted',  // 7 (non-win)
  'Timeout',      // 8 (non-win)
] as const;

const CHAIN_MILESTONES = [
  10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000,
] as const;

const DT_QUANTUM_TABLE = [1, 15, 30, 60] as const;

export type MovieCompressionTier = 'exact' | 'cinema' | 'compact' | 'ultra';

interface TierProfile {
  readonly tier: MovieCompressionTier;
  readonly dtQuantumCode: 0 | 1 | 2 | 3;
  readonly respectMode: 0 | 1 | 2 | 3;
}

const COMPRESSION_TIERS: readonly TierProfile[] = [
  { tier: 'exact', dtQuantumCode: 0, respectMode: 0 },   // 1s timestamps, 0.1 respect
  { tier: 'cinema', dtQuantumCode: 1, respectMode: 1 },  // 15s buckets, 0.5 error-diffused respect
  { tier: 'compact', dtQuantumCode: 2, respectMode: 2 }, // 30s buckets, 1.0 error-diffused respect
  { tier: 'ultra', dtQuantumCode: 3, respectMode: 3 },   // 60s buckets, exact-total avg respect
];

type CompactHitTuple =
  | [number, number, number, number, number]
  | [number, number, number, number, number, number];

interface LegacyCompactMoviePayloadV1 {
  v: 1;
  o: string;
  e: string;
  w: number | string | null;
  s: number;
  t: number;
  g: number | null;
  r: 0 | 1 | 2 | 3;
  d: number;
  n: number;
  q?: 1;
  p: string[];
  h: CompactHitTuple[];
}

export interface DecodedSharedWarMovie {
  movieInput: BuildWarMovieReelInput;
  originalHitCount: number;
  includedHitCount: number;
  isHighlightsEdition: boolean;
}

export type MovieShareEditionMode = 'auto' | 'highlights';

export interface ShareableWarMovieResult {
  fullUrl: string;
  fullPayload: string;
  fullHitCount: number;
  fullLinkIsHighlights: boolean;
  qrUrl: string;
  qrPayload: string;
  qrIsSampled: boolean;
  qrHitCount: number;
  totalHitCount: number;
  /** QR symbol version (1..40) at Error Correction Level L. */
  qrVersion: number;
  /** Precision tier used for the QR code (`exact`, `cinema`, `compact`, or `ultra`). */
  qrTier: MovieCompressionTier;
  /** Raw binary byte size of the full link before deflate-raw compression. */
  rawBinaryBytes: number;
  /** Deflate-compressed byte size of the full link before Base41 encoding. */
  compressedBytes: number;
}

// ── Base41 (QR Alphanumeric, URL-Safe) & Base64url (Legacy) Codecs ──────────

export function bytesToBase41(bytes: Uint8Array): string {
  const chars: string[] = [];
  for (let i = 0; i < bytes.length; i += 2) {
    if (i + 1 < bytes.length) {
      let v = (bytes[i] << 8) | bytes[i + 1];
      const c0 = v % 41;
      v = Math.floor(v / 41);
      const c1 = v % 41;
      const c2 = Math.floor(v / 41);
      chars.push(BASE41_ALPHABET[c0], BASE41_ALPHABET[c1], BASE41_ALPHABET[c2]);
    } else {
      const v = bytes[i];
      chars.push(BASE41_ALPHABET[v % 41], BASE41_ALPHABET[Math.floor(v / 41)]);
    }
  }
  return chars.join('');
}

export function base41ToBytes(input: string): Uint8Array {
  const len = input.length;
  const rem = len % 3;
  if (rem === 1) {
    throw new Error('Corrupted Base41 war movie payload length.');
  }
  const fullPairs = Math.floor(len / 3);
  const out = new Uint8Array(fullPairs * 2 + (rem === 2 ? 1 : 0));
  let outIdx = 0;

  const decodeChar = (idx: number): number => {
    const code = input.charCodeAt(idx);
    if (code >= 128) throw new Error('Invalid character in Base41 war movie payload.');
    const val = BASE41_DECODE[code];
    if (val < 0) throw new Error('Invalid character in Base41 war movie payload.');
    return val;
  };

  for (let i = 0; i < fullPairs * 3; i += 3) {
    const v = decodeChar(i) + decodeChar(i + 1) * 41 + decodeChar(i + 2) * 1681;
    if (v > 0xffff) {
      throw new Error('Out-of-range Base41 triplet in war movie payload.');
    }
    out[outIdx++] = (v >> 8) & 0xff;
    out[outIdx++] = v & 0xff;
  }

  if (rem === 2) {
    const v = decodeChar(len - 2) + decodeChar(len - 1) * 41;
    if (v > 0xff) {
      throw new Error('Out-of-range Base41 trailing pair in war movie payload.');
    }
    out[outIdx++] = v;
  }

  return out;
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

// ── Compact Binary Varint Writer & Reader ───────────────────────────────────

class BinaryWriter {
  private buf: Uint8Array;
  private len = 0;
  private readonly encoder = new TextEncoder();

  constructor(initialCapacity = 1024) {
    this.buf = new Uint8Array(initialCapacity);
  }

  private ensure(extra: number): void {
    if (this.len + extra <= this.buf.length) return;
    let nextCap = this.buf.length * 2;
    while (nextCap < this.len + extra) nextCap *= 2;
    const grown = new Uint8Array(nextCap);
    grown.set(this.buf.subarray(0, this.len));
    this.buf = grown;
  }

  writeByte(b: number): void {
    this.ensure(1);
    this.buf[this.len++] = b & 0xff;
  }

  writeBytes(bytes: Uint8Array): void {
    this.ensure(bytes.length);
    this.buf.set(bytes, this.len);
    this.len += bytes.length;
  }

  /** Unsigned LEB128 varint (1 byte for 0..127, 2 bytes for 128..16,383). */
  writeVarUint(raw: number): void {
    let value = Math.max(0, Math.floor(Number.isFinite(raw) ? raw : 0));
    this.ensure(10);
    while (value >= 0x80) {
      this.buf[this.len++] = (value % 128) | 0x80;
      value = Math.floor(value / 128);
    }
    this.buf[this.len++] = value % 128;
  }

  writeString(str: string, maxBytes = 65536): void {
    const encoded = this.encoder.encode(str);
    const sliced = encoded.length > maxBytes ? encoded.subarray(0, maxBytes) : encoded;
    this.writeVarUint(sliced.length);
    this.writeBytes(sliced);
  }

  toUint8Array(): Uint8Array {
    return this.buf.slice(0, this.len);
  }
}

class BinaryReader {
  private offset = 0;
  private readonly decoder = new TextDecoder();
  private readonly buf: Uint8Array;

  constructor(buf: Uint8Array) {
    this.buf = buf;
  }

  readByte(): number {
    if (this.offset >= this.buf.length) {
      throw new Error('Unexpected end of shared war movie stream.');
    }
    return this.buf[this.offset++];
  }

  readVarUint(): number {
    let result = 0;
    let multiplier = 1;
    for (let shift = 0; shift < 8; shift++) {
      const byte = this.readByte();
      result += (byte & 0x7f) * multiplier;
      if ((byte & 0x80) === 0) return result;
      multiplier *= 128;
    }
    throw new Error('Corrupted varint in shared war movie stream.');
  }

  readString(): string {
    const byteLen = this.readVarUint();
    if (this.offset + byteLen > this.buf.length) {
      throw new Error('Truncated string in shared war movie stream.');
    }
    const slice = this.buf.subarray(this.offset, this.offset + byteLen);
    this.offset += byteLen;
    return this.decoder.decode(slice);
  }
}

// ── Deflate-Raw Compression Helpers ─────────────────────────────────────────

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

// ── Move-To-Front (MTF) Lossless Transform for Bursty Fighter Streams ───────

function mtfEncode(values: readonly number[], alphabetSize: number): number[] {
  const list = Array.from({ length: Math.max(1, alphabetSize) }, (_, i) => i);
  const out = new Array<number>(values.length);
  for (let i = 0; i < values.length; i++) {
    const val = values[i];
    const pos = list.indexOf(val);
    if (pos >= 0) {
      out[i] = pos;
      if (pos > 0) {
        list.splice(pos, 1);
        list.unshift(val);
      }
    } else {
      out[i] = val;
    }
  }
  return out;
}

function mtfDecode(positions: readonly number[], alphabetSize: number): number[] {
  const list = Array.from({ length: Math.max(1, alphabetSize) }, (_, i) => i);
  const out = new Array<number>(positions.length);
  for (let i = 0; i < positions.length; i++) {
    const pos = positions[i];
    if (pos >= 0 && pos < list.length) {
      const val = list[pos];
      out[i] = val;
      if (pos > 0) {
        list.splice(pos, 1);
        list.unshift(val);
      }
    } else {
      out[i] = pos;
    }
  }
  return out;
}

// ── Result, Milestone & Outcome Code Mappers ────────────────────────────────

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

function isWinResultCode(code: number): boolean {
  return code <= 2; // Attacked (0), Hospitalized (1), Mugged (2)
}

function encodeOutcomeCode(reel: WarMovieReel): 0 | 1 | 2 | 3 {
  if (reel.winnerSide === 'ongoing') return 3;
  if (reel.winnerSide === 'ours') return 1;
  if (reel.winnerSide === 'theirs') return 2;
  return 0;
}

function encodeChainMilestone(chain: number): number {
  return CHAIN_MILESTONES.indexOf(chain as (typeof CHAIN_MILESTONES)[number]);
}

function sanitizeFighterName(raw: string): string {
  return raw.replace(/[\r\n]+/g, ' ').trim().slice(0, 32) || 'Fighter';
}

// ── v3 Max-Compression Columnar Binary Serializer ───────────────────────────

/**
 * Serializes a war movie reel into v3 max-compression columnar binary format:
 * - Split per-faction frequency-sorted fighter dictionaries (`ourNames`, `theirNames`)
 *   packed as single newline-delimited UTF-8 blocks (eliminates per-name length prefixes
 *   and halves attacker/defender index ranges!).
 * - Optional Move-To-Front (MTF) transform on attacker & defender streams (auto-picked
 *   when smaller — dramatically compresses Torn hit bursts & pile-ons!).
 * - Adaptive timestamp quantum (`1s`, `15s`, `30s`, or `60s`) with zero cumulative drift.
 * - Adaptive respect precision (`0.1`, `0.5` error-diffused, `1.0` error-diffused, or
 *   `avg-per-side` exact final score — 0 bytes/hit for ultra-dense mega-wars!).
 * - Milestone-only sparse chain column (`10, 25, 50, 100, 250, 500, 1000...`).
 */
function serializeReelV3Binary(
  reel: WarMovieReel,
  hits: readonly WarMovieHitEvent[],
  seed: number,
  sampled: boolean,
  profile: TierProfile,
  useMtf: boolean,
): Uint8Array {
  // 1. Separate per-faction frequency-sorted dictionaries
  const ourCounts = new Map<string, number>();
  const theirCounts = new Map<string, number>();
  const tally = (map: Map<string, number>, raw: string) => {
    const clean = sanitizeFighterName(raw);
    map.set(clean, (map.get(clean) ?? 0) + 1);
  };

  for (const h of hits) {
    if (h.side === 'ours') {
      if (!h.isStealth) tally(ourCounts, h.attackerName);
      tally(theirCounts, h.defenderName);
    } else {
      if (!h.isStealth) tally(theirCounts, h.attackerName);
      tally(ourCounts, h.defenderName);
    }
  }

  const sortDict = (map: Map<string, number>) =>
    Array.from(map.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name]) => name);

  const ourNames = sortDict(ourCounts);
  const theirNames = sortDict(theirCounts);
  const ourIndex = new Map<string, number>();
  const theirIndex = new Map<string, number>();
  ourNames.forEach((n, idx) => ourIndex.set(n, idx));
  theirNames.forEach((n, idx) => theirIndex.set(n, idx));

  const w = new BinaryWriter(Math.max(256, hits.length * 5 + (ourNames.length + theirNames.length) * 10));

  // Header
  w.writeByte(3); // schema version 3
  const headerFlags =
    (encodeOutcomeCode(reel) & 0x03) |
    (sampled ? 0x04 : 0) |
    (useMtf ? 0x08 : 0) |
    ((profile.respectMode & 0x03) << 4) |
    ((profile.dtQuantumCode & 0x03) << 6);
  w.writeByte(headerFlags);

  w.writeString(reel.ourFactionName.slice(0, 64), 64);
  w.writeString(reel.opposingFactionName.slice(0, 64), 64);
  w.writeString(reel.warId !== null && reel.warId !== undefined ? String(reel.warId) : '', 32);
  w.writeVarUint(Math.round(reel.warStart));
  w.writeVarUint(Math.max(0, Math.round(reel.warEnd - reel.warStart)));
  w.writeVarUint(reel.warTarget !== null && reel.warTarget > 0 ? Math.round(reel.warTarget) : 0);
  w.writeVarUint(seed >>> 0);
  w.writeVarUint(reel.totalWarHits);

  // In respectMode === 3 (avg-per-side), write exact final score tenths once in the header
  if (profile.respectMode === 3) {
    w.writeVarUint(Math.max(0, Math.round(reel.finalOurScore * 10)));
    w.writeVarUint(Math.max(0, Math.round(reel.finalTheirScore * 10)));
  }

  // Compact newline-delimited per-faction name blocks
  w.writeString(ourNames.join('\n'), 65536);
  w.writeString(theirNames.join('\n'), 65536);

  // Hit count
  w.writeVarUint(hits.length);

  // Column 1: 1-byte flags per hit
  const resultCodes = new Uint8Array(hits.length);
  for (let i = 0; i < hits.length; i++) {
    const h = hits[i];
    const rc = encodeResultCode(h.result);
    resultCodes[i] = rc;
    const flags =
      (h.side === 'ours' ? 1 : 0) |
      (h.isStealth ? 2 : 0) |
      (h.isGroup ? 4 : 0) |
      (h.isRetaliation ? 8 : 0) |
      ((rc & 0x0f) << 4);
    w.writeByte(flags);
  }

  // Column 2: Bucketed delta timestamps (zero cumulative drift relative to warStart)
  const dtQuantum = DT_QUANTUM_TABLE[profile.dtQuantumCode];
  const baseTs = Math.round(reel.warStart);
  let prevBucket = 0;
  for (let i = 0; i < hits.length; i++) {
    const relSec = Math.max(0, Math.round(hits[i].timestamp) - baseTs);
    const bucket = Math.round(relSec / dtQuantum);
    const deltaBucket = Math.max(0, bucket - prevBucket);
    prevBucket = Math.max(prevBucket, bucket);
    w.writeVarUint(deltaBucket);
  }

  // Column 3 & 4: Per-faction attacker & defender indices (optionally MTF-encoded)
  const attRaw = new Array<number>(hits.length);
  const defRaw = new Array<number>(hits.length);
  for (let i = 0; i < hits.length; i++) {
    const h = hits[i];
    if (h.side === 'ours') {
      attRaw[i] = h.isStealth ? 0 : (ourIndex.get(sanitizeFighterName(h.attackerName)) ?? 0) + 1;
      defRaw[i] = theirIndex.get(sanitizeFighterName(h.defenderName)) ?? 0;
    } else {
      attRaw[i] = h.isStealth ? 0 : (theirIndex.get(sanitizeFighterName(h.attackerName)) ?? 0) + 1;
      defRaw[i] = ourIndex.get(sanitizeFighterName(h.defenderName)) ?? 0;
    }
  }

  const maxDictSize = Math.max(ourNames.length, theirNames.length) + 1;
  const attOut = useMtf ? mtfEncode(attRaw, maxDictSize) : attRaw;
  const defOut = useMtf ? mtfEncode(defRaw, maxDictSize) : defRaw;

  for (let i = 0; i < hits.length; i++) w.writeVarUint(attOut[i]);
  for (let i = 0; i < hits.length; i++) w.writeVarUint(defOut[i]);

  // Column 5: Respect values (ONLY for winning hits, skipped completely in respectMode === 3)
  if (profile.respectMode !== 3) {
    const scale = profile.respectMode === 0 ? 10 : profile.respectMode === 1 ? 2 : 1;
    let ourErr = 0;
    let theirErr = 0;
    for (let i = 0; i < hits.length; i++) {
      if (!isWinResultCode(resultCodes[i])) continue;
      const h = hits[i];
      const rawGain = Math.max(0, h.respectGain);
      if (scale === 10) {
        w.writeVarUint(Math.round(rawGain * 10));
      } else {
        // Error-diffused quantization keeps running & final Tug-of-War scores exact!
        const err = h.side === 'ours' ? ourErr : theirErr;
        const adjusted = Math.max(0, rawGain * scale + err);
        const quantized = Math.round(adjusted);
        const nextErr = adjusted - quantized;
        if (h.side === 'ours') ourErr = nextErr;
        else theirErr = nextErr;
        w.writeVarUint(quantized);
      }
    }
  }

  // Column 6: Sparse Torn chain milestones ONLY (10, 25, 50, 100, 250, 500, 1000...)
  const milestones: Array<{ idx: number; code: number }> = [];
  for (let i = 0; i < hits.length; i++) {
    const code = encodeChainMilestone(Math.round(hits[i].chain));
    if (code >= 0) {
      milestones.push({ idx: i, code });
    }
  }
  w.writeVarUint(milestones.length);
  let prevMilestoneIdx = 0;
  for (const m of milestones) {
    w.writeVarUint(m.idx - prevMilestoneIdx);
    prevMilestoneIdx = m.idx;
    w.writeByte(m.code);
  }

  return w.toUint8Array();
}

function deserializeReelV3Binary(bytes: Uint8Array): DecodedSharedWarMovie {
  const r = new BinaryReader(bytes);
  const version = r.readByte();
  if (version !== 3) {
    throw new Error(`Unsupported binary war movie version: ${version}.`);
  }

  const headerFlags = r.readByte();
  const outcomeCode = (headerFlags & 0x03) as 0 | 1 | 2 | 3;
  const sampledFlag = (headerFlags & 0x04) !== 0;
  const useMtf = (headerFlags & 0x08) !== 0;
  const respectMode = ((headerFlags >> 4) & 0x03) as 0 | 1 | 2 | 3;
  const dtQuantumCode = ((headerFlags >> 6) & 0x03) as 0 | 1 | 2 | 3;
  const dtQuantum = DT_QUANTUM_TABLE[dtQuantumCode] ?? 1;

  const ourFactionId = 100001;
  const opposingFactionId = 100002;
  const ourFactionName = r.readString().trim() || 'Our Faction';
  const opposingFactionName = r.readString().trim() || 'Opposing Faction';
  const rawWarId = r.readString().trim();
  const warId: number | string | null = rawWarId
    ? /^\d+$/.test(rawWarId)
      ? Number(rawWarId)
      : rawWarId
    : null;

  const warStart = r.readVarUint() || Math.floor(Date.now() / 1000);
  const warDuration = r.readVarUint();
  const warEnd = warStart + warDuration;
  const rawTarget = r.readVarUint();
  const warTarget = rawTarget > 0 ? rawTarget : null;
  const seed = r.readVarUint();
  const originalHitCount = r.readVarUint();

  let headerFinalOurScore = 0;
  let headerFinalTheirScore = 0;
  if (respectMode === 3) {
    headerFinalOurScore = r.readVarUint() / 10;
    headerFinalTheirScore = r.readVarUint() / 10;
  }

  const ourNamesBlock = r.readString();
  const theirNamesBlock = r.readString();
  const ourNames = ourNamesBlock ? ourNamesBlock.split('\n') : [];
  const theirNames = theirNamesBlock ? theirNamesBlock.split('\n') : [];

  const hitCount = r.readVarUint();
  if (hitCount > MAX_DECODED_HITS) {
    throw new Error('Shared war movie contains too many hits.');
  }

  // Column 1: flags
  const flagsCol = new Uint8Array(hitCount);
  let ourWins = 0;
  let theirWins = 0;
  for (let i = 0; i < hitCount; i++) {
    const f = r.readByte();
    flagsCol[i] = f;
    const rc = (f >> 4) & 0x0f;
    if (isWinResultCode(rc)) {
      if ((f & 1) !== 0) ourWins++;
      else theirWins++;
    }
  }

  // Column 2: bucketed timestamps
  const timestamps = new Array<number>(hitCount);
  let bucketCursor = 0;
  for (let i = 0; i < hitCount; i++) {
    bucketCursor += r.readVarUint();
    timestamps[i] = warStart + bucketCursor * dtQuantum;
  }

  // Column 3 & 4: attacker & defender indices
  const attEncoded = new Array<number>(hitCount);
  for (let i = 0; i < hitCount; i++) attEncoded[i] = r.readVarUint();
  const defEncoded = new Array<number>(hitCount);
  for (let i = 0; i < hitCount; i++) defEncoded[i] = r.readVarUint();

  const maxDictSize = Math.max(ourNames.length, theirNames.length) + 1;
  const attDecoded = useMtf ? mtfDecode(attEncoded, maxDictSize) : attEncoded;
  const defDecoded = useMtf ? mtfDecode(defEncoded, maxDictSize) : defEncoded;

  // Column 5: respect
  const respectValues = new Float64Array(hitCount);
  if (respectMode === 3) {
    const avgOurs = ourWins > 0 ? headerFinalOurScore / ourWins : 0;
    const avgTheirs = theirWins > 0 ? headerFinalTheirScore / theirWins : 0;
    for (let i = 0; i < hitCount; i++) {
      const f = flagsCol[i];
      const rc = (f >> 4) & 0x0f;
      if (isWinResultCode(rc)) {
        respectValues[i] = (f & 1) !== 0 ? avgOurs : avgTheirs;
      }
    }
  } else {
    const divisor = respectMode === 0 ? 10 : respectMode === 1 ? 2 : 1;
    for (let i = 0; i < hitCount; i++) {
      const rc = (flagsCol[i] >> 4) & 0x0f;
      if (isWinResultCode(rc)) {
        respectValues[i] = r.readVarUint() / divisor;
      }
    }
  }

  // Column 6: sparse chain milestones
  const chains = new Int32Array(hitCount);
  const milestoneCount = r.readVarUint();
  let milestoneIdxCursor = 0;
  for (let i = 0; i < milestoneCount; i++) {
    milestoneIdxCursor += r.readVarUint();
    const code = r.readByte();
    if (milestoneIdxCursor >= 0 && milestoneIdxCursor < hitCount) {
      chains[milestoneIdxCursor] = CHAIN_MILESTONES[code] ?? 0;
    }
  }

  // Reconstruct RawAttack[]
  const attacks: RawAttack[] = new Array(hitCount);
  let lastTs = warStart;
  for (let i = 0; i < hitCount; i++) {
    const f = flagsCol[i];
    const isOurs = (f & 1) !== 0;
    const isStealth = (f & 2) !== 0;
    const isGroup = (f & 4) !== 0;
    const isRetaliation = (f & 8) !== 0;
    const rc = (f >> 4) & 0x0f;
    const result = decodeResultCode(rc);

    const attIdx = attDecoded[i] - 1;
    const defIdx = defDecoded[i];
    const attDict = isOurs ? ourNames : theirNames;
    const defDict = isOurs ? theirNames : ourNames;
    const attName = !isStealth && attIdx >= 0 && attIdx < attDict.length ? attDict[attIdx] : null;
    const defName = defIdx >= 0 && defIdx < defDict.length ? defDict[defIdx] : 'Defender';
    const ts = timestamps[i];
    if (ts > lastTs) lastTs = ts;

    attacks[i] = {
      id: i + 1,
      started: Math.max(1, ts - 4),
      ended: ts,
      attacker_id: isStealth ? null : (isOurs ? 10_000 : 20_000) + Math.max(0, attIdx),
      attacker_name: attName,
      attacker_faction_id: isStealth ? null : isOurs ? ourFactionId : opposingFactionId,
      defender_id: (isOurs ? 20_000 : 10_000) + Math.max(0, defIdx),
      defender_name: defName,
      defender_faction_id: isOurs ? opposingFactionId : ourFactionId,
      defender_faction_name: isOurs ? opposingFactionName : ourFactionName,
      is_ranked_war: true,
      is_interrupted: result === 'Interrupted',
      is_raid: false,
      mod_war: 2,
      chain: chains[i],
      result,
      respect_gain: respectValues[i],
      mod_fair_fight: 2.0,
      mod_group: isGroup ? 1.25 : 1,
      mod_retaliation: isRetaliation ? 1.5 : 1,
      mod_overseas: 1,
      mod_chain: 1,
    };
  }

  const isLive = outcomeCode === 3;
  const warResult: 'victory' | 'defeat' | 'unknown' =
    outcomeCode === 1 ? 'victory' : outcomeCode === 2 ? 'defeat' : 'unknown';

  return {
    movieInput: {
      attacks,
      ourFactionId,
      ourFactionName,
      opposingFactionId,
      opposingFactionName,
      warId,
      warStart,
      warEnd: Math.max(warEnd, lastTs),
      warTarget,
      warResult,
      isLive,
      seed,
    },
    originalHitCount: Math.max(originalHitCount, hitCount),
    includedHitCount: hitCount,
    isHighlightsEdition: sampledFlag || originalHitCount > hitCount,
  };
}

// ── Legacy v2 Binary Decoder (Backwards Compatibility) ──────────────────────

function deserializeReelV2Binary(bytes: Uint8Array): DecodedSharedWarMovie {
  const r = new BinaryReader(bytes);
  const version = r.readByte();
  if (version !== 2) {
    throw new Error(`Unsupported binary war movie version: ${version}.`);
  }

  const headerFlags = r.readByte();
  const outcomeCode = (headerFlags & 0x03) as 0 | 1 | 2 | 3;
  const sampledFlag = (headerFlags & 0x04) !== 0;

  const ourFactionId = 100001;
  const opposingFactionId = 100002;
  const ourFactionName = r.readString().trim() || 'Our Faction';
  const opposingFactionName = r.readString().trim() || 'Opposing Faction';
  const rawWarId = r.readString().trim();
  const warId: number | string | null = rawWarId
    ? /^\d+$/.test(rawWarId)
      ? Number(rawWarId)
      : rawWarId
    : null;

  const warStart = r.readVarUint() || Math.floor(Date.now() / 1000);
  const warDuration = r.readVarUint();
  const warEnd = warStart + warDuration;
  const rawTarget = r.readVarUint();
  const warTarget = rawTarget > 0 ? rawTarget : null;
  const seed = r.readVarUint();
  const originalHitCount = r.readVarUint();

  const nameCount = r.readVarUint();
  if (nameCount > MAX_DECODED_HITS) {
    throw new Error('Shared war movie dictionary is too large.');
  }
  const names: string[] = new Array(nameCount);
  for (let i = 0; i < nameCount; i++) {
    names[i] = r.readString() || 'Fighter';
  }

  const hitCount = r.readVarUint();
  if (hitCount > MAX_DECODED_HITS) {
    throw new Error('Shared war movie contains too many hits.');
  }

  const flagsCol = new Uint8Array(hitCount);
  for (let i = 0; i < hitCount; i++) flagsCol[i] = r.readByte();

  const timestamps = new Array<number>(hitCount);
  let cursorTs = warStart;
  for (let i = 0; i < hitCount; i++) {
    cursorTs += r.readVarUint();
    timestamps[i] = cursorTs;
  }

  const attIndices = new Int32Array(hitCount);
  for (let i = 0; i < hitCount; i++) attIndices[i] = r.readVarUint() - 1;

  const defIndices = new Int32Array(hitCount);
  for (let i = 0; i < hitCount; i++) defIndices[i] = r.readVarUint();

  const respectValues = new Float64Array(hitCount);
  for (let i = 0; i < hitCount; i++) {
    const rc = (flagsCol[i] >> 4) & 0x0f;
    if (isWinResultCode(rc)) {
      respectValues[i] = r.readVarUint() / 10;
    }
  }

  const chains = new Int32Array(hitCount);
  const sparseCount = r.readVarUint();
  let chainIdxCursor = 0;
  for (let i = 0; i < sparseCount; i++) {
    chainIdxCursor += r.readVarUint();
    const chainVal = r.readVarUint();
    if (chainIdxCursor >= 0 && chainIdxCursor < hitCount) {
      chains[chainIdxCursor] = chainVal;
    }
  }

  const attacks: RawAttack[] = new Array(hitCount);
  for (let i = 0; i < hitCount; i++) {
    const f = flagsCol[i];
    const isOurs = (f & 1) !== 0;
    const isStealth = (f & 2) !== 0;
    const isGroup = (f & 4) !== 0;
    const isRetaliation = (f & 8) !== 0;
    const rc = (f >> 4) & 0x0f;
    const result = decodeResultCode(rc);

    const attIdx = attIndices[i];
    const defIdx = defIndices[i];
    const attName = !isStealth && attIdx >= 0 && attIdx < names.length ? names[attIdx] : null;
    const defName = defIdx >= 0 && defIdx < names.length ? names[defIdx] : 'Defender';
    const ts = timestamps[i];

    attacks[i] = {
      id: i + 1,
      started: Math.max(1, ts - 4),
      ended: ts,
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
      chain: chains[i],
      result,
      respect_gain: respectValues[i],
      mod_fair_fight: 2.0,
      mod_group: isGroup ? 1.25 : 1,
      mod_retaliation: isRetaliation ? 1.5 : 1,
      mod_overseas: 1,
      mod_chain: 1,
    };
  }

  const isLive = outcomeCode === 3;
  const warResult: 'victory' | 'defeat' | 'unknown' =
    outcomeCode === 1 ? 'victory' : outcomeCode === 2 ? 'defeat' : 'unknown';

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
    originalHitCount: Math.max(originalHitCount, hitCount),
    includedHitCount: hitCount,
    isHighlightsEdition: sampledFlag || originalHitCount > hitCount,
  };
}

// ── Legacy v1 JSON Decoder (Backwards Compatibility) ────────────────────────

function deserializeReelV1Json(jsonText: string): DecodedSharedWarMovie {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Shared war movie link contains corrupted data.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Shared war movie payload is malformed.');
  }

  const data = parsed as Partial<LegacyCompactMoviePayloadV1>;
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

// ── Drama-Aware Highlight Curator (Milestones, Broken Chains, Haymakers) ────

function sampleHighlightHits(
  hits: readonly WarMovieHitEvent[],
  maxHits: number,
  finalOurScore: number,
  finalTheirScore: number,
): WarMovieHitEvent[] {
  if (hits.length <= maxHits) return [...hits];
  if (maxHits <= 2) return hits.length >= 2 ? [hits[0], hits[hits.length - 1]] : [...hits];

  // Priority buckets so key war drama survives even under tight QR budgets:
  // 1) Structural anchors: opening strike, final blow, lead changes, quiet gaps
  // 2) Chain drama: big chain milestones (25, 50, 100, 250, 500, 1000...) & broken chains
  // 3) Combat highlights: retaliations & top-respect haymakers
  const anchors = new Set<number>([0, hits.length - 1]);
  const chainDrama = new Set<number>();
  const haymakerCandidates: Array<{ idx: number; score: number }> = [];

  let prevLeadSign = 0;
  let lastOurChain = 0;
  let lastTheirChain = 0;
  let lastOurIdx = -1;
  let lastTheirIdx = -1;

  for (let i = 1; i < hits.length - 1; i++) {
    const h = hits[i];
    const prev = hits[i - 1];
    const leadSign = h.leadAfter >= 5 ? 1 : h.leadAfter <= -5 ? -1 : prevLeadSign;

    // Intermission quiet gap (>= 30 min)
    if (h.timestamp - prev.timestamp >= 1800) {
      anchors.add(i);
    }

    // Tug-of-War lead change
    if (prevLeadSign !== 0 && leadSign !== 0 && leadSign !== prevLeadSign) {
      anchors.add(i);
    }
    if (leadSign !== 0) prevLeadSign = leadSign;

    // Chain milestones (25+) and broken chains (chain >= 10 dropping back to <= 2)
    const chainVal = Math.round(h.chain);
    if (encodeChainMilestone(chainVal) >= 1) {
      chainDrama.add(i);
    }
    if (h.side === 'ours') {
      if (lastOurChain >= 10 && chainVal > 0 && chainVal <= 2) {
        if (lastOurIdx >= 0) chainDrama.add(lastOurIdx);
        chainDrama.add(i);
      }
      if (chainVal > 0) {
        lastOurChain = chainVal;
        lastOurIdx = i;
      }
    } else {
      if (lastTheirChain >= 10 && chainVal > 0 && chainVal <= 2) {
        if (lastTheirIdx >= 0) chainDrama.add(lastTheirIdx);
        chainDrama.add(i);
      }
      if (chainVal > 0) {
        lastTheirChain = chainVal;
        lastTheirIdx = i;
      }
    }

    // Retaliations & high-respect strikes
    if (h.isWin && (h.isRetaliation || h.respectGain >= 6)) {
      haymakerCandidates.push({
        idx: i,
        score: h.respectGain + (h.isRetaliation ? 4 : 0),
      });
    }
  }

  const selectedIndices = new Set<number>();
  const addUpTo = (indices: Iterable<number>, budget: number) => {
    for (const idx of indices) {
      if (selectedIndices.size >= budget) break;
      selectedIndices.add(idx);
    }
  };

  // Reserve space for anchors, chain drama, top haymakers, and even timeline stride
  addUpTo(anchors, maxHits);
  addUpTo(chainDrama, Math.min(maxHits, Math.ceil(maxHits * 0.6)));

  haymakerCandidates.sort((a, b) => b.score - a.score);
  const haymakerBudget = Math.min(maxHits, selectedIndices.size + Math.floor(maxHits * 0.2));
  addUpTo(
    haymakerCandidates.map(c => c.idx),
    haymakerBudget,
  );

  // Fill remaining slots evenly across the war timeline for smooth pacing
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

  // Scale sampled winning respect proportionally so final tug-of-war scores match the real war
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
    h.respectGain = Math.round(base * scale * 10) / 10;
  }

  return ordered;
}

// ── Multi-Segment QR Alphanumeric Helpers ───────────────────────────────────

/**
 * Splits a `#data=M3....` movie URL into optimal QR segments:
 * - Prefix (`https://...#data=`) in 8-bit `byte` mode
 * - Base41 payload (`M3....`) in 5.5-bit `alphanumeric` mode
 * Maximizes physical QR Version 40-L data capacity (~4,220 alphanumeric chars / ~2,810 compressed bytes).
 */
export function buildQrSegmentsForMovieUrl(url: string): QRCodeSegment[] {
  const encoder = new TextEncoder();
  const marker = `#${MOVIE_DATA_HASH_KEY}=`;
  const idx = url.indexOf(marker);
  if (idx >= 0) {
    const splitAt = idx + marker.length;
    const prefix = url.slice(0, splitAt);
    const suffix = url.slice(splitAt);
    if (suffix.length > 0 && QR_ALPHANUMERIC_REGEX.test(suffix)) {
      return [
        { data: encoder.encode(prefix), mode: 'byte' },
        { data: suffix, mode: 'alphanumeric' },
      ];
    }
  }
  return [{ data: encoder.encode(url), mode: 'byte' }];
}

/**
 * Returns the exact QR symbol version (1..40) required at Error Correction Level L,
 * or `null` if the URL exceeds the physical Version 40-L limit.
 */
export function getQrVersionForMovieUrl(url: string, maxVersion = MAX_QR_VERSION): number | null {
  try {
    const qr = QRCode.create(buildQrSegmentsForMovieUrl(url), {
      errorCorrectionLevel: 'L',
    });
    return qr.version <= maxVersion ? qr.version : null;
  } catch {
    return null;
  }
}

// ── Public Encode / Decode API ──────────────────────────────────────────────

export async function encodeWarMoviePayload(
  reel: WarMovieReel,
  options?: { seed?: number; maxHits?: number; tier?: MovieCompressionTier },
): Promise<{
  payload: string;
  hitCount: number;
  sampled: boolean;
  tier: MovieCompressionTier;
  rawBinaryBytes: number;
  compressedBytes: number;
}> {
  const seed = options?.seed ?? ((Number(reel.warId) || 1924) ^ reel.totalWarHits);
  const profile =
    COMPRESSION_TIERS.find(t => t.tier === options?.tier) ?? COMPRESSION_TIERS[0];
  const shouldSample = options?.maxHits !== undefined && reel.hits.length > options.maxHits;
  const selectedHits = shouldSample
    ? sampleHighlightHits(reel.hits, options.maxHits!, reel.finalOurScore, reel.finalTheirScore)
    : reel.hits;

  // Serialize both plain and MTF-transformed variants; pick whichever compresses smaller!
  const rawPlain = serializeReelV3Binary(reel, selectedHits, seed, shouldSample, profile, false);
  const rawMtf =
    selectedHits.length >= 24
      ? serializeReelV3Binary(reel, selectedHits, seed, shouldSample, profile, true)
      : null;

  const [compPlain, compMtf] = await Promise.all([
    compressDeflateRaw(rawPlain),
    rawMtf ? compressDeflateRaw(rawMtf) : Promise.resolve(null),
  ]);

  let bestRaw = rawPlain;
  let bestCompressed = compPlain;
  if (rawMtf && compMtf && (!bestCompressed || compMtf.byteLength < bestCompressed.byteLength)) {
    bestRaw = rawMtf;
    bestCompressed = compMtf;
  }

  if (bestCompressed && bestCompressed.byteLength < bestRaw.byteLength) {
    return {
      payload: `${MOVIE_PAYLOAD_PREFIX_V3}${bytesToBase41(bestCompressed)}`,
      hitCount: selectedHits.length,
      sampled: shouldSample,
      tier: profile.tier,
      rawBinaryBytes: bestRaw.byteLength,
      compressedBytes: bestCompressed.byteLength,
    };
  }

  return {
    payload: `${MOVIE_PAYLOAD_PREFIX_V3_RAW}${bytesToBase41(bestRaw)}`,
    hitCount: selectedHits.length,
    sampled: shouldSample,
    tier: profile.tier,
    rawBinaryBytes: bestRaw.byteLength,
    compressedBytes: bestRaw.byteLength,
  };
}

export function buildMovieShareUrl(basePageUrl: string, payload: string): string {
  const cleanBase = basePageUrl.split('#')[0];
  return `${cleanBase}#${MOVIE_DATA_HASH_KEY}=${payload}`;
}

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
 * Decodes v3 (`M3.` / `M3R.`), legacy v2 (`m2.` / `m2r.`), and legacy v1 (`m1.` / `m0.`)
 * `#data=` war movie payloads back into a playable `BuildWarMovieReelInput`.
 */
export async function decodeWarMovieDataPayload(
  rawPayload: string,
): Promise<DecodedSharedWarMovie> {
  const trimmed = rawPayload.trim();
  if (!trimmed) {
    throw new Error('Shared war movie link is empty.');
  }

  if (trimmed.startsWith(MOVIE_PAYLOAD_PREFIX_V3)) {
    const compressed = base41ToBytes(trimmed.slice(MOVIE_PAYLOAD_PREFIX_V3.length));
    const inflated = await decompressDeflateRaw(compressed);
    return deserializeReelV3Binary(inflated);
  }

  if (trimmed.startsWith(MOVIE_PAYLOAD_PREFIX_V3_RAW)) {
    const rawBytes = base41ToBytes(trimmed.slice(MOVIE_PAYLOAD_PREFIX_V3_RAW.length));
    return deserializeReelV3Binary(rawBytes);
  }

  if (trimmed.startsWith(MOVIE_PAYLOAD_PREFIX_V2)) {
    const compressed = base64UrlToBytes(trimmed.slice(MOVIE_PAYLOAD_PREFIX_V2.length));
    const inflated = await decompressDeflateRaw(compressed);
    return deserializeReelV2Binary(inflated);
  }

  if (trimmed.startsWith(MOVIE_PAYLOAD_PREFIX_V2_RAW)) {
    const rawBytes = base64UrlToBytes(trimmed.slice(MOVIE_PAYLOAD_PREFIX_V2_RAW.length));
    return deserializeReelV2Binary(rawBytes);
  }

  if (trimmed.startsWith(MOVIE_PAYLOAD_PREFIX_COMPRESSED)) {
    const bytes = base64UrlToBytes(trimmed.slice(MOVIE_PAYLOAD_PREFIX_COMPRESSED.length));
    const inflated = await decompressDeflateRaw(bytes);
    return deserializeReelV1Json(new TextDecoder().decode(inflated));
  }

  if (trimmed.startsWith(MOVIE_PAYLOAD_PREFIX_RAW)) {
    const bytes = base64UrlToBytes(trimmed.slice(MOVIE_PAYLOAD_PREFIX_RAW.length));
    return deserializeReelV1Json(new TextDecoder().decode(bytes));
  }

  throw new Error('Unrecognized war movie link format.');
}

/**
 * Produces the maximally compressed `#data=M3.` URL used for BOTH the shareable link
 * AND the QR code:
 *
 * - `mode: 'highlights'`: Always available! Curates dramatic war highlights (chain
 *   milestones, broken chains, lead swings, big retaliations & quiet gaps) into a
 *   clean, fast-scanning QR (<= v28-L) and compact link.
 * - `mode: 'auto'` (default):
 *   1. Tries all 4 full-hit precision tiers (`exact` -> `cinema` -> `compact` -> `ultra`)
 *      to fit **100% of war hits** into a single Version 40-L QR (~1,200 hits).
 *   2. If a Diamond war exceeds QR Version 40-L, keeps **100% of hits** in `fullUrl`
 *      (for Copy Link & clickable Cinema Ticket PDF up to ~8,000+ hits / 32 KB) while
 *      packing maximum curated highlights into QR Version 40-L (~1,000+ hits!).
 *   3. If an extreme 10,000–12,000+ hit slugfest exceeds `MAX_FULL_LINK_URL_CHARS`,
 *      caps the URL cleanly to curated highlights (`fullLinkIsHighlights: true`) so
 *      links stay universally openable, while users can download `.mp4` for the 100% film.
 */
export async function buildShareableWarMovieLinks(
  reel: WarMovieReel,
  basePageUrl: string,
  options?: {
    seed?: number;
    maxQrVersion?: number;
    mode?: MovieShareEditionMode;
    maxFullUrlChars?: number;
  },
): Promise<ShareableWarMovieResult> {
  const mode = options?.mode ?? 'auto';
  const maxQrVersion = options?.maxQrVersion ?? MAX_QR_VERSION;
  const maxFullUrlChars = options?.maxFullUrlChars ?? MAX_FULL_LINK_URL_CHARS;

  // Explicit Highlights Edition mode: compact, fast-scanning QR & concise link
  if (mode === 'highlights' && reel.hits.length > 24) {
    const targetMaxHits = Math.min(350, Math.max(24, Math.round(reel.hits.length * 0.35)));
    const targetQrVersion = Math.min(maxQrVersion, HIGHLIGHTS_QR_MAX_VERSION);

    let lo = 16;
    let hi = Math.min(reel.hits.length - 1, targetMaxHits);
    let bestEnc = await encodeWarMoviePayload(reel, {
      seed: options?.seed,
      maxHits: hi,
      tier: 'cinema',
    });
    let bestUrl = buildMovieShareUrl(basePageUrl, bestEnc.payload);
    let bestVer = getQrVersionForMovieUrl(bestUrl, targetQrVersion);

    if (bestVer === null) {
      while (lo <= hi) {
        const mid = (lo + hi) >>> 1;
        const cand = await encodeWarMoviePayload(reel, {
          seed: options?.seed,
          maxHits: mid,
          tier: 'compact',
        });
        const candUrl = buildMovieShareUrl(basePageUrl, cand.payload);
        const ver = getQrVersionForMovieUrl(candUrl, targetQrVersion);
        if (ver !== null) {
          bestEnc = cand;
          bestUrl = candUrl;
          bestVer = ver;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
    }

    return {
      fullUrl: bestUrl,
      fullPayload: bestEnc.payload,
      fullHitCount: bestEnc.hitCount,
      fullLinkIsHighlights: true,
      qrUrl: bestUrl,
      qrPayload: bestEnc.payload,
      qrIsSampled: true,
      qrHitCount: bestEnc.hitCount,
      totalHitCount: reel.hits.length,
      qrVersion: bestVer ?? (getQrVersionForMovieUrl(bestUrl, maxQrVersion) ?? targetQrVersion),
      qrTier: bestEnc.tier,
      rawBinaryBytes: bestEnc.rawBinaryBytes,
      compressedBytes: bestEnc.compressedBytes,
    };
  }

  // Step 1: Try all 4 full-hit tiers to fit 100% of hits into Version 40-L QR!
  let cinemaFull: Awaited<ReturnType<typeof encodeWarMoviePayload>> | null = null;
  let ultraFull: Awaited<ReturnType<typeof encodeWarMoviePayload>> | null = null;

  for (const profile of COMPRESSION_TIERS) {
    const encoded = await encodeWarMoviePayload(reel, {
      seed: options?.seed,
      tier: profile.tier,
    });
    if (profile.tier === 'cinema') cinemaFull = encoded;
    if (profile.tier === 'ultra') ultraFull = encoded;

    const url = buildMovieShareUrl(basePageUrl, encoded.payload);
    const version = getQrVersionForMovieUrl(url, maxQrVersion);

    if (version !== null || reel.hits.length <= 2) {
      return {
        fullUrl: url,
        fullPayload: encoded.payload,
        fullHitCount: reel.hits.length,
        fullLinkIsHighlights: false,
        qrUrl: url,
        qrPayload: encoded.payload,
        qrIsSampled: false,
        qrHitCount: reel.hits.length,
        totalHitCount: reel.hits.length,
        qrVersion: version ?? 1,
        qrTier: profile.tier,
        rawBinaryBytes: encoded.rawBinaryBytes,
        compressedBytes: encoded.compressedBytes,
      };
    }
  }

  // Step 2: Large / Diamond war exceeded QR Version 40-L even at ultra tier.
  // Pick the cleanest full-hit URL that fits within `maxFullUrlChars` (for PDF & Copy Link).
  let full =
    cinemaFull ??
    (await encodeWarMoviePayload(reel, { seed: options?.seed, tier: 'cinema' }));
  let fullUrl = buildMovieShareUrl(basePageUrl, full.payload);

  if (fullUrl.length > maxFullUrlChars && ultraFull) {
    full = ultraFull;
    fullUrl = buildMovieShareUrl(basePageUrl, full.payload);
  }

  // If even 100% ultra exceeds safe browser URL length (e.g. 12,000+ hit mega-slugfest),
  // cap the link itself to the largest curated Highlights reel within `maxFullUrlChars`.
  let fullLinkIsHighlights = false;
  if (fullUrl.length > maxFullUrlChars) {
    fullLinkIsHighlights = true;
    let fLo = 200;
    let fHi = reel.hits.length - 1;
    let bestFull = full;
    let bestFullUrl = fullUrl;
    while (fLo <= fHi) {
      const mid = (fLo + fHi) >>> 1;
      const cand = await encodeWarMoviePayload(reel, {
        seed: options?.seed,
        maxHits: mid,
        tier: 'ultra',
      });
      const candUrl = buildMovieShareUrl(basePageUrl, cand.payload);
      if (candUrl.length <= maxFullUrlChars) {
        bestFull = cand;
        bestFullUrl = candUrl;
        fLo = mid + 1;
      } else {
        fHi = mid - 1;
      }
    }
    full = bestFull;
    fullUrl = bestFullUrl;
  }

  // Step 3: Binary-search maximum curated highlights that pack right up to QR Version 40-L
  let lo = 16;
  let hi = Math.min(reel.hits.length - 1, full.hitCount);
  let bestPayload = full.payload;
  let bestUrl = fullUrl;
  let bestHitCount = full.hitCount;
  let bestVersion = maxQrVersion;

  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const candidate = await encodeWarMoviePayload(reel, {
      seed: options?.seed,
      maxHits: mid,
      tier: 'ultra',
    });
    const candidateUrl = buildMovieShareUrl(basePageUrl, candidate.payload);
    const ver = getQrVersionForMovieUrl(candidateUrl, maxQrVersion);
    if (ver !== null) {
      bestPayload = candidate.payload;
      bestUrl = candidateUrl;
      bestHitCount = candidate.hitCount;
      bestVersion = ver;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  if (getQrVersionForMovieUrl(bestUrl, maxQrVersion) === null) {
    const minimal = await encodeWarMoviePayload(reel, {
      seed: options?.seed,
      maxHits: Math.min(8, reel.hits.length),
      tier: 'ultra',
    });
    bestPayload = minimal.payload;
    bestUrl = buildMovieShareUrl(basePageUrl, minimal.payload);
    bestHitCount = minimal.hitCount;
    bestVersion = getQrVersionForMovieUrl(bestUrl, maxQrVersion) ?? maxQrVersion;
  }

  return {
    fullUrl,
    fullPayload: full.payload,
    fullHitCount: full.hitCount,
    fullLinkIsHighlights,
    qrUrl: bestUrl,
    qrPayload: bestPayload,
    qrIsSampled: bestHitCount < reel.hits.length,
    qrHitCount: bestHitCount,
    totalHitCount: reel.hits.length,
    qrVersion: bestVersion,
    qrTier: 'ultra',
    rawBinaryBytes: full.rawBinaryBytes,
    compressedBytes: full.compressedBytes,
  };
}

// ── QR Code SVG & High-Res PNG Generators (Multi-Segment Alphanumeric) ──────

export async function generateMovieQrSvg(url: string): Promise<string> {
  return QRCode.toString(buildQrSegmentsForMovieUrl(url), {
    type: 'svg',
    errorCorrectionLevel: 'L',
    margin: 2,
    color: {
      dark: '#1a130b',
      light: '#f8eed6',
    },
  });
}

export async function generateMovieQrDataUrl(url: string, width = 560): Promise<string> {
  return QRCode.toDataURL(buildQrSegmentsForMovieUrl(url), {
    errorCorrectionLevel: 'L',
    margin: 2,
    width,
    color: {
      dark: '#1a130b',
      light: '#f8eed6',
    },
  });
}

export function buildReelFromDecodedMovie(decoded: DecodedSharedWarMovie): WarMovieReel {
  return buildWarMovieReel(decoded.movieInput);
}

/**
 * Curates a playable Highlights cut directly from an existing full `WarMovieReel`
 * so the user generating the movie can watch and record just the best moments
 * (chain milestones, broken chains, lead swings, big hits, quiet breaks, exact final score)
 * right inside the theater.
 */
export function buildHighlightsReelFromReel(
  fullReel: WarMovieReel,
  options?: { maxHits?: number; seed?: number; targetDurationSec?: number | null },
): WarMovieReel {
  if (fullReel.hits.length <= 24) return fullReel;
  const targetHits =
    options?.maxHits ??
    Math.min(THEATER_HIGHLIGHTS_MAX_HITS, Math.max(24, Math.round(fullReel.hits.length * 0.35)));
  if (fullReel.hits.length <= targetHits) return fullReel;

  const curated = sampleHighlightHits(
    fullReel.hits,
    targetHits,
    fullReel.finalOurScore,
    fullReel.finalTheirScore,
  );

  const ourFactionId = 100001;
  const opposingFactionId = 100002;
  const attacks: RawAttack[] = curated.map((h, idx) => ({
    id: idx + 1,
    started: Math.max(1, h.timestamp - 4),
    ended: h.timestamp,
    attacker_id: h.isStealth ? null : 10_000 + idx,
    attacker_name: h.isStealth ? null : h.attackerName,
    attacker_faction_id: h.isStealth ? null : h.side === 'ours' ? ourFactionId : opposingFactionId,
    defender_id: 20_000 + idx,
    defender_name: h.defenderName,
    defender_faction_id: h.side === 'ours' ? opposingFactionId : ourFactionId,
    defender_faction_name:
      h.side === 'ours' ? fullReel.opposingFactionName : fullReel.ourFactionName,
    is_ranked_war: true,
    is_interrupted: h.result === 'Interrupted',
    is_raid: false,
    mod_war: 2,
    chain: h.chain,
    result: h.result,
    respect_gain: h.respectGain,
    mod_fair_fight: 2.0,
    mod_group: h.isGroup ? 1.25 : 1,
    mod_retaliation: h.isRetaliation ? 1.5 : 1,
    mod_overseas: 1,
    mod_chain: 1,
  }));

  const warResult: 'victory' | 'defeat' | 'unknown' =
    fullReel.winnerSide === 'ours'
      ? 'victory'
      : fullReel.winnerSide === 'theirs'
        ? 'defeat'
        : 'unknown';

  return buildWarMovieReel({
    attacks,
    ourFactionId,
    ourFactionName: fullReel.ourFactionName,
    opposingFactionId,
    opposingFactionName: fullReel.opposingFactionName,
    warId: fullReel.warId,
    warStart: fullReel.warStart,
    warEnd: fullReel.warEnd,
    warTarget: fullReel.warTarget,
    warResult,
    isLive: fullReel.winnerSide === 'ongoing',
    seed: options?.seed ?? ((Number(fullReel.warId) || 1924) ^ fullReel.totalWarHits),
    targetDurationSec: options?.targetDurationSec,
    accolades: fullReel.accolades,
  });
}
