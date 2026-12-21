import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateFinancialPayout } from '../../src/lib/payout-calculation';

const inputs: any = await import('../../src/lib/payout-financial-input.ts').catch(() => ({}));

test('whole-dollar input accepts safe dollars without silently transforming invalid cash', () => {
  assert.equal(typeof inputs.parseCashInput, 'function');
  for (const [input, expected] of [['0', 0], ['1250000', 1250000], ['9007199254740991', Number.MAX_SAFE_INTEGER]] as const) {
    assert.equal(inputs.parseCashInput(input), expected);
  }
  for (const input of ['', '-1', '1.2', '1e3', 'Infinity', 'NaN', '$3', '1,23', '9007199254740992']) {
    assert.throws(() => inputs.parseCashInput(input), /whole|safe|dollar/i);
  }
});

test('percentage input converts at most two decimal places to exact basis points', () => {
  assert.equal(typeof inputs.parsePercentInput, 'function');
  for (const [input, expected] of [['0', 0], ['1', 100], ['1.25', 125], ['0.01', 1], ['33.33', 3333], ['100.00', 10000]] as const) {
    assert.equal(inputs.parsePercentInput(input), expected);
  }
  for (const input of ['', '-1', '100.01', '1.234', '.2', '1e2', 'NaN', 'Infinity']) {
    assert.throws(() => inputs.parsePercentInput(input), /percent/i);
  }
});

test('financialAcceptanceInput serializes single-faction financial fields without legacy alliance or share keys', () => {
  const breakdown = calculateFinancialPayout(
    55523,
    [{ attackerId: 1, member: 'Adolin', validScore: 10 }],
    { version: 1, grossCash: 1000, expensesCash: 100, factionBasisPoints: 1000 },
    [{ memberId: 1, weight: 10, enabled: true, receivesBonus: false, bonusCash: 0 }],
    'gross',
  );
  const payload = inputs.financialAcceptanceInput(breakdown);
  assert.deepEqual(payload.financial, {
    version: 1,
    grossCash: 1000,
    expensesCash: 100,
    factionBasisPoints: 1000,
    preferredFactionBase: 'gross',
  });
  assert.equal('raBasisPoints' in payload.financial, false);
  assert.equal('customCutBasisPoints' in payload.financial, false);
  assert.equal('customCutLabel' in payload.financial, false);
  assert.deepEqual(payload.distribution, [
    { memberId: 1, weight: 10, enabled: true, receivesBonus: false, bonusCash: 0 },
  ]);
});
