import test from 'node:test';
import assert from 'node:assert/strict';
import type { FinancialRecipientInput } from '../../src/lib/payout-calculation';
const calc: any = await import('../../src/lib/payout-calculation.ts');
const roster = [
  { attackerId: 1, member: 'Adolin', effectiveShares: 1 },
  { attackerId: 2, member: 'Lift', effectiveShares: 0 },
];
const rows = [
  { memberId: 1, shares: 1, enabled: true, receivesBonus: false, bonusCash: 0 },
  { memberId: 2, shares: 0, enabled: true, receivesBonus: true, bonusCash: 7 },
];
const input = {
  version: 1,
  grossCash: 1000,
  expensesCash: 100,
  customCutBasisPoints: 1000,
  customCutLabel: 'Alliance cut',
  factionBasisPoints: 2000,
};

function calculate(changes = {}, recipients: FinancialRecipientInput[] = rows, factionId = 53765, base = 'after-expenses') {
  assert.equal(typeof calc.calculateFinancialPayout, 'function');
  return calc.calculateFinancialPayout(factionId, roster, { ...input, ...changes }, recipients, base);
}

test('expenses precede custom and faction cuts, then bonuses reserve cash before shares', () => {
  const result = calculate();
  assert.equal(result.semantics, 'expenses-custom-faction-bonuses-shares');
  assert.equal(result.customCutLabel, 'Alliance cut');
  assert.deepEqual(
    [result.afterExpensesCash, result.customCutBaseCash, result.customCutCash, result.afterCustomCutCash, result.factionBaseCash, result.factionCutCash],
    [900, 900, 90, 810, 900, 180],
  );
  assert.deepEqual(
    [result.budgetCash, result.totalBonusCash, result.sharePoolCash, result.totalDistributedCash, result.remainderCash],
    [630, 7, 623, 630, 0],
  );
  assert.deepEqual(result.distribution.map((r: any) => [r.baseAmountCash, r.bonusCash, r.amount]), [[623, 0, 623], [0, 7, 7]]);
  assert.equal(result.factionBaseUsed, 'after-expenses');
  assert.equal(result.version, 1);
});

test('custom cut label defaults to Custom cut when blank or omitted', () => {
  assert.equal(calculate({ customCutLabel: undefined }).customCutLabel, 'Custom cut');
  assert.equal(calculate({ customCutLabel: '   ' }).customCutLabel, 'Custom cut');
  assert.equal(calculate({ customCutLabel: '  Coalition fee  ' }).customCutLabel, 'Coalition fee');
});

test('calculator supports selectable gross or after-expenses faction cut base', () => {
  const result = calculate({}, rows, 53765, 'gross');
  assert.equal(result.factionCutCash, 200);
  assert.equal(result.sharePoolCash, 603);
  assert.equal(result.factionBaseUsed, 'gross');
});

test('faction cut automatically falls back to after-custom-cut only when preferred cut leaves no positive share pool', () => {
  const result = calculate({ customCutBasisPoints: 5000, factionBasisPoints: 5000 }, [{ ...rows[0], receivesBonus: true, bonusCash: 10 }]);
  assert.equal(result.factionBaseUsed, 'after-custom-cut');
  assert.equal(result.factionBaseCash, 450);
  assert.equal(result.factionCutCash, 225);
  assert.equal(result.sharePoolCash, 215);
  assert.equal(result.distribution[0].amount, 225);
  const noFallback = calculate({ customCutBasisPoints: 5000, factionBasisPoints: 4900 }, [{ ...rows[0], receivesBonus: true, bonusCash: 8 }]);
  assert.equal(noFallback.factionBaseUsed, 'after-expenses');
  assert.equal(noFallback.sharePoolCash, 1);
});

test('any faction id including former hardcoded id 55523 can configure custom cuts freely', () => {
  const withCustomCut = calculate({ customCutBasisPoints: 1000, customCutLabel: 'Alliance tax' }, rows, 55523);
  assert.equal(withCustomCut.customCutCash, 90);
  assert.equal(withCustomCut.customCutLabel, 'Alliance tax');
  assert.equal(withCustomCut.sharePoolCash, 623);

  const withoutCustomCut = calculate({ customCutBasisPoints: 0 }, rows, 55523);
  assert.equal(withoutCustomCut.customCutCash, 0);
  assert.equal(withoutCustomCut.sharePoolCash, 713);
});

test('fractional percentages floor exact cuts to dollars, and share rounding remains in faction', () => {
  const result = calculate(
    { grossCash: 101, expensesCash: 0, customCutBasisPoints: 333, factionBasisPoints: 125 },
    [{ ...rows[0], shares: 1 }, { ...rows[1], shares: 1, receivesBonus: false, bonusCash: 0 }],
  );
  assert.deepEqual([result.customCutCash, result.factionCutCash, result.sharePoolCash, result.remainderCash], [3, 1, 97, 1]);
  assert.deepEqual(result.distribution.map((r: any) => r.amount), [48, 48]);
});

test('empty or zero shares retain positive pool as remainder without fallback payouts', () => {
  assert.equal(calculate({}, []).remainderCash, 630);
  const result = calculate({}, [{ ...rows[1] }]);
  assert.equal(result.distribution[0].amount, 7);
  assert.equal(result.remainderCash, 623);
  assert.equal(result.perShareCash, null);
});

test('excessive deductions, exhausted pools, malformed inputs and overflow reject instead of capping', () => {
  for (const change of [
    { expensesCash: 1001 }, { grossCash: 0, expensesCash: 0 }, { expensesCash: 1000 },
    { customCutBasisPoints: 10000 }, { factionBasisPoints: 10000 }, { factionBasisPoints: 10001 },
    { customCutBasisPoints: 1.5 }, { customCutBasisPoints: -1 }, { factionBasisPoints: NaN }, { grossCash: Infinity },
    { grossCash: Number.MAX_SAFE_INTEGER + 1 }, { expensesCash: -1 }, { version: 2 },
  ]) assert.throws(() => calculate(change));
  assert.throws(() => calculate({}, [{ ...rows[0], receivesBonus: true, bonusCash: 1000 }]), /positive|deductions|bonus|money/i);
  assert.throws(() => calculate({}, [{ ...rows[0], baseAmountOverrideCash: 1000 }]), /cash for shares/i);
  assert.throws(() => calculate({}, rows, 53765, 'unknown'));
});

test('confirmed 100m example reserves cuts and bonuses exactly once', () => {
  const result = calculate({ grossCash: 100_000_000, expensesCash: 10_000_000 }, [
    { ...rows[0], receivesBonus: true, bonusCash: 5_000_000 },
  ]);
  assert.deepEqual(
    [result.afterExpensesCash, result.customCutCash, result.factionCutCash, result.sharePoolCash, result.budgetCash],
    [90_000_000, 9_000_000, 18_000_000, 58_000_000, 63_000_000],
  );
  assert.equal(result.distribution[0].amount, 63_000_000);
});
