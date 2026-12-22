import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARMORY_LEDGER_CONFIG_CHANGE_EVENT,
  ARMORY_LEDGER_CONFIG_STORAGE_KEY,
  DEFAULT_ARMORY_LEDGER_CONFIG,
  DEFAULT_XANAX_LOOKBACK_HOURS,
  MAX_XANAX_LOOKBACK_HOURS,
  MIN_XANAX_LOOKBACK_HOURS,
  clearArmoryLedgerConfig,
  loadArmoryLedgerConfig,
  normalizeArmoryLedgerConfig,
  saveArmoryLedgerConfig,
  subscribeArmoryLedgerConfig,
  type ArmoryLedgerConfig,
  type ArmoryLedgerConfigEnv,
} from '../../src/lib/armory-ledger-config';
import {
  TORN_MINIMAL_API_SELECTIONS,
  TORN_SCOPED_API_KEY_URL,
  buildTornScopedApiKeyUrl,
} from '../../src/lib/torn-api-helper';
import { TORN_ARMORY_KEY_CREATE_URL } from '../../src/components/armory/ArmoryManagerApp';
import type { StorageLike } from '../../src/lib/local-db';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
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
  };
}

test('defaults armoryTrackingEnabled to false and xanaxLookbackHours to 72 with safe clamping', () => {
  assert.equal(ARMORY_LEDGER_CONFIG_STORAGE_KEY, 'torn-pages:armory-ledger-config');
  assert.equal(ARMORY_LEDGER_CONFIG_CHANGE_EVENT, 'torn-pages:armory-config-change');
  assert.equal(DEFAULT_XANAX_LOOKBACK_HOURS, 72);
  assert.equal(MIN_XANAX_LOOKBACK_HOURS, 0);
  assert.equal(MAX_XANAX_LOOKBACK_HOURS, 168);
  assert.deepEqual(DEFAULT_ARMORY_LEDGER_CONFIG, {
    armoryTrackingEnabled: false,
    xanaxLookbackHours: 72,
  });

  assert.deepEqual(normalizeArmoryLedgerConfig(), DEFAULT_ARMORY_LEDGER_CONFIG);
  assert.deepEqual(normalizeArmoryLedgerConfig(null), DEFAULT_ARMORY_LEDGER_CONFIG);
  assert.deepEqual(normalizeArmoryLedgerConfig({}), DEFAULT_ARMORY_LEDGER_CONFIG);

  assert.deepEqual(normalizeArmoryLedgerConfig({ xanaxLookbackHours: -5 }), {
    armoryTrackingEnabled: false,
    xanaxLookbackHours: 0,
  });
  const roundedNegativeZero = normalizeArmoryLedgerConfig({ xanaxLookbackHours: -0.1 });
  assert.equal(Object.is(roundedNegativeZero.xanaxLookbackHours, 0), true);

  assert.deepEqual(normalizeArmoryLedgerConfig({ xanaxLookbackHours: 24.6 }), {
    armoryTrackingEnabled: false,
    xanaxLookbackHours: 25,
  });
  assert.deepEqual(normalizeArmoryLedgerConfig({ xanaxLookbackHours: 9999 }), {
    armoryTrackingEnabled: false,
    xanaxLookbackHours: 168,
  });
  assert.deepEqual(normalizeArmoryLedgerConfig({ xanaxLookbackHours: Number.NaN }), {
    armoryTrackingEnabled: false,
    xanaxLookbackHours: 72,
  });
  assert.deepEqual(normalizeArmoryLedgerConfig({ xanaxLookbackHours: Number.POSITIVE_INFINITY }), {
    armoryTrackingEnabled: false,
    xanaxLookbackHours: 72,
  });
  assert.deepEqual(normalizeArmoryLedgerConfig({ xanaxLookbackHours: Number.NEGATIVE_INFINITY }), {
    armoryTrackingEnabled: false,
    xanaxLookbackHours: 72,
  });
  assert.deepEqual(
    normalizeArmoryLedgerConfig({
      armoryTrackingEnabled: 1 as unknown as boolean,
      xanaxLookbackHours: 48,
    }),
    { armoryTrackingEnabled: true, xanaxLookbackHours: 48 },
  );
});

test('load/save/clear handle throwing storage and null storage safely (Review Focus #1)', () => {
  const brokenStorage: StorageLike = {
    getItem: () => {
      throw new Error('SecurityError: blocked');
    },
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
    removeItem: () => {
      throw new Error('SecurityError: blocked');
    },
  };
  const eventTarget = new EventTarget();
  const observed: ArmoryLedgerConfig[] = [];
  const unsub = subscribeArmoryLedgerConfig(
    (cfg) => observed.push(cfg),
    { localStorage: brokenStorage, eventTarget },
  );

  assert.deepEqual(
    loadArmoryLedgerConfig({ localStorage: brokenStorage }),
    DEFAULT_ARMORY_LEDGER_CONFIG,
  );
  assert.deepEqual(
    loadArmoryLedgerConfig({ localStorage: null }),
    DEFAULT_ARMORY_LEDGER_CONFIG,
  );
  assert.deepEqual(
    saveArmoryLedgerConfig(
      { armoryTrackingEnabled: true, xanaxLookbackHours: 48 },
      { localStorage: brokenStorage, eventTarget },
    ),
    { armoryTrackingEnabled: true, xanaxLookbackHours: 48 },
  );
  assert.deepEqual(
    clearArmoryLedgerConfig({ localStorage: brokenStorage, eventTarget }),
    DEFAULT_ARMORY_LEDGER_CONFIG,
  );
  assert.deepEqual(observed, [
    { armoryTrackingEnabled: true, xanaxLookbackHours: 48 },
    DEFAULT_ARMORY_LEDGER_CONFIG,
  ]);
  unsub();
});

test('load handles malformed JSON and non-object JSON safely (Review Focus #1)', () => {
  for (const raw of ['{not-json', '', 'null', '42', 'true', '[1,2,3]', '"string"']) {
    const mem = createMemoryStorage({ [ARMORY_LEDGER_CONFIG_STORAGE_KEY]: raw });
    assert.deepEqual(
      loadArmoryLedgerConfig({ localStorage: mem }),
      DEFAULT_ARMORY_LEDGER_CONFIG,
      `expected default config for raw value ${JSON.stringify(raw)}`,
    );
  }

  const badFields = createMemoryStorage({
    [ARMORY_LEDGER_CONFIG_STORAGE_KEY]: JSON.stringify({
      armoryTrackingEnabled: true,
      xanaxLookbackHours: 'not-a-number',
    }),
  });
  assert.deepEqual(loadArmoryLedgerConfig({ localStorage: badFields }), {
    armoryTrackingEnabled: true,
    xanaxLookbackHours: 72,
  });
});

test('save merges partial updates, normalizes persisted JSON, and clear removes stored key', () => {
  const localStorage = createMemoryStorage();
  const env: ArmoryLedgerConfigEnv = { localStorage, eventTarget: null };

  assert.deepEqual(loadArmoryLedgerConfig(env), DEFAULT_ARMORY_LEDGER_CONFIG);

  const first = saveArmoryLedgerConfig({ armoryTrackingEnabled: true }, env);
  assert.deepEqual(first, { armoryTrackingEnabled: true, xanaxLookbackHours: 72 });
  assert.deepEqual(loadArmoryLedgerConfig(env), first);

  const second = saveArmoryLedgerConfig({ xanaxLookbackHours: 24 }, env);
  assert.deepEqual(second, { armoryTrackingEnabled: true, xanaxLookbackHours: 24 });
  assert.deepEqual(loadArmoryLedgerConfig(env), second);

  const clamped = saveArmoryLedgerConfig({ xanaxLookbackHours: 9999 }, env);
  assert.deepEqual(clamped, { armoryTrackingEnabled: true, xanaxLookbackHours: 168 });
  assert.deepEqual(
    JSON.parse(localStorage.getItem(ARMORY_LEDGER_CONFIG_STORAGE_KEY) ?? '{}'),
    { armoryTrackingEnabled: true, xanaxLookbackHours: 168 },
  );

  const cleared = clearArmoryLedgerConfig(env);
  assert.deepEqual(cleared, DEFAULT_ARMORY_LEDGER_CONFIG);
  assert.equal(localStorage.getItem(ARMORY_LEDGER_CONFIG_STORAGE_KEY), null);
  assert.deepEqual(loadArmoryLedgerConfig(env), DEFAULT_ARMORY_LEDGER_CONFIG);
});

test('subscribeArmoryLedgerConfig listens to custom change events and cross-tab storage events', () => {
  const localStorage = createMemoryStorage();
  const eventTarget = new EventTarget();
  const env: ArmoryLedgerConfigEnv = { localStorage, eventTarget };

  const observed: ArmoryLedgerConfig[] = [];
  let rawEventName = '';
  eventTarget.addEventListener(ARMORY_LEDGER_CONFIG_CHANGE_EVENT, (ev) => {
    rawEventName = ev.type;
  });

  const unsub = subscribeArmoryLedgerConfig((cfg) => observed.push(cfg), env);

  saveArmoryLedgerConfig({ armoryTrackingEnabled: true, xanaxLookbackHours: 24 }, env);
  assert.equal(rawEventName, ARMORY_LEDGER_CONFIG_CHANGE_EVENT);

  clearArmoryLedgerConfig(env);

  // Cross-tab storage event for the armory config key
  localStorage.setItem(
    ARMORY_LEDGER_CONFIG_STORAGE_KEY,
    JSON.stringify({ armoryTrackingEnabled: true, xanaxLookbackHours: 96 }),
  );
  const matchingStorageEvt = new Event('storage') as Event & { key?: string | null };
  matchingStorageEvt.key = ARMORY_LEDGER_CONFIG_STORAGE_KEY;
  eventTarget.dispatchEvent(matchingStorageEvt);

  // Unrelated storage key should be ignored
  const unrelatedStorageEvt = new Event('storage') as Event & { key?: string | null };
  unrelatedStorageEvt.key = 'torn-pages:other-key';
  eventTarget.dispatchEvent(unrelatedStorageEvt);

  // localStorage.clear() in another tab dispatches key === null
  localStorage.removeItem(ARMORY_LEDGER_CONFIG_STORAGE_KEY);
  const clearAllStorageEvt = new Event('storage') as Event & { key?: string | null };
  clearAllStorageEvt.key = null;
  eventTarget.dispatchEvent(clearAllStorageEvt);

  unsub();

  // After unsubscribe, no further notifications
  saveArmoryLedgerConfig({ armoryTrackingEnabled: true, xanaxLookbackHours: 12 }, env);

  assert.deepEqual(observed, [
    { armoryTrackingEnabled: true, xanaxLookbackHours: 24 },
    DEFAULT_ARMORY_LEDGER_CONFIG,
    { armoryTrackingEnabled: true, xanaxLookbackHours: 96 },
    DEFAULT_ARMORY_LEDGER_CONFIG,
  ]);

  // No-op unsubscribe when eventTarget is null
  const noopUnsub = subscribeArmoryLedgerConfig(() => {}, { localStorage, eventTarget: null });
  assert.doesNotThrow(() => noopUnsub());
});

test('scoped Torn API key URLs include armorynews permission', () => {
  assert.equal(TORN_MINIMAL_API_SELECTIONS.faction.includes('armorynews'), true);

  const url = buildTornScopedApiKeyUrl();
  assert.equal(url, TORN_SCOPED_API_KEY_URL);
  assert.match(url, /faction=[^&]*armorynews/);

  assert.match(TORN_ARMORY_KEY_CREATE_URL, /faction=[^&]*armorynews/);
});
