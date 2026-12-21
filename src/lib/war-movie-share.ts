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
/** v2: Deduplicated columnar binary varint stream + deflate-raw + base64url. */
export const MOVIE_PAYLOAD_PREFIX_V2 = 'm2.';
/** v2 uncompressed fallback (when CompressionStream is unavailable). */
export const MOVIE_PAYLOAD_PREFIX_V2_RAW = 'm2r.';
/** Legacy v1 compressed JSON format (kept for backwards-compatible decoding). */
export const MOVIE_PAYLOAD_PREFIX_COMPRESSED = 'm1.';
/** Legacy v1 uncompressed JSON format (kept for backwards-compatible decoding). */
export const MOVIE_PAYLOAD_PREFIX_RAW = 'm0.';

/**
 * Comfortable smartphone-scannable QR character budget (Version 40-L holds up to
 * 2,953 bytes; targeting <= 2,200 chars keeps module density cleanly scannable).
 */
export const MAX_QR_URL_CHARS = 2200;
const MAX_DECOMPRESSED_BYTES = 1_500_000;
const MAX_DECODED_HITS = 25_000;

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

export interface ShareableWarMovieResult {
  fullUrl: string;
  fullPayload: string;
  qrUrl: string;
  qrPayload: string;
  qrIsSampled: boolean;
  qrHitCount: number;
  totalHitCount: number;
  /** Raw binary byte size before deflate-raw compression (for transparency). */
  rawBinaryBytes: number;
  /** Deflate-compressed byte size before base64url encoding. */
  compressedBytes: number;
}

// ── Compact Binary Varint Writer & Reader (Zero JSON Overhead) ──────────────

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

  writeString(str: string, maxBytes = 128): void {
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

  constructor(private readonly buf: Uint8Array) {}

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

function isWinResultCode(code: number): boolean {
  return code <= 2; // Attacked (0), Hospitalized (1), Mugged (2)
}

function encodeOutcomeCode(reel: WarMovieReel): 0 | 1 | 2 | 3 {
  if (reel.winnerSide === 'ongoing') return 3;
  if (reel.winnerSide === 'ours') return 1;
  if (reel.winnerSide === 'theirs') return 2;
  return 0;
}

// ── v2 Columnar Binary Varint Serializer (Zero Redundancy) ──────────────────

/**
 * Serializes a war movie reel into a deduplicated, frequency-indexed, columnar
 * binary varint stream (Structure-of-Arrays) specifically designed to maximize
 * DEFLATE compression ratio for QR codes and URL fragments:
 *
 * - Fighter names sorted by frequency descending (most active players get tiny 1-byte IDs).
 * - Redundant `isWin` bit eliminated (derived from `resultCode <= 2`).
 * - Column 1 (`flags`): 1 byte/hit (high repetition compresses to ~1-2 bits/hit).
 * - Column 2 (`dt`): delta seconds between consecutive hits as LEB128 varints.
 * - Column 3 (`attIdx`): varint `index + 1` (0 = stealthed attacker).
 * - Column 4 (`defIdx`): varint `index`.
 * - Column 5 (`respectTenths`): ONLY emitted for winning hits (0-respect losses/assists take 0 bytes!).
 *   Quantized to 0.1 respect (`Math.round(respect * 10)`) — fits in 1 byte for <= 12.7 respect!
 * - Column 6 (`chains`): sparse `(deltaHitIdx, chain)` pairs only for `chain >= 10`.
 */
function serializeReelV2Binary(
  reel: WarMovieReel,
  hits: readonly WarMovieHitEvent[],
  seed: number,
  sampled: boolean,
): Uint8Array {
  // 1. Frequency-sorted fighter name dictionary (deduplicated once across entire war)
  const nameCounts = new Map<string, number>();
  const tally = (raw: string) => {
    const clean = raw.trim().slice(0, 32) || 'Fighter';
    nameCounts.set(clean, (nameCounts.get(clean) ?? 0) + 1);
  };
  for (const h of hits) {
    if (!h.isStealth) tally(h.attackerName);
    tally(h.defenderName);
  }
  const names = Array.from(nameCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name]) => name);
  const nameIndex = new Map<string, number>();
  names.forEach((n, idx) => nameIndex.set(n, idx));

  const w = new BinaryWriter(Math.max(256, hits.length * 6 + names.length * 14));

  // Header
  w.writeByte(2); // schema version 2
  const headerFlags = (encodeOutcomeCode(reel) & 0x03) | (sampled ? 0x04 : 0);
  w.writeByte(headerFlags);
  w.writeString(reel.ourFactionName.slice(0, 64), 64);
  w.writeString(reel.opposingFactionName.slice(0, 64), 64);
  w.writeString(reel.warId !== null && reel.warId !== undefined ? String(reel.warId) : '', 32);
  w.writeVarUint(Math.round(reel.warStart));
  w.writeVarUint(Math.max(0, Math.round(reel.warEnd - reel.warStart)));
  w.writeVarUint(reel.warTarget !== null && reel.warTarget > 0 ? Math.round(reel.warTarget) : 0);
  w.writeVarUint(seed >>> 0);
  w.writeVarUint(reel.totalWarHits);

  // Deduplicated fighter name table
  w.writeVarUint(names.length);
  for (const name of names) {
    w.writeString(name, 32);
  }

  // Hit count
  w.writeVarUint(hits.length);

  // Column 1: 1-byte flags per hit (grouped contiguously for optimal LZ77/Huffman)
  const resultCodes: number[] = new Array(hits.length);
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

  // Column 2: Delta timestamps (varint seconds since previous hit)
  let prevTs = Math.round(reel.warStart);
  for (let i = 0; i < hits.length; i++) {
    const ts = Math.round(hits[i].timestamp);
    const dt = Math.max(0, ts - prevTs);
    prevTs = Math.max(prevTs, ts);
    w.writeVarUint(dt);
  }

  // Column 3: Attacker dictionary indices (0 = stealth, else idx + 1)
  for (let i = 0; i < hits.length; i++) {
    const h = hits[i];
    if (h.isStealth) {
      w.writeVarUint(0);
    } else {
      const clean = h.attackerName.trim().slice(0, 32) || 'Fighter';
      w.writeVarUint((nameIndex.get(clean) ?? 0) + 1);
    }
  }

  // Column 4: Defender dictionary indices
  for (let i = 0; i < hits.length; i++) {
    const clean = hits[i].defenderName.trim().slice(0, 32) || 'Fighter';
    w.writeVarUint(nameIndex.get(clean) ?? 0);
  }

  // Column 5: Respect tenths (ONLY for winning hits — zero bytes spent on losses/assists!)
  for (let i = 0; i < hits.length; i++) {
    if (!isWinResultCode(resultCodes[i])) continue;
    const tenths = Math.max(0, Math.round(hits[i].respectGain * 10));
    w.writeVarUint(tenths);
  }

  // Column 6: Sparse chain milestones (only hits with chain >= 10)
  const sparseChains: Array<{ idx: number; chain: number }> = [];
  for (let i = 0; i < hits.length; i++) {
    if (hits[i].chain >= 10) {
      sparseChains.push({ idx: i, chain: Math.round(hits[i].chain) });
    }
  }
  w.writeVarUint(sparseChains.length);
  let prevChainIdx = 0;
  for (const entry of sparseChains) {
    w.writeVarUint(entry.idx - prevChainIdx);
    prevChainIdx = entry.idx;
    w.writeVarUint(entry.chain);
  }

  return w.toUint8Array();
}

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

  // Read columnar arrays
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
    } else {
      respectValues[i] = 0;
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

  // Reconstruct RawAttack[]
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

// ── Highlight Sampling for Colossal Wars (> QR Byte Limit) ──────────────────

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

    if (h.timestamp - prev.timestamp >= 1800) {
      mustKeep.add(i);
    } else if (prevLeadSign !== 0 && leadSign !== 0 && leadSign !== prevLeadSign) {
      mustKeep.add(i);
    } else if (h.chain === 25 || h.chain === 50 || h.chain === 100 || h.chain === 250 || h.chain === 500) {
      mustKeep.add(i);
    }
    if (leadSign !== 0) prevLeadSign = leadSign;
  }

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

// ── Public Encode / Decode API ──────────────────────────────────────────────

export async function encodeWarMoviePayload(
  reel: WarMovieReel,
  options?: { seed?: number; maxHits?: number },
): Promise<{
  payload: string;
  hitCount: number;
  sampled: boolean;
  rawBinaryBytes: number;
  compressedBytes: number;
}> {
  const seed = options?.seed ?? ((Number(reel.warId) || 1924) ^ reel.totalWarHits);
  const shouldSample = options?.maxHits !== undefined && reel.hits.length > options.maxHits;
  const selectedHits = shouldSample
    ? sampleHighlightHits(reel.hits, options.maxHits!, reel.finalOurScore, reel.finalTheirScore)
    : reel.hits;

  const rawBinary = serializeReelV2Binary(reel, selectedHits, seed, shouldSample);
  const compressed = await compressDeflateRaw(rawBinary);

  if (compressed && compressed.byteLength < rawBinary.byteLength) {
    return {
      payload: `${MOVIE_PAYLOAD_PREFIX_V2}${bytesToBase64Url(compressed)}`,
      hitCount: selectedHits.length,
      sampled: shouldSample,
      rawBinaryBytes: rawBinary.byteLength,
      compressedBytes: compressed.byteLength,
    };
  }

  return {
    payload: `${MOVIE_PAYLOAD_PREFIX_V2_RAW}${bytesToBase64Url(rawBinary)}`,
    hitCount: selectedHits.length,
    sampled: shouldSample,
    rawBinaryBytes: rawBinary.byteLength,
    compressedBytes: rawBinary.byteLength,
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
 * Decodes both v2 (`m2.` / `m2r.` columnar binary) and legacy v1 (`m1.` / `m0.`)
 * `#data=` war movie payloads back into a playable `BuildWarMovieReelInput`.
 */
export async function decodeWarMovieDataPayload(
  rawPayload: string,
): Promise<DecodedSharedWarMovie> {
  const trimmed = rawPayload.trim();
  if (!trimmed) {
    throw new Error('Shared war movie link is empty.');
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
 * Produces the deduplicated, binary-serialized, deflate-compressed `#data=m2.` URL
 * used for BOTH the shareable link AND the QR code (auto-distilling a QR highlights
 * subset only if an exceptionally massive war exceeds the QR physical capacity).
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
      rawBinaryBytes: full.rawBinaryBytes,
      compressedBytes: full.compressedBytes,
    };
  }

  // Binary search the highest number of hits whose compressed v2 URL fits <= maxQrChars
  let lo = 16;
  let hi = Math.min(reel.hits.length - 1, 1400);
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

  if (bestUrl.length > maxQrChars) {
    const minimal = await encodeWarMoviePayload(reel, {
      seed: options?.seed,
      maxHits: Math.min(12, reel.hits.length),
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
    rawBinaryBytes: full.rawBinaryBytes,
    compressedBytes: full.compressedBytes,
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
      light: '#f8eed6',
    },
  });
}

export async function generateMovieQrDataUrl(url: string, width = 360): Promise<string> {
  return QRCode.toDataURL(url, {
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
