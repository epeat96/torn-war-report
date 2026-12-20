import { useId } from 'react';

export const tableControlFocus = 'focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2';

export function TableMobileSort({ columns, sort, onChange }: {
  columns: readonly { key: string; label: string }[];
  sort: { key: string; direction: 'asc' | 'desc' } | null;
  onChange: (key: string, direction: 'asc' | 'desc') => void;
}) {
  const id = useId();
  return (
    <div className="md:hidden flex flex-wrap items-center gap-2 mb-3">
      <label htmlFor={id}>Sort by</label>
      <select id={id} value={sort?.key ?? ''}
        className={`select select-bordered min-h-11 max-w-full ${tableControlFocus}`}
        onChange={event => onChange(event.target.value, sort?.direction ?? 'asc')}>
        <option value="" disabled>Report order</option>
        {columns.map(column => <option key={column.key} value={column.key}>{column.label}</option>)}
      </select>
      {(['asc', 'desc'] as const).map(direction => (
        <button key={direction} type="button" disabled={!sort}
          aria-label={`Sort ${direction === 'asc' ? 'ascending' : 'descending'}`}
          aria-pressed={sort?.direction === direction}
          onClick={() => sort && onChange(sort.key, direction)}
          className={`btn btn-sm min-h-11 min-w-11 ${sort?.direction === direction ? 'btn-primary' : 'btn-outline'} ${tableControlFocus}`}>
          <span aria-hidden="true">{direction === 'asc' ? '↑' : '↓'}</span>
        </button>
      ))}
    </div>
  );
}
