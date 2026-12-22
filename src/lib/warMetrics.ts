// src/lib/warMetrics.ts
import {
  MIN_COMPLETED_CHAIN_LENGTH,
  normalizeIncludedContributions,
  type IncludedContributionsConfig,
  type OutsideHitFilter,
} from './chain-selection';
import {
  DEFAULT_SCORING_CONFIG,
  normalizeScoringConfig,
  type ScoringConfig,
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
  outsideLosses?: number;
  outsideNonChainWins?: number;
  outsideAssists?: number;
  warHits?: number;
  outsideHits?: number;
  warRespect?: number;
  chainBonusRespect?: number;
  outsideRespect?: number;
  totalRespect?: number;
  hospitalizations?: number;
  defensiveHosps: number;
  defensiveRevives: number;
  offensiveRevives: number;
  outsideRevives?: number;
  failedRevives?: number;
  validScore: number;
  deviationPct: number;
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
  outside?: number;
  avgChancePct: number;
}

export interface FullWarReferenceTotals {
  totalAttacks: number;
  insideAttacks: number;
  validOutsideAttacks: number;
  totalRevives: number;
  totalRespect: number;
  excludedAfterCutoffAttacks: number;
  excludedAfterCutoffRevives: number;
  excludedMemberCount: number;
  payoutCutoffTs?: number;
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
    totalOutsideRevives?: number;
    fullWarReference?: FullWarReferenceTotals;
  };
  attacks: {
    total: number;
    totalValid: number;
    totalInvalid: number;
    inside: number;
    validOutside: number;
    invalidOutside: number;
    outsideLosses?: number;
    warRespect?: number;
    chainBonusRespect?: number;
    outsideRespect?: number;
    totalRespect?: number;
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
  isOutside: boolean;
};

export interface ClassifyOutgoingAttacksOptions {
  opposingFactionId?: number | null;
  outsideHitFilter?: OutsideHitFilter | null;
  excludeNonChainOutsideHits?: boolean;
}

export interface BuildWarMetricsOptions {
  opposingFactionId?: number | null;
  opposingFactionName?: string;
  ourFactionName?: string;
  scoringConfig?: ScoringConfig;
  /** Optional TCT cutoff timestamp (Unix seconds). Attacks/revives strictly after cutoff are excluded from payout metrics while preserving full-war reference counts. */
  payoutCutoffTs?: number | null;
  /** Optional outside-hit / chain picker filter from `chain-selection.ts`. */
  outsideHitFilter?: OutsideHitFilter | null;
  /** Optional included contributions toggles and excluded member IDs. */
  contributions?: Partial<IncludedContributionsConfig> | null;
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

function roundRespect(value: number): number {
  return Math.round(value * 100) / 100;
}

function safeRespectGain(respectGain: number | null | undefined): number {
  return typeof respectGain === 'number' && Number.isFinite(respectGain) && respectGain > 0
    ? respectGain
    : 0;
}

function isWithinWarWindow(
  ts: number | null,
  warStart?: number | null,
  warEnd?: number | null,
): boolean {
  const hasStart = typeof warStart === 'number' && Number.isFinite(warStart) && warStart > 0;
  const hasEnd = typeof warEnd === 'number' && Number.isFinite(warEnd) && warEnd > 0;
  if (!hasStart && !hasEnd) return true;
  if (ts === null) return false;
  if (hasStart && ts < (warStart as number)) return false;
  if (hasEnd && ts > (warEnd as number)) return false;
  return true;
}

function isChainBonusRespectAttack(attack: RawAttack): boolean {
  const chain = safeChainCount(attack.chain);
  const isValidResult = !INVALID_OUTSIDE_RESULTS.has(attack.result ?? '') && attack.is_interrupted !== true;
  return BONUS_COUNTS.has(chain) && isValidResult && safeRespectGain(attack.respect_gain) > 0;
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
 * null chains (Jan 1, 2027 transition), verified vs. unverified war assists,
 * and optional outside-hit chain picker filters + war boundary enforcement.
 */
export function classifyOutgoingAttacks(
  attacks: RawAttack[],
  ourFactionId: number,
  options?: ClassifyOutgoingAttacksOptions,
): ClassifiedAttack[] {
  const outsideFilter = options?.outsideHitFilter ?? null;
  const excludeNonChainOutsideHits = Boolean(options?.excludeNonChainOutsideHits);
  const warStart = outsideFilter?.warStart ?? null;
  const warEnd = outsideFilter?.warEnd ?? null;

  const outgoing = attacks.filter(
    a =>
      a.attacker_faction_id === ourFactionId &&
      isWithinWarWindow(attackTimestamp(a), warStart, warEnd),
  );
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
  const groupMaxChain = new Map<number, number>();
  for (const attack of sorted) {
    const chain = safeChainCount(attack.chain);
    if (chain > 0) {
      if (chain === 1 || currentGroup === 0 || chain <= prevPositiveChain) {
        currentGroup++;
      }
      prevPositiveChain = chain;
      chainGroups.push(currentGroup);
      groupMaxChain.set(currentGroup, Math.max(groupMaxChain.get(currentGroup) ?? 0, chain));
    } else {
      chainGroups.push(0);
    }
  }

  // Find chain groups containing a winning war bonus hit (legacy default behavior)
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

  const minChainLength = outsideFilter?.minChainLength ?? MIN_COMPLETED_CHAIN_LENGTH;
  const includedChains = outsideFilter?.includedChains;

  const matchesIncludedChainWindow = (attack: RawAttack): boolean => {
    if (!includedChains || includedChains.length === 0) return false;
    const ts = attackTimestamp(attack);
    if (ts === null) return false;
    return includedChains.some(
      chain => chain.length >= minChainLength && ts >= chain.start && ts <= chain.end,
    );
  };

  // First pass: assign category ('inside' | 'valid_outside' | 'invalid_outside')
  const classified: ClassifiedAttack[] = sorted.map((attack, i) => {
    const isWar =
      attack.is_ranked_war === true ||
      attack.mod_war === 2 ||
      (inferredOpposingId != null &&
        attack.defender_faction_id === inferredOpposingId &&
        attack.is_raid !== true);

    const isOutside = !isWar && ((attack.mod_war ?? 1) === 1);
    const isValidOutsideResult = !INVALID_OUTSIDE_RESULTS.has(attack.result ?? '') && attack.is_interrupted !== true;
    const inChain = chainGroups[i] > 0;
    const isExplicitlyNonChain = attack.chain === 0 || (attack.chain === null && !includedChains);

    let category: 'inside' | 'valid_outside' | 'invalid_outside' = 'invalid_outside';
    if (isWar) {
      category = 'inside';
    } else if (isOutside && isValidOutsideResult) {
      if (excludeNonChainOutsideHits && (attack.chain === 0 || (!inChain && attack.chain === null))) {
        category = 'invalid_outside';
      } else if (!outsideFilter) {
        // Legacy default behavior when no outsideHitFilter is passed
        const inBonusGroup = groupsWithBonus.has(chainGroups[i]);
        category = inChain && inBonusGroup ? 'valid_outside' : 'invalid_outside';
      } else if (outsideFilter.mode === 'all-outside') {
        category = excludeNonChainOutsideHits && !inChain ? 'invalid_outside' : 'valid_outside';
      } else if (outsideFilter.mode === 'selected-chains') {
        const inSelectedWindow = matchesIncludedChainWindow(attack);
        category =
          inSelectedWindow && !(excludeNonChainOutsideHits && isExplicitlyNonChain)
            ? 'valid_outside'
            : 'invalid_outside';
      } else {
        // 'chains-10-plus' mode: exclude solo hits and failed chain attempts (<10 hits)
        if (includedChains !== undefined) {
          const inCompletedWindow = matchesIncludedChainWindow(attack);
          category =
            inCompletedWindow && attack.chain !== 0
              ? 'valid_outside'
              : 'invalid_outside';
        } else {
          const maxLen = groupMaxChain.get(chainGroups[i]) ?? 0;
          category = inChain && maxLen >= minChainLength ? 'valid_outside' : 'invalid_outside';
        }
      }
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
 * When `opposingFactionId` is known, splits targets into:
 * - `isDefensive`: target is in our faction
 * - `isOffensive`: target is in the opposing war faction
 * - `isOutside`: target is in a 3rd-party outside faction (normally 0)
 * When `opposingFactionId` is unknown/null, keeps backwards-compatible behavior
 * where non-own-faction revives classify as `isOffensive`.
 */
export function classifyRevives(
  revives: RawRevive[],
  ourFactionId: number,
  opposingFactionId?: number | null,
): ClassifiedRevive[] {
  const hasKnownOpponent =
    typeof opposingFactionId === 'number' &&
    Number.isFinite(opposingFactionId) &&
    opposingFactionId > 0 &&
    opposingFactionId !== ourFactionId;

  return revives
    .filter(r => r.reviver_faction_id === ourFactionId)
    .map(r => {
      const isDefensive = r.target_faction_id === ourFactionId;
      if (hasKnownOpponent) {
        const isOffensive = r.target_faction_id === opposingFactionId;
        const isOutside = !isDefensive && !isOffensive;
        return { ...r, isOffensive, isDefensive, isOutside };
      }
      return {
        ...r,
        isOffensive: !isDefensive,
        isDefensive,
        isOutside: false,
      };
    });
}

// ── Score Math ───────────────────────────────────────────────────────────────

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

  const contributions = normalizeIncludedContributions(options.contributions);
  const excludedMembers = new Set<number>(contributions.excludedMemberIds);
  const outsideHitFilter = options.outsideHitFilter ?? null;
  const warStart = outsideHitFilter?.warStart ?? null;
  const warEnd = outsideHitFilter?.warEnd ?? null;
  const payoutCutoffTs =
    typeof options.payoutCutoffTs === 'number' &&
    Number.isFinite(options.payoutCutoffTs) &&
    options.payoutCutoffTs > 0
      ? options.payoutCutoffTs
      : undefined;

  // Enforce war window boundaries (if provided) so hits outside the war stay excluded from official war totals.
  const warWindowAttacks = allAttacks.filter(a =>
    isWithinWarWindow(attackTimestamp(a), warStart, warEnd),
  );
  const warWindowRevives = allRevives.filter(r =>
    isWithinWarWindow(r.timestamp ?? null, warStart, warEnd),
  );

  // Resolve opposing faction ID once for both attacks and revives (offensive vs outside split)
  let resolvedOpposingFactionId: number | null = options.opposingFactionId ?? null;
  if (resolvedOpposingFactionId == null) {
    for (const a of warWindowAttacks) {
      if (
        a.attacker_faction_id === ourFactionId &&
        (a.mod_war === 2 || a.is_ranked_war === true) &&
        a.is_raid !== true &&
        a.defender_faction_id != null &&
        a.defender_faction_id !== ourFactionId
      ) {
        resolvedOpposingFactionId = a.defender_faction_id;
        break;
      }
    }
  }

  // Full-war reference classification (pre-cutoff, pre-member-exclusion)
  const fullWarClassifiedAttacks = classifyOutgoingAttacks(warWindowAttacks, ourFactionId, {
    opposingFactionId: resolvedOpposingFactionId,
    outsideHitFilter,
    excludeNonChainOutsideHits: contributions.excludeNonChainOutsideHits,
  });
  const fullWarClassifiedRevives = classifyRevives(
    warWindowRevives,
    ourFactionId,
    resolvedOpposingFactionId,
  );

  const fullWarTotalRespect = roundRespect(
    fullWarClassifiedAttacks.reduce((sum, a) => {
      if (a.category === 'inside' || a.category === 'valid_outside') {
        return sum + safeRespectGain(a.respect_gain);
      }
      return sum;
    }, 0),
  );

  // Apply optional TCT payout cutoff
  const cutoffAttacks = payoutCutoffTs !== undefined
    ? warWindowAttacks.filter(a => {
        const ts = attackTimestamp(a);
        return ts !== null && ts <= payoutCutoffTs;
      })
    : warWindowAttacks;

  const cutoffRevives = payoutCutoffTs !== undefined
    ? warWindowRevives.filter(r => {
        const ts = r.timestamp;
        return typeof ts === 'number' && Number.isFinite(ts) && ts <= payoutCutoffTs;
      })
    : warWindowRevives;

  const excludedAfterCutoffAttacks = payoutCutoffTs !== undefined
    ? fullWarClassifiedAttacks.filter(a => {
        const ts = attackTimestamp(a);
        return ts === null || ts > payoutCutoffTs;
      }).length
    : 0;

  const excludedAfterCutoffRevives = payoutCutoffTs !== undefined
    ? fullWarClassifiedRevives.filter(r => {
        const ts = r.timestamp;
        return typeof ts !== 'number' || !Number.isFinite(ts) || ts > payoutCutoffTs;
      }).length
    : 0;

  const unfilteredCutoffAttacks = classifyOutgoingAttacks(cutoffAttacks, ourFactionId, {
    opposingFactionId: resolvedOpposingFactionId,
    outsideHitFilter,
    excludeNonChainOutsideHits: contributions.excludeNonChainOutsideHits,
  });

  // Track outside losses (outgoing non-war attacks lost/failed) prior to payout-exclusion filters
  // so leaders can always audit Xanax energy spent on outside losses.
  const outsideLossesAuditMap = new Map<number, number>();
  for (const a of unfilteredCutoffAttacks) {
    if (!a.attacker_id || excludedMembers.has(a.attacker_id)) continue;
    if (
      a.category !== 'inside' &&
      (WAR_LOSS_RESULTS.has(a.result ?? '') || a.is_interrupted === true)
    ) {
      outsideLossesAuditMap.set(a.attacker_id, (outsideLossesAuditMap.get(a.attacker_id) ?? 0) + 1);
    }
  }

  let classifiedAttacks = unfilteredCutoffAttacks;

  // Apply non-war assist / loss exclusion toggles and member exclusions
  if (contributions.excludeNonWarAssists || contributions.excludeNonWarLosses || excludedMembers.size > 0) {
    classifiedAttacks = classifiedAttacks.filter(a => {
      if (a.attacker_id && excludedMembers.has(a.attacker_id)) return false;
      if (a.category !== 'inside') {
        if (contributions.excludeNonWarAssists && a.result === 'Assist') return false;
        if (
          contributions.excludeNonWarLosses &&
          (WAR_LOSS_RESULTS.has(a.result ?? '') || a.is_interrupted === true)
        ) {
          return false;
        }
      }
      return true;
    });
  }

  const rawLossesMap = computeLosses(cutoffAttacks, ourFactionId);
  const lossesMap = new Map<number, number>();
  for (const [id, count] of rawLossesMap.entries()) {
    if (!excludedMembers.has(id)) lossesMap.set(id, count);
  }

  const rawDefensiveHospsMap = computeDefensiveHosps(cutoffAttacks, ourFactionId);
  const defensiveHospsMap = new Map<number, number>();
  for (const [id, count] of rawDefensiveHospsMap.entries()) {
    if (!excludedMembers.has(id)) defensiveHospsMap.set(id, count);
  }

  const classifiedRevives = classifyRevives(
    cutoffRevives,
    ourFactionId,
    resolvedOpposingFactionId,
  ).filter(
    r => !r.reviver_id || !excludedMembers.has(r.reviver_id),
  );

  // Opposing faction name lookup from options or classified war attacks
  const warAttack =
    classifiedAttacks.find(a => a.category === 'inside' && a.defender_faction_name) ??
    fullWarClassifiedAttacks.find(a => a.category === 'inside' && a.defender_faction_name);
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
    outside: number;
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
        outside: 0,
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
      if (r.isOutside) entry.outside++;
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
        outside: data.outside,
        avgChancePct: Math.round(avgPct * 10) / 10,
      };
    })
    .sort((a, b) => b.total - a.total);

  // Collect all included member IDs across attacks, revives, losses, hosps, and memberRoles
  const memberIds = new Set<number>();
  for (const id of memberRoles.keys()) if (!excludedMembers.has(id)) memberIds.add(id);
  for (const a of classifiedAttacks) if (a.attacker_id && !excludedMembers.has(a.attacker_id)) memberIds.add(a.attacker_id);
  for (const r of classifiedRevives) if (r.reviver_id && !excludedMembers.has(r.reviver_id)) memberIds.add(r.reviver_id);
  for (const id of lossesMap.keys()) if (!excludedMembers.has(id)) memberIds.add(id);
  for (const id of defensiveHospsMap.keys()) if (!excludedMembers.has(id)) memberIds.add(id);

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
    outsideNonChainWins: number;
    outsideAssists: number;
    warRespect: number;
    chainBonusRespect: number;
    outsideRespect: number;
    hospitalizations: number;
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
    outsideNonChainWins: 0,
    outsideAssists: 0,
    warRespect: 0,
    chainBonusRespect: 0,
    outsideRespect: 0,
    hospitalizations: 0,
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

    const respect = safeRespectGain(a.respect_gain);
    const isBonusHit = isChainBonusRespectAttack(a);

    if (a.category === 'inside') {
      entry.inside++;
      if (a.warBucket === 'warWin') entry.warWins++;
      else if (a.warBucket === 'verifiedAssist') entry.verifiedAssists++;
      else if (a.warBucket === 'unverifiedAssist') entry.unverifiedAssists++;
      else entry.warLosses++;

      if (a.result === 'Lost') entry.lostWarAttacks++;

      if (respect > 0) {
        if (isBonusHit) {
          entry.chainBonusRespect += respect;
        } else {
          entry.warRespect += respect;
        }
      }
    } else if (a.category === 'valid_outside') {
      entry.validOutside++;
      if (respect > 0) {
        if (isBonusHit) {
          entry.chainBonusRespect += respect;
        } else {
          entry.outsideRespect += respect;
        }
      }
    } else {
      entry.invalidOutside++;
      if (a.result === 'Assist') {
        entry.outsideAssists++;
      } else if (!WAR_LOSS_RESULTS.has(a.result ?? '') && a.is_interrupted !== true) {
        entry.outsideNonChainWins++;
      }
    }

    // Accolade & Result Aggregations
    // Average Fair Fight is computed strictly from winning war hits so outside mugs,
    // war losses, escapes, stalemates, and assists never distort war Fair Fight quality.
    if (
      a.category === 'inside' &&
      a.warBucket === 'warWin' &&
      typeof a.mod_fair_fight === 'number' &&
      Number.isFinite(a.mod_fair_fight) &&
      a.mod_fair_fight > 0
    ) {
      entry.ffSum += a.mod_fair_fight;
      entry.ffCount++;
    }
    if (a.mod_retaliation && a.mod_retaliation > 1.0) entry.retaliationHits++;
    if (a.mod_group && a.mod_group > 1.0) entry.groupAttacks++;
    if (a.mod_overseas && a.mod_overseas > 1.0) entry.overseasAttacks++;
    if (a.mod_chain && a.mod_chain > 1.0) entry.chainBonusHits++;
    if (a.result === 'Hospitalized') entry.hospitalizations++;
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

    const warRespect = roundRespect(breakdown.warRespect);
    const chainBonusRespect = contributions.excludeChainBonusRespect
      ? 0
      : roundRespect(breakdown.chainBonusRespect);
    const outsideRespect = contributions.excludeOutsideRespect
      ? 0
      : roundRespect(breakdown.outsideRespect);
    const totalRespect = roundRespect(warRespect + chainBonusRespect + outsideRespect);

    return {
      attackerId: id,
      member: nameMap.get(id) ?? `Member ${id}`,
      rank,
      total: breakdown.inside + breakdown.validOutside + breakdown.invalidOutside,
      totalValid: breakdown.inside + breakdown.validOutside,
      totalInvalid: breakdown.invalidOutside,
      inside: breakdown.inside,
      warHits: breakdown.inside,
      outsideHits: breakdown.validOutside,
      warWins: breakdown.warWins,
      verifiedAssists: breakdown.verifiedAssists,
      unverifiedAssists: breakdown.unverifiedAssists,
      warLosses: breakdown.warLosses,
      lostWarAttacks: breakdown.lostWarAttacks,
      lostWarScore: breakdown.lostWarAttacks * config.weights.warLoss,
      validOutside: breakdown.validOutside,
      invalidOutside: breakdown.invalidOutside,
      outsideLosses: outsideLossesAuditMap.get(id) ?? 0,
      outsideNonChainWins: breakdown.outsideNonChainWins,
      outsideAssists: breakdown.outsideAssists,
      warRespect,
      chainBonusRespect,
      outsideRespect,
      totalRespect,
      hospitalizations: breakdown.hospitalizations,
      defensiveHosps: p.defensiveHosps ?? 0,
      defensiveRevives: p.defensiveRevives ?? 0,
      offensiveRevives: p.offensiveRevives ?? 0,
      outsideRevives: reviveMap.get(id)?.outside ?? 0,
      failedRevives: reviveMap.get(id)?.failed ?? 0,
      validScore: score,
      deviationPct: Math.round(deviation * 1000) / 10,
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

  const totalWarRespect = roundRespect(memberAttacks.reduce((sum, m) => sum + (m.warRespect ?? 0), 0));
  const totalChainBonusRespect = roundRespect(memberAttacks.reduce((sum, m) => sum + (m.chainBonusRespect ?? 0), 0));
  const totalOutsideRespect = roundRespect(memberAttacks.reduce((sum, m) => sum + (m.outsideRespect ?? 0), 0));
  const totalRespect = roundRespect(totalWarRespect + totalChainBonusRespect + totalOutsideRespect);

  const totalRevives = classifiedRevives.length;
  const totalSuccessfulRevives = memberRevives.reduce((sum, m) => sum + m.successful, 0);
  const totalFailedRevives = memberRevives.reduce((sum, m) => sum + m.failed, 0);
  const uniqueRevivers = new Set(classifiedRevives.map(r => r.reviver_id).filter(Boolean)).size;

  const totalDefensiveHosps = Array.from(defensiveHospsMap.values()).reduce((sum, c) => sum + c, 0);
  const totalOffensiveRevives = memberRevives.reduce((sum, m) => sum + m.offensive, 0);
  const totalDefensiveRevives = memberRevives.reduce((sum, m) => sum + m.defensive, 0);
  const totalOutsideRevives = memberRevives.reduce((sum, m) => sum + (m.outside ?? 0), 0);
  const totalOutsideLosses = Array.from(outsideLossesAuditMap.values()).reduce((sum, c) => sum + c, 0);

  const fullWarReference: FullWarReferenceTotals = {
    totalAttacks: fullWarClassifiedAttacks.length,
    insideAttacks: fullWarClassifiedAttacks.filter(a => a.category === 'inside').length,
    validOutsideAttacks: fullWarClassifiedAttacks.filter(a => a.category === 'valid_outside').length,
    totalRevives: fullWarClassifiedRevives.length,
    totalRespect: fullWarTotalRespect,
    excludedAfterCutoffAttacks,
    excludedAfterCutoffRevives,
    excludedMemberCount: excludedMembers.size,
    ...(payoutCutoffTs !== undefined ? { payoutCutoffTs } : {}),
  };

  return {
    meta: {
      ourFactionId,
      ...(options.ourFactionName ? { ourFactionName: options.ourFactionName } : {}),
      opposingFactionName,
      factionMeanValidScore,
      totalDefensiveHosps,
      totalDefensiveRevives,
      totalOffensiveRevives,
      totalOutsideRevives,
      fullWarReference,
    },
    attacks: {
      total: totalAttacks,
      totalValid,
      totalInvalid: totalAttacks - totalValid,
      inside: totalInside,
      validOutside: totalValidOutside,
      invalidOutside: totalInvalidOutside,
      outsideLosses: totalOutsideLosses,
      warRespect: totalWarRespect,
      chainBonusRespect: totalChainBonusRespect,
      outsideRespect: totalOutsideRespect,
      totalRespect,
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
