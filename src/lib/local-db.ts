import type { ReportData } from '../components/war/types';
import type { ArmoryLedgerEvent } from './armory-news-parser';
import { ARMORY_LEDGER_CONFIG_STORAGE_KEY } from './armory-ledger-config';
import type { RawAttack, RawRevive } from './warMetrics';

export const DB_NAME = 'the-torn-pages-db';
export const DB_VERSION = 2;
export const STORAGE_CONSENT_KEY = 'torn-pages:storage-opt-in';
export const TORN_PAGES_STORAGE_PREFIX = 'torn-pages:';

export const STORE_NAMES = {
  warCache: 'war_cache',
  reports: 'reports',
  scoringPresets: 'scoring_presets',
  payoutState: 'payout_state',
  armoryLedgerEvents: 'armory_ledger_events',
  armoryLedgerMeta: 'armory_ledger_meta',
} as const;

const ARMORY_LEDGER_INDEXES = {
  byFaction: 'by_faction',
  byFactionTs: 'by_faction_ts',
} as const;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  key?(index: number): string | null;
  readonly length?: number;
}

export interface StorageManagerLike {
  persist?: () => Promise<boolean>;
  persisted?: () => Promise<boolean>;
}

export interface LocalDbOptions {
  indexedDB?: IDBFactory | null;
  localStorage?: StorageLike | null;
  sessionStorage?: StorageLike | null;
  storageManager?: StorageManagerLike | null;
  dbName?: string;
}

export interface StoredScoringWeights {
  warWin?: number;
  verifiedAssist?: number;
  unverifiedAssist?: number;
  warLoss?: number;
  inside?: number;
  validOutside?: number;
  defensiveRevive?: number;
  offensiveRevive?: number;
  defensiveHosp?: number;
}

export interface StoredScoringConfig {
  version?: number;
  weights: StoredScoringWeights;
}

export interface CachedWarData {
  key: string;
  factionId: number;
  warId: number | string;
  opposingFactionId: number | null;
  opposingFactionName: string;
  from: number;
  to: number;
  warEnded: boolean;
  attacks: RawAttack[];
  revives: RawRevive[];
  lastAttackTs: number | null;
  lastReviveTs: number | null;
  updatedAt: number;
}

export interface SavedReportRecord {
  id: string;
  factionId: number;
  warId: number | string | null;
  name: string;
  report: ReportData;
  scoringConfig?: StoredScoringConfig;
  updatedAt: number;
}

export interface ScoringPresetRecord {
  factionId: number;
  config: StoredScoringConfig;
  updatedAt: number;
}

export interface SavedPayoutFinancial {
  gross?: string | number;
  expenses?: string | number;
  factionPercent?: string | number;
  preferredFactionBase?: 'after-expenses' | 'gross';
}

export interface SavedPayoutState {
  key: string;
  factionId: number;
  warId: number | string;
  financial: SavedPayoutFinancial;
  overrides: Record<string, string | number | null>;
  bonuses: Record<string, unknown>;
  enabledByMemberId: Record<string, boolean>;
  paidByMemberId: Record<string, boolean>;
  updatedAt: number;
}

export interface ConsentChangeResult {
  enabled: boolean;
  persisted: boolean | null;
}

export interface ArmoryLedgerRange {
  from: number;
  to: number;
}

export interface ArmoryLedgerMeta {
  factionId: number;
  oldestSyncedTs: number | null;
  newestSyncedTs: number | null;
  fullHistoryComplete: boolean;
  coveredRanges: ArmoryLedgerRange[];
  totalEvents: number;
  updatedAt: number;
}

export type StoredArmoryLedgerEvent = ArmoryLedgerEvent & {
  key: string;
  factionId: number;
};

export type ArmoryLedgerMetaUpdate = Partial<
  Omit<ArmoryLedgerMeta, 'factionId' | 'totalEvents' | 'updatedAt'>
> & {
  addCoveredRange?: ArmoryLedgerRange;
};

export interface LocalDb {
  getStorageConsent(): boolean;
  isStorageOptedIn(): boolean;
  setStorageConsent(enabled: boolean): Promise<ConsentChangeResult>;
  getPersistedStorageStatus(): Promise<boolean | null>;
  getWarCache(key: string): Promise<CachedWarData | null>;
  putWarCache(record: CachedWarData): Promise<boolean>;
  deleteWarCache(key: string): Promise<boolean>;
  listWarCache(factionId?: number): Promise<CachedWarData[]>;
  getSavedReport(id: string): Promise<SavedReportRecord | null>;
  putSavedReport(record: SavedReportRecord): Promise<boolean>;
  deleteSavedReport(id: string): Promise<boolean>;
  listSavedReports(factionId?: number): Promise<SavedReportRecord[]>;
  getScoringPreset(factionId: number): Promise<ScoringPresetRecord | null>;
  putScoringPreset(factionId: number, config: StoredScoringConfig): Promise<boolean>;
  getPayoutState(key: string): Promise<SavedPayoutState | null>;
  putPayoutState(record: SavedPayoutState): Promise<boolean>;
  getArmoryLedgerMeta(factionId: number): Promise<ArmoryLedgerMeta | null>;
  putArmoryLedgerBatch(
    factionId: number,
    events: readonly ArmoryLedgerEvent[],
    metaUpdate?: ArmoryLedgerMetaUpdate,
  ): Promise<ArmoryLedgerMeta | null>;
  getArmoryLedgerEventsInRange(
    factionId: number,
    fromTs: number,
    toTs: number,
  ): Promise<ArmoryLedgerEvent[]>;
  listArmoryLedgerEvents(factionId: number): Promise<ArmoryLedgerEvent[]>;
  clearArmoryLedger(factionId: number): Promise<boolean>;
  clearAllLocalData(): Promise<void>;
}

export function buildWarCacheKey(factionId: number, warId: number | string): string {
  return `${factionId}:${warId}`;
}

export function buildArmoryLedgerEventKey(factionId: number, eventId: string): string {
  return `${factionId}:${eventId}`;
}

export function mergeCoveredRanges(
  ranges: readonly ArmoryLedgerRange[],
): ArmoryLedgerRange[] {
  const valid: ArmoryLedgerRange[] = [];
  for (const range of ranges) {
    if (
      !range ||
      typeof range.from !== 'number' ||
      typeof range.to !== 'number' ||
      !Number.isFinite(range.from) ||
      !Number.isFinite(range.to) ||
      range.from > range.to
    ) {
      continue;
    }
    valid.push({ from: range.from, to: range.to });
  }

  valid.sort((a, b) => (a.from !== b.from ? a.from - b.from : a.to - b.to));

  const merged: ArmoryLedgerRange[] = [];
  for (const range of valid) {
    const prev = merged[merged.length - 1];
    if (!prev || range.from > prev.to + 1) {
      merged.push({ from: range.from, to: range.to });
    } else if (range.to > prev.to) {
      prev.to = range.to;
    }
  }

  return merged;
}

export function isRangeCovered(
  ranges: readonly ArmoryLedgerRange[],
  fromTs: number,
  toTs: number,
): boolean {
  if (!Number.isFinite(fromTs) || !Number.isFinite(toTs) || fromTs > toTs) {
    return false;
  }
  const merged = mergeCoveredRanges(ranges);
  return merged.some(range => range.from <= fromTs && range.to >= toTs);
}

function compareArmoryLedgerEvents(a: ArmoryLedgerEvent, b: ArmoryLedgerEvent): number {
  if (a.timestamp !== b.timestamp) return a.timestamp - b.timestamp;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function stripStoredArmoryEvent(row: StoredArmoryLedgerEvent): ArmoryLedgerEvent {
  const { key: _key, factionId: _factionId, ...event } = row;
  return event;
}

function collectCursorValues<T>(request: IDBRequest<IDBCursorWithValue | null>): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const results: T[] = [];
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) {
        resolve(results);
        return;
      }
      results.push(cursor.value as T);
      cursor.continue();
    };
    request.onerror = () => reject(request.error ?? new Error('IndexedDB cursor failed'));
  });
}

function getDefaultIndexedDB(): IDBFactory | null {
  try {
    return typeof globalThis !== 'undefined' && 'indexedDB' in globalThis
      ? (globalThis.indexedDB ?? null)
      : null;
  } catch {
    return null;
  }
}

function getDefaultStorage(kind: 'localStorage' | 'sessionStorage'): StorageLike | null {
  try {
    return typeof globalThis !== 'undefined' && kind in globalThis
      ? (globalThis[kind] ?? null)
      : null;
  } catch {
    return null;
  }
}

function getDefaultStorageManager(): StorageManagerLike | null {
  try {
    return typeof globalThis !== 'undefined' && globalThis.navigator?.storage
      ? globalThis.navigator.storage
      : null;
  } catch {
    return null;
  }
}

function safeGetItem(storage: StorageLike | null, key: string): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetItem(storage: StorageLike | null, key: string, value: string): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function safeRemoveItem(storage: StorageLike | null, key: string): void {
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Ignore storage removal errors in restricted browser contexts.
  }
}

function clearPrefixedKeys(storage: StorageLike | null, prefix: string): void {
  if (!storage) return;
  const matchingKeys = new Set<string>([
    STORAGE_CONSENT_KEY,
    ARMORY_LEDGER_CONFIG_STORAGE_KEY,
    `${prefix}api-key`,
    `${prefix}theme`,
  ]);
  try {
    if (typeof storage.length === 'number' && typeof storage.key === 'function') {
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key && key.startsWith(prefix)) {
          matchingKeys.add(key);
        }
      }
    }
  } catch {
    // Fall back to removing the known keys only.
  }
  for (const key of matchingKeys) {
    safeRemoveItem(storage, key);
  }
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function ensureSchema(db: IDBDatabase, upgradeTx?: IDBTransaction | null): void {
  if (!db.objectStoreNames.contains(STORE_NAMES.warCache)) {
    db.createObjectStore(STORE_NAMES.warCache, { keyPath: 'key' });
  }
  if (!db.objectStoreNames.contains(STORE_NAMES.reports)) {
    db.createObjectStore(STORE_NAMES.reports, { keyPath: 'id' });
  }
  if (!db.objectStoreNames.contains(STORE_NAMES.scoringPresets)) {
    db.createObjectStore(STORE_NAMES.scoringPresets, { keyPath: 'factionId' });
  }
  if (!db.objectStoreNames.contains(STORE_NAMES.payoutState)) {
    db.createObjectStore(STORE_NAMES.payoutState, { keyPath: 'key' });
  }

  let eventsStore: IDBObjectStore | null = null;
  if (!db.objectStoreNames.contains(STORE_NAMES.armoryLedgerEvents)) {
    eventsStore = db.createObjectStore(STORE_NAMES.armoryLedgerEvents, { keyPath: 'key' });
  } else if (upgradeTx && typeof upgradeTx.objectStore === 'function') {
    try {
      eventsStore = upgradeTx.objectStore(STORE_NAMES.armoryLedgerEvents);
    } catch {
      eventsStore = null;
    }
  }

  if (eventsStore && typeof eventsStore.createIndex === 'function') {
    const hasIndex = (name: string): boolean =>
      Boolean(
        eventsStore?.indexNames &&
          typeof eventsStore.indexNames.contains === 'function' &&
          eventsStore.indexNames.contains(name),
      );

    if (!hasIndex(ARMORY_LEDGER_INDEXES.byFaction)) {
      eventsStore.createIndex(ARMORY_LEDGER_INDEXES.byFaction, 'factionId', { unique: false });
    }
    if (!hasIndex(ARMORY_LEDGER_INDEXES.byFactionTs)) {
      eventsStore.createIndex(ARMORY_LEDGER_INDEXES.byFactionTs, ['factionId', 'timestamp'], {
        unique: false,
      });
    }
  }

  if (!db.objectStoreNames.contains(STORE_NAMES.armoryLedgerMeta)) {
    db.createObjectStore(STORE_NAMES.armoryLedgerMeta, { keyPath: 'factionId' });
  }
}

export function createLocalDb(options: LocalDbOptions = {}): LocalDb {
  const dbName = options.dbName ?? DB_NAME;
  const resolveIdb = (): IDBFactory | null =>
    options.indexedDB !== undefined ? options.indexedDB : getDefaultIndexedDB();
  const resolveLocalStorage = (): StorageLike | null =>
    options.localStorage !== undefined ? options.localStorage : getDefaultStorage('localStorage');
  const resolveSessionStorage = (): StorageLike | null =>
    options.sessionStorage !== undefined ? options.sessionStorage : getDefaultStorage('sessionStorage');
  const resolveStorageManager = (): StorageManagerLike | null =>
    options.storageManager !== undefined ? options.storageManager : getDefaultStorageManager();

  let openDbHandle: IDBDatabase | null = null;
  let openDbPromise: Promise<IDBDatabase | null> | null = null;

  function closeOpenDb(): void {
    if (openDbHandle) {
      try {
        openDbHandle.close();
      } catch {
        // Ignore close errors.
      }
      openDbHandle = null;
    }
    openDbPromise = null;
  }

  function getStorageConsent(): boolean {
    const raw = safeGetItem(resolveLocalStorage(), STORAGE_CONSENT_KEY);
    return raw === 'true' || raw === '1';
  }

  async function setStorageConsent(enabled: boolean): Promise<ConsentChangeResult> {
    const localStorage = resolveLocalStorage();
    if (!enabled) {
      closeOpenDb();
      safeRemoveItem(localStorage, STORAGE_CONSENT_KEY);
      return { enabled: false, persisted: null };
    }

    safeSetItem(localStorage, STORAGE_CONSENT_KEY, 'true');
    let persisted: boolean | null = null;
    const manager = resolveStorageManager();
    if (manager && typeof manager.persist === 'function') {
      try {
        persisted = Boolean(await manager.persist());
      } catch {
        persisted = null;
      }
    }
    return { enabled: true, persisted };
  }

  async function getPersistedStorageStatus(): Promise<boolean | null> {
    const manager = resolveStorageManager();
    if (!manager || typeof manager.persisted !== 'function') return null;
    try {
      return Boolean(await manager.persisted());
    } catch {
      return null;
    }
  }

  async function openDatabaseIfConsented(): Promise<IDBDatabase | null> {
    if (!getStorageConsent()) return null;
    const idb = resolveIdb();
    if (!idb) return null;

    if (openDbHandle) return openDbHandle;
    if (openDbPromise) return openDbPromise;

    openDbPromise = new Promise<IDBDatabase | null>(resolve => {
      try {
        const request = idb.open(dbName, DB_VERSION);
        request.onupgradeneeded = () => {
          ensureSchema(request.result, request.transaction);
        };
        request.onsuccess = () => {
          const db = request.result;
          // If consent was revoked while opening, close immediately without using it.
          if (!getStorageConsent()) {
            try {
              db.close();
            } catch {
              // Ignore close errors.
            }
            openDbPromise = null;
            resolve(null);
            return;
          }
          db.onversionchange = () => {
            closeOpenDb();
          };
          db.onclose = () => {
            if (openDbHandle === db) {
              openDbHandle = null;
              openDbPromise = null;
            }
          };
          openDbHandle = db;
          resolve(db);
        };
        request.onerror = () => {
          openDbPromise = null;
          resolve(null);
        };
      } catch {
        openDbPromise = null;
        resolve(null);
      }
    });

    return openDbPromise;
  }

  async function readOne<T>(storeName: string, key: IDBValidKey): Promise<T | null> {
    const db = await openDatabaseIfConsented();
    if (!db) return null;
    try {
      const tx = db.transaction(storeName, 'readonly');
      const result = await requestToPromise<T | undefined>(tx.objectStore(storeName).get(key));
      return result ?? null;
    } catch {
      return null;
    }
  }

  async function readAll<T>(storeName: string): Promise<T[]> {
    const db = await openDatabaseIfConsented();
    if (!db) return [];
    try {
      const tx = db.transaction(storeName, 'readonly');
      const result = await requestToPromise<T[]>(tx.objectStore(storeName).getAll());
      return Array.isArray(result) ? result : [];
    } catch {
      return [];
    }
  }

  async function writeOne(storeName: string, value: unknown): Promise<boolean> {
    const db = await openDatabaseIfConsented();
    if (!db) return false;
    try {
      const tx = db.transaction(storeName, 'readwrite');
      await requestToPromise(tx.objectStore(storeName).put(value));
      return true;
    } catch {
      return false;
    }
  }

  async function deleteOne(storeName: string, key: IDBValidKey): Promise<boolean> {
    const db = await openDatabaseIfConsented();
    if (!db) return false;
    try {
      const tx = db.transaction(storeName, 'readwrite');
      await requestToPromise(tx.objectStore(storeName).delete(key));
      return true;
    } catch {
      return false;
    }
  }

  async function getWarCache(key: string): Promise<CachedWarData | null> {
    return readOne<CachedWarData>(STORE_NAMES.warCache, key);
  }

  async function putWarCache(record: CachedWarData): Promise<boolean> {
    return writeOne(STORE_NAMES.warCache, record);
  }

  async function deleteWarCache(key: string): Promise<boolean> {
    return deleteOne(STORE_NAMES.warCache, key);
  }

  async function listWarCache(factionId?: number): Promise<CachedWarData[]> {
    const rows = await readAll<CachedWarData>(STORE_NAMES.warCache);
    const filtered = factionId === undefined ? rows : rows.filter(row => row.factionId === factionId);
    return filtered.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async function getSavedReport(id: string): Promise<SavedReportRecord | null> {
    return readOne<SavedReportRecord>(STORE_NAMES.reports, id);
  }

  async function putSavedReport(record: SavedReportRecord): Promise<boolean> {
    return writeOne(STORE_NAMES.reports, record);
  }

  async function deleteSavedReport(id: string): Promise<boolean> {
    return deleteOne(STORE_NAMES.reports, id);
  }

  async function listSavedReports(factionId?: number): Promise<SavedReportRecord[]> {
    const rows = await readAll<SavedReportRecord>(STORE_NAMES.reports);
    const filtered = factionId === undefined ? rows : rows.filter(row => row.factionId === factionId);
    return filtered.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async function getScoringPreset(factionId: number): Promise<ScoringPresetRecord | null> {
    return readOne<ScoringPresetRecord>(STORE_NAMES.scoringPresets, factionId);
  }

  async function putScoringPreset(factionId: number, config: StoredScoringConfig): Promise<boolean> {
    const record: ScoringPresetRecord = {
      factionId,
      config,
      updatedAt: Date.now(),
    };
    return writeOne(STORE_NAMES.scoringPresets, record);
  }

  async function getPayoutState(key: string): Promise<SavedPayoutState | null> {
    return readOne<SavedPayoutState>(STORE_NAMES.payoutState, key);
  }

  async function putPayoutState(record: SavedPayoutState): Promise<boolean> {
    return writeOne(STORE_NAMES.payoutState, record);
  }

  async function getArmoryLedgerMeta(factionId: number): Promise<ArmoryLedgerMeta | null> {
    return readOne<ArmoryLedgerMeta>(STORE_NAMES.armoryLedgerMeta, factionId);
  }

  async function putArmoryLedgerBatch(
    factionId: number,
    events: readonly ArmoryLedgerEvent[],
    metaUpdate?: ArmoryLedgerMetaUpdate,
  ): Promise<ArmoryLedgerMeta | null> {
    if (!getStorageConsent()) return null;
    const db = await openDatabaseIfConsented();
    if (!db || !getStorageConsent()) return null;

    const deduped = new Map<string, StoredArmoryLedgerEvent>();
    for (const event of events) {
      const key = buildArmoryLedgerEventKey(factionId, event.id);
      deduped.set(key, {
        ...event,
        key,
        factionId,
      });
    }
    const records = [...deduped.values()];

    return new Promise<ArmoryLedgerMeta | null>(resolve => {
      let settled = false;
      const finish = (value: ArmoryLedgerMeta | null) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };

      try {
        const tx = db.transaction(
          [STORE_NAMES.armoryLedgerEvents, STORE_NAMES.armoryLedgerMeta],
          'readwrite',
        );
        const eventsStore = tx.objectStore(STORE_NAMES.armoryLedgerEvents);
        const metaStore = tx.objectStore(STORE_NAMES.armoryLedgerMeta);

        let nextMeta: ArmoryLedgerMeta | null = null;
        let metaWriteDone = false;
        let txCompleted = false;

        tx.oncomplete = () => {
          txCompleted = true;
          if (metaWriteDone) {
            finish(nextMeta);
          }
        };
        tx.onerror = () => finish(null);
        tx.onabort = () => finish(null);

        for (const record of records) {
          const putReq = eventsStore.put(record);
          putReq.onerror = () => finish(null);
        }

        let hasExistingMeta = false;
        let existingMeta: ArmoryLedgerMeta | null = null;
        let hasTotalCount = false;
        let totalEvents = 0;

        const maybeCommitMeta = () => {
          if (!hasExistingMeta || !hasTotalCount || settled) return;
          if (!getStorageConsent()) {
            try {
              tx.abort();
            } catch {
              // Ignore abort errors on minimal fake IDBs.
            }
            finish(null);
            return;
          }

          const tsCandidatesOldest: number[] = [];
          const tsCandidatesNewest: number[] = [];

          if (
            typeof existingMeta?.oldestSyncedTs === 'number' &&
            Number.isFinite(existingMeta.oldestSyncedTs)
          ) {
            tsCandidatesOldest.push(existingMeta.oldestSyncedTs);
          }
          if (
            typeof metaUpdate?.oldestSyncedTs === 'number' &&
            Number.isFinite(metaUpdate.oldestSyncedTs)
          ) {
            tsCandidatesOldest.push(metaUpdate.oldestSyncedTs);
          }
          if (
            typeof existingMeta?.newestSyncedTs === 'number' &&
            Number.isFinite(existingMeta.newestSyncedTs)
          ) {
            tsCandidatesNewest.push(existingMeta.newestSyncedTs);
          }
          if (
            typeof metaUpdate?.newestSyncedTs === 'number' &&
            Number.isFinite(metaUpdate.newestSyncedTs)
          ) {
            tsCandidatesNewest.push(metaUpdate.newestSyncedTs);
          }

          for (const record of records) {
            if (typeof record.timestamp === 'number' && Number.isFinite(record.timestamp)) {
              tsCandidatesOldest.push(record.timestamp);
              tsCandidatesNewest.push(record.timestamp);
            }
          }

          const rawRanges: ArmoryLedgerRange[] = [
            ...(existingMeta?.coveredRanges ?? []),
            ...(metaUpdate?.coveredRanges ?? []),
          ];
          if (metaUpdate?.addCoveredRange) {
            rawRanges.push(metaUpdate.addCoveredRange);
          }

          const fullHistoryComplete =
            metaUpdate?.fullHistoryComplete !== undefined
              ? Boolean(metaUpdate.fullHistoryComplete)
              : Boolean(existingMeta?.fullHistoryComplete);

          nextMeta = {
            factionId,
            oldestSyncedTs:
              tsCandidatesOldest.length > 0 ? Math.min(...tsCandidatesOldest) : null,
            newestSyncedTs:
              tsCandidatesNewest.length > 0 ? Math.max(...tsCandidatesNewest) : null,
            fullHistoryComplete,
            coveredRanges: mergeCoveredRanges(rawRanges),
            totalEvents,
            updatedAt: Date.now(),
          };

          const metaPutReq = metaStore.put(nextMeta);
          metaPutReq.onsuccess = () => {
            metaWriteDone = true;
            if (txCompleted) {
              finish(nextMeta);
            }
          };
          metaPutReq.onerror = () => finish(null);
        };

        const existingMetaReq = metaStore.get(factionId) as IDBRequest<
          ArmoryLedgerMeta | undefined
        >;
        existingMetaReq.onsuccess = () => {
          existingMeta = existingMetaReq.result ?? null;
          hasExistingMeta = true;
          maybeCommitMeta();
        };
        existingMetaReq.onerror = () => finish(null);

        let usedIndexCount = false;
        if (typeof eventsStore.index === 'function') {
          try {
            const byFaction = eventsStore.index(ARMORY_LEDGER_INDEXES.byFaction);
            if (typeof byFaction.count === 'function') {
              usedIndexCount = true;
              const countReq = byFaction.count(factionId);
              countReq.onsuccess = () => {
                totalEvents = typeof countReq.result === 'number' ? countReq.result : 0;
                hasTotalCount = true;
                maybeCommitMeta();
              };
              countReq.onerror = () => finish(null);
            }
          } catch {
            usedIndexCount = false;
          }
        }

        if (!usedIndexCount) {
          const allReq = eventsStore.getAll() as IDBRequest<StoredArmoryLedgerEvent[]>;
          allReq.onsuccess = () => {
            const rows = Array.isArray(allReq.result) ? allReq.result : [];
            totalEvents = rows.filter(row => row.factionId === factionId).length;
            hasTotalCount = true;
            maybeCommitMeta();
          };
          allReq.onerror = () => finish(null);
        }
      } catch {
        finish(null);
      }
    });
  }

  async function getArmoryLedgerEventsInRange(
    factionId: number,
    fromTs: number,
    toTs: number,
  ): Promise<ArmoryLedgerEvent[]> {
    if (!getStorageConsent()) return [];
    if (!Number.isFinite(fromTs) || !Number.isFinite(toTs) || fromTs > toTs) {
      return [];
    }
    const db = await openDatabaseIfConsented();
    if (!db || !getStorageConsent()) return [];

    try {
      let rows: StoredArmoryLedgerEvent[] | null = null;
      const hasKeyRange =
        typeof IDBKeyRange !== 'undefined' && typeof IDBKeyRange.bound === 'function';

      if (hasKeyRange) {
        try {
          const tx = db.transaction(STORE_NAMES.armoryLedgerEvents, 'readonly');
          const store = tx.objectStore(STORE_NAMES.armoryLedgerEvents);
          if (typeof store.index === 'function') {
            const range = IDBKeyRange.bound([factionId, fromTs], [factionId, toTs]);
            const index = store.index(ARMORY_LEDGER_INDEXES.byFactionTs);
            if (typeof index.getAll === 'function') {
              const res = await requestToPromise<StoredArmoryLedgerEvent[]>(
                index.getAll(range) as IDBRequest<StoredArmoryLedgerEvent[]>,
              );
              rows = Array.isArray(res) ? res : [];
            } else if (typeof index.openCursor === 'function') {
              rows = await collectCursorValues<StoredArmoryLedgerEvent>(index.openCursor(range));
            }
          }
        } catch {
          rows = null;
        }
      }

      if (rows === null) {
        try {
          const tx = db.transaction(STORE_NAMES.armoryLedgerEvents, 'readonly');
          const store = tx.objectStore(STORE_NAMES.armoryLedgerEvents);
          if (typeof store.index === 'function') {
            const byFaction = store.index(ARMORY_LEDGER_INDEXES.byFaction);
            if (typeof byFaction.getAll === 'function') {
              const res = await requestToPromise<StoredArmoryLedgerEvent[]>(
                byFaction.getAll(factionId) as IDBRequest<StoredArmoryLedgerEvent[]>,
              );
              rows = Array.isArray(res) ? res : [];
            } else if (typeof byFaction.openCursor === 'function') {
              rows = await collectCursorValues<StoredArmoryLedgerEvent>(
                byFaction.openCursor(factionId),
              );
            }
          }
        } catch {
          rows = null;
        }
      }

      if (rows === null) {
        const tx = db.transaction(STORE_NAMES.armoryLedgerEvents, 'readonly');
        const store = tx.objectStore(STORE_NAMES.armoryLedgerEvents);
        const res = await requestToPromise<StoredArmoryLedgerEvent[]>(
          store.getAll() as IDBRequest<StoredArmoryLedgerEvent[]>,
        );
        rows = Array.isArray(res) ? res : [];
      }

      return rows
        .filter(
          row =>
            row.factionId === factionId &&
            row.timestamp >= fromTs &&
            row.timestamp <= toTs,
        )
        .map(stripStoredArmoryEvent)
        .sort(compareArmoryLedgerEvents);
    } catch {
      return [];
    }
  }

  async function listArmoryLedgerEvents(factionId: number): Promise<ArmoryLedgerEvent[]> {
    if (!getStorageConsent()) return [];
    const db = await openDatabaseIfConsented();
    if (!db || !getStorageConsent()) return [];

    try {
      let rows: StoredArmoryLedgerEvent[] | null = null;
      try {
        const tx = db.transaction(STORE_NAMES.armoryLedgerEvents, 'readonly');
        const store = tx.objectStore(STORE_NAMES.armoryLedgerEvents);
        if (typeof store.index === 'function') {
          const byFaction = store.index(ARMORY_LEDGER_INDEXES.byFaction);
          if (typeof byFaction.getAll === 'function') {
            const res = await requestToPromise<StoredArmoryLedgerEvent[]>(
              byFaction.getAll(factionId) as IDBRequest<StoredArmoryLedgerEvent[]>,
            );
            rows = Array.isArray(res) ? res : [];
          } else if (typeof byFaction.openCursor === 'function') {
            rows = await collectCursorValues<StoredArmoryLedgerEvent>(
              byFaction.openCursor(factionId),
            );
          }
        }
      } catch {
        rows = null;
      }

      if (rows === null) {
        const tx = db.transaction(STORE_NAMES.armoryLedgerEvents, 'readonly');
        const store = tx.objectStore(STORE_NAMES.armoryLedgerEvents);
        const res = await requestToPromise<StoredArmoryLedgerEvent[]>(
          store.getAll() as IDBRequest<StoredArmoryLedgerEvent[]>,
        );
        rows = Array.isArray(res) ? res : [];
      }

      return rows
        .filter(row => row.factionId === factionId)
        .map(stripStoredArmoryEvent)
        .sort(compareArmoryLedgerEvents);
    } catch {
      return [];
    }
  }

  async function clearArmoryLedger(factionId: number): Promise<boolean> {
    if (!getStorageConsent()) return false;
    const db = await openDatabaseIfConsented();
    if (!db || !getStorageConsent()) return false;

    return new Promise<boolean>(resolve => {
      let settled = false;
      const finish = (value: boolean) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };

      try {
        const tx = db.transaction(
          [STORE_NAMES.armoryLedgerEvents, STORE_NAMES.armoryLedgerMeta],
          'readwrite',
        );
        const eventsStore = tx.objectStore(STORE_NAMES.armoryLedgerEvents);
        const metaStore = tx.objectStore(STORE_NAMES.armoryLedgerMeta);

        tx.oncomplete = () => finish(true);
        tx.onerror = () => finish(false);
        tx.onabort = () => finish(false);

        const deleteMetaReq = metaStore.delete(factionId);
        deleteMetaReq.onerror = () => finish(false);

        const deleteKeys = (keys: readonly IDBValidKey[]) => {
          for (const key of keys) {
            const delReq = eventsStore.delete(key);
            delReq.onerror = () => finish(false);
          }
        };

        let usedIndexKeys = false;
        if (typeof eventsStore.index === 'function') {
          try {
            const byFaction = eventsStore.index(ARMORY_LEDGER_INDEXES.byFaction);
            if (typeof byFaction.getAllKeys === 'function') {
              usedIndexKeys = true;
              const keysReq = byFaction.getAllKeys(factionId);
              keysReq.onsuccess = () => {
                const keys = Array.isArray(keysReq.result) ? keysReq.result : [];
                deleteKeys(keys);
              };
              keysReq.onerror = () => finish(false);
            }
          } catch {
            usedIndexKeys = false;
          }
        }

        if (!usedIndexKeys) {
          const allReq = eventsStore.getAll() as IDBRequest<StoredArmoryLedgerEvent[]>;
          allReq.onsuccess = () => {
            const rows = Array.isArray(allReq.result) ? allReq.result : [];
            const keys = rows.filter(row => row.factionId === factionId).map(row => row.key);
            deleteKeys(keys);
          };
          allReq.onerror = () => finish(false);
        }
      } catch {
        finish(false);
      }
    });
  }

  async function clearAllLocalData(): Promise<void> {
    closeOpenDb();

    const idb = resolveIdb();
    if (idb && typeof idb.deleteDatabase === 'function') {
      await new Promise<void>(resolve => {
        try {
          const request = idb.deleteDatabase(dbName);
          request.onsuccess = () => resolve();
          request.onerror = () => resolve();
          request.onblocked = () => resolve();
        } catch {
          resolve();
        }
      });
    }

    clearPrefixedKeys(resolveLocalStorage(), TORN_PAGES_STORAGE_PREFIX);
    clearPrefixedKeys(resolveSessionStorage(), TORN_PAGES_STORAGE_PREFIX);
  }

  return {
    getStorageConsent,
    isStorageOptedIn: getStorageConsent,
    setStorageConsent,
    getPersistedStorageStatus,
    getWarCache,
    putWarCache,
    deleteWarCache,
    listWarCache,
    getSavedReport,
    putSavedReport,
    deleteSavedReport,
    listSavedReports,
    getScoringPreset,
    putScoringPreset,
    getPayoutState,
    putPayoutState,
    getArmoryLedgerMeta,
    putArmoryLedgerBatch,
    getArmoryLedgerEventsInRange,
    listArmoryLedgerEvents,
    clearArmoryLedger,
    clearAllLocalData,
  };
}

const defaultLocalDb = createLocalDb();

export const getStorageConsent = (): boolean => defaultLocalDb.getStorageConsent();
export const isStorageOptedIn = (): boolean => defaultLocalDb.isStorageOptedIn();
export const setStorageConsent = (enabled: boolean): Promise<ConsentChangeResult> =>
  defaultLocalDb.setStorageConsent(enabled);
export const getPersistedStorageStatus = (): Promise<boolean | null> =>
  defaultLocalDb.getPersistedStorageStatus();
export const getWarCache = (key: string): Promise<CachedWarData | null> =>
  defaultLocalDb.getWarCache(key);
export const putWarCache = (record: CachedWarData): Promise<boolean> =>
  defaultLocalDb.putWarCache(record);
export const deleteWarCache = (key: string): Promise<boolean> =>
  defaultLocalDb.deleteWarCache(key);
export const listWarCache = (factionId?: number): Promise<CachedWarData[]> =>
  defaultLocalDb.listWarCache(factionId);
export const getSavedReport = (id: string): Promise<SavedReportRecord | null> =>
  defaultLocalDb.getSavedReport(id);
export const putSavedReport = (record: SavedReportRecord): Promise<boolean> =>
  defaultLocalDb.putSavedReport(record);
export const deleteSavedReport = (id: string): Promise<boolean> =>
  defaultLocalDb.deleteSavedReport(id);
export const listSavedReports = (factionId?: number): Promise<SavedReportRecord[]> =>
  defaultLocalDb.listSavedReports(factionId);
export const getScoringPreset = (factionId: number): Promise<ScoringPresetRecord | null> =>
  defaultLocalDb.getScoringPreset(factionId);
export const putScoringPreset = (factionId: number, config: StoredScoringConfig): Promise<boolean> =>
  defaultLocalDb.putScoringPreset(factionId, config);
export const getPayoutState = (key: string): Promise<SavedPayoutState | null> =>
  defaultLocalDb.getPayoutState(key);
export const putPayoutState = (record: SavedPayoutState): Promise<boolean> =>
  defaultLocalDb.putPayoutState(record);
export const getArmoryLedgerMeta = (factionId: number): Promise<ArmoryLedgerMeta | null> =>
  defaultLocalDb.getArmoryLedgerMeta(factionId);
export const putArmoryLedgerBatch = (
  factionId: number,
  events: readonly ArmoryLedgerEvent[],
  metaUpdate?: ArmoryLedgerMetaUpdate,
): Promise<ArmoryLedgerMeta | null> =>
  defaultLocalDb.putArmoryLedgerBatch(factionId, events, metaUpdate);
export const getArmoryLedgerEventsInRange = (
  factionId: number,
  fromTs: number,
  toTs: number,
): Promise<ArmoryLedgerEvent[]> =>
  defaultLocalDb.getArmoryLedgerEventsInRange(factionId, fromTs, toTs);
export const listArmoryLedgerEvents = (factionId: number): Promise<ArmoryLedgerEvent[]> =>
  defaultLocalDb.listArmoryLedgerEvents(factionId);
export const clearArmoryLedger = (factionId: number): Promise<boolean> =>
  defaultLocalDb.clearArmoryLedger(factionId);
export const clearAllLocalData = (): Promise<void> =>
  defaultLocalDb.clearAllLocalData();
