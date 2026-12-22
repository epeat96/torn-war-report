import { Icon } from '../ui/Icon';
import { useState, useMemo, useEffect, useRef } from 'react';
import type { MemberAttackMetrics } from './types';
import { DEFAULT_SCORING_CONFIG, type ScoringConfig } from '../../lib/warConfig';
import { TableMobileSort, tableControlFocus } from '../../lib/table-accessibility-controls';

interface AttacksTableProps {
  members: MemberAttackMetrics[];
  onExportCsv: () => void;
  scoringConfig?: ScoringConfig;
}

interface AttackColumnDef {
  key: keyof MemberAttackMetrics;
  label: string;
  defaultVisible: boolean;
  tooltip?: string;
}

const ALL_COLUMNS: readonly AttackColumnDef[] = [
  { key: 'member', label: 'Member', defaultVisible: true },
  { key: 'rank', label: 'Rank', defaultVisible: true },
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
  { key: 'losses', label: 'Hits taken', defaultVisible: true },
  {
    key: 'armoryXanaxTotal',
    label: 'Armory Xanax',
    defaultVisible: false,
    tooltip: 'Xanax used from or pulled/given from the faction armory during the selected pre-war and war window. Does not include personal Xanax or overdoses.',
  },
  {
    key: 'attacksPerXanax',
    label: 'Attacks / Xan',
    defaultVisible: false,
    tooltip: 'Total outgoing attacks divided by faction armory Xanax taken (1 Xanax = 250 energy, about 10 standard attacks).',
  },
] as const;

const ARMORY_XANAX_COLUMN_KEYS = new Set<keyof MemberAttackMetrics>([
  'armoryXanaxTotal',
  'attacksPerXanax',
]);

const LEGACY_BREAKDOWN_TOOLTIP = 'Not recorded in this saved report; regenerate to see war breakdown';

export default function AttacksTable({
  members,
  onExportCsv,
  scoringConfig = DEFAULT_SCORING_CONFIG,
}: AttacksTableProps) {
  const hasArmoryXanax = useMemo(
    () => members.some(m => m.armoryXanaxTotal !== undefined),
    [members],
  );
  const availableColumns = useMemo(
    () =>
      hasArmoryXanax
        ? ALL_COLUMNS
        : ALL_COLUMNS.filter(col => !ARMORY_XANAX_COLUMN_KEYS.has(col.key)),
    [hasArmoryXanax],
  );
  const [sortConfig, setSortConfig] = useState<{ key: keyof MemberAttackMetrics; direction: 'asc' | 'desc' } | null>(null);
  const [visibleCols, setVisibleCols] = useState<Set<string>>(() => {
    const initial = new Set(ALL_COLUMNS.filter(c => c.defaultVisible).map(c => c.key));
    if (members.some(m => m.armoryXanaxTotal !== undefined)) {
      initial.add('armoryXanaxTotal');
      initial.add('attacksPerXanax');
    }
    return initial;
  });
  const prevHasArmoryXanaxRef = useRef(hasArmoryXanax);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const [hasHorizontalOverflow, setHasHorizontalOverflow] = useState(false);

  useEffect(() => {
    const prev = prevHasArmoryXanaxRef.current;
    prevHasArmoryXanaxRef.current = hasArmoryXanax;
    if (prev === hasArmoryXanax) return;
    if (hasArmoryXanax) {
      setVisibleCols(current => {
        const next = new Set(current);
        next.add('armoryXanaxTotal');
        next.add('attacksPerXanax');
        return next;
      });
    } else {
      setVisibleCols(current => {
        const next = new Set(current);
        next.delete('armoryXanaxTotal');
        next.delete('attacksPerXanax');
        return next;
      });
      setSortConfig(current =>
        current && ARMORY_XANAX_COLUMN_KEYS.has(current.key) ? null : current,
      );
    }
  }, [hasArmoryXanax]);

  const visibleAvailableColumns = useMemo(
    () => availableColumns.filter(col => visibleCols.has(col.key)),
    [availableColumns, visibleCols],
  );

  useEffect(() => {
    const el = tableScrollRef.current;
    if (!el) return;
    const checkOverflow = () => {
      setHasHorizontalOverflow(el.scrollWidth > el.clientWidth + 1);
    };
    checkOverflow();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(checkOverflow);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', checkOverflow);
    return () => window.removeEventListener('resize', checkOverflow);
  }, [visibleCols, members.length]);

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
        if (aValue == null) return bValue == null ? 0 : 1;
        if (bValue == null) return -1;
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
          <h3 className="theme-section-title">Front-Page Attack Report</h3>
          <p className="news-byline">War Wins · Assists · Losses · Outside Hits · Score</p>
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
        <summary className={`cursor-pointer text-sm p-3 min-h-11 font-medium ${tableControlFocus}`}>
          Choose columns ({visibleAvailableColumns.length} of {availableColumns.length} shown)
        </summary>
        <fieldset className="flex gap-2 text-xs flex-wrap p-3 pt-0">
          <legend className="sr-only">Visible columns</legend>
          {availableColumns.map(col => (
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
        columns={availableColumns}
        sort={sortConfig}
        onChange={(key, direction) => setSortConfig({ key: key as keyof MemberAttackMetrics, direction })}
      />
      <p role="status" aria-live="polite" aria-atomic="true" className="text-xs text-base-content/80 mb-3">
        {sortConfig
          ? `Sorted by ${availableColumns.find(col => col.key === sortConfig.key)?.label}, ${sortConfig.direction === 'asc' ? 'ascending' : 'descending'}.`
          : 'Report order.'}
        {' '}{members.length} {members.length === 1 ? 'member' : 'members'}.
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
            Score adds war wins × {weights.warWin}, verified assists × {weights.verifiedAssist}, unverified assists × {weights.unverifiedAssist}, war losses × {weights.warLoss}, outside hits × {weights.validOutside}, our revives × {weights.defensiveRevive}, other revives × {weights.offensiveRevive}, and hospitalized teammates × {weights.defensiveHosp}.
          </p>
        </div>
      </details>

      {hasHorizontalOverflow && (
        <p className="hidden md:block text-xs theme-text-muted mb-1.5">
          Scroll sideways to see more columns. Member names stay pinned on the left.
        </p>
      )}

      {/* Desktop view */}
      <div
        ref={tableScrollRef}
        tabIndex={hasHorizontalOverflow ? 0 : undefined}
        className="hidden md:block overflow-x-auto"
      >
        <table className="table table-sm table-zebra w-full">
          <caption className="sr-only">Member attacks and score. Activate a column button to sort.</caption>
          <thead>
            <tr>
              {visibleAvailableColumns.map(col => {
                const isMember = col.key === 'member';
                return (
                  <th
                    key={col.key}
                    scope="col"
                    title={col.tooltip}
                    aria-sort={sortConfig?.key === col.key ? (sortConfig.direction === 'asc' ? 'ascending' : 'descending') : undefined}
                    className={`px-1.5 py-1 text-xs font-semibold align-bottom [overflow-wrap:normal] break-normal ${
                      isMember
                        ? 'text-left whitespace-nowrap sticky left-0 z-20 bg-base-100 border-r border-[var(--theme-separator)]'
                        : 'text-right whitespace-normal leading-tight'
                    }`}
                  >
                    <button
                      type="button"
                      title={col.tooltip}
                      onClick={() => requestSort(col.key)}
                      aria-label={`${col.label}: sort ${sortConfig?.key === col.key && sortConfig.direction === 'asc' ? 'descending' : 'ascending'}`}
                      className={`inline-flex items-center gap-1 min-h-11 min-w-11 px-1.5 py-1 w-full cursor-pointer text-inherit normal-case tracking-normal leading-tight [overflow-wrap:normal] break-normal ${
                        isMember ? 'justify-start text-left whitespace-nowrap' : 'justify-end text-right whitespace-normal'
                      } ${tableControlFocus}`}
                    >
                      <span>{col.label}</span>
                      <span aria-hidden="true" className="shrink-0 whitespace-nowrap">{sortConfig?.key === col.key ? (sortConfig.direction === 'asc' ? '↑' : '↓') : '↕'}</span>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {sortedMembers.map((m, rowIndex) => (
                <tr key={m.attackerId}>
                  {visibleCols.has('member') && (
                    <th
                      scope="row"
                      className={`text-left font-medium whitespace-nowrap px-2.5 py-2 sticky left-0 z-10 border-r border-[var(--theme-separator)] ${
                        rowIndex % 2 === 1 ? 'bg-base-200' : 'bg-base-100'
                      }`}
                    >
                      {m.member}
                    </th>
                  )}
                  {visibleCols.has('rank') && (
                    <td className="px-2 py-2 text-right whitespace-nowrap">
                      {m.rank}
                    </td>
                  )}
                  {visibleCols.has('warWins') && (
                    <td
                      className="px-2 py-2 text-right whitespace-nowrap tabular-nums"
                      title={m.warWins === undefined ? LEGACY_BREAKDOWN_TOOLTIP : `${m.warWins} winning war hits`}
                    >
                      {m.warWins ?? '—'}
                    </td>
                  )}
                  {visibleCols.has('verifiedAssists') && (
                    <td
                      className="px-2 py-2 text-right whitespace-nowrap tabular-nums"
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
                      className="px-2 py-2 text-right whitespace-nowrap tabular-nums"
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
                      className="px-2 py-2 text-right whitespace-nowrap tabular-nums"
                      title={m.warLosses === undefined ? LEGACY_BREAKDOWN_TOOLTIP : `${m.warLosses} non-winning outgoing war attempts`}
                    >
                      {m.warLosses ?? '—'}
                    </td>
                  )}
                  {visibleCols.has('inside') && (
                    <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">{m.inside}</td>
                  )}
                  {visibleCols.has('lostWarScore') && (
                    <td
                      className="px-2 py-2 text-right whitespace-nowrap tabular-nums"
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
                    <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">{m.validOutside}</td>
                  )}
                  {visibleCols.has('invalidOutside') && (
                    <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">{m.invalidOutside}</td>
                  )}
                  {visibleCols.has('defensiveHosps') && (
                    <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">{m.defensiveHosps}</td>
                  )}
                  {visibleCols.has('defensiveRevives') && (
                    <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">{m.defensiveRevives}</td>
                  )}
                  {visibleCols.has('offensiveRevives') && (
                    <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">{m.offensiveRevives}</td>
                  )}
                  {visibleCols.has('validScore') && (
                    <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">{m.validScore.toFixed(1)}</td>
                  )}
                  {visibleCols.has('losses') && (
                    <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">
                      {m.losses === 0 ? '—' : <span className="text-error font-medium">{m.losses}</span>}
                    </td>
                  )}
                  {hasArmoryXanax && visibleCols.has('armoryXanaxTotal') && (
                    <td
                      className="px-2 py-2 text-right whitespace-nowrap tabular-nums"
                      title={`${m.armoryXanaxUsed ?? 0} used, ${m.armoryXanaxPulled ?? 0} pulled/given from armory`}
                    >
                      {m.armoryXanaxTotal ?? '—'}
                    </td>
                  )}
                  {hasArmoryXanax && visibleCols.has('attacksPerXanax') && (
                    <td
                      className="px-2 py-2 text-right whitespace-nowrap tabular-nums"
                      title={
                        m.attacksPerXanax != null
                          ? `${m.total} total attacks across ${m.armoryXanaxTotal ?? 0} armory Xanax`
                          : 'No faction armory Xanax taken in this window'
                      }
                    >
                      {m.attacksPerXanax != null ? m.attacksPerXanax.toFixed(1) : '—'}
                    </td>
                  )}
                </tr>
            ))}
            {sortedMembers.length === 0 && (
              <tr>
                <td
                  colSpan={visibleAvailableColumns.length}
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
        {sortedMembers.map((m) => (
            <div key={m.attackerId} className="theme-panel p-3">
              {visibleCols.has('member') && (
                <div className="flex items-center justify-between pb-2 border-b border-base-content/10 mb-2">
                  <span className="font-[var(--theme-font-display)] font-bold text-base text-primary">
                    {m.member}
                  </span>
                </div>
              )}
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                {visibleCols.has('rank') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Rank:</span>
                    <span className="font-medium">
                      {m.rank}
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
                {visibleCols.has('losses') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Hits taken:</span>
                    <span className="font-medium tabular-nums">
                      {m.losses === 0 ? '—' : <span className="text-error font-medium">{m.losses}</span>}
                    </span>
                  </div>
                )}
                {hasArmoryXanax && visibleCols.has('armoryXanaxTotal') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70" title={ALL_COLUMNS.find(c => c.key === 'armoryXanaxTotal')?.tooltip}>Armory Xanax:</span>
                    <span
                      className="font-medium tabular-nums"
                      title={`${m.armoryXanaxUsed ?? 0} used, ${m.armoryXanaxPulled ?? 0} pulled/given from armory`}
                    >
                      {m.armoryXanaxTotal ?? '—'}
                    </span>
                  </div>
                )}
                {hasArmoryXanax && visibleCols.has('attacksPerXanax') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70" title={ALL_COLUMNS.find(c => c.key === 'attacksPerXanax')?.tooltip}>Attacks / Xan:</span>
                    <span
                      className="font-medium tabular-nums"
                      title={
                        m.attacksPerXanax != null
                          ? `${m.total} total attacks across ${m.armoryXanaxTotal ?? 0} armory Xanax`
                          : 'No faction armory Xanax taken in this window'
                      }
                    >
                      {m.attacksPerXanax != null ? m.attacksPerXanax.toFixed(1) : '—'}
                    </span>
                  </div>
                )}
              </div>
            </div>
        ))}
        {sortedMembers.length === 0 && (
          <div className="text-center py-4 text-base-content/60 italic text-xs">
            No attack data available.
          </div>
        )}
      </div>
    </div>
  );
}
