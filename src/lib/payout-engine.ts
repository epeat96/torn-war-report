/**
 * Pure, deterministic dual-mode Ranked War payout engine (#25 & #26).
 *
 * Zero React/DOM dependencies. Implements:
 * - Gross − Expenses = Net budget model
 * - Percentage Weight Mode with BigInt rational largest-remainder whole-dollar rounding
 * - Flat Rate Mode preserving per-metric rates even at 0 hits
 * - Minimum-attacks qualification (qualified vs. slackers)
 * - Rule-based bonuses/penalties, optional penalty cap, and individual adjustments
 * - Normalized result object with allocation bar breakdown & variance reporting
 * - War reward valuation helper (`estimateWarRewardValue`)
 */

import {
  applyPenaltyCap,
  evaluateFixedRulesForMember,
  evaluateRulesForMember,
  normalizePenaltyCap,
  parseExactDecimal,
  roundDivHalfUp,
  RULE_METRIC_LABELS,
  validatePayoutRule,
  type EvaluatedRuleMatch,
  type PayoutRule,
  type PenaltyCap,
} from './payout-rules';

// ── Types ────────────────────────────────────────────────────────────────────

export type PayoutMode = 'percentage' | 'flat-rate';

export type PerformanceMetricKey =
  | 'warHits'
  | 'respect'
  | 'outsideHits'
  | 'verifiedAssists'
  | 'unverifiedAssists'
  | 'warLosses'
  | 'mugs'
  | 'hospitalizations'
  | 'friendlyRevives'
  | 'enemyRevives'
  | 'defensiveHosps';

export const PERFORMANCE_METRIC_KEYS: readonly PerformanceMetricKey[] = [
  'warHits',
  'respect',
  'outsideHits',
  'verifiedAssists',
  'unverifiedAssists',
  'warLosses',
  'mugs',
  'hospitalizations',
  'friendlyRevives',
  'enemyRevives',
  'defensiveHosps',
] as const;

export const PERFORMANCE_METRIC_LABELS: Record<PerformanceMetricKey, string> = {
  warHits: 'War Hits',
  respect: 'Respect',
  outsideHits: 'Outside Hits',
  verifiedAssists: 'Verified Assists',
  unverifiedAssists: 'Unverified Assists',
  warLosses: 'War Losses',
  mugs: 'Mugs',
  hospitalizations: 'Hospitalizations',
  friendlyRevives: 'Defensive Revives',
  enemyRevives: 'Offensive Revives',
  defensiveHosps: 'Friendly Hosps',
};

export interface PayoutMemberMetrics {
  memberId: number;
  memberName: string;
  warHits: number;
  respect: number;
  outsideHits: number;
  otherOutsideHits?: number;
  verifiedAssists: number;
  unverifiedAssists: number;
  warLosses: number;
  mugs: number;
  hospitalizations: number;
  friendlyRevives: number;
  enemyRevives: number;
  outsideRevives?: number;
  defensiveHosps: number;
  avgFairFight: number;
  lossesTaken: number;
  armoryXanaxTaken?: number;
  excluded?: boolean;
}

export type PayoutMemberInput = PayoutMemberMetrics;

export type PercentageWeights = Partial<Record<PerformanceMetricKey, number>>;
export type FlatRateSchedule = Partial<Record<PerformanceMetricKey, number>>;

export interface IndividualAdjustment {
  /** Whole-dollar bonus added to this member (>= 0). */
  bonus?: number;
  /** Whole-dollar penalty deducted from this member (>= 0). */
  penalty?: number;
  note?: string;
}

export type MinAttacksMetric = 'warHits' | 'totalHits';

export interface PayoutEngineConfig {
  mode: PayoutMode;
  /** Total war reward gross cash in whole dollars (>= 0). */
  grossBudget: number;
  /** Deducted faction/war expenses in whole dollars (>= 0). */
  expenses: number;
  /** Percentage weights per metric (0..100+); expected to sum to 100 in percentage mode. */
  weights: PercentageWeights;
  /** Fixed per-unit dollar rates (whole dollars or decimal cents) in flat-rate mode. */
  flatRates: FlatRateSchedule;
  /** Minimum attacks required to qualify for payout (default 0). */
  minAttacksRequired?: number;
  /** Metric used to evaluate `minAttacksRequired` (default `'warHits'`). */
  minAttacksMetric?: MinAttacksMetric;
  /**
   * Optional member IDs (stringified) whose below-minimum slacker exclusion is overridden
   * so they remain eligible for base pay, rules, and manual adjustments.
   */
  slackerOverrideIds?: string[];
  /** Rule-based bonuses and penalties. */
  rules?: PayoutRule[];
  /** Optional per-member penalty cap (fixed dollars or % of base performance pay). */
  penaltyCap?: PenaltyCap;
  /** Per-member one-off bonus/penalty overrides keyed by `memberId`. */
  individualAdjustments?: Record<number, IndividualAdjustment>;
  /**
   * Percentage mode only: when `true`, weights on metrics with 0 qualified activity
   * are redistributed proportionally across active weighted metrics. Defaults to `false`.
   */
  redistributeZeroMetrics?: boolean;
}

export interface PercentageWeightValidation {
  totalWeight: number;
  remainingWeight: number;
  excessWeight: number;
  status: 'valid' | 'under' | 'over' | 'empty';
  isValid: boolean;
}

export interface MetricPayoutSummary {
  metric: PerformanceMetricKey;
  label: string;
  weight: number;
  rate: number;
  totalUnits: number;
  allocatedCash: number;
  unallocatedReason: 'zero-weight' | 'no-activity' | null;
}

export interface TriggeredRuleBreakdown {
  ruleId: string;
  label: string;
  /** Signed whole-dollar delta: positive for bonuses, negative for penalties. */
  delta: number;
  effect: 'bonus' | 'penalty';
  summary: string;
}

export interface MemberPayoutBreakdown {
  memberId: number;
  memberName: string;
  metrics: PayoutMemberMetrics;
  qualified: boolean;
  isSlacker: boolean;
  belowMinAttacks: boolean;
  slackerOverridden: boolean;
  excluded: boolean;
  qualifyingAttacks: number;
  performancePay: number;
  metricContributions: Record<PerformanceMetricKey, number>;
  ruleMatches: EvaluatedRuleMatch[];
  triggeredRules: TriggeredRuleBreakdown[];
  ruleBonus: number;
  rawRulePenalty: number;
  individualBonus: number;
  individualPenalty: number;
  individualNote?: string;
  totalBonus: number;
  rawTotalPenalty: number;
  appliedPenalty: number;
  penaltyCappedAmount: number;
  wasPenaltyCapped: boolean;
  finalPayout: number;
  /** Clean 2-decimal percentage share of totalAllocatedCash (0..100). */
  shareOfAllocatedPct: number;
}

export interface BudgetSummary {
  grossCash: number;
  expensesCash: number;
  /** `grossCash - expensesCash` (may be negative if expenses exceed gross). */
  netCash: number;
  /** `max(0, netCash)` available for distribution. */
  distributableNetCash: number;
  performancePoolCash: number;
  totalPerformanceCash: number;
  totalRuleBonusCash: number;
  totalIndividualBonusCash: number;
  totalBonusCash: number;
  totalRawPenaltyCash: number;
  totalAppliedPenaltyCash: number;
  totalPenaltyCappedCash: number;
  /** Exact sum of all member `finalPayout` values (`performance + bonus - appliedPenalty`). */
  totalAllocatedCash: number;
  /** `netCash - totalAllocatedCash` (positive = surplus, 0 = exact reconciliation, negative = deficit). */
  varianceCash: number;
  remainingCash: number;
  overBudgetCash: number;
  isOverBudget: boolean;
  isReconciled: boolean;
}

export interface AllocationBarBreakdown {
  netCash: number;
  performanceCash: number;
  bonusCash: number;
  penaltyCash: number;
  allocatedCash: number;
  remainingCash: number;
  overBudgetCash: number;
  varianceCash: number;
  performancePct: number;
  bonusPct: number;
  penaltyPct: number;
  allocatedPct: number;
  remainingPct: number;
  overBudgetPct: number;
  status: 'balanced' | 'under-budget' | 'over-budget' | 'empty';
}

export type PayoutValidationCode =
  | 'EXPENSES_EXCEED_GROSS'
  | 'WEIGHTS_EMPTY'
  | 'WEIGHTS_UNDER_100'
  | 'WEIGHTS_OVER_100'
  | 'ZERO_ACTIVITY_WEIGHTED_METRIC'
  | 'OVER_BUDGET'
  | 'NO_QUALIFIED_MEMBERS';

export interface PayoutValidationIssue {
  code: PayoutValidationCode;
  severity: 'error' | 'warning' | 'info';
  message: string;
}

export interface PayoutCalculationResult {
  mode: PayoutMode;
  budget: BudgetSummary;
  allocationBar: AllocationBarBreakdown;
  weightValidation: PercentageWeightValidation | null;
  metricBreakdowns: Record<PerformanceMetricKey, MetricPayoutSummary>;
  members: MemberPayoutBreakdown[];
  qualifiedMembers: MemberPayoutBreakdown[];
  slackers: MemberPayoutBreakdown[];
  excludedMembers: MemberPayoutBreakdown[];
  validationIssues: PayoutValidationIssue[];
}

export class PayoutEngineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PayoutEngineError';
  }
}

// ── War Reward Valuation Types ──────────────────────────────────────────────

export interface RewardItemInput {
  itemId?: number;
  name: string;
  quantity: number;
  /** Market unit price in dollars; `null`/`undefined` when market lookup is unavailable. */
  unitPrice: number | null | undefined;
}

export interface WarRewardValuationInput {
  items?: readonly RewardItemInput[];
  points?: number;
  pointPrice?: number | null | undefined;
  /** Optional direct cash reward in whole dollars. */
  bonusCash?: number;
}

export interface RewardItemValuation {
  itemId?: number;
  name: string;
  quantity: number;
  unitPrice: number | null;
  subtotalCash: number;
  missingPrice: boolean;
}

export interface WarRewardValuationResult {
  items: RewardItemValuation[];
  itemsTotalCash: number;
  points: number;
  pointPrice: number | null;
  pointsTotalCash: number;
  bonusCash: number;
  estimatedGrossCash: number;
  missingPriceItems: string[];
  hasIncompletePricing: boolean;
}

// ── Defaults ─────────────────────────────────────────────────────────────────

export const DEFAULT_PERCENTAGE_WEIGHTS: Record<PerformanceMetricKey, number> = {
  warHits: 60,
  respect: 40,
  outsideHits: 0,
  verifiedAssists: 0,
  unverifiedAssists: 0,
  warLosses: 0,
  mugs: 0,
  hospitalizations: 0,
  friendlyRevives: 0,
  enemyRevives: 0,
  defensiveHosps: 0,
};

export const DEFAULT_FLAT_RATES: Record<PerformanceMetricKey, number> = {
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
};

export function createDefaultPayoutConfig(
  overrides?: Partial<PayoutEngineConfig>,
): PayoutEngineConfig {
  return {
    mode: 'percentage',
    grossBudget: 0,
    expenses: 0,
    weights: { ...DEFAULT_PERCENTAGE_WEIGHTS },
    flatRates: { ...DEFAULT_FLAT_RATES },
    minAttacksRequired: 0,
    minAttacksMetric: 'warHits',
    slackerOverrideIds: [],
    rules: [],
    penaltyCap: null,
    individualAdjustments: {},
    redistributeZeroMetrics: false,
    ...overrides,
    ...(overrides?.weights
      ? { weights: { ...DEFAULT_PERCENTAGE_WEIGHTS, ...overrides.weights } }
      : {}),
    ...(overrides?.flatRates
      ? { flatRates: { ...DEFAULT_FLAT_RATES, ...overrides.flatRates } }
      : {}),
  };
}

// ── BigInt Math Helpers ─────────────────────────────────────────────────────

const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

function safeNumber(value: bigint, label: string): number {
  if (value > MAX_SAFE_BIGINT || value < -MAX_SAFE_BIGINT) {
    throw new PayoutEngineError(`${label} exceeds JavaScript safe integer range.`);
  }
  return Number(value);
}

function gcdBigInt(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

function lcmBigInt(a: bigint, b: bigint): bigint {
  if (a === 0n || b === 0n) return 0n;
  return (a / gcdBigInt(a, b)) * b;
}

function scaledToCleanNumber(num: bigint, scale: number): number {
  if (num === 0n) return 0;
  if (scale <= 0) return Number(num * 10n ** BigInt(-scale));
  const negative = num < 0n;
  const absStr = (negative ? -num : num).toString().padStart(scale + 1, '0');
  const intPart = absStr.slice(0, -scale);
  const fracPart = absStr.slice(-scale).replace(/0+$/, '');
  const str = fracPart.length > 0 ? `${intPart}.${fracPart}` : intPart;
  return Number(negative ? `-${str}` : str);
}

function ratioPercent2Decimals(part: bigint, whole: bigint): number {
  if (whole <= 0n || part === 0n) return 0;
  const basisPoints = roundDivHalfUp(part * 10000n, whole);
  return scaledToCleanNumber(basisPoints, 2);
}

function assertNonNegativeSafeInteger(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new PayoutEngineError(`${label} must be a non-negative whole-dollar integer.`);
  }
  return value;
}

function assertNonNegativeFinite(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new PayoutEngineError(`${label} must be a non-negative finite number.`);
  }
  return value;
}

function emptyMetricRecord(): Record<PerformanceMetricKey, number> {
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
  };
}

// ── Percentage Weight Validation ────────────────────────────────────────────

/**
 * Validate percentage mode metric weights using exact decimal BigInt summation
 * (so e.g. `33.33 + 33.33 + 33.34 === 100` with zero floating-point error).
 */
export function validatePercentageWeights(
  weights: PercentageWeights,
): PercentageWeightValidation {
  const parsedEntries: Array<{ num: bigint; scale: number }> = [];
  let maxScale = 0;

  for (const key of PERFORMANCE_METRIC_KEYS) {
    const raw = weights[key] ?? 0;
    const val = assertNonNegativeFinite(raw, `Weight for ${key}`);
    const dec = parseExactDecimal(val);
    parsedEntries.push(dec);
    if (dec.scale > maxScale) maxScale = dec.scale;
  }

  let totalScaled = 0n;
  for (const entry of parsedEntries) {
    totalScaled += entry.num * 10n ** BigInt(maxScale - entry.scale);
  }

  const hundredScaled = 100n * 10n ** BigInt(maxScale);
  const diffScaled = hundredScaled - totalScaled;

  const totalWeight = scaledToCleanNumber(totalScaled, maxScale);
  const remainingWeight = diffScaled > 0n ? scaledToCleanNumber(diffScaled, maxScale) : 0;
  const excessWeight = diffScaled < 0n ? scaledToCleanNumber(-diffScaled, maxScale) : 0;

  let status: PercentageWeightValidation['status'];
  if (totalScaled === 0n) status = 'empty';
  else if (totalScaled === hundredScaled) status = 'valid';
  else if (totalScaled < hundredScaled) status = 'under';
  else status = 'over';

  return {
    totalWeight,
    remainingWeight,
    excessWeight,
    status,
    isValid: status === 'valid',
  };
}

// ── Core Payout Calculation ─────────────────────────────────────────────────

function validateMembers(members: readonly PayoutMemberMetrics[]): void {
  if (!Array.isArray(members)) {
    throw new PayoutEngineError('Members must be an array.');
  }
  const seenIds = new Set<number>();
  for (const m of members) {
    if (!m || typeof m !== 'object') {
      throw new PayoutEngineError('Each member entry must be an object.');
    }
    if (!Number.isSafeInteger(m.memberId) || m.memberId <= 0) {
      throw new PayoutEngineError(`Member ID must be a positive integer, received ${String(m.memberId)}.`);
    }
    if (seenIds.has(m.memberId)) {
      throw new PayoutEngineError(`Duplicate member ID detected: ${m.memberId}.`);
    }
    seenIds.add(m.memberId);

    if (typeof m.memberName !== 'string') {
      throw new PayoutEngineError(`Member ${m.memberId} must have a string memberName.`);
    }

    for (const key of PERFORMANCE_METRIC_KEYS) {
      assertNonNegativeFinite(m[key], `${key} for ${m.memberName || m.memberId}`);
    }
    assertNonNegativeFinite(m.avgFairFight, `avgFairFight for ${m.memberName || m.memberId}`);
    assertNonNegativeFinite(m.lossesTaken, `lossesTaken for ${m.memberName || m.memberId}`);
    if (m.otherOutsideHits !== undefined) {
      assertNonNegativeFinite(m.otherOutsideHits, `otherOutsideHits for ${m.memberName || m.memberId}`);
    }
    if (m.armoryXanaxTaken !== undefined) {
      assertNonNegativeFinite(m.armoryXanaxTaken, `armoryXanaxTaken for ${m.memberName || m.memberId}`);
    }
    if (m.outsideRevives !== undefined) {
      assertNonNegativeFinite(m.outsideRevives, `outsideRevives for ${m.memberName || m.memberId}`);
    }
  }
}

function readIndividualAdjustment(
  map: Record<number, IndividualAdjustment> | undefined,
  memberId: number,
): { bonus: number; penalty: number; note?: string } {
  if (!map) return { bonus: 0, penalty: 0 };
  const entry = map[memberId];
  if (!entry) return { bonus: 0, penalty: 0 };
  const bonus = entry.bonus === undefined ? 0 : assertNonNegativeSafeInteger(entry.bonus, `Individual bonus for member ${memberId}`);
  const penalty = entry.penalty === undefined ? 0 : assertNonNegativeSafeInteger(entry.penalty, `Individual penalty for member ${memberId}`);
  return {
    bonus,
    penalty,
    ...(entry.note !== undefined ? { note: entry.note } : {}),
  };
}

interface MetricTotalsBig {
  scale: number;
  total: bigint;
  memberScaled: bigint[];
}

function buildQualifiedMetricTotals(
  qualified: readonly PayoutMemberMetrics[],
): Record<PerformanceMetricKey, MetricTotalsBig> {
  const result = {} as Record<PerformanceMetricKey, MetricTotalsBig>;
  for (const key of PERFORMANCE_METRIC_KEYS) {
    const parsed = qualified.map((m) => parseExactDecimal(m[key]));
    const scale = parsed.reduce((max, d) => (d.scale > max ? d.scale : max), 0);
    const memberScaled = parsed.map((d) => d.num * 10n ** BigInt(scale - d.scale));
    const total = memberScaled.reduce((sum, v) => sum + v, 0n);
    result[key] = { scale, total, memberScaled };
  }
  return result;
}

/**
 * Allocate `performancePoolCash` across `qualified` members using exact BigInt
 * rational arithmetic and deterministic largest-remainder (Hamilton) rounding.
 */
function allocatePercentagePerformancePool(
  performancePoolBig: bigint,
  qualified: readonly PayoutMemberMetrics[],
  weights: PercentageWeights,
  redistributeZeroMetrics: boolean,
): {
  memberPay: bigint[];
  memberMetricContributions: Array<Record<PerformanceMetricKey, number>>;
  metricAllocated: Record<PerformanceMetricKey, number>;
  metricUnallocatedReason: Record<PerformanceMetricKey, 'zero-weight' | 'no-activity' | null>;
  metricTotalUnits: Record<PerformanceMetricKey, number>;
  zeroActivityWeightedMetrics: PerformanceMetricKey[];
} {
  const n = qualified.length;
  const memberPay = new Array<bigint>(n).fill(0n);
  const memberMetricContributions = Array.from({ length: n }, () => emptyMetricRecord());
  const metricAllocated = emptyMetricRecord();
  const metricTotalUnits = emptyMetricRecord();
  const metricUnallocatedReason = {} as Record<PerformanceMetricKey, 'zero-weight' | 'no-activity' | null>;
  const zeroActivityWeightedMetrics: PerformanceMetricKey[] = [];

  const totals = buildQualifiedMetricTotals(qualified);
  for (const key of PERFORMANCE_METRIC_KEYS) {
    metricTotalUnits[key] = scaledToCleanNumber(totals[key].total, totals[key].scale);
  }

  // Classify each metric: zero weight, no activity, or active
  interface ActiveMetricTerm {
    key: PerformanceMetricKey;
    wNum: bigint;
    wDen: bigint; // denominator representing the fraction of performancePool
    totalScaled: bigint;
    memberScaled: bigint[];
  }

  const rawPositiveMetrics: Array<{
    key: PerformanceMetricKey;
    wDec: { num: bigint; scale: number };
    hasActivity: boolean;
  }> = [];

  let activeWeightScale = 0;
  for (const key of PERFORMANCE_METRIC_KEYS) {
    const rawW = weights[key] ?? 0;
    const wDec = parseExactDecimal(rawW);
    if (wDec.num === 0n) {
      metricUnallocatedReason[key] = 'zero-weight';
      continue;
    }
    const hasActivity = totals[key].total > 0n;
    if (!hasActivity) {
      metricUnallocatedReason[key] = 'no-activity';
      zeroActivityWeightedMetrics.push(key);
    } else {
      metricUnallocatedReason[key] = null;
      if (wDec.scale > activeWeightScale) activeWeightScale = wDec.scale;
    }
    rawPositiveMetrics.push({ key, wDec, hasActivity });
  }

  if (n === 0 || performancePoolBig === 0n) {
    return {
      memberPay,
      memberMetricContributions,
      metricAllocated,
      metricUnallocatedReason,
      metricTotalUnits,
      zeroActivityWeightedMetrics,
    };
  }

  // Compute total active weight if redistributing zero-activity metrics
  let activeWeightSumScaled = 0n;
  for (const item of rawPositiveMetrics) {
    if (item.hasActivity) {
      activeWeightSumScaled += item.wDec.num * 10n ** BigInt(activeWeightScale - item.wDec.scale);
    }
  }

  const activeTerms: ActiveMetricTerm[] = [];
  for (const item of rawPositiveMetrics) {
    if (!item.hasActivity) continue;
    const t = totals[item.key];
    let wNum: bigint;
    let wDen: bigint;
    if (redistributeZeroMetrics && zeroActivityWeightedMetrics.length > 0 && activeWeightSumScaled > 0n) {
      // Scale active weights proportionally so they sum to 1 (100% of performancePool)
      wNum = item.wDec.num * 10n ** BigInt(activeWeightScale - item.wDec.scale);
      wDen = activeWeightSumScaled;
    } else {
      wNum = item.wDec.num;
      wDen = 100n * 10n ** BigInt(item.wDec.scale);
    }
    const g = gcdBigInt(wNum, wDen);
    activeTerms.push({
      key: item.key,
      wNum: wNum / g,
      wDen: wDen / g,
      totalScaled: t.total,
      memberScaled: t.memberScaled,
    });
  }

  if (activeTerms.length === 0) {
    return {
      memberPay,
      memberMetricContributions,
      metricAllocated,
      metricUnallocatedReason,
      metricTotalUnits,
      zeroActivityWeightedMetrics,
    };
  }

  // Compute exact rational denominator across active metrics
  const termFractions = activeTerms.map((term) => {
    const rawDen = term.wDen * term.totalScaled;
    const rawNumFactor = performancePoolBig * term.wNum;
    const g = gcdBigInt(rawNumFactor, rawDen);
    return {
      term,
      numFactor: rawNumFactor / g,
      den: rawDen / g,
    };
  });

  let commonDen = 1n;
  for (const tf of termFractions) {
    commonDen = lcmBigInt(commonDen, tf.den);
  }

  // Accumulate exact numerator per qualified member over commonDen
  const exactNumerators = new Array<bigint>(n).fill(0n);
  let totalExactNum = 0n;

  for (const tf of termFractions) {
    const multiplier = commonDen / tf.den;
    let metricRoundedSum = 0n;
    for (let i = 0; i < n; i++) {
      const mVal = tf.term.memberScaled[i];
      if (mVal === 0n) continue;
      const termNum = tf.numFactor * mVal;
      exactNumerators[i] += termNum * multiplier;
      totalExactNum += termNum * multiplier;
      const approxDollars = roundDivHalfUp(termNum, tf.den);
      memberMetricContributions[i][tf.term.key] = safeNumber(approxDollars, `Metric contribution (${tf.term.key})`);
      metricRoundedSum += approxDollars;
    }
    // Metric pool display total = exact rounded metric pool
    const exactMetricPool = roundDivHalfUp(performancePoolBig * tf.term.wNum, tf.term.wDen);
    metricAllocated[tf.term.key] = safeNumber(exactMetricPool, `Metric pool (${tf.term.key})`);
    void metricRoundedSum;
  }

  // Largest-remainder (Hamilton) rounding to exact whole dollars
  const targetTotalDollars = roundDivHalfUp(totalExactNum, commonDen);
  const floors = new Array<bigint>(n);
  const remainders = new Array<bigint>(n);
  let floorSum = 0n;

  for (let i = 0; i < n; i++) {
    floors[i] = exactNumerators[i] / commonDen;
    remainders[i] = exactNumerators[i] % commonDen;
    floorSum += floors[i];
  }

  const leftover = Number(targetTotalDollars - floorSum);
  const rankedIndices = Array.from({ length: n }, (_, i) => i).sort((a, b) => {
    if (remainders[b] !== remainders[a]) return remainders[b] > remainders[a] ? 1 : -1;
    if (exactNumerators[b] !== exactNumerators[a]) return exactNumerators[b] > exactNumerators[a] ? 1 : -1;
    return qualified[a].memberId - qualified[b].memberId;
  });

  for (let i = 0; i < n; i++) {
    memberPay[i] = floors[i];
  }
  for (let k = 0; k < leftover && k < rankedIndices.length; k++) {
    memberPay[rankedIndices[k]] += 1n;
  }

  return {
    memberPay,
    memberMetricContributions,
    metricAllocated,
    metricUnallocatedReason,
    metricTotalUnits,
    zeroActivityWeightedMetrics,
  };
}

/**
 * Compute flat-rate performance pay for qualified members using exact BigInt
 * decimal arithmetic (combining all metrics before rounding each member to whole dollars).
 */
function allocateFlatRatePerformance(
  qualified: readonly PayoutMemberMetrics[],
  flatRates: FlatRateSchedule,
): {
  memberPay: bigint[];
  memberMetricContributions: Array<Record<PerformanceMetricKey, number>>;
  metricAllocated: Record<PerformanceMetricKey, number>;
  metricUnallocatedReason: Record<PerformanceMetricKey, 'zero-weight' | 'no-activity' | null>;
  metricTotalUnits: Record<PerformanceMetricKey, number>;
} {
  const n = qualified.length;
  const memberPay = new Array<bigint>(n).fill(0n);
  const memberMetricContributions = Array.from({ length: n }, () => emptyMetricRecord());
  const metricAllocated = emptyMetricRecord();
  const metricTotalUnits = emptyMetricRecord();
  const metricUnallocatedReason = {} as Record<PerformanceMetricKey, 'zero-weight' | 'no-activity' | null>;

  const totals = buildQualifiedMetricTotals(qualified);
  const parsedRates = {} as Record<PerformanceMetricKey, { num: bigint; scale: number }>;

  let maxCombinedScale = 0;
  for (const key of PERFORMANCE_METRIC_KEYS) {
    const rawRate = flatRates[key] ?? 0;
    const rate = assertNonNegativeFinite(rawRate, `Flat rate for ${key}`);
    const rateDec = parseExactDecimal(rate);
    parsedRates[key] = rateDec;
    metricTotalUnits[key] = scaledToCleanNumber(totals[key].total, totals[key].scale);

    if (rateDec.num === 0n) {
      metricUnallocatedReason[key] = 'zero-weight';
    } else if (totals[key].total === 0n) {
      metricUnallocatedReason[key] = 'no-activity';
    } else {
      metricUnallocatedReason[key] = null;
    }

    const combinedScale = totals[key].scale + rateDec.scale;
    if (combinedScale > maxCombinedScale) maxCombinedScale = combinedScale;
  }

  const commonDen = 10n ** BigInt(maxCombinedScale);
  const metricSums = {} as Record<PerformanceMetricKey, bigint>;
  for (const key of PERFORMANCE_METRIC_KEYS) metricSums[key] = 0n;

  for (let i = 0; i < n; i++) {
    let memberExactNum = 0n;
    for (const key of PERFORMANCE_METRIC_KEYS) {
      const rateDec = parsedRates[key];
      const unitVal = totals[key].memberScaled[i];
      if (rateDec.num === 0n || unitVal === 0n) continue;

      const prodNum = unitVal * rateDec.num;
      const prodScale = totals[key].scale + rateDec.scale;
      const prodDen = 10n ** BigInt(prodScale);

      memberExactNum += prodNum * 10n ** BigInt(maxCombinedScale - prodScale);
      const metricContrib = roundDivHalfUp(prodNum, prodDen);
      memberMetricContributions[i][key] = safeNumber(metricContrib, `Flat rate contribution (${key})`);
      metricSums[key] += metricContrib;
    }
    memberPay[i] = roundDivHalfUp(memberExactNum, commonDen);
  }

  for (const key of PERFORMANCE_METRIC_KEYS) {
    metricAllocated[key] = safeNumber(metricSums[key], `Flat rate total (${key})`);
  }

  return {
    memberPay,
    memberMetricContributions,
    metricAllocated,
    metricUnallocatedReason,
    metricTotalUnits,
  };
}

/**
 * Calculate dual-mode Ranked War payouts (Percentage or Flat Rate) under
 * `Gross − Expenses = Net`, integrating qualification, rules, penalty cap,
 * individual adjustments, and allocation bar metrics.
 */
export function calculatePayouts(
  members: readonly PayoutMemberMetrics[],
  config: PayoutEngineConfig,
): PayoutCalculationResult {
  if (!config || typeof config !== 'object') {
    throw new PayoutEngineError('Payout configuration is required.');
  }
  if (config.mode !== 'percentage' && config.mode !== 'flat-rate') {
    throw new PayoutEngineError(`Unsupported payout mode: ${String(config.mode)}.`);
  }

  validateMembers(members);

  const grossCash = assertNonNegativeSafeInteger(config.grossBudget, 'Gross budget');
  const expensesCash = assertNonNegativeSafeInteger(config.expenses, 'Expenses');
  const minAttacksRequired =
    config.minAttacksRequired === undefined
      ? 0
      : assertNonNegativeSafeInteger(config.minAttacksRequired, 'Minimum attacks required');
  const minAttacksMetric: MinAttacksMetric = config.minAttacksMetric ?? 'warHits';
  if (minAttacksMetric !== 'warHits' && minAttacksMetric !== 'totalHits') {
    throw new PayoutEngineError(`Unsupported minAttacksMetric: ${String(minAttacksMetric)}.`);
  }

  const rules = config.rules ?? [];
  for (const rule of rules) {
    validatePayoutRule(rule);
  }
  // Validate penalty cap upfront even when no member triggers penalties
  normalizePenaltyCap(config.penaltyCap);

  const weights = config.weights ?? {};
  const flatRates = config.flatRates ?? {};
  const redistributeZeroMetrics = config.redistributeZeroMetrics === true;

  // Validate both weights & flat rates bounds
  const weightValidation =
    config.mode === 'percentage' ? validatePercentageWeights(weights) : null;
  for (const key of PERFORMANCE_METRIC_KEYS) {
    assertNonNegativeFinite(flatRates[key] ?? 0, `Flat rate for ${key}`);
    if (config.mode === 'flat-rate') {
      assertNonNegativeFinite(weights[key] ?? 0, `Weight for ${key}`);
    }
  }

  const netBig = BigInt(grossCash) - BigInt(expensesCash);
  const distributableNetBig = netBig > 0n ? netBig : 0n;
  const validationIssues: PayoutValidationIssue[] = [];

  if (expensesCash > grossCash) {
    validationIssues.push({
      code: 'EXPENSES_EXCEED_GROSS',
      severity: 'error',
      message: `Expenses ($${expensesCash.toLocaleString('en-US')}) exceed gross budget ($${grossCash.toLocaleString('en-US')}).`,
    });
  }

  if (weightValidation) {
    if (weightValidation.status === 'empty') {
      validationIssues.push({
        code: 'WEIGHTS_EMPTY',
        severity: 'warning',
        message: 'No metric percentage weights are configured (total weight is 0%).',
      });
    } else if (weightValidation.status === 'under') {
      validationIssues.push({
        code: 'WEIGHTS_UNDER_100',
        severity: 'warning',
        message: `Percentage weights sum to ${weightValidation.totalWeight}% (${weightValidation.remainingWeight}% remaining unallocated).`,
      });
    } else if (weightValidation.status === 'over') {
      validationIssues.push({
        code: 'WEIGHTS_OVER_100',
        severity: 'error',
        message: `Percentage weights sum to ${weightValidation.totalWeight}% (${weightValidation.excessWeight}% over 100%).`,
      });
    }
  }

  // Partition members: qualified vs. slacker vs. excluded (with individual slacker overrides)
  const slackerOverrideSet = new Set(
    (config.slackerOverrideIds ?? [])
      .map((id) => String(id).trim())
      .filter((id) => id.length > 0),
  );

  const memberStates = members.map((member) => {
    const excluded = member.excluded === true;
    const qualifyingAttacks =
      minAttacksMetric === 'totalHits' ? member.warHits + member.outsideHits : member.warHits;
    const belowMinAttacks = !excluded && qualifyingAttacks < minAttacksRequired;
    const slackerOverridden = belowMinAttacks && slackerOverrideSet.has(String(member.memberId));
    const qualified = !excluded && (!belowMinAttacks || slackerOverridden);
    const isSlacker = belowMinAttacks && !slackerOverridden;
    return {
      member,
      excluded,
      belowMinAttacks,
      slackerOverridden,
      qualified,
      isSlacker,
      qualifyingAttacks,
    };
  });

  const qualifiedStates = memberStates.filter((s) => s.qualified);
  const qualifiedMetrics = qualifiedStates.map((s) => s.member);

  if (members.length > 0 && qualifiedMetrics.length === 0) {
    validationIssues.push({
      code: 'NO_QUALIFIED_MEMBERS',
      severity: 'warning',
      message: 'No members met the minimum attack qualification threshold.',
    });
  }

  // Pre-read individual adjustments and fixed rule bonuses for qualified members
  const qualifiedFixedInputs = qualifiedMetrics.map((member) => {
    const fixedRules = evaluateFixedRulesForMember(member, rules);
    const individual = readIndividualAdjustment(config.individualAdjustments, member.memberId);
    return {
      fixedRuleBonus: fixedRules.fixedBonusCash,
      individualBonus: individual.bonus,
      individualPenalty: individual.penalty,
      individualNote: individual.note,
    };
  });

  let reservedFixedBonusesBig = 0n;
  for (const fi of qualifiedFixedInputs) {
    reservedFixedBonusesBig += BigInt(fi.fixedRuleBonus) + BigInt(fi.individualBonus);
  }

  // Compute performance payouts for qualified members
  let performancePoolBig: bigint;
  let memberPerfPay: bigint[];
  let memberMetricContributions: Array<Record<PerformanceMetricKey, number>>;
  let metricAllocated: Record<PerformanceMetricKey, number>;
  let metricUnallocatedReason: Record<PerformanceMetricKey, 'zero-weight' | 'no-activity' | null>;
  let metricTotalUnits: Record<PerformanceMetricKey, number>;

  if (config.mode === 'percentage') {
    performancePoolBig =
      distributableNetBig > reservedFixedBonusesBig
        ? distributableNetBig - reservedFixedBonusesBig
        : 0n;

    const alloc = allocatePercentagePerformancePool(
      performancePoolBig,
      qualifiedMetrics,
      weights,
      redistributeZeroMetrics,
    );
    memberPerfPay = alloc.memberPay;
    memberMetricContributions = alloc.memberMetricContributions;
    metricAllocated = alloc.metricAllocated;
    metricUnallocatedReason = alloc.metricUnallocatedReason;
    metricTotalUnits = alloc.metricTotalUnits;

    if (!redistributeZeroMetrics && alloc.zeroActivityWeightedMetrics.length > 0) {
      const names = alloc.zeroActivityWeightedMetrics
        .map((k) => PERFORMANCE_METRIC_LABELS[k])
        .join(', ');
      validationIssues.push({
        code: 'ZERO_ACTIVITY_WEIGHTED_METRIC',
        severity: 'info',
        message: `Weighted metric(s) with 0 qualified activity remain unallocated: ${names}.`,
      });
    }
  } else {
    const alloc = allocateFlatRatePerformance(qualifiedMetrics, flatRates);
    memberPerfPay = alloc.memberPay;
    memberMetricContributions = alloc.memberMetricContributions;
    metricAllocated = alloc.metricAllocated;
    metricUnallocatedReason = alloc.metricUnallocatedReason;
    metricTotalUnits = alloc.metricTotalUnits;
    performancePoolBig = memberPerfPay.reduce((sum, v) => sum + v, 0n);
  }

  // Evaluate rules, individual adjustments, and penalty capping for each qualified member
  const qualifiedBreakdownById = new Map<number, MemberPayoutBreakdown>();
  let totalPerformanceBig = 0n;
  let totalRuleBonusBig = 0n;
  let totalIndividualBonusBig = 0n;
  let totalRawPenaltyBig = 0n;
  let totalAppliedPenaltyBig = 0n;
  let totalAllocatedBig = 0n;

  for (let i = 0; i < qualifiedStates.length; i++) {
    const state = qualifiedStates[i];
    const perfPay = safeNumber(memberPerfPay[i], `Performance pay for ${state.member.memberName}`);
    const fixedInput = qualifiedFixedInputs[i];
    const rulesEval = evaluateRulesForMember(state.member, rules, perfPay);

    const totalBonusBig = BigInt(rulesEval.totalBonusCash) + BigInt(fixedInput.individualBonus);
    const rawTotalPenaltyBig = BigInt(rulesEval.rawPenaltyCash) + BigInt(fixedInput.individualPenalty);
    const totalBonus = safeNumber(totalBonusBig, `Total bonus for ${state.member.memberName}`);
    const rawTotalPenalty = safeNumber(rawTotalPenaltyBig, `Total penalty for ${state.member.memberName}`);

    const capped = applyPenaltyCap({
      basePerformanceCash: perfPay,
      totalBonusCash: totalBonus,
      rawPenaltyCash: rawTotalPenalty,
      penaltyCap: config.penaltyCap,
    });

    totalPerformanceBig += BigInt(perfPay);
    totalRuleBonusBig += BigInt(rulesEval.totalBonusCash);
    totalIndividualBonusBig += BigInt(fixedInput.individualBonus);
    totalRawPenaltyBig += rawTotalPenaltyBig;
    totalAppliedPenaltyBig += BigInt(capped.appliedPenaltyCash);
    totalAllocatedBig += BigInt(capped.finalPayoutCash);

    const triggeredRules: TriggeredRuleBreakdown[] = rulesEval.matches.map((match) => {
      const customLabel = match.ruleName?.trim();
      const defaultLabel = `${RULE_METRIC_LABELS[match.metric] ?? match.metric} ${match.effect === 'bonus' ? 'Bonus' : 'Penalty'}`;
      return {
        ruleId: match.ruleId,
        label: customLabel && customLabel.length > 0 ? customLabel : defaultLabel,
        delta: match.effect === 'bonus' ? match.calculatedCash : -match.calculatedCash,
        effect: match.effect,
        summary: match.summary,
      };
    });

    qualifiedBreakdownById.set(state.member.memberId, {
      memberId: state.member.memberId,
      memberName: state.member.memberName,
      metrics: state.member,
      qualified: true,
      isSlacker: false,
      belowMinAttacks: state.belowMinAttacks,
      slackerOverridden: state.slackerOverridden,
      excluded: false,
      qualifyingAttacks: state.qualifyingAttacks,
      performancePay: perfPay,
      metricContributions: memberMetricContributions[i],
      ruleMatches: rulesEval.matches,
      triggeredRules,
      ruleBonus: rulesEval.totalBonusCash,
      rawRulePenalty: rulesEval.rawPenaltyCash,
      individualBonus: fixedInput.individualBonus,
      individualPenalty: fixedInput.individualPenalty,
      ...(fixedInput.individualNote !== undefined ? { individualNote: fixedInput.individualNote } : {}),
      totalBonus,
      rawTotalPenalty,
      appliedPenalty: capped.appliedPenaltyCash,
      penaltyCappedAmount: capped.cappedAmountCash,
      wasPenaltyCapped: capped.wasCapped,
      finalPayout: capped.finalPayoutCash,
      shareOfAllocatedPct: 0, // populated below once totalAllocatedBig is known
    });
  }

  // Assemble full member list preserving input order
  const memberBreakdowns: MemberPayoutBreakdown[] = memberStates.map((state) => {
    const qualifiedRow = qualifiedBreakdownById.get(state.member.memberId);
    if (qualifiedRow) {
      return {
        ...qualifiedRow,
        shareOfAllocatedPct: ratioPercent2Decimals(BigInt(qualifiedRow.finalPayout), totalAllocatedBig),
      };
    }

    return {
      memberId: state.member.memberId,
      memberName: state.member.memberName,
      metrics: state.member,
      qualified: false,
      isSlacker: state.isSlacker,
      belowMinAttacks: state.belowMinAttacks,
      slackerOverridden: false,
      excluded: state.excluded,
      qualifyingAttacks: state.qualifyingAttacks,
      performancePay: 0,
      metricContributions: emptyMetricRecord(),
      ruleMatches: [],
      triggeredRules: [],
      ruleBonus: 0,
      rawRulePenalty: 0,
      individualBonus: 0,
      individualPenalty: 0,
      totalBonus: 0,
      rawTotalPenalty: 0,
      appliedPenalty: 0,
      penaltyCappedAmount: 0,
      wasPenaltyCapped: false,
      finalPayout: 0,
      shareOfAllocatedPct: 0,
    };
  });

  const totalBonusBig = totalRuleBonusBig + totalIndividualBonusBig;
  const totalPenaltyCappedBig = totalRawPenaltyBig - totalAppliedPenaltyBig;
  const varianceBig = netBig - totalAllocatedBig;
  const remainingBig = varianceBig > 0n ? varianceBig : 0n;
  const overBudgetBig = varianceBig < 0n ? -varianceBig : 0n;
  const isOverBudget = varianceBig < 0n;

  if (isOverBudget) {
    validationIssues.push({
      code: 'OVER_BUDGET',
      severity: 'error',
      message: `Total payout allocation exceeds net budget by $${safeNumber(overBudgetBig, 'Over-budget amount').toLocaleString('en-US')}.`,
    });
  }

  const budget: BudgetSummary = {
    grossCash,
    expensesCash,
    netCash: safeNumber(netBig, 'Net budget'),
    distributableNetCash: safeNumber(distributableNetBig, 'Distributable net budget'),
    performancePoolCash: safeNumber(performancePoolBig, 'Performance pool'),
    totalPerformanceCash: safeNumber(totalPerformanceBig, 'Total performance payout'),
    totalRuleBonusCash: safeNumber(totalRuleBonusBig, 'Total rule bonuses'),
    totalIndividualBonusCash: safeNumber(totalIndividualBonusBig, 'Total individual bonuses'),
    totalBonusCash: safeNumber(totalBonusBig, 'Total bonuses'),
    totalRawPenaltyCash: safeNumber(totalRawPenaltyBig, 'Total raw penalties'),
    totalAppliedPenaltyCash: safeNumber(totalAppliedPenaltyBig, 'Total applied penalties'),
    totalPenaltyCappedCash: safeNumber(totalPenaltyCappedBig, 'Total capped penalties'),
    totalAllocatedCash: safeNumber(totalAllocatedBig, 'Total allocated payout'),
    varianceCash: safeNumber(varianceBig, 'Budget variance'),
    remainingCash: safeNumber(remainingBig, 'Remaining budget'),
    overBudgetCash: safeNumber(overBudgetBig, 'Over-budget deficit'),
    isOverBudget,
    isReconciled: varianceBig === 0n && !isOverBudget,
  };

  let barStatus: AllocationBarBreakdown['status'];
  if (isOverBudget) barStatus = 'over-budget';
  else if (netBig === 0n && totalAllocatedBig === 0n) barStatus = 'empty';
  else if (varianceBig === 0n) barStatus = 'balanced';
  else barStatus = 'under-budget';

  const allocationBar: AllocationBarBreakdown = {
    netCash: budget.netCash,
    performanceCash: budget.totalPerformanceCash,
    bonusCash: budget.totalBonusCash,
    penaltyCash: budget.totalAppliedPenaltyCash,
    allocatedCash: budget.totalAllocatedCash,
    remainingCash: budget.remainingCash,
    overBudgetCash: budget.overBudgetCash,
    varianceCash: budget.varianceCash,
    performancePct: ratioPercent2Decimals(totalPerformanceBig, distributableNetBig),
    bonusPct: ratioPercent2Decimals(totalBonusBig, distributableNetBig),
    penaltyPct: ratioPercent2Decimals(totalAppliedPenaltyBig, distributableNetBig),
    allocatedPct: ratioPercent2Decimals(totalAllocatedBig, distributableNetBig),
    remainingPct: ratioPercent2Decimals(remainingBig, distributableNetBig),
    overBudgetPct: ratioPercent2Decimals(overBudgetBig, distributableNetBig),
    status: barStatus,
  };

  const metricBreakdowns = {} as Record<PerformanceMetricKey, MetricPayoutSummary>;
  for (const key of PERFORMANCE_METRIC_KEYS) {
    metricBreakdowns[key] = {
      metric: key,
      label: PERFORMANCE_METRIC_LABELS[key],
      weight: weights[key] ?? 0,
      rate: flatRates[key] ?? 0,
      totalUnits: metricTotalUnits[key],
      allocatedCash: metricAllocated[key],
      unallocatedReason: metricUnallocatedReason[key],
    };
  }

  return {
    mode: config.mode,
    budget,
    allocationBar,
    weightValidation,
    metricBreakdowns,
    members: memberBreakdowns,
    qualifiedMembers: memberBreakdowns.filter((m) => m.qualified),
    slackers: memberBreakdowns.filter((m) => m.isSlacker),
    excludedMembers: memberBreakdowns.filter((m) => m.excluded),
    validationIssues,
  };
}

// ── War Reward Valuation Helper ─────────────────────────────────────────────

/**
 * Pure helper to estimate gross cash value of Ranked War rewards from cache/item
 * quantities, market unit prices, points, point price, and optional bonus cash.
 *
 * Uses BigInt-scaled arithmetic so multi-billion cache valuations never suffer float drift.
 */
export function estimateWarRewardValue(
  input: WarRewardValuationInput,
): WarRewardValuationResult {
  if (!input || typeof input !== 'object') {
    throw new PayoutEngineError('War reward valuation input is required.');
  }

  const rawItems = input.items ?? [];
  const items: RewardItemValuation[] = [];
  const missingPriceItems: string[] = [];
  let itemsTotalBig = 0n;

  for (const item of rawItems) {
    if (!item || typeof item !== 'object') {
      throw new PayoutEngineError('Reward item entry must be an object.');
    }
    const quantity = assertNonNegativeSafeInteger(item.quantity, `Quantity for ${item.name}`);
    const hasPrice = item.unitPrice !== null && item.unitPrice !== undefined;

    if (!hasPrice) {
      if (quantity > 0) missingPriceItems.push(item.name);
      items.push({
        ...(item.itemId !== undefined ? { itemId: item.itemId } : {}),
        name: item.name,
        quantity,
        unitPrice: null,
        subtotalCash: 0,
        missingPrice: quantity > 0,
      });
      continue;
    }

    const unitPrice = assertNonNegativeFinite(item.unitPrice, `Unit price for ${item.name}`);
    const priceDec = parseExactDecimal(unitPrice);
    const subtotalBig = roundDivHalfUp(
      BigInt(quantity) * priceDec.num,
      10n ** BigInt(priceDec.scale),
    );
    itemsTotalBig += subtotalBig;

    items.push({
      ...(item.itemId !== undefined ? { itemId: item.itemId } : {}),
      name: item.name,
      quantity,
      unitPrice,
      subtotalCash: safeNumber(subtotalBig, `Subtotal for ${item.name}`),
      missingPrice: false,
    });
  }

  const points =
    input.points === undefined ? 0 : assertNonNegativeSafeInteger(input.points, 'Reward points');
  const hasPointPrice = input.pointPrice !== null && input.pointPrice !== undefined;
  let pointPrice: number | null = null;
  let pointsTotalBig = 0n;

  if (hasPointPrice) {
    pointPrice = assertNonNegativeFinite(input.pointPrice, 'Point price');
    const ptDec = parseExactDecimal(pointPrice);
    pointsTotalBig = roundDivHalfUp(BigInt(points) * ptDec.num, 10n ** BigInt(ptDec.scale));
  } else if (points > 0) {
    missingPriceItems.push('Points');
  }

  const bonusCash =
    input.bonusCash === undefined
      ? 0
      : assertNonNegativeSafeInteger(input.bonusCash, 'Bonus cash');

  const estimatedGrossBig = itemsTotalBig + pointsTotalBig + BigInt(bonusCash);

  return {
    items,
    itemsTotalCash: safeNumber(itemsTotalBig, 'Items total cash'),
    points,
    pointPrice,
    pointsTotalCash: safeNumber(pointsTotalBig, 'Points total cash'),
    bonusCash,
    estimatedGrossCash: safeNumber(estimatedGrossBig, 'Estimated gross cash'),
    missingPriceItems,
    hasIncompletePricing: missingPriceItems.length > 0,
  };
}
