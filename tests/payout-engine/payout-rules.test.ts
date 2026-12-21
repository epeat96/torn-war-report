import test from 'node:test';
import assert from 'node:assert/strict';

import {
  applyPenaltyCap,
  compareDecimal,
  doesRuleMatchMember,
  evaluateRulesForMember,
  formatCleanDecimal,
  formatRuleSummary,
  getRuleMetricValue,
  PayoutRuleValidationError,
  type PayoutRule,
  type RuleMemberMetrics,
} from '../../src/lib/payout-rules.ts';

function sampleMember(overrides: Partial<RuleMemberMetrics> = {}): RuleMemberMetrics {
  return {
    warHits: 20,
    respect: 150.5,
    outsideHits: 5,
    verifiedAssists: 4,
    unverifiedAssists: 2,
    warLosses: 1,
    mugs: 3,
    hospitalizations: 12,
    friendlyRevives: 2,
    enemyRevives: 1,
    defensiveHosps: 1,
    avgFairFight: 2.25,
    lossesTaken: 3,
    ...overrides,
  };
}

// ── Decimal Noise Elimination & Exact Comparisons ───────────────────────────

test('formatCleanDecimal eliminates IEEE 754 float noise', () => {
  assert.equal(formatCleanDecimal(1.2000000000000002), '1.2');
  assert.equal(formatCleanDecimal(0.1 + 0.2), '0.3');
  assert.equal(formatCleanDecimal(2.25), '2.25');
  assert.equal(formatCleanDecimal(150.5), '150.5');
  assert.equal(formatCleanDecimal(100), '100');
  assert.equal(formatCleanDecimal(-0), '0');
  assert.equal(formatCleanDecimal(3.14159265, 4), '3.1416');
});

test('compareDecimal evaluates all 5 operators cleanly on decimal thresholds', () => {
  assert.equal(compareDecimal(0.1 + 0.2, '==', 0.3), true);
  assert.equal(compareDecimal(1.2000000000000002, '==', 1.2), true);
  assert.equal(compareDecimal(2.25, '>=', 2.25), true);
  assert.equal(compareDecimal(2.25, '>', 2.25), false);
  assert.equal(compareDecimal(2.251, '>', 2.25), true);
  assert.equal(compareDecimal(2.249, '<', 2.25), true);
  assert.equal(compareDecimal(2.25, '<=', 2.25), true);
  assert.equal(compareDecimal(2.25, '<=', 2.24), false);
});

// ── Human-Readable Rule Summaries ───────────────────────────────────────────

test('formatRuleSummary produces clean grammatical summaries without floating-point noise', () => {
  const bonusFixed: PayoutRule = {
    id: 'r1',
    enabled: true,
    metric: 'avgFairFight',
    operator: '>=',
    threshold: 2.25,
    effect: 'bonus',
    amountType: 'fixed',
    amount: 1_000_000,
  };
  assert.equal(
    formatRuleSummary(bonusFixed),
    '+$1,000,000 bonus when Avg Fair Fight is at least 2.25',
  );

  const noisyDecimalPenalty: PayoutRule = {
    id: 'r2',
    enabled: true,
    metric: 'avgFairFight',
    operator: '<',
    threshold: 1.1 + 0.1, // 1.2000000000000002 in IEEE 754
    effect: 'penalty',
    amountType: 'percent',
    amount: 10.1 + 0.2, // 10.299999999999999 in IEEE 754
  };
  const summary = formatRuleSummary(noisyDecimalPenalty);
  assert.equal(summary, '-10.3% penalty when Avg Fair Fight is below 1.2');
  assert.ok(!summary.includes('00000'));

  const exactMatchRule: PayoutRule = {
    id: 'r3',
    enabled: true,
    metric: 'respect',
    operator: '==',
    threshold: 150.5,
    effect: 'bonus',
    amountType: 'percent',
    amount: 5.5,
  };
  assert.equal(
    formatRuleSummary(exactMatchRule),
    '+5.5% bonus when Respect equals 150.5',
  );
});

// ── Metric Extraction & Rule Evaluation ─────────────────────────────────────

test('getRuleMetricValue supports derived metrics (totalHits, totalAssists, respectPerHit)', () => {
  const m = sampleMember({ warHits: 20, outsideHits: 5, respect: 150.5, verifiedAssists: 4, unverifiedAssists: 2 });
  assert.equal(getRuleMetricValue(m, 'totalHits'), 25);
  assert.equal(getRuleMetricValue(m, 'totalAssists'), 6);
  assert.equal(getRuleMetricValue(m, 'respectPerHit'), 150.5 / 25);

  const zeroHits = sampleMember({ warHits: 0, outsideHits: 0, respect: 0 });
  assert.equal(getRuleMetricValue(zeroHits, 'respectPerHit'), 0);
});

test('evaluateRulesForMember combines fixed and percentage bonuses/penalties and ignores disabled rules', () => {
  const member = sampleMember({ avgFairFight: 2.5, respect: 150.5, warHits: 20, outsideHits: 5 });
  const rules: PayoutRule[] = [
    {
      id: 'ff-fixed',
      name: 'FF Bonus',
      enabled: true,
      metric: 'avgFairFight',
      operator: '>=',
      threshold: 2.25,
      effect: 'bonus',
      amountType: 'fixed',
      amount: 2_000_000,
    },
    {
      id: 'respect-pct',
      enabled: true,
      metric: 'respect',
      operator: '>=',
      threshold: 150.5,
      effect: 'bonus',
      amountType: 'percent',
      amount: 12.5, // 12.5% of 10,000,000 = 1,250,000
    },
    {
      id: 'outside-penalty',
      enabled: true,
      metric: 'outsideHits',
      operator: '>',
      threshold: 3,
      effect: 'penalty',
      amountType: 'percent',
      amount: 5, // 5% of 10,000,000 = 500,000
    },
    {
      id: 'disabled-rule',
      enabled: false,
      metric: 'warHits',
      operator: '>=',
      threshold: 1,
      effect: 'bonus',
      amountType: 'fixed',
      amount: 99_000_000,
    },
  ];

  assert.equal(doesRuleMatchMember(rules[3], member), false);

  const evalResult = evaluateRulesForMember(member, rules, 10_000_000);
  assert.equal(evalResult.matches.length, 3);
  assert.equal(evalResult.fixedBonusCash, 2_000_000);
  assert.equal(evalResult.percentBonusCash, 1_250_000);
  assert.equal(evalResult.totalBonusCash, 3_250_000);
  assert.equal(evalResult.percentPenaltyCash, 500_000);
  assert.equal(evalResult.rawPenaltyCash, 500_000);
});

// ── Penalty Capping & Zero-Floor Protection ─────────────────────────────────

test('applyPenaltyCap enforces fixed caps, percentage caps, and mandatory $0 floor', () => {
  // Fixed cap shorthand (number)
  const fixedCap = applyPenaltyCap({
    basePerformanceCash: 10_000_000,
    totalBonusCash: 1_000_000,
    rawPenaltyCash: 8_000_000,
    penaltyCap: 3_000_000,
  });
  assert.equal(fixedCap.appliedPenaltyCash, 3_000_000);
  assert.equal(fixedCap.cappedAmountCash, 5_000_000);
  assert.equal(fixedCap.wasCapped, true);
  assert.equal(fixedCap.cappedByExplicitCap, true);
  assert.equal(fixedCap.cappedByZeroFloor, false);
  assert.equal(fixedCap.finalPayoutCash, 8_000_000);

  // Percentage cap (25% of 10M base = 2.5M)
  const pctCap = applyPenaltyCap({
    basePerformanceCash: 10_000_000,
    totalBonusCash: 2_000_000,
    rawPenaltyCash: 4_000_000,
    penaltyCap: { type: 'percent', value: 25 },
  });
  assert.equal(pctCap.appliedPenaltyCash, 2_500_000);
  assert.equal(pctCap.cappedAmountCash, 1_500_000);
  assert.equal(pctCap.cappedByExplicitCap, true);
  assert.equal(pctCap.finalPayoutCash, 9_500_000);

  // No explicit cap, but penalty exceeds base + bonus -> floors cleanly at $0 (never negative)
  const zeroFloor = applyPenaltyCap({
    basePerformanceCash: 2_000_000,
    totalBonusCash: 500_000,
    rawPenaltyCash: 10_000_000,
    penaltyCap: null,
  });
  assert.equal(zeroFloor.appliedPenaltyCash, 2_500_000);
  assert.equal(zeroFloor.cappedAmountCash, 7_500_000);
  assert.equal(zeroFloor.wasCapped, true);
  assert.equal(zeroFloor.cappedByExplicitCap, false);
  assert.equal(zeroFloor.cappedByZeroFloor, true);
  assert.equal(zeroFloor.finalPayoutCash, 0);
});

test('invalid rules and invalid penalty caps throw PayoutRuleValidationError', () => {
  const m = sampleMember();
  assert.throws(
    () =>
      evaluateRulesForMember(
        m,
        [
          {
            id: 'bad-fixed',
            enabled: true,
            metric: 'warHits',
            operator: '>=',
            threshold: 5,
            effect: 'bonus',
            amountType: 'fixed',
            amount: 12.5, // non-integer fixed dollar amount
          },
        ],
        1000,
      ),
    PayoutRuleValidationError,
  );

  assert.throws(
    () =>
      applyPenaltyCap({
        basePerformanceCash: 1000,
        totalBonusCash: 0,
        rawPenaltyCash: 500,
        penaltyCap: { type: 'percent', value: 120 },
      }),
    PayoutRuleValidationError,
  );
});
