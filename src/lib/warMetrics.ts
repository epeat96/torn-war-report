// src/lib/warMetrics.ts
import { WAR_CONFIG, type TierLabel } from './warConfig';

// ── Types ────────────────────────────────────────────────────────────────────

export interface RawAttack {
  id: number;
  started: number | null;
  attacker_id: number | null;
  attacker_name: string | null;
  attacker_faction_id: number | null;
  defender_id: number | null;
  defender_name: string | null;
  defender_faction_id: number | null;
  defender_faction_name: string | null;
  is_ranked_war?: boolean | null;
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
    raw: any[];
  };
  revives: {
    total: number;
    successful: number;
    failed: number;
    uniqueRevivers: number;
    members: MemberReviveMetrics[];
    raw: any[];
  };
}

export type ClassifiedAttack = RawAttack & {
  category: 'inside' | 'valid_outside' | 'invalid_outside';
};

export type ClassifiedRevive = RawRevive & {
  isOffensive: boolean;
  isDefensive: boolean;
};

// ── Core Pure Functions ──────────────────────────────────────────────────────

const BONUS_COUNTS = new Set([10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000]);
const INVALID_RESULTS = new Set(['Stalemate', 'Lost', 'Escape']);

/**
 * Classifies outgoing attacks (attacker is in our faction).
 * Every ranked-war attempt counts, regardless of result. Keep the war multiplier
 * fallback for existing war hits and use chain rules only for outside attacks.
 */
export function classifyOutgoingAttacks(attacks: RawAttack[], ourFactionId: number): ClassifiedAttack[] {
  const outgoing = attacks.filter(a => a.attacker_faction_id === ourFactionId);
  if (outgoing.length === 0) return [];

  // Sort by started
  const sorted = [...outgoing].sort((a, b) => (a.started ?? 0) - (b.started ?? 0));

  // Chain group detection
  let currentGroup = 0;
  const chainGroups: number[] = [];
  for (const attack of sorted) {
    const chain = attack.chain ?? 0;
    if (chain === 1) currentGroup++;
    chainGroups.push(chain > 0 ? currentGroup : 0);
  }

  // Find groups with bonus hits
  const groupsWithBonus = new Set<number>();
  for (let i = 0; i < sorted.length; i++) {
    const attack = sorted[i];
    const chain = attack.chain ?? 0;
    const isValidResult = !INVALID_RESULTS.has(attack.result ?? '');
    const isWar = (attack.mod_war ?? 0) === 2;

    if (BONUS_COUNTS.has(chain) && isWar && isValidResult && chainGroups[i] > 0) {
      groupsWithBonus.add(chainGroups[i]);
    }
  }

  // Classify each attack
  return sorted.map((attack, i) => {
    const isWar = attack.is_ranked_war === true || attack.mod_war === 2;
    const isOutside = (attack.mod_war ?? 0) === 1;
    const isValidResult = !INVALID_RESULTS.has(attack.result ?? '');
    const inChain = chainGroups[i] > 0;
    const inBonusGroup = groupsWithBonus.has(chainGroups[i]);

    let category: 'inside' | 'valid_outside' | 'invalid_outside' = 'invalid_outside';
    if (isWar) {
      category = 'inside';
    } else if (isOutside && isValidResult && inChain && inBonusGroup) {
      category = 'valid_outside';
    } else {
      category = 'invalid_outside';
    }

    return { ...attack, category };
  });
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
 * Computes a member's valid score using WAR_CONFIG weights.
 */
export function computeValidScore(metrics: Partial<MemberAttackMetrics>): number {
  const inside = metrics.inside ?? 0;
  const validOutside = metrics.validOutside ?? 0;
  const defensiveRevives = metrics.defensiveRevives ?? 0;
  const offensiveRevives = metrics.offensiveRevives ?? 0;
  const defensiveHosps = metrics.defensiveHosps ?? 0;

  return (
    inside * WAR_CONFIG.weights.inside +
    validOutside * WAR_CONFIG.weights.validOutside +
    defensiveRevives * WAR_CONFIG.weights.defensiveRevive +
    offensiveRevives * WAR_CONFIG.weights.offensiveRevive +
    defensiveHosps * WAR_CONFIG.weights.defensiveHosp
  );
}

/**
 * Determines share tier label from fractional deviation (e.g. 0.50 = +50%).
 * Evaluated top-down against WAR_CONFIG.tiers.
 */
export function computeShareTier(deviation: number): TierLabel {
  const zeroTier = WAR_CONFIG.tiers[WAR_CONFIG.tiers.length - 1].label;
  // -100% is zero score, not the positive-score 0.25-share bracket.
  if (deviation <= -1) return zeroTier;
  for (const tier of WAR_CONFIG.tiers) {
    if (deviation >= tier.minDeviation) {
      return tier.label;
    }
  }
  return zeroTier;
}

/**
 * Parses tier label (e.g. '1.5x') to numeric multiplier (1.5). Returns 0 on failure.
 */
export function tierToMultiplier(tier: TierLabel): number {
  const parsed = parseFloat(String(tier).replace('x', ''));
  return isNaN(parsed) ? 0 : parsed;
}

/**
 * Computes effective shares = max(tierMultiplier, rankFloor).
 */
export function computeEffectiveShares(tierMultiplier: number, rank: string): number {
  const floor = WAR_CONFIG.rankFloors[rank] ?? 0;
  return Math.max(tierMultiplier, floor);
}

// ── Orchestrator ─────────────────────────────────────────────────────────────

export function buildWarMetrics(
  allAttacks: RawAttack[],
  allRevives: RawRevive[],
  ourFactionId: number,
  memberRoles: Map<number, string>,
  memberNames: Map<number, string> = new Map()
): WarMetricsResult {
  const classifiedAttacks = classifyOutgoingAttacks(allAttacks, ourFactionId);
  const lossesMap = computeLosses(allAttacks, ourFactionId);
  const defensiveHospsMap = computeDefensiveHosps(allAttacks, ourFactionId);
  const classifiedRevives = classifyRevives(allRevives, ourFactionId);

  // Opposing faction name lookup from attacks
  const warAttack = classifiedAttacks.find(a => a.category === 'inside');
  const opposingFactionName = warAttack?.defender_faction_name ?? 'Opposing Faction';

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
        name: r.reviver_name ?? 'Unknown',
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

  // Build name lookup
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

  // Per-member attack metrics preparation
  const attackBreakdownMap = new Map<number, {
    inside: number;
    lostWarAttacks: number;
    validOutside: number;
    invalidOutside: number;
    ffSum: number;
    ffCount: number;
    ffSumLosses: number; // for defeat accolades (when they were the defender and lost... wait, they are the attacker in this loop? actually for defeat we probably just look at their fair_fight when they won against someone bigger, or when they lost. The specs say "The Giant Slayer: Highest average fair fight multiplier on won hits." and "The Morale Booster: Lowest average fair fight multiplier." So actually it's just normal FF multiplier. I'll just use ffSum and ffCount for all valid won hits). Wait, the spec says "exclude values of 1.0 from losses/non-applicable hits". So I will only sum when mod_fair_fight != 1.0.
    retaliationHits: number;
    groupAttacks: number;
    overseasAttacks: number;
    chainBonusHits: number;
    mugs: number;
    stalemates: number;
  }>();

  for (const a of classifiedAttacks) {
    const id = a.attacker_id;
    if (!id) continue;
    if (!attackBreakdownMap.has(id)) {
      attackBreakdownMap.set(id, { 
        inside: 0, lostWarAttacks: 0, validOutside: 0, invalidOutside: 0,
        ffSum: 0, ffCount: 0, ffSumLosses: 0,
        retaliationHits: 0, groupAttacks: 0, overseasAttacks: 0,
        chainBonusHits: 0, mugs: 0, stalemates: 0
      });
    }
    const entry = attackBreakdownMap.get(id)!;
    if (a.category === 'inside') {
      entry.inside++;
      if (a.result === 'Lost') entry.lostWarAttacks++;
    }
    else if (a.category === 'valid_outside') entry.validOutside++;
    else if (a.category === 'invalid_outside') entry.invalidOutside++;

    // Accolade Aggregations
    if (a.mod_fair_fight && a.mod_fair_fight !== 1.0 && a.result !== 'Lost' && a.result !== 'Stalemate') {
      entry.ffSum += a.mod_fair_fight;
      entry.ffCount++;
    }
    if (a.mod_retaliation && a.mod_retaliation > 1.0) entry.retaliationHits++;
    if (a.mod_group && a.mod_group > 1.0) entry.groupAttacks++;
    if (a.mod_overseas && a.mod_overseas > 1.0) entry.overseasAttacks++;
    if (a.mod_chain && a.mod_chain > 1.0) entry.chainBonusHits++; // actually Torn reports chain multipliers like 2.0.
    if (a.result === 'Mugged') entry.mugs++;
    if (a.result === 'Stalemate') entry.stalemates++;
  }

  // Pre-calculate valid scores for all members
  const memberScores: { id: number; metrics: Partial<MemberAttackMetrics>; score: number }[] = [];
  for (const id of memberIds) {
    const breakdown = attackBreakdownMap.get(id) ?? { inside: 0, validOutside: 0, invalidOutside: 0 };
    const revSummary = reviveMap.get(id);

    const partialMetrics = {
      inside: breakdown.inside,
      validOutside: breakdown.validOutside,
      defensiveRevives: revSummary?.defensive ?? 0,
      offensiveRevives: revSummary?.offensive ?? 0,
      defensiveHosps: defensiveHospsMap.get(id) ?? 0,
    };

    const score = computeValidScore(partialMetrics);
    memberScores.push({ id, metrics: partialMetrics, score });
  }

  // Every faction member represented in the report belongs in the denominator,
  // including roster members with no scored activity.
  const factionMeanValidScore = memberScores.length > 0
    ? memberScores.reduce((sum, member) => sum + member.score, 0) / memberScores.length
    : 0;

  // Build final MemberAttackMetrics[]
  const memberAttacks: MemberAttackMetrics[] = memberScores.map(({ id, metrics: p, score }) => {
    const breakdown = attackBreakdownMap.get(id) ?? { 
      inside: 0, lostWarAttacks: 0, validOutside: 0, invalidOutside: 0,
      ffSum: 0, ffCount: 0, ffSumLosses: 0,
      retaliationHits: 0, groupAttacks: 0, overseasAttacks: 0,
      chainBonusHits: 0, mugs: 0, stalemates: 0
    };
    const rank = memberRoles.get(id) ?? '';
    const deviation = factionMeanValidScore > 0 ? (score - factionMeanValidScore) / factionMeanValidScore : 0;
    // Keep the chart's finite 0% convention for an all-zero war, but award no
    // performance shares before applying each member's unconditional rank floor.
    // Divide first: (score - mean) / mean can round an exact bracket down
    // when the mean is fractional (for example 1 / 0.8 is exactly 125%).
    const shareTier = computeShareTier(factionMeanValidScore > 0 ? score / factionMeanValidScore - 1 : -1);
    const tierMultiplier = tierToMultiplier(shareTier);
    const effectiveShares = computeEffectiveShares(tierMultiplier, rank);

    return {
      attackerId: id,
      member: nameMap.get(id) ?? `Member ${id}`,
      rank,
      total: breakdown.inside + breakdown.validOutside + breakdown.invalidOutside,
      totalValid: breakdown.inside + breakdown.validOutside,
      totalInvalid: breakdown.invalidOutside,
      inside: breakdown.inside,
      lostWarAttacks: breakdown.lostWarAttacks,
      lostWarScore: breakdown.lostWarAttacks * WAR_CONFIG.weights.inside,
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
      avgFairFightLosses: 0, // Simplified for now, uses won hits FF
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
