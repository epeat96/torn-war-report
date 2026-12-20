// src/lib/warMetrics.ts
import {
  DEFAULT_SCORING_CONFIG,
  normalizeScoringConfig,
  type ScoringConfig,
  type TierLabel,
} from './warConfig';

// ── Types ────────────────────────────────────────────────────────────────────

export interface RawAttack {
  id: number;
  started: number | null;
  ended?: number | null;
  attacker_id: number | null;
  attacker_name: string | null;
  attacker_faction_id: number | null;
  defender_id: number | null;
  defender_name: string | null;
  defender_faction_id: number | null;
  defender_faction_name: string | null;
  is_ranked_war?: boolean | null;
  is_interrupted?: boolean | null;
  is_raid?: boolean | null;
  mod_war: number | null;
  chain: number | null;
  result: string | null;
  respect_gain: number | null;
  mod_fair_fight: number | null;
  mod_group: number | null;
  mod_retaliation: number | null;
  mod_overseas: number | null;
  mod_chain: number | null;
}

export interface RawRevive {
  id: number;
  timestamp: number | null;
  reviver_id: number | null;
  reviver_name: string | null;
  reviver_faction_id: number | null;
  target_id: number | null;
  target_name: string | null;
  target_faction_id: number | null;
  target_faction_name: string | null;
  success_chance: number | null;
  result: string | null;
}

export interface MemberAttackMetrics {
  attackerId: number;
  member: string;
  rank: string;
  total: number;
  totalValid: number;
  totalInvalid: number;
  inside: number;
  warWins?: number;
  verifiedAssists?: number;
  unverifiedAssists?: number;
  warLosses?: number;
  lostWarAttacks?: number;
  lostWarScore?: number;
  validOutside: number;
  invalidOutside: number;
  defensiveHosps: number;
  defensiveRevives: number;
  offensiveRevives: number;
  validScore: number;
  shareTier: TierLabel;
  deviationPct: number;
  effectiveShares: number;
  losses: number;
  // Accolade Aggregations
  avgFairFight: number;
  avgFairFightLosses: number; // for defeat accolades
  retaliationHits: number;
  groupAttacks: number;
  overseasAttacks: number;
  chainBonusHits: number;
  mugs: number;
  stalemates: number;
}

export interface MemberReviveMetrics {
  reviverId: number;
  member: string;
  total: number;
  successful: number;
  failed: number;
  offensive: number;
  defensive: number;
  avgChancePct: number;
}

export interface WarMetricsResult {
  meta: {
    ourFactionId: number;
    ourFactionName?: string;
    opposingFactionName: string;
    factionMeanValidScore: number;
    totalDefensiveHosps: number;
    totalDefensiveRevives: number;
    totalOffensiveRevives: number;
  };
  attacks: {
    total: number;
    totalValid: number;
    totalInvalid: number;
    inside: number;
    validOutside: number;
    invalidOutside: number;
    uniqueAttackers: number;
    members: MemberAttackMetrics[];
    raw: ClassifiedAttack[];
  };
  revives: {
    total: number;
    successful: number;
    failed: number;
    uniqueRevivers: number;
    members: MemberReviveMetrics[];
    raw: ClassifiedRevive[];
  };
}

export type WarAttemptBucket = 'warWin' | 'verifiedAssist' | 'unverifiedAssist' | 'warLoss';

export type ClassifiedAttack = RawAttack & {
  category: 'inside' | 'valid_outside' | 'invalid_outside';
  warBucket?: WarAttemptBucket;
};

export type ClassifiedRevive = RawRevive & {
  isOffensive: boolean;
  isDefensive: boolean;
};

export interface ClassifyOutgoingAttacksOptions {
  opposingFactionId?: number | null;
}

export interface BuildWarMetricsOptions {
  opposingFactionId?: number | null;
  opposingFactionName?: string;
  ourFactionName?: string;
  scoringConfig?: ScoringConfig;
}

// ── Core Pure Functions ──────────────────────────────────────────────────────

const BONUS_COUNTS = new Set([10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000]);
const INVALID_OUTSIDE_RESULTS = new Set(['Stalemate', 'Lost', 'Escape', 'Interrupted', 'Timeout', 'Assist']);
const WAR_LOSS_RESULTS = new Set(['Lost', 'Interrupted', 'Stalemate', 'Escape', 'Timeout']);
const ASSIST_MATCH_WINDOW_SECONDS = 10;

function safeChainCount(chain: number | null | undefined): number {
  return typeof chain === 'number' && Number.isFinite(chain) && chain > 0 ? chain : 0;
}

function attackTimestamp(attack: RawAttack): number | null {
  if (typeof attack.ended === 'number' && Number.isFinite(attack.ended)) return attack.ended;
  if (typeof attack.started === 'number' && Number.isFinite(attack.started)) return attack.started;
  return null;
}

function isWarWinAttack(attack: RawAttack): boolean {
  if (attack.is_interrupted === true) return false;
  const result = attack.result ?? '';
  if (result === 'Assist') return false;
  return !WAR_LOSS_RESULTS.has(result);
}

/**
 * Classifies outgoing attacks (attacker is in our faction).
 * Supports live ranked wars (where non-winning hits against the opposing faction
 * carry is_ranked_war: false and mod_war: 1 until war end), pre-window chains,
 * null chains (Jan 1, 2027 transition), and verified vs. unverified war assists.
 */
export function classifyOutgoingAttacks(
  attacks: RawAttack[],
  ourFactionId: number,
  options?: ClassifyOutgoingAttacksOptions,
): ClassifiedAttack[] {
  const outgoing = attacks.filter(a => a.attacker_faction_id === ourFactionId);
  if (outgoing.length === 0) return [];

  // Sort chronologically by started timestamp
  const sorted = [...outgoing].sort((a, b) => (a.started ?? 0) - (b.started ?? 0));

  // Resolve opposing faction ID: explicit option or inferred from mod_war === 2 / is_ranked_war === true
  let inferredOpposingId: number | null = options?.opposingFactionId ?? null;
  if (inferredOpposingId == null) {
    for (const attack of sorted) {
      if (
        (attack.mod_war === 2 || attack.is_ranked_war === true) &&
        attack.is_raid !== true &&
        attack.defender_faction_id != null &&
        attack.defender_faction_id !== ourFactionId
      ) {
        inferredOpposingId = attack.defender_faction_id;
        break;
      }
    }
  }

  // Chain group detection (handles pre-window chains where first hit has chain > 1 and chain: null safety)
  let currentGroup = 0;
  let prevPositiveChain = 0;
  const chainGroups: number[] = [];
  for (const attack of sorted) {
    const chain = safeChainCount(attack.chain);
    if (chain > 0) {
      if (chain === 1 || currentGroup === 0 || chain <= prevPositiveChain) {
        currentGroup++;
      }
      prevPositiveChain = chain;
      chainGroups.push(currentGroup);
    } else {
      chainGroups.push(0);
    }
  }

  // Find chain groups containing a winning war bonus hit
  const groupsWithBonus = new Set<number>();
  for (let i = 0; i < sorted.length; i++) {
    const attack = sorted[i];
    const chain = safeChainCount(attack.chain);
    const isValidResult = !INVALID_OUTSIDE_RESULTS.has(attack.result ?? '') && attack.is_interrupted !== true;
    const isWarBonus = (attack.mod_war ?? 0) === 2;

    if (BONUS_COUNTS.has(chain) && isWarBonus && isValidResult && chainGroups[i] > 0) {
      groupsWithBonus.add(chainGroups[i]);
    }
  }

  // First pass: assign category ('inside' | 'valid_outside' | 'invalid_outside')
  const classified: ClassifiedAttack[] = sorted.map((attack, i) => {
    const isWar =
      attack.is_ranked_war === true ||
      attack.mod_war === 2 ||
      (inferredOpposingId != null &&
        attack.defender_faction_id === inferredOpposingId &&
        attack.is_raid !== true);

    const isOutside = (attack.mod_war ?? 0) === 1;
    const isValidOutsideResult = !INVALID_OUTSIDE_RESULTS.has(attack.result ?? '') && attack.is_interrupted !== true;
    const inChain = chainGroups[i] > 0;
    const inBonusGroup = groupsWithBonus.has(chainGroups[i]);

    let category: 'inside' | 'valid_outside' | 'invalid_outside' = 'invalid_outside';
    if (isWar) {
      category = 'inside';
    } else if (isOutside && isValidOutsideResult && inChain && inBonusGroup) {
      category = 'valid_outside';
    } else {
      category = 'invalid_outside';
    }

    return { ...attack, category };
  });

  // Second pass: index winning teammate group war hits by defender_id for assist verification
  const winningGroupHitsByDefender = new Map<number, { attackerId: number; timestamp: number }[]>();
  for (const attack of classified) {
    if (attack.category !== 'inside') continue;
    if (!isWarWinAttack(attack)) continue;
    if ((attack.mod_group ?? 1) <= 1) continue;
    if (attack.attacker_id == null || attack.defender_id == null) continue;
    const ts = attackTimestamp(attack);
    if (ts == null) continue;

    let list = winningGroupHitsByDefender.get(attack.defender_id);
    if (!list) {
      list = [];
      winningGroupHitsByDefender.set(attack.defender_id, list);
    }
    list.push({ attackerId: attack.attacker_id, timestamp: ts });
  }

  // Assign warBucket to every outgoing war attempt ('inside')
  for (const attack of classified) {
    if (attack.category !== 'inside') continue;

    if (attack.result === 'Assist') {
      if (attack.is_interrupted === true) {
        attack.warBucket = 'unverifiedAssist';
      } else {
        const assistTs = attackTimestamp(attack);
        const candidates = attack.defender_id != null ? winningGroupHitsByDefender.get(attack.defender_id) : undefined;
        const matched =
          assistTs != null &&
          attack.attacker_id != null &&
          candidates != null &&
          candidates.some(
            hit =>
              hit.attackerId !== attack.attacker_id &&
              Math.abs(hit.timestamp - assistTs) <= ASSIST_MATCH_WINDOW_SECONDS,
          );
        attack.warBucket = matched ? 'verifiedAssist' : 'unverifiedAssist';
      }
    } else if (isWarWinAttack(attack)) {
      attack.warBucket = 'warWin';
    } else {
      attack.warBucket = 'warLoss';
    }
  }

  return classified;
}

/**
 * Counts incoming war hits where defender is in our faction and mod_war === 2.
 * Returns map of defender_id -> count.
 */
export function computeLosses(attacks: RawAttack[], ourFactionId: number): Map<number, number> {
  const lossesMap = new Map<number, number>();
  for (const attack of attacks) {
    if (attack.defender_faction_id === ourFactionId && attack.mod_war === 2) {
      const defenderId = attack.defender_id;
      if (defenderId) {
        lossesMap.set(defenderId, (lossesMap.get(defenderId) ?? 0) + 1);
      }
    }
  }
  return lossesMap;
}

/**
 * Counts attacks where both attacker and defender are in our faction and result is Hospitalized.
 * Returns map of attacker_id -> count.
 */
export function computeDefensiveHosps(attacks: RawAttack[], ourFactionId: number): Map<number, number> {
  const hospsMap = new Map<number, number>();
  for (const attack of attacks) {
    if (
      attack.attacker_faction_id === ourFactionId &&
      attack.defender_faction_id === ourFactionId &&
      attack.result === 'Hospitalized'
    ) {
      const attackerId = attack.attacker_id;
      if (attackerId) {
        hospsMap.set(attackerId, (hospsMap.get(attackerId) ?? 0) + 1);
      }
    }
  }
  return hospsMap;
}

/**
 * Classifies revives where reviver is in our faction.
 * Returns classified revives with isOffensive and isDefensive flags.
 */
export function classifyRevives(revives: RawRevive[], ourFactionId: number): ClassifiedRevive[] {
  return revives
    .filter(r => r.reviver_faction_id === ourFactionId)
    .map(r => ({
      ...r,
      isOffensive: r.target_faction_id !== ourFactionId,
      isDefensive: r.target_faction_id === ourFactionId,
    }));
}

// ── Score & Share Math ───────────────────────────────────────────────────────

/**
 * Computes a member's valid score using the provided ScoringConfig (or defaults).
 * When warWins/assist/loss breakdown fields are present, weights each bucket explicitly;
 * for legacy partial metrics with only `inside`, falls back to `inside * weights.warWin`.
 */
export function computeValidScore(
  metrics: Partial<MemberAttackMetrics>,
  config: ScoringConfig = DEFAULT_SCORING_CONFIG,
): number {
  const w = config.weights;
  const hasWarBreakdown =
    metrics.warWins !== undefined ||
    metrics.verifiedAssists !== undefined ||
    metrics.unverifiedAssists !== undefined ||
    metrics.warLosses !== undefined;

  const warScore = hasWarBreakdown
    ? (metrics.warWins ?? 0) * w.warWin +
      (metrics.verifiedAssists ?? 0) * w.verifiedAssist +
      (metrics.unverifiedAssists ?? 0) * w.unverifiedAssist +
      (metrics.warLosses ?? 0) * w.warLoss
    : (metrics.inside ?? 0) * w.warWin;

  const validOutside = metrics.validOutside ?? 0;
  const defensiveRevives = metrics.defensiveRevives ?? 0;
  const offensiveRevives = metrics.offensiveRevives ?? 0;
  const defensiveHosps = metrics.defensiveHosps ?? 0;

  return (
    warScore +
    validOutside * w.validOutside +
    defensiveRevives * w.defensiveRevive +
    offensiveRevives * w.offensiveRevive +
    defensiveHosps * w.defensiveHosp
  );
}

/**
 * Determines share tier label from fractional deviation (e.g. 0.50 = +50%).
 * Evaluated top-down against the configured tiers.
 */
export function computeShareTier(
  deviation: number,
  config: ScoringConfig = DEFAULT_SCORING_CONFIG,
): TierLabel {
  const tiers = config.tiers.length > 0 ? config.tiers : DEFAULT_SCORING_CONFIG.tiers;
  const sorted = [...tiers].sort((a, b) => b.minDeviation - a.minDeviation);
  const zeroTier = sorted[sorted.length - 1].label;
  // -100% is zero score, not the positive-score lowest bracket.
  if (deviation <= -1) return zeroTier;
  for (const tier of sorted) {
    if (deviation >= tier.minDeviation) {
      return tier.label;
    }
  }
  return zeroTier;
}

/**
 * Resolves a tier label (e.g. '1.5x') to its numeric multiplier, consulting
 * the provided ScoringConfig's tier table when available and honoring maxMultiplier.
 */
export function tierToMultiplier(tier: TierLabel, config?: ScoringConfig): number {
  if (config) {
    const matched = config.tiers.find(rule => rule.label === tier);
    if (matched) {
      return Math.min(matched.multiplier, config.maxMultiplier);
    }
  }
  const parsed = parseFloat(String(tier).replace('x', ''));
  if (isNaN(parsed)) return 0;
  return config ? Math.min(parsed, config.maxMultiplier) : parsed;
}

/**
 * Computes effective shares = max(min(tierMultiplier, maxMultiplier), rankFloor).
 */
export function computeEffectiveShares(
  tierMultiplier: number,
  rank: string,
  config: ScoringConfig = DEFAULT_SCORING_CONFIG,
): number {
  const cappedTier = Math.min(tierMultiplier, config.maxMultiplier);
  const floor = config.rankFloors[rank] ?? 0;
  return Math.max(cappedTier, floor);
}

// ── Orchestrator ─────────────────────────────────────────────────────────────

export function buildWarMetrics(
  allAttacks: RawAttack[],
  allRevives: RawRevive[],
  ourFactionId: number,
  memberRoles: Map<number, string>,
  memberNames: Map<number, string> = new Map(),
  options: BuildWarMetricsOptions = {},
): WarMetricsResult {
  const config = options.scoringConfig
    ? normalizeScoringConfig(options.scoringConfig)
    : DEFAULT_SCORING_CONFIG;

  const classifiedAttacks = classifyOutgoingAttacks(allAttacks, ourFactionId, {
    opposingFactionId: options.opposingFactionId,
  });
  const lossesMap = computeLosses(allAttacks, ourFactionId);
  const defensiveHospsMap = computeDefensiveHosps(allAttacks, ourFactionId);
  const classifiedRevives = classifyRevives(allRevives, ourFactionId);

  // Opposing faction name lookup from options or classified war attacks
  const warAttack = classifiedAttacks.find(a => a.category === 'inside' && a.defender_faction_name);
  const opposingFactionName =
    options.opposingFactionName || warAttack?.defender_faction_name || 'Opposing Faction';

  // Build name lookup early so revivesFull rows (which omit reviver.name) still resolve member names
  const nameMap = new Map<number, string>();
  for (const [id, name] of memberNames.entries()) {
    nameMap.set(id, name);
  }
  for (const a of allAttacks) {
    if (a.attacker_id && a.attacker_name) nameMap.set(a.attacker_id, a.attacker_name);
    if (a.defender_id && a.defender_name) nameMap.set(a.defender_id, a.defender_name);
  }
  for (const r of allRevives) {
    if (r.reviver_id && r.reviver_name) nameMap.set(r.reviver_id, r.reviver_name);
    if (r.target_id && r.target_name) nameMap.set(r.target_id, r.target_name);
  }

  // Aggregate revives per member
  const reviveMap = new Map<number, {
    name: string;
    total: number;
    successful: number;
    failed: number;
    offensive: number;
    defensive: number;
    chancesSum: number;
  }>();

  for (const r of classifiedRevives) {
    const reviverId = r.reviver_id;
    if (!reviverId) continue;

    if (!reviveMap.has(reviverId)) {
      reviveMap.set(reviverId, {
        name: r.reviver_name ?? nameMap.get(reviverId) ?? `Member ${reviverId}`,
        total: 0,
        successful: 0,
        failed: 0,
        offensive: 0,
        defensive: 0,
        chancesSum: 0,
      });
    }

    const entry = reviveMap.get(reviverId)!;
    entry.total++;
    const isSuccess = (r.result ?? '').toLowerCase() === 'success';
    if (isSuccess) {
      entry.successful++;
      if (r.isOffensive) entry.offensive++;
      if (r.isDefensive) entry.defensive++;
    } else {
      entry.failed++;
    }
    entry.chancesSum += r.success_chance ?? 0;
  }

  const memberRevives: MemberReviveMetrics[] = Array.from(reviveMap.entries())
    .map(([reviverId, data]) => {
      const rawAvg = data.total > 0 ? data.chancesSum / data.total : 0;
      const avgPct = rawAvg <= 1 ? rawAvg * 100 : rawAvg;
      return {
        reviverId,
        member: data.name,
        total: data.total,
        successful: data.successful,
        failed: data.failed,
        offensive: data.offensive,
        defensive: data.defensive,
        avgChancePct: Math.round(avgPct * 10) / 10,
      };
    })
    .sort((a, b) => b.total - a.total);

  // Collect all member IDs across attacks, revives, losses, hosps, and memberRoles
  const memberIds = new Set<number>();
  for (const id of memberRoles.keys()) memberIds.add(id);
  for (const a of classifiedAttacks) if (a.attacker_id) memberIds.add(a.attacker_id);
  for (const r of classifiedRevives) if (r.reviver_id) memberIds.add(r.reviver_id);
  for (const id of lossesMap.keys()) memberIds.add(id);
  for (const id of defensiveHospsMap.keys()) memberIds.add(id);

  // Per-member attack metrics preparation
  type MemberAttackBreakdown = {
    inside: number;
    warWins: number;
    verifiedAssists: number;
    unverifiedAssists: number;
    warLosses: number;
    lostWarAttacks: number;
    validOutside: number;
    invalidOutside: number;
    ffSum: number;
    ffCount: number;
    ffSumLosses: number;
    retaliationHits: number;
    groupAttacks: number;
    overseasAttacks: number;
    chainBonusHits: number;
    mugs: number;
    stalemates: number;
  };

  const emptyBreakdown = (): MemberAttackBreakdown => ({
    inside: 0,
    warWins: 0,
    verifiedAssists: 0,
    unverifiedAssists: 0,
    warLosses: 0,
    lostWarAttacks: 0,
    validOutside: 0,
    invalidOutside: 0,
    ffSum: 0,
    ffCount: 0,
    ffSumLosses: 0,
    retaliationHits: 0,
    groupAttacks: 0,
    overseasAttacks: 0,
    chainBonusHits: 0,
    mugs: 0,
    stalemates: 0,
  });

  const attackBreakdownMap = new Map<number, MemberAttackBreakdown>();

  for (const a of classifiedAttacks) {
    const id = a.attacker_id;
    if (!id) continue;
    let entry = attackBreakdownMap.get(id);
    if (!entry) {
      entry = emptyBreakdown();
      attackBreakdownMap.set(id, entry);
    }

    if (a.category === 'inside') {
      entry.inside++;
      if (a.warBucket === 'warWin') entry.warWins++;
      else if (a.warBucket === 'verifiedAssist') entry.verifiedAssists++;
      else if (a.warBucket === 'unverifiedAssist') entry.unverifiedAssists++;
      else entry.warLosses++;

      if (a.result === 'Lost') entry.lostWarAttacks++;
    } else if (a.category === 'valid_outside') {
      entry.validOutside++;
    } else {
      entry.invalidOutside++;
    }

    // Accolade Aggregations
    if (a.mod_fair_fight && a.mod_fair_fight !== 1.0 && a.result !== 'Lost' && a.result !== 'Stalemate') {
      entry.ffSum += a.mod_fair_fight;
      entry.ffCount++;
    }
    if (a.mod_retaliation && a.mod_retaliation > 1.0) entry.retaliationHits++;
    if (a.mod_group && a.mod_group > 1.0) entry.groupAttacks++;
    if (a.mod_overseas && a.mod_overseas > 1.0) entry.overseasAttacks++;
    if (a.mod_chain && a.mod_chain > 1.0) entry.chainBonusHits++;
    if (a.result === 'Mugged') entry.mugs++;
    if (a.result === 'Stalemate') entry.stalemates++;
  }

  // Pre-calculate valid scores for all members
  const memberScores: { id: number; metrics: Partial<MemberAttackMetrics>; score: number }[] = [];
  for (const id of memberIds) {
    const breakdown = attackBreakdownMap.get(id) ?? emptyBreakdown();
    const revSummary = reviveMap.get(id);

    const partialMetrics: Partial<MemberAttackMetrics> = {
      inside: breakdown.inside,
      warWins: breakdown.warWins,
      verifiedAssists: breakdown.verifiedAssists,
      unverifiedAssists: breakdown.unverifiedAssists,
      warLosses: breakdown.warLosses,
      validOutside: breakdown.validOutside,
      defensiveRevives: revSummary?.defensive ?? 0,
      offensiveRevives: revSummary?.offensive ?? 0,
      defensiveHosps: defensiveHospsMap.get(id) ?? 0,
    };

    const score = computeValidScore(partialMetrics, config);
    memberScores.push({ id, metrics: partialMetrics, score });
  }

  // Every faction member represented in the report belongs in the denominator,
  // including roster members with no scored activity.
  const factionMeanValidScore = memberScores.length > 0
    ? memberScores.reduce((sum, member) => sum + member.score, 0) / memberScores.length
    : 0;

  // Build final MemberAttackMetrics[]
  const memberAttacks: MemberAttackMetrics[] = memberScores.map(({ id, metrics: p, score }) => {
    const breakdown = attackBreakdownMap.get(id) ?? emptyBreakdown();
    const rank = memberRoles.get(id) ?? '';
    const deviation = factionMeanValidScore > 0 ? (score - factionMeanValidScore) / factionMeanValidScore : 0;
    // Keep the chart's finite 0% convention for an all-zero war, but award no
    // performance shares before applying each member's unconditional rank floor.
    // Divide first: (score - mean) / mean can round an exact bracket down
    // when the mean is fractional (for example 1 / 0.8 is exactly 125%).
    const shareTier = computeShareTier(
      factionMeanValidScore > 0 ? score / factionMeanValidScore - 1 : -1,
      config,
    );
    const tierMultiplier = tierToMultiplier(shareTier, config);
    const effectiveShares = computeEffectiveShares(tierMultiplier, rank, config);

    return {
      attackerId: id,
      member: nameMap.get(id) ?? `Member ${id}`,
      rank,
      total: breakdown.inside + breakdown.validOutside + breakdown.invalidOutside,
      totalValid: breakdown.inside + breakdown.validOutside,
      totalInvalid: breakdown.invalidOutside,
      inside: breakdown.inside,
      warWins: breakdown.warWins,
      verifiedAssists: breakdown.verifiedAssists,
      unverifiedAssists: breakdown.unverifiedAssists,
      warLosses: breakdown.warLosses,
      lostWarAttacks: breakdown.lostWarAttacks,
      lostWarScore: breakdown.lostWarAttacks * config.weights.warLoss,
      validOutside: breakdown.validOutside,
      invalidOutside: breakdown.invalidOutside,
      defensiveHosps: p.defensiveHosps ?? 0,
      defensiveRevives: p.defensiveRevives ?? 0,
      offensiveRevives: p.offensiveRevives ?? 0,
      validScore: score,
      shareTier,
      deviationPct: Math.round(deviation * 1000) / 10,
      effectiveShares,
      losses: lossesMap.get(id) ?? 0,
      // Accolade Aggregations
      avgFairFight: breakdown.ffCount > 0 ? breakdown.ffSum / breakdown.ffCount : 0,
      avgFairFightLosses: 0,
      retaliationHits: breakdown.retaliationHits,
      groupAttacks: breakdown.groupAttacks,
      overseasAttacks: breakdown.overseasAttacks,
      chainBonusHits: breakdown.chainBonusHits,
      mugs: breakdown.mugs,
      stalemates: breakdown.stalemates,
    };
  }).sort((a, b) => b.validScore - a.validScore);

  // Overall totals
  const totalInside = classifiedAttacks.filter(a => a.category === 'inside').length;
  const totalValidOutside = classifiedAttacks.filter(a => a.category === 'valid_outside').length;
  const totalInvalidOutside = classifiedAttacks.filter(a => a.category === 'invalid_outside').length;
  const totalValid = totalInside + totalValidOutside;
  const totalAttacks = classifiedAttacks.length;
  const uniqueAttackers = new Set(classifiedAttacks.map(a => a.attacker_id).filter(Boolean)).size;

  const totalRevives = classifiedRevives.length;
  const totalSuccessfulRevives = memberRevives.reduce((sum, m) => sum + m.successful, 0);
  const totalFailedRevives = memberRevives.reduce((sum, m) => sum + m.failed, 0);
  const uniqueRevivers = new Set(classifiedRevives.map(r => r.reviver_id).filter(Boolean)).size;

  const totalDefensiveHosps = Array.from(defensiveHospsMap.values()).reduce((sum, c) => sum + c, 0);
  const totalOffensiveRevives = memberRevives.reduce((sum, m) => sum + m.offensive, 0);
  const totalDefensiveRevives = memberRevives.reduce((sum, m) => sum + m.defensive, 0);

  return {
    meta: {
      ourFactionId,
      ...(options.ourFactionName ? { ourFactionName: options.ourFactionName } : {}),
      opposingFactionName,
      factionMeanValidScore,
      totalDefensiveHosps,
      totalDefensiveRevives,
      totalOffensiveRevives,
    },
    attacks: {
      total: totalAttacks,
      totalValid,
      totalInvalid: totalAttacks - totalValid,
      inside: totalInside,
      validOutside: totalValidOutside,
      invalidOutside: totalInvalidOutside,
      uniqueAttackers,
      members: memberAttacks,
      raw: classifiedAttacks,
    },
    revives: {
      total: totalRevives,
      successful: totalSuccessfulRevives,
      failed: totalFailedRevives,
      uniqueRevivers,
      members: memberRevives,
      raw: classifiedRevives,
    },
  };
}
