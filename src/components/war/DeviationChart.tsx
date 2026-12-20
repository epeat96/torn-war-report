import { Icon } from '../ui/Icon';
import React from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend, CartesianGrid, ReferenceLine } from 'recharts';
import type { MemberAttackMetrics, ReportMeta } from './types';
import { scoreDeviation } from '../../lib/chart-score-contributions';
import { chartColors, chartGridColor, chartTooltipStyle, chartTooltipTextStyle } from '../../lib/chart-theme';

interface DeviationChartProps {
  members: MemberAttackMetrics[];
  meta: ReportMeta;
}

const components = [
  { key: 'inside', label: 'War hits', color: chartColors.gold },
  { key: 'validOutside', label: 'Outside hits', color: chartColors.teal },
  { key: 'defensiveRevives', label: 'Our faction revives', color: chartColors.success },
  { key: 'offensiveRevives', label: 'Other faction revives', color: 'var(--color-secondary)' },
  { key: 'defensiveHosps', label: 'Hospitalized teammates', color: 'var(--color-warning)' },
] as const;

export const DeviationChart: React.FC<DeviationChartProps> = ({ members, meta }) => {
  const mean = meta.factionMeanValidScore ?? 0;
  const data = members.map(m => {
    const deviation = scoreDeviation(m, mean);
    return { ...m, ...deviation };
  }).sort((a, b) => b.validScore - a.validScore);
  const hasAdjustment = data.some(m => m.reportedScoreAdjustment !== 0);
  const hasMeanReference = data.some(m => m.segments.meanReference !== 0);

  if (data.length === 0) {
    return (
      <div className="theme-panel-raised p-6 text-center text-base-content/60">
        <h3 className="font-['Cinzel',serif] text-base md:text-lg font-bold text-primary uppercase tracking-wider mb-2">
          <Icon name="chart" /> Scores above or below average
        </h3>
        No scores yet.
      </div>
    );
  }

  const height = Math.max(350, data.length * 36 + 100);
  return (
    <div className="theme-panel-raised p-3 sm:p-4">
      <h3 className="font-['Cinzel',serif] text-base md:text-lg font-bold text-primary uppercase tracking-wider mb-2"><Icon name="chart" /> Scores above or below average</h3>
      <p className="text-sm text-base-content/80 mb-4">
        Average score: {mean.toFixed(1)}. Bars show how far each member’s score is above or below this average. Everyone in the report counts, even members with zero points.
      </p>
      {hasAdjustment && <p className="text-sm text-warning mb-3">Some saved scores use older scoring rules.</p>}
      <div aria-hidden="true">
        <ResponsiveContainer width="100%" height={height}>
          <BarChart accessibilityLayer={false} layout="vertical" data={data} margin={{ top: 10, right: 15, left: 0, bottom: 15 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} horizontal={false} />
            <XAxis tick={{ fontSize: 12 }} type="number" stroke={chartColors.text} height={45} label={{ value: 'Points above or below average', position: 'insideBottom', offset: -5, fill: chartColors.text, fontSize: 12 }} />
            <YAxis dataKey="member" type="category" width={90} stroke={chartColors.text} tick={{ fontSize: 12 }} />
            <Tooltip formatter={value => typeof value === 'number' ? `${value.toFixed(1)} pts` : value}
              contentStyle={chartTooltipStyle} labelStyle={chartTooltipTextStyle} itemStyle={chartTooltipTextStyle}
              cursor={{ fill: chartGridColor }} />
            <Legend />
            <ReferenceLine x={0} stroke={chartColors.text} />
            {components.map(c => <Bar key={c.key} dataKey={`segments.${c.key}`} name={c.label} stackId="dev" fill={c.color} />)}
            {hasAdjustment && <Bar dataKey="segments.reportedScoreAdjustment" name="Older score adjustment" stackId="dev" fill={chartColors.error} />}
            {hasMeanReference && <Bar dataKey="segments.meanReference" name="Average for zero scores" stackId="dev" fill="var(--color-accent)" />}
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
