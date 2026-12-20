// src/lib/warConfig.ts

/**
 * War payout scoring configuration.
 * Edit ONLY this file to adjust weights, tier boundaries, or share floors.
 */
export const WAR_CONFIG = {
  /**
   * Score weights for Valid Score.
   * Formula: validScore = (inside * 1) + (validOutside * 1) + (defensiveRevives * 1) + (offensiveRevives * 3) + (defensiveHosps * 1)
   */
  weights: {
    inside: 1,
    validOutside: 1,
    defensiveRevive: 1,
    offensiveRevive: 3,
    defensiveHosp: 1,
  },

  /**
   * Share tier multiplier boundaries based on deviation from the faction mean.
   * Deviation = memberScore / mean - 1. Evaluated top-down (first match wins).
   * Zero score is handled explicitly before the positive-score brackets.
   */
  tiers: [
    { label: '2.0x', minDeviation: 0.75 },    // >= 175% of mean
    { label: '1.75x', minDeviation: 0.50 },   // 150% to < 175%
    { label: '1.5x', minDeviation: 0.25 },    // 125% to < 150%
    { label: '1.0x', minDeviation: -0.25 },   // 75% to < 125%
    { label: '0.75x', minDeviation: -0.50 },  // 50% to < 75%
    { label: '0.5x', minDeviation: -0.75 },   // 25% to < 50%
    { label: '0.25x', minDeviation: -1 },    // > 0% to < 25% (positive scores only)
    { label: '0.0x', minDeviation: -Infinity }, // zero score
  ] as const,

  /** Hard cap on the share multiplier (2x maximum). */
  maxMultiplier: 2.0,

  /**
   * Minimum share floor by member rank.
   * A member's effective shares = max(computedShares, floor).
   * Rank strings must match the `position` field returned by the Torn faction members API.
   * Ranks not listed here have no floor (0).
   */
  rankFloors: {
    'Recruit': 1,
    'Squire': 0.75,
    'Knight': 0.5,
    'Commander': 0.25,
    'Leader': 0,
    'Co-leader': 0,
    'Lord Commander': 0,
  } as Record<string, number>,
} as const;

export type TierLabel = typeof WAR_CONFIG.tiers[number]['label'];
