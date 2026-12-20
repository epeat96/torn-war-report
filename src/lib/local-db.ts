import type { ReportData } from '../components/war/types';
import type { RawAttack, RawRevive } from './warMetrics';

export const DB_NAME = 'the-torn-pages-db';
export const DB_VERSION = 1;
export const STORAGE_CONSENT_KEY = 'torn-pages:storage-opt-in';
export const TORN_PAGES_STORAGE_PREFIX = 'torn-pages:';

export const STORE_NAMES = {
  warCache: 'war_cache',
  reports: 'reports',
  scoringPresets: 'scoring_presets',
  payoutState: 'payout_state',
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

export interface StoredShareTierRule {
  label: string;
  multiplier?: number;
  minDeviation: number;
}

export interface StoredScoringConfig {
  version?: number;
  weights: StoredScoringWeights;
  tiers?: ReadonlyArray<StoredShareTierRule>;
  maxMultiplier?: number;
  rankFloors?: Record<string, number>;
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
  customCutPercent?: string | number;
  customCutLabel?: string;
  preferredFactionBase?: 'after-expenses' | 'gross';
  raPercent?: string | number;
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
  clearAllLocalData(): Promise<void>;
}

export function buildWarCacheKey(factionId: number, warId: number | string): string {
  return `${factionId}:${warId}`;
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

function ensureSchema(db: IDBDatabase): void {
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
          ensureSchema(request.result);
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
export const clearAllLocalData = (): Promise<void> =>
  defaultLocalDb.clearAllLocalData();
