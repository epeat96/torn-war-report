import React, { useState, useMemo, useEffect, useRef } from 'react';
import type { MemberReviveMetrics } from './types';
import { TableMobileSort, tableControlFocus } from '../../lib/table-accessibility-controls';

interface RevivesTableProps {
  members: MemberReviveMetrics[];
  onExportCsv: () => void;
}

const COLUMNS = [
  { key: 'member', label: 'Member', align: 'left' },
  { key: 'total', label: 'Total', align: 'right' },
  { key: 'successful', label: 'Successful', align: 'right' },
  { key: 'defensive', label: 'Our Faction (Def)', align: 'right' },
  { key: 'offensive', label: 'War Opponent (Off)', align: 'right' },
  { key: 'outside', label: 'Outside', align: 'right' },
  { key: 'failed', label: 'Failed', align: 'right' },
  { key: 'avgChancePct', label: 'Average chance %', align: 'right' },
] as const;

export const RevivesTable: React.FC<RevivesTableProps> = ({ members, onExportCsv }) => {
  const [sortConfig, setSortConfig] = useState<{ key: keyof MemberReviveMetrics, direction: 'asc' | 'desc' } | null>(null);
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const [hasHorizontalOverflow, setHasHorizontalOverflow] = useState(false);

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
  }, [members.length]);

  const sortedMembers = useMemo(() => {
    const sortableMembers = [...members];
    if (sortConfig !== null) {
      sortableMembers.sort((a, b) => {
        const valA = a[sortConfig.key] ?? 0;
        const valB = b[sortConfig.key] ?? 0;
        if (valA < valB) {
          return sortConfig.direction === 'asc' ? -1 : 1;
        }
        if (valA > valB) {
          return sortConfig.direction === 'asc' ? 1 : -1;
        }
        return 0;
      });
    }
    return sortableMembers;
  }, [members, sortConfig]);

  const requestSort = (key: keyof MemberReviveMetrics) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  return (
    <div className="flex flex-col">
      <div className="news-entry-header mb-4">
        <div className="space-y-1">
          <h3 className="theme-section-title">Hospital &amp; Revives Report</h3>
          <p className="news-byline">Successful &amp; Failed Revives for Your Faction and Others</p>
        </div>
        <button type="button" aria-label="Export member revives CSV" className={`btn btn-primary btn-sm min-h-11 ${tableControlFocus}`} onClick={onExportCsv}>
          Export CSV
        </button>
      </div>

      <TableMobileSort columns={COLUMNS} sort={sortConfig}
        onChange={(key, direction) => setSortConfig({ key: key as keyof MemberReviveMetrics, direction })} />
      <p role="status" aria-live="polite" aria-atomic="true" className="text-xs text-base-content/80 mb-3">
        {sortConfig ? `Sorted by ${COLUMNS.find(col => col.key === sortConfig.key)?.label}, ${sortConfig.direction === 'asc' ? 'ascending' : 'descending'}.` : 'Report order.'}
        {' '}{members.length} {members.length === 1 ? 'member' : 'members'}.
      </p>
      <details className="mb-3 border border-[var(--theme-separator)] bg-base-100">
        <summary className={`cursor-pointer min-h-11 p-3 text-sm ${tableControlFocus}`}>About these counts</summary>
        <p className="p-3 pt-0 text-sm">Total counts all tries. Our Faction (Def), War Opponent (Off), and Outside count successful revives and add up to Successful. Average chance is the reported chance of success across all tries.</p>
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
        className="hidden md:block overflow-x-auto theme-panel-raised"
      >
        <table className="table table-sm table-zebra w-full">
          <caption className="sr-only">Member revives. Activate a column button to sort.</caption>
          <thead>
            <tr>
              {COLUMNS.map(col => {
                const isMember = col.key === 'member';
                return (
                  <th
                    key={col.key}
                    scope="col"
                    aria-sort={sortConfig?.key === col.key ? (sortConfig.direction === 'asc' ? 'ascending' : 'descending') : undefined}
                    className={`px-1.5 py-1 text-xs font-semibold align-bottom [overflow-wrap:normal] break-normal ${
                      isMember
                        ? 'text-left whitespace-nowrap sticky left-0 z-20 bg-base-300 border-r border-[var(--theme-separator)]'
                        : 'text-right whitespace-normal leading-tight'
                    }`}
                  >
                    <button
                      type="button"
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
              <tr key={m.reviverId}>
                <th
                  scope="row"
                  className={`text-left font-medium whitespace-nowrap px-2.5 py-2 sticky left-0 z-10 border-r border-[var(--theme-separator)] ${
                    rowIndex % 2 === 1 ? 'bg-base-200' : 'bg-base-300'
                  }`}
                >
                  {m.member}
                </th>
                <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">{m.total}</td>
                <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">{m.successful}</td>
                <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums text-success">{m.defensive}</td>
                <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums text-info">{m.offensive}</td>
                <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums text-warning">{m.outside ?? 0}</td>
                <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums text-error">{m.failed}</td>
                <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">{m.avgChancePct.toFixed(1)}%</td>
              </tr>
            ))}
            {members.length === 0 && (
              <tr>
                <td colSpan={8} className="text-center py-4 text-base-content/60 italic">
                  No revive data available.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile view */}
      <div className="md:hidden flex flex-col gap-3">
        {sortedMembers.map((m) => (
          <div key={m.reviverId} className="theme-panel-raised p-3">
            <div className="flex items-center justify-between pb-2 border-b border-[var(--theme-separator)] mb-2">
              <span className="font-[var(--theme-font-display)] font-bold text-base text-primary">
                {m.member}
              </span>
              <span className="badge badge-sm badge-outline badge-primary ledger-num">
                {m.total} Total
              </span>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
              <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                <span className="text-base-content/70">Successful:</span>
                <span className="font-medium">{m.successful}</span>
              </div>
              <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                <span className="text-base-content/70">Our Faction (Def):</span>
                <span className="font-medium text-success">{m.defensive}</span>
              </div>
              <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                <span className="text-base-content/70">War Opponent (Off):</span>
                <span className="font-medium text-info">{m.offensive}</span>
              </div>
              <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                <span className="text-base-content/70">Outside:</span>
                <span className="font-medium text-warning">{m.outside ?? 0}</span>
              </div>
              <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                <span className="text-base-content/70">Failed:</span>
                <span className="font-medium text-error">{m.failed}</span>
              </div>
              <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                <span className="text-base-content/70">Average chance %:</span>
                <span className="font-medium">{m.avgChancePct.toFixed(1)}%</span>
              </div>
            </div>
          </div>
        ))}
        {members.length === 0 && (
          <div className="text-center py-4 text-base-content/60 italic text-xs">
            No revive data available.
          </div>
        )}
      </div>
    </div>
  );
};
