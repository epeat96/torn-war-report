import { useId, useState, type SyntheticEvent } from 'react';
import type { FetchProgress, RankedWarSummary } from '../../lib/torn-client';
import {
  MAX_WAR_CONTROLS_DAYS,
  formatWarControlsUTC,
  parseWarControlsUTC,
  validateWarControlsRange,
  warControlsPreset,
} from '../../lib/war-controls-state';

export type WarPickerMode = 'ranked' | 'war-id' | 'custom';
export type WarOutcomeLabel = 'LIVE' | 'Victory' | 'Defeat' | 'Ended';

export interface CustomWarRangeSelection {
  from: number;
  to: number;
  opposingFactionId: number | null;
}

export interface CustomRangeDraft {
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  opposingFactionId: string;
}

export interface WarPickerPanelProps {
  wars: RankedWarSummary[];
  selectedWarId: number | null;
  onSelectWar: (war: RankedWarSummary) => void;
  onLookupWarId?: (warId: number) => void;
  warIdError?: string | null;
  onFetchCustomRange: (range: CustomWarRangeSelection) => void;
  onIncrementalRefresh?: (war: RankedWarSummary) => void;
  onRefreshFinalFlags?: (war: RankedWarSummary) => void;
  cachedWarIds?: ReadonlySet<number> | readonly number[];
  needsFinalRefreshWarIds?: ReadonlySet<number> | readonly number[];
  isFetching?: boolean;
  progress?: FetchProgress | null;
  onCancelFetch?: () => void;
  initialMode?: WarPickerMode;
}

export function hasWarId(
  collection: ReadonlySet<number> | readonly number[] | undefined,
  warId: number,
): boolean {
  if (!collection) return false;
  if (Array.isArray(collection)) return collection.includes(warId);
  return (collection as ReadonlySet<number>).has(warId);
}

export function getWarOutcomeLabel(war: RankedWarSummary): WarOutcomeLabel {
  if (war.isLive || war.end === 0) return 'LIVE';
  if (war.winnerId !== null) {
    return war.winnerId === war.ourFactionId ? 'Victory' : 'Defeat';
  }
  return 'Ended';
}

export function formatWarWindow(war: RankedWarSummary): string {
  const startText = formatWarControlsUTC(war.start);
  if (war.isLive || war.end === 0) {
    return `${startText} → In progress (LIVE)`;
  }
  return `${startText} → ${formatWarControlsUTC(war.end)}`;
}

export function parseWarIdInput(raw: string): { value: number | null; error: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { value: null, error: 'Enter a Ranked War ID (rankID) to look up.' };
  }
  if (!/^[1-9]\d*$/.test(trimmed)) {
    return { value: null, error: 'Ranked War ID (rankID) must be a positive whole number.' };
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value <= 0) {
    return { value: null, error: 'Ranked War ID (rankID) must be a positive whole number.' };
  }
  return { value, error: null };
}

export function parseOptionalFactionId(raw: string): { value: number | null; error: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) return { value: null, error: null };
  if (!/^[1-9]\d*$/.test(trimmed)) {
    return { value: null, error: 'Opposing faction ID must be a positive whole number.' };
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value <= 0) {
    return { value: null, error: 'Opposing faction ID must be a positive whole number.' };
  }
  return { value, error: null };
}

export function validateCustomRangeDraft(
  draft: CustomRangeDraft,
  maxDays = MAX_WAR_CONTROLS_DAYS,
): CustomWarRangeSelection | { error: string } {
  const from = parseWarControlsUTC(draft.startDate, draft.startTime);
  const to = parseWarControlsUTC(draft.endDate, draft.endTime);
  const rangeError = validateWarControlsRange(from, to, maxDays);
  if (rangeError || from === null || to === null) {
    return { error: rangeError ?? 'Enter valid start and end dates and times in TCT.' };
  }

  const parsedFaction = parseOptionalFactionId(draft.opposingFactionId);
  if (parsedFaction.error) {
    return { error: parsedFaction.error };
  }

  return {
    from,
    to,
    opposingFactionId: parsedFaction.value,
  };
}

function outcomeBadgeClass(outcome: WarOutcomeLabel): string {
  switch (outcome) {
    case 'LIVE':
      return 'badge badge-error badge-sm font-bold tracking-wider';
    case 'Victory':
      return 'badge badge-success badge-sm font-semibold';
    case 'Defeat':
      return 'badge badge-warning badge-sm font-semibold';
    default:
      return 'badge badge-ghost badge-sm font-semibold';
  }
}

export function WarPickerPanel({
  wars,
  selectedWarId,
  onSelectWar,
  onLookupWarId,
  warIdError = null,
  onFetchCustomRange,
  onIncrementalRefresh,
  onRefreshFinalFlags,
  cachedWarIds,
  needsFinalRefreshWarIds,
  isFetching = false,
  progress = null,
  onCancelFetch,
  initialMode = 'ranked',
}: WarPickerPanelProps) {
  const idPrefix = useId();
  const [mode, setMode] = useState<WarPickerMode>(initialMode);
  const [warIdInput, setWarIdInput] = useState('');
  const [warIdValidationError, setWarIdValidationError] = useState<string | null>(null);
  const [draft, setDraft] = useState<CustomRangeDraft>(() => {
    const preset = warControlsPreset(3);
    return { ...preset, opposingFactionId: '' };
  });
  const [customError, setCustomError] = useState<string | null>(null);

  const applyPreset = (days: number) => {
    const preset = warControlsPreset(days);
    setDraft((prev) => ({ ...prev, ...preset }));
    setCustomError(null);
  };

  const handleWarIdSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = parseWarIdInput(warIdInput);
    if (parsed.error || parsed.value === null) {
      setWarIdValidationError(parsed.error ?? 'Enter a valid positive Ranked War ID.');
      return;
    }
    setWarIdValidationError(null);
    onLookupWarId?.(parsed.value);
  };

  const handleCustomSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validated = validateCustomRangeDraft(draft);
    if ('error' in validated) {
      setCustomError(validated.error);
      return;
    }
    setCustomError(null);
    onFetchCustomRange(validated);
  };

  return (
    <section
      aria-label="War selector"
      className="card border border-base-300 bg-base-100 shadow-sm"
    >
      <div className="card-body gap-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-base-300 pb-3">
          <div>
            <h2 className="text-lg font-bold text-base-content">Pick a Ranked War or Date Range</h2>
            <p className="text-xs text-base-content/70">
              Pick a ranked war or fetch any custom TCT (UTC) attack window directly from Torn API v2.
            </p>
          </div>

          <div role="tablist" aria-label="War selection mode" className="join">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'ranked'}
              className={`btn btn-sm join-item ${mode === 'ranked' ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => setMode('ranked')}
            >
              Ranked Wars ({wars.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'war-id'}
              className={`btn btn-sm join-item ${mode === 'war-id' ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => setMode('war-id')}
            >
              War ID (rankID)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'custom'}
              className={`btn btn-sm join-item ${mode === 'custom' ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => setMode('custom')}
            >
              Custom UTC range
            </button>
          </div>
        </div>

        {(isFetching || progress) && (
          <div
            role="status"
            aria-live="polite"
            className="news-clipping flex flex-wrap items-center justify-between gap-3 border-primary text-sm"
          >
            <div className="flex min-w-0 flex-col gap-0.5">
              <div className="flex flex-wrap items-center gap-2 font-semibold">
                {isFetching && <span className="loading loading-spinner loading-xs text-primary" aria-hidden="true" />}
                <span>
                  {progress
                    ? `${progress.phase === 'attacks' ? 'Attacks' : progress.phase === 'chains' ? 'Chains' : 'Revives'} · Page ${progress.page} · ${progress.rowsFetched.toLocaleString()} rows`
                    : 'Fetching war data from Torn API v2…'}
                </span>
              </div>
              {progress?.message && (
                <p className="truncate text-xs text-base-content/75">{progress.message}</p>
              )}
            </div>

            {isFetching && onCancelFetch && (
              <button
                type="button"
                className="btn btn-error btn-outline btn-xs"
                onClick={onCancelFetch}
              >
                Cancel
              </button>
            )}
          </div>
        )}

        {mode === 'ranked' ? (
          wars.length === 0 ? (
            <div className="news-clipping border-dashed p-5 text-center text-sm">
              <p className="font-medium">No ranked wars found for this faction.</p>
              <p className="mt-1 text-xs theme-text-muted">
                Switch to Custom UTC range to load any attack and revive window manually.
              </p>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setMode('war-id')}
                >
                  Look up by War ID
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setMode('custom')}
                >
                  Open Custom UTC range
                </button>
              </div>
            </div>
          ) : (
            <ul className="divide-y divide-[var(--theme-separator)] border-y-2 border-[var(--theme-border)]" aria-label="Ranked wars list">
              {wars.map((war) => {
                const outcome = getWarOutcomeLabel(war);
                const isSelected = selectedWarId === war.warId;
                const isCached = hasWarId(cachedWarIds, war.warId);
                const needsFinalRefresh = hasWarId(needsFinalRefreshWarIds, war.warId);

                return (
                  <li
                    key={war.warId}
                    className={`p-3.5 transition-colors ${
                      isSelected
                        ? 'bg-base-300/80'
                        : 'bg-base-100 hover:bg-base-300/35'
                    }`}
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={outcomeBadgeClass(outcome)}>{outcome}</span>
                          <span className="font-[var(--theme-font-display)] text-base font-bold text-base-content">
                            vs {war.opposingFactionName}
                          </span>
                          <span className="news-byline">
                            War #{war.warId}
                          </span>
                          {isCached && (
                            <span className="badge badge-outline badge-xs">Cached</span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-base-content/80">
                          <span className="font-mono tabular-nums">
                            Score:{' '}
                            <strong className="text-base-content">
                              {war.ourScore.toLocaleString()}
                            </strong>{' '}
                            –{' '}
                            <strong className="text-base-content">
                              {war.opposingScore.toLocaleString()}
                            </strong>
                            {war.target > 0 ? ` / ${war.target.toLocaleString()}` : ''}
                          </span>
                          <span className="font-mono tabular-nums text-base-content/70">
                            {formatWarWindow(war)}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          disabled={isFetching}
                          className={`btn btn-sm ${isSelected ? 'btn-primary' : 'btn-outline'}`}
                          onClick={() => onSelectWar(war)}
                        >
                          {isSelected ? 'Selected' : 'Load war'}
                        </button>

                        {isCached && onIncrementalRefresh && (
                          <button
                            type="button"
                            disabled={isFetching}
                            className="btn btn-ghost btn-sm border border-base-300"
                            title="Fetch only new rows since the last cached timestamp"
                            onClick={() => onIncrementalRefresh(war)}
                          >
                            Incremental refresh
                          </button>
                        )}

                        {needsFinalRefresh && onRefreshFinalFlags && (
                          <button
                            type="button"
                            disabled={isFetching}
                            className="btn btn-warning btn-sm"
                            title="War has ended; re-fetch full window to replace live-war flags with Torn final flags"
                            onClick={() => onRefreshFinalFlags(war)}
                          >
                            Refresh final flags
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        ) : mode === 'war-id' ? (
          <form
            method="post"
            onSubmit={handleWarIdSubmit}
            className="space-y-4"
            aria-label="Look up Ranked War by ID"
            noValidate
          >
            <div className="space-y-1">
              <label
                htmlFor={`${idPrefix}-war-id`}
                className="block text-sm font-semibold text-base-content"
              >
                Ranked War ID (<code className="font-mono text-xs">rankID</code>)
              </label>
              <p className="text-xs text-base-content/75">
                Find <code className="font-mono text-[11px]">rankID=</code> on Torn&apos;s{' '}
                <strong>Faction → Warfare → Ranked Wars</strong> page by opening a war report and
                copying the number from its URL (for example,{' '}
                <code className="font-mono text-[11px]">war.php?step=rankreport&amp;rankID=44812</code>).
              </p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <input
                id={`${idPrefix}-war-id`}
                type="text"
                inputMode="numeric"
                placeholder="e.g. 44812"
                className="input input-bordered input-sm max-w-xs flex-1 font-mono tabular-nums"
                disabled={isFetching}
                value={warIdInput}
                onChange={(e) => {
                  setWarIdInput(e.target.value);
                  if (warIdValidationError) setWarIdValidationError(null);
                }}
              />
              <button
                type="submit"
                disabled={isFetching || !onLookupWarId}
                className="btn btn-primary btn-sm"
              >
                Load war by ID
              </button>
            </div>

            {(warIdValidationError || warIdError) && (
              <p role="alert" className="text-xs font-medium text-error">
                {warIdValidationError ?? warIdError}
              </p>
            )}
          </form>
        ) : (
          <form onSubmit={handleCustomSubmit} className="space-y-4" noValidate>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-base-content/70">Quick TCT presets:</span>
              {[1, 3, 7].map((days) => (
                <button
                  key={days}
                  type="button"
                  disabled={isFetching}
                  className="btn btn-xs btn-outline"
                  onClick={() => applyPreset(days)}
                >
                  Last {days === 1 ? '24h' : `${days} days`}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="flex flex-col gap-1 text-xs" htmlFor={`${idPrefix}-start-date`}>
                <span className="font-medium">Start date (TCT)</span>
                <input
                  id={`${idPrefix}-start-date`}
                  type="date"
                  className="input input-bordered input-sm font-mono tabular-nums"
                  disabled={isFetching}
                  value={draft.startDate}
                  onChange={(e) => setDraft((prev) => ({ ...prev, startDate: e.target.value }))}
                />
              </label>

              <label className="flex flex-col gap-1 text-xs" htmlFor={`${idPrefix}-start-time`}>
                <span className="font-medium">Start time (TCT)</span>
                <input
                  id={`${idPrefix}-start-time`}
                  type="time"
                  step={1}
                  className="input input-bordered input-sm font-mono tabular-nums"
                  disabled={isFetching}
                  value={draft.startTime}
                  onChange={(e) => setDraft((prev) => ({ ...prev, startTime: e.target.value }))}
                />
              </label>

              <label className="flex flex-col gap-1 text-xs" htmlFor={`${idPrefix}-end-date`}>
                <span className="font-medium">End date (TCT)</span>
                <input
                  id={`${idPrefix}-end-date`}
                  type="date"
                  className="input input-bordered input-sm font-mono tabular-nums"
                  disabled={isFetching}
                  value={draft.endDate}
                  onChange={(e) => setDraft((prev) => ({ ...prev, endDate: e.target.value }))}
                />
              </label>

              <label className="flex flex-col gap-1 text-xs" htmlFor={`${idPrefix}-end-time`}>
                <span className="font-medium">End time (TCT)</span>
                <input
                  id={`${idPrefix}-end-time`}
                  type="time"
                  step={1}
                  className="input input-bordered input-sm font-mono tabular-nums"
                  disabled={isFetching}
                  value={draft.endTime}
                  onChange={(e) => setDraft((prev) => ({ ...prev, endTime: e.target.value }))}
                />
              </label>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <label className="flex max-w-xs flex-1 flex-col gap-1 text-xs" htmlFor={`${idPrefix}-opp-id`}>
                <span className="font-medium">Opposing faction ID (optional)</span>
                <input
                  id={`${idPrefix}-opp-id`}
                  type="text"
                  inputMode="numeric"
                  placeholder="Auto-detect from war hits"
                  className="input input-bordered input-sm font-mono tabular-nums"
                  disabled={isFetching}
                  value={draft.opposingFactionId}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, opposingFactionId: e.target.value }))
                  }
                />
              </label>

              <button
                type="submit"
                disabled={isFetching}
                className="btn btn-primary btn-sm"
              >
                Fetch custom range
              </button>
            </div>

            {customError && (
              <p role="alert" className="text-xs font-medium text-error">
                {customError}
              </p>
            )}
          </form>
        )}
      </div>
    </section>
  );
}

export default WarPickerPanel;
