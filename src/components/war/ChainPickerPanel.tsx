import { useId, useMemo } from 'react';
import {
  classifyChainsForWar,
  formatChainTimestampTct,
  MIN_COMPLETED_CHAIN_LENGTH,
  type ChainBoundaryStatus,
  type ChainSelectionViewMode,
  type OutsideHitSelectionConfig,
  type OutsideHitSimpleMode,
  type WarTimeWindow,
} from '../../lib/chain-selection';
import { tableControlFocus } from '../../lib/table-accessibility-controls';
import type {
  ChainLoadEntry,
  FactionChainSummary,
  ProgressiveChainLoadState,
} from '../../lib/torn-client';

export interface ChainPickerPanelProps {
  chains: readonly FactionChainSummary[];
  warWindow?: WarTimeWindow | null;
  selection: OutsideHitSelectionConfig;
  onChangeSelection: (next: OutsideHitSelectionConfig) => void;
  loadState?: ProgressiveChainLoadState | null;
  onRetryFailedChains?: () => void;
  className?: string;
}

function boundaryBadgeText(status: ChainBoundaryStatus): string | null {
  switch (status) {
    case 'crosses-start':
      return 'Crosses war start';
    case 'crosses-end':
      return 'Crosses war end';
    case 'spans-war':
      return 'Spans war window';
    default:
      return null;
  }
}

function loadStatusBadge(entry: ChainLoadEntry | undefined): { label: string; cls: string } | null {
  if (!entry) return null;
  switch (entry.status) {
    case 'loading':
      return { label: 'Updating…', cls: 'badge-info' };
    case 'loaded':
      return { label: 'Loaded', cls: 'badge-success' };
    case 'error':
      return { label: 'Failed', cls: 'badge-error' };
    case 'mismatched':
      return { label: 'Mismatched', cls: 'badge-warning' };
    default:
      return { label: 'Queued', cls: 'badge-ghost' };
  }
}

export function ChainPickerPanel({
  chains,
  warWindow = null,
  selection,
  onChangeSelection,
  loadState = null,
  onRetryFailedChains,
  className = '',
}: ChainPickerPanelProps) {
  const idPrefix = useId();

  const classified = useMemo(
    () => classifyChainsForWar(chains, warWindow, selection),
    [chains, warWindow, selection],
  );

  const completedWarChains = useMemo(
    () => classified.filter((c) => c.isCompletedChain && c.overlapsWar),
    [classified],
  );

  const excludedShortCount = useMemo(
    () => classified.filter((c) => !c.isCompletedChain && c.overlapsWar).length,
    [classified],
  );

  const loadEntryById = useMemo(() => {
    const map = new Map<number, ChainLoadEntry>();
    if (loadState) {
      for (const entry of loadState.entries) {
        map.set(entry.summary.id, entry);
      }
    }
    return map;
  }, [loadState]);

  const failedEntries = useMemo(
    () =>
      (loadState?.entries ?? []).filter(
        (entry) => entry.status === 'error' || entry.status === 'mismatched',
      ),
    [loadState],
  );

  const setViewMode = (viewMode: ChainSelectionViewMode) => {
    onChangeSelection({ ...selection, viewMode });
  };

  const setSimpleMode = (simpleMode: OutsideHitSimpleMode) => {
    onChangeSelection({ ...selection, viewMode: 'simple', simpleMode });
  };

  const toggleChain = (chainId: number, checked: boolean) => {
    onChangeSelection({
      ...selection,
      viewMode: 'fine-tune',
      selectedChainIds: {
        ...selection.selectedChainIds,
        [chainId]: checked,
      },
    });
  };

  const setAllChains = (checked: boolean) => {
    const nextMap: Record<number, boolean> = { ...selection.selectedChainIds };
    for (const chain of completedWarChains) {
      nextMap[chain.chainId] = checked;
    }
    onChangeSelection({
      ...selection,
      viewMode: 'fine-tune',
      selectedChainIds: nextMap,
    });
  };

  const selectedCount = completedWarChains.filter((c) => c.selected).length;

  return (
    <section
      aria-label="Outside-hit chain picker"
      className={`card border border-base-300 bg-base-100 shadow-sm ${className}`.trim()}
    >
      <div className="card-body gap-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-base-300 pb-3">
          <div>
            <h2 className="text-lg font-bold text-base-content">Outside-Hit Chain Picker</h2>
            <p className="text-xs text-base-content/75">
              Choose whether to count completed chains of {MIN_COMPLETED_CHAIN_LENGTH}+ hits, all
              outside hits, or specific chains.
            </p>
          </div>

          <div role="tablist" aria-label="Outside-hit selection mode" className="join">
            <button
              type="button"
              role="tab"
              aria-selected={selection.viewMode === 'simple'}
              className={`btn btn-sm join-item ${
                selection.viewMode === 'simple' ? 'btn-primary' : 'btn-outline'
              } ${tableControlFocus}`}
              onClick={() => setViewMode('simple')}
            >
              Simple
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={selection.viewMode === 'fine-tune'}
              className={`btn btn-sm join-item ${
                selection.viewMode === 'fine-tune' ? 'btn-primary' : 'btn-outline'
              } ${tableControlFocus}`}
              onClick={() => setViewMode('fine-tune')}
            >
              Fine-tune ({completedWarChains.length})
            </button>
          </div>
        </div>

        {/* Progressive chain loading indicator */}
        {loadState?.isLoading && (
          <div
            role="status"
            aria-live="polite"
            className="news-clipping flex flex-wrap items-center justify-between gap-2 border-primary text-xs"
            data-testid="chains-loading-banner"
          >
            <div className="flex items-center gap-2 font-semibold text-base-content">
              <span className="loading loading-spinner loading-xs text-primary" aria-hidden="true" />
              <span>
                Updating <strong>Outside Hits</strong> and <strong>Total Hits</strong> — loading
                chain reports ({loadState.completedCount} / {loadState.total})…
              </span>
            </div>
            <span className="font-mono tabular-nums text-base-content/75">
              War summary remains available
            </span>
          </div>
        )}

        {/* Per-chain warning & retry banner for failed or mismatched reports */}
        {failedEntries.length > 0 && (
          <div
            role="alert"
            className="news-clipping space-y-2 border-error text-xs"
            data-testid="chains-failure-banner"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-error">
                {failedEntries.length}{' '}
                {failedEntries.length === 1 ? 'chain report failed or mismatched' : 'chain reports failed or mismatched'}
                {' — affected outside-hit counts are not estimated.'}
              </p>

              {onRetryFailedChains && (
                <button
                  type="button"
                  disabled={Boolean(loadState?.isLoading)}
                  className={`btn btn-error btn-outline btn-xs ${tableControlFocus}`}
                  onClick={onRetryFailedChains}
                >
                  Retry failed chains
                </button>
              )}
            </div>

            <ul className="list-disc space-y-1 pl-5 text-base-content/85">
              {failedEntries.map((entry) => (
                <li key={entry.summary.id}>
                  <span className="font-mono font-semibold">Chain #{entry.summary.id}</span> (
                  {entry.status === 'mismatched' ? 'Mismatched' : 'Failed'}):{' '}
                  {entry.mismatchReason ?? entry.error ?? 'Unable to verify chain report.'}
                </li>
              ))}
            </ul>
          </div>
        )}

        {selection.viewMode === 'simple' ? (
          <fieldset className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <legend className="sr-only">Simple outside-hit rule</legend>

            <label
              htmlFor={`${idPrefix}-mode-chains`}
              className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
                selection.simpleMode === 'chains-10-plus'
                  ? 'border-primary bg-base-200/70'
                  : 'border-base-300 bg-base-100'
              }`}
            >
              <input
                id={`${idPrefix}-mode-chains`}
                type="radio"
                className="radio radio-primary radio-sm mt-0.5"
                checked={selection.simpleMode === 'chains-10-plus'}
                onChange={() => setSimpleMode('chains-10-plus')}
              />
              <span className="space-y-1">
                <span className="block text-sm font-semibold text-base-content">
                  Chains of 10+
                </span>
                <span className="block text-xs text-base-content/75">
                  Includes outside hits belonging to completed chains of 10 or more hits. Solo hits
                  and failed attempts (&lt;10) are excluded.
                </span>
              </span>
            </label>

            <label
              htmlFor={`${idPrefix}-mode-all`}
              className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
                selection.simpleMode === 'all-outside'
                  ? 'border-primary bg-base-200/70'
                  : 'border-base-300 bg-base-100'
              }`}
            >
              <input
                id={`${idPrefix}-mode-all`}
                type="radio"
                className="radio radio-primary radio-sm mt-0.5"
                checked={selection.simpleMode === 'all-outside'}
                onChange={() => setSimpleMode('all-outside')}
              />
              <span className="space-y-1">
                <span className="block text-sm font-semibold text-base-content">
                  All outside hits
                </span>
                <span className="block text-xs text-base-content/75">
                  Counts every valid outside hit made during the war window regardless of chain
                  length.
                </span>
              </span>
            </label>
          </fieldset>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-base-content/80">
                Selected <strong>{selectedCount}</strong> of{' '}
                <strong>{completedWarChains.length}</strong> completed chains (10+ hits)
              </span>

              {completedWarChains.length > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className={`btn btn-ghost btn-xs ${tableControlFocus}`}
                    onClick={() => setAllChains(true)}
                  >
                    Select all
                  </button>
                  <button
                    type="button"
                    className={`btn btn-ghost btn-xs ${tableControlFocus}`}
                    onClick={() => setAllChains(false)}
                  >
                    Clear all
                  </button>
                </div>
              )}
            </div>

            {completedWarChains.length === 0 ? (
              <div className="news-clipping border-dashed p-4 text-center text-xs text-base-content/75">
                No completed chains of 10+ hits overlapped this war window.
              </div>
            ) : (
              <ul
                className="divide-y divide-base-300 rounded-lg border border-base-300"
                aria-label="Completed faction chains"
              >
                {completedWarChains.map((chain) => {
                  const boundaryLabel = boundaryBadgeText(chain.boundaryStatus);
                  const loadBadge = loadStatusBadge(loadEntryById.get(chain.chainId));
                  const checkboxId = `${idPrefix}-chain-${chain.chainId}`;

                  return (
                    <li
                      key={chain.chainId}
                      className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <label htmlFor={checkboxId} className="flex cursor-pointer items-start gap-3">
                        <input
                          id={checkboxId}
                          type="checkbox"
                          className="checkbox checkbox-primary checkbox-sm mt-0.5"
                          checked={chain.selected}
                          onChange={(event) => toggleChain(chain.chainId, event.target.checked)}
                        />
                        <span className="space-y-1">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-semibold text-base-content">
                              Chain #{chain.chainId}
                            </span>
                            <span className="badge badge-outline badge-xs font-mono">
                              {chain.length.toLocaleString()} hits
                            </span>
                            <span className="text-xs font-mono text-base-content/75">
                              {chain.respect.toLocaleString()} respect
                            </span>
                            {boundaryLabel && (
                              <span className="badge badge-warning badge-xs">
                                {boundaryLabel}
                              </span>
                            )}
                            {loadBadge && (
                              <span className={`badge badge-xs ${loadBadge.cls}`}>
                                {loadBadge.label}
                              </span>
                            )}
                          </span>

                          <span className="block font-mono text-[11px] text-base-content/70">
                            {formatChainTimestampTct(chain.start)} →{' '}
                            {formatChainTimestampTct(chain.end)}
                          </span>

                          {boundaryLabel && (
                            <span className="block text-[11px] text-base-content/70">
                              Hits outside war bounds stay excluded from official war totals.
                            </span>
                          )}
                        </span>
                      </label>

                      <a
                        href={chain.reportUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`btn btn-ghost btn-xs shrink-0 self-start sm:self-center ${tableControlFocus}`}
                      >
                        Torn chain report ↗
                      </a>
                    </li>
                  );
                })}
              </ul>
            )}

            {excludedShortCount > 0 && (
              <p className="text-[11px] text-base-content/70">
                {excludedShortCount} failed/solo{' '}
                {excludedShortCount === 1 ? 'attempt' : 'attempts'} (&lt;{MIN_COMPLETED_CHAIN_LENGTH}{' '}
                hits) automatically excluded from completed-chain mode.
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

export default ChainPickerPanel;
