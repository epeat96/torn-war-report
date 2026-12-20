import type { MemberAttackMetrics, ReportData } from '../../src/components/war/types';

export function member(overrides: Partial<MemberAttackMetrics> = {}): MemberAttackMetrics {
  return {
    attackerId: 1, member: 'Kaladin', rank: 'Knight', total: 0, totalValid: 0,
    totalInvalid: 0, inside: 0, validOutside: 0, invalidOutside: 0,
    defensiveHosps: 0, defensiveRevives: 0, offensiveRevives: 0, validScore: 0,
    shareTier: '1.0x', deviationPct: 0, effectiveShares: 1, losses: 0, ...overrides,
  };
}

export function report(): ReportData {
  return {
    meta: { ourFactionId: 42, opposingFactionName: 'Kholin #50%', factionMeanValidScore: 7,
      totalDefensiveHosps: 1, totalDefensiveRevives: 0, totalOffensiveRevives: 0 },
    attacks: { total: 2, totalValid: 2, totalInvalid: 0, inside: 2, validOutside: 0,
      invalidOutside: 0, uniqueAttackers: 1, raw: [], members: [member({
        member: 'Shallán, "Storm"\r\n#50%', rank: '=1+1', inside: 2, defensiveHosps: 1,
        validScore: 3, deviationPct: -57.1,
      })] },
    revives: { total: 1, successful: 1, failed: 0, uniqueRevivers: 1, raw: [],
      members: [{ reviverId: 1, member: '@SUM(1,2)', total: 1, successful: 1,
        offensive: 1, defensive: 0, failed: 0, avgChancePct: 87.5 }] },
  };
}
