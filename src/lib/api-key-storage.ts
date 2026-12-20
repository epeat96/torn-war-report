import type { StorageLike } from './local-db';

export const API_KEY_STORAGE_KEY = 'torn-pages:api-key';

export type ApiKeyPersistenceMode = 'session' | 'device';

export interface ApiKeyStorageEnv {
  sessionStorage?: StorageLike | null;
  localStorage?: StorageLike | null;
}

export interface StoredApiKeyResult {
  apiKey: string | null;
  mode: ApiKeyPersistenceMode | null;
}

function getDefaultStorage(kind: 'sessionStorage' | 'localStorage'): StorageLike | null {
  try {
    return typeof globalThis !== 'undefined' && kind in globalThis
      ? (globalThis[kind] ?? null)
      : null;
  } catch {
    return null;
  }
}

function resolveStorages(env?: ApiKeyStorageEnv): {
  sessionStorage: StorageLike | null;
  localStorage: StorageLike | null;
} {
  return {
    sessionStorage: env?.sessionStorage !== undefined ? env.sessionStorage : getDefaultStorage('sessionStorage'),
    localStorage: env?.localStorage !== undefined ? env.localStorage : getDefaultStorage('localStorage'),
  };
}

function safeRead(storage: StorageLike | null): string | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(API_KEY_STORAGE_KEY);
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

function safeWrite(storage: StorageLike | null, value: string): boolean {
  if (!storage) return false;
  try {
    storage.setItem(API_KEY_STORAGE_KEY, value);
    return true;
  } catch {
    return false;
  }
}

function safeDelete(storage: StorageLike | null): void {
  if (!storage) return;
  try {
    storage.removeItem(API_KEY_STORAGE_KEY);
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

/**
 * Loads a previously stored Torn API key from sessionStorage (default) or localStorage
 * (only when the user explicitly opted into remembering the key on this device).
 * Completely independent from IndexedDB storage consent.
 */
export function loadStoredApiKey(env?: ApiKeyStorageEnv): StoredApiKeyResult {
  const { sessionStorage, localStorage } = resolveStorages(env);

  const sessionKey = safeRead(sessionStorage);
  if (sessionKey) {
    return { apiKey: sessionKey, mode: 'session' };
  }

  const deviceKey = safeRead(localStorage);
  if (deviceKey) {
    return { apiKey: deviceKey, mode: 'device' };
  }

  return { apiKey: null, mode: null };
}

/**
 * Persists a Torn API key to either sessionStorage (default, cleared on tab close)
 * or localStorage (when rememberOnDevice is explicitly true), removing any copy
 * from the other store so only one copy exists. Never writes to IndexedDB or URLs.
 */
export function saveApiKey(
  key: string,
  rememberOnDevice: boolean,
  env?: ApiKeyStorageEnv,
): StoredApiKeyResult {
  const trimmed = key.trim();
  if (!trimmed) {
    forgetApiKey(env);
    return { apiKey: null, mode: null };
  }

  const { sessionStorage, localStorage } = resolveStorages(env);
  if (rememberOnDevice) {
    safeDelete(sessionStorage);
    const saved = safeWrite(localStorage, trimmed);
    return { apiKey: trimmed, mode: saved ? 'device' : null };
  }

  safeDelete(localStorage);
  const saved = safeWrite(sessionStorage, trimmed);
  return { apiKey: trimmed, mode: saved ? 'session' : null };
}

/**
 * Immediately clears the Torn API key from both sessionStorage and localStorage.
 */
export function forgetApiKey(env?: ApiKeyStorageEnv): void {
  const { sessionStorage, localStorage } = resolveStorages(env);
  safeDelete(sessionStorage);
  safeDelete(localStorage);
}
