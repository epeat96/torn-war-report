/**
 * Pure, decimal-safe bonus & penalty rule engine for Ranked War payouts (#26).
 *
 * Zero React/DOM dependencies. Uses BigInt-scaled decimal arithmetic so threshold
 * comparisons and formatted summaries are completely free of IEEE 754 float noise.
 */

export type RuleMetricKey =
  | 'warHits'
  | 'outsideHits'
  | 'otherOutsideHits'
  | 'totalHits'
  | 'respect'
  | 'respectPerHit'
  | 'avgFairFight'
  | 'verifiedAssists'
  | 'unverifiedAssists'
  | 'totalAssists'
  | 'warLosses'
  | 'hospitalizations'
  | 'mugs'
  | 'friendlyRevives'
  | 'enemyRevives'
  | 'outsideRevives'
  | 'defensiveHosps'
  | 'lossesTaken'
  | 'armoryXanaxTaken';

export type RuleOperator = '>=' | '>' | '<=' | '<' | '==';
export type RuleEffectType = 'bonus' | 'penalty';
export type RuleAmountType = 'fixed' | 'percent';

export interface PayoutRule {
  id: string;
  name?: string;
  enabled: boolean;
  metric: RuleMetricKey;
  operator: RuleOperator;
  threshold: number;
  effect: RuleEffectType;
  amountType: RuleAmountType;
  /** Whole dollars when amountType is 'fixed'; percentage points (e.g. 12.5 for 12.5%) when 'percent'. */
  amount: number;
}

/**
 * Optional per-member penalty cap.
 * - `number`: maximum whole-dollar penalty deduction per member.
 * - `{ type: 'fixed', value }`: maximum whole-dollar penalty deduction per member.
 * - `{ type: 'percent', value }`: maximum penalty as a percentage of the member's base performance pay.
 * - `null | undefined`: no explicit cap (payout still floors at $0 so member payouts are never negative).
 */
export type PenaltyCap =
  | number
  | { type: 'fixed'; value: number }
  | { type: 'percent'; value: number }
  | null
  | undefined;

export interface NormalizedPenaltyCap {
  type: 'fixed' | 'percent';
  value: number;
}

/** Minimal member metric shape required for rule evaluation. */
export interface RuleMemberMetrics {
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
}

export interface EvaluatedRuleMatch {
  ruleId: string;
  ruleName?: string;
  metric: RuleMetricKey;
  actualValue: number;
  operator: RuleOperator;
  threshold: number;
  effect: RuleEffectType;
  amountType: RuleAmountType;
  configuredAmount: number;
  calculatedCash: number;
  summary: string;
}

export interface MemberRulesEvaluation {
  matches: EvaluatedRuleMatch[];
  fixedBonusCash: number;
  percentBonusCash: number;
  totalBonusCash: number;
  fixedPenaltyCash: number;
  percentPenaltyCash: number;
  rawPenaltyCash: number;
}

export interface PenaltyCapResult {
  rawPenaltyCash: number;
  appliedPenaltyCash: number;
  cappedAmountCash: number;
  wasCapped: boolean;
  cappedByExplicitCap: boolean;
  cappedByZeroFloor: boolean;
  finalPayoutCash: number;
}

export class PayoutRuleValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PayoutRuleValidationError';
  }
}

export const RULE_METRIC_KEYS: readonly RuleMetricKey[] = [
  'warHits',
  'outsideHits',
  'otherOutsideHits',
  'totalHits',
  'respect',
  'respectPerHit',
  'avgFairFight',
  'verifiedAssists',
  'unverifiedAssists',
  'totalAssists',
  'warLosses',
  'hospitalizations',
  'mugs',
  'friendlyRevives',
  'enemyRevives',
  'outsideRevives',
  'defensiveHosps',
  'lossesTaken',
  'armoryXanaxTaken',
] as const;

export const RULE_METRIC_LABELS: Record<RuleMetricKey, string> = {
  warHits: 'War Hits',
  outsideHits: 'Outside Hits',
  otherOutsideHits: 'Other Outside Hits (non-chain)',
  totalHits: 'Total Hits',
  respect: 'Respect',
  respectPerHit: 'Respect per Hit',
  avgFairFight: 'Avg Fair Fight',
  verifiedAssists: 'Verified Assists',
  unverifiedAssists: 'Unverified Assists',
  totalAssists: 'Total Assists',
  warLosses: 'War Losses',
  hospitalizations: 'Hospitalizations',
  mugs: 'Mugs',
  friendlyRevives: 'Defensive Revives',
  enemyRevives: 'Offensive Revives',
  outsideRevives: 'Outside Revives',
  defensiveHosps: 'Friendly Hosps',
  lossesTaken: 'Losses Taken',
  armoryXanaxTaken: 'Armory Xanax Taken',
};

export const RULE_OPERATORS: readonly RuleOperator[] = ['>=', '>', '<=', '<', '=='] as const;

const RULE_OPERATOR_PHRASES: Record<RuleOperator, string> = {
  '>=': 'is at least',
  '>': 'is above',
  '<=': 'is at most',
  '<': 'is below',
  '==': 'equals',
};

const VALID_RULE_METRIC_SET = new Set<string>(RULE_METRIC_KEYS);
const VALID_OPERATOR_SET = new Set<string>(RULE_OPERATORS);
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

// ── Decimal-Safe BigInt Primitives ──────────────────────────────────────────

export interface ScaledDecimal {
  num: bigint;
  scale: number;
}

/**
 * Convert a finite JS number into an exact `{ num, scale }` representation (`num / 10^scale`).
 *
 * Safe integers stay exact; non-integer floats are cleaned at 12 significant digits so
 * binary floating-point artifacts such as `0.1 + 0.2` (`0.30000000000000004`) and
 * `1.2000000000000002` normalize cleanly to `0.3` and `1.2`.
 */
export function parseExactDecimal(value: number): ScaledDecimal {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new PayoutRuleValidationError(`Expected a finite number, received ${String(value)}.`);
  }
  if (value === 0) {
    return { num: 0n, scale: 0 };
  }
  if (Number.isSafeInteger(value)) {
    return { num: BigInt(value), scale: 0 };
  }

  const cleaned = Number(value.toPrecision(12));
  if (cleaned === 0) {
    return { num: 0n, scale: 0 };
  }

  const negative = cleaned < 0;
  const absText = Math.abs(cleaned).toString();
  const [coefficient, expPart = '0'] = absText.split('e');
  const exponent = Number(expPart);
  const [whole, fraction = ''] = coefficient.split('.');
  const digits = whole + fraction;
  const scale = fraction.length - exponent;

  let num = BigInt(digits);
  if (negative) num = -num;

  if (scale < 0) {
    return { num: num * 10n ** BigInt(-scale), scale: 0 };
  }
  return trimScaledDecimal({ num, scale });
}

function trimScaledDecimal(dec: ScaledDecimal): ScaledDecimal {
  let { num, scale } = dec;
  while (scale > 0 && num % 10n === 0n) {
    num /= 10n;
    scale -= 1;
  }
  if (num === 0n) return { num: 0n, scale: 0 };
  return { num, scale };
}

/** Exact half-away-from-zero integer division for positive denominators. */
export function roundDivHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) {
    throw new PayoutRuleValidationError('Division denominator must be positive.');
  }
  if (numerator >= 0n) {
    return (numerator * 2n + denominator) / (denominator * 2n);
  }
  return -((-numerator * 2n + denominator) / (denominator * 2n));
}

/**
 * Format a numeric value cleanly with zero floating-point noise (never `1.2000000000000002`).
 */
export function formatCleanDecimal(value: number, maxDecimals = 6): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '0';
  if (value === 0) return '0';

  const parsed = parseExactDecimal(value);
  let { num, scale } = parsed;

  if (scale > maxDecimals) {
    const divisor = 10n ** BigInt(scale - maxDecimals);
    num = roundDivHalfUp(num, divisor);
    scale = maxDecimals;
    ({ num, scale } = trimScaledDecimal({ num, scale }));
  }

  if (num === 0n) return '0';
  const sign = num < 0n ? '-' : '';
  const absStr = (num < 0n ? -num : num).toString();

  if (scale === 0) return `${sign}${absStr}`;

  const padded = absStr.padStart(scale + 1, '0');
  const intPart = padded.slice(0, -scale);
  const fracPart = padded.slice(-scale).replace(/0+$/, '');
  return fracPart.length > 0 ? `${sign}${intPart}.${fracPart}` : `${sign}${intPart}`;
}

/** Format a dollar amount with `$` and thousands separators, using clean decimals if non-integer. */
export function formatDollarAmount(amount: number): string {
  const clean = formatCleanDecimal(amount, 2);
  const negative = clean.startsWith('-');
  const unsigned = negative ? clean.slice(1) : clean;
  const [intPart, fracPart] = unsigned.split('.');
  const withCommas = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const body = fracPart ? `$${withCommas}.${fracPart}` : `$${withCommas}`;
  return negative ? `-${body}` : body;
}

/** Compare two numbers using exact decimal semantics (eliminating IEEE 754 rounding drift). */
export function compareDecimal(left: number, operator: RuleOperator, right: number): boolean {
  const a = parseExactDecimal(left);
  const b = parseExactDecimal(right);
  const scale = Math.max(a.scale, b.scale);
  const aScaled = a.num * 10n ** BigInt(scale - a.scale);
  const bScaled = b.num * 10n ** BigInt(scale - b.scale);

  switch (operator) {
    case '>=':
      return aScaled >= bScaled;
    case '>':
      return aScaled > bScaled;
    case '<=':
      return aScaled <= bScaled;
    case '<':
      return aScaled < bScaled;
    case '==':
      return aScaled === bScaled;
  }
}

// ── Metric Extraction & Rule Validation ─────────────────────────────────────

/** Extract the numeric value for any rule metric from a member's metrics. */
export function getRuleMetricValue(member: RuleMemberMetrics, metric: RuleMetricKey): number {
  switch (metric) {
    case 'warHits':
      return member.warHits;
    case 'outsideHits':
      return member.outsideHits;
    case 'otherOutsideHits':
      return typeof member.otherOutsideHits === 'number' && Number.isFinite(member.otherOutsideHits) && member.otherOutsideHits > 0
        ? member.otherOutsideHits
        : 0;
    case 'totalHits':
      return member.warHits + member.outsideHits;
    case 'respect':
      return member.respect;
    case 'respectPerHit': {
      const totalHits = member.warHits + member.outsideHits;
      return totalHits > 0 ? member.respect / totalHits : 0;
    }
    case 'avgFairFight':
      return member.avgFairFight;
    case 'verifiedAssists':
      return member.verifiedAssists;
    case 'unverifiedAssists':
      return member.unverifiedAssists;
    case 'totalAssists':
      return member.verifiedAssists + member.unverifiedAssists;
    case 'warLosses':
      return member.warLosses;
    case 'hospitalizations':
      return member.hospitalizations;
    case 'mugs':
      return member.mugs;
    case 'friendlyRevives':
      return member.friendlyRevives;
    case 'enemyRevives':
      return member.enemyRevives;
    case 'outsideRevives':
      return typeof member.outsideRevives === 'number' && Number.isFinite(member.outsideRevives) && member.outsideRevives > 0
        ? member.outsideRevives
        : 0;
    case 'defensiveHosps':
      return member.defensiveHosps;
    case 'lossesTaken':
      return member.lossesTaken;
    case 'armoryXanaxTaken':
      return typeof member.armoryXanaxTaken === 'number' && Number.isFinite(member.armoryXanaxTaken) && member.armoryXanaxTaken > 0
        ? member.armoryXanaxTaken
        : 0;
  }
}

/** Validate a payout rule definition before evaluation. */
export function validatePayoutRule(rule: PayoutRule): void {
  if (!rule || typeof rule !== 'object') {
    throw new PayoutRuleValidationError('Rule must be an object.');
  }
  if (typeof rule.id !== 'string' || rule.id.trim().length === 0) {
    throw new PayoutRuleValidationError('Rule id must be a non-empty string.');
  }
  if (!VALID_RULE_METRIC_SET.has(rule.metric)) {
    throw new PayoutRuleValidationError(`Unsupported rule metric: ${String(rule.metric)}.`);
  }
  if (!VALID_OPERATOR_SET.has(rule.operator)) {
    throw new PayoutRuleValidationError(`Unsupported rule operator: ${String(rule.operator)}.`);
  }
  if (typeof rule.threshold !== 'number' || !Number.isFinite(rule.threshold)) {
    throw new PayoutRuleValidationError(`Rule "${rule.id}" threshold must be a finite number.`);
  }
  if (rule.effect !== 'bonus' && rule.effect !== 'penalty') {
    throw new PayoutRuleValidationError(`Rule "${rule.id}" effect must be "bonus" or "penalty".`);
  }
  if (rule.amountType !== 'fixed' && rule.amountType !== 'percent') {
    throw new PayoutRuleValidationError(`Rule "${rule.id}" amountType must be "fixed" or "percent".`);
  }
  if (typeof rule.amount !== 'number' || !Number.isFinite(rule.amount) || rule.amount < 0) {
    throw new PayoutRuleValidationError(`Rule "${rule.id}" amount must be a non-negative finite number.`);
  }
  if (rule.amountType === 'fixed' && !Number.isSafeInteger(rule.amount)) {
    throw new PayoutRuleValidationError(`Rule "${rule.id}" fixed amount must be a whole-dollar integer.`);
  }
}

/** Normalize optional penalty cap input and validate its bounds. */
export function normalizePenaltyCap(penaltyCap: PenaltyCap): NormalizedPenaltyCap | null {
  if (penaltyCap === null || penaltyCap === undefined) return null;

  if (typeof penaltyCap === 'number') {
    if (!Number.isSafeInteger(penaltyCap) || penaltyCap < 0) {
      throw new PayoutRuleValidationError('Fixed penalty cap must be a non-negative whole-dollar integer.');
    }
    return { type: 'fixed', value: penaltyCap };
  }

  if (typeof penaltyCap !== 'object' || (penaltyCap.type !== 'fixed' && penaltyCap.type !== 'percent')) {
    throw new PayoutRuleValidationError('Penalty cap must specify type "fixed" or "percent".');
  }
  if (typeof penaltyCap.value !== 'number' || !Number.isFinite(penaltyCap.value) || penaltyCap.value < 0) {
    throw new PayoutRuleValidationError('Penalty cap value must be a non-negative finite number.');
  }
  if (penaltyCap.type === 'fixed' && !Number.isSafeInteger(penaltyCap.value)) {
    throw new PayoutRuleValidationError('Fixed penalty cap value must be a whole-dollar integer.');
  }
  if (penaltyCap.type === 'percent' && penaltyCap.value > 100) {
    throw new PayoutRuleValidationError('Percentage penalty cap must be between 0 and 100.');
  }
  return { type: penaltyCap.type, value: penaltyCap.value };
}

// ── Human-Readable Rule Formatting ──────────────────────────────────────────

/**
 * Produce a grammatical, human-readable rule summary with clean decimal formatting
 * (never emitting floating-point artifacts like `1.2000000000000002`).
 *
 * Example: `"+$1,000,000 bonus when Avg Fair Fight is at least 2.25"`
 */
export function formatRuleSummary(rule: PayoutRule): string {
  const sign = rule.effect === 'bonus' ? '+' : '-';
  const amountLabel =
    rule.amountType === 'fixed'
      ? `${sign}${formatDollarAmount(rule.amount)}`
      : `${sign}${formatCleanDecimal(rule.amount)}%`;
  const metricLabel = RULE_METRIC_LABELS[rule.metric] ?? rule.metric;
  const operatorPhrase = RULE_OPERATOR_PHRASES[rule.operator] ?? rule.operator;
  const thresholdLabel = formatCleanDecimal(rule.threshold);
  const effectNoun = rule.effect === 'bonus' ? 'bonus' : 'penalty';

  return `${amountLabel} ${effectNoun} when ${metricLabel} ${operatorPhrase} ${thresholdLabel}`;
}

// ── Rule Evaluation & Penalty Capping ───────────────────────────────────────

function calculatePercentCash(baseCash: number, percentValue: number): number {
  if (baseCash <= 0 || percentValue <= 0) return 0;
  const pct = parseExactDecimal(percentValue);
  const numerator = BigInt(baseCash) * pct.num;
  const denominator = 100n * 10n ** BigInt(pct.scale);
  const result = roundDivHalfUp(numerator, denominator);
  if (result > MAX_SAFE_BIGINT) {
    throw new PayoutRuleValidationError('Calculated percentage rule amount exceeds safe dollar range.');
  }
  return Number(result);
}

/** Check whether a single rule matches a member's metrics. */
export function doesRuleMatchMember(rule: PayoutRule, member: RuleMemberMetrics): boolean {
  if (!rule.enabled) return false;
  const actualValue = getRuleMetricValue(member, rule.metric);
  if (!Number.isFinite(actualValue)) return false;
  return compareDecimal(actualValue, rule.operator, rule.threshold);
}

/**
 * Evaluate all enabled rules for a single member given their base performance payout.
 *
 * Fixed-dollar rules do not depend on `basePerformanceCash`; percentage rules apply
 * to `basePerformanceCash` using BigInt-scaled half-up whole-dollar rounding.
 */
export function evaluateRulesForMember(
  member: RuleMemberMetrics,
  rules: readonly PayoutRule[],
  basePerformanceCash: number,
): MemberRulesEvaluation {
  if (!Number.isSafeInteger(basePerformanceCash) || basePerformanceCash < 0) {
    throw new PayoutRuleValidationError('Base performance payout must be a non-negative whole-dollar integer.');
  }

  const matches: EvaluatedRuleMatch[] = [];
  let fixedBonus = 0n;
  let percentBonus = 0n;
  let fixedPenalty = 0n;
  let percentPenalty = 0n;

  for (const rule of rules) {
    validatePayoutRule(rule);
    if (!rule.enabled) continue;

    const actualValue = getRuleMetricValue(member, rule.metric);
    if (!Number.isFinite(actualValue) || !compareDecimal(actualValue, rule.operator, rule.threshold)) {
      continue;
    }

    const calculatedCash =
      rule.amountType === 'fixed'
        ? rule.amount
        : calculatePercentCash(basePerformanceCash, rule.amount);

    const cashBig = BigInt(calculatedCash);
    if (rule.effect === 'bonus') {
      if (rule.amountType === 'fixed') fixedBonus += cashBig;
      else percentBonus += cashBig;
    } else {
      if (rule.amountType === 'fixed') fixedPenalty += cashBig;
      else percentPenalty += cashBig;
    }

    matches.push({
      ruleId: rule.id,
      ...(rule.name !== undefined ? { ruleName: rule.name } : {}),
      metric: rule.metric,
      actualValue,
      operator: rule.operator,
      threshold: rule.threshold,
      effect: rule.effect,
      amountType: rule.amountType,
      configuredAmount: rule.amount,
      calculatedCash,
      summary: formatRuleSummary(rule),
    });
  }

  const totalBonus = fixedBonus + percentBonus;
  const rawPenalty = fixedPenalty + percentPenalty;

  if (totalBonus > MAX_SAFE_BIGINT || rawPenalty > MAX_SAFE_BIGINT) {
    throw new PayoutRuleValidationError('Combined rule adjustments exceed safe dollar range.');
  }

  return {
    matches,
    fixedBonusCash: Number(fixedBonus),
    percentBonusCash: Number(percentBonus),
    totalBonusCash: Number(totalBonus),
    fixedPenaltyCash: Number(fixedPenalty),
    percentPenaltyCash: Number(percentPenalty),
    rawPenaltyCash: Number(rawPenalty),
  };
}

/**
 * Evaluate only fixed-dollar rule totals for a member (useful before base performance pay is known).
 */
export function evaluateFixedRulesForMember(
  member: RuleMemberMetrics,
  rules: readonly PayoutRule[],
): { fixedBonusCash: number; fixedPenaltyCash: number } {
  let fixedBonus = 0n;
  let fixedPenalty = 0n;

  for (const rule of rules) {
    validatePayoutRule(rule);
    if (!rule.enabled || rule.amountType !== 'fixed') continue;
    if (!doesRuleMatchMember(rule, member)) continue;

    if (rule.effect === 'bonus') {
      fixedBonus += BigInt(rule.amount);
    } else {
      fixedPenalty += BigInt(rule.amount);
    }
  }

  if (fixedBonus > MAX_SAFE_BIGINT || fixedPenalty > MAX_SAFE_BIGINT) {
    throw new PayoutRuleValidationError('Combined fixed rule adjustments exceed safe dollar range.');
  }

  return {
    fixedBonusCash: Number(fixedBonus),
    fixedPenaltyCash: Number(fixedPenalty),
  };
}

/**
 * Apply optional explicit penalty cap and the mandatory $0 floor so a member's
 * final payout can never become negative.
 */
export function applyPenaltyCap(params: {
  basePerformanceCash: number;
  totalBonusCash: number;
  rawPenaltyCash: number;
  penaltyCap?: PenaltyCap;
}): PenaltyCapResult {
  const { basePerformanceCash, totalBonusCash, rawPenaltyCash, penaltyCap } = params;
  if (!Number.isSafeInteger(basePerformanceCash) || basePerformanceCash < 0) {
    throw new PayoutRuleValidationError('basePerformanceCash must be a non-negative whole-dollar integer.');
  }
  if (!Number.isSafeInteger(totalBonusCash) || totalBonusCash < 0) {
    throw new PayoutRuleValidationError('totalBonusCash must be a non-negative whole-dollar integer.');
  }
  if (!Number.isSafeInteger(rawPenaltyCash) || rawPenaltyCash < 0) {
    throw new PayoutRuleValidationError('rawPenaltyCash must be a non-negative whole-dollar integer.');
  }

  const normalizedCap = normalizePenaltyCap(penaltyCap);
  const rawBig = BigInt(rawPenaltyCash);
  const availableBeforePenalty = BigInt(basePerformanceCash) + BigInt(totalBonusCash);

  let afterExplicitCap = rawBig;
  let cappedByExplicitCap = false;

  if (normalizedCap !== null) {
    const capLimit =
      normalizedCap.type === 'fixed'
        ? BigInt(normalizedCap.value)
        : BigInt(calculatePercentCash(basePerformanceCash, normalizedCap.value));

    if (rawBig > capLimit) {
      afterExplicitCap = capLimit;
      cappedByExplicitCap = true;
    }
  }

  let applied = afterExplicitCap;
  let cappedByZeroFloor = false;
  if (applied > availableBeforePenalty) {
    applied = availableBeforePenalty;
    cappedByZeroFloor = true;
  }

  const finalPayout = availableBeforePenalty - applied;
  const cappedAmount = rawBig - applied;

  if (finalPayout > MAX_SAFE_BIGINT) {
    throw new PayoutRuleValidationError('Final payout exceeds safe dollar range.');
  }

  return {
    rawPenaltyCash,
    appliedPenaltyCash: Number(applied),
    cappedAmountCash: Number(cappedAmount),
    wasCapped: cappedAmount > 0n,
    cappedByExplicitCap,
    cappedByZeroFloor,
    finalPayoutCash: Number(finalPayout),
  };
}
