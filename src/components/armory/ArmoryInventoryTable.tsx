import {
  ARMORY_CATEGORY_LABELS,
  formatLoanedToList,
  formatTornCurrency,
  getItemLoanStatus,
  type ArmoryItem,
  type ArmorySortKey,
  type SortDirection,
} from '../../lib/armory';
import { tableControlFocus, TableMobileSort } from '../../lib/table-accessibility-controls';

export interface ArmoryInventoryTableProps {
  items: readonly ArmoryItem[];
  showCategoryColumn: boolean;
  sortKey: ArmorySortKey;
  sortDirection: SortDirection;
  onSortChange: (key: ArmorySortKey, direction?: SortDirection) => void;
  hasActiveFilters: boolean;
  onClearFilters: () => void;
}

const ALL_SORT_COLUMNS: readonly { key: ArmorySortKey; label: string; numeric?: boolean }[] = [
  { key: 'name', label: 'Item' },
  { key: 'category', label: 'Category' },
  { key: 'quantity', label: 'Quantity', numeric: true },
  { key: 'available', label: 'Available', numeric: true },
  { key: 'loaned', label: 'Loaned', numeric: true },
  { key: 'loanedTo', label: 'Loaned To' },
  { key: 'unitValue', label: 'Unit Value', numeric: true },
  { key: 'totalValue', label: 'Total Value', numeric: true },
];

function LoanStatusBadge({ item }: { item: ArmoryItem }) {
  const status = getItemLoanStatus(item);
  if (status === 'Loaned') {
    return (
      <span className="inline-flex items-center px-2 py-0.5 text-xs font-medium border border-[var(--color-warning)] text-[var(--color-warning)] ledger-num">
        Loaned
      </span>
    );
  }
  if (status === 'Partially Loaned') {
    return (
      <span className="inline-flex items-center px-2 py-0.5 text-xs font-medium border border-[var(--theme-border)] text-base-content bg-base-300 ledger-num">
        Partial
      </span>
    );
  }
  if (status === 'Available') {
    return (
      <span className="inline-flex items-center px-2 py-0.5 text-xs font-medium border border-[var(--color-success)] text-[var(--color-success)] ledger-num">
        Available
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 text-xs font-medium border border-[var(--theme-separator)] theme-text-muted ledger-num">
      Empty
    </span>
  );
}

export function ArmoryInventoryTable({
  items,
  showCategoryColumn,
  sortKey,
  sortDirection,
  onSortChange,
  hasActiveFilters,
  onClearFilters,
}: ArmoryInventoryTableProps) {
  const columns = showCategoryColumn
    ? ALL_SORT_COLUMNS
    : ALL_SORT_COLUMNS.filter(col => col.key !== 'category');

  if (items.length === 0) {
    return (
      <div className="news-clipping text-center py-8 space-y-3">
        <p className="text-base font-semibold text-base-content">
          {hasActiveFilters
            ? 'No armory items match your current search or loan filter.'
            : 'No items recorded in this armory category.'}
        </p>
        {hasActiveFilters && (
          <button
            type="button"
            className={`btn btn-sm btn-outline min-h-11 ${tableControlFocus}`}
            onClick={onClearFilters}
          >
            Clear Search &amp; Filters
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <TableMobileSort
        columns={columns.map(col => ({ key: col.key, label: col.label }))}
        sort={{ key: sortKey, direction: sortDirection }}
        onChange={(key, dir) => onSortChange(key as ArmorySortKey, dir)}
      />

      {/* Desktop Ledger Table */}
      <div className="hidden md:block overflow-x-auto border border-[var(--theme-separator)] bg-base-100">
        <table className="table table-sm w-full">
          <caption className="sr-only">Armory inventory items</caption>
          <thead>
            <tr>
              {columns.map((col, idx) => {
                const isActive = sortKey === col.key;
                const isStickyFirst = idx === 0;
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
                    className={`${col.numeric ? 'text-right' : 'text-left'} whitespace-nowrap ${
                      isStickyFirst
                        ? 'sticky left-0 z-20 min-w-[11.5rem] bg-[var(--theme-surface-panel)] border-r border-[var(--theme-separator)] shadow-[inset_-1px_0_0_var(--theme-separator)]'
                        : ''
                    }`}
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
            {items.map(item => {
              const borrowersText = formatLoanedToList(item.loanedTo);
              return (
                <tr key={`${item.category}-${item.id}`} className="group hover:bg-[var(--theme-surface-raised)]">
                  <th
                    scope="row"
                    className="sticky left-0 z-10 min-w-[11.5rem] [overflow-wrap:break-word] bg-[var(--theme-surface-panel)] group-hover:bg-[var(--theme-surface-raised)] border-r border-[var(--theme-separator)] shadow-[inset_-1px_0_0_var(--theme-separator)] text-left font-medium text-base-content"
                  >
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span>{item.name}</span>
                      <span className="text-xs theme-text-muted ledger-num">#{item.id}</span>
                    </div>
                  </th>
                  {showCategoryColumn && (
                    <td className="text-xs theme-text-muted whitespace-nowrap">
                      {ARMORY_CATEGORY_LABELS[item.category]}
                    </td>
                  )}
                  <td className="text-right ledger-num font-medium whitespace-nowrap">
                    {item.quantity.toLocaleString('en-US')}
                  </td>
                  <td className="text-right ledger-num whitespace-nowrap">
                    {item.available.toLocaleString('en-US')}
                  </td>
                  <td className="text-right ledger-num whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-2">
                      <span>{item.loaned.toLocaleString('en-US')}</span>
                      <LoanStatusBadge item={item} />
                    </div>
                  </td>
                  <td className="max-w-xs text-xs text-base-content break-words">
                    {borrowersText}
                  </td>
                  <td className="text-right ledger-num whitespace-nowrap">
                    {formatTornCurrency(item.unitValue)}
                  </td>
                  <td className="text-right ledger-num font-semibold text-base-content whitespace-nowrap">
                    {formatTornCurrency(item.totalValue)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Stacked Broadsheet Cards */}
      <ul className="md:hidden space-y-3" aria-label="Armory inventory list">
        {items.map(item => {
          const borrowersText = formatLoanedToList(item.loanedTo);
          return (
            <li
              key={`${item.category}-${item.id}`}
              className="border border-[var(--theme-border)] bg-base-100 p-3.5 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-base-content break-words">{item.name}</p>
                  <p className="text-xs theme-text-muted ledger-num">
                    #{item.id} · {ARMORY_CATEGORY_LABELS[item.category]}
                  </p>
                </div>
                <LoanStatusBadge item={item} />
              </div>

              <dl className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--theme-separator)] text-xs">
                <div>
                  <dt className="theme-text-muted">Quantity</dt>
                  <dd className="ledger-num font-semibold text-base-content">
                    {item.quantity.toLocaleString('en-US')}
                  </dd>
                </div>
                <div>
                  <dt className="theme-text-muted">Available</dt>
                  <dd className="ledger-num font-semibold text-base-content">
                    {item.available.toLocaleString('en-US')}
                  </dd>
                </div>
                <div>
                  <dt className="theme-text-muted">Loaned</dt>
                  <dd className="ledger-num font-semibold text-base-content">
                    {item.loaned.toLocaleString('en-US')}
                  </dd>
                </div>
                <div>
                  <dt className="theme-text-muted">Unit Value</dt>
                  <dd className="ledger-num text-base-content">
                    {formatTornCurrency(item.unitValue)}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="theme-text-muted">Total Value</dt>
                  <dd className="ledger-num font-semibold text-base-content">
                    {formatTornCurrency(item.totalValue)}
                  </dd>
                </div>
              </dl>

              {item.loanedTo.length > 0 && (
                <div className="pt-2 border-t border-[var(--theme-separator)] text-xs">
                  <span className="theme-text-muted">Loaned to: </span>
                  <span className="text-base-content break-words">{borrowersText}</span>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
