/**
 * Deterministic evaluators for the 8 per-war achievement cards (#26).
 *
 * Zero React/DOM dependencies. Always returns all 8 cards in canonical order,
 * with clean empty-state objects when no member qualifies.
 */

import type { PayoutCalculationResult, PayoutMemberMetrics } from './payout-engine';
import { formatCleanDecimal, formatDollarAmount } from './payout-rules';

export type WarAchievementId =
  | 'the-respected'
  | 'the-warmonger'
  | 'the-vigilante'
  | 'the-wingman'
  | 'the-hospitalizer'
  | 'the-mugger'
  | 'the-glass-cannon'
  | 'the-treasurer';

export interface AchievementMemberInput extends Pick<
  PayoutMemberMetrics,
  | 'memberId'
  | 'memberName'
  | 'warHits'
  | 'respect'
  | 'outsideHits'
  | 'verifiedAssists'
  | 'unverifiedAssists'
  | 'warLosses'
  | 'mugs'
  | 'hospitalizations'
  | 'lossesTaken'
  | 'excluded'
> {
  /** Final payout in whole dollars (used for `the-treasurer`). */
  finalPayout?: number;
}

export interface AchievementWinner {
  memberId: number;
  memberName: string;
}

export interface WarAchievementCard {
  id: WarAchievementId;
  title: string;
  subtitle: string;
  metricLabel: string;
  awarded: boolean;
  winner: AchievementWinner | null;
  /** All members tied for the exact top score (including `winner`), sorted deterministically. */
  tiedWinners: AchievementWinner[];
  /** Numeric winning metric value (`null` when not awarded). */
  value: number | null;
  /** Human-readable formatted score (`null` when not awarded). */
  formattedValue: string | null;
  /** Additional context (e.g. `"25 hits / 2 losses"` for The Glass Cannon). */
  detail: string | null;
  /** Clean empty-state copy displayed when no member qualifies. */
  emptyStateText: string;
}

export interface EvaluateAchievementsOptions {
  /** Include excluded members in achievement eligibility (defaults to `false`). */
  includeExcluded?: boolean;
}

export const WAR_ACHIEVEMENT_ORDER: readonly WarAchievementId[] = [
  'the-respected',
  'the-warmonger',
  'the-vigilante',
  'the-wingman',
  'the-hospitalizer',
  'the-mugger',
  'the-glass-cannon',
  'the-treasurer',
] as const;

function pluralize(count: number, singular: string, plural: string): string {
  const formatted = formatCleanDecimal(count);
  const absFormatted = Number(formatted);
  return `${formatWithCommas(formatted)} ${absFormatted === 1 ? singular : plural}`;
}

function formatWithCommas(cleanDecimal: string): string {
  const negative = cleanDecimal.startsWith('-');
  const unsigned = negative ? cleanDecimal.slice(1) : cleanDecimal;
  const [intPart, fracPart] = unsigned.split('.');
  const withCommas = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const body = fracPart ? `${withCommas}.${fracPart}` : withCommas;
  return negative ? `-${body}` : body;
}

function cleanNumber(value: number): number {
  if (!Number.isFinite(value) || value === 0) return 0;
  return Number(formatCleanDecimal(value, 6));
}

interface CandidateScore {
  member: AchievementMemberInput;
  primary: number;
  /** Higher wins tie-breaker before memberId ascending. */
  secondary?: number;
  /** Higher wins second tie-breaker before memberId ascending. */
  tertiary?: number;
  /** True when two candidates share an exact tie on the achievement criterion. */
  tieKey: string;
  formattedValue: string;
  detail?: string;
}

function pickBestCandidate(
  candidates: CandidateScore[],
): {
  best: CandidateScore | null;
  tiedWinners: AchievementWinner[];
} {
  if (candidates.length === 0) {
    return { best: null, tiedWinners: [] };
  }

  const sorted = [...candidates].sort((a, b) => {
    if (b.primary !== a.primary) return b.primary - a.primary;
    const secDiff = (b.secondary ?? 0) - (a.secondary ?? 0);
    if (secDiff !== 0) return secDiff;
    const terDiff = (b.tertiary ?? 0) - (a.tertiary ?? 0);
    if (terDiff !== 0) return terDiff;
    return a.member.memberId - b.member.memberId;
  });

  const best = sorted[0];
  const tiedWinners = sorted
    .filter((c) => c.tieKey === best.tieKey)
    .map((c) => ({ memberId: c.member.memberId, memberName: c.member.memberName }));

  return { best, tiedWinners };
}

function makeCard(
  meta: {
    id: WarAchievementId;
    title: string;
    subtitle: string;
    metricLabel: string;
    emptyStateText: string;
  },
  candidates: CandidateScore[],
): WarAchievementCard {
  const { best, tiedWinners } = pickBestCandidate(candidates);
  if (!best) {
    return {
      ...meta,
      awarded: false,
      winner: null,
      tiedWinners: [],
      value: null,
      formattedValue: null,
      detail: null,
    };
  }

  return {
    ...meta,
    awarded: true,
    winner: { memberId: best.member.memberId, memberName: best.member.memberName },
    tiedWinners,
    value: cleanNumber(best.primary),
    formattedValue: best.formattedValue,
    detail: best.detail ?? null,
  };
}

/**
 * Evaluate all 8 per-war achievements from a list of member metrics and final payouts.
 */
export function evaluateWarAchievements(
  members: readonly AchievementMemberInput[],
  options?: EvaluateAchievementsOptions,
): WarAchievementCard[] {
  const includeExcluded = options?.includeExcluded === true;
  const eligible = members.filter((m) => includeExcluded || m.excluded !== true);

  // 1. The Respected — highest respect (> 0)
  const respectedCandidates: CandidateScore[] = eligible
    .filter((m) => Number.isFinite(m.respect) && m.respect > 0)
    .map((m) => {
      const value = cleanNumber(m.respect);
      return {
        member: m,
        primary: value,
        secondary: m.warHits,
        tieKey: formatCleanDecimal(value),
        formattedValue: `${formatWithCommas(formatCleanDecimal(value, 2))} respect`,
      };
    });

  // 2. The Warmonger — most war hits (> 0)
  const warmongerCandidates: CandidateScore[] = eligible
    .filter((m) => Number.isFinite(m.warHits) && m.warHits > 0)
    .map((m) => {
      const value = cleanNumber(m.warHits);
      return {
        member: m,
        primary: value,
        secondary: m.respect,
        tieKey: formatCleanDecimal(value),
        formattedValue: pluralize(value, 'war hit', 'war hits'),
      };
    });

  // 3. The Vigilante — most outside hits (> 0)
  const vigilanteCandidates: CandidateScore[] = eligible
    .filter((m) => Number.isFinite(m.outsideHits) && m.outsideHits > 0)
    .map((m) => {
      const value = cleanNumber(m.outsideHits);
      return {
        member: m,
        primary: value,
        secondary: m.respect,
        tieKey: formatCleanDecimal(value),
        formattedValue: pluralize(value, 'outside hit', 'outside hits'),
      };
    });

  // 4. The Wingman — most assists (verified + unverified > 0)
  const wingmanCandidates: CandidateScore[] = eligible
    .map((m) => ({
      member: m,
      totalAssists: cleanNumber(m.verifiedAssists + m.unverifiedAssists),
    }))
    .filter((x) => x.totalAssists > 0)
    .map(({ member: m, totalAssists }) => ({
      member: m,
      primary: totalAssists,
      secondary: m.verifiedAssists,
      tertiary: m.respect,
      tieKey: formatCleanDecimal(totalAssists),
      formattedValue: pluralize(totalAssists, 'assist', 'assists'),
      detail: `${formatCleanDecimal(m.verifiedAssists)} verified, ${formatCleanDecimal(m.unverifiedAssists)} unverified`,
    }));

  // 5. The Hospitalizer — most hospitalizations (> 0)
  const hospitalizerCandidates: CandidateScore[] = eligible
    .filter((m) => Number.isFinite(m.hospitalizations) && m.hospitalizations > 0)
    .map((m) => {
      const value = cleanNumber(m.hospitalizations);
      return {
        member: m,
        primary: value,
        secondary: m.warHits,
        tieKey: formatCleanDecimal(value),
        formattedValue: pluralize(value, 'hospitalization', 'hospitalizations'),
      };
    });

  // 6. The Mugger — most successful mugs (> 0)
  const muggerCandidates: CandidateScore[] = eligible
    .filter((m) => Number.isFinite(m.mugs) && m.mugs > 0)
    .map((m) => {
      const value = cleanNumber(m.mugs);
      return {
        member: m,
        primary: value,
        secondary: m.warHits,
        tieKey: formatCleanDecimal(value),
        formattedValue: pluralize(value, 'mug', 'mugs'),
      };
    });

  // 7. The Glass Cannon — highest war hits to outgoing attack losses ratio
  //    (uses outgoing `warLosses` only — never mixes incoming defensive hits taken `lossesTaken`).
  //    0 attack losses is handled sensibly: effective ratio = warHits / max(1, attackLosses),
  //    with undefeated 0-loss attackers breaking ties ahead of 1-loss attackers with the same ratio.
  const glassCannonCandidates: CandidateScore[] = eligible
    .filter((m) => Number.isFinite(m.warHits) && m.warHits > 0)
    .map((m) => {
      const attackLosses = Math.max(0, Number.isFinite(m.warLosses) ? m.warLosses : 0);
      const effectiveRatio = m.warHits / Math.max(1, attackLosses);
      const ratioClean = cleanNumber(effectiveRatio);
      const undefeatedFlag = attackLosses === 0 ? 1 : 0;
      const ratioText =
        attackLosses === 0
          ? `${formatCleanDecimal(m.warHits)}:0`
          : `${formatCleanDecimal(ratioClean, 2)}:1`;

      return {
        member: m,
        primary: ratioClean,
        secondary: undefeatedFlag,
        tertiary: m.warHits,
        // Undefeated (0 attack losses) and 1-loss with same ratio are NOT a tie — undefeated wins cleanly
        tieKey: `${formatCleanDecimal(ratioClean, 6)}|${undefeatedFlag}`,
        formattedValue: ratioText,
        detail: `${pluralize(m.warHits, 'war hit', 'war hits')} / ${pluralize(attackLosses, 'attack loss', 'attack losses')}`,
      };
    });

  // 8. The Treasurer — highest $ final payout (> 0)
  const treasurerCandidates: CandidateScore[] = eligible
    .filter((m) => typeof m.finalPayout === 'number' && Number.isFinite(m.finalPayout) && m.finalPayout > 0)
    .map((m) => {
      const payout = cleanNumber(m.finalPayout!);
      return {
        member: m,
        primary: payout,
        secondary: m.respect,
        tieKey: formatCleanDecimal(payout),
        formattedValue: formatDollarAmount(payout),
      };
    });

  return [
    makeCard(
      {
        id: 'the-respected',
        title: 'The Respected',
        subtitle: 'Highest respect earned',
        metricLabel: 'Respect',
        emptyStateText: 'No member earned respect this war.',
      },
      respectedCandidates,
    ),
    makeCard(
      {
        id: 'the-warmonger',
        title: 'The Warmonger',
        subtitle: 'Most war hits landed',
        metricLabel: 'War Hits',
        emptyStateText: 'No member recorded war hits this war.',
      },
      warmongerCandidates,
    ),
    makeCard(
      {
        id: 'the-vigilante',
        title: 'The Vigilante',
        subtitle: 'Most outside hits landed',
        metricLabel: 'Outside Hits',
        emptyStateText: 'No member recorded outside hits this war.',
      },
      vigilanteCandidates,
    ),
    makeCard(
      {
        id: 'the-wingman',
        title: 'The Wingman',
        subtitle: 'Most combat assists',
        metricLabel: 'Assists',
        emptyStateText: 'No member recorded assists this war.',
      },
      wingmanCandidates,
    ),
    makeCard(
      {
        id: 'the-hospitalizer',
        title: 'The Hospitalizer',
        subtitle: 'Most hospitalizations inflicted',
        metricLabel: 'Hospitalizations',
        emptyStateText: 'No member recorded hospitalizations this war.',
      },
      hospitalizerCandidates,
    ),
    makeCard(
      {
        id: 'the-mugger',
        title: 'The Mugger',
        subtitle: 'Most successful mugs',
        metricLabel: 'Mugs',
        emptyStateText: 'No member recorded successful mugs this war.',
      },
      muggerCandidates,
    ),
    makeCard(
      {
        id: 'the-glass-cannon',
        title: 'The Glass Cannon',
        subtitle: 'Highest war hits to attack losses ratio',
        metricLabel: 'Hits / Losses',
        emptyStateText: 'No member landed war hits to compute a hits-to-losses ratio.',
      },
      glassCannonCandidates,
    ),
    makeCard(
      {
        id: 'the-treasurer',
        title: 'The Treasurer',
        subtitle: 'Highest final payout received',
        metricLabel: 'Final Payout',
        emptyStateText: 'No member received a positive payout.',
      },
      treasurerCandidates,
    ),
  ];
}

/**
 * Convenience evaluator that extracts metrics and final payouts directly from
 * a `PayoutCalculationResult`.
 */
export function evaluateWarAchievementsFromPayout(
  result: PayoutCalculationResult,
  options?: EvaluateAchievementsOptions,
): WarAchievementCard[] {
  const inputs: AchievementMemberInput[] = result.members.map((row) => ({
    ...row.metrics,
    excluded: row.excluded,
    finalPayout: row.finalPayout,
  }));
  return evaluateWarAchievements(inputs, options);
}
