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

export interface ScoringConfig {
  version: 1;
  weights: ScoringWeights;
}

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
};

function finiteOrDefault(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * Creates a fresh default ScoringConfig with default activity weights.
 */
export function createDefaultScoringConfig(): ScoringConfig {
  return {
    version: 1,
    weights: { ...DEFAULT_SCORING_CONFIG.weights },
  };
}

/**
 * Normalizes a partial or JSON-deserialized ScoringConfig into a safe, complete ScoringConfig.
 * Safely ignores any deprecated fields from older saved snapshots or storage records.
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

  return {
    version: 1,
    weights,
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
};
