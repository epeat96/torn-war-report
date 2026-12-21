import test from 'node:test';
import assert from 'node:assert/strict';
import type { FinancialRecipientInput } from '../../src/lib/payout-calculation';
const calc: any = await import('../../src/lib/payout-calculation.ts');
const roster = [
  { attackerId: 1, member: 'Adolin', validScore: 10 },
  { attackerId: 2, member: 'Lift', validScore: 0 },
];
const rows = [
  { memberId: 1, weight: 10, enabled: true, receivesBonus: false, bonusCash: 0 },
  { memberId: 2, weight: 0, enabled: true, receivesBonus: true, bonusCash: 7 },
];
const input = {
  version: 1,
  grossCash: 1000,
  expensesCash: 100,
  factionBasisPoints: 2000,
};

function calculate(changes = {}, recipients: FinancialRecipientInput[] = rows, factionId = 53765, base = 'after-expenses') {
  assert.equal(typeof calc.calculateFinancialPayout, 'function');
  return calc.calculateFinancialPayout(factionId, roster, { ...input, ...changes }, recipients, base);
}

test('expenses precede faction cut, then bonuses reserve cash before member pool', () => {
  const result = calculate();
  assert.equal(result.semantics, 'expenses-faction-bonuses-pool');
  assert.deepEqual(
    [result.afterExpensesCash, result.factionBaseCash, result.factionCutCash],
    [900, 900, 180],
  );
  assert.deepEqual(
    [result.budgetCash, result.totalBonusCash, result.memberPoolCash, result.totalDistributedCash, result.remainderCash],
    [720, 7, 713, 720, 0],
  );
  assert.deepEqual(result.distribution.map((r: any) => [r.baseAmountCash, r.bonusCash, r.amount]), [[713, 0, 713], [0, 7, 7]]);
  assert.equal(result.factionBaseUsed, 'after-expenses');
  assert.equal(result.version, 1);
});

test('calculator supports selectable gross or after-expenses faction cut base', () => {
  const result = calculate({}, rows, 53765, 'gross');
  assert.equal(result.factionCutCash, 200);
  assert.equal(result.memberPoolCash, 693);
  assert.equal(result.factionBaseUsed, 'gross');
});

test('gross faction cut automatically falls back to after-expenses when gross cut would exhaust the pool', () => {
  const result = calculate(
    { grossCash: 1000, expensesCash: 600, factionBasisPoints: 5000 },
    [{ ...rows[0], receivesBonus: true, bonusCash: 10 }],
    53765,
    'gross',
  );
  // Gross 50% = 500 > 400 afterExpenses -> falls back to after-expenses: 50% of 400 = 200; 400 - 200 - 10 = 190
  assert.equal(result.factionBaseUsed, 'after-expenses');
  assert.equal(result.factionBaseCash, 400);
  assert.equal(result.factionCutCash, 200);
  assert.equal(result.memberPoolCash, 190);
  assert.equal(result.distribution[0].amount, 200);

  const noFallback = calculate(
    { grossCash: 1000, expensesCash: 500, factionBasisPoints: 4900 },
    [{ ...rows[0], receivesBonus: true, bonusCash: 8 }],
    53765,
    'gross',
  );
  // Gross 49% = 490; 500 - 490 - 8 = 2 > 0 -> keeps gross
  assert.equal(noFallback.factionBaseUsed, 'gross');
  assert.equal(noFallback.memberPoolCash, 2);
});

test('fractional percentages floor exact cuts to dollars, and rounding remainder stays in faction', () => {
  const result = calculate(
    { grossCash: 101, expensesCash: 0, factionBasisPoints: 125 },
    [{ ...rows[0], weight: 1 }, { ...rows[1], weight: 1, receivesBonus: false, bonusCash: 0 }],
  );
  // 101 * 125 / 10000 = 1; pool = 100; 50 each; remainder 0
  assert.deepEqual([result.factionCutCash, result.memberPoolCash, result.remainderCash], [1, 100, 0]);
  assert.deepEqual(result.distribution.map((r: any) => r.amount), [50, 50]);

  const odd = calculate(
    { grossCash: 100, expensesCash: 0, factionBasisPoints: 100 },
    [{ ...rows[0], weight: 1 }, { ...rows[1], weight: 1, receivesBonus: false, bonusCash: 0 }],
  );
  assert.deepEqual([odd.factionCutCash, odd.memberPoolCash, odd.remainderCash], [1, 99, 1]);
  assert.deepEqual(odd.distribution.map((r: any) => r.amount), [49, 49]);
});

test('empty or zero weights retain positive pool as remainder without fallback payouts', () => {
  assert.equal(calculate({}, []).remainderCash, 720);
  const result = calculate({}, [{ ...rows[1] }]);
  assert.equal(result.distribution[0].amount, 7);
  assert.equal(result.remainderCash, 713);
  assert.equal(result.perUnitCash, null);
});

test('excessive deductions, exhausted pools, malformed inputs and overflow reject instead of capping', () => {
  for (const change of [
    { expensesCash: 1001 }, { grossCash: 0, expensesCash: 0 }, { expensesCash: 1000 },
    { factionBasisPoints: 10000 }, { factionBasisPoints: 10001 },
    { factionBasisPoints: 1.5 }, { factionBasisPoints: -1 }, { factionBasisPoints: NaN }, { grossCash: Infinity },
    { grossCash: Number.MAX_SAFE_INTEGER + 1 }, { expensesCash: -1 }, { version: 2 },
  ]) assert.throws(() => calculate(change));
  assert.throws(() => calculate({}, [{ ...rows[0], receivesBonus: true, bonusCash: 1000 }]), /positive|deductions|bonus|money/i);
  assert.throws(() => calculate({}, [{ ...rows[0], baseAmountOverrideCash: 1000 }]), /cash available for payouts/i);
  assert.throws(() => calculate({}, rows, 53765, 'unknown'));
});

test('confirmed 100m example reserves cuts and bonuses exactly once', () => {
  const result = calculate({ grossCash: 100_000_000, expensesCash: 10_000_000 }, [
    { ...rows[0], receivesBonus: true, bonusCash: 5_000_000 },
  ]);
  assert.deepEqual(
    [result.afterExpensesCash, result.factionCutCash, result.memberPoolCash, result.budgetCash],
    [90_000_000, 18_000_000, 67_000_000, 72_000_000],
  );
  assert.equal(result.distribution[0].amount, 72_000_000);
});
