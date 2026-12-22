import type {
  MemberAttackMetrics,
  MemberReviveMetrics,
  ReportMeta,
} from '../components/war/types';

export type ActivityBarTone =
  | 'primary'
  | 'secondary'
  | 'accent'
  | 'info'
  | 'copper'
  | 'success'
  | 'warning'
  | 'error';

export interface FactionActivityItem {
  key: string;
  label: string;
  shortLabel: string;
  group: 'war' | 'outside' | 'revives' | 'defense';
  count: number;
  tone: ActivityBarTone;
  description: string;
}

export interface WarCombatChartRow {
  attackerId: number;
  member: string;
  warWins: number;
  verifiedAssists: number;
  unverifiedAssists: number;
  totalAssists: number;
  warLosses: number;
  totalWarAttempts: number;
  winRatePct: number;
}

export interface OutsideAuditChartRow {
  attackerId: number;
  member: string;
  validOutside: number;
  otherOutsideHits: number;
  outsideLosses: number;
  outsideAssists: number;
  totalOutside: number;
  estimatedEnergy: number;
  estimatedXanax: number;
}

export interface LossesChartRow {
  attackerId: number;
  member: string;
  enemyHitsTaken: number;
  outgoingWarLosses: number;
  outsideLosses: number;
  totalWarImpact: number;
}

export interface AssistsChartRow {
  attackerId: number;
  member: string;
  verifiedAssists: number;
  unverifiedAssists: number;
  outsideAssists: number;
  totalAssists: number;
}

export interface RevivesChartRow {
  memberId: number;
  member: string;
  defensiveRevives: number;
  offensiveRevives: number;
  outsideRevives: number;
  failedRevives: number;
  successfulRevives: number;
  totalRevives: number;
  avgChancePct: number | null;
}

export interface RespectChartRow {
  attackerId: number;
  member: string;
  warRespect: number;
  chainBonusRespect: number;
  outsideRespect: number;
  totalRespect: number;
}

export interface TacticalChartRow {
  attackerId: number;
  member: string;
  hospitalizations: number;
  defensiveHosps: number;
  retaliationHits: number;
  groupAttacks: number;
  overseasAttacks: number;
  mugs: number;
  stalemates: number;
  totalTactical: number;
}

export interface FairFightChartRow {
  attackerId: number;
  member: string;
  avgFairFight: number;
  warWins: number;
  warAttempts: number;
  totalValid: number;
}

export interface ChartRowFilterOptions {
  /** When true, includes 0-hit roster members so leaders can view the entire faction. */
  includeZeroHitMembers?: boolean;
}

/**
 * Computes a left Y-axis width large enough for long Torn usernames (up to 16+ chars)
 * without clipping on horizontal bar charts.
 */
export function computeMemberAxisWidth(names: string[]): number {
  const longest = names.reduce((max, name) => Math.max(max, name.length), 8);
  return Math.min(180, Math.max(112, longest * 8 + 24));
}

function safeNonNegative(value: number | undefined | null): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

function roundToOne(value: number): number {
  return Math.round(value * 10) / 10;
}

function roundToTwo(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Resolves per-member war wins cleanly for both current reports and older saved snapshots
 * that only stored `inside`.
 */
export function resolveWarWins(member: MemberAttackMetrics): number {
  if (typeof member.warWins === 'number' && Number.isFinite(member.warWins)) {
    return Math.max(0, member.warWins);
  }
  return Math.max(0, member.inside);
}

/**
 * Resolves per-member non-chain outside hits cleanly without double-counting outside losses
 * or outside assists.
 */
export function resolveOtherOutsideHits(member: MemberAttackMetrics): number {
  if (typeof member.outsideNonChainWins === 'number' && Number.isFinite(member.outsideNonChainWins)) {
    return Math.max(0, member.outsideNonChainWins);
  }
  const invalidOutside = safeNonNegative(member.invalidOutside);
  const outsideLosses = safeNonNegative(member.outsideLosses);
  const outsideAssists = safeNonNegative(member.outsideAssists);
  return Math.max(0, invalidOutside - outsideLosses - outsideAssists);
}

/**
 * Resolves total outside attempts (valid chain outside + other non-chain outside + outside losses + outside assists).
 */
export function resolveTotalOutsideHits(member: MemberAttackMetrics): number {
  const validOutside = safeNonNegative(member.validOutside);
  const otherOutside = resolveOtherOutsideHits(member);
  const outsideLosses = safeNonNegative(member.outsideLosses);
  const outsideAssists = safeNonNegative(member.outsideAssists);
  return validOutside + otherOutside + outsideLosses + outsideAssists;
}

/**
 * Rank #1 — Faction-Wide War Activity Overview (upright vertical bars).
 * Always includes every core count (including 0-count buckets like Outside Revives)
 * so faction leaders can audit the full picture in a single glance.
 */
export function buildFactionActivitySummary(
  members: MemberAttackMetrics[],
  revives: MemberReviveMetrics[] = [],
  meta?: Partial<ReportMeta>,
): FactionActivityItem[] {
  const warWins = members.reduce((sum, m) => sum + resolveWarWins(m), 0);
  const verifiedAssists = members.reduce((sum, m) => sum + safeNonNegative(m.verifiedAssists), 0);
  const unverifiedAssists = members.reduce((sum, m) => sum + safeNonNegative(m.unverifiedAssists), 0);
  const totalAssists = verifiedAssists + unverifiedAssists;
  const warLosses = members.reduce((sum, m) => sum + safeNonNegative(m.warLosses), 0);
  const enemyHitsTaken = members.reduce((sum, m) => sum + safeNonNegative(m.losses), 0);
  const validOutside = members.reduce((sum, m) => sum + safeNonNegative(m.validOutside), 0);
  const otherOutside = members.reduce((sum, m) => sum + resolveOtherOutsideHits(m), 0);
  const outsideLosses = members.reduce((sum, m) => sum + safeNonNegative(m.outsideLosses), 0);
  const outsideAssists = members.reduce((sum, m) => sum + safeNonNegative(m.outsideAssists), 0);
  const defensiveHosps = members.reduce((sum, m) => sum + safeNonNegative(m.defensiveHosps), 0);

  const memberDefRevives = members.reduce((sum, m) => sum + safeNonNegative(m.defensiveRevives), 0);
  const memberOffRevives = members.reduce((sum, m) => sum + safeNonNegative(m.offensiveRevives), 0);
  const memberOutRevives = members.reduce((sum, m) => sum + safeNonNegative(m.outsideRevives), 0);

  const reviveListDef = revives.reduce((sum, r) => sum + safeNonNegative(r.defensive), 0);
  const reviveListOff = revives.reduce((sum, r) => sum + safeNonNegative(r.offensive), 0);
  const reviveListOut = revives.reduce((sum, r) => sum + safeNonNegative(r.outside), 0);

  const defensiveRevives = Math.max(memberDefRevives, reviveListDef, safeNonNegative(meta?.totalDefensiveRevives));
  const offensiveRevives = Math.max(memberOffRevives, reviveListOff, safeNonNegative(meta?.totalOffensiveRevives));
  const outsideRevives = Math.max(memberOutRevives, reviveListOut, safeNonNegative(meta?.totalOutsideRevives));

  return [
    {
      key: 'warWins',
      label: 'War Target Wins',
      shortLabel: 'War Wins',
      group: 'war',
      count: warWins,
      tone: 'primary',
      description: 'Successful hits landed on the opposing war faction.',
    },
    {
      key: 'assists',
      label: 'War Assists',
      shortLabel: 'Assists',
      group: 'war',
      count: totalAssists,
      tone: 'info',
      description: `War group-hit assists (${verifiedAssists} verified, ${unverifiedAssists} unverified).`,
    },
    {
      key: 'validOutside',
      label: 'Valid Outside (Chain)',
      shortLabel: 'Chain Out',
      group: 'outside',
      count: validOutside,
      tone: 'secondary',
      description: 'Winning outside hits that counted as part of a faction chain.',
    },
    {
      key: 'otherOutside',
      label: 'Other Outside Hits',
      shortLabel: 'Other Out',
      group: 'outside',
      count: otherOutside,
      tone: 'warning',
      description: 'Outside hits not in a valid war chain.',
    },
    {
      key: 'warLosses',
      label: 'War Losses (Outgoing)',
      shortLabel: 'War Loss',
      group: 'war',
      count: warLosses,
      tone: 'copper',
      description: 'Outgoing attacks on war targets that ended in a loss, escape, stalemate, or timeout.',
    },
    {
      key: 'enemyHitsTaken',
      label: 'Enemy Hits Taken',
      shortLabel: 'Hits Taken',
      group: 'defense',
      count: enemyHitsTaken,
      tone: 'error',
      description: 'War hits the opposing faction landed on our members.',
    },
    {
      key: 'outsideLosses',
      label: 'Outside Losses (Xan)',
      shortLabel: 'Out Loss',
      group: 'outside',
      count: outsideLosses,
      tone: 'error',
      description: 'Lost or failed attacks against non-war targets (useful for Xanax energy tracking).',
    },
    ...(outsideAssists > 0
      ? [
          {
            key: 'outsideAssists',
            label: 'Outside Assists',
            shortLabel: 'Out Assist',
            group: 'outside' as const,
            count: outsideAssists,
            tone: 'secondary' as const,
            description: 'Assist attacks landed on non-war targets.',
          },
        ]
      : []),
    {
      key: 'defensiveRevives',
      label: 'Defensive Revives',
      shortLabel: 'Def Rev',
      group: 'revives',
      count: defensiveRevives,
      tone: 'success',
      description: 'Successful revives on our own faction teammates.',
    },
    {
      key: 'offensiveRevives',
      label: 'Offensive Revives',
      shortLabel: 'Off Rev',
      group: 'revives',
      count: offensiveRevives,
      tone: 'info',
      description: 'Successful revives on opposing war faction targets.',
    },
    {
      key: 'outsideRevives',
      label: 'Outside Revives',
      shortLabel: 'Out Rev',
      group: 'revives',
      count: outsideRevives,
      tone: 'warning',
      description: 'Successful revives on outside factions (should usually be 0).',
    },
    {
      key: 'defensiveHosps',
      label: 'Friendly Hosps',
      shortLabel: 'Friend Hosp',
      group: 'defense',
      count: defensiveHosps,
      tone: 'accent',
      description: 'Teammates hospitalized to protect them from enemy war hits.',
    },
  ];
}

/**
 * Rank #2 — War Target Hits, Assists & War Losses by Member.
 */
export function buildWarCombatRows(
  members: MemberAttackMetrics[],
  options?: ChartRowFilterOptions,
): WarCombatChartRow[] {
  const includeZero = options?.includeZeroHitMembers === true;
  return members
    .map(m => {
      const warWins = resolveWarWins(m);
      const verifiedAssists = safeNonNegative(m.verifiedAssists);
      const unverifiedAssists = safeNonNegative(m.unverifiedAssists);
      const totalAssists = verifiedAssists + unverifiedAssists;
      const warLosses = safeNonNegative(m.warLosses);
      const totalWarAttempts = warWins + totalAssists + warLosses;
      const decidedAttacks = warWins + warLosses;
      const winRatePct = decidedAttacks > 0 ? roundToOne((warWins / decidedAttacks) * 100) : 0;

      return {
        attackerId: m.attackerId,
        member: m.member,
        warWins,
        verifiedAssists,
        unverifiedAssists,
        totalAssists,
        warLosses,
        totalWarAttempts,
        winRatePct,
      };
    })
    .filter(row => includeZero || row.totalWarAttempts > 0)
    .sort((a, b) => {
      if (b.warWins !== a.warWins) return b.warWins - a.warWins;
      if (b.totalAssists !== a.totalAssists) return b.totalAssists - a.totalAssists;
      if (b.totalWarAttempts !== a.totalWarAttempts) return b.totalWarAttempts - a.totalWarAttempts;
      return a.member.localeCompare(b.member);
    });
}

/**
 * Rank #4 — Outside Hits & Xanax Energy Audit by Member.
 * Separates valid chain outside hits, non-chain outside hits, and outside losses
 * so leaders can audit chain work and Xanax energy spent outside the war.
 */
export function buildOutsideAuditRows(members: MemberAttackMetrics[]): OutsideAuditChartRow[] {
  return members
    .map(m => {
      const validOutside = safeNonNegative(m.validOutside);
      const otherOutsideHits = resolveOtherOutsideHits(m);
      const outsideLosses = safeNonNegative(m.outsideLosses);
      const outsideAssists = safeNonNegative(m.outsideAssists);
      const totalOutside = validOutside + otherOutsideHits + outsideLosses + outsideAssists;
      const estimatedEnergy = totalOutside * 25;
      const estimatedXanax = roundToOne(totalOutside / 10);

      return {
        attackerId: m.attackerId,
        member: m.member,
        validOutside,
        otherOutsideHits,
        outsideLosses,
        outsideAssists,
        totalOutside,
        estimatedEnergy,
        estimatedXanax,
      };
    })
    .filter(row => row.totalOutside > 0)
    .sort((a, b) => {
      if (b.totalOutside !== a.totalOutside) return b.totalOutside - a.totalOutside;
      if (b.outsideLosses !== a.outsideLosses) return b.outsideLosses - a.outsideLosses;
      return a.member.localeCompare(b.member);
    });
}

/**
 * Rank #5 — Enemy Hits Taken & Outgoing War Losses by Member.
 */
export function buildLossesRows(members: MemberAttackMetrics[]): LossesChartRow[] {
  return members
    .map(m => {
      const enemyHitsTaken = safeNonNegative(m.losses);
      const outgoingWarLosses = safeNonNegative(m.warLosses);
      const outsideLosses = safeNonNegative(m.outsideLosses);
      const totalWarImpact = enemyHitsTaken + outgoingWarLosses;

      return {
        attackerId: m.attackerId,
        member: m.member,
        enemyHitsTaken,
        outgoingWarLosses,
        outsideLosses,
        totalWarImpact,
      };
    })
    .filter(row => row.totalWarImpact > 0 || row.outsideLosses > 0)
    .sort((a, b) => {
      if (b.enemyHitsTaken !== a.enemyHitsTaken) return b.enemyHitsTaken - a.enemyHitsTaken;
      if (b.outgoingWarLosses !== a.outgoingWarLosses) return b.outgoingWarLosses - a.outgoingWarLosses;
      if (b.outsideLosses !== a.outsideLosses) return b.outsideLosses - a.outsideLosses;
      return a.member.localeCompare(b.member);
    });
}

/**
 * Rank #6 — Assists Breakdown by Member (Verified vs Unverified).
 */
export function buildAssistsRows(members: MemberAttackMetrics[]): AssistsChartRow[] {
  return members
    .map(m => {
      const verifiedAssists = safeNonNegative(m.verifiedAssists);
      const unverifiedAssists = safeNonNegative(m.unverifiedAssists);
      const outsideAssists = safeNonNegative(m.outsideAssists);
      const totalAssists = verifiedAssists + unverifiedAssists + outsideAssists;

      return {
        attackerId: m.attackerId,
        member: m.member,
        verifiedAssists,
        unverifiedAssists,
        outsideAssists,
        totalAssists,
      };
    })
    .filter(row => row.totalAssists > 0)
    .sort((a, b) => {
      if (b.totalAssists !== a.totalAssists) return b.totalAssists - a.totalAssists;
      if (b.verifiedAssists !== a.verifiedAssists) return b.verifiedAssists - a.verifiedAssists;
      return a.member.localeCompare(b.member);
    });
}

/**
 * Rank #7 — Revives Breakdown by Member: Defensive, Offensive, Outside, and Failed.
 * Merges `MemberReviveMetrics` (when passed) with member-level revive counts so both
 * live reports and compact snapshots display full revive coverage.
 */
export function buildRevivesRows(
  members: MemberAttackMetrics[],
  revives: MemberReviveMetrics[] = [],
): RevivesChartRow[] {
  const byId = new Map<number, RevivesChartRow>();

  for (const r of revives) {
    const defensiveRevives = safeNonNegative(r.defensive);
    const offensiveRevives = safeNonNegative(r.offensive);
    const outsideRevives = safeNonNegative(r.outside);
    const failedRevives = safeNonNegative(r.failed);
    const successfulRevives = safeNonNegative(r.successful) || (defensiveRevives + offensiveRevives + outsideRevives);
    const totalRevives = safeNonNegative(r.total) || (successfulRevives + failedRevives);

    byId.set(r.reviverId, {
      memberId: r.reviverId,
      member: r.member,
      defensiveRevives,
      offensiveRevives,
      outsideRevives,
      failedRevives,
      successfulRevives,
      totalRevives,
      avgChancePct: typeof r.avgChancePct === 'number' && Number.isFinite(r.avgChancePct) ? r.avgChancePct : null,
    });
  }

  for (const m of members) {
    const defensiveRevives = safeNonNegative(m.defensiveRevives);
    const offensiveRevives = safeNonNegative(m.offensiveRevives);
    const outsideRevives = safeNonNegative(m.outsideRevives);
    const failedRevives = safeNonNegative(m.failedRevives);
    const successfulRevives = defensiveRevives + offensiveRevives + outsideRevives;
    const totalRevives = successfulRevives + failedRevives;

    if (totalRevives === 0) continue;

    const existing = byId.get(m.attackerId);
    if (!existing) {
      byId.set(m.attackerId, {
        memberId: m.attackerId,
        member: m.member,
        defensiveRevives,
        offensiveRevives,
        outsideRevives,
        failedRevives,
        successfulRevives,
        totalRevives,
        avgChancePct: null,
      });
    } else {
      existing.defensiveRevives = Math.max(existing.defensiveRevives, defensiveRevives);
      existing.offensiveRevives = Math.max(existing.offensiveRevives, offensiveRevives);
      existing.outsideRevives = Math.max(existing.outsideRevives, outsideRevives);
      existing.failedRevives = Math.max(existing.failedRevives, failedRevives);
      existing.successfulRevives = Math.max(
        existing.successfulRevives,
        existing.defensiveRevives + existing.offensiveRevives + existing.outsideRevives,
      );
      existing.totalRevives = Math.max(
        existing.totalRevives,
        existing.successfulRevives + existing.failedRevives,
      );
    }
  }

  return Array.from(byId.values())
    .filter(row => row.totalRevives > 0)
    .sort((a, b) => {
      if (b.totalRevives !== a.totalRevives) return b.totalRevives - a.totalRevives;
      if (b.successfulRevives !== a.successfulRevives) return b.successfulRevives - a.successfulRevives;
      return a.member.localeCompare(b.member);
    });
}

/**
 * Rank #8 — Respect Earned Breakdown by Member (War, Chain Bonus, Outside).
 */
export function buildRespectRows(
  members: MemberAttackMetrics[],
  options?: ChartRowFilterOptions,
): RespectChartRow[] {
  const includeZero = options?.includeZeroHitMembers === true;
  return members
    .map(m => {
      const warRespect = roundToTwo(safeNonNegative(m.warRespect));
      const chainBonusRespect = roundToTwo(safeNonNegative(m.chainBonusRespect));
      const outsideRespect = roundToTwo(safeNonNegative(m.outsideRespect));
      const computedTotal = roundToTwo(warRespect + chainBonusRespect + outsideRespect);
      const totalRespect = roundToTwo(Math.max(safeNonNegative(m.totalRespect), computedTotal));

      return {
        attackerId: m.attackerId,
        member: m.member,
        warRespect,
        chainBonusRespect,
        outsideRespect,
        totalRespect,
      };
    })
    .filter(row => includeZero || row.totalRespect > 0)
    .sort((a, b) => {
      if (b.totalRespect !== a.totalRespect) return b.totalRespect - a.totalRespect;
      return a.member.localeCompare(b.member);
    });
}

/**
 * Rank #9A — Tactical & Special Actions by Member.
 */
export function buildTacticalRows(members: MemberAttackMetrics[]): TacticalChartRow[] {
  return members
    .map(m => {
      const hospitalizations = safeNonNegative(m.hospitalizations);
      const defensiveHosps = safeNonNegative(m.defensiveHosps);
      const retaliationHits = safeNonNegative(m.retaliationHits);
      const groupAttacks = safeNonNegative(m.groupAttacks);
      const overseasAttacks = safeNonNegative(m.overseasAttacks);
      const mugs = safeNonNegative(m.mugs);
      const stalemates = safeNonNegative(m.stalemates);
      const totalTactical =
        hospitalizations +
        defensiveHosps +
        retaliationHits +
        groupAttacks +
        overseasAttacks +
        mugs +
        stalemates;

      return {
        attackerId: m.attackerId,
        member: m.member,
        hospitalizations,
        defensiveHosps,
        retaliationHits,
        groupAttacks,
        overseasAttacks,
        mugs,
        stalemates,
        totalTactical,
      };
    })
    .filter(row => row.totalTactical > 0)
    .sort((a, b) => {
      if (b.totalTactical !== a.totalTactical) return b.totalTactical - a.totalTactical;
      return a.member.localeCompare(b.member);
    });
}

/**
 * Rank #9B — Average Fair Fight Quality by Member (1.00x to 3.00x on winning war hits).
 */
export function buildFairFightRows(
  members: MemberAttackMetrics[],
  options?: ChartRowFilterOptions,
): FairFightChartRow[] {
  const includeZero = options?.includeZeroHitMembers === true;
  return members
    .map(m => {
      const warWins = resolveWarWins(m);
      const verifiedAssists = safeNonNegative(m.verifiedAssists);
      const unverifiedAssists = safeNonNegative(m.unverifiedAssists);
      const warLosses = safeNonNegative(m.warLosses);
      const warAttempts = Math.max(
        warWins + verifiedAssists + unverifiedAssists + warLosses,
        safeNonNegative(m.inside),
      );
      const avgFairFight = warWins > 0 ? roundToTwo(safeNonNegative(m.avgFairFight)) : 0;
      return {
        attackerId: m.attackerId,
        member: m.member,
        avgFairFight,
        warWins,
        warAttempts,
        totalValid: safeNonNegative(m.totalValid),
      };
    })
    .filter(row => includeZero || (row.avgFairFight > 0 && row.warWins > 0))
    .sort((a, b) => {
      if (b.avgFairFight !== a.avgFairFight) return b.avgFairFight - a.avgFairFight;
      if (b.warWins !== a.warWins) return b.warWins - a.warWins;
      return a.member.localeCompare(b.member);
    });
}
