import test from 'node:test';
import assert from 'node:assert/strict';
const module: any = await import('../../src/lib/payout-financial-plan.ts').catch(() => ({}));
const roster = [{ attackerId: 1, member: 'Lift', validScore: 0 }];
const body = {
  financial: {
    version: 1,
    grossCash: 1000,
    expensesCash: 100,
    factionBasisPoints: 2000,
  },
  distribution: [{ memberId: 1, member: 'Forged', weight: 0, enabled: true, receivesBonus: true, bonusCash: 7 }],
};
const build = (changes = {}, preferredFactionBase?: 'after-expenses' | 'gross') => {
  assert.equal(typeof module.buildFinancialPayoutPlan, 'function');
  return module.buildFinancialPayoutPlan(
    53765,
    roster,
    { ...body, ...changes },
    { id: 99, name: 'Kaladin' },
    '2026-10-23T20:00:00Z',
    preferredFactionBase,
  );
};

test('payout plan defaults to after-expenses base and strips forged names/payment claims', () => {
  const plan = build();
  assert.equal(plan.financial.factionCutCash, 180);
  assert.equal(plan.financial.preferredFactionBase, 'after-expenses');
  assert.equal(plan.budget, 720);
  assert.equal(plan.remainder, 713);
  assert.deepEqual(plan.distribution[0], {
    memberId: 1,
    member: 'Lift',
    weight: 0,
    enabled: true,
    receivesBonus: true,
    bonusCash: 7,
    calculatedBaseCash: 0,
    baseAmountCash: 0,
    amount: 7,
    paid: false,
    paymentRevision: 0,
    paymentHistory: [],
  });
});

test('payout plan supports officer-selectable gross faction cut base', () => {
  const viaBody = build({ financial: { ...body.financial, preferredFactionBase: 'gross' } });
  assert.equal(viaBody.financial.preferredFactionBase, 'gross');
  assert.equal(viaBody.financial.factionBaseUsed, 'gross');
  assert.equal(viaBody.financial.factionCutCash, 200);
  assert.equal(viaBody.budget, 700);

  const viaArg = build({}, 'gross');
  assert.equal(viaArg.financial.preferredFactionBase, 'gross');
  assert.equal(viaArg.financial.factionCutCash, 200);
});

test('conflicting budgets, remainders, final amounts and draft paid flags are rejected', () => {
  for (const change of [
    { budget: 721 },
    { remainder: 712 },
    { distribution: [{ ...body.distribution[0], amount: 8 }] },
    { distribution: [{ ...body.distribution[0], paid: true }] },
  ]) assert.throws(() => build(change));
  assert.equal(build({ budget: 720, remainder: 713, distribution: [{ ...body.distribution[0], amount: 7 }] }).distribution[0].amount, 7);
});
