import React from 'react';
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
  buildAssistsRows,
  buildFactionActivitySummary,
  buildFairFightRows,
  buildOutsideAuditRows,
  buildRespectRows,
  buildRevivesRows,
  buildTacticalRows,
  buildWarCombatRows,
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
  const longest = names.reduce((max, name) => Math.max(max, name.length), 8);
  return Math.min(132, Math.max(88, longest * 7 + 14));
}

export const WarChartsSuite: React.FC<WarChartsSuiteProps> = ({
  members,
  meta,
  revives = [],
  scoringConfig,
  sectionPrefix = 'war-chart',
}) => {
  const activityItems = buildFactionActivitySummary(members, revives, meta).map(item => ({
    ...item,
    fill: TONE_COLOR[item.tone],
  }));
  const warCombatRows = buildWarCombatRows(members);
  const outsideAuditRows = buildOutsideAuditRows(members);
  const assistsRows = buildAssistsRows(members);
  const revivesRows = buildRevivesRows(members, revives);
  const respectRows = buildRespectRows(members);
  const tacticalRows = buildTacticalRows(members);
  const fairFightRows = buildFairFightRows(members);

  const totalWarWins = activityItems.find(i => i.key === 'warWins')?.count ?? 0;
  const totalAssists = activityItems.find(i => i.key === 'assists')?.count ?? 0;
  const totalValidOutside = activityItems.find(i => i.key === 'validOutside')?.count ?? 0;
  const totalOtherOutside = activityItems.find(i => i.key === 'otherOutside')?.count ?? 0;
  const totalOutsideLosses = activityItems.find(i => i.key === 'outsideLosses')?.count ?? 0;
  const totalOutsideAll = totalValidOutside + totalOtherOutside + totalOutsideLosses;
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
    { id: `${sectionPrefix}-losses`, label: 'Losses & Hits Taken' },
    { id: `${sectionPrefix}-assists`, label: 'Assists' },
    { id: `${sectionPrefix}-revives`, label: 'Revives' },
    { id: `${sectionPrefix}-respect`, label: 'Respect' },
    { id: `${sectionPrefix}-tactics`, label: 'Tactics & Fair Fight' },
  ];

  return (
    <div className="space-y-6">
      {/* Quick Jump Strip */}
      <nav
        aria-label="Jump to chart section"
        className="flex flex-wrap items-center gap-1.5 border-y border-[var(--theme-separator)] py-2.5"
      >
        <span className="news-byline mr-1">Jump to:</span>
        {jumpLinks.map(link => (
          <a
            key={link.id}
            href={`#${link.id}`}
            className="btn btn-ghost btn-xs min-h-8 border border-[var(--theme-separator)] px-2.5 text-xs font-medium text-[var(--theme-text-body)] hover:border-[var(--theme-border)]"
          >
            {link.label}
          </a>
        ))}
      </nav>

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
                  margin={{ top: 8, right: 18, left: 0, bottom: 16 }}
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
                  margin={{ top: 8, right: 18, left: 0, bottom: 16 }}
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
                    <Legend />
                    <Bar dataKey="verifiedAssists" name="Verified Assists" stackId="assists" fill={chartColors.info} maxBarSize={48} />
                    <Bar dataKey="unverifiedAssists" name="Unverified Assists" stackId="assists" fill={chartColors.warning} maxBarSize={48} />
                    {assistsRows.some(r => r.outsideAssists > 0) && (
                      <Bar dataKey="outsideAssists" name="Outside Assists" stackId="assists" fill={chartColors.secondary} maxBarSize={48} />
                    )}
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <ResponsiveContainer width="100%" height={horizontalHeight(assistsRows.length, 240)}>
                  <BarChart
                    accessibilityLayer={false}
                    layout="vertical"
                    data={assistsRows}
                    margin={{ top: 8, right: 18, left: 0, bottom: 16 }}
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
                    <Legend />
                    <Bar dataKey="verifiedAssists" name="Verified Assists" stackId="assists" fill={chartColors.info} />
                    <Bar dataKey="unverifiedAssists" name="Unverified Assists" stackId="assists" fill={chartColors.warning} />
                    {assistsRows.some(r => r.outsideAssists > 0) && (
                      <Bar dataKey="outsideAssists" name="Outside Assists" stackId="assists" fill={chartColors.secondary} />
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
                    <Legend />
                    <Bar dataKey="defensiveRevives" name="Defensive Revives" stackId="revives" fill={chartColors.success} maxBarSize={48} />
                    <Bar dataKey="offensiveRevives" name="Offensive Revives" stackId="revives" fill={chartColors.info} maxBarSize={48} />
                    <Bar dataKey="outsideRevives" name="Outside Revives" stackId="revives" fill={chartColors.warning} maxBarSize={48} />
                    <Bar dataKey="failedRevives" name="Failed Revives" stackId="revives" fill={chartColors.error} maxBarSize={48} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <ResponsiveContainer width="100%" height={horizontalHeight(revivesRows.length, 240)}>
                  <BarChart
                    accessibilityLayer={false}
                    layout="vertical"
                    data={revivesRows}
                    margin={{ top: 8, right: 18, left: 0, bottom: 16 }}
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
                    <Legend />
                    <Bar dataKey="defensiveRevives" name="Defensive Revives" stackId="revives" fill={chartColors.success} />
                    <Bar dataKey="offensiveRevives" name="Offensive Revives" stackId="revives" fill={chartColors.info} />
                    <Bar dataKey="outsideRevives" name="Outside Revives" stackId="revives" fill={chartColors.warning} />
                    <Bar dataKey="failedRevives" name="Failed Revives" stackId="revives" fill={chartColors.error} />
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
                  margin={{ top: 8, right: 18, left: 0, bottom: 16 }}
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
                    margin={{ top: 8, right: 18, left: 0, bottom: 16 }}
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
                    <Legend />
                    <Bar dataKey="hospitalizations" name="Hospitalizations" stackId="tactics" fill={chartColors.primary} />
                    <Bar dataKey="defensiveHosps" name="Friendly Hosps" stackId="tactics" fill={chartColors.success} />
                    <Bar dataKey="retaliationHits" name="Retaliations" stackId="tactics" fill={chartColors.info} />
                    <Bar dataKey="groupAttacks" name="Group Attacks" stackId="tactics" fill={chartColors.secondary} />
                    <Bar dataKey="overseasAttacks" name="Overseas Hits" stackId="tactics" fill={chartColors.accent} />
                    <Bar dataKey="mugs" name="Mugs" stackId="tactics" fill={chartColors.warning} />
                    <Bar dataKey="stalemates" name="Stalemates" stackId="tactics" fill={chartColors.error} />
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
            Shows who is fighting equal-stat opponents (up to 3.0x Fair Fight) versus farming lower-stat targets.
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
                        formatter={(value) => [`${Number(value ?? 0).toFixed(2)}x`, 'Average Fair Fight']}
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
                          formatter={(v: unknown) => `${Number(v ?? 0).toFixed(2)}x`}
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
                      margin={{ top: 8, right: 24, left: 0, bottom: 16 }}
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
                        formatter={(value) => [`${Number(value ?? 0).toFixed(2)}x`, 'Average Fair Fight']}
                        contentStyle={chartTooltipStyle}
                        labelStyle={chartTooltipTextStyle}
                        itemStyle={chartTooltipTextStyle}
                        cursor={{ fill: chartGridColor }}
                      />
                      <ReferenceLine x={3} stroke={chartColors.success} strokeDasharray="4 4" />
                      <Bar dataKey="avgFairFight" name="Avg Fair Fight" fill={chartColors.info} />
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
                      Average Fair Fight multiplier per active attacker, highest first.
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Member</th>
                        <th scope="col" className="text-right">Avg Fair Fight</th>
                        <th scope="col" className="text-right">War Wins</th>
                        <th scope="col" className="text-right">Valid Hits</th>
                      </tr>
                    </thead>
                    <tbody>
                      {fairFightRows.map(row => (
                        <tr key={row.attackerId}>
                          <th scope="row">{row.member}</th>
                          <td className="text-right ledger-num font-semibold">{row.avgFairFight.toFixed(2)}x</td>
                          <td className="text-right ledger-num">{formatInt(row.warWins)}</td>
                          <td className="text-right ledger-num">{formatInt(row.totalValid)}</td>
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
