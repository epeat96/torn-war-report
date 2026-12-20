// src/lib/warConfig.ts

export interface ScoringWeights {
  warWin: number;
  verifiedAssist: number;
  unverifiedAssist: number;
  warLoss: number;
  validOutside: number;
  defensiveRevive: number;
  offensiveRevive: number;
  defensiveHosp: number;
}

export interface ShareTierRule {
  label: string;
  multiplier: number;
  /** Fractional deviation from faction mean (e.g. 0.75 = +75%, -Infinity for zero tier). */
  minDeviation: number;
}

export interface ScoringConfig {
  version: 1;
  weights: ScoringWeights;
  tiers: ShareTierRule[];
  maxMultiplier: number;
  /** Minimum share floor by faction rank position string (initialized dynamically from roster). */
  rankFloors: Record<string, number>;
}

export type TierLabel = string;

export type PartialScoringConfig = Partial<Omit<ScoringConfig, 'weights'>> & {
  weights?: Partial<ScoringWeights>;
};

export const DEFAULT_SCORING_CONFIG: ScoringConfig = {
  version: 1,
  weights: {
    warWin: 1,
    verifiedAssist: 1,
    unverifiedAssist: 0,
    warLoss: 0,
    validOutside: 1,
    defensiveRevive: 1,
    offensiveRevive: 3,
    defensiveHosp: 1,
  },
  tiers: [
    { label: '2.0x', multiplier: 2.0, minDeviation: 0.75 },     // >= 175% of mean
    { label: '1.75x', multiplier: 1.75, minDeviation: 0.50 },   // 150% to < 175%
    { label: '1.5x', multiplier: 1.5, minDeviation: 0.25 },     // 125% to < 150%
    { label: '1.0x', multiplier: 1.0, minDeviation: -0.25 },    // 75% to < 125%
    { label: '0.75x', multiplier: 0.75, minDeviation: -0.50 },  // 50% to < 75%
    { label: '0.5x', multiplier: 0.5, minDeviation: -0.75 },    // 25% to < 50%
    { label: '0.25x', multiplier: 0.25, minDeviation: -1 },     // > 0% to < 25% (positive scores only)
    { label: '0.0x', multiplier: 0.0, minDeviation: -Infinity }, // zero score
  ],
  maxMultiplier: 2.0,
  rankFloors: {},
};

function finiteOrDefault(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function normalizeMinDeviation(value: unknown): number {
  if (value === null || value === -Infinity || value === '-Infinity') {
    return -Infinity;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  return -Infinity;
}

/**
 * Creates a fresh default ScoringConfig, initializing every unique non-empty
 * faction roster position with a 0 minimum share floor.
 */
export function createDefaultScoringConfig(rosterPositions?: string[]): ScoringConfig {
  const rankFloors: Record<string, number> = {};
  if (Array.isArray(rosterPositions)) {
    for (const rawPosition of rosterPositions) {
      if (typeof rawPosition !== 'string') continue;
      const position = rawPosition.trim();
      if (position && !(position in rankFloors)) {
        rankFloors[position] = 0;
      }
    }
  }

  return {
    version: 1,
    weights: { ...DEFAULT_SCORING_CONFIG.weights },
    tiers: DEFAULT_SCORING_CONFIG.tiers.map(tier => ({ ...tier })),
    maxMultiplier: DEFAULT_SCORING_CONFIG.maxMultiplier,
    rankFloors,
  };
}

/**
 * Normalizes a partial or JSON-deserialized ScoringConfig into a safe, complete ScoringConfig.
 */
export function normalizeScoringConfig(input?: PartialScoringConfig | null): ScoringConfig {
  const w = input?.weights;
  const defaults = DEFAULT_SCORING_CONFIG.weights;

  const weights: ScoringWeights = {
    warWin: finiteOrDefault(w?.warWin, defaults.warWin),
    verifiedAssist: finiteOrDefault(w?.verifiedAssist, defaults.verifiedAssist),
    unverifiedAssist: finiteOrDefault(w?.unverifiedAssist, defaults.unverifiedAssist),
    warLoss: finiteOrDefault(w?.warLoss, defaults.warLoss),
    validOutside: finiteOrDefault(w?.validOutside, defaults.validOutside),
    defensiveRevive: finiteOrDefault(w?.defensiveRevive, defaults.defensiveRevive),
    offensiveRevive: finiteOrDefault(w?.offensiveRevive, defaults.offensiveRevive),
    defensiveHosp: finiteOrDefault(w?.defensiveHosp, defaults.defensiveHosp),
  };

  const rawMax = finiteOrDefault(input?.maxMultiplier, DEFAULT_SCORING_CONFIG.maxMultiplier);
  const maxMultiplier = rawMax >= 0 ? rawMax : DEFAULT_SCORING_CONFIG.maxMultiplier;

  const rawTiers = Array.isArray(input?.tiers) && input.tiers.length > 0
    ? input.tiers
    : DEFAULT_SCORING_CONFIG.tiers;

  const tiers: ShareTierRule[] = rawTiers
    .map(tier => {
      const rawMult = finiteOrDefault(tier?.multiplier, 0);
      const multiplier = rawMult >= 0 ? rawMult : 0;
      const minDeviation = normalizeMinDeviation(tier?.minDeviation);
      const rawLabel = typeof tier?.label === 'string' ? tier.label.trim() : '';
      const label = rawLabel || `${multiplier}x`;
      return { label, multiplier, minDeviation };
    })
    .sort((a, b) => b.minDeviation - a.minDeviation);

  const rankFloors: Record<string, number> = {};
  if (input?.rankFloors && typeof input.rankFloors === 'object') {
    for (const [rawRank, rawFloor] of Object.entries(input.rankFloors)) {
      const rank = rawRank.trim();
      if (!rank) continue;
      const floor = finiteOrDefault(rawFloor, 0);
      rankFloors[rank] = floor >= 0 ? floor : 0;
    }
  }

  return {
    version: 1,
    weights,
    tiers,
    maxMultiplier,
    rankFloors,
  };
}

/**
 * Backwards-compatible default configuration export.
 * Prefer passing an explicit ScoringConfig to metrics and chart helpers.
 */
export const WAR_CONFIG = {
  weights: {
    inside: DEFAULT_SCORING_CONFIG.weights.warWin,
    ...DEFAULT_SCORING_CONFIG.weights,
  },
  tiers: DEFAULT_SCORING_CONFIG.tiers,
  maxMultiplier: DEFAULT_SCORING_CONFIG.maxMultiplier,
  rankFloors: {} as Record<string, number>,
};
