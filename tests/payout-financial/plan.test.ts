import test from 'node:test';
import assert from 'node:assert/strict';
const module: any = await import('../../src/lib/payout-financial-plan.ts').catch(() => ({}));
const roster = [{ attackerId: 1, member: 'Lift', effectiveShares: 0 }];
const body = { financial: { version: 1, grossCash: 1000, expensesCash: 100, raBasisPoints: 1000, factionBasisPoints: 2000, preferredFactionBase: 'gross' }, distribution: [{ memberId: 1, member: 'Forged', shares: 0, enabled: true, receivesBonus: true, bonusCash: 7 }] };
const build = (changes = {}) => {
  assert.equal(typeof module.buildFinancialPayoutPlan, 'function');
  return module.buildFinancialPayoutPlan(53765, roster, { ...body, ...changes }, { id: 99, name: 'Kaladin' }, '2026-10-23T20:00:00Z');
};
test('server plan freezes policy and strips client names/payment claims', () => {
  const plan = build();
  assert.equal(plan.financial.factionCutCash, 180);
  assert.equal(plan.financial.preferredFactionBase, 'after-expenses');
  assert.equal(plan.budget, 630);
  assert.equal(plan.remainder, 623);
  assert.deepEqual(plan.distribution[0], { memberId: 1, member: 'Lift', shares: 0, enabled: true, receivesBonus: true, bonusCash: 7, calculatedBaseCash: 0, baseAmountCash: 0, amount: 7, paid: false, paymentRevision: 0, paymentHistory: [] });
});
test('conflicting budgets, remainders, final amounts and draft paid flags are rejected', () => {
  for (const change of [{ budget: 631 }, { remainder: 622 }, { distribution: [{ ...body.distribution[0], amount: 8 }] }, { distribution: [{ ...body.distribution[0], paid: true }] }]) assert.throws(() => build(change));
  assert.equal(build({ budget: 630, remainder: 623, distribution: [{ ...body.distribution[0], amount: 7 }] }).distribution[0].amount, 7);
});
