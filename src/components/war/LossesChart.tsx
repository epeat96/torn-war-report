import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import type { MemberAttackMetrics } from './types';
import { buildLossesRows } from '../../lib/war-chart-data';
import { chartColors, chartGridColor, chartTooltipStyle, chartTooltipTextStyle } from '../../lib/chart-theme';

interface LossesChartProps {
  members: MemberAttackMetrics[];
}

export function LossesChart({ members }: LossesChartProps) {
  const rows = buildLossesRows(members);
  const hasOutsideLosses = rows.some(r => r.outsideLosses > 0);

  if (rows.length === 0) {
    return (
      <section className="news-clipping p-6 text-center text-success">
        <h3 className="text-lg font-bold text-error mb-2">
          Enemy Hits Taken &amp; War Losses
        </h3>
        No enemy hits taken or war losses recorded.
      </section>
    );
  }

  const longestName = rows.reduce((max, r) => Math.max(max, r.member.length), 8);
  const yWidth = Math.min(132, Math.max(88, longestName * 7 + 14));
  const height = Math.max(240, rows.length * 42 + 96);

  return (
    <section className="news-clipping p-4 sm:p-5">
      <h3 className="text-lg font-bold text-error mb-1">
        Enemy Hits Taken &amp; War Losses
      </h3>
      <p className="text-sm text-base-content/80 mb-3">
        Compares enemy war hits landed on our members with outgoing war losses (and outside losses if present), highest first.
      </p>
      <div aria-hidden="true">
        <ResponsiveContainer width="100%" height={height}>
          <BarChart
            accessibilityLayer={false}
            layout="vertical"
            data={rows}
            margin={{ top: 10, right: 16, left: 0, bottom: 16 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} horizontal={false} />
            <XAxis
              tick={{ fontSize: 12, fill: chartColors.text }}
              type="number"
              allowDecimals={false}
              stroke={chartColors.text}
              height={42}
              label={{
                value: 'Hits taken / losses',
                position: 'insideBottom',
                offset: -4,
                fill: chartColors.text,
                fontSize: 12,
              }}
            />
            <YAxis
              dataKey="member"
              type="category"
              width={yWidth}
              stroke={chartColors.text}
              tick={{ fontSize: 12, fill: chartColors.text }}
            />
            <Tooltip
              contentStyle={chartTooltipStyle}
              labelStyle={chartTooltipTextStyle}
              itemStyle={chartTooltipTextStyle}
              cursor={{ fill: chartGridColor }}
            />
            <Legend wrapperStyle={{ paddingTop: 12 }} />
            <Bar dataKey="enemyHitsTaken" name="Enemy Hits Taken" fill={chartColors.error} isAnimationActive={false} />
            <Bar dataKey="outgoingWarLosses" name="Outgoing War Losses" fill={chartColors.copper} isAnimationActive={false} />
            {hasOutsideLosses && (
              <Bar dataKey="outsideLosses" name="Outside Losses (Xan)" fill={chartColors.warning} isAnimationActive={false} />
            )}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <details className="mt-4">
        <summary className="cursor-pointer text-primary font-semibold py-2">
          View losses &amp; hits taken table
        </summary>
        <div className="overflow-x-auto mt-3" tabIndex={0} role="region" aria-label="Losses and hits taken details">
          <table className="table table-sm">
            <caption className="text-left text-sm text-base-content/80 pb-2">
              Enemy war hits taken, outgoing war losses, and outside losses by member.
            </caption>
            <thead>
              <tr>
                <th scope="col">Member</th>
                <th scope="col" className="text-right">Enemy Hits Taken</th>
                <th scope="col" className="text-right">Outgoing War Losses</th>
                <th scope="col" className="text-right">Outside Losses</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.attackerId}>
                  <th scope="row">{r.member}</th>
                  <td className="text-right ledger-num font-semibold">{r.enemyHitsTaken}</td>
                  <td className="text-right ledger-num">{r.outgoingWarLosses}</td>
                  <td className="text-right ledger-num">{r.outsideLosses}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
