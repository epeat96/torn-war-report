import type { ApiKeyEventTargetLike } from './api-key-storage';
import type { StorageLike } from './local-db';

export const ARMORY_LEDGER_CONFIG_STORAGE_KEY = 'torn-pages:armory-ledger-config';
export const ARMORY_LEDGER_CONFIG_CHANGE_EVENT = 'torn-pages:armory-config-change';

export const DEFAULT_XANAX_LOOKBACK_HOURS = 72;
export const MIN_XANAX_LOOKBACK_HOURS = 0;
export const MAX_XANAX_LOOKBACK_HOURS = 168;

export interface ArmoryLedgerConfig {
  armoryTrackingEnabled: boolean;
  xanaxLookbackHours: number;
}

export interface ArmoryLedgerConfigEnv {
  localStorage?: StorageLike | null;
  eventTarget?: ApiKeyEventTargetLike | null;
}

export const DEFAULT_ARMORY_LEDGER_CONFIG: Readonly<ArmoryLedgerConfig> = Object.freeze({
  armoryTrackingEnabled: false,
  xanaxLookbackHours: DEFAULT_XANAX_LOOKBACK_HOURS,
});

function getDefaultLocalStorage(): StorageLike | null {
  try {
    return typeof globalThis !== 'undefined' && 'localStorage' in globalThis
      ? (globalThis.localStorage ?? null)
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

function resolveEnv(env?: ArmoryLedgerConfigEnv): {
  localStorage: StorageLike | null;
  eventTarget: ApiKeyEventTargetLike | null;
} {
  return {
    localStorage: env?.localStorage !== undefined ? env.localStorage : getDefaultLocalStorage(),
    eventTarget: env?.eventTarget !== undefined ? env.eventTarget : getDefaultEventTarget(),
  };
}

function dispatchArmoryConfigChange(
  eventTarget: ApiKeyEventTargetLike | null,
  detail: ArmoryLedgerConfig,
): void {
  if (!eventTarget) return;
  try {
    if (typeof CustomEvent === 'function') {
      eventTarget.dispatchEvent(
        new CustomEvent<ArmoryLedgerConfig>(ARMORY_LEDGER_CONFIG_CHANGE_EVENT, { detail }),
      );
    } else if (typeof Event === 'function') {
      const event = new Event(ARMORY_LEDGER_CONFIG_CHANGE_EVENT) as Event & {
        detail?: ArmoryLedgerConfig;
      };
      event.detail = detail;
      eventTarget.dispatchEvent(event);
    }
  } catch {
    // Ignore event dispatch failures in restricted environments.
  }
}

function safeReadRaw(storage: StorageLike | null): string | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(ARMORY_LEDGER_CONFIG_STORAGE_KEY);
    return typeof raw === 'string' && raw.length > 0 ? raw : null;
  } catch {
    return null;
  }
}

function safeWriteRaw(storage: StorageLike | null, value: string): boolean {
  if (!storage) return false;
  try {
    storage.setItem(ARMORY_LEDGER_CONFIG_STORAGE_KEY, value);
    return true;
  } catch {
    return false;
  }
}

function safeDelete(storage: StorageLike | null): void {
  if (!storage) return;
  try {
    storage.removeItem(ARMORY_LEDGER_CONFIG_STORAGE_KEY);
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

/**
 * Normalizes a partial armory ledger config into a safe, bounded config object.
 * Clamps `Math.round(xanaxLookbackHours)` to `[0, 168]` (defaulting non-finite values to `72`)
 * and coerces `armoryTrackingEnabled` to boolean (defaulting to `false`).
 */
export function normalizeArmoryLedgerConfig(
  partial?: Partial<ArmoryLedgerConfig> | null,
): ArmoryLedgerConfig {
  if (!partial || typeof partial !== 'object' || Array.isArray(partial)) {
    return { ...DEFAULT_ARMORY_LEDGER_CONFIG };
  }

  const armoryTrackingEnabled = Boolean(partial.armoryTrackingEnabled);
  const rawHours = partial.xanaxLookbackHours;
  let xanaxLookbackHours = DEFAULT_XANAX_LOOKBACK_HOURS;
  if (typeof rawHours === 'number' && Number.isFinite(rawHours)) {
    const clamped = Math.min(
      MAX_XANAX_LOOKBACK_HOURS,
      Math.max(MIN_XANAX_LOOKBACK_HOURS, Math.round(rawHours)),
    );
    xanaxLookbackHours = clamped === 0 ? 0 : clamped;
  }

  return {
    armoryTrackingEnabled,
    xanaxLookbackHours,
  };
}

/**
 * Loads the armory ledger preferences from `localStorage`.
 * Safely falls back to `DEFAULT_ARMORY_LEDGER_CONFIG` if storage is unavailable,
 * throws, or contains malformed JSON.
 */
export function loadArmoryLedgerConfig(env?: ArmoryLedgerConfigEnv): ArmoryLedgerConfig {
  const { localStorage } = resolveEnv(env);
  const raw = safeReadRaw(localStorage);
  if (!raw) {
    return { ...DEFAULT_ARMORY_LEDGER_CONFIG };
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ...DEFAULT_ARMORY_LEDGER_CONFIG };
    }
    return normalizeArmoryLedgerConfig(parsed as Partial<ArmoryLedgerConfig>);
  } catch {
    return { ...DEFAULT_ARMORY_LEDGER_CONFIG };
  }
}

/**
 * Merges `next` with the current armory ledger config, normalizes it, saves JSON to
 * `localStorage` safely (never throwing on quota/security errors), and broadcasts
 * `torn-pages:armory-config-change` so sibling routes/islands stay in sync.
 */
export function saveArmoryLedgerConfig(
  next: Partial<ArmoryLedgerConfig>,
  env?: ArmoryLedgerConfigEnv,
): ArmoryLedgerConfig {
  const current = loadArmoryLedgerConfig(env);
  const merged: Partial<ArmoryLedgerConfig> = {
    armoryTrackingEnabled:
      next.armoryTrackingEnabled !== undefined
        ? next.armoryTrackingEnabled
        : current.armoryTrackingEnabled,
    xanaxLookbackHours:
      next.xanaxLookbackHours !== undefined
        ? next.xanaxLookbackHours
        : current.xanaxLookbackHours,
  };
  const normalized = normalizeArmoryLedgerConfig(merged);

  const { localStorage, eventTarget } = resolveEnv(env);
  safeWriteRaw(localStorage, JSON.stringify(normalized));
  dispatchArmoryConfigChange(eventTarget, normalized);

  return normalized;
}

/**
 * Removes saved armory ledger config from `localStorage` safely and broadcasts
 * `DEFAULT_ARMORY_LEDGER_CONFIG` to listeners.
 */
export function clearArmoryLedgerConfig(env?: ArmoryLedgerConfigEnv): ArmoryLedgerConfig {
  const { localStorage, eventTarget } = resolveEnv(env);
  safeDelete(localStorage);
  const resetConfig: ArmoryLedgerConfig = { ...DEFAULT_ARMORY_LEDGER_CONFIG };
  dispatchArmoryConfigChange(eventTarget, resetConfig);
  return resetConfig;
}

/**
 * Subscribes to same-tab (`torn-pages:armory-config-change`) and cross-tab (`storage`)
 * armory ledger config updates. Returns an unsubscribe function.
 */
export function subscribeArmoryLedgerConfig(
  listener: (config: ArmoryLedgerConfig) => void,
  env?: ArmoryLedgerConfigEnv,
): () => void {
  const { eventTarget } = resolveEnv(env);
  if (!eventTarget) {
    return () => {};
  }

  const handleCustomChange = (event: Event) => {
    const customEvent = event as CustomEvent<ArmoryLedgerConfig>;
    if (
      customEvent.detail &&
      typeof customEvent.detail === 'object' &&
      'armoryTrackingEnabled' in customEvent.detail &&
      'xanaxLookbackHours' in customEvent.detail
    ) {
      listener(normalizeArmoryLedgerConfig(customEvent.detail));
      return;
    }
    listener(loadArmoryLedgerConfig(env));
  };

  const handleStorageEvent = (event: Event) => {
    const storageEvent = event as StorageEvent;
    if (storageEvent.key === null || storageEvent.key === ARMORY_LEDGER_CONFIG_STORAGE_KEY) {
      listener(loadArmoryLedgerConfig(env));
    }
  };

  eventTarget.addEventListener(ARMORY_LEDGER_CONFIG_CHANGE_EVENT, handleCustomChange);
  eventTarget.addEventListener('storage', handleStorageEvent);

  return () => {
    eventTarget.removeEventListener(ARMORY_LEDGER_CONFIG_CHANGE_EVENT, handleCustomChange);
    eventTarget.removeEventListener('storage', handleStorageEvent);
  };
}
