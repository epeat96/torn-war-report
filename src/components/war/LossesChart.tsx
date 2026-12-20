import { Icon } from '../ui/Icon';
import React from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import type { MemberAttackMetrics } from './types';
import { chartColors, chartGridColor, chartTooltipStyle, chartTooltipTextStyle } from '../../lib/chart-theme';

interface LossesChartProps {
  members: MemberAttackMetrics[];
}

export function LossesChart({ members }: LossesChartProps) {
  const filteredMembers = members.filter((m) => m.losses > 0).sort((a, b) => b.losses - a.losses);

  if (filteredMembers.length === 0) {
    return (
      <div className="theme-panel-raised p-6 text-center text-success">
        <h3 className="font-['Cinzel',serif] text-base md:text-lg font-bold text-error uppercase tracking-wider mb-4">
          <Icon name="shield" /> Hits taken
        </h3>
        No enemy hits taken.
      </div>
    );
  }

  const height = Math.max(200, filteredMembers.length * 36);

  return (
    <div className="theme-panel-raised p-3 sm:p-4">
      <h3 className="font-['Cinzel',serif] text-base md:text-lg font-bold text-error uppercase tracking-wider mb-4">
        <Icon name="shield" /> Hits taken
      </h3>
      <p className="text-sm text-base-content/80 mb-3">Enemy war hits taken by each member, highest first.</p>
      <div aria-hidden="true">
      <ResponsiveContainer width="100%" height={height}>
        <BarChart accessibilityLayer={false} layout="vertical" data={filteredMembers} margin={{ top: 10, right: 10, left: 0, bottom: 15 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} horizontal={false} />
          <XAxis tick={{ fontSize: 12 }} type="number" allowDecimals={false} stroke={chartColors.text} height={45} label={{ value: 'Hits taken', position: 'insideBottom', offset: -5, fill: chartColors.text, fontSize: 12 }} />
          <YAxis dataKey="member" type="category" width={80} stroke={chartColors.text} tick={{ fontSize: 12 }} />
          <Tooltip contentStyle={chartTooltipStyle} labelStyle={chartTooltipTextStyle} itemStyle={chartTooltipTextStyle} cursor={{ fill: chartGridColor }} />
          <Bar dataKey="losses" name="Hits taken" fill={chartColors.error} />
        </BarChart>
      </ResponsiveContainer>
      </div>
      <details className="mt-4">
        <summary className="cursor-pointer text-primary font-semibold py-2">View hit details</summary>
        <div className="overflow-x-auto mt-3" tabIndex={0} role="region" aria-label="Hit details">
          <table className="table table-sm">
            <caption className="text-left text-sm text-base-content/80 pb-2">Enemy war hits by member, highest first.</caption>
            <thead><tr><th scope="col">Member</th><th scope="col">Hits taken</th></tr></thead>
            <tbody>{filteredMembers.map(m => <tr key={m.attackerId}><th scope="row">{m.member}</th><td>{m.losses}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
