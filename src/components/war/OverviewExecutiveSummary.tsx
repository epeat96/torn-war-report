import type { MemberAttackMetrics, ReportData } from './types';
import { DEFAULT_SCORING_CONFIG, type ScoringConfig } from '../../lib/warConfig';
import { tableControlFocus } from '../../lib/table-accessibility-controls';

const TORN_PROFILE_BASE = 'https://www.torn.com/profiles.php?XID=';

export interface RankedWarScoreSummary {
  ourScore: number;
  opposingScore: number;
  target?: number;
  isLive?: boolean;
}

export interface OverviewExecutiveSummaryProps {
  report: ReportData;
  scoringConfig?: ScoringConfig;
  rankedWarScore?: RankedWarScoreSummary | null;
}

export interface ExecutiveTopPerformer {
  attackerId: number;
  member: string;
  validScore: number;
  warHits: number;
  totalRespect: number;
}

export interface ExecutiveOutsideHitter {
  attackerId: number;
  member: string;
  otherOutsideHits: number;
  warHits: number;
}

export interface ExecutiveZeroHitMember {
  attackerId: number;
  member: string;
  validScore: number;
  otherOutsideHits: number;
}

export interface ExecutiveOverviewSummary {
  totalMembers: number;
  activeMembers: number;
  zeroWarHitMembers: ExecutiveZeroHitMember[];
  totalValidScore: number;
  meanValidScore: number;
  totalRespect: number;
  hasRespectData: boolean;
  warRespect: number;
  chainBonusRespect: number;
  totalOtherOutsideHits: number;
  outsideHitters: ExecutiveOutsideHitter[];
  topPerformers: ExecutiveTopPerformer[];
}

export interface ScoringFormulaEntry {
  key: string;
  label: string;
  weight: number;
  text: string;
}

function safeNonNegative(value: number | undefined | null): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Resolves a member's winning war hits cleanly across current and older saved reports.
 */
export function resolveMemberWarHits(member: MemberAttackMetrics): number {
  if (typeof member.warWins === 'number' && Number.isFinite(member.warWins)) {
    return Math.max(0, member.warWins);
  }
  const losses = safeNonNegative(member.warLosses ?? member.lostWarAttacks);
  return Math.max(0, safeNonNegative(member.inside) - losses);
}

/**
 * Resolves non-chain outside hits ("Other outside hits") for waste detection.
 */
export function resolveMemberOtherOutsideHits(member: MemberAttackMetrics): number {
  const invalidOutside = safeNonNegative(member.invalidOutside);
  const nonChainWins = safeNonNegative(member.outsideNonChainWins);
  return Math.max(invalidOutside, nonChainWins);
}

/**
 * Resolves a member's total respect earned from war, chain bonus, and outside hits.
 */
export function resolveMemberRespect(member: MemberAttackMetrics): number {
  const war = safeNonNegative(member.warRespect);
  const chain = safeNonNegative(member.chainBonusRespect);
  const outside = safeNonNegative(member.outsideRespect);
  const sum = war + chain + outside;
  return Math.max(safeNonNegative(member.totalRespect), sum);
}

function formatWeightNumber(weight: number): string {
  const safe = Number.isFinite(weight) ? weight : 0;
  const rounded = Math.round(safe * 100) / 100;
  if (rounded === 0) return '0';
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded}`;
}

export function formatScoringFormulaItems(
  scoringConfig: ScoringConfig = DEFAULT_SCORING_CONFIG,
): ScoringFormulaEntry[] {
  const w = scoringConfig.weights;
  const items: Array<{ key: string; label: string; weight: number }> = [
    { key: 'warWin', label: 'War Win', weight: w.warWin },
    { key: 'verifiedAssist', label: 'Verified Assist', weight: w.verifiedAssist },
    { key: 'unverifiedAssist', label: 'Unverified Assist', weight: w.unverifiedAssist },
    { key: 'warLoss', label: 'War Loss', weight: w.warLoss },
    { key: 'validOutside', label: 'Chain Outside Hit', weight: w.validOutside },
    { key: 'defensiveHosp', label: 'Friendly Hosp', weight: w.defensiveHosp },
    { key: 'defensiveRevive', label: 'Our Faction Revive', weight: w.defensiveRevive },
    { key: 'offensiveRevive', label: 'Offensive Revive', weight: w.offensiveRevive },
  ];

  return items.map(item => ({
    ...item,
    text: `${item.label} = ${formatWeightNumber(item.weight)}`,
  }));
}

export function summarizeExecutiveOverview(report: ReportData): ExecutiveOverviewSummary {
  const members = report.attacks?.members ?? [];
  let activeMembers = 0;
  let totalValidScore = 0;
  let memberRespectTotal = 0;
  let memberWarRespect = 0;
  let memberChainBonusRespect = 0;
  let hasMemberRespectField = false;
  let totalOtherOutsideHits = 0;

  const zeroWarHitMembers: ExecutiveZeroHitMember[] = [];
  const outsideHitters: ExecutiveOutsideHitter[] = [];

  for (const m of members) {
    const score = Number.isFinite(m.validScore) ? m.validScore : 0;
    totalValidScore += score;
    if (score > 0) {
      activeMembers += 1;
    }

    const warHits = resolveMemberWarHits(m);
    const otherOutside = resolveMemberOtherOutsideHits(m);
    totalOtherOutsideHits += otherOutside;

    if (
      m.totalRespect !== undefined ||
      m.warRespect !== undefined ||
      m.chainBonusRespect !== undefined ||
      m.outsideRespect !== undefined
    ) {
      hasMemberRespectField = true;
    }
    memberRespectTotal += resolveMemberRespect(m);
    memberWarRespect += safeNonNegative(m.warRespect);
    memberChainBonusRespect += safeNonNegative(m.chainBonusRespect);

    if (warHits === 0) {
      zeroWarHitMembers.push({
        attackerId: m.attackerId,
        member: m.member,
        validScore: score,
        otherOutsideHits: otherOutside,
      });
    }

    if (otherOutside > 0) {
      outsideHitters.push({
        attackerId: m.attackerId,
        member: m.member,
        otherOutsideHits: otherOutside,
        warHits,
      });
    }
  }

  zeroWarHitMembers.sort((a, b) => {
    if (b.otherOutsideHits !== a.otherOutsideHits) return b.otherOutsideHits - a.otherOutsideHits;
    return a.member.localeCompare(b.member);
  });

  outsideHitters.sort((a, b) => {
    if (b.otherOutsideHits !== a.otherOutsideHits) return b.otherOutsideHits - a.otherOutsideHits;
    if (a.warHits !== b.warHits) return a.warHits - b.warHits;
    return a.member.localeCompare(b.member);
  });

  const topPerformers: ExecutiveTopPerformer[] = members
    .map(m => ({
      attackerId: m.attackerId,
      member: m.member,
      validScore: Number.isFinite(m.validScore) ? m.validScore : 0,
      warHits: resolveMemberWarHits(m),
      totalRespect: resolveMemberRespect(m),
    }))
    .filter(m => m.validScore > 0 || m.totalRespect > 0)
    .sort((a, b) => {
      if (b.validScore !== a.validScore) return b.validScore - a.validScore;
      if (b.totalRespect !== a.totalRespect) return b.totalRespect - a.totalRespect;
      if (b.warHits !== a.warHits) return b.warHits - a.warHits;
      return a.member.localeCompare(b.member);
    })
    .slice(0, 3);

  const reportRespect = safeNonNegative(report.attacks?.totalRespect);
  const totalRespect = Math.max(reportRespect, memberRespectTotal);
  const warRespect = Math.max(safeNonNegative(report.attacks?.warRespect), memberWarRespect);
  const chainBonusRespect = Math.max(
    safeNonNegative(report.attacks?.chainBonusRespect),
    memberChainBonusRespect,
  );
  const hasRespectData =
    hasMemberRespectField || report.attacks?.totalRespect !== undefined || totalRespect > 0;

  const meanValidScore = Number.isFinite(report.meta?.factionMeanValidScore)
    ? report.meta.factionMeanValidScore
    : members.length > 0
      ? totalValidScore / members.length
      : 0;

  return {
    totalMembers: members.length,
    activeMembers,
    zeroWarHitMembers,
    totalValidScore: Math.round(totalValidScore * 10) / 10,
    meanValidScore,
    totalRespect: Math.round(totalRespect * 100) / 100,
    hasRespectData,
    warRespect: Math.round(warRespect * 100) / 100,
    chainBonusRespect: Math.round(chainBonusRespect * 100) / 100,
    totalOtherOutsideHits,
    outsideHitters,
    topPerformers,
  };
}

function formatRespectNumber(value: number): string {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatPoints(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return rounded.toLocaleString('en-US', {
    minimumFractionDigits: Number.isInteger(rounded) ? 0 : 1,
    maximumFractionDigits: 1,
  });
}

function MemberProfileLink({ memberId, name }: { memberId: number; name: string }) {
  if (!Number.isFinite(memberId) || memberId <= 0) {
    return <span className="font-semibold text-base-content">{name}</span>;
  }
  return (
    <a
      href={`${TORN_PROFILE_BASE}${memberId}`}
      target="_blank"
      rel="noopener noreferrer"
      className={`font-semibold text-base-content hover:text-primary underline-offset-2 hover:underline ${tableControlFocus}`}
    >
      {name}
    </a>
  );
}

const ZERO_HIT_PREVIEW_LIMIT = 6;
const OUTSIDE_HITTER_PREVIEW_LIMIT = 5;

export function OverviewExecutiveSummary({
  report,
  scoringConfig = DEFAULT_SCORING_CONFIG,
  rankedWarScore = null,
}: OverviewExecutiveSummaryProps) {
  const summary = summarizeExecutiveOverview(report);
  const formulaItems = formatScoringFormulaItems(scoringConfig);
  const hasRankedScore =
    rankedWarScore !== null &&
    (rankedWarScore.ourScore > 0 || rankedWarScore.opposingScore > 0);

  const visibleZeroHit = summary.zeroWarHitMembers.slice(0, ZERO_HIT_PREVIEW_LIMIT);
  const hiddenZeroHit = summary.zeroWarHitMembers.slice(ZERO_HIT_PREVIEW_LIMIT);
  const visibleOutsideHitters = summary.outsideHitters.slice(0, OUTSIDE_HITTER_PREVIEW_LIMIT);
  const hiddenOutsideHitters = summary.outsideHitters.slice(OUTSIDE_HITTER_PREVIEW_LIMIT);

  return (
    <div className="space-y-5" aria-label="War executive summary">
      {/* Headline Numbers Strip */}
      <dl
        aria-label="War headline numbers"
        className="news-ledger-strip w-full"
      >
        <div className="news-ledger-cell space-y-1">
          <dt className="news-byline">
            {hasRankedScore
              ? rankedWarScore!.isLive
                ? 'Current War Score'
                : 'Final War Score'
              : 'Total Valid Score'}
          </dt>
          <dd className="text-2xl sm:text-3xl font-bold text-base-content ledger-num">
            {hasRankedScore
              ? `${rankedWarScore!.ourScore.toLocaleString('en-US')} – ${rankedWarScore!.opposingScore.toLocaleString('en-US')}`
              : `${formatPoints(summary.totalValidScore)} pts`}
          </dd>
          <dd className="text-xs theme-text-muted ledger-num">
            {hasRankedScore
              ? `Valid score: ${formatPoints(summary.totalValidScore)} pts · Avg ${summary.meanValidScore.toFixed(1)}`
              : `Average ${summary.meanValidScore.toFixed(1)} pts per member`}
          </dd>
        </div>

        <div className="news-ledger-cell space-y-1">
          <dt className="news-byline">Total Respect Earned</dt>
          <dd className="text-2xl sm:text-3xl font-bold text-base-content ledger-num">
            {summary.hasRespectData ? formatRespectNumber(summary.totalRespect) : '—'}
          </dd>
          <dd className="text-xs theme-text-muted ledger-num">
            {summary.hasRespectData
              ? summary.warRespect > 0 || summary.chainBonusRespect > 0
                ? `${formatRespectNumber(summary.warRespect)} war · ${formatRespectNumber(summary.chainBonusRespect)} chain`
                : 'Across all recorded hits'
              : 'Not recorded in older backup'}
          </dd>
        </div>

        <div className="news-ledger-cell space-y-1">
          <dt className="news-byline">Active Members</dt>
          <dd className="text-2xl sm:text-3xl font-bold text-base-content ledger-num">
            {summary.activeMembers.toLocaleString('en-US')} / {summary.totalMembers.toLocaleString('en-US')}
          </dd>
          <dd className="text-xs theme-text-muted ledger-num">
            {summary.activeMembers.toLocaleString('en-US')} active ·{' '}
            <span className={summary.zeroWarHitMembers.length > 0 ? 'text-warning font-semibold' : ''}>
              {summary.zeroWarHitMembers.length.toLocaleString('en-US')} with 0 war hits
            </span>
          </dd>
        </div>

        <div className="news-ledger-cell space-y-1">
          <dt className="news-byline">Other Outside Hits</dt>
          <dd
            className={`text-2xl sm:text-3xl font-bold ledger-num ${
              summary.totalOtherOutsideHits > 0 ? 'text-warning' : 'text-success'
            }`}
          >
            {summary.totalOtherOutsideHits.toLocaleString('en-US')}
          </dd>
          <dd className="text-xs theme-text-muted ledger-num">
            {summary.totalOtherOutsideHits > 0
              ? `${summary.outsideHitters.length} ${summary.outsideHitters.length === 1 ? 'member' : 'members'} with non-chain hits`
              : 'Clean — 0 non-chain hits'}
          </dd>
        </div>
      </dl>

      {/* Top Performers & Needs Attention Callout */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Top Performers */}
        <section
          aria-labelledby="overview-top-performers-heading"
          className="news-clipping space-y-3"
        >
          <div className="flex items-baseline justify-between gap-2 border-b border-[var(--theme-separator)] pb-2">
            <h2
              id="overview-top-performers-heading"
              className="text-base font-bold text-base-content"
            >
              Top Performers
            </h2>
            <span className="news-byline">Top 3 by score</span>
          </div>

          {summary.topPerformers.length === 0 ? (
            <p className="text-sm theme-text-muted">No scoring hits recorded yet.</p>
          ) : (
            <ol className="space-y-2">
              {summary.topPerformers.map((performer, index) => (
                <li
                  key={performer.attackerId}
                  className="flex flex-wrap items-baseline justify-between gap-2 py-1 border-b border-[var(--theme-separator)] last:border-b-0"
                >
                  <div className="flex items-baseline gap-2 min-w-0">
                    <span className="ledger-num text-xs font-bold text-primary shrink-0">
                      #{index + 1}
                    </span>
                    <MemberProfileLink memberId={performer.attackerId} name={performer.member} />
                  </div>
                  <div className="flex flex-wrap items-baseline gap-2 text-xs ledger-num">
                    <span className="font-bold text-base-content">
                      {formatPoints(performer.validScore)} pts
                    </span>
                    <span className="theme-text-muted">
                      {performer.warHits} {performer.warHits === 1 ? 'war hit' : 'war hits'}
                    </span>
                    {performer.totalRespect > 0 && (
                      <span className="theme-text-muted">
                        · {formatRespectNumber(performer.totalRespect)} respect
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>

        {/* Needs Attention */}
        <section
          aria-labelledby="overview-needs-attention-heading"
          className="news-clipping space-y-3"
        >
          <div className="flex items-baseline justify-between gap-2 border-b border-[var(--theme-separator)] pb-2">
            <h2
              id="overview-needs-attention-heading"
              className="text-base font-bold text-base-content"
            >
              Needs Attention
            </h2>
            <span className="news-byline">0-hit roster &amp; outside waste</span>
          </div>

          {/* (a) 0 War Hits */}
          <div className="space-y-1.5">
            <p className="text-sm font-semibold text-base-content">
              {summary.zeroWarHitMembers.length > 0 ? (
                <>
                  <span className="text-warning ledger-num">
                    {summary.zeroWarHitMembers.length} of {summary.totalMembers}
                  </span>{' '}
                  {summary.totalMembers === 1 ? 'member' : 'members'} had 0 war hits
                </>
              ) : (
                <span className="text-success">
                  All {summary.totalMembers} {summary.totalMembers === 1 ? 'member' : 'members'} landed at least 1 war hit
                </span>
              )}
            </p>

            {visibleZeroHit.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {visibleZeroHit.map(m => (
                  <span
                    key={m.attackerId}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-xs border border-[var(--theme-separator)] bg-base-100"
                  >
                    <MemberProfileLink memberId={m.attackerId} name={m.member} />
                    {m.otherOutsideHits > 0 && (
                      <span className="text-warning ledger-num">
                        ({m.otherOutsideHits} outside)
                      </span>
                    )}
                  </span>
                ))}
              </div>
            )}

            {hiddenZeroHit.length > 0 && (
              <details className="pt-1">
                <summary className={`cursor-pointer text-xs font-medium text-primary py-1 ${tableControlFocus}`}>
                  Show all {summary.zeroWarHitMembers.length} members with 0 war hits (+{hiddenZeroHit.length} more)
                </summary>
                <div className="flex flex-wrap gap-1.5 pt-1.5">
                  {hiddenZeroHit.map(m => (
                    <span
                      key={m.attackerId}
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-xs border border-[var(--theme-separator)] bg-base-100"
                    >
                      <MemberProfileLink memberId={m.attackerId} name={m.member} />
                      {m.otherOutsideHits > 0 && (
                        <span className="text-warning ledger-num">
                          ({m.otherOutsideHits} outside)
                        </span>
                      )}
                    </span>
                  ))}
                </div>
              </details>
            )}
          </div>

          {/* (b) Top Other Outside Hitters */}
          <div className="pt-2 border-t border-[var(--theme-separator)] space-y-1.5">
            <p className="text-sm font-semibold text-base-content">
              Other Outside Hitters{' '}
              <span className="text-xs font-normal theme-text-muted">(non-chain hits)</span>
            </p>

            {visibleOutsideHitters.length === 0 ? (
              <p className="text-xs text-success">No non-chain outside hits recorded.</p>
            ) : (
              <>
                <ul className="space-y-1">
                  {visibleOutsideHitters.map(hitter => (
                    <li
                      key={hitter.attackerId}
                      className="flex flex-wrap items-baseline justify-between gap-2 text-xs"
                    >
                      <MemberProfileLink memberId={hitter.attackerId} name={hitter.member} />
                      <span className="ledger-num theme-text-muted">
                        <strong className="text-warning">
                          {hitter.otherOutsideHits} {hitter.otherOutsideHits === 1 ? 'outside hit' : 'outside hits'}
                        </strong>{' '}
                        · {hitter.warHits} {hitter.warHits === 1 ? 'war hit' : 'war hits'}
                      </span>
                    </li>
                  ))}
                </ul>

                {hiddenOutsideHitters.length > 0 && (
                  <details className="pt-1">
                    <summary className={`cursor-pointer text-xs font-medium text-primary py-1 ${tableControlFocus}`}>
                      Show all {summary.outsideHitters.length} outside hitters (+{hiddenOutsideHitters.length} more)
                    </summary>
                    <ul className="space-y-1 pt-1.5">
                      {hiddenOutsideHitters.map(hitter => (
                        <li
                          key={hitter.attackerId}
                          className="flex flex-wrap items-baseline justify-between gap-2 text-xs"
                        >
                          <MemberProfileLink memberId={hitter.attackerId} name={hitter.member} />
                          <span className="ledger-num theme-text-muted">
                            <strong className="text-warning">
                              {hitter.otherOutsideHits} {hitter.otherOutsideHits === 1 ? 'outside hit' : 'outside hits'}
                            </strong>{' '}
                            · {hitter.warHits} {hitter.warHits === 1 ? 'war hit' : 'war hits'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </>
            )}
          </div>
        </section>
      </div>

      {/* Inline "How scores work" active point formula */}
      <div
        role="note"
        aria-label="How scores work"
        className="border border-[var(--theme-separator)] bg-base-100 p-3.5 space-y-2.5"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-bold text-base-content">How scores work</h3>
          <span className="text-xs theme-text-muted">
            Current point formula (editable in Payouts)
          </span>
        </div>

        <ul className="flex flex-wrap gap-1.5" aria-label="Active point values">
          {formulaItems.map(item => (
            <li
              key={item.key}
              className={`px-2 py-0.5 text-xs ledger-num border ${
                item.weight !== 0
                  ? 'border-[var(--theme-border)] bg-base-200/70 font-medium text-base-content'
                  : 'border-[var(--theme-separator)] theme-text-muted'
              }`}
            >
              {item.text}
            </li>
          ))}
        </ul>

        <p className="text-xs theme-text-muted leading-relaxed">
          Average score includes every faction member in the report, even those with 0 points.
          Other outside hits (not in a war chain) earn 0 points. Hospitalized teammates counts hits
          on our own members, and revive counts include successful revives only.
        </p>
      </div>
    </div>
  );
}
