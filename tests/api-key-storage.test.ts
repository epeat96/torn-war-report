import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  API_KEY_CHANGE_EVENT,
  API_KEY_STORAGE_KEY,
  forgetApiKey,
  getApiKeyStatusLabel,
  loadStoredApiKey,
  saveApiKey,
  subscribeApiKeyChange,
  type ApiKeyStorageEnv,
  type StoredApiKeyResult,
} from '../src/lib/api-key-storage';
import { STORAGE_CONSENT_KEY, type StorageLike } from '../src/lib/local-db';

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

test('loadStoredApiKey returns null mode when nothing is stored', () => {
  const env: ApiKeyStorageEnv = {
    sessionStorage: createMemoryStorage(),
    localStorage: createMemoryStorage(),
  };
  assert.deepEqual(loadStoredApiKey(env), { apiKey: null, mode: null });
});

test('saveApiKey defaults to sessionStorage only and leaves localStorage untouched', () => {
  const sessionStorage = createMemoryStorage();
  const localStorage = createMemoryStorage();
  const env: ApiKeyStorageEnv = { sessionStorage, localStorage };

  const saved = saveApiKey('  TORN_SESSION_KEY_123  ', false, env);
  assert.deepEqual(saved, { apiKey: 'TORN_SESSION_KEY_123', mode: 'session' });
  assert.equal(sessionStorage.getItem(API_KEY_STORAGE_KEY), 'TORN_SESSION_KEY_123');
  assert.equal(localStorage.getItem(API_KEY_STORAGE_KEY), null);
  assert.equal(localStorage.getItem(STORAGE_CONSENT_KEY), null);
  assert.deepEqual(loadStoredApiKey(env), { apiKey: 'TORN_SESSION_KEY_123', mode: 'session' });
});

test('saveApiKey with rememberOnDevice=true moves key to localStorage and removes session copy', () => {
  const sessionStorage = createMemoryStorage({ [API_KEY_STORAGE_KEY]: 'OLD_SESSION_KEY' });
  const localStorage = createMemoryStorage();
  const env: ApiKeyStorageEnv = { sessionStorage, localStorage };

  const saved = saveApiKey('DEVICE_KEY_456', true, env);
  assert.deepEqual(saved, { apiKey: 'DEVICE_KEY_456', mode: 'device' });
  assert.equal(localStorage.getItem(API_KEY_STORAGE_KEY), 'DEVICE_KEY_456');
  assert.equal(sessionStorage.getItem(API_KEY_STORAGE_KEY), null);
  assert.deepEqual(loadStoredApiKey(env), { apiKey: 'DEVICE_KEY_456', mode: 'device' });
});

test('switching from device mode back to session mode removes localStorage copy so only one copy exists', () => {
  const sessionStorage = createMemoryStorage();
  const localStorage = createMemoryStorage({ [API_KEY_STORAGE_KEY]: 'DEVICE_KEY_456' });
  const env: ApiKeyStorageEnv = { sessionStorage, localStorage };

  const saved = saveApiKey('SESSION_AGAIN_789', false, env);
  assert.deepEqual(saved, { apiKey: 'SESSION_AGAIN_789', mode: 'session' });
  assert.equal(sessionStorage.getItem(API_KEY_STORAGE_KEY), 'SESSION_AGAIN_789');
  assert.equal(localStorage.getItem(API_KEY_STORAGE_KEY), null);
  assert.deepEqual(loadStoredApiKey(env), { apiKey: 'SESSION_AGAIN_789', mode: 'session' });
});

test('forgetApiKey clears keys from both sessionStorage and localStorage without touching IndexedDB consent', () => {
  const sessionStorage = createMemoryStorage({ [API_KEY_STORAGE_KEY]: 'KEY_A' });
  const localStorage = createMemoryStorage({
    [API_KEY_STORAGE_KEY]: 'KEY_B',
    [STORAGE_CONSENT_KEY]: 'true',
  });
  const env: ApiKeyStorageEnv = { sessionStorage, localStorage };

  forgetApiKey(env);
  assert.equal(sessionStorage.getItem(API_KEY_STORAGE_KEY), null);
  assert.equal(localStorage.getItem(API_KEY_STORAGE_KEY), null);
  assert.equal(localStorage.getItem(STORAGE_CONSENT_KEY), 'true');
  assert.deepEqual(loadStoredApiKey(env), { apiKey: null, mode: null });
});

test('blank API key clears stored keys instead of saving whitespace', () => {
  const sessionStorage = createMemoryStorage({ [API_KEY_STORAGE_KEY]: 'KEY_A' });
  const localStorage = createMemoryStorage();
  const env: ApiKeyStorageEnv = { sessionStorage, localStorage };

  const saved = saveApiKey('   ', false, env);
  assert.deepEqual(saved, { apiKey: null, mode: null });
  assert.equal(sessionStorage.getItem(API_KEY_STORAGE_KEY), null);
});

test('storage SecurityError / unavailability is handled cleanly without throwing', () => {
  const throwingStorage: StorageLike = {
    getItem() {
      throw new Error('SecurityError');
    },
    setItem() {
      throw new Error('QuotaExceededError');
    },
    removeItem() {
      throw new Error('SecurityError');
    },
  };
  const env: ApiKeyStorageEnv = { sessionStorage: throwingStorage, localStorage: throwingStorage };

  assert.deepEqual(loadStoredApiKey(env), { apiKey: null, mode: null });
  assert.deepEqual(saveApiKey('MY_KEY', false, env), { apiKey: 'MY_KEY', mode: null });
  assert.doesNotThrow(() => forgetApiKey(env));
});

test('getApiKeyStatusLabel returns explicit unambiguous labels and never "Local Only"', () => {
  assert.equal(getApiKeyStatusLabel(null), 'No key saved');
  assert.equal(getApiKeyStatusLabel(undefined), 'No key saved');
  assert.equal(getApiKeyStatusLabel({ apiKey: null, mode: null }), 'No key saved');
  assert.equal(getApiKeyStatusLabel({ apiKey: 'MEM', mode: null }), 'No key saved');
  assert.equal(getApiKeyStatusLabel({ apiKey: 'SES', mode: 'session' }), 'Session only');
  assert.equal(getApiKeyStatusLabel('session'), 'Session only');
  assert.equal(getApiKeyStatusLabel({ apiKey: 'DEV', mode: 'device' }), 'Remembered on device');
  assert.equal(getApiKeyStatusLabel('device'), 'Remembered on device');
});

test('saveApiKey and forgetApiKey broadcast torn-pages:api-key-change across routes and subscribeApiKeyChange listens to custom and storage events', () => {
  const sessionStorage = createMemoryStorage();
  const localStorage = createMemoryStorage();
  const eventTarget = new EventTarget();
  const env: ApiKeyStorageEnv = { sessionStorage, localStorage, eventTarget };

  const observed: StoredApiKeyResult[] = [];
  let rawEventName = '';
  eventTarget.addEventListener(API_KEY_CHANGE_EVENT, (ev) => {
    rawEventName = ev.type;
  });

  const unsubscribe = subscribeApiKeyChange((state) => {
    observed.push(state);
  }, env);

  saveApiKey('CROSS_ROUTE_KEY', false, env);
  assert.equal(rawEventName, 'torn-pages:api-key-change');
  saveApiKey('CROSS_ROUTE_KEY', true, env);
  forgetApiKey(env);

  // Cross-tab storage event for the API key triggers listener
  localStorage.setItem(API_KEY_STORAGE_KEY, 'OTHER_TAB_KEY');
  const storageEvt = new Event('storage') as Event & { key?: string | null };
  storageEvt.key = API_KEY_STORAGE_KEY;
  eventTarget.dispatchEvent(storageEvt);

  // Unrelated storage key does not trigger listener
  const unrelatedEvt = new Event('storage') as Event & { key?: string | null };
  unrelatedEvt.key = 'other-app:key';
  eventTarget.dispatchEvent(unrelatedEvt);

  unsubscribe();
  saveApiKey('AFTER_UNSUB', false, env);

  assert.deepEqual(observed, [
    { apiKey: 'CROSS_ROUTE_KEY', mode: 'session' },
    { apiKey: 'CROSS_ROUTE_KEY', mode: 'device' },
    { apiKey: null, mode: null },
    { apiKey: 'OTHER_TAB_KEY', mode: 'device' },
  ]);
});
