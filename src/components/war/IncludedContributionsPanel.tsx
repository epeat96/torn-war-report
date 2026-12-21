import { useId, useMemo, useState, type SyntheticEvent } from 'react';
import {
  formatPayoutCutoffTct,
  parsePayoutCutoffTct,
  type IncludedContributionsConfig,
} from '../../lib/chain-selection';
import { tableControlFocus } from '../../lib/table-accessibility-controls';

export interface ContributionMemberOption {
  id: number;
  name: string;
  rank?: string;
}

export interface IncludedContributionsPanelProps {
  contributions: IncludedContributionsConfig;
  onChangeContributions: (next: IncludedContributionsConfig) => void;
  payoutCutoffTs?: number | null;
  onChangePayoutCutoffTs: (timestamp: number | null) => void;
  members?: readonly ContributionMemberOption[];
  excludedAfterCutoffCount?: number;
  className?: string;
}

interface ContributionToggleDescriptor {
  key: keyof Omit<IncludedContributionsConfig, 'excludedMemberIds'>;
  label: string;
  description: string;
}

const CONTRIBUTION_TOGGLES: readonly ContributionToggleDescriptor[] = [
  {
    key: 'excludeNonChainOutsideHits',
    label: 'Exclude non-chain outside hits',
    description: 'Ignore solo outside hits that were not part of a faction chain.',
  },
  {
    key: 'excludeChainBonusRespect',
    label: 'Exclude chain-bonus respect',
    description: 'Remove milestone chain bonus respect (10, 25, 50, 100…) from member respect totals.',
  },
  {
    key: 'excludeOutsideRespect',
    label: 'Exclude outside (non-war) respect',
    description: 'Count only war respect toward member respect totals.',
  },
  {
    key: 'excludeNonWarAssists',
    label: 'Exclude non-war assists',
    description: 'Filter out assists on non-war targets from attack totals.',
  },
  {
    key: 'excludeNonWarLosses',
    label: 'Exclude non-war losses',
    description: 'Filter out non-war losses, stalemates, escapes, timeouts, and interrupted hits.',
  },
];

export function IncludedContributionsPanel({
  contributions,
  onChangeContributions,
  payoutCutoffTs = null,
  onChangePayoutCutoffTs,
  members = [],
  excludedAfterCutoffCount = 0,
  className = '',
}: IncludedContributionsPanelProps) {
  const idPrefix = useId();
  const initialFormatted = formatPayoutCutoffTct(payoutCutoffTs);
  const [cutoffDateInput, setCutoffDateInput] = useState(initialFormatted?.date ?? '');
  const [cutoffTimeInput, setCutoffTimeInput] = useState(initialFormatted?.time ?? '');
  const [cutoffError, setCutoffError] = useState<string | null>(null);
  const [memberSearch, setMemberSearch] = useState('');

  const activeCutoffFormatted = formatPayoutCutoffTct(payoutCutoffTs);
  const excludedSet = useMemo(
    () => new Set<number>(contributions.excludedMemberIds),
    [contributions.excludedMemberIds],
  );

  const memberNameById = useMemo(() => {
    const map = new Map<number, string>();
    for (const member of members) {
      map.set(member.id, member.name);
    }
    return map;
  }, [members]);

  const filteredMembers = useMemo(() => {
    const query = memberSearch.trim().toLowerCase();
    const sorted = [...members].sort((a, b) => a.name.localeCompare(b.name));
    if (!query) return sorted;
    return sorted.filter(
      (m) =>
        m.name.toLowerCase().includes(query) ||
        String(m.id).includes(query) ||
        (m.rank ?? '').toLowerCase().includes(query),
    );
  }, [members, memberSearch]);

  const toggleFlag = (
    key: keyof Omit<IncludedContributionsConfig, 'excludedMemberIds'>,
    checked: boolean,
  ) => {
    onChangeContributions({
      ...contributions,
      [key]: checked,
    });
  };

  const toggleExcludedMember = (memberId: number, excluded: boolean) => {
    const next = new Set(contributions.excludedMemberIds);
    if (excluded) next.add(memberId);
    else next.delete(memberId);
    onChangeContributions({
      ...contributions,
      excludedMemberIds: Array.from(next).sort((a, b) => a - b),
    });
  };

  const clearExcludedMembers = () => {
    onChangeContributions({
      ...contributions,
      excludedMemberIds: [],
    });
  };

  const handleCutoffSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = parsePayoutCutoffTct(cutoffDateInput, cutoffTimeInput);
    if (parsed.error) {
      setCutoffError(parsed.error);
      return;
    }
    setCutoffError(null);
    onChangePayoutCutoffTs(parsed.timestamp);
  };

  const handleClearCutoff = () => {
    setCutoffDateInput('');
    setCutoffTimeInput('');
    setCutoffError(null);
    onChangePayoutCutoffTs(null);
  };

  return (
    <section
      aria-label="Included contributions"
      className={`card border border-base-300 bg-base-100 shadow-sm ${className}`.trim()}
    >
      <div className="card-body gap-5 p-4 sm:p-5">
        <div className="border-b border-base-300 pb-3">
          <h2 className="text-lg font-bold text-base-content">Included Contributions</h2>
          <p className="text-xs text-base-content/75">
            Control which outside hits, respect sources, attack types, cutoff window, and members
            count toward payout metrics while keeping full-war reference totals intact.
          </p>
        </div>

        {/* 1. Contribution exclusion toggles */}
        <fieldset className="space-y-2.5">
          <legend className="text-xs font-semibold uppercase tracking-wider text-base-content/75">
            Respect &amp; Attack Filters
          </legend>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {CONTRIBUTION_TOGGLES.map((item) => {
              const toggleId = `${idPrefix}-${item.key}`;
              return (
                <label
                  key={item.key}
                  htmlFor={toggleId}
                  className="flex cursor-pointer items-start gap-3 rounded-lg border border-base-300 p-3"
                >
                  <input
                    id={toggleId}
                    type="checkbox"
                    className="checkbox checkbox-primary checkbox-sm mt-0.5"
                    checked={contributions[item.key]}
                    onChange={(event) => toggleFlag(item.key, event.target.checked)}
                  />
                  <span className="space-y-0.5">
                    <span className="block text-sm font-semibold text-base-content">
                      {item.label}
                    </span>
                    <span className="block text-xs text-base-content/70">{item.description}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {/* 2. Payout Cutoff (Day-first DD/MM/YYYY + 24-hour TCT) */}
        <form
          method="post"
          onSubmit={handleCutoffSubmit}
          className="space-y-3 border-t border-base-300 pt-4"
          aria-label="Payout cutoff in TCT"
          noValidate
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-base-content/75">
                Payout Cutoff (TCT)
              </h3>
              <p className="text-xs text-base-content/70">
                Optional cutoff using day-first <code className="font-mono">DD/MM/YYYY</code> and
                24-hour TCT time. Attacks and revives after this time are excluded from payouts
                while full-war reference counts remain visible.
              </p>
            </div>

            {activeCutoffFormatted && (
              <span
                className="badge badge-primary badge-sm font-mono"
                data-testid="active-cutoff-badge"
              >
                Cutoff: {activeCutoffFormatted.display}
              </span>
            )}
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <label
              htmlFor={`${idPrefix}-cutoff-date`}
              className="flex flex-col gap-1 text-xs sm:w-44"
            >
              <span className="font-medium">Cutoff date (DD/MM/YYYY)</span>
              <input
                id={`${idPrefix}-cutoff-date`}
                type="text"
                inputMode="numeric"
                placeholder="DD/MM/YYYY"
                className={`input input-bordered input-sm font-mono tabular-nums ${tableControlFocus}`}
                value={cutoffDateInput}
                onChange={(e) => {
                  setCutoffDateInput(e.target.value);
                  if (cutoffError) setCutoffError(null);
                }}
              />
            </label>

            <label
              htmlFor={`${idPrefix}-cutoff-time`}
              className="flex flex-col gap-1 text-xs sm:w-36"
            >
              <span className="font-medium">Cutoff time (24h TCT)</span>
              <input
                id={`${idPrefix}-cutoff-time`}
                type="text"
                inputMode="numeric"
                placeholder="HH:MM"
                className={`input input-bordered input-sm font-mono tabular-nums ${tableControlFocus}`}
                value={cutoffTimeInput}
                onChange={(e) => {
                  setCutoffTimeInput(e.target.value);
                  if (cutoffError) setCutoffError(null);
                }}
              />
            </label>

            <div className="flex items-center gap-2">
              <button type="submit" className={`btn btn-primary btn-sm ${tableControlFocus}`}>
                Apply cutoff
              </button>
              {(payoutCutoffTs !== null || cutoffDateInput || cutoffTimeInput) && (
                <button
                  type="button"
                  className={`btn btn-ghost btn-sm ${tableControlFocus}`}
                  onClick={handleClearCutoff}
                >
                  Clear cutoff
                </button>
              )}
            </div>
          </div>

          {excludedAfterCutoffCount > 0 && activeCutoffFormatted && (
            <p className="text-xs text-base-content/75">
              {excludedAfterCutoffCount.toLocaleString()} post-cutoff{' '}
              {excludedAfterCutoffCount === 1 ? 'event' : 'events'} excluded from payout metrics
              (full-war totals preserved).
            </p>
          )}

          {cutoffError && (
            <p role="alert" className="text-xs font-medium text-error">
              {cutoffError}
            </p>
          )}
        </form>

        {/* 3. Excluded Members selector */}
        <div className="space-y-3 border-t border-base-300 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-base-content/75">
                Excluded Members
              </h3>
              <p className="text-xs text-base-content/70">
                Exclude specific members (such as alts or inactive accounts) from payout scoring and
                faction mean calculations.
              </p>
            </div>

            {contributions.excludedMemberIds.length > 0 && (
              <button
                type="button"
                className={`btn btn-ghost btn-xs text-error ${tableControlFocus}`}
                onClick={clearExcludedMembers}
              >
                Clear exclusions ({contributions.excludedMemberIds.length})
              </button>
            )}
          </div>

          {contributions.excludedMemberIds.length > 0 && (
            <div className="flex flex-wrap gap-1.5" aria-label="Currently excluded members">
              {contributions.excludedMemberIds.map((memberId) => (
                <span key={memberId} className="badge badge-outline badge-sm gap-1.5">
                  <span>{memberNameById.get(memberId) ?? `Member #${memberId}`}</span>
                  <button
                    type="button"
                    className="font-bold hover:text-error"
                    aria-label={`Include ${memberNameById.get(memberId) ?? `Member #${memberId}`}`}
                    onClick={() => toggleExcludedMember(memberId, false)}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}

          {members.length === 0 ? (
            <p className="text-xs text-base-content/65">
              Load a war report to select specific members to exclude.
            </p>
          ) : (
            <div className="space-y-2">
              <label htmlFor={`${idPrefix}-member-filter`} className="sr-only">
                Filter members to exclude
              </label>
              <input
                id={`${idPrefix}-member-filter`}
                type="search"
                placeholder="Filter members by name, rank, or ID…"
                className={`input input-bordered input-sm w-full max-w-sm ${tableControlFocus}`}
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
              />

              <ul
                className="grid max-h-56 grid-cols-1 gap-1.5 overflow-y-auto rounded-lg border border-base-300 p-2 sm:grid-cols-2 lg:grid-cols-3"
                aria-label="Member exclusion list"
              >
                {filteredMembers.map((member) => {
                  const checked = excludedSet.has(member.id);
                  const checkboxId = `${idPrefix}-exclude-member-${member.id}`;
                  return (
                    <li key={member.id}>
                      <label
                        htmlFor={checkboxId}
                        className={`flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-xs ${
                          checked ? 'bg-error/10 font-semibold' : 'hover:bg-base-200/70'
                        }`}
                      >
                        <input
                          id={checkboxId}
                          type="checkbox"
                          className="checkbox checkbox-error checkbox-xs"
                          checked={checked}
                          onChange={(event) =>
                            toggleExcludedMember(member.id, event.target.checked)
                          }
                        />
                        <span className="min-w-0 flex-1 truncate">
                          {member.name}
                          {member.rank ? (
                            <span className="ml-1 text-[11px] font-normal text-base-content/65">
                              ({member.rank})
                            </span>
                          ) : null}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export default IncludedContributionsPanel;
