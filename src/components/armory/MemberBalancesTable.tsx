import {
  formatTornCurrency,
  type ArmoryMemberBalance,
  type MemberBalanceSortKey,
  type SortDirection,
} from '../../lib/armory';
import { tableControlFocus, TableMobileSort } from '../../lib/table-accessibility-controls';

export interface MemberBalancesTableProps {
  members: readonly ArmoryMemberBalance[];
  balanceAvailable: boolean;
  sortKey: MemberBalanceSortKey;
  sortDirection: SortDirection;
  onSortChange: (key: MemberBalanceSortKey, direction?: SortDirection) => void;
  hasSearch: boolean;
  onClearSearch: () => void;
}

const BALANCE_COLUMNS: readonly { key: MemberBalanceSortKey; label: string; numeric?: boolean }[] = [
  { key: 'playerName', label: 'Player' },
  { key: 'money', label: 'Cash Balance', numeric: true },
  { key: 'points', label: 'Points Balance', numeric: true },
];

export function MemberBalancesTable({
  members,
  balanceAvailable,
  sortKey,
  sortDirection,
  onSortChange,
  hasSearch,
  onClearSearch,
}: MemberBalancesTableProps) {
  if (!balanceAvailable) {
    return (
      <div className="news-clipping space-y-2">
        <p className="font-semibold text-base-content">Member balances are unavailable.</p>
        <p className="text-sm theme-text-muted">
          Your Torn API key or faction role did not return faction balance data. Ask faction leadership for balance/banking API access if you need member vault ledgers.
        </p>
      </div>
    );
  }

  if (members.length === 0) {
    return (
      <div className="news-clipping text-center py-8 space-y-3">
        <p className="text-base font-semibold text-base-content">
          {hasSearch
            ? 'No faction members match your search.'
            : 'No member balances are currently recorded in the faction vault.'}
        </p>
        {hasSearch && (
          <button
            type="button"
            className={`btn btn-sm btn-outline min-h-11 ${tableControlFocus}`}
            onClick={onClearSearch}
          >
            Clear Search
          </button>
        )}
      </div>
    );
  }

  const filteredMoneyTotal = members.reduce((sum, m) => sum + m.money, 0);
  const filteredPointsTotal = members.reduce((sum, m) => sum + m.points, 0);

  return (
    <div className="space-y-3">
      <TableMobileSort
        columns={BALANCE_COLUMNS.map(col => ({ key: col.key, label: col.label }))}
        sort={{ key: sortKey, direction: sortDirection }}
        onChange={(key, dir) => onSortChange(key as MemberBalanceSortKey, dir)}
      />

      {/* Desktop Ledger Table */}
      <div className="hidden md:block overflow-x-auto border border-[var(--theme-separator)] bg-base-100">
        <table className="table table-sm w-full">
          <thead>
            <tr>
              {BALANCE_COLUMNS.map(col => {
                const isActive = sortKey === col.key;
                const ariaSort = isActive
                  ? sortDirection === 'asc'
                    ? 'ascending'
                    : 'descending'
                  : 'none';
                return (
                  <th
                    key={col.key}
                    scope="col"
                    aria-sort={ariaSort}
                    className={col.numeric ? 'text-right' : 'text-left'}
                  >
                    <button
                      type="button"
                      onClick={() => onSortChange(col.key)}
                      className={`inline-flex items-center gap-1 min-h-11 px-1 font-semibold text-xs uppercase tracking-wider text-base-content hover:underline ${col.numeric ? 'justify-end ml-auto' : 'justify-start'} ${tableControlFocus}`}
                    >
                      <span>{col.label}</span>
                      <span aria-hidden="true" className="ledger-num text-xs">
                        {isActive ? (sortDirection === 'asc' ? '↑' : '↓') : '↕'}
                      </span>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {members.map(member => (
              <tr key={member.playerId} className="hover:bg-base-300/60">
                <td className="font-medium text-base-content">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span>{member.playerName}</span>
                    <span className="text-xs theme-text-muted ledger-num">
                      [{member.playerId}]
                    </span>
                  </div>
                </td>
                <td
                  className={`text-right ledger-num font-semibold ${member.money < 0 ? 'text-error' : 'text-base-content'}`}
                >
                  {formatTornCurrency(member.money)}
                </td>
                <td className="text-right ledger-num">
                  {member.points.toLocaleString('en-US')}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-[var(--theme-border)] bg-[var(--theme-surface-raised)] font-semibold text-base-content">
              <td>Total ({members.length.toLocaleString('en-US')} members)</td>
              <td
                className={`text-right ledger-num ${filteredMoneyTotal < 0 ? 'text-error' : 'text-base-content'}`}
              >
                {formatTornCurrency(filteredMoneyTotal)}
              </td>
              <td className="text-right ledger-num">
                {filteredPointsTotal.toLocaleString('en-US')}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Mobile Cards */}
      <ul className="md:hidden space-y-2.5" aria-label="Member balances list">
        {members.map(member => (
          <li
            key={member.playerId}
            className="border border-[var(--theme-border)] bg-base-100 p-3.5 space-y-2"
          >
            <div className="flex items-baseline justify-between gap-2">
              <p className="font-semibold text-base-content break-words">{member.playerName}</p>
              <span className="text-xs theme-text-muted ledger-num">[{member.playerId}]</span>
            </div>
            <dl className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--theme-separator)] text-xs">
              <div>
                <dt className="theme-text-muted">Cash Balance</dt>
                <dd
                  className={`ledger-num font-semibold ${member.money < 0 ? 'text-error' : 'text-base-content'}`}
                >
                  {formatTornCurrency(member.money)}
                </dd>
              </div>
              <div>
                <dt className="theme-text-muted">Points</dt>
                <dd className="ledger-num font-semibold text-base-content">
                  {member.points.toLocaleString('en-US')}
                </dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
    </div>
  );
}
