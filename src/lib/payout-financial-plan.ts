import type { PayoutPlan } from '../components/war/types';
import {
  calculateFinancialPayout,
  type PayoutFinancialBreakdown,
  type PayoutRosterMember,
  type PreferredFactionBase,
} from './payout-calculation';
import { PayoutCalculationError } from './payout-financial-input';

/** Build a validated payout plan using the officer's selected faction cut base. */
export function buildFinancialPayoutPlan(
  factionId: number,
  roster: PayoutRosterMember[],
  body: any,
  actor: { id: number; name: string },
  at: string,
  preferredFactionBase: PreferredFactionBase = body?.financial?.preferredFactionBase ?? 'after-expenses',
): PayoutPlan & { financial: PayoutFinancialBreakdown } {
  const financial = calculateFinancialPayout(
    factionId,
    roster,
    body.financial,
    body.distribution,
    preferredFactionBase,
  );
  if (body.budget !== undefined && body.budget !== financial.budgetCash) {
    throw new PayoutCalculationError('Submitted budget conflicts with the calculated member cash budget.');
  }
  if (body.remainder !== undefined && body.remainder !== financial.remainderCash) {
    throw new PayoutCalculationError('Submitted remainder conflicts with the calculated remainder.');
  }
  const distribution = financial.distribution.map((row, index) => {
    const draft = body.distribution[index];
    if (draft.paid === true) throw new PayoutCalculationError('Drafts cannot mark payments paid.');
    if (draft.amount !== undefined && draft.amount !== row.amount) {
      throw new PayoutCalculationError('Submitted member amount conflicts with base allocation plus bonus.');
    }
    return { ...row, paid: false, paymentRevision: 0, paymentHistory: [] };
  });
  return {
    budget: financial.budgetCash,
    remainder: financial.remainderCash,
    distribution,
    financial,
    acceptedBy: actor.name,
    acceptedById: actor.id,
    acceptedAt: at,
  };
}
