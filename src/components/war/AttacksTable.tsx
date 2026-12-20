import { Icon } from '../ui/Icon';
import { useState, useMemo, useEffect } from 'react';
import type { MemberAttackMetrics } from './types';
import { DEFAULT_SCORING_CONFIG, type ScoringConfig } from '../../lib/warConfig';
import { TableMobileSort, tableControlFocus } from '../../lib/table-accessibility-controls';

interface AttacksTableProps {
  members: MemberAttackMetrics[];
  onExportCsv: () => void;
  scoringConfig?: ScoringConfig;
}

const TIER_COLORS: Record<string, string> = {
  '2.0x': 'text-success',
  '1.75x': 'text-success',
  '1.5x': 'text-success',
  '1.25x': 'text-info',
  '1.0x': 'text-base-content',
  '0.75x': 'text-warning',
  '0.5x': 'text-error',
  '0.25x': 'text-error',
  '0.0x': 'text-error',
};

interface AttackColumnDef {
  key: keyof MemberAttackMetrics;
  label: string;
  defaultVisible: boolean;
  tooltip?: string;
}

const ALL_COLUMNS: readonly AttackColumnDef[] = [
  { key: 'member', label: 'Member', defaultVisible: true },
  { key: 'rank', label: 'Rank (minimum shares)', defaultVisible: true },
  {
    key: 'warWins',
    label: 'War Wins',
    defaultVisible: true,
    tooltip: 'Winning outgoing war attacks (excluding assists, losses, stalemates, escapes, timeouts, and interrupted attempts).',
  },
  {
    key: 'verifiedAssists',
    label: 'Verified Assists',
    defaultVisible: true,
    tooltip: 'Uninterrupted war assists matched within ±10s to a teammate’s winning group attack (group modifier > 1) on the same defender.',
  },
  {
    key: 'unverifiedAssists',
    label: 'Unverified Assists',
    defaultVisible: true,
    tooltip: 'War assists that were interrupted or did not match a teammate’s winning group attack on the same defender within ±10s.',
  },
  {
    key: 'warLosses',
    label: 'War Losses',
    defaultVisible: true,
    tooltip: 'Non-winning, non-assist outgoing war attempts (Lost, Interrupted, Stalemate, Escape, Timeout, or interrupted attacks).',
  },
  {
    key: 'inside',
    label: 'Total war attempts',
    defaultVisible: false,
    tooltip: 'All outgoing war attempts combined (War Wins + Verified Assists + Unverified Assists + War Losses).',
  },
  {
    key: 'lostWarScore',
    label: 'Lost war points',
    defaultVisible: false,
    tooltip: 'Score points earned from outgoing war attacks with a Lost result under the active scoring rules.',
  },
  { key: 'validOutside', label: 'Outside hits', defaultVisible: true },
  { key: 'invalidOutside', label: 'Other outside hits', defaultVisible: false },
  { key: 'defensiveHosps', label: 'Hospitalized teammates', defaultVisible: true },
  { key: 'defensiveRevives', label: 'Our faction revives', defaultVisible: true },
  { key: 'offensiveRevives', label: 'Other faction revives', defaultVisible: true },
  { key: 'validScore', label: 'Score', defaultVisible: true },
  { key: 'effectiveShares', label: 'Earned Shares', defaultVisible: true },
  { key: 'losses', label: 'Hits taken', defaultVisible: true },
] as const;

const LEGACY_BREAKDOWN_TOOLTIP = 'Not recorded in this saved report; regenerate to see war breakdown';

export default function AttacksTable({
  members,
  onExportCsv,
  scoringConfig = DEFAULT_SCORING_CONFIG,
}: AttacksTableProps) {
  const [sortConfig, setSortConfig] = useState<{ key: keyof MemberAttackMetrics; direction: 'asc' | 'desc' } | null>(null);
  const [visibleCols, setVisibleCols] = useState<Set<string>>(() => {
    return new Set(ALL_COLUMNS.filter(c => c.defaultVisible).map(c => c.key));
  });
  const [detailsOpen, setDetailsOpen] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth >= 768) {
      setDetailsOpen(true);
    }
  }, []);

  const toggleColumn = (key: string) => {
    if (key === 'member') return;
    setVisibleCols(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const sortedMembers = useMemo(() => {
    const sortableMembers = [...members];
    if (sortConfig !== null) {
      sortableMembers.sort((a, b) => {
        const aValue = a[sortConfig.key];
        const bValue = b[sortConfig.key];
        if (aValue === undefined) return bValue === undefined ? 0 : 1;
        if (bValue === undefined) return -1;
        if (aValue < bValue) {
          return sortConfig.direction === 'asc' ? -1 : 1;
        }
        if (aValue > bValue) {
          return sortConfig.direction === 'asc' ? 1 : -1;
        }
        return 0;
      });
    }
    return sortableMembers;
  }, [members, sortConfig]);

  const requestSort = (key: keyof MemberAttackMetrics) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const weights = scoringConfig.weights;

  return (
    <div>
      <div className="news-entry-header mb-4">
        <div className="space-y-1">
          <h3 className="theme-section-title flex items-center gap-2">
            <Icon name="swords" />
            <span>The Combat Blotter — Hits, Assists &amp; Shares</span>
          </h3>
          <p className="news-byline">Outgoing War Attempts · Verified Assists · Share Multipliers</p>
        </div>
        <button
          type="button"
          aria-label="Export member attacks CSV"
          onClick={onExportCsv}
          className={`btn btn-primary btn-sm min-h-11 shrink-0 flex items-center gap-2 self-start sm:self-auto ${tableControlFocus}`}
        >
          <Icon name="download" />
          <span className="text-sm font-medium">Export CSV</span>
        </button>
      </div>

      {/* Column toggles */}
      <details
        open={detailsOpen}
        onToggle={(e) => setDetailsOpen(e.currentTarget.open)}
        className="bg-base-100 border border-[var(--theme-separator)] mb-3"
      >
        <summary className={`cursor-pointer text-sm p-3 min-h-11 ${tableControlFocus}`}>Choose columns</summary>
        <fieldset className="flex gap-2 text-xs flex-wrap p-3 pt-0">
          <legend className="sr-only">Visible columns</legend>
          {ALL_COLUMNS.map(col => (
            <label
              key={col.key}
              title={col.tooltip}
              className="flex items-center gap-2 cursor-pointer text-xs min-h-11 px-3 rounded hover:bg-base-200"
            >
              <input
                type="checkbox"
                disabled={col.key === 'member'}
                checked={visibleCols.has(col.key)}
                onChange={() => toggleColumn(col.key)}
                className={`checkbox checkbox-sm checkbox-primary ${tableControlFocus}`}
              />
              <span>{col.label}{col.key === 'member' ? ' (always shown)' : ''}</span>
            </label>
          ))}
        </fieldset>
      </details>

      <TableMobileSort
        columns={ALL_COLUMNS}
        sort={sortConfig}
        onChange={(key, direction) => setSortConfig({ key: key as keyof MemberAttackMetrics, direction })}
      />
      <p role="status" aria-live="polite" aria-atomic="true" className="text-xs text-base-content/80 mb-3">
        {sortConfig
          ? `Sorted by ${ALL_COLUMNS.find(col => col.key === sortConfig.key)?.label}, ${sortConfig.direction === 'asc' ? 'ascending' : 'descending'}.`
          : 'Report order.'}
        {' '}{members.length} members.
      </p>
      <details className="mb-3 border border-[var(--theme-separator)] bg-base-100">
        <summary className={`cursor-pointer min-h-11 p-3 text-sm ${tableControlFocus}`}>How scores work</summary>
        <div className="p-3 pt-0 text-sm space-y-2">
          <p>
            Outgoing war attempts are split into <strong>War Wins</strong> (successful war hits),{' '}
            <strong>Verified Assists</strong> (uninterrupted war assists matched within ±10s to a teammate’s winning group attack on the same defender),{' '}
            <strong>Unverified Assists</strong> (interrupted assists or assists without a matching teammate group win within ±10s), and{' '}
            <strong>War Losses</strong> (Lost, Interrupted, Stalemate, Escape, Timeout, or interrupted attacks).
          </p>
          <p>
            Outside hits count when their chain includes a winning war bonus hit. Other outside hits do not count toward score.
            Hospitalized teammates counts hits that put our own members in hospital. Our faction revives and Other faction revives count successful revives. Hits taken counts enemy war attacks against a member.
          </p>
          <p>
            Score adds war wins × {weights.warWin}, verified assists × {weights.verifiedAssist}, unverified assists × {weights.unverifiedAssist}, war losses × {weights.warLoss}, outside hits × {weights.validOutside}, our revives × {weights.defensiveRevive}, other revives × {weights.offensiveRevive}, and hospitalized teammates × {weights.defensiveHosp}. Earned Shares uses the higher of your score tier and your rank’s minimum shares.
          </p>
        </div>
      </details>

      {/* Desktop view */}
      <div className="hidden md:block overflow-x-auto">
        <table className="table table-sm table-zebra w-full">
          <caption className="sr-only">Member attacks and score. Activate a column button to sort.</caption>
          <thead>
            <tr>
              {ALL_COLUMNS.filter(col => visibleCols.has(col.key)).map(col => (
                <th
                  key={col.key}
                  scope="col"
                  title={col.tooltip}
                  aria-sort={sortConfig?.key === col.key ? (sortConfig.direction === 'asc' ? 'ascending' : 'descending') : undefined}
                  className={`text-sm font-semibold whitespace-nowrap ${col.key === 'member' ? 'text-left' : 'text-right'}`}
                >
                  <button
                    type="button"
                    title={col.tooltip}
                    onClick={() => requestSort(col.key)}
                    aria-label={`${col.label}: sort ${sortConfig?.key === col.key && sortConfig.direction === 'asc' ? 'descending' : 'ascending'}`}
                    className={`min-h-11 min-w-11 px-2 w-full cursor-pointer text-inherit normal-case tracking-normal ${col.key === 'member' ? 'text-left' : 'text-right'} ${tableControlFocus}`}
                  >
                    {col.label}
                    <span aria-hidden="true">{sortConfig?.key === col.key ? (sortConfig.direction === 'asc' ? ' ↑' : ' ↓') : ' ↕'}</span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sortedMembers.map((m) => {
              const rankFloor = scoringConfig.rankFloors[m.rank];
              const floorDisplay = rankFloor !== undefined ? `(${rankFloor})` : '(0)';
              return (
                <tr key={m.attackerId}>
                  {visibleCols.has('member') && (
                    <th scope="row" className="text-left font-medium whitespace-nowrap">{m.member}</th>
                  )}
                  {visibleCols.has('rank') && (
                    <td className="text-right whitespace-nowrap">
                      {m.rank} <span className="theme-text-muted text-xs">{floorDisplay}</span>
                    </td>
                  )}
                  {visibleCols.has('warWins') && (
                    <td
                      className="text-right whitespace-nowrap tabular-nums"
                      title={m.warWins === undefined ? LEGACY_BREAKDOWN_TOOLTIP : `${m.warWins} winning war hits`}
                    >
                      {m.warWins ?? '—'}
                    </td>
                  )}
                  {visibleCols.has('verifiedAssists') && (
                    <td
                      className="text-right whitespace-nowrap tabular-nums"
                      title={
                        m.verifiedAssists === undefined
                          ? LEGACY_BREAKDOWN_TOOLTIP
                          : `${m.verifiedAssists} verified war assists (matched teammate winning group hit within ±10s)`
                      }
                    >
                      {m.verifiedAssists ?? '—'}
                    </td>
                  )}
                  {visibleCols.has('unverifiedAssists') && (
                    <td
                      className="text-right whitespace-nowrap tabular-nums"
                      title={
                        m.unverifiedAssists === undefined
                          ? LEGACY_BREAKDOWN_TOOLTIP
                          : `${m.unverifiedAssists} unverified or interrupted war assists`
                      }
                    >
                      {m.unverifiedAssists ?? '—'}
                    </td>
                  )}
                  {visibleCols.has('warLosses') && (
                    <td
                      className="text-right whitespace-nowrap tabular-nums"
                      title={m.warLosses === undefined ? LEGACY_BREAKDOWN_TOOLTIP : `${m.warLosses} non-winning outgoing war attempts`}
                    >
                      {m.warLosses ?? '—'}
                    </td>
                  )}
                  {visibleCols.has('inside') && (
                    <td className="text-right whitespace-nowrap tabular-nums">{m.inside}</td>
                  )}
                  {visibleCols.has('lostWarScore') && (
                    <td
                      className="text-right whitespace-nowrap tabular-nums"
                      title={m.lostWarAttacks === undefined ? 'Not recorded in this saved report; regenerate to see loss points' : `${m.lostWarAttacks} lost war attacks`}
                    >
                      {m.lostWarScore ?? '—'}
                      {m.lostWarAttacks !== undefined && (
                        <small className="block text-xs font-normal text-base-content/70">
                          {`${m.lostWarAttacks} ${m.lostWarAttacks === 1 ? 'attack' : 'attacks'}`}
                        </small>
                      )}
                    </td>
                  )}
                  {visibleCols.has('validOutside') && (
                    <td className="text-right whitespace-nowrap tabular-nums">{m.validOutside}</td>
                  )}
                  {visibleCols.has('invalidOutside') && (
                    <td className="text-right whitespace-nowrap tabular-nums">{m.invalidOutside}</td>
                  )}
                  {visibleCols.has('defensiveHosps') && (
                    <td className="text-right whitespace-nowrap tabular-nums">{m.defensiveHosps}</td>
                  )}
                  {visibleCols.has('defensiveRevives') && (
                    <td className="text-right whitespace-nowrap tabular-nums">{m.defensiveRevives}</td>
                  )}
                  {visibleCols.has('offensiveRevives') && (
                    <td className="text-right whitespace-nowrap tabular-nums">{m.offensiveRevives}</td>
                  )}
                  {visibleCols.has('validScore') && (
                    <td className="text-right whitespace-nowrap tabular-nums">{m.validScore.toFixed(1)}</td>
                  )}
                  {visibleCols.has('effectiveShares') && (
                    <td className={`text-right whitespace-nowrap font-bold tabular-nums ${TIER_COLORS[m.shareTier] || 'text-base-content'}`}>
                      {m.effectiveShares.toFixed(2)}x
                    </td>
                  )}
                  {visibleCols.has('losses') && (
                    <td className="text-right whitespace-nowrap tabular-nums">
                      {m.losses === 0 ? '—' : <span className="text-error font-medium">{m.losses}</span>}
                    </td>
                  )}
                </tr>
              );
            })}
            {sortedMembers.length === 0 && (
              <tr>
                <td
                  colSpan={ALL_COLUMNS.filter(col => visibleCols.has(col.key)).length}
                  className="text-center py-4 text-base-content/60 italic"
                >
                  No attack data available.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile view */}
      <div className="md:hidden flex flex-col gap-3 mt-3">
        {sortedMembers.map((m) => {
          const rankFloor = scoringConfig.rankFloors[m.rank];
          const floorDisplay = rankFloor !== undefined ? `(${rankFloor})` : '(0)';
          return (
            <div key={m.attackerId} className="theme-panel p-3">
              {visibleCols.has('member') && (
                <div className="flex items-center justify-between pb-2 border-b border-base-content/10 mb-2">
                  <span className="font-[var(--theme-font-display)] font-bold text-base text-primary">
                    {m.member}
                  </span>
                  {visibleCols.has('effectiveShares') && (
                    <span className={`font-bold text-xs tabular-nums ${TIER_COLORS[m.shareTier] || 'text-base-content'}`}>
                      {m.effectiveShares.toFixed(2)}x
                    </span>
                  )}
                </div>
              )}
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                {visibleCols.has('rank') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Rank:</span>
                    <span className="font-medium">
                      {m.rank} <span className="theme-text-muted text-xs">{floorDisplay}</span>
                    </span>
                  </div>
                )}
                {visibleCols.has('warWins') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70" title={ALL_COLUMNS.find(c => c.key === 'warWins')?.tooltip}>War Wins:</span>
                    <span
                      className="font-medium tabular-nums"
                      title={m.warWins === undefined ? LEGACY_BREAKDOWN_TOOLTIP : `${m.warWins} winning war hits`}
                    >
                      {m.warWins ?? '—'}
                    </span>
                  </div>
                )}
                {visibleCols.has('verifiedAssists') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70" title={ALL_COLUMNS.find(c => c.key === 'verifiedAssists')?.tooltip}>Verified Assists:</span>
                    <span
                      className="font-medium tabular-nums"
                      title={
                        m.verifiedAssists === undefined
                          ? LEGACY_BREAKDOWN_TOOLTIP
                          : `${m.verifiedAssists} verified war assists (matched teammate winning group hit within ±10s)`
                      }
                    >
                      {m.verifiedAssists ?? '—'}
                    </span>
                  </div>
                )}
                {visibleCols.has('unverifiedAssists') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70" title={ALL_COLUMNS.find(c => c.key === 'unverifiedAssists')?.tooltip}>Unverified Assists:</span>
                    <span
                      className="font-medium tabular-nums"
                      title={
                        m.unverifiedAssists === undefined
                          ? LEGACY_BREAKDOWN_TOOLTIP
                          : `${m.unverifiedAssists} unverified or interrupted war assists`
                      }
                    >
                      {m.unverifiedAssists ?? '—'}
                    </span>
                  </div>
                )}
                {visibleCols.has('warLosses') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70" title={ALL_COLUMNS.find(c => c.key === 'warLosses')?.tooltip}>War Losses:</span>
                    <span
                      className="font-medium tabular-nums"
                      title={m.warLosses === undefined ? LEGACY_BREAKDOWN_TOOLTIP : `${m.warLosses} non-winning outgoing war attempts`}
                    >
                      {m.warLosses ?? '—'}
                    </span>
                  </div>
                )}
                {visibleCols.has('inside') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Total war attempts:</span>
                    <span className="font-medium tabular-nums">{m.inside}</span>
                  </div>
                )}
                {visibleCols.has('lostWarScore') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Lost war points:</span>
                    <span
                      className="font-medium text-right tabular-nums"
                      title={m.lostWarAttacks === undefined ? 'Not recorded in this saved report; regenerate to see loss points' : `${m.lostWarAttacks} lost war attacks`}
                    >
                      {m.lostWarScore ?? '—'}
                      {m.lostWarAttacks !== undefined && (
                        <small className="block text-xs font-normal text-base-content/70">
                          {`${m.lostWarAttacks} ${m.lostWarAttacks === 1 ? 'attack' : 'attacks'}`}
                        </small>
                      )}
                    </span>
                  </div>
                )}
                {visibleCols.has('validOutside') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Outside hits:</span>
                    <span className="font-medium tabular-nums">{m.validOutside}</span>
                  </div>
                )}
                {visibleCols.has('invalidOutside') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Other outside hits:</span>
                    <span className="font-medium tabular-nums">{m.invalidOutside}</span>
                  </div>
                )}
                {visibleCols.has('defensiveHosps') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Hospitalized teammates:</span>
                    <span className="font-medium tabular-nums">{m.defensiveHosps}</span>
                  </div>
                )}
                {visibleCols.has('defensiveRevives') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Our revives:</span>
                    <span className="font-medium tabular-nums">{m.defensiveRevives}</span>
                  </div>
                )}
                {visibleCols.has('offensiveRevives') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Other revives:</span>
                    <span className="font-medium tabular-nums">{m.offensiveRevives}</span>
                  </div>
                )}
                {visibleCols.has('validScore') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Score:</span>
                    <span className="font-medium tabular-nums">{m.validScore.toFixed(1)}</span>
                  </div>
                )}
                {!visibleCols.has('member') && visibleCols.has('effectiveShares') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Earned Shares:</span>
                    <span className={`font-bold tabular-nums ${TIER_COLORS[m.shareTier] || 'text-base-content'}`}>
                      {m.effectiveShares.toFixed(2)}x
                    </span>
                  </div>
                )}
                {visibleCols.has('losses') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Hits taken:</span>
                    <span className="font-medium tabular-nums">
                      {m.losses === 0 ? '—' : <span className="text-error font-medium">{m.losses}</span>}
                    </span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
        {sortedMembers.length === 0 && (
          <div className="text-center py-4 text-base-content/60 italic text-xs">
            No attack data available.
          </div>
        )}
      </div>
    </div>
  );
}
