import type { PayoutPlan } from '../components/war/types';
import { calculateFinancialPayout, type PayoutFinancialBreakdown, type PayoutRosterMember } from './payout-calculation';
import { PayoutCalculationError } from './payout-financial-input';

/** Build only after the service has checked authority, trust and frozen state. */
export function buildFinancialPayoutPlan(
  factionId: number, roster: PayoutRosterMember[], body: any,
  actor: { id: number; name: string }, at: string,
): PayoutPlan & { financial: PayoutFinancialBreakdown } {
  // Version 1 policy is fixed here; an arbitrary client base/mode is ignored.
  const financial = calculateFinancialPayout(factionId, roster, body.financial, body.distribution, 'after-expenses');
  if (body.budget !== undefined && body.budget !== financial.budgetCash) throw new PayoutCalculationError('Submitted budget conflicts with the calculated member cash budget.');
  if (body.remainder !== undefined && body.remainder !== financial.remainderCash) throw new PayoutCalculationError('Submitted remainder conflicts with the calculated remainder.');
  const distribution = financial.distribution.map((row, index) => {
    const draft = body.distribution[index];
    if (draft.paid === true) throw new PayoutCalculationError('Drafts cannot mark payments paid.');
    if (draft.amount !== undefined && draft.amount !== row.amount) throw new PayoutCalculationError('Submitted member amount conflicts with base allocation plus bonus.');
    return { ...row, paid: false, paymentRevision: 0, paymentHistory: [] };
  });
  return { budget: financial.budgetCash, remainder: financial.remainderCash, distribution, financial,
    acceptedBy: actor.name, acceptedById: actor.id, acceptedAt: at };
}
