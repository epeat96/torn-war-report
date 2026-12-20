import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  DB_NAME,
  DB_VERSION,
  STORAGE_CONSENT_KEY,
  buildWarCacheKey,
  createLocalDb,
  type CachedWarData,
  type SavedPayoutState,
  type SavedReportRecord,
  type StorageLike,
} from '../src/lib/local-db';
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

interface MockStore {
  keyPath: string;
  rows: Map<unknown, unknown>;
}

function createMockIndexedDB() {
  const databases = new Map<string, { version: number; stores: Map<string, MockStore> }>();
  let openCalls = 0;
  let deleteCalls = 0;
  let closeCalls = 0;
  let lastOpenedName: string | null = null;
  let lastOpenedVersion: number | null = null;
  let lastDeletedName: string | null = null;

  function makeRequest<T>(executor: () => T) {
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
      }
    });
    return req;
  }

  const factory = {
    open(name: string, version = 1) {
      openCalls += 1;
      lastOpenedName = name;
      lastOpenedVersion = version;

      const req: Record<string, any> = {
        result: undefined,
        error: null,
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
      };

      queueMicrotask(() => {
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
            const store: MockStore = { keyPath: opts?.keyPath ?? 'id', rows: new Map() };
            currentEntry.stores.set(storeName, store);
            return store;
          },
          close() {
            closeCalls += 1;
          },
          transaction(storeNames: string | string[]) {
            const names = Array.isArray(storeNames) ? storeNames : [storeNames];
            const tx: Record<string, any> = {
              error: null,
              oncomplete: null,
              onerror: null,
              onabort: null,
              objectStore(storeName: string) {
                if (!names.includes(storeName)) {
                  throw new Error(`Store ${storeName} not in transaction`);
                }
                const store = currentEntry.stores.get(storeName);
                if (!store) {
                  throw new Error(`Store ${storeName} does not exist`);
                }
                return {
                  get(key: unknown) {
                    return makeRequest(() => {
                      const val = store.rows.get(key);
                      return val === undefined ? undefined : structuredClone(val);
                    });
                  },
                  getAll() {
                    return makeRequest(() => [...store.rows.values()].map(v => structuredClone(v)));
                  },
                  put(value: Record<string, unknown>) {
                    return makeRequest(() => {
                      const key = value[store.keyPath];
                      store.rows.set(key, structuredClone(value));
                      return key;
                    });
                  },
                  delete(key: unknown) {
                    return makeRequest(() => {
                      store.rows.delete(key);
                      return undefined;
                    });
                  },
                };
              },
            };
            queueMicrotask(() => {
              queueMicrotask(() => {
                tx.oncomplete?.({ target: tx });
              });
            });
            return tx;
          },
        };

        req.result = db;
        if (needsUpgrade) {
          req.onupgradeneeded?.({ target: req });
        }
        req.onsuccess?.({ target: req });
      });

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
    getStats: () => ({
      openCalls,
      deleteCalls,
      closeCalls,
      lastOpenedName,
      lastOpenedVersion,
      lastDeletedName,
      dbNames: [...databases.keys()],
      storeKeyPaths: (name: string) =>
        Object.fromEntries([...(databases.get(name)?.stores.entries() ?? [])].map(([k, v]) => [k, v.keyPath])),
    }),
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
      tiers: [{ label: '1.0x', multiplier: 1, minDeviation: -0.25 }],
      maxMultiplier: 2,
      rankFloors: { Member: 0 },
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

test('setStorageConsent(true) persists flag, calls navigator.storage.persist best-effort, and creates all four stores', async () => {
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
    tiers: [{ label: '2.0x', multiplier: 2, minDeviation: 0.75 }],
    maxMultiplier: 2,
    rankFloors: { Officer: 0.5 },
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
  assert.equal(stats.lastOpenedName, DB_NAME);
  assert.equal(stats.lastOpenedVersion, DB_VERSION);
  assert.deepEqual(stats.storeKeyPaths(DB_NAME), {
    war_cache: 'key',
    reports: 'id',
    scoring_presets: 'factionId',
    payout_state: 'key',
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

test('PrivacyStorageControls renders opt-in storage, split API key controls, clear button, and offline JSON snapshot actions', () => {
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
    }),
  );

  assert.match(html, /Save wars, reports, and scoring rules in this browser/);
  assert.match(html, /Persisted/);
  assert.match(html, /Remember API key on this device/);
  assert.match(html, /shared/i);
  assert.match(html, /Forget API Key/);
  assert.match(html, /Clear all local data/);
  assert.match(html, /Export JSON Snapshot/);
  assert.match(html, /Import JSON Snapshot/);
  assert.match(html, /accept="application\/json,\.json"/);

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

  assert.match(inMemoryHtml, /In-memory only/);
  assert.match(inMemoryHtml, /Remembered on device/);
  assert.match(inMemoryHtml, /disabled=""[^>]*>Export JSON Snapshot|Export JSON Snapshot/);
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
