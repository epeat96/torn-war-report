import { Icon } from '../ui/Icon';
import React, { useState, useMemo } from 'react';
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
  { key: 'offensive', label: 'Other factions', align: 'right' },
  { key: 'defensive', label: 'Our faction', align: 'right' },
  { key: 'failed', label: 'Failed', align: 'right' },
  { key: 'avgChancePct', label: 'Average chance %', align: 'right' },
] as const;

export const RevivesTable: React.FC<RevivesTableProps> = ({ members, onExportCsv }) => {
  const [sortConfig, setSortConfig] = useState<{ key: keyof MemberReviveMetrics, direction: 'asc' | 'desc' } | null>(null);

  const sortedMembers = useMemo(() => {
    const sortableMembers = [...members];
    if (sortConfig !== null) {
      sortableMembers.sort((a, b) => {
        if (a[sortConfig.key] < b[sortConfig.key]) {
          return sortConfig.direction === 'asc' ? -1 : 1;
        }
        if (a[sortConfig.key] > b[sortConfig.key]) {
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
          <h3 className="theme-section-title flex items-center gap-2">
            <Icon name="heart" />
            <span>Hospital &amp; Revives Report</span>
          </h3>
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
        {' '}{members.length} members.
      </p>
      <details className="mb-3 border border-[var(--theme-separator)] bg-base-100">
        <summary className={`cursor-pointer min-h-11 p-3 text-sm ${tableControlFocus}`}>About these counts</summary>
        <p className="p-3 pt-0 text-sm">Total counts all tries. Our faction and Other factions count successful revives. Average chance is the reported chance of success across all tries.</p>
      </details>

      {/* Desktop view */}
      <div className="hidden md:block overflow-x-auto theme-panel-raised">
        <table className="table table-sm table-zebra w-full">
          <caption className="sr-only">Member revives. Activate a column button to sort.</caption>
          <thead>
            <tr>
              {COLUMNS.map(col => (
                <th
                  key={col.key}
                  scope="col"
                  aria-sort={sortConfig?.key === col.key ? (sortConfig.direction === 'asc' ? 'ascending' : 'descending') : undefined}
                  className={`text-sm font-semibold whitespace-nowrap ${col.align === 'left' ? 'text-left' : 'text-right'}`}
                >
                  <button type="button" onClick={() => requestSort(col.key)}
                    aria-label={`${col.label}: sort ${sortConfig?.key === col.key && sortConfig.direction === 'asc' ? 'descending' : 'ascending'}`}
                    className={`min-h-11 min-w-11 px-2 w-full cursor-pointer text-inherit normal-case tracking-normal ${col.align === 'left' ? 'text-left' : 'text-right'} ${tableControlFocus}`}>
                    {col.label}
                    <span aria-hidden="true">{sortConfig?.key === col.key ? (sortConfig.direction === 'asc' ? ' ↑' : ' ↓') : ' ↕'}</span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sortedMembers.map((m) => (
              <tr key={m.reviverId}>
                <th scope="row" className="text-left font-medium whitespace-nowrap">{m.member}</th>
                <td className="text-right whitespace-nowrap">{m.total}</td>
                <td className="text-right whitespace-nowrap">{m.successful}</td>
                <td className="text-right whitespace-nowrap text-warning">{m.offensive}</td>
                <td className="text-right whitespace-nowrap text-info">{m.defensive}</td>
                <td className="text-right whitespace-nowrap text-error">{m.failed}</td>
                <td className="text-right whitespace-nowrap">{m.avgChancePct.toFixed(1)}%</td>
              </tr>
            ))}
            {members.length === 0 && (
              <tr>
                <td colSpan={7} className="text-center py-4 text-base-content/60 italic">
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
                <span className="text-base-content/70">Other factions:</span>
                <span className="font-medium text-warning">{m.offensive}</span>
              </div>
              <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                <span className="text-base-content/70">Our faction:</span>
                <span className="font-medium text-info">{m.defensive}</span>
              </div>
              <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                <span className="text-base-content/70">Failed:</span>
                <span className="font-medium text-error">{m.failed}</span>
              </div>
              <div className="flex justify-between items-center py-0.5 border-b border-base-content/5 col-span-2">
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
