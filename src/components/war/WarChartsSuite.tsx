import React, { useEffect, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  MemberAttackMetrics,
  MemberReviveMetrics,
  ReportMeta,
} from './types';
import type { ScoringConfig } from '../../lib/warConfig';
import {
  DEFAULT_XANAX_LOOKBACK_HOURS,
  MAX_XANAX_LOOKBACK_HOURS,
  MIN_XANAX_LOOKBACK_HOURS,
} from '../../lib/armory-ledger-config';
import { getPermissionErrorGuidance } from '../../lib/torn-api-helper';
import type { WarArmoryXanaxAudit } from '../../lib/war-armory-audit';
import {
  buildAssistsRows,
  buildFactionActivitySummary,
  buildFairFightRows,
  buildOutsideAuditRows,
  buildRespectRows,
  buildRevivesRows,
  buildTacticalRows,
  buildWarCombatRows,
  computeMemberAxisWidth,
  resolveWarWins,
  type ActivityBarTone,
} from '../../lib/war-chart-data';
import {
  chartColors,
  chartGridColor,
  chartTooltipStyle,
  chartTooltipTextStyle,
} from '../../lib/chart-theme';
import { DeviationChart } from './DeviationChart';
import { LossesChart } from './LossesChart';

export interface WarChartsSuiteProps {
  members: MemberAttackMetrics[];
  meta: ReportMeta;
  revives?: MemberReviveMetrics[];
  scoringConfig?: ScoringConfig;
  sectionPrefix?: string;
  armoryTrackingEnabled?: boolean;
  armoryXanaxAudit?: WarArmoryXanaxAudit | null;
  armoryXanaxLoading?: boolean;
  armoryXanaxError?: unknown;
  armoryXanaxFromCache?: boolean;
  xanaxLookbackHours?: number;
  onChangeLookbackHours?: (hours: number) => void;
  onLoadWarArmoryXanax?: () => void;
  /** Whether a live Torn API key is ready to fetch Armory Xanax logs. Defaults to `Boolean(onLoadWarArmoryXanax)`. */
  canLoadArmoryXanax?: boolean;
  onEnableArmoryTracking?: () => void;
  armoryPageHref?: string;
  /** Initial state of the "Include 0-hit members" toggle (defaults to `false`). */
  defaultIncludeZeroHitMembers?: boolean;
}

const LOOKBACK_PRESET_HOURS = [0, 24, 48, 72, 96] as const;

function clampLookbackHours(hours: number | undefined): number {
  if (typeof hours !== 'number' || !Number.isFinite(hours)) {
    return DEFAULT_XANAX_LOOKBACK_HOURS;
  }
  return Math.min(
    MAX_XANAX_LOOKBACK_HOURS,
    Math.max(MIN_XANAX_LOOKBACK_HOURS, Math.round(hours)),
  );
}

function getArmoryErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim();
  }
  if (typeof error === 'string' && error.trim()) {
    return error.trim();
  }
  return 'Could not load faction armory Xanax right now. Try again in a moment.';
}

const TONE_COLOR: Record<ActivityBarTone, string> = {
  primary: chartColors.primary,
  secondary: chartColors.secondary,
  accent: chartColors.accent,
  info: chartColors.info,
  copper: chartColors.copper,
  success: chartColors.success,
  warning: chartColors.warning,
  error: chartColors.error,
};

function horizontalHeight(rowCount: number, minHeight = 240, rowPx = 34): number {
  return Math.max(minHeight, rowCount * rowPx + 96);
}

function formatInt(value: number): string {
  return Math.round(value).toLocaleString('en-US');
}

function formatRespect(value: number): string {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

function memberAxisWidth(names: string[]): number {
  return computeMemberAxisWidth(names);
}

export const WarChartsSuite: React.FC<WarChartsSuiteProps> = ({
  members,
  meta,
  revives = [],
  scoringConfig,
  sectionPrefix = 'war-chart',
  armoryTrackingEnabled,
  armoryXanaxAudit = null,
  armoryXanaxLoading = false,
  armoryXanaxError = null,
  armoryXanaxFromCache = false,
  xanaxLookbackHours = DEFAULT_XANAX_LOOKBACK_HOURS,
  onChangeLookbackHours,
  onLoadWarArmoryXanax,
  canLoadArmoryXanax,
  onEnableArmoryTracking,
  armoryPageHref = '/armory',
  defaultIncludeZeroHitMembers = false,
}) => {
  const [includeZeroHitMembers, setIncludeZeroHitMembers] = useState(defaultIncludeZeroHitMembers);
  const zeroHitMemberCount = members.filter(m => resolveWarWins(m) === 0).length;
  const showArmorySection =
    armoryTrackingEnabled !== undefined ||
    armoryXanaxAudit !== null ||
    onEnableArmoryTracking !== undefined;
  const isArmoryEnabled =
    armoryTrackingEnabled === true ||
    (armoryTrackingEnabled === undefined && armoryXanaxAudit !== null);
  const isLoadArmoryEnabled = canLoadArmoryXanax ?? Boolean(onLoadWarArmoryXanax);
  const [armoryKeyNotice, setArmoryKeyNotice] = useState(false);
  const loadClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadingStateRef = useRef(armoryXanaxLoading);
  const auditStateRef = useRef(armoryXanaxAudit);
  const errorStateRef = useRef(armoryXanaxError);

  loadingStateRef.current = armoryXanaxLoading;
  auditStateRef.current = armoryXanaxAudit;
  errorStateRef.current = armoryXanaxError;

  useEffect(() => {
    if (armoryXanaxLoading || armoryXanaxError != null || armoryXanaxAudit != null) {
      if (loadClickTimerRef.current !== null) {
        clearTimeout(loadClickTimerRef.current);
        loadClickTimerRef.current = null;
      }
      setArmoryKeyNotice(false);
    }
  }, [armoryXanaxLoading, armoryXanaxError, armoryXanaxAudit]);

  useEffect(() => {
    return () => {
      if (loadClickTimerRef.current !== null) {
        clearTimeout(loadClickTimerRef.current);
        loadClickTimerRef.current = null;
      }
    };
  }, []);

  const handleLoadArmoryXanaxClick = () => {
    if (!isLoadArmoryEnabled || !onLoadWarArmoryXanax) {
      setArmoryKeyNotice(true);
      return;
    }
    setArmoryKeyNotice(false);
    if (loadClickTimerRef.current !== null) {
      clearTimeout(loadClickTimerRef.current);
    }
    const auditBefore = auditStateRef.current;
    const errorBefore = errorStateRef.current;
    onLoadWarArmoryXanax();
    // If the caller silently ignored the click (for example, viewing a saved report
    // with no live Torn API key connected), surface a clear inline notice instead of a dead click.
    loadClickTimerRef.current = setTimeout(() => {
      loadClickTimerRef.current = null;
      if (
        !loadingStateRef.current &&
        auditStateRef.current === auditBefore &&
        errorStateRef.current === errorBefore
      ) {
        setArmoryKeyNotice(true);
      }
    }, 120);
  };
  const effectiveLookbackHours = clampLookbackHours(xanaxLookbackHours);
  const armoryXanaxRows = armoryXanaxAudit
    ? armoryXanaxAudit.rows
        .filter(row => row.armoryXanaxTotal > 0)
        .slice()
        .sort((a, b) => {
          if (b.armoryXanaxTotal !== a.armoryXanaxTotal) {
            return b.armoryXanaxTotal - a.armoryXanaxTotal;
          }
          return a.totalAttacks - b.totalAttacks;
        })
    : [];
  const armoryPermissionGuidance =
    armoryXanaxError != null ? getPermissionErrorGuidance(armoryXanaxError) : null;
  const armoryStatusPill = armoryXanaxLoading
    ? 'Loading armory Xanax…'
    : armoryXanaxAudit
      ? armoryXanaxFromCache
        ? 'Loaded from saved history'
        : 'War window loaded'
      : 'Not loaded yet';

  const activityItems = buildFactionActivitySummary(members, revives, meta).map(item => ({
    ...item,
    fill: TONE_COLOR[item.tone],
  }));
  const warCombatRows = buildWarCombatRows(members, { includeZeroHitMembers });
  const outsideAuditRows = buildOutsideAuditRows(members);
  const assistsRows = buildAssistsRows(members);
  const revivesRows = buildRevivesRows(members, revives);
  const respectRows = buildRespectRows(members, { includeZeroHitMembers });
  const tacticalRows = buildTacticalRows(members);
  const fairFightRows = buildFairFightRows(members, { includeZeroHitMembers });

  const totalWarWins = activityItems.find(i => i.key === 'warWins')?.count ?? 0;
  const totalAssists = activityItems.find(i => i.key === 'assists')?.count ?? 0;
  const totalValidOutside = activityItems.find(i => i.key === 'validOutside')?.count ?? 0;
  const totalOtherOutside = activityItems.find(i => i.key === 'otherOutside')?.count ?? 0;
  const totalOutsideLosses = activityItems.find(i => i.key === 'outsideLosses')?.count ?? 0;
  const totalOutsideAssists = activityItems.find(i => i.key === 'outsideAssists')?.count ?? 0;
  const totalOutsideAll =
    totalValidOutside + totalOtherOutside + totalOutsideLosses + totalOutsideAssists;
  const totalDefRevives = activityItems.find(i => i.key === 'defensiveRevives')?.count ?? 0;
  const totalOffRevives = activityItems.find(i => i.key === 'offensiveRevives')?.count ?? 0;
  const totalOutRevives = activityItems.find(i => i.key === 'outsideRevives')?.count ?? 0;
  const totalRevivesAll = totalDefRevives + totalOffRevives + totalOutRevives;
  const totalRespectAll = respectRows.reduce((sum, r) => sum + r.totalRespect, 0);

  const useVerticalAssists = assistsRows.length > 0 && assistsRows.length <= 12;
  const useVerticalRevives = revivesRows.length > 0 && revivesRows.length <= 12;
  const useVerticalFairFight = fairFightRows.length > 0 && fairFightRows.length <= 14;

  const jumpLinks = [
    { id: `${sectionPrefix}-overview`, label: 'Overview' },
    { id: `${sectionPrefix}-combat`, label: 'War Combat' },
    { id: `${sectionPrefix}-score`, label: 'Score vs Avg' },
    { id: `${sectionPrefix}-outside`, label: 'Outside & Xanax' },
    ...(showArmorySection
      ? [{ id: `${sectionPrefix}-armory-xanax`, label: 'Armory Xanax' }]
      : []),
    { id: `${sectionPrefix}-losses`, label: 'Losses & Hits Taken' },
    { id: `${sectionPrefix}-assists`, label: 'Assists' },
    { id: `${sectionPrefix}-revives`, label: 'Revives' },
    { id: `${sectionPrefix}-respect`, label: 'Respect' },
    { id: `${sectionPrefix}-tactics`, label: 'Tactics & Fair Fight' },
  ];

  return (
    <div className="space-y-6">
      {/* Quick Jump Strip & 0-Hit Roster Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-y border-[var(--theme-separator)] py-2.5">
        <nav
          aria-label="Jump to chart section"
          className="flex flex-wrap items-center gap-1.5"
        >
          <span className="news-byline mr-1">Jump to:</span>
          {jumpLinks.map(link => (
            <button
              key={link.id}
              type="button"
              data-jump-target={link.id}
              onClick={() => {
                document
                  .getElementById(link.id)
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
              className="btn btn-ghost btn-xs min-h-8 border border-[var(--theme-separator)] px-2.5 text-xs font-medium text-[var(--theme-text-body)] hover:border-[var(--theme-border)]"
            >
              {link.label}
            </button>
          ))}
        </nav>

        <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-medium text-base-content min-h-9 px-2.5 border border-[var(--theme-separator)] bg-base-100 shrink-0">
          <input
            type="checkbox"
            checked={includeZeroHitMembers}
            onChange={(e) => setIncludeZeroHitMembers(e.target.checked)}
            className="checkbox checkbox-xs checkbox-primary"
          />
          <span>Include 0-hit members</span>
          {zeroHitMemberCount > 0 && (
            <span className="ledger-num theme-text-muted">({zeroHitMemberCount})</span>
          )}
        </label>
      </div>

      {/* ── #1: Faction War Activity Overview (Upright Vertical Columns) ── */}
      <section
        id={`${sectionPrefix}-overview`}
        aria-labelledby={`${sectionPrefix}-overview-heading`}
        className="news-clipping p-4 sm:p-5 space-y-4 scroll-mt-4"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="space-y-1">
            <h3
              id={`${sectionPrefix}-overview-heading`}
              className="text-lg font-bold text-base-content"
            >
              Faction War Activity Overview
            </h3>
            <p className="text-sm text-base-content/80">
              Every major war, outside, loss, and revive count side by side for quick faction review.
            </p>
          </div>
          <span
            className={`ledger-num text-xs font-semibold px-2 py-0.5 border ${
              totalOutRevives > 0
                ? 'border-warning text-warning'
                : 'border-[var(--theme-separator)] theme-text-muted'
            }`}
          >
            Outside revives: {formatInt(totalOutRevives)}
            {totalOutRevives === 0 ? ' (clean)' : ''}
          </span>
        </div>

        <dl className="news-ledger-strip" aria-label="Faction chart summary totals">
          <div className="news-ledger-cell">
            <dt className="news-byline">War Target Wins</dt>
            <dd className="mt-1 ledger-num text-lg font-bold text-base-content">
              {formatInt(totalWarWins)}
            </dd>
            <dd className="text-xs theme-text-muted ledger-num">
              {formatInt(totalAssists)} assists
            </dd>
          </div>
          <div className="news-ledger-cell">
            <dt className="news-byline">Outside Activity</dt>
            <dd className="mt-1 ledger-num text-lg font-bold text-base-content">
              {formatInt(totalOutsideAll)}
            </dd>
            <dd className="text-xs theme-text-muted ledger-num">
              {formatInt(totalValidOutside)} chain · {formatInt(totalOtherOutside)} other · {formatInt(totalOutsideLosses)}{' '}
              {totalOutsideLosses === 1 ? 'loss' : 'losses'}
              {totalOutsideAssists > 0
                ? ` · ${formatInt(totalOutsideAssists)} ${totalOutsideAssists === 1 ? 'assist' : 'assists'}`
                : ''}
            </dd>
          </div>
          <div className="news-ledger-cell">
            <dt className="news-byline">Revives (Def / Off / Out)</dt>
            <dd className="mt-1 ledger-num text-lg font-bold text-base-content">
              {formatInt(totalDefRevives)} / {formatInt(totalOffRevives)} / {formatInt(totalOutRevives)}
            </dd>
            <dd className="text-xs theme-text-muted ledger-num">
              {formatInt(totalRevivesAll)} successful total
            </dd>
          </div>
          <div className="news-ledger-cell">
            <dt className="news-byline">Outside Energy Est.</dt>
            <dd className="mt-1 ledger-num text-lg font-bold text-base-content">
              ~{(totalOutsideAll / 10).toFixed(1)} Xan
            </dd>
            <dd className="text-xs theme-text-muted ledger-num">
              {formatInt(totalOutsideAll * 25)} energy ({formatInt(totalOutsideLosses * 25)}e on losses)
            </dd>
          </div>
        </dl>

        <div aria-hidden="true">
          <ResponsiveContainer width="100%" height={360}>
            <BarChart
              accessibilityLayer={false}
              data={activityItems}
              margin={{ top: 24, right: 12, left: 0, bottom: 16 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} vertical={false} />
              <XAxis
                dataKey="shortLabel"
                stroke={chartColors.text}
                tick={{ fontSize: 11, fill: chartColors.text }}
                interval={0}
                angle={-30}
                textAnchor="end"
                height={74}
              />
              <YAxis
                allowDecimals={false}
                stroke={chartColors.text}
                tick={{ fontSize: 12, fill: chartColors.text }}
                width={48}
              />
              <Tooltip
                formatter={(value, _name, item) => [
                  `${formatInt(Number(value ?? 0))}`,
                  (item?.payload as { label?: string } | undefined)?.label ?? 'Count',
                ]}
                labelFormatter={(_label, payload) =>
                  (payload?.[0]?.payload as { description?: string } | undefined)?.description ?? ''
                }
                contentStyle={chartTooltipStyle}
                labelStyle={chartTooltipTextStyle}
                itemStyle={chartTooltipTextStyle}
                cursor={{ fill: chartGridColor }}
              />
              <Bar
                dataKey="count"
                name="Count"
                maxBarSize={44}
                fill={chartColors.primary}
                isAnimationActive={false}
              >
                <LabelList
                  dataKey="count"
                  position="top"
                  formatter={(v: unknown) => formatInt(Number(v ?? 0))}
                  style={{ fontSize: 11, fill: chartColors.text, fontWeight: 600 }}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        <details className="mt-2">
          <summary className="cursor-pointer text-primary font-semibold py-2">
            View faction activity totals table
          </summary>
          <div className="overflow-x-auto mt-3" tabIndex={0} role="region" aria-label="Faction activity totals">
            <table className="table table-sm">
              <caption className="text-left text-sm text-base-content/80 pb-2">
                Full faction counts across war targets, outside hits, losses, and revives.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Activity</th>
                  <th scope="col" className="text-right">Count</th>
                  <th scope="col">What it measures</th>
                </tr>
              </thead>
              <tbody>
                {activityItems.map(item => (
                  <tr key={item.key}>
                    <th scope="row">{item.label}</th>
                    <td className="text-right ledger-num font-semibold">{formatInt(item.count)}</td>
                    <td className="text-sm theme-text-muted">{item.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>

      {/* ── #2: War Target Hits, Assists & War Losses by Member (Stacked Horizontal) ── */}
      <section
        id={`${sectionPrefix}-combat`}
        aria-labelledby={`${sectionPrefix}-combat-heading`}
        className="news-clipping p-4 sm:p-5 scroll-mt-4"
      >
        <h3 id={`${sectionPrefix}-combat-heading`} className="text-lg font-bold text-base-content mb-1">
          War Target Hits, Assists &amp; War Losses by Member
        </h3>
        <p className="text-sm text-base-content/80 mb-4">
          Every attack against the opposing war faction—successful hits, verified and unverified assists, and outgoing war losses—ranked by war wins.
        </p>

        {warCombatRows.length === 0 ? (
          <p className="py-6 text-center text-sm theme-text-muted">No war target attacks recorded yet.</p>
        ) : (
          <>
            <div aria-hidden="true">
              <ResponsiveContainer width="100%" height={horizontalHeight(warCombatRows.length, 260)}>
                <BarChart
                  accessibilityLayer={false}
                  layout="vertical"
                  data={warCombatRows}
                  margin={{ top: 8, right: 18, left: 8, bottom: 16 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} horizontal={false} />
                  <XAxis
                    type="number"
                    allowDecimals={false}
                    stroke={chartColors.text}
                    tick={{ fontSize: 12, fill: chartColors.text }}
                    height={42}
                    label={{
                      value: 'War target attacks',
                      position: 'insideBottom',
                      offset: -4,
                      fill: chartColors.text,
                      fontSize: 12,
                    }}
                  />
                  <YAxis
                    dataKey="member"
                    type="category"
                    width={memberAxisWidth(warCombatRows.map(r => r.member))}
                    stroke={chartColors.text}
                    tick={{ fontSize: 12, fill: chartColors.text }}
                  />
                  <Tooltip
                    formatter={(value, name) => [`${formatInt(Number(value ?? 0))}`, String(name)]}
                    contentStyle={chartTooltipStyle}
                    labelStyle={chartTooltipTextStyle}
                    itemStyle={chartTooltipTextStyle}
                    cursor={{ fill: chartGridColor }}
                  />
                  <Legend wrapperStyle={{ paddingTop: 12 }} />
                  <Bar dataKey="warWins" name="War Target Wins" stackId="combat" fill={chartColors.primary} isAnimationActive={false} />
                  <Bar dataKey="verifiedAssists" name="Verified Assists" stackId="combat" fill={chartColors.info} isAnimationActive={false} />
                  <Bar dataKey="unverifiedAssists" name="Unverified Assists" stackId="combat" fill={chartColors.warning} isAnimationActive={false} />
                  <Bar dataKey="warLosses" name="War Losses (Outgoing)" stackId="combat" fill={chartColors.error} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <details className="mt-4">
              <summary className="cursor-pointer text-primary font-semibold py-2">
                View war combat breakdown table
              </summary>
              <div className="overflow-x-auto mt-3" tabIndex={0} role="region" aria-label="War combat breakdown">
                <table className="table table-sm">
                  <caption className="text-left text-sm text-base-content/80 pb-2">
                    Member attacks against war targets, ranked by successful war hits.
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Member</th>
                      <th scope="col" className="text-right">War Wins</th>
                      <th scope="col" className="text-right">Verified Assists</th>
                      <th scope="col" className="text-right">Unverified Assists</th>
                      <th scope="col" className="text-right">War Losses</th>
                      <th scope="col" className="text-right">Win Rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {warCombatRows.map(row => (
                      <tr key={row.attackerId}>
                        <th scope="row">{row.member}</th>
                        <td className="text-right ledger-num font-semibold">{formatInt(row.warWins)}</td>
                        <td className="text-right ledger-num">{formatInt(row.verifiedAssists)}</td>
                        <td className="text-right ledger-num">{formatInt(row.unverifiedAssists)}</td>
                        <td className="text-right ledger-num">{formatInt(row.warLosses)}</td>
                        <td className="text-right ledger-num">{row.winRatePct.toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        )}
      </section>

      {/* ── #3: Scores Above or Below Faction Average (Diverging Stacked Horizontal) ── */}
      <div id={`${sectionPrefix}-score`} className="scroll-mt-4">
        <DeviationChart members={members} meta={meta} scoringConfig={scoringConfig} />
      </div>

      {/* ── #4: Outside Hits & Xanax Energy Audit (Stacked Horizontal) ── */}
      <section
        id={`${sectionPrefix}-outside`}
        aria-labelledby={`${sectionPrefix}-outside-heading`}
        className="news-clipping p-4 sm:p-5 scroll-mt-4"
      >
        <h3 id={`${sectionPrefix}-outside-heading`} className="text-lg font-bold text-base-content mb-1">
          Outside Hits &amp; Xanax Energy Audit
        </h3>
        <p className="text-sm text-base-content/80 mb-4">
          Tracks valid chain outside hits, non-chain outside hits, and outside losses per member so leaders can see where war Xanax energy went (~25 energy per attack, 10 attacks per Xanax).
        </p>

        {outsideAuditRows.length === 0 ? (
          <p className="py-6 text-center text-sm text-success">
            No outside hits or outside losses recorded in this war.
          </p>
        ) : (
          <>
            <div aria-hidden="true">
              <ResponsiveContainer width="100%" height={horizontalHeight(outsideAuditRows.length, 240)}>
                <BarChart
                  accessibilityLayer={false}
                  layout="vertical"
                  data={outsideAuditRows}
                  margin={{ top: 8, right: 18, left: 8, bottom: 16 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} horizontal={false} />
                  <XAxis
                    type="number"
                    allowDecimals={false}
                    stroke={chartColors.text}
                    tick={{ fontSize: 12, fill: chartColors.text }}
                    height={42}
                    label={{
                      value: 'Outside attacks & losses',
                      position: 'insideBottom',
                      offset: -4,
                      fill: chartColors.text,
                      fontSize: 12,
                    }}
                  />
                  <YAxis
                    dataKey="member"
                    type="category"
                    width={memberAxisWidth(outsideAuditRows.map(r => r.member))}
                    stroke={chartColors.text}
                    tick={{ fontSize: 12, fill: chartColors.text }}
                  />
                  <Tooltip
                    formatter={(value, name) => [`${formatInt(Number(value ?? 0))}`, String(name)]}
                    contentStyle={chartTooltipStyle}
                    labelStyle={chartTooltipTextStyle}
                    itemStyle={chartTooltipTextStyle}
                    cursor={{ fill: chartGridColor }}
                  />
                  <Legend wrapperStyle={{ paddingTop: 12 }} />
                  <Bar dataKey="validOutside" name="Valid Outside (Chain)" stackId="outside" fill={chartColors.success} isAnimationActive={false} />
                  <Bar dataKey="otherOutsideHits" name="Other Outside (Non-Chain)" stackId="outside" fill={chartColors.warning} isAnimationActive={false} />
                  <Bar dataKey="outsideLosses" name="Outside Losses (Xan Tracking)" stackId="outside" fill={chartColors.error} isAnimationActive={false} />
                  {outsideAuditRows.some(r => r.outsideAssists > 0) && (
                    <Bar dataKey="outsideAssists" name="Outside Assists" stackId="outside" fill={chartColors.secondary} isAnimationActive={false} />
                  )}
                </BarChart>
              </ResponsiveContainer>
            </div>

            <details className="mt-4">
              <summary className="cursor-pointer text-primary font-semibold py-2">
                View outside &amp; Xanax tracking table
              </summary>
              <div className="overflow-x-auto mt-3" tabIndex={0} role="region" aria-label="Outside hits and Xanax tracking">
                <table className="table table-sm">
                  <caption className="text-left text-sm text-base-content/80 pb-2">
                    Outside attacks by member, ranked by total outside activity.
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Member</th>
                      <th scope="col" className="text-right">Valid Outside (Chain)</th>
                      <th scope="col" className="text-right">Other Outside</th>
                      <th scope="col" className="text-right">Outside Losses</th>
                      {outsideAuditRows.some(r => r.outsideAssists > 0) && (
                        <th scope="col" className="text-right">Outside Assists</th>
                      )}
                      <th scope="col" className="text-right">Total Outside</th>
                      <th scope="col" className="text-right">Est. Xanax</th>
                    </tr>
                  </thead>
                  <tbody>
                    {outsideAuditRows.map(row => (
                      <tr key={row.attackerId}>
                        <th scope="row">{row.member}</th>
                        <td className="text-right ledger-num">{formatInt(row.validOutside)}</td>
                        <td className="text-right ledger-num">{formatInt(row.otherOutsideHits)}</td>
                        <td className="text-right ledger-num font-semibold text-error">
                          {formatInt(row.outsideLosses)}
                        </td>
                        {outsideAuditRows.some(r => r.outsideAssists > 0) && (
                          <td className="text-right ledger-num">{formatInt(row.outsideAssists)}</td>
                        )}
                        <td className="text-right ledger-num font-semibold">{formatInt(row.totalOutside)}</td>
                        <td className="text-right ledger-num">~{row.estimatedXanax.toFixed(1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        )}
      </section>

      {/* ── #4b: Armory Xanax vs. Attacks ── */}
      {showArmorySection && (
        isArmoryEnabled ? (
          <section
            id={`${sectionPrefix}-armory-xanax`}
            aria-labelledby={`${sectionPrefix}-armory-xanax-heading`}
            className="news-clipping p-4 sm:p-5 space-y-4 scroll-mt-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <h3
                  id={`${sectionPrefix}-armory-xanax-heading`}
                  className="text-lg font-bold text-base-content"
                >
                  Armory Xanax vs. Attacks
                </h3>
                <p className="text-sm text-base-content/80">
                  Compares Xanax taken from the faction armory against each member&apos;s actual war and outside attacks.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="ledger-num text-xs font-semibold px-2.5 py-1 border border-[var(--theme-separator)] bg-base-200/60 text-base-content">
                  {armoryStatusPill}
                </span>
                {armoryXanaxAudit?.cappedByPayoutCutoff && (
                  <span className="ledger-num text-xs font-semibold px-2.5 py-1 border border-warning text-warning">
                    Capped at payout cutoff
                  </span>
                )}
              </div>
            </div>

            {/* Lookback & Actions Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-y border-[var(--theme-separator)] py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide theme-text-muted">
                  Pre-war lookback:
                </span>
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Pre-war lookback hours">
                  {LOOKBACK_PRESET_HOURS.map(preset => {
                    const isActive = effectiveLookbackHours === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        aria-pressed={isActive}
                        disabled={!onChangeLookbackHours}
                        onClick={() => onChangeLookbackHours?.(preset)}
                        className={`btn btn-sm min-h-11 px-3 ledger-num ${
                          isActive
                            ? 'btn-primary'
                            : 'btn-ghost border border-[var(--theme-separator)] text-base-content'
                        }`}
                      >
                        {preset}h
                      </button>
                    );
                  })}
                </div>
                <label
                  htmlFor={`${sectionPrefix}-xanax-lookback-input`}
                  className="flex items-center gap-1.5 text-xs text-base-content/85 ml-1"
                >
                  <span>Custom hours</span>
                  <input
                    id={`${sectionPrefix}-xanax-lookback-input`}
                    type="number"
                    min={MIN_XANAX_LOOKBACK_HOURS}
                    max={MAX_XANAX_LOOKBACK_HOURS}
                    step={1}
                    value={effectiveLookbackHours}
                    disabled={!onChangeLookbackHours}
                    onChange={e => {
                      const parsed = Number(e.target.value);
                      if (Number.isFinite(parsed)) {
                        onChangeLookbackHours?.(clampLookbackHours(parsed));
                      }
                    }}
                    className="input input-bordered input-sm min-h-11 w-20 text-right ledger-num"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={armoryXanaxLoading || !isLoadArmoryEnabled}
                  onClick={handleLoadArmoryXanaxClick}
                  className="btn btn-primary btn-sm min-h-11"
                >
                  {armoryXanaxAudit ? 'Refresh' : 'Load Armory Xanax'}
                </button>
                <a
                  href={armoryPageHref}
                  className="btn btn-outline btn-xs sm:btn-sm min-h-11 inline-flex items-center gap-1.5 font-semibold"
                >
                  <span>Load full faction history in Armory</span>
                  <span aria-hidden="true">→</span>
                </a>
              </div>
            </div>

            {(!isLoadArmoryEnabled || armoryKeyNotice) && !armoryXanaxLoading && armoryXanaxError == null && (
              <p
                role="status"
                aria-live="polite"
                className="text-xs font-medium text-warning"
              >
                Connect a Torn API key above to load Armory Xanax logs for this war.
              </p>
            )}

            {/* Plain-English Armory-Only & Overdose Disclaimer */}
            <div
              role="note"
              className="border-l-4 border-warning bg-base-200/60 px-3.5 py-2.5 text-sm text-base-content"
            >
              Only counts Xanax taken from the <strong>faction armory</strong> (from{' '}
              {effectiveLookbackHours} hours before war start through war end). Personal Xanax is
              not tracked, and overdoses are not shown here—please check faction chat before
              drawing conclusions.
            </div>

            {/* Loading / Error / Empty / Data */}
            {armoryXanaxLoading ? (
              <div
                role="status"
                aria-live="polite"
                className="flex items-center gap-3 py-6 text-sm text-base-content/85"
              >
                <span className="loading loading-spinner loading-sm text-primary" aria-hidden="true" />
                <span>Loading faction armory Xanax history…</span>
              </div>
            ) : armoryXanaxError != null ? (
              <div
                role="alert"
                className="border border-error/50 bg-error/10 p-4 space-y-2.5 text-sm text-base-content"
              >
                {armoryPermissionGuidance ? (
                  <>
                    <p className="font-semibold text-error">{armoryPermissionGuidance.title}</p>
                    <p>{armoryPermissionGuidance.message}</p>
                    <a
                      href={armoryPermissionGuidance.createKeyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-outline btn-sm min-h-11"
                    >
                      {armoryPermissionGuidance.ctaLabel}
                    </a>
                  </>
                ) : (
                  <p>{getArmoryErrorMessage(armoryXanaxError)}</p>
                )}
              </div>
            ) : armoryXanaxAudit == null ? (
              <p className="py-5 text-center text-sm theme-text-muted">
                {isLoadArmoryEnabled && !armoryKeyNotice
                  ? 'Click Load Armory Xanax above to compare faction armory Xanax taken during this war window against member attacks.'
                  : 'No faction armory Xanax history is loaded for this report yet.'}
              </p>
            ) : armoryXanaxRows.length === 0 ? (
              <p className="py-6 text-center text-sm theme-text-muted">
                No faction armory Xanax was taken during this window.
              </p>
            ) : (
              <>
                <dl className="news-ledger-strip" aria-label="Armory Xanax summary">
                  <div className="news-ledger-cell">
                    <dt className="news-byline">Total Armory Xanax</dt>
                    <dd className="mt-1 ledger-num text-lg font-bold text-base-content">
                      {formatInt(armoryXanaxAudit.summary.totalArmoryXanax)}
                    </dd>
                    <dd className="text-xs theme-text-muted ledger-num">
                      {formatInt(armoryXanaxAudit.summary.totalXanaxUsed)} used ·{' '}
                      {formatInt(armoryXanaxAudit.summary.totalXanaxPulled)} pulled/given
                    </dd>
                  </div>
                  <div className="news-ledger-cell">
                    <dt className="news-byline">Members Using Armory Xanax</dt>
                    <dd className="mt-1 ledger-num text-lg font-bold text-base-content">
                      {formatInt(armoryXanaxAudit.summary.membersUsingArmoryXanax)}
                    </dd>
                    <dd className="text-xs theme-text-muted ledger-num">
                      {formatInt(armoryXanaxAudit.summary.totalAttacksByArmoryUsers)} total attacks
                    </dd>
                  </div>
                  <div className="news-ledger-cell">
                    <dt className="news-byline">Avg Attacks / Xanax</dt>
                    <dd className="mt-1 ledger-num text-lg font-bold text-base-content">
                      {armoryXanaxAudit.summary.averageAttacksPerXanax !== null
                        ? armoryXanaxAudit.summary.averageAttacksPerXanax.toFixed(1)
                        : '—'}
                    </dd>
                    <dd className="text-xs theme-text-muted ledger-num">
                      10 expected per Xanax
                    </dd>
                  </div>
                  <div className="news-ledger-cell">
                    <dt className="news-byline">Below-Expected Count</dt>
                    <dd
                      className={`mt-1 ledger-num text-lg font-bold ${
                        armoryXanaxAudit.summary.belowExpectedCount > 0
                          ? 'text-warning'
                          : 'text-success'
                      }`}
                    >
                      {formatInt(armoryXanaxAudit.summary.belowExpectedCount)}
                    </dd>
                    <dd className="text-xs theme-text-muted ledger-num">
                      {armoryXanaxAudit.summary.belowExpectedCount === 1
                        ? 'member to check in chat'
                        : 'members to check in chat'}
                    </dd>
                  </div>
                </dl>

                <div aria-hidden="true">
                  <ResponsiveContainer
                    width="100%"
                    height={horizontalHeight(armoryXanaxRows.length, 240, 42)}
                  >
                    <BarChart
                      accessibilityLayer={false}
                      layout="vertical"
                      data={armoryXanaxRows}
                      margin={{ top: 8, right: 18, left: 8, bottom: 16 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} horizontal={false} />
                      <XAxis
                        type="number"
                        allowDecimals={false}
                        stroke={chartColors.text}
                        tick={{ fontSize: 12, fill: chartColors.text }}
                        height={42}
                        label={{
                          value: 'Attacks (expected vs. actual)',
                          position: 'insideBottom',
                          offset: -4,
                          fill: chartColors.text,
                          fontSize: 12,
                        }}
                      />
                      <YAxis
                        dataKey="member"
                        type="category"
                        width={memberAxisWidth(armoryXanaxRows.map(r => r.member))}
                        stroke={chartColors.text}
                        tick={{ fontSize: 12, fill: chartColors.text }}
                      />
                      <Tooltip
                        formatter={(value, name) => [`${formatInt(Number(value ?? 0))}`, String(name)]}
                        contentStyle={chartTooltipStyle}
                        labelStyle={chartTooltipTextStyle}
                        itemStyle={chartTooltipTextStyle}
                        cursor={{ fill: chartGridColor }}
                      />
                      <Legend wrapperStyle={{ paddingTop: 12 }} />
                      <Bar
                        dataKey="expectedAttacksFromArmory"
                        name="Expected Attacks from Armory Xan (×10)"
                        fill={chartColors.warning}
                        isAnimationActive={false}
                      />
                      <Bar
                        dataKey="totalAttacks"
                        name="Actual Total Attacks"
                        fill={chartColors.primary}
                        isAnimationActive={false}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <details className="mt-4">
                  <summary className="cursor-pointer text-primary font-semibold py-2">
                    View armory Xanax vs. attacks table
                  </summary>
                  <div
                    className="overflow-x-auto mt-3"
                    tabIndex={0}
                    role="region"
                    aria-label="Armory Xanax vs. attacks details"
                  >
                    <table className="table table-sm">
                      <caption className="text-left text-sm text-base-content/80 pb-2">
                        Faction armory Xanax compared with total attacks per member, ranked by
                        armory Xanax taken.
                      </caption>
                      <thead>
                        <tr>
                          <th scope="col">Member</th>
                          <th scope="col" className="text-right">
                            Armory Xanax (Used / Pulled)
                          </th>
                          <th scope="col" className="text-right">
                            Expected Attacks (×10)
                          </th>
                          <th scope="col" className="text-right">
                            Total Attacks
                          </th>
                          <th scope="col" className="text-right">
                            War Wins + Verified Assists
                          </th>
                          <th scope="col" className="text-right">
                            Attacks / Xan
                          </th>
                          <th scope="col" className="text-right">
                            Status
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {armoryXanaxRows.map(row => (
                          <tr key={row.memberId}>
                            <th scope="row">{row.member}</th>
                            <td className="text-right ledger-num font-semibold">
                              {formatInt(row.armoryXanaxTotal)}{' '}
                              <span className="font-normal theme-text-muted">
                                ({formatInt(row.xanaxUsed)} / {formatInt(row.xanaxRetrievedOrGiven)})
                              </span>
                            </td>
                            <td className="text-right ledger-num">
                              {formatInt(row.expectedAttacksFromArmory)}
                            </td>
                            <td className="text-right ledger-num font-semibold">
                              {formatInt(row.totalAttacks)}
                            </td>
                            <td className="text-right ledger-num">
                              {formatInt(row.warWinsAndVerifiedAssists)}
                            </td>
                            <td className="text-right ledger-num">
                              {row.attacksPerXanax !== null ? row.attacksPerXanax.toFixed(1) : '—'}
                            </td>
                            <td className="text-right whitespace-nowrap">
                              <span
                                className={`text-xs font-semibold px-2 py-0.5 border ${
                                  row.status === 'below-expected'
                                    ? 'border-warning text-warning'
                                    : 'border-success text-success'
                                }`}
                              >
                                {row.status === 'below-expected' ? 'Check in chat' : 'On track'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </>
            )}
          </section>
        ) : (
          <section
            id={`${sectionPrefix}-armory-xanax`}
            aria-labelledby={`${sectionPrefix}-armory-xanax-heading`}
            className="news-clipping p-4 sm:p-5 scroll-mt-4 opacity-80 bg-base-200/40 border border-dashed border-[var(--theme-separator)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3
                    id={`${sectionPrefix}-armory-xanax-heading`}
                    className="text-base font-bold text-base-content/85"
                  >
                    Armory Xanax vs. Attacks
                  </h3>
                  <span className="text-xs font-semibold px-2 py-0.5 border border-[var(--theme-separator)] theme-text-muted">
                    Turned off
                  </span>
                </div>
                <p className="text-sm theme-text-muted">
                  Armory Xanax tracking is turned off to keep War Reports fast. Turn it on to
                  compare Xanax taken from the faction armory against each member&apos;s war
                  attacks.
                </p>
              </div>
              {onEnableArmoryTracking && (
                <button
                  type="button"
                  onClick={onEnableArmoryTracking}
                  className="btn btn-outline btn-sm min-h-11 shrink-0"
                >
                  Turn On Armory Tracking
                </button>
              )}
            </div>
          </section>
        )
      )}

      {/* ── #5: Enemy Hits Taken & Outgoing War Losses (Grouped Horizontal) ── */}
      <div id={`${sectionPrefix}-losses`} className="scroll-mt-4">
        <LossesChart members={members} />
      </div>

      {/* ── #6: Assists Breakdown by Member (Vertical Columns when <= 12) ── */}
      <section
        id={`${sectionPrefix}-assists`}
        aria-labelledby={`${sectionPrefix}-assists-heading`}
        className="news-clipping p-4 sm:p-5 scroll-mt-4"
      >
        <h3 id={`${sectionPrefix}-assists-heading`} className="text-lg font-bold text-base-content mb-1">
          Assists Breakdown by Member
        </h3>
        <p className="text-sm text-base-content/80 mb-4">
          Verified group-hit assists compared with unverified assists for each helper.
        </p>

        {assistsRows.length === 0 ? (
          <p className="py-6 text-center text-sm theme-text-muted">No assists recorded in this war.</p>
        ) : (
          <>
            <div aria-hidden="true">
              {useVerticalAssists ? (
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart
                    accessibilityLayer={false}
                    data={assistsRows}
                    margin={{ top: 20, right: 16, left: 0, bottom: 44 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} vertical={false} />
                    <XAxis
                      dataKey="member"
                      stroke={chartColors.text}
                      tick={{ fontSize: 11, fill: chartColors.text }}
                      interval={0}
                      angle={assistsRows.length > 6 ? -24 : 0}
                      textAnchor={assistsRows.length > 6 ? 'end' : 'middle'}
                      height={assistsRows.length > 6 ? 56 : 36}
                    />
                    <YAxis
                      allowDecimals={false}
                      stroke={chartColors.text}
                      tick={{ fontSize: 12, fill: chartColors.text }}
                      width={44}
                    />
                    <Tooltip
                      formatter={(value, name) => [`${formatInt(Number(value ?? 0))}`, String(name)]}
                      contentStyle={chartTooltipStyle}
                      labelStyle={chartTooltipTextStyle}
                      itemStyle={chartTooltipTextStyle}
                      cursor={{ fill: chartGridColor }}
                    />
                    <Legend wrapperStyle={{ paddingTop: 12 }} />
                    <Bar dataKey="verifiedAssists" name="Verified Assists" stackId="assists" fill={chartColors.info} maxBarSize={48} isAnimationActive={false} />
                    <Bar dataKey="unverifiedAssists" name="Unverified Assists" stackId="assists" fill={chartColors.warning} maxBarSize={48} isAnimationActive={false} />
                    {assistsRows.some(r => r.outsideAssists > 0) && (
                      <Bar dataKey="outsideAssists" name="Outside Assists" stackId="assists" fill={chartColors.secondary} maxBarSize={48} isAnimationActive={false} />
                    )}
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <ResponsiveContainer width="100%" height={horizontalHeight(assistsRows.length, 240)}>
                  <BarChart
                    accessibilityLayer={false}
                    layout="vertical"
                    data={assistsRows}
                    margin={{ top: 8, right: 18, left: 8, bottom: 16 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} horizontal={false} />
                    <XAxis
                      type="number"
                      allowDecimals={false}
                      stroke={chartColors.text}
                      tick={{ fontSize: 12, fill: chartColors.text }}
                    />
                    <YAxis
                      dataKey="member"
                      type="category"
                      width={memberAxisWidth(assistsRows.map(r => r.member))}
                      stroke={chartColors.text}
                      tick={{ fontSize: 12, fill: chartColors.text }}
                    />
                    <Tooltip
                      formatter={(value, name) => [`${formatInt(Number(value ?? 0))}`, String(name)]}
                      contentStyle={chartTooltipStyle}
                      labelStyle={chartTooltipTextStyle}
                      itemStyle={chartTooltipTextStyle}
                      cursor={{ fill: chartGridColor }}
                    />
                    <Legend wrapperStyle={{ paddingTop: 12 }} />
                    <Bar dataKey="verifiedAssists" name="Verified Assists" stackId="assists" fill={chartColors.info} isAnimationActive={false} />
                    <Bar dataKey="unverifiedAssists" name="Unverified Assists" stackId="assists" fill={chartColors.warning} isAnimationActive={false} />
                    {assistsRows.some(r => r.outsideAssists > 0) && (
                      <Bar dataKey="outsideAssists" name="Outside Assists" stackId="assists" fill={chartColors.secondary} isAnimationActive={false} />
                    )}
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>

            <details className="mt-4">
              <summary className="cursor-pointer text-primary font-semibold py-2">
                View assists table
              </summary>
              <div className="overflow-x-auto mt-3" tabIndex={0} role="region" aria-label="Assists details">
                <table className="table table-sm">
                  <caption className="text-left text-sm text-base-content/80 pb-2">
                    Assist counts by member, highest first.
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Member</th>
                      <th scope="col" className="text-right">Verified</th>
                      <th scope="col" className="text-right">Unverified</th>
                      <th scope="col" className="text-right">Outside</th>
                      <th scope="col" className="text-right">Total Assists</th>
                    </tr>
                  </thead>
                  <tbody>
                    {assistsRows.map(row => (
                      <tr key={row.attackerId}>
                        <th scope="row">{row.member}</th>
                        <td className="text-right ledger-num font-semibold">{formatInt(row.verifiedAssists)}</td>
                        <td className="text-right ledger-num">{formatInt(row.unverifiedAssists)}</td>
                        <td className="text-right ledger-num">{formatInt(row.outsideAssists)}</td>
                        <td className="text-right ledger-num font-semibold">{formatInt(row.totalAssists)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        )}
      </section>

      {/* ── #7: Revives Breakdown: Defensive, Offensive, Outside & Failed ── */}
      <section
        id={`${sectionPrefix}-revives`}
        aria-labelledby={`${sectionPrefix}-revives-heading`}
        className="news-clipping p-4 sm:p-5 scroll-mt-4"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1">
          <h3 id={`${sectionPrefix}-revives-heading`} className="text-lg font-bold text-base-content">
            Revives Breakdown: Defensive, Offensive, Outside &amp; Failed
          </h3>
          <span
            className={`ledger-num text-xs font-semibold px-2 py-0.5 border ${
              totalOutRevives > 0
                ? 'border-warning text-warning'
                : 'border-success text-success'
            }`}
          >
            {totalOutRevives > 0
              ? `${formatInt(totalOutRevives)} outside ${totalOutRevives === 1 ? 'revive' : 'revives'} spotted`
              : '0 outside revives (expected)'}
          </span>
        </div>
        <p className="text-sm text-base-content/80 mb-4">
          Splits revives into defensive (our teammates), offensive (opposing war faction), outside (other factions—usually 0), and failed attempts.
        </p>

        {revivesRows.length === 0 ? (
          <p className="py-6 text-center text-sm theme-text-muted">
            No faction revives recorded in this war (Defensive: 0 · Offensive: 0 · Outside: 0).
          </p>
        ) : (
          <>
            <div aria-hidden="true">
              {useVerticalRevives ? (
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart
                    accessibilityLayer={false}
                    data={revivesRows}
                    margin={{ top: 20, right: 16, left: 0, bottom: 44 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} vertical={false} />
                    <XAxis
                      dataKey="member"
                      stroke={chartColors.text}
                      tick={{ fontSize: 11, fill: chartColors.text }}
                      interval={0}
                      angle={revivesRows.length > 6 ? -24 : 0}
                      textAnchor={revivesRows.length > 6 ? 'end' : 'middle'}
                      height={revivesRows.length > 6 ? 56 : 36}
                    />
                    <YAxis
                      allowDecimals={false}
                      stroke={chartColors.text}
                      tick={{ fontSize: 12, fill: chartColors.text }}
                      width={44}
                    />
                    <Tooltip
                      formatter={(value, name) => [`${formatInt(Number(value ?? 0))}`, String(name)]}
                      contentStyle={chartTooltipStyle}
                      labelStyle={chartTooltipTextStyle}
                      itemStyle={chartTooltipTextStyle}
                      cursor={{ fill: chartGridColor }}
                    />
                    <Legend wrapperStyle={{ paddingTop: 12 }} />
                    <Bar dataKey="defensiveRevives" name="Defensive Revives" stackId="revives" fill={chartColors.success} maxBarSize={48} isAnimationActive={false} />
                    <Bar dataKey="offensiveRevives" name="Offensive Revives" stackId="revives" fill={chartColors.info} maxBarSize={48} isAnimationActive={false} />
                    <Bar dataKey="outsideRevives" name="Outside Revives" stackId="revives" fill={chartColors.warning} maxBarSize={48} isAnimationActive={false} />
                    <Bar dataKey="failedRevives" name="Failed Revives" stackId="revives" fill={chartColors.error} maxBarSize={48} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <ResponsiveContainer width="100%" height={horizontalHeight(revivesRows.length, 240)}>
                  <BarChart
                    accessibilityLayer={false}
                    layout="vertical"
                    data={revivesRows}
                    margin={{ top: 8, right: 18, left: 8, bottom: 16 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} horizontal={false} />
                    <XAxis
                      type="number"
                      allowDecimals={false}
                      stroke={chartColors.text}
                      tick={{ fontSize: 12, fill: chartColors.text }}
                    />
                    <YAxis
                      dataKey="member"
                      type="category"
                      width={memberAxisWidth(revivesRows.map(r => r.member))}
                      stroke={chartColors.text}
                      tick={{ fontSize: 12, fill: chartColors.text }}
                    />
                    <Tooltip
                      formatter={(value, name) => [`${formatInt(Number(value ?? 0))}`, String(name)]}
                      contentStyle={chartTooltipStyle}
                      labelStyle={chartTooltipTextStyle}
                      itemStyle={chartTooltipTextStyle}
                      cursor={{ fill: chartGridColor }}
                    />
                    <Legend wrapperStyle={{ paddingTop: 12 }} />
                    <Bar dataKey="defensiveRevives" name="Defensive Revives" stackId="revives" fill={chartColors.success} isAnimationActive={false} />
                    <Bar dataKey="offensiveRevives" name="Offensive Revives" stackId="revives" fill={chartColors.info} isAnimationActive={false} />
                    <Bar dataKey="outsideRevives" name="Outside Revives" stackId="revives" fill={chartColors.warning} isAnimationActive={false} />
                    <Bar dataKey="failedRevives" name="Failed Revives" stackId="revives" fill={chartColors.error} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>

            <details className="mt-4">
              <summary className="cursor-pointer text-primary font-semibold py-2">
                View revive breakdown table
              </summary>
              <div className="overflow-x-auto mt-3" tabIndex={0} role="region" aria-label="Revive breakdown">
                <table className="table table-sm">
                  <caption className="text-left text-sm text-base-content/80 pb-2">
                    Revive counts by member, highest total first.
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Member</th>
                      <th scope="col" className="text-right">Defensive</th>
                      <th scope="col" className="text-right">Offensive</th>
                      <th scope="col" className="text-right">Outside</th>
                      <th scope="col" className="text-right">Failed</th>
                      <th scope="col" className="text-right">Avg Chance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {revivesRows.map(row => (
                      <tr key={row.memberId}>
                        <th scope="row">{row.member}</th>
                        <td className="text-right ledger-num">{formatInt(row.defensiveRevives)}</td>
                        <td className="text-right ledger-num">{formatInt(row.offensiveRevives)}</td>
                        <td className="text-right ledger-num">{formatInt(row.outsideRevives)}</td>
                        <td className="text-right ledger-num">{formatInt(row.failedRevives)}</td>
                        <td className="text-right ledger-num">
                          {row.avgChancePct != null ? `${row.avgChancePct.toFixed(1)}%` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        )}
      </section>

      {/* ── #8: Respect Earned Breakdown by Member (Stacked Horizontal) ── */}
      <section
        id={`${sectionPrefix}-respect`}
        aria-labelledby={`${sectionPrefix}-respect-heading`}
        className="news-clipping p-4 sm:p-5 scroll-mt-4"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1">
          <h3 id={`${sectionPrefix}-respect-heading`} className="text-lg font-bold text-base-content">
            Respect Earned Breakdown
          </h3>
          {totalRespectAll > 0 && (
            <span className="ledger-num text-xs font-semibold theme-text-muted">
              Total: {formatRespect(totalRespectAll)} respect
            </span>
          )}
        </div>
        <p className="text-sm text-base-content/80 mb-4">
          War respect, chain bonus respect, and outside respect earned by each member, ranked highest first.
        </p>

        {respectRows.length === 0 ? (
          <p className="py-6 text-center text-sm theme-text-muted">
            No respect totals are included in this report yet.
          </p>
        ) : (
          <>
            <div aria-hidden="true">
              <ResponsiveContainer width="100%" height={horizontalHeight(respectRows.length, 260)}>
                <BarChart
                  accessibilityLayer={false}
                  layout="vertical"
                  data={respectRows}
                  margin={{ top: 8, right: 18, left: 8, bottom: 16 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} horizontal={false} />
                  <XAxis
                    type="number"
                    stroke={chartColors.text}
                    tick={{ fontSize: 12, fill: chartColors.text }}
                    height={42}
                    label={{
                      value: 'Respect earned',
                      position: 'insideBottom',
                      offset: -4,
                      fill: chartColors.text,
                      fontSize: 12,
                    }}
                  />
                  <YAxis
                    dataKey="member"
                    type="category"
                    width={memberAxisWidth(respectRows.map(r => r.member))}
                    stroke={chartColors.text}
                    tick={{ fontSize: 12, fill: chartColors.text }}
                  />
                  <Tooltip
                    formatter={(value, name) => [`${formatRespect(Number(value ?? 0))}`, String(name)]}
                    contentStyle={chartTooltipStyle}
                    labelStyle={chartTooltipTextStyle}
                    itemStyle={chartTooltipTextStyle}
                    cursor={{ fill: chartGridColor }}
                  />
                  <Legend wrapperStyle={{ paddingTop: 12 }} />
                  <Bar dataKey="warRespect" name="War Respect" stackId="respect" fill={chartColors.primary} isAnimationActive={false} />
                  <Bar dataKey="chainBonusRespect" name="Chain Bonus Respect" stackId="respect" fill={chartColors.success} isAnimationActive={false} />
                  <Bar dataKey="outsideRespect" name="Outside Respect" stackId="respect" fill={chartColors.secondary} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <details className="mt-4">
              <summary className="cursor-pointer text-primary font-semibold py-2">
                View respect breakdown table
              </summary>
              <div className="overflow-x-auto mt-3" tabIndex={0} role="region" aria-label="Respect breakdown">
                <table className="table table-sm">
                  <caption className="text-left text-sm text-base-content/80 pb-2">
                    Respect earned per member across war hits, chain bonuses, and outside hits.
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Member</th>
                      <th scope="col" className="text-right">War Respect</th>
                      <th scope="col" className="text-right">Chain Bonus</th>
                      <th scope="col" className="text-right">Outside Respect</th>
                      <th scope="col" className="text-right">Total Respect</th>
                    </tr>
                  </thead>
                  <tbody>
                    {respectRows.map(row => (
                      <tr key={row.attackerId}>
                        <th scope="row">{row.member}</th>
                        <td className="text-right ledger-num">{formatRespect(row.warRespect)}</td>
                        <td className="text-right ledger-num">{formatRespect(row.chainBonusRespect)}</td>
                        <td className="text-right ledger-num">{formatRespect(row.outsideRespect)}</td>
                        <td className="text-right ledger-num font-semibold">{formatRespect(row.totalRespect)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        )}
      </section>

      {/* ── #9: Tactical Actions & Average Fair Fight Quality ── */}
      <div id={`${sectionPrefix}-tactics`} className="space-y-6 scroll-mt-4">
        <section
          aria-labelledby={`${sectionPrefix}-tactics-heading`}
          className="news-clipping p-4 sm:p-5"
        >
          <h3 id={`${sectionPrefix}-tactics-heading`} className="text-lg font-bold text-base-content mb-1">
            Tactical &amp; Special Actions by Member
          </h3>
          <p className="text-sm text-base-content/80 mb-4">
            Hospitalizations, friendly hosps, retaliations, group attacks, overseas hits, mugs, and stalemates.
          </p>

          {tacticalRows.length === 0 ? (
            <p className="py-6 text-center text-sm theme-text-muted">
              No tactical action counts recorded in this report.
            </p>
          ) : (
            <>
              <div aria-hidden="true">
                <ResponsiveContainer width="100%" height={horizontalHeight(tacticalRows.length, 240)}>
                  <BarChart
                    accessibilityLayer={false}
                    layout="vertical"
                    data={tacticalRows}
                    margin={{ top: 8, right: 18, left: 8, bottom: 16 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} horizontal={false} />
                    <XAxis
                      type="number"
                      allowDecimals={false}
                      stroke={chartColors.text}
                      tick={{ fontSize: 12, fill: chartColors.text }}
                    />
                    <YAxis
                      dataKey="member"
                      type="category"
                      width={memberAxisWidth(tacticalRows.map(r => r.member))}
                      stroke={chartColors.text}
                      tick={{ fontSize: 12, fill: chartColors.text }}
                    />
                    <Tooltip
                      formatter={(value, name) => [`${formatInt(Number(value ?? 0))}`, String(name)]}
                      contentStyle={chartTooltipStyle}
                      labelStyle={chartTooltipTextStyle}
                      itemStyle={chartTooltipTextStyle}
                      cursor={{ fill: chartGridColor }}
                    />
                    <Legend wrapperStyle={{ paddingTop: 12 }} />
                    <Bar dataKey="hospitalizations" name="Hospitalizations" stackId="tactics" fill={chartColors.primary} isAnimationActive={false} />
                    <Bar dataKey="defensiveHosps" name="Friendly Hosps" stackId="tactics" fill={chartColors.success} isAnimationActive={false} />
                    <Bar dataKey="retaliationHits" name="Retaliations" stackId="tactics" fill={chartColors.info} isAnimationActive={false} />
                    <Bar dataKey="groupAttacks" name="Group Attacks" stackId="tactics" fill={chartColors.secondary} isAnimationActive={false} />
                    <Bar dataKey="overseasAttacks" name="Overseas Hits" stackId="tactics" fill={chartColors.accent} isAnimationActive={false} />
                    <Bar dataKey="mugs" name="Mugs" stackId="tactics" fill={chartColors.warning} isAnimationActive={false} />
                    <Bar dataKey="stalemates" name="Stalemates" stackId="tactics" fill={chartColors.error} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <details className="mt-4">
                <summary className="cursor-pointer text-primary font-semibold py-2">
                  View tactical actions table
                </summary>
                <div className="overflow-x-auto mt-3" tabIndex={0} role="region" aria-label="Tactical actions">
                  <table className="table table-sm">
                    <caption className="text-left text-sm text-base-content/80 pb-2">
                      Tactical and special combat actions by member.
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Member</th>
                        <th scope="col" className="text-right">Hosps</th>
                        <th scope="col" className="text-right">Friendly Hosps</th>
                        <th scope="col" className="text-right">Retals</th>
                        <th scope="col" className="text-right">Group</th>
                        <th scope="col" className="text-right">Overseas</th>
                        <th scope="col" className="text-right">Mugs</th>
                        <th scope="col" className="text-right">Stalemates</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tacticalRows.map(row => (
                        <tr key={row.attackerId}>
                          <th scope="row">{row.member}</th>
                          <td className="text-right ledger-num">{formatInt(row.hospitalizations)}</td>
                          <td className="text-right ledger-num">{formatInt(row.defensiveHosps)}</td>
                          <td className="text-right ledger-num">{formatInt(row.retaliationHits)}</td>
                          <td className="text-right ledger-num">{formatInt(row.groupAttacks)}</td>
                          <td className="text-right ledger-num">{formatInt(row.overseasAttacks)}</td>
                          <td className="text-right ledger-num">{formatInt(row.mugs)}</td>
                          <td className="text-right ledger-num">{formatInt(row.stalemates)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          )}
        </section>

        <section
          aria-labelledby={`${sectionPrefix}-fairfight-heading`}
          className="news-clipping p-4 sm:p-5"
        >
          <h3 id={`${sectionPrefix}-fairfight-heading`} className="text-lg font-bold text-base-content mb-1">
            Average Fair Fight Quality by Member
          </h3>
          <p className="text-sm text-base-content/80 mb-4">
            Average Fair Fight on winning war hits (1.0x to 3.0x). Shows who is fighting equal-stat opponents versus farming lower-stat targets.
          </p>

          {fairFightRows.length === 0 ? (
            <p className="py-6 text-center text-sm theme-text-muted">
              No Fair Fight averages recorded in this report.
            </p>
          ) : (
            <>
              <div aria-hidden="true">
                {useVerticalFairFight ? (
                  <ResponsiveContainer width="100%" height={350}>
                    <BarChart
                      accessibilityLayer={false}
                      data={fairFightRows}
                      margin={{ top: 28, right: 16, left: 0, bottom: 16 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} vertical={false} />
                      <XAxis
                        dataKey="member"
                        stroke={chartColors.text}
                        tick={{ fontSize: 11, fill: chartColors.text }}
                        interval={0}
                        angle={fairFightRows.length > 6 ? -30 : 0}
                        textAnchor={fairFightRows.length > 6 ? 'end' : 'middle'}
                        height={fairFightRows.length > 6 ? 82 : 36}
                      />
                      <YAxis
                        domain={[0, 3.3]}
                        ticks={[0, 1, 2, 3]}
                        stroke={chartColors.text}
                        tick={{ fontSize: 12, fill: chartColors.text }}
                        tickFormatter={(v: number) => `${v}x`}
                        width={44}
                      />
                      <Tooltip
                        formatter={(value) => [
                          Number(value ?? 0) > 0 ? `${Number(value ?? 0).toFixed(2)}x` : 'No war wins',
                          'Average Fair Fight',
                        ]}
                        contentStyle={chartTooltipStyle}
                        labelStyle={chartTooltipTextStyle}
                        itemStyle={chartTooltipTextStyle}
                        cursor={{ fill: chartGridColor }}
                      />
                      <ReferenceLine
                        y={3}
                        stroke={chartColors.success}
                        strokeDasharray="4 4"
                        label={{ value: '3.0x max', position: 'insideTopRight', fill: chartColors.success, fontSize: 11 }}
                      />
                      <Bar dataKey="avgFairFight" name="Avg Fair Fight" fill={chartColors.info} maxBarSize={44} isAnimationActive={false}>
                        <LabelList
                          dataKey="avgFairFight"
                          position="top"
                          formatter={(v: unknown) => {
                            const num = Number(v ?? 0);
                            return num > 0 ? `${num.toFixed(2)}x` : '—';
                          }}
                          style={{ fontSize: 11, fill: chartColors.text }}
                        />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <ResponsiveContainer width="100%" height={horizontalHeight(fairFightRows.length, 240)}>
                    <BarChart
                      accessibilityLayer={false}
                      layout="vertical"
                      data={fairFightRows}
                      margin={{ top: 8, right: 24, left: 8, bottom: 16 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} horizontal={false} />
                      <XAxis
                        type="number"
                        domain={[0, 3.2]}
                        ticks={[0, 1, 2, 3]}
                        stroke={chartColors.text}
                        tick={{ fontSize: 12, fill: chartColors.text }}
                        tickFormatter={(v: number) => `${v}x`}
                      />
                      <YAxis
                        dataKey="member"
                        type="category"
                        width={memberAxisWidth(fairFightRows.map(r => r.member))}
                        stroke={chartColors.text}
                        tick={{ fontSize: 12, fill: chartColors.text }}
                      />
                      <Tooltip
                        formatter={(value) => [
                          Number(value ?? 0) > 0 ? `${Number(value ?? 0).toFixed(2)}x` : 'No war wins',
                          'Average Fair Fight',
                        ]}
                        contentStyle={chartTooltipStyle}
                        labelStyle={chartTooltipTextStyle}
                        itemStyle={chartTooltipTextStyle}
                        cursor={{ fill: chartGridColor }}
                      />
                      <ReferenceLine x={3} stroke={chartColors.success} strokeDasharray="4 4" />
                      <Bar dataKey="avgFairFight" name="Avg Fair Fight" fill={chartColors.info} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>

              <details className="mt-4">
                <summary className="cursor-pointer text-primary font-semibold py-2">
                  View Fair Fight table
                </summary>
                <div className="overflow-x-auto mt-3" tabIndex={0} role="region" aria-label="Fair Fight averages">
                  <table className="table table-sm">
                    <caption className="text-left text-sm text-base-content/80 pb-2">
                      Average Fair Fight multiplier on winning war hits per active attacker, highest first.
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Member</th>
                        <th scope="col" className="text-right">Avg Fair Fight</th>
                        <th scope="col" className="text-right">War Wins</th>
                        <th scope="col" className="text-right">War Attempts</th>
                      </tr>
                    </thead>
                    <tbody>
                      {fairFightRows.map(row => (
                        <tr key={row.attackerId}>
                          <th scope="row">{row.member}</th>
                          <td className="text-right ledger-num font-semibold">
                            {row.warWins > 0 && row.avgFairFight > 0 ? `${row.avgFairFight.toFixed(2)}x` : '—'}
                          </td>
                          <td className="text-right ledger-num">{formatInt(row.warWins)}</td>
                          <td className="text-right ledger-num">{formatInt(row.warAttempts)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          )}
        </section>
      </div>
    </div>
  );
};
