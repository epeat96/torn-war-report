import React from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend, CartesianGrid, ReferenceLine } from 'recharts';
import type { MemberAttackMetrics, ReportMeta } from './types';
import type { ScoringConfig } from '../../lib/warConfig';
import { scoreDeviation } from '../../lib/chart-score-contributions';
import { computeMemberAxisWidth } from '../../lib/war-chart-data';
import { chartColors, chartGridColor, chartTooltipStyle, chartTooltipTextStyle } from '../../lib/chart-theme';

interface DeviationChartProps {
  members: MemberAttackMetrics[];
  meta: ReportMeta;
  scoringConfig?: ScoringConfig;
}

const components = [
  { key: 'inside', label: 'War hits', color: chartColors.primary },
  { key: 'validOutside', label: 'Outside hits', color: chartColors.secondary },
  { key: 'defensiveRevives', label: 'Defensive revives', color: chartColors.success },
  { key: 'offensiveRevives', label: 'Offensive revives', color: chartColors.info },
  { key: 'defensiveHosps', label: 'Friendly hosps', color: chartColors.warning },
] as const;

export const DeviationChart: React.FC<DeviationChartProps> = ({ members, meta, scoringConfig }) => {
  const mean = meta.factionMeanValidScore ?? 0;
  const data = members.map(m => {
    const deviation = scoreDeviation(m, mean, scoringConfig);
    return { ...m, ...deviation };
  }).sort((a, b) => b.validScore - a.validScore);
  const hasAdjustment = data.some(m => m.reportedScoreAdjustment !== 0);
  const hasMeanReference = data.some(m => m.segments.meanReference !== 0);

  if (data.length === 0) {
    return (
      <div className="news-clipping p-6 text-center text-base-content/60">
        <h3 className="text-lg font-bold text-base-content mb-2 ">
          Scores Above or Below Average
        </h3>
        No scores yet.
      </div>
    );
  }

  const yWidth = computeMemberAxisWidth(data.map(m => m.member));
  const height = Math.max(360, data.length * 36 + 116);
  return (
    <div className="news-clipping p-4 sm:p-5">
      <h3 className="text-lg font-bold text-base-content mb-1">Scores Above or Below Average</h3>
      <p className="text-sm text-base-content/80 mb-4">
        Average score: {mean.toFixed(1)}. Bars show how far each member’s score is above or below this average. Everyone in the report counts, even members with zero points.
      </p>
      {hasAdjustment && <p className="text-sm text-warning mb-3">Some saved scores use older scoring rules.</p>}
      <div aria-hidden="true">
        <ResponsiveContainer width="100%" height={height}>
          <BarChart accessibilityLayer={false} layout="vertical" data={data} margin={{ top: 10, right: 15, left: 8, bottom: 24 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} horizontal={false} />
            <XAxis tick={{ fontSize: 12 }} type="number" stroke={chartColors.text} height={44} label={{ value: 'Points above or below average', position: 'insideBottom', offset: 0, fill: chartColors.text, fontSize: 12 }} />
            <YAxis dataKey="member" type="category" width={yWidth} stroke={chartColors.text} tick={{ fontSize: 12 }} />
            <Tooltip formatter={value => typeof value === 'number' ? `${value.toFixed(1)} pts` : value}
              contentStyle={chartTooltipStyle} labelStyle={chartTooltipTextStyle} itemStyle={chartTooltipTextStyle}
              cursor={{ fill: chartGridColor }} />
            <Legend wrapperStyle={{ paddingTop: 14 }} />
            <ReferenceLine x={0} stroke={chartColors.text} />
            {components.map(c => <Bar key={c.key} dataKey={`segments.${c.key}`} name={c.label} stackId="dev" fill={c.color} isAnimationActive={false} />)}
            {hasAdjustment && <Bar dataKey="segments.reportedScoreAdjustment" name="Older score adjustment" stackId="dev" fill={chartColors.error} isAnimationActive={false} />}
            {hasMeanReference && <Bar dataKey="segments.meanReference" name="Average for zero scores" stackId="dev" fill="var(--color-accent)" isAnimationActive={false} />}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <details className="mt-4">
        <summary className="cursor-pointer text-primary font-semibold py-2">View score details</summary>
        <div className="overflow-x-auto mt-3" tabIndex={0} role="region" aria-label="Score details">
          <table className="table table-sm">
            <caption className="text-left text-sm text-base-content/80 pb-2">Each pair shows score points / points above or below average.</caption>
            <thead><tr>
              <th scope="col">Member</th>
              {components.map(c => <th key={c.key} scope="col">{c.label} (score / difference)</th>)}
              {hasAdjustment && <th scope="col">Older score adjustment (score / difference)</th>}
              {hasMeanReference && <th scope="col">Average for zero scores (points)</th>}
              <th scope="col">Score</th><th scope="col">Difference (points)</th><th scope="col">Difference (%)</th>
            </tr></thead>
            <tbody>{data.map(m => <tr key={m.attackerId}>
              <th scope="row">{m.member}</th>
              {components.map(c => <td key={c.key}>{m.contributions[c.key].toFixed(1)} / {m.segments[c.key].toFixed(1)}</td>)}
              {hasAdjustment && <td>{m.reportedScoreAdjustment.toFixed(1)} / {m.segments.reportedScoreAdjustment.toFixed(1)}</td>}
              {hasMeanReference && <td>{m.segments.meanReference.toFixed(1)}</td>}
              <td>{m.validScore.toFixed(1)}</td><td>{m.deviationPoints.toFixed(1)}</td><td>{m.deviationPct.toFixed(1)}%</td>
            </tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  );
};
