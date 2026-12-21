import type { StorageLike } from './local-db';

export const API_KEY_STORAGE_KEY = 'torn-pages:api-key';
export const API_KEY_CHANGE_EVENT = 'torn-pages:api-key-change';

export type ApiKeyPersistenceMode = 'session' | 'device';
export type ApiKeyStatusLabel = 'No key saved' | 'Session only' | 'Remembered on device';

export interface ApiKeyEventTargetLike {
  dispatchEvent(event: Event): boolean;
  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void;
  removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void;
}

export interface ApiKeyStorageEnv {
  sessionStorage?: StorageLike | null;
  localStorage?: StorageLike | null;
  eventTarget?: ApiKeyEventTargetLike | null;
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

function getDefaultEventTarget(): ApiKeyEventTargetLike | null {
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      return window;
    }
    return null;
  } catch {
    return null;
  }
}

function resolveStorages(env?: ApiKeyStorageEnv): {
  sessionStorage: StorageLike | null;
  localStorage: StorageLike | null;
  eventTarget: ApiKeyEventTargetLike | null;
} {
  return {
    sessionStorage: env?.sessionStorage !== undefined ? env.sessionStorage : getDefaultStorage('sessionStorage'),
    localStorage: env?.localStorage !== undefined ? env.localStorage : getDefaultStorage('localStorage'),
    eventTarget: env?.eventTarget !== undefined ? env.eventTarget : getDefaultEventTarget(),
  };
}

function dispatchApiKeyChange(
  eventTarget: ApiKeyEventTargetLike | null,
  detail: StoredApiKeyResult,
): void {
  if (!eventTarget) return;
  try {
    if (typeof CustomEvent === 'function') {
      eventTarget.dispatchEvent(new CustomEvent<StoredApiKeyResult>(API_KEY_CHANGE_EVENT, { detail }));
    } else if (typeof Event === 'function') {
      const event = new Event(API_KEY_CHANGE_EVENT) as Event & { detail?: StoredApiKeyResult };
      event.detail = detail;
      eventTarget.dispatchEvent(event);
    }
  } catch {
    // Ignore event dispatch failures in restricted environments.
  }
}

/**
 * Returns an explicit, unambiguous storage status label for API key persistence.
 * Never returns ambiguous labels such as "Local Only".
 */
export function getApiKeyStatusLabel(
  state: Pick<StoredApiKeyResult, 'apiKey' | 'mode'> | ApiKeyPersistenceMode | null | undefined,
): ApiKeyStatusLabel {
  const mode = typeof state === 'string' ? state : state?.mode ?? null;
  if (mode === 'device') return 'Remembered on device';
  if (mode === 'session') return 'Session only';
  return 'No key saved';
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
 * Dispatches `torn-pages:api-key-change` so sibling routes/islands stay in sync.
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

  const { sessionStorage, localStorage, eventTarget } = resolveStorages(env);
  let result: StoredApiKeyResult;
  if (rememberOnDevice) {
    safeDelete(sessionStorage);
    const saved = safeWrite(localStorage, trimmed);
    result = { apiKey: trimmed, mode: saved ? 'device' : null };
  } else {
    safeDelete(localStorage);
    const saved = safeWrite(sessionStorage, trimmed);
    result = { apiKey: trimmed, mode: saved ? 'session' : null };
  }

  dispatchApiKeyChange(eventTarget, result);
  return result;
}

/**
 * Immediately clears the Torn API key from both sessionStorage and localStorage,
 * notifying cross-route listeners via `torn-pages:api-key-change`.
 */
export function forgetApiKey(env?: ApiKeyStorageEnv): void {
  const { sessionStorage, localStorage, eventTarget } = resolveStorages(env);
  safeDelete(sessionStorage);
  safeDelete(localStorage);
  dispatchApiKeyChange(eventTarget, { apiKey: null, mode: null });
}

/**
 * Subscribes to cross-route (`torn-pages:api-key-change`) and cross-tab (`storage`)
 * API key updates. Returns an unsubscribe function.
 */
export function subscribeApiKeyChange(
  listener: (state: StoredApiKeyResult) => void,
  env?: ApiKeyStorageEnv,
): () => void {
  const { eventTarget } = resolveStorages(env);
  if (!eventTarget) {
    return () => {};
  }

  const handleCustomChange = (event: Event) => {
    const customEvent = event as CustomEvent<StoredApiKeyResult>;
    if (customEvent.detail && 'apiKey' in customEvent.detail && 'mode' in customEvent.detail) {
      listener(customEvent.detail);
      return;
    }
    listener(loadStoredApiKey(env));
  };

  const handleStorageEvent = (event: Event) => {
    const storageEvent = event as StorageEvent;
    if (storageEvent.key === null || storageEvent.key === API_KEY_STORAGE_KEY) {
      listener(loadStoredApiKey(env));
    }
  };

  eventTarget.addEventListener(API_KEY_CHANGE_EVENT, handleCustomChange);
  eventTarget.addEventListener('storage', handleStorageEvent);

  return () => {
    eventTarget.removeEventListener(API_KEY_CHANGE_EVENT, handleCustomChange);
    eventTarget.removeEventListener('storage', handleStorageEvent);
  };
}
