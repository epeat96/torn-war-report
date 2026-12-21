import { formatTornCurrency, type ArmorySnapshot } from '../../lib/armory';

export interface ArmoryKpiStripProps {
  snapshot: ArmorySnapshot;
}

export function ArmoryKpiStrip({ snapshot }: ArmoryKpiStripProps) {
  const loanedPct =
    snapshot.totalItems > 0
      ? `${((snapshot.totalLoaned / snapshot.totalItems) * 100).toFixed(1)}% of stock`
      : 'No items in stock';

  const valuationNote =
    snapshot.uniqueItems === 0
      ? 'No items to value'
      : snapshot.unpricedItemCount > 0
        ? `${snapshot.uniqueItems - snapshot.unpricedItemCount}/${snapshot.uniqueItems} unique priced`
        : `${snapshot.uniqueItems.toLocaleString('en-US')} unique items valued`;

  return (
    <dl
      aria-label="Armory and balance key metrics"
      className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 border-y-2 border-[var(--theme-border)] bg-[var(--theme-surface-raised)]"
    >
      <div className="min-w-0 p-3.5 sm:p-4 border-b lg:border-b-0 border-r border-[var(--theme-separator)] space-y-1">
        <dt className="news-byline">Total Armory Worth</dt>
        <dd
          className="text-xl sm:text-2xl font-bold text-base-content ledger-num break-words"
          title={formatTornCurrency(snapshot.totalArmoryWorth)}
        >
          {snapshot.marketPricesAvailable || snapshot.totalArmoryWorth > 0
            ? formatTornCurrency(snapshot.totalArmoryWorth, { compact: snapshot.totalArmoryWorth >= 1_000_000_000 })
            : '—'}
        </dd>
        <p className="text-xs theme-text-muted ledger-num">{valuationNote}</p>
      </div>

      <div className="min-w-0 p-3.5 sm:p-4 border-b lg:border-b-0 sm:border-r border-[var(--theme-separator)] space-y-1">
        <dt className="news-byline">Faction Balance</dt>
        <dd
          className="text-xl sm:text-2xl font-bold text-base-content ledger-num break-words"
          title={snapshot.balanceAvailable ? formatTornCurrency(snapshot.factionBalance) : 'Balance unavailable'}
        >
          {snapshot.balanceAvailable
            ? formatTornCurrency(snapshot.factionBalance, { compact: Math.abs(snapshot.factionBalance) >= 1_000_000_000 })
            : '—'}
        </dd>
        <p className="text-xs theme-text-muted ledger-num">
          {snapshot.balanceAvailable
            ? `${snapshot.factionPoints.toLocaleString('en-US')} vault pts`
            : 'Permission unavailable'}
        </p>
      </div>

      <div className="min-w-0 p-3.5 sm:p-4 border-b lg:border-b-0 border-r sm:border-r-0 lg:border-r border-[var(--theme-separator)] space-y-1">
        <dt className="news-byline">Member Balances</dt>
        <dd
          className="text-xl sm:text-2xl font-bold text-base-content ledger-num break-words"
          title={snapshot.balanceAvailable ? formatTornCurrency(snapshot.totalMemberBalances) : 'Balance unavailable'}
        >
          {snapshot.balanceAvailable
            ? formatTornCurrency(snapshot.totalMemberBalances, { compact: Math.abs(snapshot.totalMemberBalances) >= 1_000_000_000 })
            : '—'}
        </dd>
        <p className="text-xs theme-text-muted ledger-num">
          {snapshot.balanceAvailable
            ? `${snapshot.memberBalances.length.toLocaleString('en-US')} members · ${snapshot.totalMemberPoints.toLocaleString('en-US')} pts`
            : 'Permission unavailable'}
        </p>
      </div>

      <div className="min-w-0 p-3.5 sm:p-4 border-b sm:border-b-0 sm:border-r border-[var(--theme-separator)] space-y-1">
        <dt className="news-byline">Total Items</dt>
        <dd className="text-xl sm:text-2xl font-bold text-base-content ledger-num">
          {snapshot.totalItems.toLocaleString('en-US')}
        </dd>
        <p className="text-xs theme-text-muted ledger-num">
          {snapshot.uniqueItems.toLocaleString('en-US')} unique · {snapshot.totalAvailable.toLocaleString('en-US')} avail
        </p>
      </div>

      <div className="min-w-0 p-3.5 sm:p-4 col-span-2 sm:col-span-1 space-y-1">
        <dt className="news-byline">Loaned Items</dt>
        <dd className="text-xl sm:text-2xl font-bold text-base-content ledger-num">
          {snapshot.totalLoaned.toLocaleString('en-US')}
        </dd>
        <p className="text-xs theme-text-muted ledger-num">{loanedPct}</p>
      </div>
    </dl>
  );
}
