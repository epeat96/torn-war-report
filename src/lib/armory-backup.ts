import {
  ARMORY_CATEGORIES,
  type ArmoryBorrower,
  type ArmoryCategory,
  type ArmoryItem,
  type ArmoryMemberBalance,
  type ArmorySnapshot,
} from './armory';
import type { ArmoryLedgerAction, ArmoryLedgerEvent } from './armory-news-parser';
import type { ArmoryLedgerMeta, ArmoryLedgerRange } from './local-db';

export const ARMORY_BACKUP_VERSION = 1 as const;
export const ARMORY_BACKUP_APP_ID = 'the-torn-pages' as const;
export const ARMORY_BACKUP_KIND = 'armory-backup' as const;

export interface ArmoryBackupFile {
  version: typeof ARMORY_BACKUP_VERSION;
  app: typeof ARMORY_BACKUP_APP_ID;
  kind: typeof ARMORY_BACKUP_KIND;
  exportedAt: string;
  snapshot: ArmorySnapshot;
  ledgerEvents: ArmoryLedgerEvent[];
  ledgerMeta: ArmoryLedgerMeta | null;
}

export type ParsedArmoryBackup = ArmoryBackupFile;

const VALID_CATEGORIES = new Set<string>(ARMORY_CATEGORIES);
const VALID_ACTIONS = new Set<string>([
  'used',
  'retrieved',
  'given',
  'deposited',
  'loaned',
  'returned',
  'other',
]);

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

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function validateBorrowers(raw: unknown): ArmoryBorrower[] {
  if (!Array.isArray(raw)) {
    throw new Error('This armory backup file has damaged loan details and cannot be opened.');
  }
  return raw.map(entry => {
    if (!isPlainObject(entry) || !isFiniteNumber(entry.playerId)) {
      throw new Error('This armory backup file has damaged loan details and cannot be opened.');
    }
    const playerName =
      entry.playerName === null || entry.playerName === undefined
        ? null
        : typeof entry.playerName === 'string'
          ? entry.playerName
          : null;
    return {
      playerId: entry.playerId,
      playerName,
    };
  });
}

function validateSnapshot(raw: unknown): ArmorySnapshot {
  if (!isPlainObject(raw)) {
    throw new Error('This armory backup file is missing item data or was damaged.');
  }

  if (typeof raw.fetchedAt !== 'string' || !raw.fetchedAt.trim()) {
    throw new Error('This armory backup file is missing its saved date or was damaged.');
  }

  if (!Array.isArray(raw.items)) {
    throw new Error('This armory backup file is missing its armory item list.');
  }

  const items: ArmoryItem[] = raw.items.map(entry => {
    if (
      !isPlainObject(entry) ||
      !isFiniteNumber(entry.id) ||
      typeof entry.name !== 'string' ||
      !entry.name.trim() ||
      typeof entry.category !== 'string' ||
      !VALID_CATEGORIES.has(entry.category) ||
      !isFiniteNumber(entry.quantity) ||
      !isFiniteNumber(entry.available) ||
      !isFiniteNumber(entry.loaned)
    ) {
      throw new Error('One or more items in this armory backup file look damaged.');
    }

    return {
      id: entry.id,
      name: entry.name,
      category: entry.category as ArmoryCategory,
      itemType: typeof entry.itemType === 'string' ? entry.itemType : null,
      quantity: entry.quantity,
      available: entry.available,
      loaned: entry.loaned,
      loanedTo: validateBorrowers(entry.loanedTo ?? []),
      unitValue: isFiniteNumber(entry.unitValue) ? entry.unitValue : null,
      totalValue: isFiniteNumber(entry.totalValue) ? entry.totalValue : null,
    };
  });

  if (!Array.isArray(raw.memberBalances)) {
    throw new Error('This armory backup file is missing its member balances list.');
  }

  const memberBalances: ArmoryMemberBalance[] = raw.memberBalances.map(entry => {
    if (
      !isPlainObject(entry) ||
      !isFiniteNumber(entry.playerId) ||
      typeof entry.playerName !== 'string' ||
      !isFiniteNumber(entry.money) ||
      !isFiniteNumber(entry.points)
    ) {
      throw new Error('Member balance details in this armory backup file look damaged.');
    }
    return {
      playerId: entry.playerId,
      playerName: entry.playerName,
      money: entry.money,
      points: entry.points,
    };
  });

  const factionId = isFiniteNumber(raw.factionId) ? raw.factionId : null;
  const factionName = typeof raw.factionName === 'string' ? raw.factionName : null;

  const totalItems = isFiniteNumber(raw.totalItems)
    ? raw.totalItems
    : items.reduce((sum, item) => sum + item.quantity, 0);
  const uniqueItems = isFiniteNumber(raw.uniqueItems) ? raw.uniqueItems : items.length;
  const totalAvailable = isFiniteNumber(raw.totalAvailable)
    ? raw.totalAvailable
    : items.reduce((sum, item) => sum + item.available, 0);
  const totalLoaned = isFiniteNumber(raw.totalLoaned)
    ? raw.totalLoaned
    : items.reduce((sum, item) => sum + item.loaned, 0);
  const totalArmoryWorth = isFiniteNumber(raw.totalArmoryWorth)
    ? raw.totalArmoryWorth
    : items.reduce((sum, item) => sum + (item.totalValue ?? 0), 0);
  const unpricedItemCount = isFiniteNumber(raw.unpricedItemCount)
    ? raw.unpricedItemCount
    : items.filter(item => item.unitValue === null).length;

  const factionBalance = isFiniteNumber(raw.factionBalance) ? raw.factionBalance : 0;
  const factionPoints = isFiniteNumber(raw.factionPoints) ? raw.factionPoints : 0;
  const totalMemberBalances = isFiniteNumber(raw.totalMemberBalances)
    ? raw.totalMemberBalances
    : memberBalances.reduce((sum, m) => sum + m.money, 0);
  const totalMemberPoints = isFiniteNumber(raw.totalMemberPoints)
    ? raw.totalMemberPoints
    : memberBalances.reduce((sum, m) => sum + m.points, 0);

  const warnings = Array.isArray(raw.warnings)
    ? raw.warnings.filter((w): w is string => typeof w === 'string')
    : [];

  return {
    factionId,
    factionName,
    fetchedAt: raw.fetchedAt,
    items,
    totalArmoryWorth,
    factionBalance,
    factionPoints,
    totalMemberBalances,
    totalMemberPoints,
    memberBalances,
    totalItems,
    uniqueItems,
    totalAvailable,
    totalLoaned,
    unpricedItemCount,
    balanceAvailable: typeof raw.balanceAvailable === 'boolean' ? raw.balanceAvailable : true,
    marketPricesAvailable:
      typeof raw.marketPricesAvailable === 'boolean' ? raw.marketPricesAvailable : true,
    warnings,
  };
}

function validateLedgerEvents(raw: unknown): ArmoryLedgerEvent[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new Error('The saved armory history inside this backup file looks damaged.');
  }

  return raw.map(entry => {
    if (
      !isPlainObject(entry) ||
      typeof entry.id !== 'string' ||
      !entry.id.trim() ||
      !isFiniteNumber(entry.timestamp) ||
      typeof entry.action !== 'string' ||
      !VALID_ACTIONS.has(entry.action) ||
      !isFiniteNumber(entry.quantity)
    ) {
      throw new Error('The saved armory history inside this backup file looks damaged.');
    }

    const secondaryMovements = Array.isArray(entry.secondaryMovements)
      ? entry.secondaryMovements.map(sec => {
          if (
            !isPlainObject(sec) ||
            typeof sec.action !== 'string' ||
            !VALID_ACTIONS.has(sec.action) ||
            sec.action === 'other' ||
            typeof sec.itemName !== 'string' ||
            typeof sec.itemKey !== 'string' ||
            !isFiniteNumber(sec.quantity)
          ) {
            throw new Error('The saved armory history inside this backup file looks damaged.');
          }
          return {
            action: sec.action as Exclude<ArmoryLedgerAction, 'other'>,
            itemName: sec.itemName,
            itemKey: sec.itemKey,
            quantity: sec.quantity,
          };
        })
      : undefined;

    return {
      id: entry.id,
      timestamp: entry.timestamp,
      action: entry.action as ArmoryLedgerAction,
      actorId: isFiniteNumber(entry.actorId) ? entry.actorId : null,
      actorName: typeof entry.actorName === 'string' ? entry.actorName : '',
      targetId: isFiniteNumber(entry.targetId) ? entry.targetId : null,
      targetName: typeof entry.targetName === 'string' ? entry.targetName : null,
      attributedMemberId: isFiniteNumber(entry.attributedMemberId)
        ? entry.attributedMemberId
        : null,
      attributedMemberName:
        typeof entry.attributedMemberName === 'string' ? entry.attributedMemberName : '',
      itemName: typeof entry.itemName === 'string' ? entry.itemName : null,
      itemKey: typeof entry.itemKey === 'string' ? entry.itemKey : null,
      quantity: entry.quantity,
      ...(secondaryMovements ? { secondaryMovements } : {}),
      rawText: typeof entry.rawText === 'string' ? entry.rawText : '',
    };
  });
}

function validateLedgerMeta(raw: unknown): ArmoryLedgerMeta | null {
  if (raw === undefined || raw === null) return null;
  if (
    !isPlainObject(raw) ||
    !isFiniteNumber(raw.factionId) ||
    typeof raw.fullHistoryComplete !== 'boolean' ||
    !Array.isArray(raw.coveredRanges)
  ) {
    throw new Error('The history summary inside this backup file looks damaged.');
  }

  const coveredRanges: ArmoryLedgerRange[] = raw.coveredRanges.map(range => {
    if (!isPlainObject(range) || !isFiniteNumber(range.from) || !isFiniteNumber(range.to)) {
      throw new Error('The history summary inside this backup file looks damaged.');
    }
    return { from: range.from, to: range.to };
  });

  return {
    factionId: raw.factionId,
    oldestSyncedTs: isFiniteNumber(raw.oldestSyncedTs) ? raw.oldestSyncedTs : null,
    newestSyncedTs: isFiniteNumber(raw.newestSyncedTs) ? raw.newestSyncedTs : null,
    fullHistoryComplete: raw.fullHistoryComplete,
    coveredRanges,
    totalEvents: isFiniteNumber(raw.totalEvents) ? raw.totalEvents : 0,
    updatedAt: isFiniteNumber(raw.updatedAt) ? raw.updatedAt : Date.now(),
  };
}

/**
 * Serializes an Armory snapshot (and any loaded history entries + sync summary)
 * into a versioned offline backup file string while defensively stripping any
 * API keys or secret tokens.
 */
export function serializeArmoryBackup(
  snapshot: ArmorySnapshot,
  ledgerEvents?: readonly ArmoryLedgerEvent[] | null,
  ledgerMeta?: ArmoryLedgerMeta | null,
  exportedAt?: string,
): string {
  const backup: ArmoryBackupFile = {
    version: ARMORY_BACKUP_VERSION,
    app: ARMORY_BACKUP_APP_ID,
    kind: ARMORY_BACKUP_KIND,
    exportedAt:
      typeof exportedAt === 'string' && exportedAt.trim()
        ? exportedAt
        : new Date().toISOString(),
    snapshot,
    ledgerEvents: Array.isArray(ledgerEvents) ? [...ledgerEvents] : [],
    ledgerMeta: ledgerMeta ?? null,
  };

  const sanitized = stripSensitiveFields(backup);
  return JSON.stringify(sanitized, null, 2);
}

/**
 * Parses and validates an offline Armory backup file.
 * Throws plain-English errors if the file is empty, unreadable, wrong type, or damaged.
 */
export function parseArmoryBackup(rawText: string): ParsedArmoryBackup {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    throw new Error('This backup file is empty. Choose a saved armory backup file and try again.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error(
      'Could not read that file. Make sure you picked a saved armory backup file and not another file type.',
    );
  }

  if (!isPlainObject(parsed)) {
    throw new Error('This file does not look like a saved armory backup file.');
  }

  if ('report' in parsed && !('snapshot' in parsed)) {
    throw new Error(
      'This looks like a War Report backup file, not an Armory backup file. Open it on the War Report page instead.',
    );
  }

  if (parsed.app !== undefined && parsed.app !== ARMORY_BACKUP_APP_ID) {
    throw new Error('This backup file was not created by The Torn Pages.');
  }

  if (parsed.kind !== undefined && parsed.kind !== ARMORY_BACKUP_KIND) {
    throw new Error('This file is not a saved armory backup file.');
  }

  if (parsed.version !== ARMORY_BACKUP_VERSION) {
    throw new Error(
      'This armory backup file uses an older or unsupported version and cannot be opened here.',
    );
  }

  const exportedAt =
    typeof parsed.exportedAt === 'string' && parsed.exportedAt.trim()
      ? parsed.exportedAt
      : new Date().toISOString();

  const snapshot = validateSnapshot(parsed.snapshot);
  const ledgerEvents = validateLedgerEvents(parsed.ledgerEvents);
  const ledgerMeta = validateLedgerMeta(parsed.ledgerMeta);

  return stripSensitiveFields({
    version: ARMORY_BACKUP_VERSION,
    app: ARMORY_BACKUP_APP_ID,
    kind: ARMORY_BACKUP_KIND,
    exportedAt,
    snapshot,
    ledgerEvents,
    ledgerMeta,
  });
}

function sanitizeFilenameSlug(value: string): string {
  const cleaned = value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'faction';
}

function extractIsoDate(exportedAt?: string): string {
  if (typeof exportedAt === 'string') {
    const match = exportedAt.match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1];
  }
  return new Date().toISOString().slice(0, 10);
}

export function createArmoryBackupBlob(
  snapshot: ArmorySnapshot,
  ledgerEvents?: readonly ArmoryLedgerEvent[] | null,
  ledgerMeta?: ArmoryLedgerMeta | null,
  exportedAt?: string,
): { blob: Blob; filename: string } {
  const resolvedExportedAt =
    typeof exportedAt === 'string' && exportedAt.trim()
      ? exportedAt
      : new Date().toISOString();
  const content = serializeArmoryBackup(snapshot, ledgerEvents, ledgerMeta, resolvedExportedAt);
  const slug = sanitizeFilenameSlug(snapshot.factionName ?? 'faction');
  const date = extractIsoDate(resolvedExportedAt);
  const filename = `torn-armory-backup-${slug}-${date}.json`;
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  return { blob, filename };
}

export function triggerArmoryBackupDownload(blob: Blob, filename: string): void {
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
