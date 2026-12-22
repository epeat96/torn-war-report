import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Icon } from '../ui/Icon';
import { ARMORY_CATEGORY_LABELS, type ArmoryCategory } from '../../lib/armory';
import type { ArmoryLedgerEvent } from '../../lib/armory-news-parser';
import {
  buildMemberResourceSummary,
  type ArmoryReconciliationReport,
  type ArmoryReconciliationRow,
  type ReconciliationStatus,
} from '../../lib/armory-reconciliation';
import type { ArmoryLedgerMeta } from '../../lib/local-db';
import { tableControlFocus } from '../../lib/table-accessibility-controls';
import { getPermissionErrorGuidance } from '../../lib/torn-api-helper';
import type { ArmoryNewsSyncProgress } from '../../lib/torn-armory-news-client';

export interface ArmoryHistorySyncState {
  isRunning: boolean;
  mode: 'backfill' | 'incremental' | null;
  progress: ArmoryNewsSyncProgress | null;
  error: unknown;
}

export interface ArmoryHistoryReconciliationSectionProps {
  storageOptedIn: boolean;
  onEnableBrowserSaving: () => void | Promise<void>;
  meta: ArmoryLedgerMeta | null;
  events: readonly ArmoryLedgerEvent[];
  reconciliation: ArmoryReconciliationReport;
  syncState: ArmoryHistorySyncState;
  onStartOrResumeBackfill: () => void;
  onReloadFullHistory?: () => void;
  onPauseBackfill: () => void;
  onStopBackfill: () => void;
  onCheckNewEntries: () => void;
  onExportReconciliationCsv?: () => void;
  onExportArmoryExcel?: () => void;
  /** When viewing in-memory sample or offline backup history, bypasses the browser-saving gate and hides live Torn sync actions. */
  readOnlySource?: 'sample' | 'backup' | null;
}

type CategoryFilterValue = 'all' | ArmoryCategory | 'other';
type ReconciliationSortOption = 'activity' | 'name' | 'netChange' | 'currentStock';
type MemberTimeframeOption = 'all' | '7d' | '30d' | 'custom';

const CATEGORY_FILTER_OPTIONS: readonly { value: CategoryFilterValue; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'drugs', label: 'Drugs' },
  { value: 'medical', label: 'Medical' },
  { value: 'boosters', label: 'Boosters' },
  { value: 'weapons', label: 'Weapons' },
  { value: 'armor', label: 'Armor' },
  { value: 'temporary', label: 'Temporary' },
  { value: 'caches', label: 'Caches' },
  { value: 'cesium', label: 'Cesium' },
  { value: 'other', label: 'Other' },
];

const SORT_OPTIONS: readonly { value: ReconciliationSortOption; label: string }[] = [
  { value: 'activity', label: 'Most activity' },
  { value: 'name', label: 'Item name' },
  { value: 'netChange', label: 'Net change' },
  { value: 'currentStock', label: 'Current stock' },
];

const MEMBER_TIMEFRAME_OPTIONS: readonly { value: MemberTimeframeOption; label: string }[] = [
  { value: 'all', label: 'All saved' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'custom', label: 'Custom dates' },
];

export interface ArmoryItemFilterOption {
  key: string;
  label: string;
}

/**
 * Fuzzy-matches armory item options against a user query.
 * Ranks exact, prefix, substring, multi-token, word-initial acronym (e.g. "fak" -> "First Aid Kit",
 * "bb o+" -> "Blood Bag : O+"), and ordered character subsequence matches highest-first.
 */
export function scoreFuzzyArmoryMatch(query: string, label: string): number {
  const normalizedQuery = query.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!normalizedQuery) return 1;

  const normalizedLabel = label.trim().toLowerCase();
  if (normalizedLabel === normalizedQuery) return 1000;
  if (normalizedLabel.startsWith(normalizedQuery)) return 850 - (normalizedLabel.length - normalizedQuery.length) * 0.1;

  const words = normalizedLabel.split(/[\s:/_-]+/).filter(Boolean);
  if (words.some(w => w.startsWith(normalizedQuery))) return 760;

  const subIdx = normalizedLabel.indexOf(normalizedQuery);
  if (subIdx !== -1) return 700 - subIdx * 0.5;

  // Multi-token fuzzy match (e.g. "bb o+" -> "Blood Bag : O+", "med arm" -> "Medium Arms Cache")
  const tokens = normalizedQuery.split(' ').filter(Boolean);
  if (tokens.length > 1) {
    let allTokensMatched = true;
    let tokenScore = 620;
    for (const token of tokens) {
      if (normalizedLabel.includes(token)) {
        tokenScore += 15;
      } else {
        // Check word-initial acronym for this token (e.g. "bb" -> "Blood Bag")
        const acronym = words.map(w => w[0]).join('');
        if (acronym.includes(token)) {
          tokenScore += 8;
        } else {
          // Ordered subsequence check against label
          let qi = 0;
          for (let li = 0; li < normalizedLabel.length && qi < token.length; li++) {
            if (normalizedLabel[li] === token[qi]) qi++;
          }
          if (qi === token.length) {
            tokenScore += 2;
          } else {
            allTokensMatched = false;
            break;
          }
        }
      }
    }
    if (allTokensMatched) return tokenScore;
  }

  // Acronym match (e.g. "fak" -> "First Aid Kit")
  const acronym = words.map(w => w[0]).join('');
  if (acronym.startsWith(normalizedQuery)) return 540;
  if (acronym.includes(normalizedQuery)) return 500;

  // Ordered character subsequence match
  const compactQuery = normalizedQuery.replace(/\s+/g, '');
  let qi = 0;
  let score = 200;
  let consecutive = 0;
  let lastMatchIdx = -1;
  for (let li = 0; li < normalizedLabel.length && qi < compactQuery.length; li++) {
    if (normalizedLabel[li] === compactQuery[qi]) {
      const isWordStart = li === 0 || /[\s:/_-]/.test(normalizedLabel[li - 1]);
      if (isWordStart) score += 20;
      if (lastMatchIdx === li - 1) {
        consecutive += 1;
        score += 12 * consecutive;
      } else {
        consecutive = 0;
      }
      lastMatchIdx = li;
      qi++;
    }
  }

  if (qi === compactQuery.length) {
    return Math.max(1, score - (normalizedLabel.length - compactQuery.length) * 0.25);
  }

  return 0;
}

export function fuzzyMatchArmoryItems(
  options: readonly ArmoryItemFilterOption[],
  query: string,
): ArmoryItemFilterOption[] {
  const trimmed = query.trim();
  if (!trimmed) {
    return [...options];
  }
  const scored: Array<{ option: ArmoryItemFilterOption; score: number }> = [];
  for (const option of options) {
    const score = scoreFuzzyArmoryMatch(trimmed, option.label);
    if (score > 0) {
      scored.push({ option, score });
    }
  }
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.option.label.localeCompare(b.option.label, undefined, { sensitivity: 'base' });
  });
  return scored.map(entry => entry.option);
}

function formatUtcTimestamp(unixSeconds: number | null): string {
  if (unixSeconds === null || !Number.isFinite(unixSeconds)) return '—';
  const date = new Date(unixSeconds * 1000);
  if (Number.isNaN(date.getTime())) return '—';
  return `${date.toISOString().replace('T', ' ').slice(0, 16)} TCT`;
}

function formatSignedInteger(value: number): string {
  if (value > 0) return `+${value.toLocaleString('en-US')}`;
  if (value < 0) return `-${Math.abs(value).toLocaleString('en-US')}`;
  return '0';
}

function formatCategoryLabel(category: ArmoryCategory | 'other'): string {
  return category === 'other' ? 'Other' : ARMORY_CATEGORY_LABELS[category];
}

function parseUtcDateBoundary(dateStr: string, endOfDay: boolean): number | null {
  const trimmed = dateStr.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const iso = `${trimmed}T${endOfDay ? '23:59:59' : '00:00:00'}Z`;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return Math.floor(ms / 1000);
}

function ReconciliationStatusBadge({
  status,
  impliedStartingStock,
}: {
  status: ReconciliationStatus;
  impliedStartingStock: number | null;
}) {
  if (status === 'reconciled') {
    if (impliedStartingStock !== null && impliedStartingStock > 0) {
      const formatted = impliedStartingStock.toLocaleString('en-US');
      return (
        <span
          className="inline-flex items-center px-2 py-0.5 text-xs font-medium border border-[var(--theme-border)] text-base-content whitespace-nowrap"
          title={`${formatted} already in the armory before the oldest saved log, or from an unlogged source.`}
        >
          +{formatted} before logs
        </span>
      );
    }
    return (
      <span
        className="inline-flex items-center px-2 py-0.5 text-xs font-medium border border-[var(--color-success)] text-[var(--color-success)] whitespace-nowrap"
        title="Current stock matches logged history exactly."
      >
        Reconciled
      </span>
    );
  }
  if (status === 'needs-review') {
    const diffSuffix =
      impliedStartingStock !== null && impliedStartingStock < 0
        ? ` (-${Math.abs(impliedStartingStock).toLocaleString('en-US')})`
        : '';
    return (
      <span
        className="inline-flex items-center px-2 py-0.5 text-xs font-medium border border-[var(--color-error)] text-[var(--color-error)] whitespace-nowrap"
        title="Logs show more items leaving than entering plus current stock."
      >
        Needs review{diffSuffix}
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center px-2 py-0.5 text-xs font-medium border border-[var(--color-warning)] text-[var(--color-warning)] whitespace-nowrap"
      title="Load all historical entries to finish checking this item."
    >
      Partial history
    </span>
  );
}

function SyncCoverageStatusBadge({
  hasAnyHistory,
  fullHistoryComplete,
}: {
  hasAnyHistory: boolean;
  fullHistoryComplete: boolean;
}) {
  if (fullHistoryComplete) {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-semibold border border-[var(--color-success)] text-[var(--color-success)]">
        Complete
      </span>
    );
  }
  if (hasAnyHistory) {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-semibold border border-[var(--color-warning)] text-[var(--color-warning)]">
        Paused (partial)
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-semibold border border-[var(--theme-separator)] theme-text-muted">
      Not started
    </span>
  );
}

function formatSyncErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim();
  }
  return 'Could not load armory history right now. Your saved entries are still safe—please try again in a moment.';
}

export function ArmoryHistoryReconciliationSection({
  storageOptedIn,
  onEnableBrowserSaving,
  meta,
  events,
  reconciliation,
  syncState,
  onStartOrResumeBackfill,
  onReloadFullHistory,
  onPauseBackfill,
  onStopBackfill,
  onCheckNewEntries,
  onExportReconciliationCsv,
  onExportArmoryExcel,
  readOnlySource = null,
}: ArmoryHistoryReconciliationSectionProps) {
  const showHistoryWorkspace = storageOptedIn || Boolean(readOnlySource);
  const idPrefix = useId();
  const itemSearchId = `${idPrefix}-item-search`;
  const categoryFilterId = `${idPrefix}-category-filter`;
  const sortSelectId = `${idPrefix}-sort-select`;
  const memberItemSelectId = `${idPrefix}-member-item`;
  const memberItemListboxId = `${idPrefix}-member-item-listbox`;
  const memberTimeframeId = `${idPrefix}-member-timeframe`;
  const customFromId = `${idPrefix}-custom-from`;
  const customToId = `${idPrefix}-custom-to`;

  const memberActivitySectionRef = useRef<HTMLElement | null>(null);
  const itemComboboxRef = useRef<HTMLDivElement | null>(null);
  const itemComboboxInputRef = useRef<HTMLInputElement | null>(null);

  // ── Per-Item Reconciliation Controls ──
  const [itemSearch, setItemSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilterValue>('all');
  const [sortBy, setSortBy] = useState<ReconciliationSortOption>('activity');

  // ── By-Member Activity Controls ──
  const [selectedMemberItemKey, setSelectedMemberItemKey] = useState<string>('all');
  const [itemComboOpen, setItemComboOpen] = useState(false);
  const [itemComboQuery, setItemComboQuery] = useState('');
  const [itemComboActiveIndex, setItemComboActiveIndex] = useState(0);
  const [memberTimeframe, setMemberTimeframe] = useState<MemberTimeframeOption>('all');
  const [customFromDate, setCustomFromDate] = useState('');
  const [customToDate, setCustomToDate] = useState('');

  const savedEntryCount = meta?.totalEvents ?? events.length;
  const oldestSyncedTs = meta?.oldestSyncedTs ?? reconciliation.summary.oldestSyncedTs;
  const newestSyncedTs = meta?.newestSyncedTs ?? reconciliation.summary.newestSyncedTs;
  const fullHistoryComplete = Boolean(meta?.fullHistoryComplete);
  const hasAnyHistory =
    savedEntryCount > 0 || oldestSyncedTs !== null || newestSyncedTs !== null;

  const hasActiveItemFilters = itemSearch.trim().length > 0 || categoryFilter !== 'all';

  const filteredReconciliationRows = useMemo(() => {
    const query = itemSearch.trim().toLowerCase();
    const filtered = reconciliation.items.filter(row => {
      if (categoryFilter !== 'all' && row.category !== categoryFilter) {
        return false;
      }
      if (query) {
        const nameMatch = row.itemName.toLowerCase().includes(query);
        const categoryMatch = formatCategoryLabel(row.category).toLowerCase().includes(query);
        if (!nameMatch && !categoryMatch) return false;
      }
      return true;
    });

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      switch (sortBy) {
        case 'name': {
          const cmp = a.itemName.localeCompare(b.itemName, undefined, { sensitivity: 'base' });
          if (cmp !== 0) return cmp;
          return a.itemKey.localeCompare(b.itemKey);
        }
        case 'netChange': {
          if (b.netLoggedChange !== a.netLoggedChange) {
            return b.netLoggedChange - a.netLoggedChange;
          }
          return a.itemName.localeCompare(b.itemName, undefined, { sensitivity: 'base' });
        }
        case 'currentStock': {
          if (a.currentStock === null && b.currentStock === null) {
            return a.itemName.localeCompare(b.itemName, undefined, { sensitivity: 'base' });
          }
          if (a.currentStock === null) return 1;
          if (b.currentStock === null) return -1;
          if (b.currentStock !== a.currentStock) return b.currentStock - a.currentStock;
          return a.itemName.localeCompare(b.itemName, undefined, { sensitivity: 'base' });
        }
        case 'activity':
        default: {
          const aVol = a.deposited + a.used + a.retrievedOrGiven + a.loaned + a.returned;
          const bVol = b.deposited + b.used + b.retrievedOrGiven + b.loaned + b.returned;
          if (bVol !== aVol) return bVol - aVol;
          const aStock = a.currentStock ?? 0;
          const bStock = b.currentStock ?? 0;
          if (bStock !== aStock) return bStock - aStock;
          return a.itemName.localeCompare(b.itemName, undefined, { sensitivity: 'base' });
        }
      }
    });
    return sorted;
  }, [reconciliation.items, itemSearch, categoryFilter, sortBy]);

  const trackedItemOptions = useMemo(() => {
    const byKey = new Map<string, string>();
    for (const item of reconciliation.items) {
      if (!byKey.has(item.itemKey)) {
        byKey.set(item.itemKey, item.itemName);
      }
    }
    if (!byKey.has('xanax')) {
      byKey.set('xanax', 'Xanax');
    }
    return Array.from(byKey.entries())
      .map(([key, label]) => ({ key, label }))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
  }, [reconciliation.items]);

  const allMemberItemOptions = useMemo<ArmoryItemFilterOption[]>(
    () => [{ key: 'all', label: 'All Items' }, ...trackedItemOptions],
    [trackedItemOptions],
  );

  const selectedMemberItemLabel = useMemo(() => {
    const found = allMemberItemOptions.find(opt => opt.key === selectedMemberItemKey);
    return found ? found.label : 'All Items';
  }, [allMemberItemOptions, selectedMemberItemKey]);

  const fuzzyItemMatches = useMemo(
    () => fuzzyMatchArmoryItems(allMemberItemOptions, itemComboQuery),
    [allMemberItemOptions, itemComboQuery],
  );

  useEffect(() => {
    if (!itemComboOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (itemComboboxRef.current && !itemComboboxRef.current.contains(event.target as Node)) {
        setItemComboOpen(false);
        setItemComboQuery('');
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [itemComboOpen]);

  const selectMemberItem = (key: string) => {
    setSelectedMemberItemKey(key);
    setItemComboOpen(false);
    setItemComboQuery('');
    setItemComboActiveIndex(0);
  };

  const handleInspectItemActivity = (itemKey: string) => {
    selectMemberItem(itemKey);
    memberActivitySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const memberActivityRows = useMemo(() => {
    let fromTs: number | null = null;
    let toTs: number | null = null;

    if (memberTimeframe === '7d' || memberTimeframe === '30d') {
      const anchorTs = Math.floor(Date.now() / 1000);
      const days = memberTimeframe === '7d' ? 7 : 30;
      fromTs = anchorTs - days * 86_400;
      toTs = anchorTs;
    } else if (memberTimeframe === 'custom') {
      fromTs = parseUtcDateBoundary(customFromDate, false);
      toTs = parseUtcDateBoundary(customToDate, true);
    }

    return buildMemberResourceSummary(events, {
      itemKey: selectedMemberItemKey === 'all' ? null : selectedMemberItemKey,
      fromTs,
      toTs,
    });
  }, [events, selectedMemberItemKey, memberTimeframe, customFromDate, customToDate]);

  const permissionGuidance = syncState.error
    ? getPermissionErrorGuidance(syncState.error)
    : null;

  const cooldownSeconds =
    syncState.progress?.cooldownWaitMs && syncState.progress.cooldownWaitMs > 0
      ? Math.max(1, Math.ceil(syncState.progress.cooldownWaitMs / 1000))
      : null;

  const handleClearItemFilters = () => {
    setItemSearch('');
    setCategoryFilter('all');
  };

  return (
    <div className="space-y-6">
      {/* ── Section Header & Export Actions ── */}
      <div className="news-entry-header">
        <div className="space-y-1">
          <h2 className="text-xl sm:text-2xl font-bold text-base-content">
            Armory History &amp; Reconciliation
          </h2>
          <p className="news-byline">
            {readOnlySource === 'sample'
              ? 'Sample armory data · Full Item Movement & Current Stock Check'
              : readOnlySource === 'backup'
                ? 'Loaded from backup file · Full Item Movement & Current Stock Check'
                : 'Saved in this browser · Full Item Movement & Current Stock Check'}
          </p>
        </div>

        {showHistoryWorkspace && reconciliation.items.length > 0 && (onExportReconciliationCsv || onExportArmoryExcel) && (
          <div className="flex flex-wrap items-center gap-2">
            {onExportReconciliationCsv && (
              <button
                type="button"
                className={`btn btn-sm btn-outline min-h-11 gap-1.5 ${tableControlFocus}`}
                onClick={onExportReconciliationCsv}
              >
                <Icon name="download" />
                <span>Export Reconciliation CSV</span>
              </button>
            )}
            {onExportArmoryExcel && (
              <button
                type="button"
                className={`btn btn-sm btn-outline min-h-11 gap-1.5 ${tableControlFocus}`}
                onClick={onExportArmoryExcel}
              >
                <Icon name="download" />
                <span>Export Armory Excel (.xlsx)</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* ── (a) Persistence Gate when Browser Saving is OFF ── */}
      {!showHistoryWorkspace ? (
        <section
          aria-label="Browser saving required for full armory history"
          className="news-clipping space-y-4"
        >
          <div className="space-y-2">
            <h3 className="text-base sm:text-lg font-bold text-base-content">
              Turn on browser saving to load full armory history
            </h3>
            <p className="text-sm text-base-content">
              Loading your faction&apos;s full armory history requires saving entries in this browser
              so the heavy first load only happens once. Your saved entries stay right on this
              device, let you pause and resume anytime, and make future updates fast.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className={`btn btn-primary min-h-11 ${tableControlFocus}`}
              onClick={() => void onEnableBrowserSaving()}
            >
              Turn On Browser Saving
            </button>
            <button
              type="button"
              disabled
              className={`btn btn-outline min-h-11 ${tableControlFocus}`}
            >
              Load All Historical Data
            </button>
          </div>

          <p className="text-xs theme-text-muted">
            You can turn browser saving off or clear all saved data anytime. Current live stock and
            vault balances stay available in the other tabs even while browser saving is off.
          </p>
        </section>
      ) : (
        <>
          {/* ── (b) Historical Sync Controls ── */}
          <section aria-label="Historical armory sync controls" className="space-y-4">
            {/* Coverage Summary Strip */}
            <dl
              aria-label="Saved armory history coverage"
              className="grid grid-cols-1 sm:grid-cols-3 border-y-2 border-[var(--theme-border)] bg-[var(--theme-surface-raised)]"
            >
              <div className="min-w-0 p-3.5 sm:p-4 border-b sm:border-b-0 sm:border-r border-[var(--theme-separator)] space-y-1">
                <dt className="news-byline">Saved Entries</dt>
                <dd className="text-xl sm:text-2xl font-bold text-base-content ledger-num">
                  {savedEntryCount.toLocaleString('en-US')}
                </dd>
                <p className="text-xs theme-text-muted">
                  {savedEntryCount === 1
                    ? '1 saved armory log entry'
                    : `${savedEntryCount.toLocaleString('en-US')} saved armory log entries`}
                </p>
              </div>

              <div className="min-w-0 p-3.5 sm:p-4 border-b sm:border-b-0 sm:border-r border-[var(--theme-separator)] space-y-1">
                <dt className="news-byline">Date Range (TCT)</dt>
                <dd className="text-sm font-semibold text-base-content ledger-num break-words pt-1">
                  {oldestSyncedTs !== null && newestSyncedTs !== null
                    ? `${formatUtcTimestamp(oldestSyncedTs)} → ${formatUtcTimestamp(newestSyncedTs)}`
                    : 'No history saved yet'}
                </dd>
                <p className="text-xs theme-text-muted">
                  {oldestSyncedTs !== null
                    ? 'Oldest saved entry to newest saved entry'
                    : 'Start a historical load to save faction armory logs'}
                </p>
              </div>

              <div className="min-w-0 p-3.5 sm:p-4 space-y-1.5">
                <dt className="news-byline">Sync Status</dt>
                <dd className="pt-0.5">
                  <SyncCoverageStatusBadge
                    hasAnyHistory={hasAnyHistory}
                    fullHistoryComplete={fullHistoryComplete}
                  />
                </dd>
                <p className="text-xs theme-text-muted">
                  {fullHistoryComplete
                    ? 'All available history saved; check for new entries anytime.'
                    : hasAnyHistory
                      ? 'Earlier history still remains; resume whenever ready.'
                      : 'Ready to begin loading your faction armory log.'}
                </p>
              </div>
            </dl>

            {/* Rate-Limit Notice & Action Bar */}
            {readOnlySource ? (
              <div role="note" className="news-clipping text-sm text-base-content">
                {readOnlySource === 'sample'
                  ? 'Viewing sample armory history with fictional faction activity. No Torn requests or browser saving are used in sample mode.'
                  : 'Viewing saved armory history from your offline backup file. Connect your Torn API key and turn on browser saving whenever you want to pull newer entries from Torn.'}
              </div>
            ) : (
            <div className="news-clipping space-y-4">
              <p className="text-sm text-base-content">
                Busy factions can have thousands of armory entries. Loading runs gently (~45
                requests per minute) to stay well within Torn&apos;s limit, saves after every page,
                and can be paused or resumed anytime.
              </p>

              {!syncState.isRunning ? (
                <div className="flex flex-wrap items-center gap-3">
                  {!hasAnyHistory && !fullHistoryComplete && (
                    <button
                      type="button"
                      className={`btn btn-primary min-h-11 gap-1.5 ${tableControlFocus}`}
                      onClick={onStartOrResumeBackfill}
                    >
                      <Icon name="refresh" />
                      <span>Load All Historical Data</span>
                    </button>
                  )}

                  {hasAnyHistory && !fullHistoryComplete && (
                    <>
                      <button
                        type="button"
                        className={`btn btn-primary min-h-11 gap-1.5 ${tableControlFocus}`}
                        onClick={onStartOrResumeBackfill}
                      >
                        <Icon name="refresh" />
                        <span>Resume Historical Load</span>
                      </button>
                      <button
                        type="button"
                        className={`btn btn-outline min-h-11 ${tableControlFocus}`}
                        onClick={onCheckNewEntries}
                      >
                        Check for New Entries
                      </button>
                    </>
                  )}

                  {fullHistoryComplete && (
                    <>
                      <button
                        type="button"
                        className={`btn btn-primary min-h-11 gap-1.5 ${tableControlFocus}`}
                        onClick={onCheckNewEntries}
                      >
                        <Icon name="refresh" />
                        <span>Check for New Entries</span>
                      </button>
                      {onReloadFullHistory && (
                        <button
                          type="button"
                          className={`btn btn-outline min-h-11 ${tableControlFocus}`}
                          onClick={onReloadFullHistory}
                        >
                          Reload Full History
                        </button>
                      )}
                    </>
                  )}
                </div>
              ) : (
                <div
                  role="status"
                  aria-live="polite"
                  className="border border-[var(--theme-border)] bg-[var(--theme-surface-panel)] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <p className="text-sm font-semibold text-base-content">
                        {syncState.progress?.message ||
                          (syncState.mode === 'incremental'
                            ? 'Checking for new armory entries…'
                            : 'Loading historical armory entries…')}
                      </p>
                      <p className="text-xs theme-text-muted ledger-num">
                        Pages loaded:{' '}
                        {(syncState.progress?.pagesLoaded ?? 0).toLocaleString('en-US')} · Entries
                        saved:{' '}
                        {(syncState.progress?.totalSavedEvents ?? savedEntryCount).toLocaleString(
                          'en-US',
                        )}{' '}
                        · Oldest date reached:{' '}
                        {formatUtcTimestamp(
                          syncState.progress?.oldestTsReached ?? oldestSyncedTs,
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        className={`btn btn-sm btn-outline min-h-11 ${tableControlFocus}`}
                        onClick={onPauseBackfill}
                      >
                        Pause
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm btn-outline min-h-11 ${tableControlFocus}`}
                        onClick={onStopBackfill}
                      >
                        Stop
                      </button>
                    </div>
                  </div>

                  {cooldownSeconds !== null && (
                    <p className="text-xs font-medium text-[var(--color-warning)] ledger-num">
                      Torn asked us to slow down. Waiting {cooldownSeconds}{' '}
                      {cooldownSeconds === 1 ? 'second' : 'seconds'} before loading the next page…
                    </p>
                  )}
                </div>
              )}

              {/* Sync Error Banner (Preserves Existing Data) */}
              {syncState.error != null && (
                <div
                  role="alert"
                  className="border border-[var(--color-error)] bg-[var(--theme-surface-panel)] p-4 space-y-2.5"
                >
                  {permissionGuidance ? (
                    <>
                      <p className="text-sm font-bold text-error">{permissionGuidance.title}</p>
                      <p className="text-sm text-base-content">{permissionGuidance.message}</p>
                      <p className="text-xs theme-text-muted">
                        Your saved key and existing armory history were kept untouched.
                      </p>
                      <div>
                        <a
                          href={permissionGuidance.createKeyUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`btn btn-sm btn-outline min-h-11 ${tableControlFocus}`}
                        >
                          {permissionGuidance.ctaLabel}
                        </a>
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="text-sm font-semibold text-error">
                        {formatSyncErrorMessage(syncState.error)}
                      </p>
                      <p className="text-xs theme-text-muted">
                        All previously saved armory entries were kept safely in this browser.
                      </p>
                    </>
                  )}
                </div>
              )}
            </div>
            )}
          </section>

          {/* ── (c) Per-Item Reconciliation Table ── */}
          <section aria-labelledby={`${idPrefix}-reconciliation-heading`} className="space-y-4">
            <div className="space-y-1">
              <h3
                id={`${idPrefix}-reconciliation-heading`}
                className="text-lg sm:text-xl font-bold text-base-content"
              >
                Per-Item Reconciliation
              </h3>
              <p className="text-xs sm:text-sm theme-text-muted">
                Compares saved armory deposits, uses, retrievals, gifts, and gear loans against
                current live armory stock.
              </p>
            </div>

            {/* Filter & Sort Controls */}
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[13rem] space-y-1">
                <label
                  htmlFor={itemSearchId}
                  className="block text-xs font-semibold uppercase tracking-wider theme-text-muted"
                >
                  Search items
                </label>
                <input
                  id={itemSearchId}
                  type="search"
                  value={itemSearch}
                  onChange={event => setItemSearch(event.target.value)}
                  placeholder="Search by item name or category…"
                  className={`input input-bordered w-full min-h-11 bg-[var(--theme-input-bg)] ${tableControlFocus}`}
                />
              </div>

              <div className="min-w-[10.5rem] space-y-1">
                <label
                  htmlFor={categoryFilterId}
                  className="block text-xs font-semibold uppercase tracking-wider theme-text-muted"
                >
                  Category
                </label>
                <select
                  id={categoryFilterId}
                  value={categoryFilter}
                  onChange={event => setCategoryFilter(event.target.value as CategoryFilterValue)}
                  className={`select select-bordered w-full min-h-11 bg-[var(--theme-input-bg)] ${tableControlFocus}`}
                >
                  {CATEGORY_FILTER_OPTIONS.map(option => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="min-w-[11rem] space-y-1">
                <label
                  htmlFor={sortSelectId}
                  className="block text-xs font-semibold uppercase tracking-wider theme-text-muted"
                >
                  Sort by
                </label>
                <select
                  id={sortSelectId}
                  value={sortBy}
                  onChange={event => setSortBy(event.target.value as ReconciliationSortOption)}
                  className={`select select-bordered w-full min-h-11 bg-[var(--theme-input-bg)] ${tableControlFocus}`}
                >
                  {SORT_OPTIONS.map(option => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>

              {hasActiveItemFilters && (
                <button
                  type="button"
                  onClick={handleClearItemFilters}
                  className={`btn btn-sm btn-outline min-h-11 ${tableControlFocus}`}
                >
                  Clear Filters
                </button>
              )}
            </div>

            {filteredReconciliationRows.length === 0 ? (
              <div className="news-clipping text-center py-8 space-y-3">
                <p className="text-base font-semibold text-base-content">
                  {hasActiveItemFilters
                    ? 'No items match your current search or category filter.'
                    : 'No armory history or live items to compare yet.'}
                </p>
                {hasActiveItemFilters && (
                  <button
                    type="button"
                    className={`btn btn-sm btn-outline min-h-11 ${tableControlFocus}`}
                    onClick={handleClearItemFilters}
                  >
                    Clear Filters
                  </button>
                )}
              </div>
            ) : (
              <>
                {/* Desktop Reconciliation Table with Opaque Sticky First Column */}
                <div className="hidden md:block overflow-x-auto border border-[var(--theme-separator)] bg-base-100">
                  <table className="table table-sm w-full">
                    <caption className="sr-only">
                      Per-item armory movement and current stock reconciliation
                    </caption>
                    <thead>
                      <tr>
                        <th
                          scope="col"
                          className="sticky left-0 z-20 min-w-[12.5rem] bg-[var(--theme-surface-panel)] border-r border-[var(--theme-separator)] shadow-[inset_-1px_0_0_var(--theme-separator)] text-left text-xs uppercase tracking-wider text-base-content whitespace-nowrap"
                        >
                          Item
                        </th>
                        <th
                          scope="col"
                          className="text-right text-xs uppercase tracking-wider text-base-content whitespace-nowrap"
                        >
                          Deposited
                        </th>
                        <th
                          scope="col"
                          className="text-right text-xs uppercase tracking-wider text-base-content whitespace-nowrap"
                        >
                          Used
                        </th>
                        <th
                          scope="col"
                          className="text-right text-xs uppercase tracking-wider text-base-content whitespace-nowrap"
                        >
                          Retrieved / Given
                        </th>
                        <th
                          scope="col"
                          className="text-right text-xs uppercase tracking-wider text-base-content whitespace-nowrap"
                        >
                          Loaned / Returned
                        </th>
                        <th
                          scope="col"
                          className="text-right text-xs uppercase tracking-wider text-base-content whitespace-nowrap"
                        >
                          Net Logged Change
                        </th>
                        <th
                          scope="col"
                          className="text-right text-xs uppercase tracking-wider text-base-content whitespace-nowrap"
                        >
                          Current Stock
                        </th>
                        <th
                          scope="col"
                          className="text-left text-xs uppercase tracking-wider text-base-content whitespace-nowrap"
                        >
                          Status
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredReconciliationRows.map(row => (
                        <ReconciliationDesktopRow
                          key={row.itemKey}
                          row={row}
                          onSelectItem={handleInspectItemActivity}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Stacked Broadsheet Cards */}
                <ul className="md:hidden space-y-3" aria-label="Per-item reconciliation list">
                  {filteredReconciliationRows.map(row => (
                    <li
                      key={row.itemKey}
                      className="border border-[var(--theme-border)] bg-base-100 p-3.5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => handleInspectItemActivity(row.itemKey)}
                            title={`View member activity for ${row.itemName}`}
                            className={`text-left font-semibold text-base-content break-words underline decoration-dotted underline-offset-4 hover:text-primary hover:decoration-solid transition-colors cursor-pointer ${tableControlFocus}`}
                          >
                            {row.itemName}
                          </button>
                          <p className="text-xs theme-text-muted">
                            {formatCategoryLabel(row.category)}
                          </p>
                        </div>
                        <ReconciliationStatusBadge
                          status={row.status}
                          impliedStartingStock={row.impliedStartingStock}
                        />
                      </div>

                      <dl className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--theme-separator)] text-xs">
                        <div>
                          <dt className="theme-text-muted">Deposited</dt>
                          <dd className="ledger-num font-semibold text-base-content">
                            {row.deposited.toLocaleString('en-US')}
                          </dd>
                        </div>
                        <div>
                          <dt className="theme-text-muted">Used</dt>
                          <dd className="ledger-num font-semibold text-base-content">
                            {row.used.toLocaleString('en-US')}
                          </dd>
                        </div>
                        <div>
                          <dt className="theme-text-muted">Retrieved / Given</dt>
                          <dd className="ledger-num text-base-content">
                            {row.retrievedOrGiven.toLocaleString('en-US')}
                          </dd>
                        </div>
                        <div>
                          <dt className="theme-text-muted">Loaned / Returned</dt>
                          <dd className="ledger-num text-base-content">
                            {row.loaned.toLocaleString('en-US')} /{' '}
                            {row.returned.toLocaleString('en-US')}
                            {row.consumedTemporary > 0 && (
                              <span className="block text-[11px] theme-text-muted">
                                {row.consumedTemporary.toLocaleString('en-US')} used in fights
                              </span>
                            )}
                          </dd>
                        </div>
                        <div>
                          <dt className="theme-text-muted">Net Logged Change</dt>
                          <dd className="ledger-num font-semibold text-base-content">
                            {formatSignedInteger(row.netLoggedChange)}
                          </dd>
                        </div>
                        <div>
                          <dt className="theme-text-muted">Current Stock</dt>
                          <dd className="ledger-num font-semibold text-base-content">
                            {row.currentStock !== null
                              ? `${row.currentStock.toLocaleString('en-US')} (${(row.currentAvailable ?? 0).toLocaleString('en-US')} avail / ${(row.currentLoaned ?? 0).toLocaleString('en-US')} loaned)`
                              : '—'}
                          </dd>
                        </div>
                      </dl>
                    </li>
                  ))}
                </ul>
              </>
            )}

            <p className="text-xs theme-text-muted">
              Loaned weapons and armor stay faction-owned; loaned temporary items that were neither
              returned nor still on loan are counted as used in fights. Status compares Current
              Stock against Net Logged Change: <strong>Reconciled</strong> means an exact match,{' '}
              <strong>+N before logs</strong> means items already on hand before the oldest saved
              log, and <strong>Needs review</strong> means more left than logs show entering
              {reconciliation.otherEvents.length > 0
                ? ' (check Unclassified Entries below).'
                : '.'}
            </p>
          </section>

          {/* ── (d) By-Member Resource Activity View ── */}
          <section
            ref={memberActivitySectionRef}
            aria-labelledby={`${idPrefix}-member-activity-heading`}
            className="space-y-4 scroll-mt-6"
          >
            <div className="space-y-1">
              <h3
                id={`${idPrefix}-member-activity-heading`}
                className="text-lg sm:text-xl font-bold text-base-content"
              >
                Member Resource Activity
              </h3>
              <p className="text-xs sm:text-sm theme-text-muted">
                See who used, took, deposited, or borrowed faction armory items over any saved
                timeframe. Click any item in the table above or search below.
              </p>
            </div>

            <div className="space-y-3">
              {/* Quick Item Pills */}
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Quick item filter">
                <button
                  type="button"
                  aria-pressed={selectedMemberItemKey === 'all'}
                  onClick={() => selectMemberItem('all')}
                  className={`btn btn-sm min-h-11 ${
                    selectedMemberItemKey === 'all' ? 'btn-primary' : 'btn-outline'
                  } ${tableControlFocus}`}
                >
                  All Items
                </button>
                <button
                  type="button"
                  aria-pressed={selectedMemberItemKey === 'xanax'}
                  onClick={() => selectMemberItem('xanax')}
                  className={`btn btn-sm min-h-11 ${
                    selectedMemberItemKey === 'xanax' ? 'btn-primary' : 'btn-outline'
                  } ${tableControlFocus}`}
                >
                  Xanax
                </button>
              </div>

              {/* Fuzzy-Searchable Item Combobox & Timeframe Selector */}
              <div className="flex flex-wrap items-end gap-3">
                <div ref={itemComboboxRef} className="relative min-w-[14rem] flex-1 space-y-1">
                  <label
                    htmlFor={memberItemSelectId}
                    className="block text-xs font-semibold uppercase tracking-wider theme-text-muted"
                  >
                    Item (type to search)
                  </label>
                  <div className="relative flex items-center">
                    <input
                      ref={itemComboboxInputRef}
                      id={memberItemSelectId}
                      type="text"
                      role="combobox"
                      aria-expanded={itemComboOpen}
                      aria-controls={memberItemListboxId}
                      aria-autocomplete="list"
                      aria-activedescendant={
                        itemComboOpen && fuzzyItemMatches[itemComboActiveIndex]
                          ? `${memberItemListboxId}-opt-${itemComboActiveIndex}`
                          : undefined
                      }
                      value={itemComboOpen ? itemComboQuery : selectedMemberItemLabel}
                      placeholder={`Filter items (current: ${selectedMemberItemLabel})…`}
                      onFocus={() => {
                        setItemComboOpen(true);
                        setItemComboQuery('');
                        setItemComboActiveIndex(0);
                      }}
                      onClick={() => {
                        if (!itemComboOpen) {
                          setItemComboOpen(true);
                          setItemComboQuery('');
                          setItemComboActiveIndex(0);
                        }
                      }}
                      onChange={event => {
                        setItemComboOpen(true);
                        setItemComboQuery(event.target.value);
                        setItemComboActiveIndex(0);
                      }}
                      onKeyDown={event => {
                        if (event.key === 'ArrowDown') {
                          event.preventDefault();
                          if (!itemComboOpen) {
                            setItemComboOpen(true);
                            setItemComboActiveIndex(0);
                          } else if (fuzzyItemMatches.length > 0) {
                            setItemComboActiveIndex(prev => (prev + 1) % fuzzyItemMatches.length);
                          }
                        } else if (event.key === 'ArrowUp') {
                          event.preventDefault();
                          if (!itemComboOpen) {
                            setItemComboOpen(true);
                            setItemComboActiveIndex(Math.max(0, fuzzyItemMatches.length - 1));
                          } else if (fuzzyItemMatches.length > 0) {
                            setItemComboActiveIndex(
                              prev => (prev - 1 + fuzzyItemMatches.length) % fuzzyItemMatches.length,
                            );
                          }
                        } else if (event.key === 'Enter' && itemComboOpen) {
                          event.preventDefault();
                          const chosen = fuzzyItemMatches[itemComboActiveIndex] ?? fuzzyItemMatches[0];
                          if (chosen) {
                            selectMemberItem(chosen.key);
                          }
                        } else if (event.key === 'Escape') {
                          setItemComboOpen(false);
                          setItemComboQuery('');
                          itemComboboxInputRef.current?.blur();
                        }
                      }}
                      className={`input input-bordered w-full min-h-11 pr-16 bg-[var(--theme-input-bg)] ${tableControlFocus}`}
                    />
                    {(selectedMemberItemKey !== 'all' || itemComboQuery.length > 0) && (
                      <button
                        type="button"
                        aria-label="Reset item filter to All Items"
                        onClick={() => selectMemberItem('all')}
                        className="absolute right-8 px-1.5 py-1 text-xs theme-text-muted hover:text-base-content cursor-pointer"
                      >
                        ×
                      </button>
                    )}
                    <button
                      type="button"
                      tabIndex={-1}
                      aria-label={itemComboOpen ? 'Close item list' : 'Open item list'}
                      onClick={() => {
                        if (itemComboOpen) {
                          setItemComboOpen(false);
                          setItemComboQuery('');
                        } else {
                          setItemComboOpen(true);
                          setItemComboQuery('');
                          setItemComboActiveIndex(0);
                          itemComboboxInputRef.current?.focus();
                        }
                      }}
                      className="absolute right-2 px-1 py-1 text-xs theme-text-muted hover:text-base-content cursor-pointer"
                    >
                      ▾
                    </button>
                  </div>

                  {itemComboOpen && (
                    <ul
                      id={memberItemListboxId}
                      role="listbox"
                      aria-label="Filter member activity by item"
                      className="absolute left-0 right-0 z-30 mt-1 max-h-64 overflow-y-auto border border-[var(--theme-border)] bg-[var(--theme-surface-panel)] shadow-lg divide-y divide-[var(--theme-separator)]"
                    >
                      {fuzzyItemMatches.length === 0 ? (
                        <li className="px-3 py-2.5 text-xs theme-text-muted">
                          No matching items for &ldquo;{itemComboQuery}&rdquo;
                        </li>
                      ) : (
                        fuzzyItemMatches.map((item, idx) => {
                          const isSelected = item.key === selectedMemberItemKey;
                          const isActive = idx === itemComboActiveIndex;
                          return (
                            <li
                              key={item.key}
                              id={`${memberItemListboxId}-opt-${idx}`}
                              role="option"
                              aria-selected={isSelected}
                              onMouseDown={event => {
                                event.preventDefault();
                                selectMemberItem(item.key);
                              }}
                              onMouseEnter={() => setItemComboActiveIndex(idx)}
                              className={`cursor-pointer px-3 py-2 text-sm flex items-center justify-between gap-2 ${
                                isActive
                                  ? 'bg-[var(--color-primary)] text-[var(--color-primary-content)] font-semibold'
                                  : isSelected
                                    ? 'bg-[var(--theme-surface-raised)] text-base-content font-semibold'
                                    : 'text-base-content hover:bg-[var(--theme-surface-raised)]'
                              }`}
                            >
                              <span className="truncate">{item.label}</span>
                              {isSelected && (
                                <span className="text-[11px] uppercase tracking-wider shrink-0">
                                  Selected
                                </span>
                              )}
                            </li>
                          );
                        })
                      )}
                    </ul>
                  )}
                </div>

                <div className="min-w-[11rem] space-y-1">
                  <label
                    htmlFor={memberTimeframeId}
                    className="block text-xs font-semibold uppercase tracking-wider theme-text-muted"
                  >
                    Timeframe
                  </label>
                  <select
                    id={memberTimeframeId}
                    value={memberTimeframe}
                    onChange={event =>
                      setMemberTimeframe(event.target.value as MemberTimeframeOption)
                    }
                    className={`select select-bordered w-full min-h-11 bg-[var(--theme-input-bg)] ${tableControlFocus}`}
                  >
                    {MEMBER_TIMEFRAME_OPTIONS.map(option => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>

                {memberTimeframe === 'custom' && (
                  <>
                    <div className="min-w-[10.5rem] space-y-1">
                      <label
                        htmlFor={customFromId}
                        className="block text-xs font-semibold uppercase tracking-wider theme-text-muted"
                      >
                        From date (TCT)
                      </label>
                      <input
                        id={customFromId}
                        type="date"
                        value={customFromDate}
                        onChange={event => setCustomFromDate(event.target.value)}
                        className={`input input-bordered w-full min-h-11 bg-[var(--theme-input-bg)] ${tableControlFocus}`}
                      />
                    </div>
                    <div className="min-w-[10.5rem] space-y-1">
                      <label
                        htmlFor={customToId}
                        className="block text-xs font-semibold uppercase tracking-wider theme-text-muted"
                      >
                        To date (TCT)
                      </label>
                      <input
                        id={customToId}
                        type="date"
                        value={customToDate}
                        onChange={event => setCustomToDate(event.target.value)}
                        className={`input input-bordered w-full min-h-11 bg-[var(--theme-input-bg)] ${tableControlFocus}`}
                      />
                    </div>
                  </>
                )}
              </div>
            </div>

            {memberActivityRows.length === 0 ? (
              <div className="news-clipping text-center py-6">
                <p className="text-sm font-semibold text-base-content">
                  No member armory activity found for the selected item and timeframe.
                </p>
              </div>
            ) : (
              <>
                <div className="hidden md:block overflow-x-auto border border-[var(--theme-separator)] bg-base-100">
                  <table className="table table-sm w-full">
                    <caption className="sr-only">Member armory resource activity</caption>
                    <thead>
                      <tr>
                        <th
                          scope="col"
                          className="sticky left-0 z-20 min-w-[11.5rem] bg-[var(--theme-surface-panel)] border-r border-[var(--theme-separator)] shadow-[inset_-1px_0_0_var(--theme-separator)] text-left text-xs uppercase tracking-wider text-base-content whitespace-nowrap"
                        >
                          Member
                        </th>
                        <th
                          scope="col"
                          className="text-right text-xs uppercase tracking-wider text-base-content whitespace-nowrap"
                        >
                          Used
                        </th>
                        <th
                          scope="col"
                          className="text-right text-xs uppercase tracking-wider text-base-content whitespace-nowrap"
                        >
                          Retrieved / Given
                        </th>
                        <th
                          scope="col"
                          className="text-right text-xs uppercase tracking-wider text-base-content whitespace-nowrap"
                        >
                          Deposited
                        </th>
                        <th
                          scope="col"
                          className="text-right text-xs uppercase tracking-wider text-base-content whitespace-nowrap"
                        >
                          Loaned
                        </th>
                        <th
                          scope="col"
                          className="text-right text-xs uppercase tracking-wider text-base-content whitespace-nowrap"
                        >
                          Returned
                        </th>
                        <th
                          scope="col"
                          className="text-right text-xs uppercase tracking-wider text-base-content whitespace-nowrap"
                        >
                          Net Taken
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {memberActivityRows.map(member => {
                        const rowKey =
                          member.memberId !== null
                            ? `id:${member.memberId}`
                            : `name:${member.memberName}`;
                        return (
                          <tr
                            key={rowKey}
                            className="group hover:bg-[var(--theme-surface-raised)]"
                          >
                            <th
                              scope="row"
                              className="sticky left-0 z-10 min-w-[11.5rem] [overflow-wrap:break-word] bg-[var(--theme-surface-panel)] group-hover:bg-[var(--theme-surface-raised)] border-r border-[var(--theme-separator)] shadow-[inset_-1px_0_0_var(--theme-separator)] text-left font-medium text-base-content"
                            >
                              <div className="flex flex-wrap items-baseline gap-x-2">
                                <span>{member.memberName}</span>
                                {member.memberId !== null && (
                                  <span className="text-xs theme-text-muted ledger-num">
                                    [{member.memberId}]
                                  </span>
                                )}
                              </div>
                            </th>
                            <td className="text-right ledger-num whitespace-nowrap">
                              {member.used.toLocaleString('en-US')}
                            </td>
                            <td className="text-right ledger-num whitespace-nowrap">
                              {member.retrievedOrGiven.toLocaleString('en-US')}
                            </td>
                            <td className="text-right ledger-num whitespace-nowrap">
                              {member.deposited.toLocaleString('en-US')}
                            </td>
                            <td className="text-right ledger-num whitespace-nowrap">
                              {member.loaned.toLocaleString('en-US')}
                            </td>
                            <td className="text-right ledger-num whitespace-nowrap">
                              {member.returned.toLocaleString('en-US')}
                            </td>
                            <td className="text-right ledger-num font-semibold text-base-content whitespace-nowrap">
                              {formatSignedInteger(member.netTaken)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <ul className="md:hidden space-y-2.5" aria-label="Member resource activity list">
                  {memberActivityRows.map(member => {
                    const rowKey =
                      member.memberId !== null
                        ? `id:${member.memberId}`
                        : `name:${member.memberName}`;
                    return (
                      <li
                        key={rowKey}
                        className="border border-[var(--theme-border)] bg-base-100 p-3.5 space-y-2"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <p className="font-semibold text-base-content break-words">
                            {member.memberName}
                          </p>
                          {member.memberId !== null && (
                            <span className="text-xs theme-text-muted ledger-num">
                              [{member.memberId}]
                            </span>
                          )}
                        </div>
                        <dl className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--theme-separator)] text-xs">
                          <div>
                            <dt className="theme-text-muted">Used</dt>
                            <dd className="ledger-num font-semibold text-base-content">
                              {member.used.toLocaleString('en-US')}
                            </dd>
                          </div>
                          <div>
                            <dt className="theme-text-muted">Retrieved / Given</dt>
                            <dd className="ledger-num font-semibold text-base-content">
                              {member.retrievedOrGiven.toLocaleString('en-US')}
                            </dd>
                          </div>
                          <div>
                            <dt className="theme-text-muted">Deposited</dt>
                            <dd className="ledger-num text-base-content">
                              {member.deposited.toLocaleString('en-US')}
                            </dd>
                          </div>
                          <div>
                            <dt className="theme-text-muted">Loaned</dt>
                            <dd className="ledger-num text-base-content">
                              {member.loaned.toLocaleString('en-US')}
                            </dd>
                          </div>
                          <div>
                            <dt className="theme-text-muted">Returned</dt>
                            <dd className="ledger-num text-base-content">
                              {member.returned.toLocaleString('en-US')}
                            </dd>
                          </div>
                          <div>
                            <dt className="theme-text-muted">Net Taken</dt>
                            <dd className="ledger-num font-semibold text-base-content">
                              {formatSignedInteger(member.netTaken)}
                            </dd>
                          </div>
                        </dl>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </section>

          {/* ── (e) Unclassified Entries Drawer ── */}
          {reconciliation.otherEvents.length > 0 && (
            <details className="border border-[var(--theme-separator)] bg-[var(--theme-surface-raised)]">
              <summary
                className={`cursor-pointer select-none px-4 py-3 min-h-11 flex flex-wrap items-center justify-between gap-2 text-sm font-semibold text-base-content ${tableControlFocus}`}
              >
                <span>
                  Unclassified Entries ({reconciliation.otherEvents.length.toLocaleString('en-US')})
                </span>
                <span className="text-xs font-normal theme-text-muted">
                  {reconciliation.otherEvents.length === 1
                    ? '1 armory log line not matched to a standard move'
                    : `${reconciliation.otherEvents.length.toLocaleString('en-US')} armory log lines not matched to standard moves`}
                </span>
              </summary>

              <div className="border-t border-[var(--theme-separator)] bg-base-100 p-4 space-y-3">
                <p className="text-xs theme-text-muted">
                  These log lines are kept here verbatim as plain text so nothing from your faction
                  armory history is hidden.
                </p>
                <ul className="divide-y divide-[var(--theme-separator)] text-xs sm:text-sm">
                  {reconciliation.otherEvents.map(event => (
                    <li
                      key={event.id}
                      className="py-2 flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3"
                    >
                      <span className="ledger-num theme-text-muted whitespace-nowrap shrink-0">
                        {formatUtcTimestamp(event.timestamp)}
                      </span>
                      <span className="text-base-content break-words">{event.rawText}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </details>
          )}
        </>
      )}
    </div>
  );
}

function ReconciliationDesktopRow({
  row,
  onSelectItem,
}: {
  row: ArmoryReconciliationRow;
  onSelectItem: (itemKey: string) => void;
}) {
  return (
    <tr className="group hover:bg-[var(--theme-surface-raised)]">
      <th
        scope="row"
        className="sticky left-0 z-10 min-w-[12.5rem] [overflow-wrap:break-word] bg-[var(--theme-surface-panel)] group-hover:bg-[var(--theme-surface-raised)] border-r border-[var(--theme-separator)] shadow-[inset_-1px_0_0_var(--theme-separator)] text-left font-medium text-base-content"
      >
        <div className="space-y-0.5">
          <div>
            <button
              type="button"
              onClick={() => onSelectItem(row.itemKey)}
              title={`View member activity for ${row.itemName}`}
              className={`text-left font-medium text-base-content underline decoration-dotted underline-offset-4 hover:text-primary hover:decoration-solid transition-colors cursor-pointer ${tableControlFocus}`}
            >
              {row.itemName}
            </button>
          </div>
          <div className="text-xs font-normal theme-text-muted">
            {formatCategoryLabel(row.category)}
          </div>
        </div>
      </th>
      <td className="text-right ledger-num whitespace-nowrap">
        {row.deposited.toLocaleString('en-US')}
      </td>
      <td className="text-right ledger-num whitespace-nowrap">
        {row.used.toLocaleString('en-US')}
      </td>
      <td
        className="text-right ledger-num whitespace-nowrap"
        title={
          row.retrieved > 0 || row.given > 0
            ? `${row.retrieved.toLocaleString('en-US')} retrieved, ${row.given.toLocaleString('en-US')} given`
            : undefined
        }
      >
        {row.retrievedOrGiven.toLocaleString('en-US')}
      </td>
      <td className="text-right ledger-num whitespace-nowrap">
        <div className="space-y-0.5">
          <div>
            {row.loaned.toLocaleString('en-US')} / {row.returned.toLocaleString('en-US')}
          </div>
          {row.consumedTemporary > 0 && (
            <div className="text-[11px] theme-text-muted">
              {row.consumedTemporary.toLocaleString('en-US')} used in fights
            </div>
          )}
        </div>
      </td>
      <td className="text-right ledger-num font-semibold text-base-content whitespace-nowrap">
        {formatSignedInteger(row.netLoggedChange)}
      </td>
      <td className="text-right ledger-num whitespace-nowrap">
        {row.currentStock !== null ? (
          <div className="space-y-0.5">
            <div className="font-semibold text-base-content">
              {row.currentStock.toLocaleString('en-US')}
            </div>
            <div className="text-[11px] theme-text-muted">
              {(row.currentAvailable ?? 0).toLocaleString('en-US')} avail /{' '}
              {(row.currentLoaned ?? 0).toLocaleString('en-US')} loaned
            </div>
          </div>
        ) : (
          '—'
        )}
      </td>
      <td className="whitespace-nowrap">
        <ReconciliationStatusBadge
          status={row.status}
          impliedStartingStock={row.impliedStartingStock}
        />
      </td>
    </tr>
  );
}
