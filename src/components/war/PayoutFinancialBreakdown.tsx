import type { PayoutFinancialBreakdown as FinancialBreakdown } from '../../lib/payout-calculation';

export const payoutCashText = (cash: number) => `$${cash.toLocaleString('en-US')}`;
export const payoutRateText = (rate: string | null) => {
  if (rate === null) return 'No shares';
  const [whole, fraction] = rate.split('.');
  return `$${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${fraction}`;
};

/** Render calculated or frozen payout summary values. */
export function PayoutFinancialBreakdown({ breakdown }: { breakdown: FinancialBreakdown }) {
  const line = (label: string, value: string, emphasized = false) => (
    <div className={`flex min-w-0 flex-wrap justify-between gap-x-4 gap-y-1 ${emphasized ? 'font-semibold text-primary' : ''}`}>
      <dt>{label}</dt>
      <dd className="break-all tabular-nums">{value}</dd>
    </div>
  );
  return (
    <div className="news-clipping mb-4 text-sm">
      <h4 className="mb-2 text-base font-bold">Treasury Balance Sheet</h4>
      <dl className="space-y-2">
        {line('Cache sales', payoutCashText(breakdown.grossCash))}
        {breakdown.expensesCash > 0 && line('War costs', payoutCashText(breakdown.expensesCash))}
        {breakdown.customCutCash > 0 && line(`${breakdown.customCutLabel} (${breakdown.customCutBasisPoints / 100}%)`, payoutCashText(breakdown.customCutCash))}
        {breakdown.factionCutCash > 0 && line(`Faction cut (${breakdown.factionBasisPoints / 100}%)`, payoutCashText(breakdown.factionCutCash))}
        {breakdown.totalBonusCash > 0 && line('Bonuses', payoutCashText(breakdown.totalBonusCash))}
        {breakdown.sharePoolCash !== breakdown.grossCash && line('Cash for shares', payoutCashText(breakdown.sharePoolCash))}
        {line('Each share', payoutRateText(breakdown.perShareCash))}
        {line('Total payouts', payoutCashText(breakdown.totalDistributedCash), true)}
        {breakdown.remainderCash > 0 && line('Left in the faction', payoutCashText(breakdown.remainderCash))}
      </dl>
      {breakdown.factionBaseUsed === 'after-custom-cut' && (
        <p className="mt-3 text-xs theme-text-muted">
          The faction cut uses the money left after {breakdown.customCutLabel} so there is enough left to pay members.
        </p>
      )}
    </div>
  );
}
