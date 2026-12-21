import { useMemo, useState } from 'react';
import {
  PERFORMANCE_METRIC_KEYS,
  PERFORMANCE_METRIC_LABELS,
  type MemberPayoutBreakdown,
} from '../../lib/payout-engine';
import { formatCleanDecimal, formatDollarAmount, formatRuleSummary } from '../../lib/payout-rules';
import type { ShareablePayoutSnapshot } from '../../lib/share-snapshot';
import { tableControlFocus } from '../../lib/table-accessibility-controls';
import { evaluateWarAchievementsFromPayout } from '../../lib/war-achievements';
import { PayoutAllocationBar } from './PayoutAllocationBar';
import { WarAchievementsGrid } from './WarAchievementsGrid';

export type SharedSortField =
  | 'finalPayout'
  | 'memberName'
  | 'warHits'
  | 'respect'
  | 'performancePay'
  | 'totalBonus'
  | 'appliedPenalty';

export interface SharedSnapshotViewProps {
  snapshot: ShareablePayoutSnapshot;
  onExit?: () => void;
  defaultBreakdownOpen?: boolean;
  defaultHideSlackers?: boolean;
}

export function sortSharedMembers(
  members: readonly MemberPayoutBreakdown[],
  field: SharedSortField,
  direction: 'asc' | 'desc',
): MemberPayoutBreakdown[] {
  const factor = direction === 'asc' ? 1 : -1;
  return [...members].sort((a, b) => {
    let cmp = 0;
    switch (field) {
      case 'memberName':
        cmp = a.memberName.localeCompare(b.memberName);
        break;
      case 'warHits':
        cmp = a.metrics.warHits - b.metrics.warHits;
        break;
      case 'respect':
        cmp = a.metrics.respect - b.metrics.respect;
        break;
      case 'performancePay':
        cmp = a.performancePay - b.performancePay;
        break;
      case 'totalBonus':
        cmp = a.totalBonus - b.totalBonus;
        break;
      case 'appliedPenalty':
        cmp = a.appliedPenalty - b.appliedPenalty;
        break;
      case 'finalPayout':
      default:
        cmp = a.finalPayout - b.finalPayout;
        break;
    }
    if (cmp !== 0) return cmp * factor;
    return a.memberId - b.memberId;
  });
}

/**
 * Clean client-only Read-Only Shared Snapshot View (#28).
 * Features a compact collapsible breakdown card, allocation visual,
 * sortable member table, Hide Slackers toggle, and 8 per-war achievements.
 */
export function SharedSnapshotView({
  snapshot,
  onExit,
  defaultBreakdownOpen = false,
  defaultHideSlackers = false,
}: SharedSnapshotViewProps) {
  const [sortField, setSortField] = useState<SharedSortField>('finalPayout');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [hideSlackers, setHideSlackers] = useState(defaultHideSlackers);

  const { warSummary, config, result, selectedChains, payoutCutoffTct } = snapshot;

  const achievements = useMemo(
    () => evaluateWarAchievementsFromPayout(result),
    [result],
  );

  const visibleMembers = useMemo(() => {
    const filtered = hideSlackers
      ? result.members.filter(m => !m.isSlacker)
      : result.members;
    return sortSharedMembers(filtered, sortField, sortDir);
  }, [result.members, hideSlackers, sortField, sortDir]);

  const handleSort = (field: SharedSortField) => {
    if (sortField === field) {
      setSortDir(prev => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortField(field);
      setSortDir(field === 'memberName' ? 'asc' : 'desc');
    }
  };

  const sortIndicator = (field: SharedSortField) =>
    sortField === field ? (sortDir === 'desc' ? ' ↓' : ' ↑') : '';

  const headline = warSummary.opposingFactionName
    ? `${warSummary.factionName || `Faction #${warSummary.factionId}`} vs. ${warSummary.opposingFactionName}`
    : warSummary.factionName || `Faction #${warSummary.factionId}`;

  return (
    <section className="space-y-5" aria-label="Shared read-only payout snapshot">
      {/* Header */}
      <div className="news-entry-header flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="dispatch-stamp">READ-ONLY SNAPSHOT</span>
            {warSummary.warId !== null && warSummary.warId !== undefined && (
              <span className="badge badge-outline badge-sm ledger-num">
                War #{String(warSummary.warId)}
              </span>
            )}
            <span className="badge badge-ghost badge-sm">
              {result.mode === 'percentage' ? 'Percentage Mode' : 'Flat Rate Mode'}
            </span>
          </div>
          <h3 className="theme-section-title">{headline}</h3>
          <p className="text-xs theme-text-muted">
            Shared {snapshot.createdAt.slice(0, 19).replace('T', ' ')} UTC
            {payoutCutoffTct ? ` · TCT Cutoff: ${payoutCutoffTct}` : ''}
            {selectedChains.length > 0 ? ` · ${selectedChains.length} chain(s) selected` : ''}
          </p>
        </div>

        {onExit && (
          <button
            type="button"
            className={`btn btn-outline btn-sm min-h-11 ${tableControlFocus}`}
            onClick={onExit}
          >
            Back to Payout Editor
          </button>
        )}
      </div>

      {/* Allocation Visual */}
      <PayoutAllocationBar
        allocationBar={result.allocationBar}
        budget={result.budget}
        readOnly
        sticky={false}
      />

      {/* Compact Collapsible Breakdown Card */}
      <details
        className="war-disclosure war-disclosure-inset"
        open={defaultBreakdownOpen}
      >
        <summary className="flex flex-wrap items-center justify-between gap-2">
          <span className="war-disclosure-title">
            Payout Breakdown &amp; Rules ({formatDollarAmount(result.budget.grossCash)} Gross −{' '}
            {formatDollarAmount(result.budget.expensesCash)} Expenses ={' '}
            {formatDollarAmount(result.budget.netCash)} Net)
          </span>
        </summary>
        <div className="war-disclosure-body space-y-4">
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="theme-panel p-2.5">
              <dt className="news-byline">Gross Budget</dt>
              <dd className="text-base font-bold ledger-num">
                {formatDollarAmount(result.budget.grossCash)}
              </dd>
            </div>
            <div className="theme-panel p-2.5">
              <dt className="news-byline">Expenses</dt>
              <dd className="text-base font-bold ledger-num">
                {formatDollarAmount(result.budget.expensesCash)}
              </dd>
            </div>
            <div className="theme-panel p-2.5">
              <dt className="news-byline">Net Budget</dt>
              <dd className="text-base font-bold ledger-num">
                {formatDollarAmount(result.budget.netCash)}
              </dd>
            </div>
            <div className="theme-panel p-2.5">
              <dt className="news-byline">Total Allocated</dt>
              <dd className="text-base font-bold ledger-num">
                {formatDollarAmount(result.budget.totalAllocatedCash)}
              </dd>
            </div>
          </dl>

          {/* Configured Weights / Rates */}
          <div className="space-y-1.5">
            <h5 className="text-xs font-bold uppercase tracking-wide theme-text-muted">
              Active {result.mode === 'percentage' ? 'Percentage Weights' : 'Flat Rates'}
            </h5>
            <div className="flex flex-wrap gap-2">
              {PERFORMANCE_METRIC_KEYS.filter(key =>
                result.mode === 'percentage'
                  ? (result.metricBreakdowns[key].weight ?? 0) > 0
                  : (result.metricBreakdowns[key].rate ?? 0) > 0,
              ).map(key => {
                const mb = result.metricBreakdowns[key];
                return (
                  <span key={key} className="badge badge-outline badge-sm ledger-num">
                    {PERFORMANCE_METRIC_LABELS[key]}:{' '}
                    {result.mode === 'percentage'
                      ? `${formatCleanDecimal(mb.weight)}%`
                      : `${formatDollarAmount(mb.rate)}/unit`}
                  </span>
                );
              })}
            </div>
          </div>

          {/* Active Rules */}
          {(config.rules?.length ?? 0) > 0 && (
            <div className="space-y-1">
              <h5 className="text-xs font-bold uppercase tracking-wide theme-text-muted">
                Bonus &amp; Penalty Rules
              </h5>
              <ul className="list-disc pl-5 text-xs space-y-1">
                {config.rules!
                  .filter(r => r.enabled)
                  .map(rule => (
                    <li key={rule.id}>{formatRuleSummary(rule)}</li>
                  ))}
              </ul>
            </div>
          )}

          {/* Selected Chains / Cutoff */}
          {(selectedChains.length > 0 || payoutCutoffTct) && (
            <div className="text-xs theme-text-muted space-y-1">
              {payoutCutoffTct && (
                <p>
                  <strong>TCT Cutoff:</strong> {payoutCutoffTct}
                </p>
              )}
              {selectedChains.length > 0 && (
                <p>
                  <strong>Selected Chains:</strong>{' '}
                  {selectedChains
                    .map(c => c.label || (c.chainId !== undefined ? `Chain #${c.chainId}` : 'Chain'))
                    .join(', ')}
                </p>
              )}
            </div>
          )}
        </div>
      </details>

      {/* Member Table Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs theme-text-muted">
          Showing <strong>{visibleMembers.length}</strong> of {result.members.length} members
          {result.slackers.length > 0 ? ` (${result.slackers.length} slacker${result.slackers.length === 1 ? '' : 's'})` : ''}
        </div>
        <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold">
          <input
            type="checkbox"
            className={`toggle toggle-sm toggle-primary ${tableControlFocus}`}
            checked={hideSlackers}
            onChange={e => setHideSlackers(e.target.checked)}
          />
          <span>Hide Slackers</span>
        </label>
      </div>

      {/* Sortable Read-Only Member Table */}
      <div className="overflow-x-auto theme-panel-raised">
        <table className="table table-sm table-zebra w-full">
          <caption className="sr-only">Read-only war payout member results</caption>
          <thead>
            <tr>
              <th scope="col">
                <button
                  type="button"
                  className={`btn btn-ghost btn-xs px-1 ${tableControlFocus}`}
                  onClick={() => handleSort('memberName')}
                >
                  Member{sortIndicator('memberName')}
                </button>
              </th>
              <th scope="col" className="text-left">Status</th>
              <th scope="col" className="text-right">
                <button
                  type="button"
                  className={`btn btn-ghost btn-xs px-1 ${tableControlFocus}`}
                  onClick={() => handleSort('warHits')}
                >
                  War Hits{sortIndicator('warHits')}
                </button>
              </th>
              <th scope="col" className="text-right">
                <button
                  type="button"
                  className={`btn btn-ghost btn-xs px-1 ${tableControlFocus}`}
                  onClick={() => handleSort('respect')}
                >
                  Respect{sortIndicator('respect')}
                </button>
              </th>
              <th scope="col" className="text-right">
                <button
                  type="button"
                  className={`btn btn-ghost btn-xs px-1 ${tableControlFocus}`}
                  onClick={() => handleSort('performancePay')}
                >
                  Performance{sortIndicator('performancePay')}
                </button>
              </th>
              <th scope="col" className="text-right">
                <button
                  type="button"
                  className={`btn btn-ghost btn-xs px-1 ${tableControlFocus}`}
                  onClick={() => handleSort('totalBonus')}
                >
                  Bonus{sortIndicator('totalBonus')}
                </button>
              </th>
              <th scope="col" className="text-right">
                <button
                  type="button"
                  className={`btn btn-ghost btn-xs px-1 ${tableControlFocus}`}
                  onClick={() => handleSort('appliedPenalty')}
                >
                  Penalty{sortIndicator('appliedPenalty')}
                </button>
              </th>
              <th scope="col" className="text-right">
                <button
                  type="button"
                  className={`btn btn-ghost btn-xs px-1 ${tableControlFocus}`}
                  onClick={() => handleSort('finalPayout')}
                >
                  Final Payout{sortIndicator('finalPayout')}
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            {visibleMembers.map(member => (
              <tr key={member.memberId} className={member.qualified ? undefined : 'opacity-65'}>
                <th scope="row" className="font-medium text-left">
                  {member.memberName}
                </th>
                <td>
                  <span
                    className={`badge badge-xs ${
                      member.excluded
                        ? 'badge-ghost'
                        : member.qualified
                          ? 'badge-success'
                          : 'badge-warning'
                    }`}
                  >
                    {member.excluded ? 'Excluded' : member.qualified ? 'Qualified' : 'Slacker'}
                  </span>
                </td>
                <td className="text-right ledger-num">{member.metrics.warHits}</td>
                <td className="text-right ledger-num">
                  {formatCleanDecimal(member.metrics.respect, 2)}
                </td>
                <td className="text-right ledger-num">
                  {formatDollarAmount(member.performancePay)}
                </td>
                <td className="text-right ledger-num text-success">
                  {member.totalBonus > 0 ? `+${formatDollarAmount(member.totalBonus)}` : '$0'}
                </td>
                <td className="text-right ledger-num text-warning">
                  {member.appliedPenalty > 0 ? `-${formatDollarAmount(member.appliedPenalty)}` : '$0'}
                </td>
                <td className="text-right ledger-num font-bold">
                  {formatDollarAmount(member.finalPayout)}
                </td>
              </tr>
            ))}
            {visibleMembers.length === 0 && (
              <tr>
                <td colSpan={8} className="text-center py-4 italic theme-text-muted">
                  No members match the current filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Achievements Grid */}
      <WarAchievementsGrid
        achievements={achievements}
        slackers={result.slackers}
        minAttacksRequired={config.minAttacksRequired ?? 0}
        hideSlackers={hideSlackers}
        onToggleHideSlackers={setHideSlackers}
        showSlackersCard={result.slackers.length > 0}
      />
    </section>
  );
}
