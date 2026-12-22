import type { StorageLike } from './local-db';

export const API_KEY_STORAGE_KEY = 'torn-pages:api-key';
export const LOGGED_IN_SESSION_STORAGE_KEY = 'torn-pages:logged-in-session';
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

export interface StoredLoginSession {
  userId: number;
  userName: string;
  factionId: number;
  factionName: string;
  connectedAt: number;
}

export interface LoginSessionInput {
  userId: number;
  userName: string;
  factionId: number;
  factionName: string;
  connectedAt?: number;
}

export interface StoredLoginSessionResult {
  session: StoredLoginSession | null;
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

function safeReadKey(storage: StorageLike | null, key: string): string | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

function safeWriteKey(storage: StorageLike | null, key: string, value: string): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function safeDeleteKey(storage: StorageLike | null, key: string): void {
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

function normalizeLoginSession(value: unknown): StoredLoginSession | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const rec = value as Record<string, unknown>;
  const userId = rec.userId;
  const userName = typeof rec.userName === 'string' ? rec.userName.trim() : '';
  const factionId = rec.factionId;
  const factionName = typeof rec.factionName === 'string' ? rec.factionName.trim() : '';
  const rawConnectedAt = rec.connectedAt;
  const connectedAt =
    typeof rawConnectedAt === 'number' && Number.isFinite(rawConnectedAt) && rawConnectedAt > 0
      ? rawConnectedAt
      : Date.now();

  if (
    typeof userId !== 'number' ||
    !Number.isSafeInteger(userId) ||
    userId <= 0 ||
    !userName ||
    typeof factionId !== 'number' ||
    !Number.isSafeInteger(factionId) ||
    factionId <= 0 ||
    !factionName
  ) {
    return null;
  }

  return {
    userId,
    userName,
    factionId,
    factionName,
    connectedAt,
  };
}

function readSessionFromStorage(storage: StorageLike | null): StoredLoginSession | null {
  const raw = safeReadKey(storage, LOGGED_IN_SESSION_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return normalizeLoginSession(parsed);
  } catch {
    return null;
  }
}

/**
 * Loads a previously stored Torn API key from sessionStorage (default) or localStorage
 * (only when the user explicitly opted into remembering the key on this device).
 * Completely independent from IndexedDB storage consent.
 */
export function loadStoredApiKey(env?: ApiKeyStorageEnv): StoredApiKeyResult {
  const { sessionStorage, localStorage } = resolveStorages(env);

  const sessionKey = safeReadKey(sessionStorage, API_KEY_STORAGE_KEY);
  if (sessionKey) {
    return { apiKey: sessionKey, mode: 'session' };
  }

  const deviceKey = safeReadKey(localStorage, API_KEY_STORAGE_KEY);
  if (deviceKey) {
    return { apiKey: deviceKey, mode: 'device' };
  }

  return { apiKey: null, mode: null };
}

/**
 * Persists lightweight non-secret logged-in session identity (`userId`, `userName`,
 * `factionId`, `factionName`, `connectedAt`) in the same persistence store as the
 * active API key (`sessionStorage` by default, or `localStorage` when remembered on device).
 * Never stores the API key itself.
 */
export function saveLoggedInSession(
  session: LoginSessionInput,
  rememberOnDevice: boolean,
  env?: ApiKeyStorageEnv,
): StoredLoginSessionResult {
  const normalized = normalizeLoginSession(session);
  if (!normalized) {
    clearLoggedInSession(env);
    return { session: null, mode: null };
  }

  const { sessionStorage, localStorage } = resolveStorages(env);
  const serialized = JSON.stringify(normalized);
  if (rememberOnDevice) {
    safeDeleteKey(sessionStorage, LOGGED_IN_SESSION_STORAGE_KEY);
    const saved = safeWriteKey(localStorage, LOGGED_IN_SESSION_STORAGE_KEY, serialized);
    return { session: normalized, mode: saved ? 'device' : null };
  }

  safeDeleteKey(localStorage, LOGGED_IN_SESSION_STORAGE_KEY);
  const saved = safeWriteKey(sessionStorage, LOGGED_IN_SESSION_STORAGE_KEY, serialized);
  return { session: normalized, mode: saved ? 'session' : null };
}

/**
 * Loads the persisted logged-in session identity bound to the active stored API key's
 * persistence mode. Always returns `{ session: null, mode: null }` when no API key is stored.
 */
export function loadLoggedInSession(env?: ApiKeyStorageEnv): StoredLoginSessionResult {
  const storedKey = loadStoredApiKey(env);
  if (!storedKey.apiKey || !storedKey.mode) {
    return { session: null, mode: null };
  }

  const { sessionStorage, localStorage } = resolveStorages(env);
  const targetStorage = storedKey.mode === 'device' ? localStorage : sessionStorage;
  const session = readSessionFromStorage(targetStorage);
  if (!session) {
    return { session: null, mode: null };
  }

  return { session, mode: storedKey.mode };
}

/**
 * Clears any persisted logged-in session metadata from both sessionStorage and localStorage
 * without deleting the stored API key itself.
 */
export function clearLoggedInSession(env?: ApiKeyStorageEnv): void {
  const { sessionStorage, localStorage } = resolveStorages(env);
  safeDeleteKey(sessionStorage, LOGGED_IN_SESSION_STORAGE_KEY);
  safeDeleteKey(localStorage, LOGGED_IN_SESSION_STORAGE_KEY);
}

/**
 * Persists a Torn API key to either sessionStorage (default, cleared on tab close)
 * or localStorage (when rememberOnDevice is explicitly true), removing any copy
 * from the other store so only one copy exists. Also migrates an active logged-in
 * session when switching modes for the same key, or clears stale session metadata
 * when switching to a different key. Never writes to IndexedDB or URLs.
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

  const previousStored = loadStoredApiKey(env);
  const previousSession =
    previousStored.apiKey === trimmed ? loadLoggedInSession(env).session : null;

  const { sessionStorage, localStorage, eventTarget } = resolveStorages(env);
  let result: StoredApiKeyResult;
  if (rememberOnDevice) {
    safeDeleteKey(sessionStorage, API_KEY_STORAGE_KEY);
    safeDeleteKey(sessionStorage, LOGGED_IN_SESSION_STORAGE_KEY);
    const saved = safeWriteKey(localStorage, API_KEY_STORAGE_KEY, trimmed);
    if (previousSession && saved) {
      safeWriteKey(localStorage, LOGGED_IN_SESSION_STORAGE_KEY, JSON.stringify(previousSession));
    } else if (!previousSession) {
      safeDeleteKey(localStorage, LOGGED_IN_SESSION_STORAGE_KEY);
    }
    result = { apiKey: trimmed, mode: saved ? 'device' : null };
  } else {
    safeDeleteKey(localStorage, API_KEY_STORAGE_KEY);
    safeDeleteKey(localStorage, LOGGED_IN_SESSION_STORAGE_KEY);
    const saved = safeWriteKey(sessionStorage, API_KEY_STORAGE_KEY, trimmed);
    if (previousSession && saved) {
      safeWriteKey(sessionStorage, LOGGED_IN_SESSION_STORAGE_KEY, JSON.stringify(previousSession));
    } else if (!previousSession) {
      safeDeleteKey(sessionStorage, LOGGED_IN_SESSION_STORAGE_KEY);
    }
    result = { apiKey: trimmed, mode: saved ? 'session' : null };
  }

  dispatchApiKeyChange(eventTarget, result);
  return result;
}

/**
 * Immediately clears the Torn API key and any persisted login session metadata
 * from both sessionStorage and localStorage, notifying cross-route listeners via
 * `torn-pages:api-key-change`.
 */
export function forgetApiKey(env?: ApiKeyStorageEnv): void {
  const { sessionStorage, localStorage, eventTarget } = resolveStorages(env);
  safeDeleteKey(sessionStorage, API_KEY_STORAGE_KEY);
  safeDeleteKey(localStorage, API_KEY_STORAGE_KEY);
  safeDeleteKey(sessionStorage, LOGGED_IN_SESSION_STORAGE_KEY);
  safeDeleteKey(localStorage, LOGGED_IN_SESSION_STORAGE_KEY);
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
