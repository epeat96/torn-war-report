import test from 'node:test';
import assert from 'node:assert/strict';

import {
  calculatePayouts,
  createDefaultPayoutConfig,
  estimateWarRewardValue,
  PayoutEngineError,
  validatePercentageWeights,
  type PayoutMemberMetrics,
} from '../../src/lib/payout-engine.ts';
import type { PayoutRule } from '../../src/lib/payout-rules.ts';

function makeMember(
  overrides: Partial<PayoutMemberMetrics> & Pick<PayoutMemberMetrics, 'memberId' | 'memberName'>,
): PayoutMemberMetrics {
  return {
    warHits: 0,
    respect: 0,
    outsideHits: 0,
    verifiedAssists: 0,
    unverifiedAssists: 0,
    warLosses: 0,
    mugs: 0,
    hospitalizations: 0,
    friendlyRevives: 0,
    enemyRevives: 0,
    defensiveHosps: 0,
    avgFairFight: 0,
    lossesTaken: 0,
    excluded: false,
    ...overrides,
  };
}

// ── Percentage Weight Validation ────────────────────────────────────────────

test('validatePercentageWeights handles exact decimal summation without float noise', () => {
  const exact = validatePercentageWeights({
    warHits: 33.33,
    respect: 33.33,
    verifiedAssists: 33.34,
  });
  assert.equal(exact.totalWeight, 100);
  assert.equal(exact.remainingWeight, 0);
  assert.equal(exact.excessWeight, 0);
  assert.equal(exact.status, 'valid');
  assert.equal(exact.isValid, true);

  const under = validatePercentageWeights({ warHits: 55.5, respect: 24.5 });
  assert.equal(under.totalWeight, 80);
  assert.equal(under.remainingWeight, 20);
  assert.equal(under.excessWeight, 0);
  assert.equal(under.status, 'under');
  assert.equal(under.isValid, false);

  const over = validatePercentageWeights({ warHits: 70, respect: 45.25 });
  assert.equal(over.totalWeight, 115.25);
  assert.equal(over.remainingWeight, 0);
  assert.equal(over.excessWeight, 15.25);
  assert.equal(over.status, 'over');
  assert.equal(over.isValid, false);

  const empty = validatePercentageWeights({});
  assert.equal(empty.totalWeight, 0);
  assert.equal(empty.remainingWeight, 100);
  assert.equal(empty.status, 'empty');
});

// ── Percentage Mode: Gross - Expenses = Net & Largest-Remainder Rounding ────

test('percentage mode reconciles Net budget exactly via deterministic largest-remainder rounding', () => {
  const members: PayoutMemberMetrics[] = [
    makeMember({ memberId: 101, memberName: 'Alpha', warHits: 10, respect: 100 }),
    makeMember({ memberId: 102, memberName: 'Bravo', warHits: 10, respect: 100 }),
    makeMember({ memberId: 103, memberName: 'Charlie', warHits: 10, respect: 100 }),
  ];

  const config = createDefaultPayoutConfig({
    mode: 'percentage',
    grossBudget: 120_000_001,
    expenses: 20_000_000, // Net = 100,000,001 (not divisible by 3!)
    weights: { warHits: 60, respect: 40 },
  });

  const result = calculatePayouts(members, config);

  assert.equal(result.budget.grossCash, 120_000_001);
  assert.equal(result.budget.expensesCash, 20_000_000);
  assert.equal(result.budget.netCash, 100_000_001);
  assert.equal(result.budget.totalAllocatedCash, 100_000_001);
  assert.equal(result.budget.varianceCash, 0);
  assert.equal(result.budget.remainingCash, 0);
  assert.equal(result.budget.overBudgetCash, 0);
  assert.equal(result.budget.isOverBudget, false);
  assert.equal(result.budget.isReconciled, true);

  // 100,000,001 / 3 = 33,333,333.666... -> two members get 33,333,334 (lowest memberId tie-break), one gets 33,333,333
  assert.deepEqual(
    result.members.map((m) => [m.memberId, m.finalPayout]),
    [
      [101, 33_333_334],
      [102, 33_333_334],
      [103, 33_333_333],
    ],
  );
  assert.equal(result.allocationBar.status, 'balanced');
  assert.equal(result.allocationBar.performancePct, 100);
  assert.equal(result.allocationBar.remainingPct, 0);
});

test('percentage mode is deterministic regardless of input member order', () => {
  const a = makeMember({ memberId: 201, memberName: 'A', warHits: 1, respect: 10 });
  const b = makeMember({ memberId: 202, memberName: 'B', warHits: 1, respect: 10 });
  const c = makeMember({ memberId: 203, memberName: 'C', warHits: 1, respect: 10 });

  const config = createDefaultPayoutConfig({
    mode: 'percentage',
    grossBudget: 100,
    expenses: 0,
    weights: { warHits: 100, respect: 0 },
  });

  const forward = calculatePayouts([a, b, c], config);
  const reversed = calculatePayouts([c, b, a], config);

  const mapPayouts = (res: ReturnType<typeof calculatePayouts>) =>
    new Map(res.members.map((m) => [m.memberId, m.finalPayout]));

  assert.deepEqual(mapPayouts(forward), mapPayouts(reversed));
  // Remainder of 100/3 is 1 -> memberId 201 gets 34, 202 and 203 get 33
  assert.equal(mapPayouts(forward).get(201), 34);
  assert.equal(mapPayouts(forward).get(202), 33);
  assert.equal(mapPayouts(forward).get(203), 33);
});

test('percentage mode handles very large multi-trillion budgets without float overflow', () => {
  const members = [
    makeMember({ memberId: 1, memberName: 'Whale1', warHits: 1, respect: 1.5 }),
    makeMember({ memberId: 2, memberName: 'Whale2', warHits: 2, respect: 3.0 }),
  ];

  const config = createDefaultPayoutConfig({
    mode: 'percentage',
    grossBudget: 9_000_000_000_000_001, // near MAX_SAFE_INTEGER
    expenses: 0,
    weights: { warHits: 50, respect: 50 },
  });

  const result = calculatePayouts(members, config);
  assert.equal(result.budget.totalAllocatedCash, 9_000_000_000_000_001);
  assert.equal(result.budget.varianceCash, 0);
  assert.equal(result.budget.isReconciled, true);
  // 1/3 and 2/3 exact split
  assert.equal(result.members[0].finalPayout, 3_000_000_000_000_000);
  assert.equal(result.members[1].finalPayout, 6_000_000_000_000_001);
});

test('percentage mode detects under-100%, over-100%, and 0-activity weighted metrics', () => {
  const members = [
    makeMember({ memberId: 1, memberName: 'Alpha', warHits: 20, respect: 100, mugs: 0 }),
    makeMember({ memberId: 2, memberName: 'Bravo', warHits: 30, respect: 150, mugs: 0 }),
  ];

  // Under 100% (80% allocated)
  const underRes = calculatePayouts(
    members,
    createDefaultPayoutConfig({
      mode: 'percentage',
      grossBudget: 1_000_000,
      expenses: 0,
      weights: { warHits: 50, respect: 30 },
    }),
  );
  assert.equal(underRes.weightValidation?.status, 'under');
  assert.equal(underRes.budget.totalAllocatedCash, 800_000);
  assert.equal(underRes.budget.remainingCash, 200_000);
  assert.equal(underRes.allocationBar.status, 'under-budget');
  assert.ok(underRes.validationIssues.some((i) => i.code === 'WEIGHTS_UNDER_100'));

  // Over 100% (120% allocated)
  const overRes = calculatePayouts(
    members,
    createDefaultPayoutConfig({
      mode: 'percentage',
      grossBudget: 1_000_000,
      expenses: 0,
      weights: { warHits: 70, respect: 50 },
    }),
  );
  assert.equal(overRes.weightValidation?.status, 'over');
  assert.equal(overRes.budget.totalAllocatedCash, 1_200_000);
  assert.equal(overRes.budget.isOverBudget, true);
  assert.equal(overRes.budget.overBudgetCash, 200_000);
  assert.equal(overRes.budget.varianceCash, -200_000);
  assert.equal(overRes.allocationBar.status, 'over-budget');
  assert.ok(overRes.validationIssues.some((i) => i.code === 'WEIGHTS_OVER_100'));
  assert.ok(overRes.validationIssues.some((i) => i.code === 'OVER_BUDGET'));

  // 0-activity weighted metric (mugs has 20% weight, 0 mugs)
  const zeroActivityDefault = calculatePayouts(
    members,
    createDefaultPayoutConfig({
      mode: 'percentage',
      grossBudget: 1_000_000,
      expenses: 0,
      weights: { warHits: 80, respect: 0, mugs: 20 },
      redistributeZeroMetrics: false,
    }),
  );
  assert.equal(zeroActivityDefault.metricBreakdowns.mugs.unallocatedReason, 'no-activity');
  assert.equal(zeroActivityDefault.budget.totalAllocatedCash, 800_000);
  assert.equal(zeroActivityDefault.budget.remainingCash, 200_000);
  assert.ok(zeroActivityDefault.validationIssues.some((i) => i.code === 'ZERO_ACTIVITY_WEIGHTED_METRIC'));

  // With redistributeZeroMetrics: true, warHits absorbs the 20% from inactive mugs
  const redistributed = calculatePayouts(
    members,
    createDefaultPayoutConfig({
      mode: 'percentage',
      grossBudget: 1_000_000,
      expenses: 0,
      weights: { warHits: 80, respect: 0, mugs: 20 },
      redistributeZeroMetrics: true,
    }),
  );
  assert.equal(redistributed.budget.totalAllocatedCash, 1_000_000);
  assert.equal(redistributed.budget.varianceCash, 0);
  assert.equal(redistributed.members[0].finalPayout, 400_000);
  assert.equal(redistributed.members[1].finalPayout, 600_000);
});

// ── Flat Rate Mode ──────────────────────────────────────────────────────────

test('flat-rate mode preserves rates on 0-hit metrics and computes surplus and deficit cleanly', () => {
  const members = [
    makeMember({ memberId: 1, memberName: 'Alpha', warHits: 10, respect: 45.5, mugs: 0, verifiedAssists: 3 }),
    makeMember({ memberId: 2, memberName: 'Bravo', warHits: 5, respect: 20.25, mugs: 0, verifiedAssists: 1 }),
  ];

  // Surplus scenario (under Net budget)
  const surplus = calculatePayouts(
    members,
    createDefaultPayoutConfig({
      mode: 'flat-rate',
      grossBudget: 30_000_000,
      expenses: 5_000_000, // Net = 25,000,000
      flatRates: {
        warHits: 1_000_000,
        respect: 100_000,
        verifiedAssists: 250_000,
        mugs: 500_000, // 0 mugs across all members — rate must still be preserved!
      },
    }),
  );

  assert.equal(surplus.weightValidation, null);
  assert.equal(surplus.metricBreakdowns.mugs.rate, 500_000);
  assert.equal(surplus.metricBreakdowns.mugs.totalUnits, 0);
  assert.equal(surplus.metricBreakdowns.mugs.allocatedCash, 0);
  assert.equal(surplus.metricBreakdowns.mugs.unallocatedReason, 'no-activity');

  // Alpha: 10*1M + 45.5*100k + 3*250k = 10,000,000 + 4,550,000 + 750,000 = 15,300,000
  // Bravo: 5*1M + 20.25*100k + 1*250k = 5,000,000 + 2,025,000 + 250,000 = 7,275,000
  assert.equal(surplus.members[0].finalPayout, 15_300_000);
  assert.equal(surplus.members[1].finalPayout, 7_275_000);
  assert.equal(surplus.budget.totalAllocatedCash, 22_575_000);
  assert.equal(surplus.budget.netCash, 25_000_000);
  assert.equal(surplus.budget.remainingCash, 2_425_000);
  assert.equal(surplus.budget.overBudgetCash, 0);
  assert.equal(surplus.budget.isOverBudget, false);
  assert.equal(surplus.allocationBar.status, 'under-budget');

  // Over-budget deficit scenario
  const deficit = calculatePayouts(
    members,
    createDefaultPayoutConfig({
      mode: 'flat-rate',
      grossBudget: 20_000_000,
      expenses: 0,
      flatRates: {
        warHits: 1_000_000,
        respect: 100_000,
        verifiedAssists: 250_000,
        mugs: 500_000,
      },
    }),
  );
  assert.equal(deficit.budget.totalAllocatedCash, 22_575_000);
  assert.equal(deficit.budget.isOverBudget, true);
  assert.equal(deficit.budget.overBudgetCash, 2_575_000);
  assert.equal(deficit.budget.varianceCash, -2_575_000);
  assert.equal(deficit.allocationBar.status, 'over-budget');
  assert.ok(deficit.validationIssues.some((i) => i.code === 'OVER_BUDGET'));
});

test('flat-rate mode supports decimal cent rates without double-rounding drift', () => {
  const members = [
    makeMember({ memberId: 1, memberName: 'CentTester', warHits: 3, outsideHits: 3 }),
  ];

  // 3 * 100.25 + 3 * 100.25 = 300.75 + 300.75 = 601.50 -> rounds half-up to 602 (combined)
  const result = calculatePayouts(
    members,
    createDefaultPayoutConfig({
      mode: 'flat-rate',
      grossBudget: 1000,
      expenses: 0,
      flatRates: { warHits: 100.25, outsideHits: 100.25 },
    }),
  );
  assert.equal(result.members[0].performancePay, 602);
});

// ── Qualification, Slackers, Rules, Penalty Cap & Individual Adjustments ────

test('qualification separates slackers and excluded members while integrating rules, penalty cap, and adjustments', () => {
  const members = [
    makeMember({ memberId: 1, memberName: 'Carry', warHits: 20, respect: 200, avgFairFight: 2.6 }),
    makeMember({ memberId: 2, memberName: 'Fighter', warHits: 10, respect: 100, avgFairFight: 1.5 }),
    makeMember({ memberId: 3, memberName: 'Slacker', warHits: 2, respect: 10, avgFairFight: 1.2 }),
    makeMember({ memberId: 4, memberName: 'Excluded', warHits: 30, respect: 300, avgFairFight: 3.0, excluded: true }),
  ];

  const rules: PayoutRule[] = [
    {
      id: 'ff-bonus',
      name: 'High Fair Fight',
      enabled: true,
      metric: 'avgFairFight',
      operator: '>=',
      threshold: 2.25,
      effect: 'bonus',
      amountType: 'fixed',
      amount: 10_000_000,
    },
    {
      id: 'low-ff-penalty',
      name: 'Low Fair Fight',
      enabled: true,
      metric: 'avgFairFight',
      operator: '<',
      threshold: 1.75,
      effect: 'penalty',
      amountType: 'fixed',
      amount: 15_000_000,
    },
  ];

  const result = calculatePayouts(
    members,
    createDefaultPayoutConfig({
      mode: 'percentage',
      grossBudget: 100_000_000,
      expenses: 10_000_000, // Net = 90,000,000
      weights: { warHits: 50, respect: 50 },
      minAttacksRequired: 5,
      rules,
      penaltyCap: 5_000_000, // caps Fighter's 15M + 2M = 17M raw penalty down to 5M!
      individualAdjustments: {
        1: { bonus: 5_000_000, note: 'War leader bonus' },
        2: { penalty: 2_000_000, note: 'Late chain drop' },
      },
    }),
  );

  // Qualified: Carry (20 hits) & Fighter (10 hits). Slacker (2 hits) & Excluded get $0.
  assert.deepEqual(result.qualifiedMembers.map((m) => m.memberName), ['Carry', 'Fighter']);
  assert.deepEqual(result.slackers.map((m) => m.memberName), ['Slacker']);
  assert.deepEqual(result.excludedMembers.map((m) => m.memberName), ['Excluded']);

  // Fixed bonuses reserved: Carry rule bonus (10M) + Carry individual bonus (5M) = 15M
  // Performance pool: 90M - 15M = 75M
  // Carry has 2/3 of hits & 2/3 of respect -> 50M performance pay
  // Fighter has 1/3 of hits & 1/3 of respect -> 25M performance pay
  const carry = result.members.find((m) => m.memberId === 1)!;
  const fighter = result.members.find((m) => m.memberId === 2)!;
  const slacker = result.members.find((m) => m.memberId === 3)!;
  const excluded = result.members.find((m) => m.memberId === 4)!;

  assert.equal(carry.performancePay, 50_000_000);
  assert.equal(carry.ruleBonus, 10_000_000);
  assert.equal(carry.individualBonus, 5_000_000);
  assert.equal(carry.individualNote, 'War leader bonus');
  assert.equal(carry.finalPayout, 65_000_000);

  assert.equal(fighter.performancePay, 25_000_000);
  assert.equal(fighter.rawRulePenalty, 15_000_000);
  assert.equal(fighter.individualPenalty, 2_000_000);
  assert.equal(fighter.rawTotalPenalty, 17_000_000);
  assert.equal(fighter.appliedPenalty, 5_000_000);
  assert.equal(fighter.penaltyCappedAmount, 12_000_000);
  assert.equal(fighter.wasPenaltyCapped, true);
  assert.equal(fighter.finalPayout, 20_000_000);

  assert.equal(slacker.finalPayout, 0);
  assert.equal(slacker.isSlacker, true);
  assert.equal(excluded.finalPayout, 0);
  assert.equal(excluded.excluded, true);

  // Budget accounting identity: Performance (75M) + Bonus (15M) - AppliedPenalty (5M) = 85M allocated, 5M remaining
  assert.equal(result.budget.totalPerformanceCash, 75_000_000);
  assert.equal(result.budget.totalBonusCash, 15_000_000);
  assert.equal(result.budget.totalRawPenaltyCash, 17_000_000);
  assert.equal(result.budget.totalAppliedPenaltyCash, 5_000_000);
  assert.equal(result.budget.totalPenaltyCappedCash, 12_000_000);
  assert.equal(result.budget.totalAllocatedCash, 85_000_000);
  assert.equal(result.budget.remainingCash, 5_000_000);
  assert.equal(result.allocationBar.penaltyCash, 5_000_000);
});

test('expenses exceeding gross surfaces negative net and validation error cleanly', () => {
  const members = [makeMember({ memberId: 1, memberName: 'Alpha', warHits: 5, respect: 25 })];
  const result = calculatePayouts(
    members,
    createDefaultPayoutConfig({
      mode: 'percentage',
      grossBudget: 1_000_000,
      expenses: 2_500_000,
      weights: { warHits: 100, respect: 0 },
    }),
  );

  assert.equal(result.budget.netCash, -1_500_000);
  assert.equal(result.budget.distributableNetCash, 0);
  assert.equal(result.budget.totalAllocatedCash, 0);
  assert.equal(result.budget.isOverBudget, true);
  assert.equal(result.budget.overBudgetCash, 1_500_000);
  assert.ok(result.validationIssues.some((i) => i.code === 'EXPENSES_EXCEED_GROSS'));
});

test('rejects malformed inputs (negative budgets, duplicate memberIds, invalid mode)', () => {
  const m = makeMember({ memberId: 1, memberName: 'Alpha', warHits: 5 });

  assert.throws(
    () => calculatePayouts([m, m], createDefaultPayoutConfig({ grossBudget: 1000 })),
    PayoutEngineError,
  );
  assert.throws(
    () => calculatePayouts([m], createDefaultPayoutConfig({ grossBudget: -1 })),
    PayoutEngineError,
  );
  assert.throws(
    () => calculatePayouts([m], createDefaultPayoutConfig({ expenses: 12.5 })),
    PayoutEngineError,
  );
  assert.throws(
    () =>
      calculatePayouts(
        [m],
        createDefaultPayoutConfig({ weights: { warHits: -10 } }),
      ),
    PayoutEngineError,
  );
});

// ── War Reward Valuation Helper ─────────────────────────────────────────────

test('estimateWarRewardValue computes cache items, points, and bonus cash with missing price detection', () => {
  const valuation = estimateWarRewardValue({
    items: [
      { itemId: 1118, name: 'Small Arms Cache', quantity: 6, unitPrice: 125_000_000 },
      { itemId: 1119, name: 'Medium Arms Cache', quantity: 3, unitPrice: 210_000_000 },
      { itemId: 1122, name: 'Armor Cache', quantity: 2, unitPrice: null },
      { itemId: 1120, name: 'Heavy Arms Cache', quantity: 0, unitPrice: null }, // qty 0 -> not missing
    ],
    points: 450,
    pointPrice: 38_500,
    bonusCash: 50_000_000,
  });

  // 6*125M (750M) + 3*210M (630M) = 1,380,000,000
  assert.equal(valuation.itemsTotalCash, 1_380_000_000);
  // 450 * 38,500 = 17,325,000
  assert.equal(valuation.pointsTotalCash, 17_325_000);
  assert.equal(valuation.bonusCash, 50_000_000);
  assert.equal(valuation.estimatedGrossCash, 1_447_325_000);
  assert.equal(valuation.hasIncompletePricing, true);
  assert.deepEqual(valuation.missingPriceItems, ['Armor Cache']);
  assert.equal(valuation.items[2].missingPrice, true);
  assert.equal(valuation.items[3].missingPrice, false);
});

test('estimateWarRewardValue flags missing point price when points > 0', () => {
  const valuation = estimateWarRewardValue({
    points: 100,
    pointPrice: undefined,
  });
  assert.equal(valuation.pointsTotalCash, 0);
  assert.equal(valuation.hasIncompletePricing, true);
  assert.deepEqual(valuation.missingPriceItems, ['Points']);
});
