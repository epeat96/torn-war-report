import test from 'node:test';
import assert from 'node:assert/strict';

const calc: any = await import('../../src/lib/payout-calculation.ts').catch(() => ({}));
const roster = [
  { attackerId: 1, member: 'Adolin', effectiveShares: 1 },
  { attackerId: 2, member: 'Shallan', effectiveShares: 2 },
  { attackerId: 3, member: 'Lift', effectiveShares: 0 },
];
const row = (memberId = 1, shares = 1, extra = {}) => ({ memberId, shares, enabled: true, receivesBonus: false, bonusCash: 0, ...extra });
const allocate = (pool: number, rows: any[], members = roster) => {
  assert.equal(typeof calc.allocateSharePool, 'function');
  return calc.allocateSharePool(pool, members, rows);
};

test('exact shares allocate whole dollars and preserve remainder with authoritative names', () => {
  const result = allocate(101, [row(1, 0.1, { member: 'Forged' }), row(2, 0.2)]);
  assert.deepEqual(result.distribution.map((r: any) => [r.member, r.baseAmountCash, r.bonusCash, r.amount]), [
    ['Adolin', 33, 0, 33], ['Shallan', 67, 0, 67],
  ]);
  assert.equal(result.remainderCash, 1);
  assert.equal(result.roundingRemainderCash, 1);
});

test('large cash values allocate exactly without intermediate float overflow', () => {
  const result = allocate(Number.MAX_SAFE_INTEGER, [row(1), row(2)]);
  assert.deepEqual(result.distribution.map((r: any) => r.amount), [4503599627370495, 4503599627370495]);
  assert.equal(result.remainderCash, 1);
});

test('zero-share roster member can receive reserved bonus; disabled members receive nothing', () => {
  const result = allocate(10, [row(1, 0), row(2, 1, { enabled: false }), row(3, 0, { receivesBonus: true, bonusCash: 7 })]);
  assert.deepEqual(result.distribution.map((r: any) => [r.baseAmountCash, r.amount]), [[0, 0], [0, 0], [0, 7]]);
  assert.equal(result.totalBonusCash, 7);
  assert.equal(result.remainderCash, 10);
  assert.equal(result.roundingRemainderCash, 0);
  assert.equal(allocate(10, []).remainderCash, 10);
});

test('manual base overrides preserve budget conservation and explicit bonuses', () => {
  const result = allocate(10, [row(1, 1, { baseAmountOverrideCash: 3, receivesBonus: true, bonusCash: 2 }), row(2, 1)]);
  assert.deepEqual(result.distribution.map((r: any) => [r.baseAmountCash, r.bonusCash, r.amount]), [[3, 2, 5], [5, 0, 5]]);
  assert.equal(result.remainderCash, 2);
  assert.equal(result.roundingRemainderCash, 0);
  assert.throws(() => allocate(10, [row(1, 1, { baseAmountOverrideCash: 11 })]), /pay is higher than the cash for shares/i);
});

test('invalid cash, shares, flags, duplicate and unknown recipients are rejected', () => {
  for (const rows of [
    [row(1), row(1)], [row(99)], [row(1, NaN)], [row(1, Infinity)], [row(1, -1)], [row(1, 2.1)],
    [row(1, 1, { enabled: 1 })], [row(1, 1, { receivesBonus: 1 })],
    [row(1, 1, { bonusCash: 2 })], [row(1, 1, { receivesBonus: true, bonusCash: -1 })],
    [row(1, 1, { receivesBonus: true, bonusCash: Number.MAX_SAFE_INTEGER + 1 })],
    [row(1, 1, { enabled: false, receivesBonus: true, bonusCash: 2 })],
    [row(1, 1, { enabled: false, baseAmountOverrideCash: 1 })],
  ]) assert.throws(() => allocate(10, rows));
  for (const pool of [-1, NaN, Infinity, 1.1, Number.MAX_SAFE_INTEGER + 1]) assert.throws(() => allocate(pool, []));
  assert.throws(() => allocate(10, [row(1, 1, { receivesBonus: true, bonusCash: Number.MAX_SAFE_INTEGER }), row(2, 1, { receivesBonus: true, bonusCash: 1 })]));
  assert.throws(() => allocate(10, [row(1)], [roster[0], roster[0]]), /member list/i);
});

test('displayed per-share rate is exact to cents and zero-share allocation has no rate', () => {
  const result = allocate(101, [row(1, 0.1), row(2, 0.2)]);
  assert.equal(result.totalShares, '0.3');
  assert.equal(result.perShareCash, '336.66');
  assert.equal(allocate(0, [row(1, 0)]).perShareCash, null);
  assert.equal(allocate(100, [row(1, 0.0000001)]).perShareCash, '1000000000.00');
});
