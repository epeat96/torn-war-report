import type { MemberAttackMetrics } from '../components/war/types';
import { DEFAULT_SCORING_CONFIG, type ScoringConfig } from './warConfig';

export function scoreContributions(
  member: Partial<MemberAttackMetrics>,
  config: ScoringConfig = DEFAULT_SCORING_CONFIG,
) {
  const weights = config.weights;
  const hasWarBreakdown =
    member.warWins !== undefined ||
    member.verifiedAssists !== undefined ||
    member.unverifiedAssists !== undefined ||
    member.warLosses !== undefined;

  const inside = hasWarBreakdown
    ? (member.warWins ?? 0) * weights.warWin +
      (member.verifiedAssists ?? 0) * weights.verifiedAssist +
      (member.unverifiedAssists ?? 0) * weights.unverifiedAssist +
      (member.warLosses ?? 0) * weights.warLoss
    : (member.inside ?? 0) * weights.warWin;

  return {
    inside,
    validOutside: (member.validOutside ?? 0) * weights.validOutside,
    defensiveRevives: (member.defensiveRevives ?? 0) * weights.defensiveRevive,
    offensiveRevives: (member.offensiveRevives ?? 0) * weights.offensiveRevive,
    defensiveHosps: (member.defensiveHosps ?? 0) * weights.defensiveHosp,
  };
}

export function scoreDeviation(
  member: MemberAttackMetrics,
  mean: number,
  config: ScoringConfig = DEFAULT_SCORING_CONFIG,
) {
  const contributions = scoreContributions(member, config);
  const configuredScore = Object.values(contributions).reduce((sum, points) => sum + points, 0);
  // Historical reports may predate the current weights. Show their difference
  // explicitly rather than silently changing the saved score or its mean.
  const reportedScoreAdjustment = member.validScore - configuredScore;
  const factor = member.validScore > 0 ? 1 - mean / member.validScore : 1;
  return {
    contributions,
    reportedScoreAdjustment,
    deviationPoints: member.validScore - mean,
    deviationPct: mean > 0 ? Math.round((member.validScore - mean) / mean * 1000) / 10 : 0,
    segments: {
      inside: contributions.inside * factor,
      validOutside: contributions.validOutside * factor,
      defensiveRevives: contributions.defensiveRevives * factor,
      offensiveRevives: contributions.offensiveRevives * factor,
      defensiveHosps: contributions.defensiveHosps * factor,
      reportedScoreAdjustment: reportedScoreAdjustment * factor,
      // Zero scores have no contribution proportions to allocate the mean to.
      meanReference: member.validScore > 0 ? 0 : -mean,
    },
  };
}
