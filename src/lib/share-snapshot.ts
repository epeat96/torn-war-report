/**
 * 100% client-only, zero-server read-only War Payout snapshot sharing (#28).
 *
 * Encodes war summary, payout settings, selected chains, TCT cutoff, and normalized
 * `PayoutCalculationResult` into either:
 * - A self-contained URL-fragment/hash payload (`#share=z1.<base64url>` using native
 *   `CompressionStream('deflate-raw')` or `#share=u1.<base64url>` uncompressed fallback), or
 * - A portable JSON snapshot file.
 *
 * Strictly strips and rejects any API key, token, or secret field at every nesting level.
 */

import type { PayoutCalculationResult, PayoutEngineConfig } from './payout-engine';
import type { SelectedChainExportSummary } from './excel-war-payout-export';

export const SHARE_SNAPSHOT_VERSION = 1 as const;
export const SHARE_SNAPSHOT_APP_ID = 'the-torn-pages-payout-share' as const;
export const SHARE_HASH_PREFIX = '#share=' as const;

const MAX_DECOMPRESSED_BYTES = 5 * 1024 * 1024; // 5 MiB guard against zip bombs

export interface ShareableWarSummary {
  warId?: number | string | null;
  factionId: number;
  factionName?: string;
  opposingFactionName?: string;
  from?: number | null;
  to?: number | null;
  isLive?: boolean;
  warResult?: 'unknown' | 'victory' | 'defeat';
  countedTotalHits?: number;
  fullChainTotalHits?: number;
  countedTotalRespect?: number;
  fullChainTotalRespect?: number;
}

export interface ShareablePayoutSnapshot {
  version: typeof SHARE_SNAPSHOT_VERSION;
  app: typeof SHARE_SNAPSHOT_APP_ID;
  createdAt: string;
  warSummary: ShareableWarSummary;
  selectedChains: SelectedChainExportSummary[];
  payoutCutoffTct: string | null;
  config: PayoutEngineConfig;
  result: PayoutCalculationResult;
}

export interface CreateShareableSnapshotInput {
  warSummary: ShareableWarSummary;
  selectedChains?: readonly SelectedChainExportSummary[];
  payoutCutoffTct?: string | null;
  config: PayoutEngineConfig;
  result: PayoutCalculationResult;
  createdAt?: string;
}

export class ShareSnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ShareSnapshotError';
  }
}

// ── Strict API Key & Sensitive Field Sanitization ───────────────────────────

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function isSensitiveShareFieldName(fieldName: string): boolean {
  const normalized = fieldName.trim().toLowerCase();
  if (
    normalized === 'key' ||
    normalized === 'apikey' ||
    normalized === 'api_key' ||
    normalized === 'api-key' ||
    normalized === 'tornkey' ||
    normalized === 'torn_key' ||
    normalized === 'torn-key' ||
    normalized === 'token' ||
    normalized === 'secret' ||
    normalized === 'password' ||
    normalized === 'authorization' ||
    normalized === 'x-api-key'
  ) {
    return true;
  }
  return (
    normalized.includes('apikey') ||
    normalized.includes('api_key') ||
    normalized.includes('api-key') ||
    normalized.endsWith('_key') ||
    normalized.endsWith('-key') ||
    normalized.endsWith('token') ||
    normalized.endsWith('secret')
  );
}

/**
 * Recursively detects whether any object tree contains a sensitive key name
 * (such as `apiKey`, `api_key`, `token`, `secret`, or `authorization`).
 */
export function containsSensitiveShareField(value: unknown, seen = new WeakSet<object>()): boolean {
  if (value === null || typeof value !== 'object') return false;
  if (seen.has(value as object)) return false;
  seen.add(value as object);

  if (Array.isArray(value)) {
    return value.some(item => containsSensitiveShareField(item, seen));
  }

  for (const [prop, propValue] of Object.entries(value as Record<string, unknown>)) {
    if (isSensitiveShareFieldName(prop)) return true;
    if (containsSensitiveShareField(propValue, seen)) return true;
  }
  return false;
}

/**
 * Deeply strips all sensitive fields (`apiKey`, `api_key`, `token`, `secret`, etc.)
 * from any nested object or array.
 */
export function stripSensitiveShareFields<T>(value: T, ancestors = new Set<object>()): T {
  if (value === null || typeof value !== 'object') return value;
  const obj = value as object;
  if (ancestors.has(obj)) return undefined as T;
  ancestors.add(obj);

  try {
    if (Array.isArray(value)) {
      return value.map(item => stripSensitiveShareFields(item, ancestors)) as T;
    }

    const out: Record<string, unknown> = {};
    for (const [prop, propValue] of Object.entries(value as Record<string, unknown>)) {
      if (isSensitiveShareFieldName(prop)) continue;
      if (propValue === undefined) continue;
      out[prop] = stripSensitiveShareFields(propValue, ancestors);
    }
    return out as T;
  } finally {
    ancestors.delete(obj);
  }
}

// ── Snapshot Creation & Validation ──────────────────────────────────────────

function validateSnapshotObject(raw: unknown): ShareablePayoutSnapshot {
  if (!isPlainObject(raw)) {
    throw new ShareSnapshotError('Invalid shared snapshot: payload must be an object.');
  }
  if (raw.version !== SHARE_SNAPSHOT_VERSION) {
    throw new ShareSnapshotError(
      `Unsupported shared snapshot version: expected ${SHARE_SNAPSHOT_VERSION}.`,
    );
  }
  if (raw.app !== undefined && raw.app !== SHARE_SNAPSHOT_APP_ID) {
    throw new ShareSnapshotError('Invalid shared snapshot: unrecognized application identifier.');
  }
  if (!isPlainObject(raw.warSummary)) {
    throw new ShareSnapshotError('Invalid shared snapshot: missing warSummary.');
  }
  if (typeof raw.warSummary.factionId !== 'number' || !Number.isFinite(raw.warSummary.factionId)) {
    throw new ShareSnapshotError('Invalid shared snapshot: warSummary.factionId must be a number.');
  }
  if (!isPlainObject(raw.config)) {
    throw new ShareSnapshotError('Invalid shared snapshot: missing payout config.');
  }
  if (raw.config.mode !== 'percentage' && raw.config.mode !== 'flat-rate') {
    throw new ShareSnapshotError('Invalid shared snapshot: unsupported payout mode.');
  }
  if (!isPlainObject(raw.result)) {
    throw new ShareSnapshotError('Invalid shared snapshot: missing payout calculation result.');
  }
  if (!isPlainObject(raw.result.budget) || !isPlainObject(raw.result.allocationBar)) {
    throw new ShareSnapshotError('Invalid shared snapshot: result is missing budget or allocationBar.');
  }
  if (!Array.isArray(raw.result.members)) {
    throw new ShareSnapshotError('Invalid shared snapshot: result.members must be an array.');
  }

  const sanitized = stripSensitiveShareFields({
    version: SHARE_SNAPSHOT_VERSION,
    app: SHARE_SNAPSHOT_APP_ID,
    createdAt:
      typeof raw.createdAt === 'string' && raw.createdAt.trim()
        ? raw.createdAt
        : new Date().toISOString(),
    warSummary: raw.warSummary as unknown as ShareableWarSummary,
    selectedChains: Array.isArray(raw.selectedChains)
      ? (raw.selectedChains as SelectedChainExportSummary[])
      : [],
    payoutCutoffTct: typeof raw.payoutCutoffTct === 'string' ? raw.payoutCutoffTct : null,
    config: raw.config as unknown as PayoutEngineConfig,
    result: raw.result as unknown as PayoutCalculationResult,
  });

  return sanitized;
}

export function createShareableSnapshot(
  input: CreateShareableSnapshotInput,
): ShareablePayoutSnapshot {
  const candidate: ShareablePayoutSnapshot = {
    version: SHARE_SNAPSHOT_VERSION,
    app: SHARE_SNAPSHOT_APP_ID,
    createdAt:
      typeof input.createdAt === 'string' && input.createdAt.trim()
        ? input.createdAt
        : new Date().toISOString(),
    warSummary: { ...input.warSummary },
    selectedChains: input.selectedChains ? [...input.selectedChains] : [],
    payoutCutoffTct: input.payoutCutoffTct ?? null,
    config: input.config,
    result: input.result,
  };

  return validateSnapshotObject(stripSensitiveShareFields(candidate));
}

export function serializeShareSnapshotJson(
  snapshot: ShareablePayoutSnapshot | CreateShareableSnapshotInput,
): string {
  const clean = createShareableSnapshot(snapshot);
  return JSON.stringify(clean, null, 2);
}

export function parseShareSnapshotJson(jsonText: string): ShareablePayoutSnapshot {
  if (typeof jsonText !== 'string' || !jsonText.trim()) {
    throw new ShareSnapshotError('Shared snapshot JSON is empty.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new ShareSnapshotError('Could not parse shared snapshot JSON.');
  }
  return validateSnapshotObject(parsed);
}

// ── Base64URL & Deflate-Raw Compression Helpers ─────────────────────────────

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  const base64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(encoded: string): Uint8Array {
  const clean = encoded.trim();
  if (!/^[A-Za-z0-9_-]+$/.test(clean)) {
    throw new ShareSnapshotError('Shared link payload contains invalid characters.');
  }
  const padded = clean.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (clean.length % 4)) % 4);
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

async function compressDeflateRaw(input: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    await writer.write(input as unknown as BufferSource);
    await writer.close();

    const reader = cs.readable.getReader();
    const chunks: Uint8Array[] = [];
    let totalLen = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        totalLen += value.byteLength;
      }
    }
    const out = new Uint8Array(totalLen);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  } catch {
    return null;
  }
}

async function decompressDeflateRaw(input: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new ShareSnapshotError('This browser cannot decompress compressed share links.');
  }
  try {
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    await writer.write(input as unknown as BufferSource);
    await writer.close();

    const reader = ds.readable.getReader();
    const chunks: Uint8Array[] = [];
    let totalLen = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalLen += value.byteLength;
        if (totalLen > MAX_DECOMPRESSED_BYTES) {
          throw new ShareSnapshotError('Shared snapshot payload exceeds maximum safe size.');
        }
        chunks.push(value);
      }
    }
    const out = new Uint8Array(totalLen);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  } catch (err) {
    if (err instanceof ShareSnapshotError) throw err;
    throw new ShareSnapshotError('Shared snapshot link appears corrupted or truncated.');
  }
}

// ── Public URL Hash Encode / Decode ─────────────────────────────────────────

/** Synchronous uncompressed base64url encoder (`u1.<base64url>`). */
export function encodeShareSnapshotPayloadSync(
  snapshot: ShareablePayoutSnapshot | CreateShareableSnapshotInput,
): string {
  const clean = createShareableSnapshot(snapshot);
  const json = JSON.stringify(clean);
  const bytes = new TextEncoder().encode(json);
  return `u1.${bytesToBase64Url(bytes)}`;
}

/**
 * Asynchronous compact encoder using deflate-raw compression (`z1.<base64url>`)
 * when available and smaller, otherwise falling back to `u1.<base64url>`.
 */
export async function encodeShareSnapshotPayload(
  snapshot: ShareablePayoutSnapshot | CreateShareableSnapshotInput,
): Promise<string> {
  const clean = createShareableSnapshot(snapshot);
  const json = JSON.stringify(clean);
  const rawBytes = new TextEncoder().encode(json);
  const compressed = await compressDeflateRaw(rawBytes);

  if (compressed && compressed.byteLength < rawBytes.byteLength) {
    return `z1.${bytesToBase64Url(compressed)}`;
  }
  return `u1.${bytesToBase64Url(rawBytes)}`;
}

/** Extract the raw encoded payload from a full URL, hash string (`#share=...`), or raw payload. */
export function extractSharePayloadFromHash(input: string | null | undefined): string | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  const hashIdx = trimmed.indexOf(SHARE_HASH_PREFIX);
  if (hashIdx !== -1) {
    const rest = trimmed.slice(hashIdx + SHARE_HASH_PREFIX.length);
    const ampIdx = rest.indexOf('&');
    const payload = ampIdx === -1 ? rest : rest.slice(0, ampIdx);
    return payload.trim() || null;
  }

  if (trimmed.startsWith('share=')) {
    return trimmed.slice('share='.length).trim() || null;
  }
  if (trimmed.startsWith('z1.') || trimmed.startsWith('u1.')) {
    return trimmed;
  }
  return null;
}

/**
 * Decode a `#share=...` hash, full URL, or encoded payload back into a validated,
 * API-key-free `ShareablePayoutSnapshot`.
 */
export async function decodeShareSnapshotPayload(
  encodedOrHash: string,
): Promise<ShareablePayoutSnapshot> {
  const payload = extractSharePayloadFromHash(encodedOrHash);
  if (!payload) {
    throw new ShareSnapshotError('No valid share snapshot payload found.');
  }

  let jsonBytes: Uint8Array;
  if (payload.startsWith('z1.')) {
    const compressedBytes = base64UrlToBytes(payload.slice(3));
    jsonBytes = await decompressDeflateRaw(compressedBytes);
  } else if (payload.startsWith('u1.')) {
    jsonBytes = base64UrlToBytes(payload.slice(3));
    if (jsonBytes.byteLength > MAX_DECOMPRESSED_BYTES) {
      throw new ShareSnapshotError('Shared snapshot payload exceeds maximum safe size.');
    }
  } else {
    throw new ShareSnapshotError('Unsupported shared snapshot encoding prefix.');
  }

  const jsonText = new TextDecoder().decode(jsonBytes);
  return parseShareSnapshotJson(jsonText);
}

/** Build a full read-only shareable URL using `#share=<payload>`. */
export async function buildShareSnapshotUrl(
  snapshot: ShareablePayoutSnapshot | CreateShareableSnapshotInput,
  baseUrl?: string,
): Promise<{ url: string; payload: string; snapshot: ShareablePayoutSnapshot }> {
  const clean = createShareableSnapshot(snapshot);
  const payload = await encodeShareSnapshotPayload(clean);

  let cleanBase = baseUrl ?? '';
  if (!cleanBase && typeof window !== 'undefined' && window.location) {
    cleanBase = `${window.location.origin}${window.location.pathname}${window.location.search}`;
  }
  // Strip any existing hash from baseUrl
  const hashPos = cleanBase.indexOf('#');
  if (hashPos !== -1) {
    cleanBase = cleanBase.slice(0, hashPos);
  }

  const url = `${cleanBase}${SHARE_HASH_PREFIX}${payload}`;
  return { url, payload, snapshot: clean };
}

// ── Web Share API + Clipboard Fallback Helper ───────────────────────────────

export interface ShareNavigatorLike {
  share?: (data: { title?: string; text?: string; url?: string }) => Promise<void>;
  clipboard?: { writeText(text: string): Promise<void> };
}

export interface ShareDeliveryResult {
  method: 'web-share' | 'clipboard' | 'manual';
  success: boolean;
  cancelled?: boolean;
  message: string;
}

export async function shareSnapshotLink(params: {
  title: string;
  text: string;
  url: string;
  navigatorObj?: ShareNavigatorLike;
}): Promise<ShareDeliveryResult> {
  const nav =
    params.navigatorObj ??
    (typeof navigator !== 'undefined' ? (navigator as unknown as ShareNavigatorLike) : undefined);

  if (nav && typeof nav.share === 'function') {
    try {
      await nav.share({ title: params.title, text: params.text, url: params.url });
      return {
        method: 'web-share',
        success: true,
        message: 'Shared payout snapshot via your device share sheet.',
      };
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'AbortError') {
        return {
          method: 'web-share',
          success: false,
          cancelled: true,
          message: 'Share sheet was dismissed.',
        };
      }
      // Fall through to clipboard fallback if navigator.share fails
    }
  }

  if (nav?.clipboard && typeof nav.clipboard.writeText === 'function') {
    try {
      await nav.clipboard.writeText(params.url);
      return {
        method: 'clipboard',
        success: true,
        message: 'Read-only share link copied to clipboard.',
      };
    } catch {
      // Fall through to manual copy guidance
    }
  }

  return {
    method: 'manual',
    success: false,
    message: 'Automatic sharing is unavailable here. Copy the share link from the box below.',
  };
}

/** Trigger a client-side portable JSON snapshot download. */
export function downloadShareSnapshotJson(
  snapshot: ShareablePayoutSnapshot | CreateShareableSnapshotInput,
  filenameHint?: string,
): { filename: string; json: string } {
  const clean = createShareableSnapshot(snapshot);
  const json = JSON.stringify(clean, null, 2);
  const slug = (filenameHint ?? clean.warSummary.opposingFactionName ?? clean.warSummary.factionName ?? 'war')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36) || 'war';
  const dateStamp = clean.createdAt.slice(0, 10);
  const filename = `torn-war-payout-snapshot-${slug}-${dateStamp}.json`;

  if (typeof document !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    let link: HTMLAnchorElement | undefined;
    try {
      link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
    } finally {
      link?.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  return { filename, json };
}
