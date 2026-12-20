import type { ReportData } from '../components/war/types';
import type { SavedPayoutState, StoredScoringConfig } from './local-db';

export const SNAPSHOT_VERSION = 1 as const;
export const SNAPSHOT_APP_ID = 'the-torn-pages' as const;

export type SnapshotPayoutState = Omit<SavedPayoutState, 'key'> & { key?: string };

export interface WarReportSnapshot {
  version: typeof SNAPSHOT_VERSION;
  app: typeof SNAPSHOT_APP_ID;
  exportedAt: string;
  report: ReportData;
  scoringConfig?: StoredScoringConfig;
  payoutState?: SnapshotPayoutState;
}

export interface CreateReportSnapshotInput {
  report: ReportData;
  scoringConfig?: StoredScoringConfig;
  payoutState?: SnapshotPayoutState;
  exportedAt?: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isSensitiveFieldName(fieldName: string): boolean {
  const normalized = fieldName.trim().toLowerCase();
  if (
    normalized === 'key' ||
    normalized === 'apikey' ||
    normalized === 'api_key' ||
    normalized === 'api-key' ||
    normalized === 'token' ||
    normalized === 'secret' ||
    normalized === 'password' ||
    normalized === 'authorization'
  ) {
    return true;
  }
  return (
    normalized.includes('apikey') ||
    normalized.includes('api_key') ||
    normalized.includes('api-key') ||
    normalized.endsWith('_key') ||
    normalized.endsWith('-key') ||
    normalized.endsWith('token')
  );
}

function stripSensitiveFields<T>(value: T, seen = new WeakSet<object>()): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (seen.has(value as object)) {
    return undefined as T;
  }
  seen.add(value as object);

  if (Array.isArray(value)) {
    return value.map(item => stripSensitiveFields(item, seen)) as T;
  }

  const out: Record<string, unknown> = {};
  for (const [prop, propValue] of Object.entries(value as Record<string, unknown>)) {
    if (isSensitiveFieldName(prop)) continue;
    if (propValue === undefined) continue;
    out[prop] = stripSensitiveFields(propValue, seen);
  }
  return out as T;
}

function assertFiniteNumber(value: unknown, label: string): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Invalid snapshot file: ${label} must be a finite number.`);
  }
}

function validateReportStructure(report: unknown): asserts report is ReportData {
  if (!isPlainObject(report)) {
    throw new Error('Invalid snapshot file: missing report payload.');
  }

  if (!isPlainObject(report.meta)) {
    throw new Error('Invalid snapshot file: missing report.meta object.');
  }
  assertFiniteNumber(report.meta.ourFactionId, 'report.meta.ourFactionId');
  if (typeof report.meta.opposingFactionName !== 'string') {
    throw new Error('Invalid snapshot file: report.meta.opposingFactionName must be a string.');
  }
  assertFiniteNumber(report.meta.factionMeanValidScore, 'report.meta.factionMeanValidScore');

  if (!isPlainObject(report.attacks)) {
    throw new Error('Invalid snapshot file: missing report.attacks object.');
  }
  assertFiniteNumber(report.attacks.total, 'report.attacks.total');
  if (!Array.isArray(report.attacks.members)) {
    throw new Error('Invalid snapshot file: report.attacks.members must be an array.');
  }

  if (!isPlainObject(report.revives)) {
    throw new Error('Invalid snapshot file: missing report.revives object.');
  }
  assertFiniteNumber(report.revives.total, 'report.revives.total');
  if (!Array.isArray(report.revives.members)) {
    throw new Error('Invalid snapshot file: report.revives.members must be an array.');
  }
}

/**
 * Serializes a war report snapshot to pretty-printed JSON while defensively stripping
 * any accidental apiKey, key, or token fields at every nesting level.
 */
export function serializeReportSnapshot(input: CreateReportSnapshotInput | WarReportSnapshot): string {
  const payload: WarReportSnapshot = {
    version: SNAPSHOT_VERSION,
    app: SNAPSHOT_APP_ID,
    exportedAt: typeof input.exportedAt === 'string' && input.exportedAt.trim()
      ? input.exportedAt
      : new Date().toISOString(),
    report: input.report,
    ...(input.scoringConfig !== undefined ? { scoringConfig: input.scoringConfig } : {}),
    ...(input.payoutState !== undefined ? { payoutState: input.payoutState } : {}),
  };

  const sanitized = stripSensitiveFields(payload);
  return JSON.stringify(sanitized, null, 2);
}

/**
 * Parses and validates an imported JSON war report snapshot.
 * Throws clear user-facing errors on invalid syntax, unsupported version, or malformed structure,
 * and never accepts or retains API keys or tokens.
 */
export function parseReportSnapshot(jsonText: string): WarReportSnapshot {
  if (typeof jsonText !== 'string' || !jsonText.trim()) {
    throw new Error('Invalid snapshot file: file is empty.');
  }

  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid snapshot file: could not parse JSON syntax.');
  }

  if (!isPlainObject(raw)) {
    throw new Error('Invalid snapshot file: root JSON value must be an object.');
  }

  if (raw.version !== SNAPSHOT_VERSION) {
    throw new Error(`Unsupported snapshot version: expected version ${SNAPSHOT_VERSION}.`);
  }

  if (raw.app !== undefined && raw.app !== SNAPSHOT_APP_ID) {
    throw new Error(`Invalid snapshot file: unrecognized app "${String(raw.app)}".`);
  }

  if (raw.exportedAt !== undefined && (typeof raw.exportedAt !== 'string' || !raw.exportedAt.trim())) {
    throw new Error('Invalid snapshot file: exportedAt must be a non-empty ISO timestamp string.');
  }

  validateReportStructure(raw.report);

  if (raw.scoringConfig !== undefined && !isPlainObject(raw.scoringConfig)) {
    throw new Error('Invalid snapshot file: scoringConfig must be an object when present.');
  }

  if (raw.payoutState !== undefined && !isPlainObject(raw.payoutState)) {
    throw new Error('Invalid snapshot file: payoutState must be an object when present.');
  }

  const sanitized = stripSensitiveFields({
    version: SNAPSHOT_VERSION,
    app: SNAPSHOT_APP_ID,
    exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : new Date().toISOString(),
    report: raw.report,
    ...(raw.scoringConfig !== undefined ? { scoringConfig: raw.scoringConfig as unknown as StoredScoringConfig } : {}),
    ...(raw.payoutState !== undefined ? { payoutState: raw.payoutState as unknown as SnapshotPayoutState } : {}),
  });

  return sanitized;
}

function sanitizeFilenameSlug(value: string): string {
  const cleaned = value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'war';
}

function extractIsoDate(exportedAt?: string): string {
  if (typeof exportedAt === 'string') {
    const match = exportedAt.match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1];
  }
  return new Date().toISOString().slice(0, 10);
}

/**
 * Creates a downloadable UTF-8 JSON Blob and sanitized filename for a war report snapshot.
 */
export function createSnapshotBlob(
  snapshot: WarReportSnapshot | CreateReportSnapshotInput,
  hint?: string,
): { blob: Blob; filename: string } {
  const json = serializeReportSnapshot(snapshot);
  const slug = sanitizeFilenameSlug(hint ?? snapshot.report?.meta?.opposingFactionName ?? 'war');
  const date = extractIsoDate(snapshot.exportedAt);
  const filename = `torn-pages-snapshot-${slug}-${date}.json`;
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  return { blob, filename };
}

export const createSnapshotDownload = createSnapshotBlob;

export function triggerSnapshotDownload(blob: Blob, filename: string): void {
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
