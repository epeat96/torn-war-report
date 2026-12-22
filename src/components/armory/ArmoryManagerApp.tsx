import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type SyntheticEvent,
} from 'react';
import { Icon } from '../ui/Icon';
import {
  clearLoggedInSession,
  forgetApiKey,
  loadLoggedInSession,
  loadStoredApiKey,
  saveApiKey,
  saveLoggedInSession,
  subscribeApiKeyChange,
  type ApiKeyPersistenceMode,
  type StoredApiKeyResult,
} from '../../lib/api-key-storage';
import {
  ARMORY_CATEGORIES,
  ARMORY_CATEGORY_LABELS,
  ArmorySchemaError,
  filterAndSortArmoryItems,
  filterAndSortMemberBalances,
  formatTornCurrency,
  groupArmoryItemsByCategory,
  type ArmorySnapshot,
  type ArmorySortKey,
  type ArmoryTabId,
  type LoanStatusFilter,
  type MemberBalanceSortKey,
  type SortDirection,
} from '../../lib/armory';
import {
  buildArmoryReconciliationCsvExport,
  exportArmoryWorkbook,
  triggerWorkbookDownload,
} from '../../lib/excel-armory-export';
import {
  createArmoryBackupBlob,
  parseArmoryBackup,
  triggerArmoryBackupDownload,
} from '../../lib/armory-backup';
import type { ArmoryLedgerEvent } from '../../lib/armory-news-parser';
import { buildArmoryReconciliation } from '../../lib/armory-reconciliation';
import { createSampleArmoryDemo } from '../../lib/sample-demo-data';
import {
  createLocalDb,
  STORAGE_CONSENT_KEY,
  type ArmoryLedgerMeta,
  type LocalDb,
} from '../../lib/local-db';
import { tableControlFocus } from '../../lib/table-accessibility-controls';
import { TORN_SCOPED_API_KEY_URL } from '../../lib/torn-api-helper';
import {
  fetchArmorySnapshot,
  type ArmoryFetchProgress,
} from '../../lib/torn-armory-client';
import {
  runArmoryHistoricalBackfill,
  syncIncrementalArmoryNews,
  type ArmoryNewsSyncProgress,
} from '../../lib/torn-armory-news-client';
import { TornApiError, type TornUserSession } from '../../lib/torn-client';
import { useArmoryLedgerConfig } from '../../lib/use-armory-ledger-config';
import {
  ArmoryHistoryReconciliationSection,
  type ArmoryHistorySyncState,
} from './ArmoryHistoryReconciliationSection';
import { ArmoryInventoryTable } from './ArmoryInventoryTable';
import { ArmoryKpiStrip } from './ArmoryKpiStrip';
import { MemberBalancesTable } from './MemberBalancesTable';

export const TORN_ARMORY_KEY_CREATE_URL = TORN_SCOPED_API_KEY_URL;

export interface ArmoryManagerAppProps {
  /** Base URL path for internal navigation links. */
  baseUrl?: string;
  /** Optional pre-loaded armory snapshot (useful for SSR tests or offline hydration). */
  initialSnapshot?: ArmorySnapshot | null;
  /** Optional pre-loaded armory history events (useful for SSR tests). */
  initialLedgerEvents?: ArmoryLedgerEvent[];
  /** Optional pre-loaded armory history metadata (useful for SSR tests). */
  initialLedgerMeta?: ArmoryLedgerMeta | null;
  /** Optional pre-loaded sample armory demo mode (useful for SSR tests). */
  initialSampleDemo?: boolean;
  /** Optional pre-loaded Torn user session. */
  initialSession?: TornUserSession | null;
  /** Optional initial expanded state for the API key setup panel (defaults to expanded only when no snapshot is loaded). */
  initialSetupExpanded?: boolean;
  /** Optional initial Armory Tracking state override (useful for SSR tests). */
  initialArmoryTrackingEnabled?: boolean;
  /** Optional initial browser-saving state override (useful for SSR tests). */
  initialStorageOptedIn?: boolean;
  /** Optional initial active tab selection (useful for SSR tests). */
  initialTab?: ArmoryTabId;
  /** Optional injected browser storage helper for tests. */
  localDb?: LocalDb;
}

export function shouldAutoFetchArmory(options: {
  storedApiKey: string | null;
  hasInitialSnapshot?: boolean;
  armoryTrackingEnabled?: boolean;
}): boolean {
  if (options.armoryTrackingEnabled === false) return false;
  if (options.hasInitialSnapshot) return false;
  return Boolean(options.storedApiKey && options.storedApiKey.trim());
}

export function formatArmoryErrorMessage(
  err: unknown,
  options?: { isAutoConnect?: boolean },
): string {
  if (err instanceof TornApiError) {
    if (err.kind === 'invalid_key') {
      return options?.isAutoConnect
        ? 'Your saved Torn API key no longer works. Paste a working key from Torn Preferences → API Key, or click Forget Key to remove it.'
        : 'That Torn API key did not work. Check Torn Preferences → API Key and paste your key without extra spaces.';
    }
    if (err.kind === 'no_faction_access') {
      return options?.isAutoConnect
        ? 'Your saved Torn API key does not have Armory or Vault access yet. Ask a faction leader or co-leader to turn on Faction API access for your role, or use the link above to create a key with Armory and Vault access. Your saved key was kept so your War Report stays connected.'
        : 'This Torn API key does not have Armory or Vault access. Ask a faction leader or co-leader to turn on Faction API access for your role, or use the link above to create a key with Armory and Vault access.';
    }
    if (err.kind === 'rate_limited') {
      return 'Torn asked us to slow down for a moment. Wait a few seconds and try again.';
    }
    return err.message;
  }
  if (err instanceof ArmorySchemaError) {
    return err.message;
  }
  return err instanceof Error
    ? err.message
    : 'Could not load faction Armory data from Torn right now. Check your internet connection and try again.';
}

function formatFetchedAtUtc(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${date.toISOString().replace('T', ' ').slice(0, 19)} TCT`;
}

function isAbortError(err: unknown): boolean {
  if (err instanceof TornApiError && err.kind === 'aborted') return true;
  if (err instanceof Error && err.name === 'AbortError') return true;
  if (
    typeof DOMException !== 'undefined' &&
    err instanceof DOMException &&
    err.name === 'AbortError'
  ) {
    return true;
  }
  return false;
}

export function ArmoryManagerApp({
  baseUrl: _baseUrl = '/',
  initialSnapshot = null,
  initialLedgerEvents,
  initialLedgerMeta = null,
  initialSampleDemo = false,
  initialSession = null,
  initialSetupExpanded,
  initialArmoryTrackingEnabled,
  initialStorageOptedIn,
  initialTab = 'all',
  localDb: providedDb,
}: ArmoryManagerAppProps) {
  const initialSampleBundle = useMemo(
    () => (initialSampleDemo && !initialSnapshot ? createSampleArmoryDemo() : null),
    [initialSampleDemo, initialSnapshot],
  );
  const dbRef = useRef<LocalDb | null>(providedDb ?? null);
  const getDb = useCallback((): LocalDb => {
    if (!dbRef.current) {
      dbRef.current = createLocalDb();
    }
    return dbRef.current;
  }, []);

  const idPrefix = useId();
  const apiKeyInputId = `${idPrefix}-api-key`;
  const rememberKeyId = `${idPrefix}-remember-key`;
  const browserSavingCompanionId = `${idPrefix}-browser-saving-companion`;
  const browserSavingCompanionHelpId = `${idPrefix}-browser-saving-companion-help`;
  const searchInputId = `${idPrefix}-search`;
  const setupPanelId = `${idPrefix}-setup-panel`;

  // ── Armory Tracking & Browser Saving Preferences ──
  const {
    armoryTrackingEnabled: configArmoryTrackingEnabled,
    setArmoryTrackingEnabled,
  } = useArmoryLedgerConfig();
  const [hasHydratedConfig, setHasHydratedConfig] = useState(false);
  const effectiveArmoryTrackingEnabled =
    !hasHydratedConfig && initialArmoryTrackingEnabled !== undefined
      ? initialArmoryTrackingEnabled
      : configArmoryTrackingEnabled;
  const armoryTrackingEnabledRef = useRef(effectiveArmoryTrackingEnabled);
  armoryTrackingEnabledRef.current = effectiveArmoryTrackingEnabled;

  const [storageOptedIn, setStorageOptedIn] = useState<boolean>(
    () => initialStorageOptedIn ?? false,
  );
  const [isSavingStoragePreference, setIsSavingStoragePreference] = useState(false);

  // ── API Key & Connection State ──
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [rememberApiKey, setRememberApiKey] = useState(false);
  const [apiKeyMode, setApiKeyMode] = useState<ApiKeyPersistenceMode | null>(null);
  const [session, setSession] = useState<TornUserSession | null>(initialSession);
  const [snapshot, setSnapshot] = useState<ArmorySnapshot | null>(
    () => initialSnapshot ?? initialSampleBundle?.snapshot ?? null,
  );
  const [isSampleDemo, setIsSampleDemo] = useState<boolean>(() => Boolean(initialSampleBundle));
  const [isBackupSource, setIsBackupSource] = useState<boolean>(false);
  const [backupExportedAt, setBackupExportedAt] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);
  const isInMemoryOnlyRef = useRef<boolean>(Boolean(initialSampleBundle));
  isInMemoryOnlyRef.current = isSampleDemo || isBackupSource;
  const [isSetupExpanded, setIsSetupExpanded] = useState<boolean>(
    () => initialSetupExpanded ?? !(initialSnapshot || initialSampleBundle),
  );

  // ── Fetch Lifecycle State ──
  const [isFetching, setIsFetching] = useState(false);
  const [fetchProgress, setFetchProgress] = useState<ArmoryFetchProgress | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const manualCancelRef = useRef(false);
  const autoFetchStateRef = useRef<'idle' | 'in_flight' | 'done' | 'forgotten'>('idle');

  // ── Historical Ledger & Reconciliation State ──
  const [ledgerMeta, setLedgerMeta] = useState<ArmoryLedgerMeta | null>(
    () => initialLedgerMeta ?? initialSampleBundle?.ledgerMeta ?? null,
  );
  const [ledgerEvents, setLedgerEvents] = useState<ArmoryLedgerEvent[]>(
    () => initialLedgerEvents ?? initialSampleBundle?.ledgerEvents ?? [],
  );
  const [historySyncState, setHistorySyncState] = useState<ArmoryHistorySyncState>({
    isRunning: false,
    mode: null,
    progress: null,
    error: null,
  });
  const historyAbortControllerRef = useRef<AbortController | null>(null);
  const ledgerLoadSeqRef = useRef(0);

  // ── Excel Export State ──
  const [isExporting, setIsExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  // ── Inventory Filter, Tab & Sort State ──
  const [activeTab, setActiveTab] = useState<ArmoryTabId>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [loanFilter, setLoanFilter] = useState<LoanStatusFilter>('all');
  const [itemSortKey, setItemSortKey] = useState<ArmorySortKey>('totalValue');
  const [itemSortDirection, setItemSortDirection] = useState<SortDirection>('desc');
  const [balanceSortKey, setBalanceSortKey] = useState<MemberBalanceSortKey>('money');
  const [balanceSortDirection, setBalanceSortDirection] = useState<SortDirection>('desc');

  const hasEnteredKey = apiKeyInput.trim().length > 0;
  const activeFactionId = session?.factionId ?? snapshot?.factionId ?? null;
  const showDisabledGate =
    !effectiveArmoryTrackingEnabled && !initialSnapshot && !isSampleDemo && !isBackupSource;

  const reloadLedgerState = useCallback(
    async (factionId: number | null) => {
      const requestSeq = ++ledgerLoadSeqRef.current;
      const db = getDb();
      if (
        !factionId ||
        !Number.isSafeInteger(factionId) ||
        factionId <= 0 ||
        !db.getStorageConsent()
      ) {
        if (requestSeq === ledgerLoadSeqRef.current) {
          setLedgerMeta(null);
          setLedgerEvents([]);
        }
        return;
      }

      const [nextMeta, nextEvents] = await Promise.all([
        db.getArmoryLedgerMeta(factionId),
        db.listArmoryLedgerEvents(factionId),
      ]);
      if (requestSeq !== ledgerLoadSeqRef.current) return;
      setLedgerMeta(nextMeta);
      setLedgerEvents(nextEvents);
    },
    [getDb],
  );

  // ── Fetch Armory Data Handler ──
  const runFetch = useCallback(
    async (
      rawKey: string,
      remember: boolean,
      options?: { isAutoConnect?: boolean; forceEnable?: boolean },
    ): Promise<boolean> => {
      if (!armoryTrackingEnabledRef.current && !options?.forceEnable) {
        return false;
      }

      const trimmed = rawKey.trim();
      if (!trimmed) {
        setFetchError('Paste a Torn API key with faction Armory access to load data.');
        setIsSetupExpanded(true);
        return false;
      }

      manualCancelRef.current = false;
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setIsFetching(true);
      setFetchError(null);
      if (!options?.isAutoConnect) {
        setStatusNotice(null);
      }
      setExportNotice(null);
      setExportError(null);
      setFetchProgress({
        phase: 'session',
        step: 1,
        totalSteps: 5,
        message: 'Connecting to Torn…',
      });

      try {
        const result = await fetchArmorySnapshot(trimmed, {
          signal: controller.signal,
          onProgress: progress => {
            if (!controller.signal.aborted) {
              setFetchProgress(progress);
            }
          },
        });
        if (controller.signal.aborted) return false;

        const saved = saveApiKey(trimmed, remember);
        saveLoggedInSession(result.session, saved.mode === 'device');
        setApiKeyInput(trimmed);
        setApiKeyMode(saved.mode);
        setRememberApiKey(remember);
        setSession(result.session);
        setIsSampleDemo(false);
        setIsBackupSource(false);
        setBackupExportedAt(null);
        setBackupError(null);
        setSnapshot(result.snapshot);
        setIsSetupExpanded(false);
        setStatusNotice(
          `Loaded ${result.snapshot.totalItems.toLocaleString('en-US')} total ${result.snapshot.totalItems === 1 ? 'unit' : 'units'} across ${result.snapshot.uniqueItems.toLocaleString('en-US')} unique ${result.snapshot.uniqueItems === 1 ? 'item' : 'items'} for ${result.session.factionName}.`,
        );
        return true;
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err instanceof TornApiError && err.kind === 'aborted')
        ) {
          if (manualCancelRef.current && abortControllerRef.current === controller) {
            setStatusNotice('Armory load cancelled.');
          }
          return false;
        }

        if (err instanceof TornApiError && err.kind === 'invalid_key') {
          clearLoggedInSession();
          setSession(null);
        }
        // Keep the saved key and faction session intact when a War Report key lacks Armory/Vault access.
        setFetchError(formatArmoryErrorMessage(err, { isAutoConnect: options?.isAutoConnect }));
        setIsSetupExpanded(true);
        return false;
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
          setIsFetching(false);
          setFetchProgress(null);
        }
      }
    },
    [],
  );

  // Hydrate shared API key, logged-in session, and browser-saving consent on mount.
  useEffect(() => {
    setHasHydratedConfig(true);
    const stored = loadStoredApiKey();
    const cachedSession = loadLoggedInSession();
    if (stored.apiKey) {
      setApiKeyInput(stored.apiKey);
      setApiKeyMode(stored.mode);
      setRememberApiKey(stored.mode === 'device');
      if (cachedSession.session && !initialSession) {
        setSession({
          userId: cachedSession.session.userId,
          userName: cachedSession.session.userName,
          factionId: cachedSession.session.factionId,
          factionName: cachedSession.session.factionName,
        });
      }
    }

    if (initialStorageOptedIn === undefined) {
      setStorageOptedIn(getDb().getStorageConsent());
    }

    const handleStorageChange = (event: StorageEvent) => {
      if (event.key === null || event.key === STORAGE_CONSENT_KEY) {
        const nextConsent = getDb().getStorageConsent();
        setStorageOptedIn(nextConsent);
        if (!nextConsent && !isInMemoryOnlyRef.current) {
          historyAbortControllerRef.current?.abort();
          ledgerLoadSeqRef.current += 1;
          setLedgerMeta(null);
          setLedgerEvents([]);
          setHistorySyncState({ isRunning: false, mode: null, progress: null, error: null });
        }
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('storage', handleStorageChange);
    }

    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('storage', handleStorageChange);
      }
      abortControllerRef.current?.abort();
      historyAbortControllerRef.current?.abort();
    };
  }, [getDb, initialSession, initialStorageOptedIn]);

  // Auto-load Armory on mount or cross-tab enable ONLY when Armory Tracking is enabled.
  useEffect(() => {
    if (!hasHydratedConfig) return;
    if (isSampleDemo || isBackupSource) return;

    if (!effectiveArmoryTrackingEnabled) {
      manualCancelRef.current = false;
      abortControllerRef.current?.abort();
      historyAbortControllerRef.current?.abort();
      if (!initialSnapshot) {
        setSnapshot(null);
      }
      setHistorySyncState({ isRunning: false, mode: null, progress: null, error: null });
      return;
    }

    let effectCleanedUp = false;
    const stored = loadStoredApiKey();
    let startedAutoFetch = false;

    if (
      autoFetchStateRef.current === 'idle' &&
      shouldAutoFetchArmory({
        storedApiKey: stored.apiKey,
        hasInitialSnapshot: Boolean(initialSnapshot),
        armoryTrackingEnabled: effectiveArmoryTrackingEnabled,
      }) &&
      stored.apiKey
    ) {
      startedAutoFetch = true;
      autoFetchStateRef.current = 'in_flight';
      void runFetch(stored.apiKey, stored.mode === 'device', { isAutoConnect: true }).then(() => {
        if (!effectCleanedUp && autoFetchStateRef.current === 'in_flight') {
          autoFetchStateRef.current = 'done';
        }
      });
    }

    return () => {
      effectCleanedUp = true;
      if (startedAutoFetch && autoFetchStateRef.current === 'in_flight') {
        autoFetchStateRef.current = 'idle';
      }
    };
  }, [
    effectiveArmoryTrackingEnabled,
    hasHydratedConfig,
    initialSnapshot,
    isBackupSource,
    isSampleDemo,
    runFetch,
  ]);

  // Load saved armory ledger events & metadata when tracking + browser saving + faction are active.
  useEffect(() => {
    if (!hasHydratedConfig) return;
    if (isSampleDemo || isBackupSource) return;
    if (!effectiveArmoryTrackingEnabled || !storageOptedIn || !activeFactionId) {
      ledgerLoadSeqRef.current += 1;
      setLedgerMeta(null);
      setLedgerEvents([]);
      return;
    }
    void reloadLedgerState(activeFactionId);
  }, [
    activeFactionId,
    effectiveArmoryTrackingEnabled,
    hasHydratedConfig,
    isBackupSource,
    isSampleDemo,
    reloadLedgerState,
    storageOptedIn,
  ]);

  // Keep Armory in sync when the API key is updated or forgotten in another tab/section.
  useEffect(() => {
    return subscribeApiKeyChange((next: StoredApiKeyResult) => {
      if (!next.apiKey) {
        autoFetchStateRef.current = 'forgotten';
        manualCancelRef.current = false;
        abortControllerRef.current?.abort();
        historyAbortControllerRef.current?.abort();
        ledgerLoadSeqRef.current += 1;
        setApiKeyInput('');
        setApiKeyMode(null);
        setRememberApiKey(false);
        setSession(null);
        if (!isInMemoryOnlyRef.current) {
          setSnapshot(null);
          setLedgerMeta(null);
          setLedgerEvents([]);
          setIsSetupExpanded(true);
        }
        setHistorySyncState({ isRunning: false, mode: null, progress: null, error: null });
        setFetchError(null);
        return;
      }

      setApiKeyInput(next.apiKey);
      setApiKeyMode(next.mode);
      setRememberApiKey(next.mode === 'device');
    });
  }, []);

  const handleToggleBrowserSaving = useCallback(
    async (enabled: boolean) => {
      if (isSavingStoragePreference) return;
      setIsSavingStoragePreference(true);
      try {
        const result = await getDb().setStorageConsent(enabled);
        setStorageOptedIn(result.enabled);
        if (result.enabled) {
          setHistorySyncState(prev => ({ ...prev, error: null }));
          if (armoryTrackingEnabledRef.current && activeFactionId) {
            await reloadLedgerState(activeFactionId);
          }
        } else {
          historyAbortControllerRef.current?.abort();
          ledgerLoadSeqRef.current += 1;
          setLedgerMeta(null);
          setLedgerEvents([]);
          setHistorySyncState({ isRunning: false, mode: null, progress: null, error: null });
        }
      } finally {
        setIsSavingStoragePreference(false);
      }
    },
    [activeFactionId, getDb, isSavingStoragePreference, reloadLedgerState],
  );

  const handleEnableArmoryTracking = useCallback(() => {
    armoryTrackingEnabledRef.current = true;
    setHasHydratedConfig(true);
    setArmoryTrackingEnabled(true);
    setFetchError(null);

    const stored = loadStoredApiKey();
    const activeKey = apiKeyInput.trim() || stored.apiKey?.trim() || '';
    if (activeKey) {
      autoFetchStateRef.current = 'done';
      const shouldRemember = apiKeyInput.trim() ? rememberApiKey : stored.mode === 'device';
      void runFetch(activeKey, shouldRemember, { forceEnable: true });
    } else {
      setIsSetupExpanded(true);
      setStatusNotice(
        'Armory Status & History Tracking is now on. Paste your Torn API key below to load your armory.',
      );
    }
  }, [apiKeyInput, rememberApiKey, runFetch, setArmoryTrackingEnabled]);

  const handleDisableArmoryTracking = useCallback(() => {
    manualCancelRef.current = false;
    abortControllerRef.current?.abort();
    historyAbortControllerRef.current?.abort();
    historyAbortControllerRef.current = null;
    armoryTrackingEnabledRef.current = false;
    autoFetchStateRef.current = 'idle';
    ledgerLoadSeqRef.current += 1;
    setHasHydratedConfig(true);
    setArmoryTrackingEnabled(false);
    if (!initialSnapshot) {
      setSnapshot(null);
    }
    setLedgerMeta(null);
    setLedgerEvents([]);
    setFetchError(null);
    setExportNotice(null);
    setExportError(null);
    setHistorySyncState({ isRunning: false, mode: null, progress: null, error: null });
    setStatusNotice(
      'Armory Status & History Tracking is turned off. No armory requests will be sent to Torn.',
    );
  }, [initialSnapshot, setArmoryTrackingEnabled]);

  const handleFetchSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!effectiveArmoryTrackingEnabled) {
      setStatusNotice(
        'Turn on Armory Status & History Tracking first before loading faction armory data.',
      );
      return;
    }
    autoFetchStateRef.current = 'done';
    void runFetch(apiKeyInput, rememberApiKey);
  };

  const handleCancelFetch = () => {
    manualCancelRef.current = true;
    abortControllerRef.current?.abort();
  };

  const handleToggleRememberApiKey = (checked: boolean) => {
    setRememberApiKey(checked);
    const trimmed = apiKeyInput.trim();
    if (trimmed) {
      const saved = saveApiKey(trimmed, checked);
      setApiKeyMode(saved.mode);
      if (session) {
        saveLoggedInSession(session, saved.mode === 'device');
      }
    }
  };

  const handleForgetApiKey = () => {
    autoFetchStateRef.current = 'forgotten';
    manualCancelRef.current = false;
    abortControllerRef.current?.abort();
    historyAbortControllerRef.current?.abort();
    historyAbortControllerRef.current = null;
    ledgerLoadSeqRef.current += 1;
    forgetApiKey();
    setApiKeyInput('');
    setApiKeyMode(null);
    setRememberApiKey(false);
    setSession(null);
    setSnapshot(null);
    setLedgerMeta(null);
    setLedgerEvents([]);
    setHistorySyncState({ isRunning: false, mode: null, progress: null, error: null });
    setIsSetupExpanded(true);
    setFetchError(null);
    setExportNotice(null);
    setExportError(null);
    setStatusNotice('Cleared your Torn API key from this browser.');
  };

  // ── Historical Backfill & Incremental Sync Handlers ──
  const runHistorySync = useCallback(
    (mode: 'backfill' | 'incremental', options?: { forceFullReload?: boolean }) => {
      if (!armoryTrackingEnabledRef.current || historySyncState.isRunning) return;

      const actionLabel =
        mode === 'incremental'
          ? 'checking for new armory entries'
          : 'loading armory history';

      const key = apiKeyInput.trim() || loadStoredApiKey().apiKey?.trim() || '';
      if (!key) {
        setHistorySyncState({
          isRunning: false,
          mode: null,
          progress: null,
          error: new Error(`Paste your Torn API key above before ${actionLabel}.`),
        });
        return;
      }

      if (!activeFactionId) {
        setHistorySyncState({
          isRunning: false,
          mode: null,
          progress: null,
          error: new Error(`Load your faction armory first before ${actionLabel}.`),
        });
        return;
      }

      const db = getDb();
      if (!db.isStorageOptedIn()) {
        setHistorySyncState({
          isRunning: false,
          mode: null,
          progress: null,
          error: new Error(
            mode === 'incremental'
              ? 'Turn on browser saving first before checking for new armory entries.'
              : 'Turn on browser saving first before loading all historical armory data.',
          ),
        });
        return;
      }

      historyAbortControllerRef.current?.abort();
      const controller = new AbortController();
      historyAbortControllerRef.current = controller;

      setHistorySyncState({
        isRunning: true,
        mode,
        progress: null,
        error: null,
      });

      let lastReloadedPages = -1;
      const handleProgress = (progress: ArmoryNewsSyncProgress) => {
        if (controller.signal.aborted || !armoryTrackingEnabledRef.current) return;
        setHistorySyncState(prev => ({
          ...prev,
          isRunning: true,
          mode,
          progress,
        }));
        if (progress.pagesLoaded !== lastReloadedPages) {
          lastReloadedPages = progress.pagesLoaded;
          void reloadLedgerState(activeFactionId);
        }
      };

      const syncPromise =
        mode === 'backfill'
          ? runArmoryHistoricalBackfill({
              apiKey: key,
              factionId: activeFactionId,
              db,
              signal: controller.signal,
              onProgress: handleProgress,
              ...(options?.forceFullReload ? { forceFullReload: true } : {}),
            })
          : syncIncrementalArmoryNews({
              apiKey: key,
              factionId: activeFactionId,
              db,
              signal: controller.signal,
              onProgress: handleProgress,
            });

      void syncPromise
        .then(async () => {
          if (armoryTrackingEnabledRef.current) {
            await reloadLedgerState(activeFactionId);
          }
          if (historyAbortControllerRef.current === controller) {
            historyAbortControllerRef.current = null;
            setHistorySyncState({
              isRunning: false,
              mode: null,
              progress: null,
              error: null,
            });
          }
        })
        .catch(async err => {
          if (armoryTrackingEnabledRef.current) {
            await reloadLedgerState(activeFactionId);
          }
          if (historyAbortControllerRef.current !== controller) return;
          historyAbortControllerRef.current = null;

          if (controller.signal.aborted || isAbortError(err)) {
            setHistorySyncState({
              isRunning: false,
              mode: null,
              progress: null,
              error: null,
            });
            return;
          }

          // Preserve saved API key, session, and loaded armory snapshot on missing permission or sync errors.
          setHistorySyncState({
            isRunning: false,
            mode: null,
            progress: null,
            error: err,
          });
        });
    },
    [activeFactionId, apiKeyInput, getDb, historySyncState.isRunning, reloadLedgerState],
  );

  const handleStartOrResumeBackfill = useCallback(() => {
    runHistorySync('backfill');
  }, [runHistorySync]);

  const handleReloadFullHistory = useCallback(() => {
    runHistorySync('backfill', { forceFullReload: true });
  }, [runHistorySync]);

  const handlePauseOrStopBackfill = useCallback(() => {
    historyAbortControllerRef.current?.abort();
  }, []);

  const handleCheckNewEntries = useCallback(() => {
    runHistorySync('incremental');
  }, [runHistorySync]);

  const reconciliation = useMemo(
    () => buildArmoryReconciliation(ledgerEvents, snapshot, ledgerMeta),
    [ledgerEvents, snapshot, ledgerMeta],
  );

  // ── Excel & Reconciliation CSV Export Handlers ──
  const handleExportExcel = async () => {
    if (!snapshot || isExporting) return;
    setIsExporting(true);
    setExportError(null);
    setExportNotice(null);
    try {
      const { filename, sheetNames } = await exportArmoryWorkbook(snapshot, {
        factionName: snapshot.factionName ?? session?.factionName ?? 'Faction',
        reconciliation: ledgerEvents.length > 0 ? reconciliation : null,
      });
      setExportNotice(
        `Exported ${filename} (${sheetNames.length} ${sheetNames.length === 1 ? 'sheet' : 'sheets'}: ${sheetNames.join(', ')}).`,
      );
    } catch (err) {
      setExportError(
        err instanceof Error
          ? `Excel export failed: ${err.message}`
          : 'Unable to generate Excel workbook.',
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportReconciliationCsv = () => {
    if (reconciliation.items.length === 0) return;
    setExportError(null);
    setExportNotice(null);
    try {
      const { blob, filename } = buildArmoryReconciliationCsvExport(
        reconciliation,
        snapshot?.factionName ?? session?.factionName ?? 'Faction',
      );
      triggerWorkbookDownload(blob, filename);
      setExportNotice(`Exported ${filename}.`);
    } catch (err) {
      setExportError(
        err instanceof Error
          ? `CSV export failed: ${err.message}`
          : 'Unable to create reconciliation CSV file.',
      );
    }
  };

  // ── Sample Armory Demo & Offline Backup Handlers (in-memory only; never touches browser storage or real API key) ──
  const handleLoadSampleArmory = useCallback(() => {
    manualCancelRef.current = false;
    abortControllerRef.current?.abort();
    historyAbortControllerRef.current?.abort();
    const sample = createSampleArmoryDemo();
    setIsSampleDemo(true);
    setIsBackupSource(false);
    setBackupExportedAt(null);
    setBackupError(null);
    setFetchError(null);
    setExportError(null);
    setExportNotice(null);
    setStatusNotice(null);
    setHistorySyncState({ isRunning: false, mode: null, progress: null, error: null });
    setSnapshot(sample.snapshot);
    setLedgerEvents(sample.ledgerEvents);
    setLedgerMeta(sample.ledgerMeta);
    setIsSetupExpanded(false);
  }, []);

  const handleExitSampleOrBackup = useCallback(() => {
    setIsSampleDemo(false);
    setIsBackupSource(false);
    setBackupExportedAt(null);
    setBackupError(null);
    setExportError(null);
    setExportNotice(null);
    setStatusNotice(null);
    setSnapshot(null);
    setLedgerEvents([]);
    setLedgerMeta(null);
    setIsSetupExpanded(true);
  }, []);

  const handleSaveBackupFile = useCallback(() => {
    if (!snapshot) return;
    setExportError(null);
    setExportNotice(null);
    setBackupError(null);
    try {
      const { blob, filename } = createArmoryBackupBlob(snapshot, ledgerEvents, ledgerMeta);
      triggerArmoryBackupDownload(blob, filename);
      setExportNotice(`Saved backup file ${filename}.`);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Could not save the armory backup file right now.',
      );
    }
  }, [snapshot, ledgerEvents, ledgerMeta]);

  const handleLoadBackupFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setBackupError(null);
    setFetchError(null);
    setExportError(null);
    setExportNotice(null);
    try {
      const text = await file.text();
      const parsed = parseArmoryBackup(text);
      manualCancelRef.current = false;
      abortControllerRef.current?.abort();
      historyAbortControllerRef.current?.abort();
      setIsSampleDemo(false);
      setIsBackupSource(true);
      setBackupExportedAt(parsed.exportedAt);
      setSnapshot(parsed.snapshot);
      setLedgerEvents(parsed.ledgerEvents);
      setLedgerMeta(parsed.ledgerMeta);
      setHistorySyncState({ isRunning: false, mode: null, progress: null, error: null });
      setIsSetupExpanded(false);
      const factionLabel = parsed.snapshot.factionName ?? 'your faction';
      const historyNote =
        parsed.ledgerEvents.length > 0
          ? ` and ${parsed.ledgerEvents.length.toLocaleString('en-US')} saved history ${parsed.ledgerEvents.length === 1 ? 'entry' : 'entries'}`
          : '';
      setStatusNotice(
        `Opened armory backup for ${factionLabel} (${parsed.snapshot.uniqueItems.toLocaleString('en-US')} unique ${parsed.snapshot.uniqueItems === 1 ? 'item' : 'items'}${historyNote}).`,
      );
    } catch (err) {
      setBackupError(
        err instanceof Error
          ? err.message
          : 'Could not read that file. Make sure you chose a saved armory backup file.',
      );
    } finally {
      if (backupFileInputRef.current) {
        backupFileInputRef.current.value = '';
      }
    }
  };

  // ── Sorting & Filtering Derivations ──
  const categoryCounts = useMemo(() => {
    const counts = new Map<ArmoryTabId, number>();
    if (!snapshot) return counts;
    counts.set('all', snapshot.items.length);
    counts.set('balances', snapshot.memberBalances.length);
    counts.set('history', ledgerMeta?.totalEvents ?? ledgerEvents.length);
    const grouped = groupArmoryItemsByCategory(snapshot.items);
    for (const cat of ARMORY_CATEGORIES) {
      counts.set(cat, grouped.get(cat)?.length ?? 0);
    }
    return counts;
  }, [snapshot, ledgerMeta, ledgerEvents.length]);

  const filteredItems = useMemo(() => {
    if (!snapshot || activeTab === 'balances' || activeTab === 'history') return [];
    return filterAndSortArmoryItems(snapshot.items, {
      category: activeTab,
      search: searchQuery,
      loanStatus: loanFilter,
      sortKey: itemSortKey,
      sortDirection: itemSortDirection,
    });
  }, [snapshot, activeTab, searchQuery, loanFilter, itemSortKey, itemSortDirection]);

  const filteredItemsSummary = useMemo(() => {
    let qty = 0;
    let worth = 0;
    for (const item of filteredItems) {
      qty += item.quantity;
      if (item.totalValue !== null) worth += item.totalValue;
    }
    return { qty, worth };
  }, [filteredItems]);

  const filteredMembers = useMemo(() => {
    if (!snapshot) return [];
    return filterAndSortMemberBalances(snapshot.memberBalances, {
      search: searchQuery,
      sortKey: balanceSortKey,
      sortDirection: balanceSortDirection,
    });
  }, [snapshot, searchQuery, balanceSortKey, balanceSortDirection]);

  const handleItemSortChange = (nextKey: ArmorySortKey, explicitDir?: SortDirection) => {
    if (explicitDir) {
      setItemSortKey(nextKey);
      setItemSortDirection(explicitDir);
      return;
    }
    if (itemSortKey === nextKey) {
      setItemSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setItemSortKey(nextKey);
      setItemSortDirection(nextKey === 'name' || nextKey === 'category' || nextKey === 'loanedTo' ? 'asc' : 'desc');
    }
  };

  const handleBalanceSortChange = (nextKey: MemberBalanceSortKey, explicitDir?: SortDirection) => {
    if (explicitDir) {
      setBalanceSortKey(nextKey);
      setBalanceSortDirection(explicitDir);
      return;
    }
    if (balanceSortKey === nextKey) {
      setBalanceSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setBalanceSortKey(nextKey);
      setBalanceSortDirection(nextKey === 'playerName' ? 'asc' : 'desc');
    }
  };

  const handleClearFilters = () => {
    setSearchQuery('');
    setLoanFilter('all');
  };

  const tabs: Array<{ id: ArmoryTabId; label: string }> = [
    { id: 'all', label: 'All' },
    ...ARMORY_CATEGORIES.map(cat => ({ id: cat as ArmoryTabId, label: ARMORY_CATEGORY_LABELS[cat] })),
    { id: 'balances', label: 'Member Balances' },
    { id: 'history', label: 'History & Reconciliation' },
  ];

  const activeFactionName = snapshot?.factionName ?? session?.factionName ?? 'Faction Armory Desk';
  const showFullSetup = !snapshot || isSetupExpanded;
  const keyModeLabel =
    apiKeyMode === 'device' ? 'Key saved on this device' : 'Key clears when tab closes';
  const showBrowserSavingCompanion = effectiveArmoryTrackingEnabled && !storageOptedIn;

  const connectionAlerts = (
    <>
      {/* Fetch Progress Banner */}
      {isFetching && fetchProgress && (
        <div
          role="status"
          aria-live="polite"
          className="news-clipping flex flex-wrap items-center justify-between gap-3"
        >
          <div className="space-y-1">
            <p className="text-sm font-semibold text-base-content">
              Step {fetchProgress.step} of {fetchProgress.totalSteps}: {fetchProgress.message}
            </p>
            <p className="text-xs theme-text-muted">
              Loading carefully so we stay within Torn&apos;s request limits.
            </p>
          </div>
          <button
            type="button"
            className={`btn btn-sm btn-outline min-h-11 ${tableControlFocus}`}
            onClick={handleCancelFetch}
          >
            Cancel Fetch
          </button>
        </div>
      )}

      {/* Status / Error / Partial-Permission Alerts */}
      {statusNotice && !fetchError && (
        <div role="status" className="news-clipping text-sm text-base-content">
          {statusNotice}
        </div>
      )}

      {fetchError && (
        <div role="alert" className="news-clipping border-[var(--color-error)] text-sm text-error">
          {fetchError}
        </div>
      )}

      {snapshot && snapshot.warnings.length > 0 && (
        <div role="status" className="news-clipping border-[var(--color-warning)] space-y-1.5">
          <p className="text-xs font-bold uppercase tracking-wider text-base-content">
            Data {snapshot.warnings.length === 1 ? 'Note' : 'Notes'} ({snapshot.warnings.length})
          </p>
          <ul className="list-disc pl-5 space-y-1 text-xs text-base-content">
            {snapshot.warnings.map((warning, idx) => (
              <li key={idx}>{warning}</li>
            ))}
          </ul>
        </div>
      )}
    </>
  );

  return (
    <div>
      {/* Hidden file input for opening an offline Armory backup file */}
      <input
        ref={backupFileInputRef}
        type="file"
        accept=".json,application/json"
        className="sr-only"
        onChange={event => void handleLoadBackupFileChange(event)}
        aria-label="Load an armory backup file"
      />

      {/* ── Sample Armory / Offline Backup Top Notice Banner ── */}
      {isSampleDemo && (
        <div
          role="status"
          aria-live="polite"
          className="px-4 sm:px-8 py-3 border-b border-[var(--theme-separator)] bg-warning/15 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="dispatch-stamp">Sample Armory</span>
            <p className="text-sm font-medium text-base-content">
              Viewing sample armory data with fictional faction items, loans, and history.
            </p>
          </div>
          <button
            type="button"
            className={`btn btn-sm btn-primary min-h-11 shrink-0 ${tableControlFocus}`}
            onClick={handleExitSampleOrBackup}
          >
            Connect Your Real Faction
          </button>
        </div>
      )}

      {isBackupSource && !isSampleDemo && (
        <div
          role="status"
          aria-live="polite"
          className="px-4 sm:px-8 py-3 border-b border-[var(--theme-separator)] bg-base-200/70 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="dispatch-stamp">Offline Backup</span>
            <p className="text-sm font-medium text-base-content">
              Viewing a saved armory backup file
              {backupExportedAt ? ` (${formatFetchedAtUtc(backupExportedAt)})` : ''}.
            </p>
          </div>
          <button
            type="button"
            className={`btn btn-sm btn-outline min-h-11 shrink-0 ${tableControlFocus}`}
            onClick={handleExitSampleOrBackup}
          >
            Connect Your Real Faction
          </button>
        </div>
      )}

      {/* ── Folio & Dateline Strip ── */}
      <section
        aria-label="Armory ledger status"
        className="news-folio-bar"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-sm sm:text-base text-base-content">
                {activeFactionName}
              </span>
              <span className="dispatch-stamp">Armory Ledger</span>
              {(snapshot?.factionId ?? session?.factionId) && (
                <span className="badge badge-outline badge-sm ledger-num">
                  Faction #{snapshot?.factionId ?? session?.factionId}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs theme-text-muted">
              <span className="ledger-num">
                {snapshot
                  ? `Updated ${formatFetchedAtUtc(snapshot.fetchedAt)}`
                  : showDisabledGate
                    ? 'Armory tracking is turned off. Turn it on below to view faction armory stock, loans, and vault balances.'
                    : 'Connect a Torn API key to inspect faction armory stock, loans, and vault balances.'}
              </span>
              {session ? (
                <span className="inline-flex items-center gap-1.5 text-success font-medium">
                  <span className="w-2 h-2 rounded-full bg-success inline-block" aria-hidden="true" />
                  Connected: {session.userName}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-base-content/40 inline-block" aria-hidden="true" />
                  {isSampleDemo
                    ? 'Sample armory data'
                    : isBackupSource
                      ? 'Offline backup file'
                      : snapshot
                        ? 'Loaded snapshot'
                        : 'Not connected'}
                </span>
              )}
            </div>
          </div>

          {(snapshot || effectiveArmoryTrackingEnabled) && (
            <div className="flex flex-wrap items-center gap-2">
              {snapshot && hasEnteredKey && effectiveArmoryTrackingEnabled && !isSampleDemo && (
                <button
                  type="button"
                  className={`btn btn-sm btn-outline min-h-11 gap-1.5 ${tableControlFocus}`}
                  onClick={() => void runFetch(apiKeyInput, rememberApiKey)}
                  disabled={isFetching}
                >
                  <Icon name="refresh" />
                  <span>{isFetching ? 'Refreshing…' : 'Refresh Armory'}</span>
                </button>
              )}
              {snapshot && !isSampleDemo && !isBackupSource && (
                <button
                  type="button"
                  className={`btn btn-sm btn-outline min-h-11 ${tableControlFocus}`}
                  aria-expanded={isSetupExpanded}
                  aria-controls={setupPanelId}
                  onClick={() => setIsSetupExpanded(prev => !prev)}
                >
                  {isSetupExpanded ? 'Hide API Key Form' : 'Change API Key'}
                </button>
              )}
              {effectiveArmoryTrackingEnabled && (
                <button
                  type="button"
                  className={`btn btn-sm btn-outline min-h-11 ${tableControlFocus}`}
                  onClick={handleDisableArmoryTracking}
                >
                  Turn Off Armory Tracking
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {/* ── Disabled Gate Card when Armory Tracking is Turned Off, or Entry 1: API Connection ── */}
      {showDisabledGate ? (
        <section
          aria-labelledby={`${idPrefix}-disabled-heading`}
          className="news-entry space-y-5"
        >
          <div className="news-entry-header">
            <div className="space-y-1">
              <h1
                id={`${idPrefix}-disabled-heading`}
                className="text-2xl sm:text-3xl font-extrabold text-base-content"
              >
                Faction Armory Manager
              </h1>
              <p className="news-byline">
                Optional Faction Inventory, Vault Balances &amp; History Tracking
              </p>
            </div>

            <span className="badge badge-outline badge-sm">Off by default</span>
          </div>

          <div className="news-clipping space-y-4">
            <div className="space-y-1.5">
              <h2 className="text-lg sm:text-xl font-bold text-base-content">
                Armory Status &amp; History Tracking Is Turned Off
              </h2>
              <p className="text-sm text-base-content">
                Armory Status &amp; History Tracking is optional and turned off by default to keep
                War Reports light and fast. No armory requests are sent to Torn until you turn it
                on.
              </p>
              {!storageOptedIn && (
                <p className="text-xs theme-text-muted">
                  Browser saving is currently off. You can turn on browser saving too whenever you
                  want to load and keep full faction armory history in this browser.
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                className={`btn btn-primary min-h-11 gap-2 ${tableControlFocus}`}
                onClick={handleEnableArmoryTracking}
              >
                <span>Turn On Armory Tracking</span>
              </button>

              {!storageOptedIn && (
                <button
                  type="button"
                  className={`btn btn-outline min-h-11 ${tableControlFocus}`}
                  onClick={() => void handleToggleBrowserSaving(true)}
                  disabled={isSavingStoragePreference}
                >
                  <span>Turn On Browser Saving</span>
                </button>
              )}
            </div>
          </div>

          {/* Try Sample Armory & Offline Backup Options (zero API calls) */}
          <div className="news-tearout space-y-3">
            <div className="space-y-1">
              <h2 className="text-base sm:text-lg font-bold text-base-content">
                Explore Without an API Key
              </h2>
              <p className="text-sm theme-text-muted">
                Preview a full sample faction armory with loans, vault balances, and history checks,
                or open a saved backup file offline.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                className={`btn btn-secondary min-h-11 gap-2 ${tableControlFocus}`}
                onClick={handleLoadSampleArmory}
              >
                <Icon name="shield" />
                <span>Try Sample Armory</span>
              </button>
              <button
                type="button"
                className={`btn btn-outline min-h-11 gap-2 ${tableControlFocus}`}
                onClick={() => backupFileInputRef.current?.click()}
              >
                <Icon name="book" />
                <span>Load Backup File</span>
              </button>
            </div>
            {backupError && (
              <div role="alert" className="news-clipping border-[var(--color-error)] text-sm text-error">
                {backupError}
              </div>
            )}
          </div>
        </section>
      ) : showFullSetup ? (
        <section
          id={setupPanelId}
          aria-labelledby={`${idPrefix}-connect-heading`}
          className="news-entry space-y-5"
        >
          <div className="news-entry-header">
            <div className="space-y-1">
              <h1 id={`${idPrefix}-connect-heading`} className="text-2xl sm:text-3xl font-extrabold text-base-content">
                Faction Armory Manager
              </h1>
              <p className="news-byline">
                Direct Torn Connection · Item Values, Loan Tracking &amp; Excel Export
              </p>
            </div>

            {apiKeyMode && (
              <span className="badge badge-outline badge-sm ledger-num">
                {keyModeLabel}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* API Key Form — no `name` attribute on key input & POST method guard against native GET submit leakage */}
            <form
              method="post"
              onSubmit={handleFetchSubmit}
              noValidate
              aria-label="Fetch Torn faction armory data"
              className="lg:col-span-7 space-y-4"
            >
              <div className="space-y-1">
                <label
                  htmlFor={apiKeyInputId}
                  className="block font-[var(--theme-font-display)] text-lg font-bold text-base-content"
                >
                  Torn API Key
                </label>
                <p className="news-deck">
                  Uses the same Torn API key as War Report. Needs faction access to view armory
                  items, loans, and vault balances.{' '}
                  <a
                    href={TORN_ARMORY_KEY_CREATE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`underline font-medium text-base-content hover:text-primary ${tableControlFocus}`}
                  >
                    Create a ready-made Torn API key &rarr;
                  </a>
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id={apiKeyInputId}
                  type={showApiKey ? 'text' : 'password'}
                  value={apiKeyInput}
                  onChange={event => {
                    const next = event.target.value;
                    setApiKeyInput(next);
                    if (!next.trim()) {
                      setRememberApiKey(false);
                    }
                  }}
                  placeholder="Paste your 16-character Torn API key"
                  autoComplete="off"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  disabled={isFetching}
                  className={`input input-bordered w-full sm:w-auto min-w-0 flex-1 ledger-num ${tableControlFocus}`}
                />
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    className={`btn btn-outline min-h-11 ${tableControlFocus}`}
                    onClick={() => setShowApiKey(prev => !prev)}
                    aria-pressed={showApiKey}
                    disabled={isFetching}
                  >
                    {showApiKey ? 'Hide' : 'Show'}
                  </button>
                  <button
                    type="submit"
                    className={`btn btn-primary min-h-11 flex-1 sm:flex-initial gap-2 ${tableControlFocus}`}
                    disabled={isFetching || !hasEnteredKey || !effectiveArmoryTrackingEnabled}
                  >
                    <Icon name="refresh" />
                    <span>{isFetching ? 'Fetching Armory…' : 'Fetch Armory Data'}</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <label
                  htmlFor={rememberKeyId}
                  className={`inline-flex items-center gap-2 text-sm ${
                    hasEnteredKey && !isFetching
                      ? 'cursor-pointer text-base-content'
                      : 'cursor-not-allowed theme-text-muted'
                  }`}
                >
                  <input
                    id={rememberKeyId}
                    type="checkbox"
                    className="checkbox checkbox-sm checkbox-warning"
                    checked={rememberApiKey}
                    onChange={event => handleToggleRememberApiKey(event.target.checked)}
                    disabled={isFetching || !hasEnteredKey}
                  />
                  <span>Remember API key on this device</span>
                </label>

                <div className="flex flex-wrap items-center gap-2">
                  {isFetching && (
                    <button
                      type="button"
                      className={`btn btn-xs btn-outline min-h-11 ${tableControlFocus}`}
                      onClick={handleCancelFetch}
                    >
                      Cancel
                    </button>
                  )}

                  {(hasEnteredKey || apiKeyMode !== null) && (
                    <button
                      type="button"
                      className={`btn btn-xs btn-ghost text-error min-h-11 ${tableControlFocus}`}
                      onClick={handleForgetApiKey}
                      disabled={isFetching}
                    >
                      Forget Key
                    </button>
                  )}
                </div>
              </div>

              {rememberApiKey && hasEnteredKey && (
                <div
                  role="note"
                  className="news-clipping border-[var(--color-warning)] text-xs text-base-content"
                >
                  <strong>Shared computer notice:</strong> Remembering your key keeps it saved in
                  this browser even after you close the window until you click <em>Forget Key</em>.
                  Leave this unchecked on shared computers so it clears when you close this tab.
                </div>
              )}

              {/* Armory Tracking Status & Optional Browser Saving Companion */}
              {effectiveArmoryTrackingEnabled && (
                <div className="rounded-lg border border-base-300 bg-base-200/40 p-3 space-y-2.5">
                  <p className="text-xs theme-text-muted">
                    Armory status and history tracking is on. Turn it off anytime to skip armory
                    calls.
                  </p>

                  {showBrowserSavingCompanion && (
                    <label
                      htmlFor={browserSavingCompanionId}
                      className={`flex min-h-11 items-start gap-3 border-t border-base-300 pt-2.5 pl-1 ${
                        isFetching || isSavingStoragePreference
                          ? 'cursor-not-allowed opacity-60'
                          : 'cursor-pointer'
                      }`}
                    >
                      <input
                        id={browserSavingCompanionId}
                        type="checkbox"
                        className={`checkbox checkbox-sm checkbox-secondary mt-0.5 shrink-0 ${tableControlFocus}`}
                        checked={storageOptedIn}
                        onChange={event => void handleToggleBrowserSaving(event.target.checked)}
                        disabled={isFetching || isSavingStoragePreference}
                        aria-describedby={browserSavingCompanionHelpId}
                      />
                      <span className="flex flex-col gap-0.5">
                        <span className="text-sm font-medium text-base-content">
                          Also turn on browser saving (required to load full armory history)
                        </span>
                        <span id={browserSavingCompanionHelpId} className="text-xs theme-text-muted">
                          Saves armory history in this browser so you only do the full load once.
                        </span>
                      </span>
                    </label>
                  )}
                </div>
              )}
            </form>

            {/* Privacy Notice & Sample / Offline Backup Column */}
            <div className="lg:col-span-5 flex flex-col gap-4">
              <div className="news-tearout flex flex-col gap-3">
                <div className="space-y-1">
                  <h2 className="text-base font-bold text-base-content">
                    Try Sample Armory or Open a Backup
                  </h2>
                  <p className="text-sm theme-text-muted">
                    Explore a full sample armory with loans, vault balances, and history checks — or
                    load a saved backup file offline without an API key.
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row lg:flex-col gap-2">
                  <button
                    type="button"
                    className={`btn btn-secondary w-full min-h-11 gap-2 ${tableControlFocus}`}
                    onClick={handleLoadSampleArmory}
                  >
                    <Icon name="shield" />
                    <span>Try Sample Armory</span>
                  </button>
                  <button
                    type="button"
                    className={`btn btn-outline w-full min-h-11 gap-2 ${tableControlFocus}`}
                    onClick={() => backupFileInputRef.current?.click()}
                  >
                    <Icon name="book" />
                    <span>Load Backup File</span>
                  </button>
                </div>
                {backupError && (
                  <div role="alert" className="news-clipping border-[var(--color-error)] text-xs text-error">
                    {backupError}
                  </div>
                )}
              </div>

              <aside
                aria-label="API key privacy notice"
                className="news-clipping flex flex-col gap-3"
              >
                <div className="space-y-2">
                  <h2 className="text-base font-bold text-base-content">
                    Browser-Only Privacy Guarantee
                  </h2>
                  <p className="text-sm theme-text-muted">
                    This tool runs right inside your browser with no outside server. Your Torn API key
                    is sent straight to Torn and is never saved on another website or put in the page
                    address.
                  </p>
                </div>
                <p className="text-xs theme-text-muted border-t border-[var(--theme-separator)] pt-2">
                  Need a safe key? Use the ready-made key link to create one with only the War Report
                  and Armory access these pages need.
                </p>
              </aside>
            </div>
          </div>

          {connectionAlerts}
        </section>
      ) : (
        <section
          id={setupPanelId}
          aria-labelledby={`${idPrefix}-connect-heading`}
          className="news-entry !py-3.5 sm:!py-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex flex-wrap items-center gap-x-3 gap-y-1">
              <h1
                id={`${idPrefix}-connect-heading`}
                className="text-xl sm:text-2xl font-extrabold text-base-content"
              >
                Faction Armory Manager
              </h1>
              {apiKeyMode && (
                <span className="badge badge-outline badge-sm ledger-num">
                  {keyModeLabel}
                </span>
              )}
            </div>
            <p className="text-xs theme-text-muted">
              {isSampleDemo
                ? 'Exploring sample armory data — no Torn connection needed.'
                : isBackupSource
                  ? 'Viewing a saved armory backup offline in your browser.'
                  : 'Connected directly to Torn in your browser.'}
            </p>
          </div>

          {connectionAlerts}
        </section>
      )}

      {/* ── Entry 2: Armory KPI Strip, Categorized Tabs & Excel Export ── */}
      {snapshot && !showDisabledGate && (
        <section aria-labelledby={`${idPrefix}-ledger-heading`} className="news-entry space-y-5">
          <div className="news-entry-header">
            <div className="space-y-1">
              <h2 id={`${idPrefix}-ledger-heading`} className="theme-section-title">
                Armory Stock &amp; Vault Ledger
              </h2>
              <p className="news-byline">
                {snapshot.uniqueItems.toLocaleString('en-US')} Unique{' '}
                {snapshot.uniqueItems === 1 ? 'Item' : 'Items'} ·{' '}
                {snapshot.totalItems.toLocaleString('en-US')} Total{' '}
                {snapshot.totalItems === 1 ? 'Unit' : 'Units'} ·{' '}
                {snapshot.totalLoaned.toLocaleString('en-US')} Currently Loaned
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className={`btn btn-outline min-h-11 gap-2 ${tableControlFocus}`}
                onClick={handleSaveBackupFile}
              >
                <Icon name="download" />
                <span>Save Backup File</span>
              </button>
              <button
                type="button"
                className={`btn btn-outline min-h-11 gap-2 ${tableControlFocus}`}
                onClick={() => backupFileInputRef.current?.click()}
              >
                <Icon name="book" />
                <span>Load Backup File</span>
              </button>
              <button
                type="button"
                className={`btn btn-primary min-h-11 gap-2 ${tableControlFocus}`}
                onClick={() => void handleExportExcel()}
                disabled={isExporting}
              >
                <Icon name="download" />
                <span>{isExporting ? 'Generating Workbook…' : 'Export Armory Excel (.xlsx)'}</span>
              </button>
            </div>
          </div>

          {backupError && (
            <div role="alert" className="news-clipping border-[var(--color-error)] text-sm text-error">
              {backupError}
            </div>
          )}

          {exportNotice && (
            <div role="status" className="news-clipping text-sm text-base-content">
              {exportNotice}
            </div>
          )}

          {exportError && (
            <div role="alert" className="news-clipping border-[var(--color-error)] text-sm text-error">
              {exportError}
            </div>
          )}

          {/* KPI Summary Strip */}
          <ArmoryKpiStrip snapshot={snapshot} />

          {/* Categorized Inventory & Balances Tabs */}
          <div className="space-y-4">
            <div
              role="tablist"
              aria-label="Armory inventory categories"
              className="flex flex-wrap gap-1.5 border-b-2 border-[var(--theme-border)] pb-3"
            >
              {tabs.map(tab => {
                const isSelected = activeTab === tab.id;
                const count = categoryCounts.get(tab.id) ?? 0;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    id={`${idPrefix}-tab-${tab.id}`}
                    aria-selected={isSelected}
                    aria-controls={`${idPrefix}-panel`}
                    onClick={() => setActiveTab(tab.id)}
                    className={`inline-flex items-center gap-1.5 min-h-11 px-3 py-1.5 text-sm font-medium border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-primary text-primary-content border-primary font-semibold'
                        : 'bg-base-100 text-base-content border-[var(--theme-border)] hover:bg-base-300'
                    } ${tableControlFocus}`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`ledger-num text-xs px-1.5 py-0.5 border ${
                        isSelected
                          ? 'border-primary-content/40 text-primary-content'
                          : 'border-[var(--theme-separator)] theme-text-muted'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Search & Loan Status Filter Bar */}
            {activeTab !== 'history' && (
              <>
                <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
                  <div className="flex-1 min-w-0 max-w-md space-y-1">
                    <label htmlFor={searchInputId} className="news-byline block">
                      {activeTab === 'balances' ? 'Search Member' : 'Search Armory or Borrower'}
                    </label>
                    <div className="flex gap-2">
                      <input
                        id={searchInputId}
                        type="search"
                        value={searchQuery}
                        onChange={event => setSearchQuery(event.target.value)}
                        placeholder={
                          activeTab === 'balances'
                            ? 'Filter by member name or ID…'
                            : 'Filter by item name, ID, category, or borrower…'
                        }
                        className={`input input-bordered flex-1 min-w-0 ${tableControlFocus}`}
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          className={`btn btn-outline min-h-11 ${tableControlFocus}`}
                          onClick={() => setSearchQuery('')}
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>

                  {activeTab !== 'balances' && (
                    <div className="space-y-1">
                      <span className="news-byline block">Loan Status Filter</span>
                      <div
                        role="group"
                        aria-label="Filter items by loan status"
                        className="inline-flex flex-wrap gap-1.5"
                      >
                        {(
                          [
                            { id: 'all', label: 'All' },
                            { id: 'available', label: 'Available' },
                            { id: 'loaned', label: 'Loaned' },
                          ] as const
                        ).map(opt => {
                          const pressed = loanFilter === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              aria-pressed={pressed}
                              onClick={() => setLoanFilter(opt.id)}
                              className={`btn btn-sm min-h-11 ${pressed ? 'btn-primary' : 'btn-outline'} ${tableControlFocus}`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Filtered Readout Strip */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs theme-text-muted border-y border-[var(--theme-separator)] py-2 ledger-num">
                  {activeTab === 'balances' ? (
                    <span>
                      Showing {filteredMembers.length.toLocaleString('en-US')} of{' '}
                      {snapshot.memberBalances.length.toLocaleString('en-US')} member{' '}
                      {snapshot.memberBalances.length === 1 ? 'balance' : 'balances'}
                    </span>
                  ) : (
                    <>
                      <span>
                        Showing {filteredItems.length.toLocaleString('en-US')} unique{' '}
                        {filteredItems.length === 1 ? 'item' : 'items'} (
                        {filteredItemsSummary.qty.toLocaleString('en-US')} total{' '}
                        {filteredItemsSummary.qty === 1 ? 'unit' : 'units'})
                      </span>
                      <span>
                        Filtered Worth:{' '}
                        <strong className="text-base-content">
                          {formatTornCurrency(filteredItemsSummary.worth)}
                        </strong>
                      </span>
                    </>
                  )}
                </div>
              </>
            )}

            {/* Active Tab Panel */}
            <div
              id={`${idPrefix}-panel`}
              role="tabpanel"
              aria-labelledby={`${idPrefix}-tab-${activeTab}`}
            >
              {activeTab === 'history' ? (
                <ArmoryHistoryReconciliationSection
                  storageOptedIn={storageOptedIn}
                  onEnableBrowserSaving={() => handleToggleBrowserSaving(true)}
                  meta={ledgerMeta}
                  events={ledgerEvents}
                  reconciliation={reconciliation}
                  syncState={historySyncState}
                  onStartOrResumeBackfill={handleStartOrResumeBackfill}
                  onReloadFullHistory={handleReloadFullHistory}
                  onPauseBackfill={handlePauseOrStopBackfill}
                  onStopBackfill={handlePauseOrStopBackfill}
                  onCheckNewEntries={handleCheckNewEntries}
                  onExportReconciliationCsv={handleExportReconciliationCsv}
                  onExportArmoryExcel={() => void handleExportExcel()}
                  readOnlySource={
                    isSampleDemo ? 'sample' : isBackupSource ? 'backup' : null
                  }
                />
              ) : activeTab === 'balances' ? (
                <MemberBalancesTable
                  members={filteredMembers}
                  balanceAvailable={snapshot.balanceAvailable}
                  sortKey={balanceSortKey}
                  sortDirection={balanceSortDirection}
                  onSortChange={handleBalanceSortChange}
                  hasSearch={Boolean(searchQuery.trim())}
                  onClearSearch={() => setSearchQuery('')}
                />
              ) : (
                <ArmoryInventoryTable
                  items={filteredItems}
                  showCategoryColumn={activeTab === 'all'}
                  sortKey={itemSortKey}
                  sortDirection={itemSortDirection}
                  onSortChange={handleItemSortChange}
                  hasActiveFilters={Boolean(searchQuery.trim() || loanFilter !== 'all')}
                  onClearFilters={handleClearFilters}
                />
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
