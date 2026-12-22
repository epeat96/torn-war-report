import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  DB_NAME,
  DB_VERSION,
  STORAGE_CONSENT_KEY,
  STORE_NAMES,
  buildArmoryLedgerEventKey,
  buildWarCacheKey,
  createLocalDb,
  isRangeCovered,
  mergeCoveredRanges,
  type ArmoryLedgerMeta,
  type CachedWarData,
  type SavedPayoutState,
  type SavedReportRecord,
  type StorageLike,
} from '../src/lib/local-db';
import type { ArmoryLedgerEvent } from '../src/lib/armory-news-parser';
import { ARMORY_LEDGER_CONFIG_STORAGE_KEY } from '../src/lib/armory-ledger-config';
import { PrivacyStorageControls } from '../src/components/war/PrivacyStorageControls';
import { report as makeFixtureReport } from './exports-charts/fixtures';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & { dump(): Record<string, string> } {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
    removeItem(key: string) {
      map.delete(key);
    },
    dump() {
      return Object.fromEntries(map.entries());
    },
  };
}

interface MockIndexDef {
  name: string;
  keyPath: string | string[];
  unique: boolean;
}

interface MockStore {
  keyPath: string;
  rows: Map<unknown, unknown>;
  indexes: Map<string, MockIndexDef>;
}

interface MockKeyRange {
  lower?: unknown;
  upper?: unknown;
  lowerOpen?: boolean;
  upperOpen?: boolean;
}

function compareIdbKeys(a: unknown, b: unknown): number {
  if (Array.isArray(a) && Array.isArray(b)) {
    const len = Math.min(a.length, b.length);
    for (let i = 0; i < len; i += 1) {
      const cmp = compareIdbKeys(a[i], b[i]);
      if (cmp !== 0) return cmp;
    }
    return a.length - b.length;
  }
  if (typeof a === 'number' && typeof b === 'number') {
    return a - b;
  }
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

function extractIndexKey(row: Record<string, unknown>, keyPath: string | string[]): unknown {
  if (Array.isArray(keyPath)) {
    return keyPath.map(part => row[part]);
  }
  return row[keyPath];
}

function matchesQuery(indexKey: unknown, query: unknown): boolean {
  if (query === undefined || query === null) return true;
  if (typeof query === 'object' && !Array.isArray(query) && ('lower' in (query as MockKeyRange) || 'upper' in (query as MockKeyRange))) {
    const range = query as MockKeyRange;
    if (range.lower !== undefined) {
      const cmp = compareIdbKeys(indexKey, range.lower);
      if (range.lowerOpen ? cmp <= 0 : cmp < 0) return false;
    }
    if (range.upper !== undefined) {
      const cmp = compareIdbKeys(indexKey, range.upper);
      if (range.upperOpen ? cmp >= 0 : cmp > 0) return false;
    }
    return true;
  }
  return compareIdbKeys(indexKey, query) === 0;
}

function createMockIndexedDB(options: { supportIndexes?: boolean; delayOpen?: boolean } = {}) {
  const supportIndexes = options.supportIndexes ?? true;
  const databases = new Map<string, { version: number; stores: Map<string, MockStore> }>();
  let openCalls = 0;
  let deleteCalls = 0;
  let closeCalls = 0;
  let lastOpenedName: string | null = null;
  let lastOpenedVersion: number | null = null;
  let lastDeletedName: string | null = null;
  const indexQueries: Array<{ storeName: string; indexName: string; method: string }> = [];
  const pendingOpenCallbacks: Array<() => void> = [];

  function makeRequest<T>(executor: () => T, onStart?: () => void, onSettled?: () => void) {
    onStart?.();
    const req: Record<string, any> = {
      result: undefined,
      error: null,
      onsuccess: null,
      onerror: null,
    };
    queueMicrotask(() => {
      try {
        req.result = executor();
        req.onsuccess?.({ target: req });
      } catch (err) {
        req.error = err;
        req.onerror?.({ target: req });
      } finally {
        onSettled?.();
      }
    });
    return req;
  }

  function makeStoreHandle(store: MockStore) {
    return {
      keyPath: store.keyPath,
      indexNames: {
        contains(indexName: string) {
          return store.indexes.has(indexName);
        },
      },
      createIndex(name: string, keyPath: string | string[], opts?: { unique?: boolean }) {
        const def: MockIndexDef = { name, keyPath, unique: Boolean(opts?.unique) };
        store.indexes.set(name, def);
        return def;
      },
    };
  }

  const factory = {
    open(name: string, version = 1) {
      openCalls += 1;
      lastOpenedName = name;
      lastOpenedVersion = version;

      const req: Record<string, any> = {
        result: undefined,
        error: null,
        transaction: null,
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
      };

      const runOpen = () => {
        let entry = databases.get(name);
        const needsUpgrade = !entry || entry.version < version;
        if (!entry) {
          entry = { version, stores: new Map() };
          databases.set(name, entry);
        } else if (needsUpgrade) {
          entry.version = version;
        }

        const currentEntry = entry;
        const db: Record<string, any> = {
          name,
          version: currentEntry.version,
          objectStoreNames: {
            contains(storeName: string) {
              return currentEntry.stores.has(storeName);
            },
          },
          createObjectStore(storeName: string, opts?: { keyPath?: string }) {
            const store: MockStore = {
              keyPath: opts?.keyPath ?? 'id',
              rows: new Map(),
              indexes: new Map(),
            };
            currentEntry.stores.set(storeName, store);
            return makeStoreHandle(store);
          },
          close() {
            closeCalls += 1;
          },
          transaction(storeNames: string | string[]) {
            const names = Array.isArray(storeNames) ? storeNames : [storeNames];
            let pending = 0;
            let aborted = false;
            let finished = false;
            let completionScheduled = false;

            const scheduleCompleteCheck = () => {
              if (completionScheduled || finished) return;
              completionScheduled = true;
              queueMicrotask(() => {
                completionScheduled = false;
                if (finished || aborted || pending > 0) return;
                finished = true;
                tx.oncomplete?.({ target: tx });
              });
            };

            const onReqStart = () => {
              pending += 1;
            };
            const onReqSettled = () => {
              pending -= 1;
              if (pending === 0 && !aborted) {
                scheduleCompleteCheck();
              }
            };

            const tx: Record<string, any> = {
              error: null,
              oncomplete: null,
              onerror: null,
              onabort: null,
              abort() {
                if (finished) return;
                aborted = true;
                finished = true;
                queueMicrotask(() => {
                  tx.onabort?.({ target: tx });
                });
              },
              objectStore(storeName: string) {
                if (!names.includes(storeName)) {
                  throw new Error(`Store ${storeName} not in transaction`);
                }
                const store = currentEntry.stores.get(storeName);
                if (!store) {
                  throw new Error(`Store ${storeName} does not exist`);
                }

                const getMatchingEntries = (indexDef: MockIndexDef, query: unknown) => {
                  const matched: Array<{ primaryKey: unknown; indexKey: unknown; value: Record<string, unknown> }> = [];
                  for (const [primaryKey, rawVal] of store.rows.entries()) {
                    const value = rawVal as Record<string, unknown>;
                    const indexKey = extractIndexKey(value, indexDef.keyPath);
                    if (matchesQuery(indexKey, query)) {
                      matched.push({ primaryKey, indexKey, value });
                    }
                  }
                  matched.sort((a, b) => {
                    const cmp = compareIdbKeys(a.indexKey, b.indexKey);
                    return cmp !== 0 ? cmp : compareIdbKeys(a.primaryKey, b.primaryKey);
                  });
                  return matched;
                };

                const storeApi: Record<string, any> = {
                  get(key: unknown) {
                    return makeRequest(() => {
                      const val = store.rows.get(key);
                      return val === undefined ? undefined : structuredClone(val);
                    }, onReqStart, onReqSettled);
                  },
                  getAll() {
                    return makeRequest(() => [...store.rows.values()].map(v => structuredClone(v)), onReqStart, onReqSettled);
                  },
                  getAllKeys() {
                    return makeRequest(() => [...store.rows.keys()], onReqStart, onReqSettled);
                  },
                  put(value: Record<string, unknown>) {
                    return makeRequest(() => {
                      if (aborted) throw new Error('Transaction aborted');
                      const key = value[store.keyPath];
                      store.rows.set(key, structuredClone(value));
                      return key;
                    }, onReqStart, onReqSettled);
                  },
                  delete(key: unknown) {
                    return makeRequest(() => {
                      if (aborted) throw new Error('Transaction aborted');
                      store.rows.delete(key);
                      return undefined;
                    }, onReqStart, onReqSettled);
                  },
                };

                if (supportIndexes) {
                  storeApi.index = (indexName: string) => {
                    const indexDef = store.indexes.get(indexName);
                    if (!indexDef) {
                      throw new Error(`Index ${indexName} does not exist on ${storeName}`);
                    }
                    return {
                      count(query?: unknown) {
                        indexQueries.push({ storeName, indexName, method: 'count' });
                        return makeRequest(() => getMatchingEntries(indexDef, query).length, onReqStart, onReqSettled);
                      },
                      getAll(query?: unknown) {
                        indexQueries.push({ storeName, indexName, method: 'getAll' });
                        return makeRequest(
                          () => getMatchingEntries(indexDef, query).map(m => structuredClone(m.value)),
                          onReqStart,
                          onReqSettled,
                        );
                      },
                      getAllKeys(query?: unknown) {
                        indexQueries.push({ storeName, indexName, method: 'getAllKeys' });
                        return makeRequest(
                          () => getMatchingEntries(indexDef, query).map(m => m.primaryKey),
                          onReqStart,
                          onReqSettled,
                        );
                      },
                      openCursor(query?: unknown) {
                        indexQueries.push({ storeName, indexName, method: 'openCursor' });
                        onReqStart();
                        const cursorReq: Record<string, any> = {
                          result: null,
                          error: null,
                          onsuccess: null,
                          onerror: null,
                        };
                        const entries = getMatchingEntries(indexDef, query);
                        let idx = 0;
                        const emitNext = () => {
                          queueMicrotask(() => {
                            if (idx >= entries.length) {
                              cursorReq.result = null;
                              cursorReq.onsuccess?.({ target: cursorReq });
                              onReqSettled();
                              return;
                            }
                            const current = entries[idx];
                            idx += 1;
                            cursorReq.result = {
                              key: current.indexKey,
                              primaryKey: current.primaryKey,
                              value: structuredClone(current.value),
                              continue() {
                                emitNext();
                              },
                              delete() {
                                return makeRequest(() => {
                                  store.rows.delete(current.primaryKey);
                                  return undefined;
                                }, onReqStart, onReqSettled);
                              },
                            };
                            cursorReq.onsuccess?.({ target: cursorReq });
                          });
                        };
                        emitNext();
                        return cursorReq;
                      },
                    };
                  };
                }

                return storeApi;
              },
            };

            scheduleCompleteCheck();
            return tx;
          },
        };

        req.result = db;
        if (needsUpgrade) {
          req.transaction = {
            objectStore(storeName: string) {
              const store = currentEntry.stores.get(storeName);
              if (!store) throw new Error(`Store ${storeName} does not exist`);
              return makeStoreHandle(store);
            },
          };
          req.onupgradeneeded?.({ target: req });
          req.transaction = null;
        }
        req.onsuccess?.({ target: req });
      };

      if (options.delayOpen) {
        pendingOpenCallbacks.push(runOpen);
      } else {
        queueMicrotask(runOpen);
      }

      return req as unknown as IDBOpenDBRequest;
    },

    deleteDatabase(name: string) {
      deleteCalls += 1;
      lastDeletedName = name;
      databases.delete(name);
      return makeRequest(() => undefined) as unknown as IDBOpenDBRequest;
    },
  } as unknown as IDBFactory;

  return {
    factory,
    flushPendingOpens: () => {
      while (pendingOpenCallbacks.length > 0) {
        pendingOpenCallbacks.shift()?.();
      }
    },
    seedV1Database: (
      name: string,
      records: {
        warCache?: CachedWarData[];
        reports?: SavedReportRecord[];
        scoringPresets?: Array<{ factionId: number; config: { weights: Record<string, number> }; updatedAt: number }>;
        payoutState?: SavedPayoutState[];
      },
    ) => {
      const stores = new Map<string, MockStore>([
        ['war_cache', { keyPath: 'key', rows: new Map((records.warCache ?? []).map(r => [r.key, structuredClone(r)])), indexes: new Map() }],
        ['reports', { keyPath: 'id', rows: new Map((records.reports ?? []).map(r => [r.id, structuredClone(r)])), indexes: new Map() }],
        ['scoring_presets', { keyPath: 'factionId', rows: new Map((records.scoringPresets ?? []).map(r => [r.factionId, structuredClone(r)])), indexes: new Map() }],
        ['payout_state', { keyPath: 'key', rows: new Map((records.payoutState ?? []).map(r => [r.key, structuredClone(r)])), indexes: new Map() }],
      ]);
      databases.set(name, { version: 1, stores });
    },
    getStats: () => ({
      openCalls,
      deleteCalls,
      closeCalls,
      lastOpenedName,
      lastOpenedVersion,
      lastDeletedName,
      dbNames: [...databases.keys()],
      indexQueries: [...indexQueries],
      storeKeyPaths: (name: string) =>
        Object.fromEntries([...(databases.get(name)?.stores.entries() ?? [])].map(([k, v]) => [k, v.keyPath])),
      storeIndexes: (name: string, storeName: string) =>
        Object.fromEntries(
          [...(databases.get(name)?.stores.get(storeName)?.indexes.entries() ?? [])].map(([k, v]) => [k, v.keyPath]),
        ),
    }),
  };
}

function sampleArmoryEvent(overrides: Partial<ArmoryLedgerEvent> = {}): ArmoryLedgerEvent {
  return {
    id: 'evt-1',
    timestamp: 1735000000,
    action: 'used',
    actorId: 101,
    actorName: 'Alpha',
    targetId: null,
    targetName: null,
    attributedMemberId: 101,
    attributedMemberName: 'Alpha',
    itemName: 'Xanax',
    itemKey: 'xanax',
    quantity: 1,
    rawText: "Alpha used one of the faction's Xanax items",
    ...overrides,
  };
}

function sampleWarCache(overrides: Partial<CachedWarData> = {}): CachedWarData {
  return {
    key: buildWarCacheKey(42, 9001),
    factionId: 42,
    warId: 9001,
    opposingFactionId: 99,
    opposingFactionName: 'Rival Syndicate',
    from: 1700000000,
    to: 1700086400,
    warEnded: false,
    attacks: [],
    revives: [],
    lastAttackTs: 1700050000,
    lastReviveTs: 1700040000,
    updatedAt: 1700060000000,
    ...overrides,
  };
}

function sampleReportRecord(overrides: Partial<SavedReportRecord> = {}): SavedReportRecord {
  return {
    id: 'rep-1',
    factionId: 42,
    warId: 9001,
    name: 'War vs Rival Syndicate',
    report: makeFixtureReport(),
    scoringConfig: {
      version: 1,
      weights: { warWin: 1, verifiedAssist: 1, unverifiedAssist: 0, warLoss: 0, validOutside: 1, defensiveRevive: 1, offensiveRevive: 3, defensiveHosp: 1 },
    },
    updatedAt: 1700060000000,
    ...overrides,
  };
}

function samplePayoutState(overrides: Partial<SavedPayoutState> = {}): SavedPayoutState {
  return {
    key: buildWarCacheKey(42, 9001),
    factionId: 42,
    warId: 9001,
    financial: { gross: '100000000', expenses: '5000000', factionPercent: '10' },
    overrides: { '1': '5000000' },
    bonuses: { '1': { enabled: true, amount: '1000000' } },
    enabledByMemberId: { '1': true },
    paidByMemberId: { '1': true },
    updatedAt: 1700060000000,
    ...overrides,
  };
}

test('defaults to opt-out and never opens or writes IndexedDB when consent is false', async () => {
  const idb = createMockIndexedDB();
  const localStorage = createMemoryStorage();
  const sessionStorage = createMemoryStorage();
  const db = createLocalDb({ indexedDB: idb.factory, localStorage, sessionStorage });

  assert.equal(db.getStorageConsent(), false);
  assert.equal(db.isStorageOptedIn(), false);

  assert.equal(await db.putWarCache(sampleWarCache()), false);
  assert.equal(await db.getWarCache('42:9001'), null);
  assert.deepEqual(await db.listWarCache(), []);

  assert.equal(await db.putSavedReport(sampleReportRecord()), false);
  assert.equal(await db.getSavedReport('rep-1'), null);
  assert.deepEqual(await db.listSavedReports(), []);

  assert.equal(await db.putScoringPreset(42, { weights: { warWin: 2 } }), false);
  assert.equal(await db.getScoringPreset(42), null);

  assert.equal(await db.putPayoutState(samplePayoutState()), false);
  assert.equal(await db.getPayoutState('42:9001'), null);

  assert.equal(idb.getStats().openCalls, 0);
  assert.deepEqual(localStorage.dump(), {});
});

test('gracefully stays in-memory when indexedDB is unavailable even after opt-in', async () => {
  const localStorage = createMemoryStorage();
  const db = createLocalDb({ indexedDB: null, localStorage, sessionStorage: createMemoryStorage(), storageManager: null });

  const consent = await db.setStorageConsent(true);
  assert.equal(consent.enabled, true);
  assert.equal(consent.persisted, null);
  assert.equal(db.getStorageConsent(), true);

  assert.equal(await db.putWarCache(sampleWarCache()), false);
  assert.equal(await db.getWarCache('42:9001'), null);
  assert.deepEqual(await db.listWarCache(), []);
  assert.equal(await db.putSavedReport(sampleReportRecord()), false);
  assert.deepEqual(await db.listSavedReports(), []);
  assert.equal(await db.putScoringPreset(42, { weights: { warWin: 1 } }), false);
  assert.equal(await db.getScoringPreset(42), null);
  assert.equal(await db.putPayoutState(samplePayoutState()), false);
  assert.equal(await db.getPayoutState('42:9001'), null);
});

test('setStorageConsent(true) persists flag, calls navigator.storage.persist best-effort, and creates all six stores', async () => {
  const idb = createMockIndexedDB();
  const localStorage = createMemoryStorage();
  let persistCalled = 0;

  const db = createLocalDb({
    indexedDB: idb.factory,
    localStorage,
    sessionStorage: createMemoryStorage(),
    storageManager: {
      async persist() {
        persistCalled += 1;
        return true;
      },
      async persisted() {
        return true;
      },
    },
  });

  const result = await db.setStorageConsent(true);
  assert.deepEqual(result, { enabled: true, persisted: true });
  assert.equal(persistCalled, 1);
  assert.equal(localStorage.getItem(STORAGE_CONSENT_KEY), 'true');
  assert.equal(await db.getPersistedStorageStatus(), true);

  // Write and read across all 4 object stores
  const war1 = sampleWarCache();
  const war2 = sampleWarCache({ key: buildWarCacheKey(77, 1002), factionId: 77, warId: 1002 });
  assert.equal(await db.putWarCache(war1), true);
  assert.equal(await db.putWarCache(war2), true);
  assert.deepEqual(await db.getWarCache(war1.key), war1);
  assert.equal((await db.listWarCache()).length, 2);
  assert.deepEqual(await db.listWarCache(42), [war1]);

  const rep = sampleReportRecord();
  assert.equal(await db.putSavedReport(rep), true);
  assert.deepEqual(await db.getSavedReport('rep-1'), rep);
  assert.deepEqual(await db.listSavedReports(), [rep]);

  const preset = {
    version: 1,
    weights: { warWin: 2, verifiedAssist: 1.5, unverifiedAssist: 0, warLoss: 0, validOutside: 1, defensiveRevive: 1, offensiveRevive: 3, defensiveHosp: 1 },
  };
  assert.equal(await db.putScoringPreset(42, preset), true);
  const storedPreset = await db.getScoringPreset(42);
  assert.ok(storedPreset);
  assert.equal(storedPreset.factionId, 42);
  assert.deepEqual(storedPreset.config, preset);

  const payout = samplePayoutState();
  assert.equal(await db.putPayoutState(payout), true);
  assert.deepEqual(await db.getPayoutState(payout.key), payout);

  const stats = idb.getStats();
  assert.equal(DB_VERSION, 2);
  assert.equal(stats.lastOpenedName, DB_NAME);
  assert.equal(stats.lastOpenedVersion, DB_VERSION);
  assert.deepEqual(stats.storeKeyPaths(DB_NAME), {
    war_cache: 'key',
    reports: 'id',
    scoring_presets: 'factionId',
    payout_state: 'key',
    armory_ledger_events: 'key',
    armory_ledger_meta: 'factionId',
  });
  assert.deepEqual(stats.storeIndexes(DB_NAME, STORE_NAMES.armoryLedgerEvents), {
    by_faction: 'factionId',
    by_faction_ts: ['factionId', 'timestamp'],
  });
});

test('setStorageConsent(true) tolerates rejecting storageManager.persist and disabling stops further writes cleanly', async () => {
  const idb = createMockIndexedDB();
  const localStorage = createMemoryStorage();
  const db = createLocalDb({
    indexedDB: idb.factory,
    localStorage,
    sessionStorage: createMemoryStorage(),
    storageManager: {
      async persist() {
        throw new Error('Not allowed');
      },
    },
  });

  const enabled = await db.setStorageConsent(true);
  assert.deepEqual(enabled, { enabled: true, persisted: null });
  assert.equal(await db.putWarCache(sampleWarCache()), true);

  const disabled = await db.setStorageConsent(false);
  assert.deepEqual(disabled, { enabled: false, persisted: null });
  assert.equal(db.getStorageConsent(), false);
  assert.equal(idb.getStats().closeCalls, 1);

  const opensBefore = idb.getStats().openCalls;
  assert.equal(await db.putWarCache(sampleWarCache({ key: '42:9999', warId: 9999 })), false);
  assert.equal(await db.getWarCache('42:9001'), null);
  assert.equal(idb.getStats().openCalls, opensBefore);
});

test('clearAllLocalData deletes IndexedDB database, clears torn-pages:* keys in both storages, and resets consent', async () => {
  const idb = createMockIndexedDB();
  const localStorage = createMemoryStorage({
    'torn-pages:theme': 'torn-newsprint',
    'torn-pages:api-key': 'SECRET_DEVICE_KEY',
    'unrelated:key': 'keep-me',
  });
  const sessionStorage = createMemoryStorage({
    'torn-pages:api-key': 'SECRET_SESSION_KEY',
    'other:session': 'keep-session',
  });

  const db = createLocalDb({ indexedDB: idb.factory, localStorage, sessionStorage });
  await db.setStorageConsent(true);
  await db.putWarCache(sampleWarCache());
  assert.deepEqual(idb.getStats().dbNames, [DB_NAME]);

  await db.clearAllLocalData();

  assert.equal(db.getStorageConsent(), false);
  assert.equal(idb.getStats().deleteCalls, 1);
  assert.equal(idb.getStats().lastDeletedName, DB_NAME);
  assert.deepEqual(idb.getStats().dbNames, []);
  assert.deepEqual(localStorage.dump(), { 'unrelated:key': 'keep-me' });
  assert.deepEqual(sessionStorage.dump(), { 'other:session': 'keep-session' });
});

test('PrivacyStorageControls renders opt-in storage, split API key controls, close button, clear button, and plain-English war backup actions', () => {
  const html = renderToStaticMarkup(
    createElement(PrivacyStorageControls, {
      storageOptedIn: true,
      storagePersisted: true,
      onToggleStorageOptIn: () => {},
      rememberApiKey: false,
      apiKeyMode: null,
      hasApiKey: false,
      onToggleRememberApiKey: () => {},
      onForgetApiKey: () => {},
      onClearAllLocalData: () => {},
      canExportSnapshot: true,
      onExportSnapshot: () => {},
      onImportSnapshot: () => {},
      onClose: () => {},
    }),
  );

  assert.match(html, /Save wars, reports, and scoring rules in this browser/);
  assert.match(html, /Saved in browser/);
  assert.match(html, /aria-label="Close Privacy &amp; Saved Browser Data"[^>]*>Close</);
  assert.match(html, /Remember API key on this device/);
  assert.match(html, /shared/i);
  assert.match(html, /Forget API Key/);
  assert.match(html, /Clear all local data/);
  assert.match(html, /Save War Backup File/);
  assert.match(html, /Open Saved War File/);
  assert.match(html, /accept="application\/json,\.json"/);
  assert.doesNotMatch(html, /Persisted|Export JSON Snapshot|Import JSON Snapshot/);

  const inMemoryHtml = renderToStaticMarkup(
    createElement(PrivacyStorageControls, {
      storageOptedIn: false,
      storagePersisted: null,
      onToggleStorageOptIn: () => {},
      rememberApiKey: true,
      apiKeyMode: 'device',
      hasApiKey: true,
      onToggleRememberApiKey: () => {},
      onForgetApiKey: () => {},
      onClearAllLocalData: () => {},
      canExportSnapshot: false,
      onExportSnapshot: () => {},
      onImportSnapshot: () => {},
    }),
  );

  assert.match(inMemoryHtml, /Temporary/);
  assert.match(inMemoryHtml, /Remembered on device/);
  assert.match(inMemoryHtml, /disabled=""[^>]*>Save War Backup File|Save War Backup File/);
});

test('deleteWarCache, deleteSavedReport, and updatedAt sorting work when consented', async () => {
  const idb = createMockIndexedDB();
  const db = createLocalDb({
    indexedDB: idb.factory,
    localStorage: createMemoryStorage(),
    sessionStorage: createMemoryStorage(),
  });
  await db.setStorageConsent(true);

  const older = sampleWarCache({ key: '42:100', warId: 100, updatedAt: 1000 });
  const newer = sampleWarCache({ key: '42:200', warId: 200, updatedAt: 2000 });
  await db.putWarCache(older);
  await db.putWarCache(newer);

  const listed = await db.listWarCache(42);
  assert.deepEqual(listed.map(w => w.warId), [200, 100]);

  assert.equal(await db.deleteWarCache('42:100'), true);
  assert.equal(await db.getWarCache('42:100'), null);
  assert.deepEqual((await db.listWarCache(42)).map(w => w.warId), [200]);

  await db.putSavedReport(sampleReportRecord({ id: 'r1', updatedAt: 100 }));
  await db.putSavedReport(sampleReportRecord({ id: 'r2', updatedAt: 500 }));
  assert.deepEqual((await db.listSavedReports(42)).map(r => r.id), ['r2', 'r1']);

  assert.equal(await db.deleteSavedReport('r2'), true);
  assert.equal(await db.getSavedReport('r2'), null);
});

test('throwing localStorage or failing indexedDB.open degrades safely to in-memory no-ops', async () => {
  const throwingStorage: StorageLike = {
    getItem() {
      throw new Error('SecurityError');
    },
    setItem() {
      throw new Error('SecurityError');
    },
    removeItem() {
      throw new Error('SecurityError');
    },
  };

  const failingIdb = {
    open() {
      const req: Record<string, any> = { error: new Error('IDB blocked'), onerror: null, onsuccess: null };
      queueMicrotask(() => req.onerror?.({ target: req }));
      return req as unknown as IDBOpenDBRequest;
    },
    deleteDatabase() {
      const req: Record<string, any> = { error: new Error('delete blocked'), onerror: null, onsuccess: null };
      queueMicrotask(() => req.onerror?.({ target: req }));
      return req as unknown as IDBOpenDBRequest;
    },
  } as unknown as IDBFactory;

  const dbWithBrokenStorage = createLocalDb({
    indexedDB: failingIdb,
    localStorage: throwingStorage,
    sessionStorage: throwingStorage,
  });
  assert.equal(dbWithBrokenStorage.getStorageConsent(), false);
  await assert.doesNotReject(() => dbWithBrokenStorage.clearAllLocalData());

  const localStorage = createMemoryStorage();
  const dbWithFailingIdb = createLocalDb({
    indexedDB: failingIdb,
    localStorage,
    sessionStorage: createMemoryStorage(),
  });
  await dbWithFailingIdb.setStorageConsent(true);
  assert.equal(await dbWithFailingIdb.putWarCache(sampleWarCache()), false);
  assert.equal(await dbWithFailingIdb.getWarCache('42:9001'), null);
  assert.deepEqual(await dbWithFailingIdb.listWarCache(), []);
  await assert.doesNotReject(() => dbWithFailingIdb.clearAllLocalData());
});

test('mergeCoveredRanges and isRangeCovered sort, merge overlapping/adjacent intervals, and ignore invalid ranges', () => {
  assert.equal(buildArmoryLedgerEventKey(42, 'news-9'), '42:news-9');

  const input = [
    { from: 300, to: 400 },
    { from: 100, to: 150 },
    { from: 151, to: 200 },
    { from: 180, to: 250 },
    { from: 500, to: 450 },
    { from: Number.NaN, to: 600 },
    { from: 401, to: 420 },
  ];
  const snapshot = structuredClone(input);

  const merged = mergeCoveredRanges(input);
  assert.deepEqual(input, snapshot);
  assert.deepEqual(merged, [
    { from: 100, to: 250 },
    { from: 300, to: 420 },
  ]);

  assert.equal(isRangeCovered(merged, 100, 250), true);
  assert.equal(isRangeCovered(merged, 120, 240), true);
  assert.equal(isRangeCovered(merged, 250, 300), false);
  assert.equal(isRangeCovered(merged, 99, 150), false);
  assert.equal(isRangeCovered([{ from: 10, to: 20 }, { from: 21, to: 30 }], 12, 28), true);
  assert.equal(isRangeCovered([{ from: 10, to: 20 }, { from: 22, to: 30 }], 12, 28), false);
  assert.equal(isRangeCovered(merged, 200, 100), false);
  assert.equal(isRangeCovered([], 100, 200), false);
});

test('v1 to v2 upgrade creates armory ledger stores and indexes while preserving all existing v1 records (Review Focus #3)', async () => {
  const idb = createMockIndexedDB();
  const war = sampleWarCache();
  const rep = sampleReportRecord();
  const preset = { factionId: 42, config: { weights: { warWin: 2 } }, updatedAt: 1700060000000 };
  const payout = samplePayoutState();

  idb.seedV1Database(DB_NAME, {
    warCache: [war],
    reports: [rep],
    scoringPresets: [preset],
    payoutState: [payout],
  });

  const db = createLocalDb({
    indexedDB: idb.factory,
    localStorage: createMemoryStorage(),
    sessionStorage: createMemoryStorage(),
  });
  await db.setStorageConsent(true);

  assert.deepEqual(await db.getWarCache(war.key), war);
  assert.deepEqual(await db.getSavedReport(rep.id), rep);
  assert.deepEqual(await db.getScoringPreset(42), preset);
  assert.deepEqual(await db.getPayoutState(payout.key), payout);

  const stats = idb.getStats();
  assert.equal(stats.lastOpenedVersion, 2);
  assert.deepEqual(stats.storeKeyPaths(DB_NAME), {
    war_cache: 'key',
    reports: 'id',
    scoring_presets: 'factionId',
    payout_state: 'key',
    armory_ledger_events: 'key',
    armory_ledger_meta: 'factionId',
  });
  assert.deepEqual(stats.storeIndexes(DB_NAME, STORE_NAMES.armoryLedgerEvents), {
    by_faction: 'factionId',
    by_faction_ts: ['factionId', 'timestamp'],
  });

  const meta = await db.putArmoryLedgerBatch(42, [sampleArmoryEvent()], {
    addCoveredRange: { from: 1735000000, to: 1735000100 },
  });
  assert.ok(meta);
  assert.equal(meta.totalEvents, 1);

  assert.deepEqual(await db.getWarCache(war.key), war);
  assert.deepEqual(await db.getSavedReport(rep.id), rep);
  assert.deepEqual(await db.getScoringPreset(42), preset);
  assert.deepEqual(await db.getPayoutState(payout.key), payout);
});

test('armory ledger enforces opt-in consent and immediately stops writing on consent revocation (Review Focus #3)', async () => {
  const idb = createMockIndexedDB();
  const db = createLocalDb({
    indexedDB: idb.factory,
    localStorage: createMemoryStorage(),
    sessionStorage: createMemoryStorage(),
  });

  assert.equal(await db.putArmoryLedgerBatch(42, [sampleArmoryEvent()]), null);
  assert.equal(await db.getArmoryLedgerMeta(42), null);
  assert.deepEqual(await db.getArmoryLedgerEventsInRange(42, 0, 2000000000), []);
  assert.deepEqual(await db.listArmoryLedgerEvents(42), []);
  assert.equal(await db.clearArmoryLedger(42), false);
  assert.equal(idb.getStats().openCalls, 0);

  await db.setStorageConsent(true);
  const firstMeta = await db.putArmoryLedgerBatch(42, [sampleArmoryEvent({ id: 'e1', timestamp: 1000 })], {
    addCoveredRange: { from: 900, to: 1100 },
  });
  assert.ok(firstMeta);
  assert.equal(firstMeta.totalEvents, 1);

  await db.setStorageConsent(false);
  const opensAfterRevoke = idb.getStats().openCalls;
  assert.equal(
    await db.putArmoryLedgerBatch(42, [sampleArmoryEvent({ id: 'e2', timestamp: 1200 })]),
    null,
  );
  assert.equal(await db.getArmoryLedgerMeta(42), null);
  assert.deepEqual(await db.getArmoryLedgerEventsInRange(42, 0, 2000), []);
  assert.deepEqual(await db.listArmoryLedgerEvents(42), []);
  assert.equal(await db.clearArmoryLedger(42), false);
  assert.equal(idb.getStats().openCalls, opensAfterRevoke);

  // Mid-open consent revocation aborts cleanly without writing.
  const delayedIdb = createMockIndexedDB({ delayOpen: true });
  const delayedDb = createLocalDb({
    indexedDB: delayedIdb.factory,
    localStorage: createMemoryStorage(),
    sessionStorage: createMemoryStorage(),
  });
  await delayedDb.setStorageConsent(true);
  const pendingWrite = delayedDb.putArmoryLedgerBatch(42, [sampleArmoryEvent({ id: 'mid-revoke', timestamp: 2000 })]);
  await delayedDb.setStorageConsent(false);
  delayedIdb.flushPendingOpens();
  assert.equal(await pendingWrite, null);

  // Re-enabling consent confirms the revoked write never landed.
  await delayedDb.setStorageConsent(true);
  const verifyPending = delayedDb.listArmoryLedgerEvents(42);
  delayedIdb.flushPendingOpens();
  assert.deepEqual(await verifyPending, []);
});

test('putArmoryLedgerBatch deduplicates by factionId:id, maintains exact totalEvents, merges ranges, and preserves fullHistoryComplete', async () => {
  const idb = createMockIndexedDB();
  const db = createLocalDb({
    indexedDB: idb.factory,
    localStorage: createMemoryStorage(),
    sessionStorage: createMemoryStorage(),
  });
  await db.setStorageConsent(true);

  const e1 = sampleArmoryEvent({ id: 'evt-1', timestamp: 1000, quantity: 1 });
  const e2 = sampleArmoryEvent({ id: 'evt-2', timestamp: 1200, quantity: 2 });
  const e2Updated = sampleArmoryEvent({ id: 'evt-2', timestamp: 1200, quantity: 3 });
  const e3 = sampleArmoryEvent({ id: 'evt-3', timestamp: 1500, quantity: 4 });
  const otherFactionEvent = sampleArmoryEvent({ id: 'evt-1', timestamp: 900, quantity: 9 });

  const meta1 = await db.putArmoryLedgerBatch(42, [e1, e2, e2Updated], {
    addCoveredRange: { from: 1000, to: 1200 },
  });
  assert.ok(meta1);
  assert.equal(meta1.factionId, 42);
  assert.equal(meta1.oldestSyncedTs, 1000);
  assert.equal(meta1.newestSyncedTs, 1200);
  assert.equal(meta1.fullHistoryComplete, false);
  assert.deepEqual(meta1.coveredRanges, [{ from: 1000, to: 1200 }]);
  assert.equal(meta1.totalEvents, 2);

  // Write to another faction with the same event id to verify isolation.
  const otherMeta = await db.putArmoryLedgerBatch(99, [otherFactionEvent], {
    addCoveredRange: { from: 800, to: 1000 },
  });
  assert.ok(otherMeta);
  assert.equal(otherMeta.totalEvents, 1);

  // Overlapping batch with duplicate evt-2 + new evt-3 + adjacent covered range + fullHistoryComplete: true.
  const meta2 = await db.putArmoryLedgerBatch(42, [e2Updated, e3], {
    oldestSyncedTs: 950,
    newestSyncedTs: 1600,
    addCoveredRange: { from: 1201, to: 1600 },
    fullHistoryComplete: true,
  });
  assert.ok(meta2);
  assert.equal(meta2.oldestSyncedTs, 950);
  assert.equal(meta2.newestSyncedTs, 1600);
  assert.equal(meta2.fullHistoryComplete, true);
  assert.deepEqual(meta2.coveredRanges, [{ from: 1000, to: 1600 }]);
  assert.equal(meta2.totalEvents, 3);

  // Subsequent batch omitting fullHistoryComplete preserves true; empty batch updates ranges.
  const meta3 = await db.putArmoryLedgerBatch(42, [], {
    coveredRanges: [{ from: 2000, to: 2500 }],
  });
  assert.ok(meta3);
  assert.equal(meta3.fullHistoryComplete, true);
  assert.deepEqual(meta3.coveredRanges, [
    { from: 1000, to: 1600 },
    { from: 2000, to: 2500 },
  ]);
  assert.equal(meta3.totalEvents, 3);

  // Explicit reset of fullHistoryComplete works.
  const meta4 = await db.putArmoryLedgerBatch(42, [], { fullHistoryComplete: false });
  assert.ok(meta4);
  assert.equal(meta4.fullHistoryComplete, false);

  const fetchedMeta: ArmoryLedgerMeta | null = await db.getArmoryLedgerMeta(42);
  assert.deepEqual(fetchedMeta, meta4);
  assert.deepEqual(await db.listArmoryLedgerEvents(42), [e1, e2Updated, e3]);
  assert.deepEqual(await db.listArmoryLedgerEvents(99), [otherFactionEvent]);
});

test('getArmoryLedgerEventsInRange sorts chronologically, uses by_faction_ts with IDBKeyRange when present, and falls back safely on minimal IDB', async () => {
  const eB = sampleArmoryEvent({ id: 'b', timestamp: 2000 });
  const eA = sampleArmoryEvent({ id: 'a', timestamp: 2000 });
  const eEarly = sampleArmoryEvent({ id: 'early', timestamp: 1000 });
  const eLate = sampleArmoryEvent({ id: 'late', timestamp: 3000 });
  const eOther = sampleArmoryEvent({ id: 'other', timestamp: 2000 });

  // 1) With IDBKeyRange.bound present, uses by_faction_ts index directly.
  const originalKeyRange = (globalThis as Record<string, unknown>).IDBKeyRange;
  (globalThis as Record<string, unknown>).IDBKeyRange = {
    bound(lower: unknown, upper: unknown, lowerOpen = false, upperOpen = false) {
      return { lower, upper, lowerOpen, upperOpen };
    },
  };
  try {
    const idb = createMockIndexedDB();
    const db = createLocalDb({
      indexedDB: idb.factory,
      localStorage: createMemoryStorage(),
      sessionStorage: createMemoryStorage(),
    });
    await db.setStorageConsent(true);
    await db.putArmoryLedgerBatch(42, [eLate, eB, eEarly, eA]);
    await db.putArmoryLedgerBatch(77, [eOther]);

    const inRange = await db.getArmoryLedgerEventsInRange(42, 1500, 2500);
    assert.deepEqual(inRange, [eA, eB]);
    assert.ok(
      idb.getStats().indexQueries.some(q => q.storeName === STORE_NAMES.armoryLedgerEvents && q.indexName === 'by_faction_ts'),
    );

    // Clear only faction 42; faction 77 stays intact.
    assert.equal(await db.clearArmoryLedger(42), true);
    assert.equal(await db.getArmoryLedgerMeta(42), null);
    assert.deepEqual(await db.listArmoryLedgerEvents(42), []);
    assert.deepEqual(await db.listArmoryLedgerEvents(77), [eOther]);
  } finally {
    if (originalKeyRange === undefined) {
      delete (globalThis as Record<string, unknown>).IDBKeyRange;
    } else {
      (globalThis as Record<string, unknown>).IDBKeyRange = originalKeyRange;
    }
  }

  // 2) Minimal fake IDB without indexes still returns accurate counts, range results, and clear behavior.
  const minimalIdb = createMockIndexedDB({ supportIndexes: false });
  const minimalDb = createLocalDb({
    indexedDB: minimalIdb.factory,
    localStorage: createMemoryStorage(),
    sessionStorage: createMemoryStorage(),
  });
  await minimalDb.setStorageConsent(true);
  const meta = await minimalDb.putArmoryLedgerBatch(42, [eLate, eB, eEarly, eA]);
  assert.ok(meta);
  assert.equal(meta.totalEvents, 4);
  assert.deepEqual(await minimalDb.getArmoryLedgerEventsInRange(42, 1000, 2000), [eEarly, eA, eB]);
  assert.equal(await minimalDb.clearArmoryLedger(42), true);
  assert.deepEqual(await minimalDb.listArmoryLedgerEvents(42), []);
});

test('clearAllLocalData wipes armory ledger stores and explicitly removes torn-pages:armory-ledger-config', async () => {
  const idb = createMockIndexedDB();
  const backingMap = new Map<string, string>([
    [ARMORY_LEDGER_CONFIG_STORAGE_KEY, JSON.stringify({ armoryTrackingEnabled: true, xanaxLookbackHours: 48 })],
    ['unrelated:keep', 'yes'],
  ]);
  // Storage without length/key enumeration to prove ARMORY_LEDGER_CONFIG_STORAGE_KEY is explicitly removed.
  const nonEnumerableStorage: StorageLike = {
    getItem: key => backingMap.get(key) ?? null,
    setItem: (key, val) => { backingMap.set(key, val); },
    removeItem: key => { backingMap.delete(key); },
  };

  const db = createLocalDb({
    indexedDB: idb.factory,
    localStorage: nonEnumerableStorage,
    sessionStorage: createMemoryStorage(),
  });
  await db.setStorageConsent(true);
  await db.putArmoryLedgerBatch(42, [sampleArmoryEvent()]);
  assert.equal((await db.listArmoryLedgerEvents(42)).length, 1);

  await db.clearAllLocalData();

  assert.equal(backingMap.has(ARMORY_LEDGER_CONFIG_STORAGE_KEY), false);
  assert.equal(backingMap.get('unrelated:keep'), 'yes');
  assert.equal(idb.getStats().deleteCalls, 1);
  assert.deepEqual(idb.getStats().dbNames, []);

  // Re-enabling after clearAllLocalData starts with an empty armory ledger.
  await db.setStorageConsent(true);
  assert.equal(await db.getArmoryLedgerMeta(42), null);
  assert.deepEqual(await db.listArmoryLedgerEvents(42), []);
});
