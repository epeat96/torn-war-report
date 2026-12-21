import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type SyntheticEvent,
} from 'react';
import { Icon } from '../ui/Icon';
import {
  forgetApiKey,
  loadStoredApiKey,
  saveApiKey,
  type ApiKeyPersistenceMode,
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
import { exportArmoryWorkbook } from '../../lib/excel-armory-export';
import { tableControlFocus } from '../../lib/table-accessibility-controls';
import {
  fetchArmorySnapshot,
  type ArmoryFetchProgress,
} from '../../lib/torn-armory-client';
import { TornApiError, type TornUserSession } from '../../lib/torn-client';
import { ArmoryInventoryTable } from './ArmoryInventoryTable';
import { ArmoryKpiStrip } from './ArmoryKpiStrip';
import { MemberBalancesTable } from './MemberBalancesTable';

export const TORN_ARMORY_KEY_CREATE_URL =
  'https://www.torn.com/preferences.php#tab=api?step=addNewKey&title=The%20Torn%20Pages%20Armory&user=basic,faction&faction=weapons,armor,drugs,boosters,medical,temporary,caches,cesium,balance,members&torn=items';

export interface ArmoryManagerAppProps {
  /** Base URL path for internal navigation links. */
  baseUrl?: string;
  /** Optional pre-loaded armory snapshot (useful for SSR tests or offline hydration). */
  initialSnapshot?: ArmorySnapshot | null;
  /** Optional pre-loaded Torn user session. */
  initialSession?: TornUserSession | null;
}

function formatArmoryErrorMessage(err: unknown): string {
  if (err instanceof TornApiError) {
    if (err.kind === 'invalid_key') {
      return `${err.message} Check Torn Preferences → API Key and paste your key without extra spaces.`;
    }
    if (err.kind === 'no_faction_access') {
      return `${err.message} Ensure your Torn faction role has Faction API access (AA) enabled.`;
    }
    if (err.kind === 'rate_limited') {
      return `${err.message} Pause a few seconds before retrying.`;
    }
    return err.message;
  }
  if (err instanceof ArmorySchemaError) {
    return err.message;
  }
  return err instanceof Error
    ? err.message
    : 'Unable to fetch faction armory data from Torn API. Check your connection and try again.';
}

function formatFetchedAtUtc(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${date.toISOString().replace('T', ' ').slice(0, 19)} UTC`;
}

export function ArmoryManagerApp({
  baseUrl = '/',
  initialSnapshot = null,
  initialSession = null,
}: ArmoryManagerAppProps) {
  const idPrefix = useId();
  const apiKeyInputId = `${idPrefix}-api-key`;
  const rememberKeyId = `${idPrefix}-remember-key`;
  const searchInputId = `${idPrefix}-search`;

  const normalizedBase = baseUrl.replace(/\/$/, '');

  // ── API Key & Connection State ──
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [rememberApiKey, setRememberApiKey] = useState(false);
  const [apiKeyMode, setApiKeyMode] = useState<ApiKeyPersistenceMode | null>(null);
  const [session, setSession] = useState<TornUserSession | null>(initialSession);
  const [snapshot, setSnapshot] = useState<ArmorySnapshot | null>(initialSnapshot);

  // ── Fetch Lifecycle State ──
  const [isFetching, setIsFetching] = useState(false);
  const [fetchProgress, setFetchProgress] = useState<ArmoryFetchProgress | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // ── Excel Export State ──
  const [isExporting, setIsExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  // ── Inventory Filter, Tab & Sort State ──
  const [activeTab, setActiveTab] = useState<ArmoryTabId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loanFilter, setLoanFilter] = useState<LoanStatusFilter>('all');
  const [itemSortKey, setItemSortKey] = useState<ArmorySortKey>('totalValue');
  const [itemSortDirection, setItemSortDirection] = useState<SortDirection>('desc');
  const [balanceSortKey, setBalanceSortKey] = useState<MemberBalanceSortKey>('money');
  const [balanceSortDirection, setBalanceSortDirection] = useState<SortDirection>('desc');

  // Hydrate shared API key from sessionStorage / localStorage on mount.
  useEffect(() => {
    const stored = loadStoredApiKey();
    if (stored.apiKey) {
      setApiKeyInput(stored.apiKey);
      setApiKeyMode(stored.mode);
      setRememberApiKey(stored.mode === 'device');
    }
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const hasEnteredKey = apiKeyInput.trim().length > 0;

  // ── Fetch Armory Data Handler ──
  const runFetch = useCallback(
    async (rawKey: string, remember: boolean) => {
      const trimmed = rawKey.trim();
      if (!trimmed) {
        setFetchError('Paste a Torn API key with faction armory permissions to fetch data.');
        return;
      }

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setIsFetching(true);
      setFetchError(null);
      setStatusNotice(null);
      setExportNotice(null);
      setExportError(null);
      setFetchProgress({
        phase: 'session',
        step: 1,
        totalSteps: 5,
        message: 'Connecting to Torn API…',
      });

      try {
        const result = await fetchArmorySnapshot(trimmed, {
          signal: controller.signal,
          onProgress: progress => setFetchProgress(progress),
        });

        const saved = saveApiKey(trimmed, remember);
        setApiKeyInput(trimmed);
        setApiKeyMode(saved.mode);
        setRememberApiKey(remember);
        setSession(result.session);
        setSnapshot(result.snapshot);
        setStatusNotice(
          `Loaded ${result.snapshot.totalItems.toLocaleString('en-US')} total units across ${result.snapshot.uniqueItems.toLocaleString('en-US')} unique items for ${result.session.factionName}.`,
        );
      } catch (err) {
        if (err instanceof TornApiError && err.kind === 'aborted') {
          setStatusNotice('Armory fetch cancelled.');
        } else {
          setFetchError(formatArmoryErrorMessage(err));
        }
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        setIsFetching(false);
        setFetchProgress(null);
      }
    },
    [],
  );

  const handleFetchSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    void runFetch(apiKeyInput, rememberApiKey);
  };

  const handleCancelFetch = () => {
    abortControllerRef.current?.abort();
  };

  const handleToggleRememberApiKey = (checked: boolean) => {
    setRememberApiKey(checked);
    const trimmed = apiKeyInput.trim();
    if (trimmed) {
      const saved = saveApiKey(trimmed, checked);
      setApiKeyMode(saved.mode);
    }
  };

  const handleForgetApiKey = () => {
    abortControllerRef.current?.abort();
    forgetApiKey();
    setApiKeyInput('');
    setApiKeyMode(null);
    setRememberApiKey(false);
    setSession(null);
    setFetchError(null);
    setExportNotice(null);
    setExportError(null);
    setStatusNotice('Cleared your Torn API key from memory, sessionStorage, and localStorage.');
  };

  // ── Excel Export Handler ──
  const handleExportExcel = async () => {
    if (!snapshot || isExporting) return;
    setIsExporting(true);
    setExportError(null);
    setExportNotice(null);
    try {
      const { filename, sheetNames } = await exportArmoryWorkbook(snapshot, {
        factionName: snapshot.factionName ?? session?.factionName ?? 'Faction',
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

  // ── Sorting & Filtering Derivations ──
  const categoryCounts = useMemo(() => {
    const counts = new Map<ArmoryTabId, number>();
    if (!snapshot) return counts;
    counts.set('all', snapshot.items.length);
    counts.set('balances', snapshot.memberBalances.length);
    const grouped = groupArmoryItemsByCategory(snapshot.items);
    for (const cat of ARMORY_CATEGORIES) {
      counts.set(cat, grouped.get(cat)?.length ?? 0);
    }
    return counts;
  }, [snapshot]);

  const filteredItems = useMemo(() => {
    if (!snapshot || activeTab === 'balances') return [];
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
  ];

  const activeFactionName = snapshot?.factionName ?? session?.factionName ?? 'Faction Armory Desk';

  return (
    <div>
      {/* ── Folio & Dateline Strip ── */}
      <section
        aria-label="Armory ledger status and navigation"
        className="news-folio-bar"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-sm sm:text-base text-base-content">
                {activeFactionName}
              </span>
              <span className="dispatch-stamp">Armory Ledger</span>
              {snapshot?.factionId && (
                <span className="badge badge-outline badge-sm ledger-num">
                  Faction #{snapshot.factionId}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs theme-text-muted">
              <span className="ledger-num">
                {snapshot
                  ? `Updated ${formatFetchedAtUtc(snapshot.fetchedAt)}`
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
                  {snapshot ? 'Loaded snapshot' : 'Not connected'}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`${normalizedBase}/`}
              className={`btn btn-sm btn-outline min-h-11 gap-1.5 ${tableControlFocus}`}
            >
              <Icon name="swords" />
              <span>Ranked War Dispatch</span>
            </a>
          </div>
        </div>
      </section>

      {/* ── Entry 1: Torn API Connection & Privacy Wire Desk ── */}
      <section aria-labelledby={`${idPrefix}-connect-heading`} className="news-entry space-y-5">
        <div className="news-entry-header">
          <div className="space-y-1">
            <h1 id={`${idPrefix}-connect-heading`} className="text-2xl sm:text-3xl font-extrabold text-base-content">
              Faction Armory Manager
            </h1>
            <p className="news-byline">
              Direct Torn API Connection · Armory Valuation, Loan Tracking &amp; Categorized Excel Export
            </p>
          </div>

          {apiKeyMode && (
            <span className="badge badge-outline badge-sm ledger-num">
              {apiKeyMode === 'device' ? 'Key remembered on device' : 'Key in session only'}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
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
                Shared with the Ranked War Dispatch key store. Requires faction API access (AA) for armory inventory and vault balances.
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
                spellCheck={false}
                disabled={isFetching}
                className={`input input-bordered flex-1 min-w-0 ledger-num ${tableControlFocus}`}
              />
              <button
                type="button"
                className={`btn btn-outline min-h-11 shrink-0 ${tableControlFocus}`}
                onClick={() => setShowApiKey(prev => !prev)}
                aria-pressed={showApiKey}
                disabled={isFetching}
              >
                {showApiKey ? 'Hide' : 'Show'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="submit"
                className={`btn btn-primary min-h-11 gap-2 ${tableControlFocus}`}
                disabled={isFetching || !hasEnteredKey}
              >
                <Icon name="refresh" />
                <span>{isFetching ? 'Fetching Armory…' : 'Fetch Armory Data'}</span>
              </button>

              {isFetching && (
                <button
                  type="button"
                  className={`btn btn-outline min-h-11 ${tableControlFocus}`}
                  onClick={handleCancelFetch}
                >
                  Cancel
                </button>
              )}

              {(hasEnteredKey || apiKeyMode !== null) && (
                <button
                  type="button"
                  className={`btn btn-outline btn-error min-h-11 ${tableControlFocus}`}
                  onClick={handleForgetApiKey}
                  disabled={isFetching}
                >
                  Forget Key
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label
                htmlFor={rememberKeyId}
                className={`inline-flex items-center gap-2 text-sm ${hasEnteredKey && !isFetching ? 'cursor-pointer text-base-content' : 'cursor-not-allowed theme-text-muted'}`}
              >
                <input
                  id={rememberKeyId}
                  type="checkbox"
                  className="checkbox checkbox-sm"
                  checked={rememberApiKey}
                  onChange={event => handleToggleRememberApiKey(event.target.checked)}
                  disabled={isFetching || !hasEnteredKey}
                />
                <span>Remember API key on this device</span>
              </label>

              <a
                href={TORN_ARMORY_KEY_CREATE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className={`text-sm underline font-medium text-base-content hover:text-primary ${tableControlFocus}`}
              >
                Create pre-filled Torn API key ↗
              </a>
            </div>

            {rememberApiKey && hasEnteredKey && (
              <div
                role="note"
                className="news-clipping border-[var(--color-warning)] text-xs text-base-content"
              >
                <strong>Shared-device notice:</strong> Remembering your key stores it in{' '}
                <code className="ledger-num">localStorage</code> across browser restarts until you click{' '}
                <em>Forget Key</em>. Leave this unchecked on shared devices to keep it in{' '}
                <code className="ledger-num">sessionStorage</code> only.
              </div>
            )}
          </form>

          {/* Privacy Notice Clipping */}
          <aside
            aria-label="API key privacy notice"
            className="lg:col-span-5 news-clipping flex flex-col justify-between gap-3"
          >
            <div className="space-y-2">
              <h2 className="text-base font-bold text-base-content">
                Browser-Only Privacy Guarantee
              </h2>
              <p className="text-sm theme-text-muted">
                This application is 100% static and runs entirely in your browser. Your Torn API key is sent directly to{' '}
                <code className="ledger-num text-xs text-base-content">https://api.torn.com</code> via the{' '}
                <code className="ledger-num text-xs text-base-content">Authorization</code> request header — never in URL query parameters and never to any third-party server.
              </p>
            </div>
            <p className="text-xs theme-text-muted border-t border-[var(--theme-separator)] pt-2">
              Need a scoped key? Use the pre-filled link to generate a custom key limited to armory categories, balances, roster, and Torn item values.
            </p>
          </aside>
        </div>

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
                Requests are paced politely to respect Torn API rate limits.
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
              Data Notes ({snapshot.warnings.length})
            </p>
            <ul className="list-disc pl-5 space-y-1 text-xs text-base-content">
              {snapshot.warnings.map((warning, idx) => (
                <li key={idx}>{warning}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* ── Entry 2: Armory KPI Strip, Categorized Tabs & Excel Export ── */}
      {snapshot && (
        <section aria-labelledby={`${idPrefix}-ledger-heading`} className="news-entry space-y-5">
          <div className="news-entry-header">
            <div className="space-y-1">
              <h2 id={`${idPrefix}-ledger-heading`} className="theme-section-title">
                Armory Stock &amp; Vault Ledger
              </h2>
              <p className="news-byline">
                {snapshot.uniqueItems.toLocaleString('en-US')} Unique Items ·{' '}
                {snapshot.totalItems.toLocaleString('en-US')} Total Units ·{' '}
                {snapshot.totalLoaned.toLocaleString('en-US')} Currently Loaned
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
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
                  {snapshot.memberBalances.length.toLocaleString('en-US')} member balances
                </span>
              ) : (
                <>
                  <span>
                    Showing {filteredItems.length.toLocaleString('en-US')} unique{' '}
                    {filteredItems.length === 1 ? 'item' : 'items'} (
                    {filteredItemsSummary.qty.toLocaleString('en-US')} total units)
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

            {/* Active Tab Panel */}
            <div
              id={`${idPrefix}-panel`}
              role="tabpanel"
              aria-labelledby={`${idPrefix}-tab-${activeTab}`}
            >
              {activeTab === 'balances' ? (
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
