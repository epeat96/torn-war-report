import { Icon } from '../ui/Icon';
import type { ReportMeta } from './types';
import { tableControlFocus } from '../../lib/table-accessibility-controls';

export function KpiTile({ meta }: { meta: ReportMeta }) {
  return (
    <div className="space-y-2">
      <dl className="news-ledger-strip w-full">
        <div className="news-ledger-cell space-y-1">
          <dt className="news-byline flex items-center gap-1.5">
            <span aria-hidden="true"><Icon name="swords" /></span>
            <span>Average score</span>
          </dt>
          <dd className="text-2xl font-bold text-base-content ledger-num">{(meta.factionMeanValidScore ?? 0).toFixed(1)}</dd>
        </div>
        <div className="news-ledger-cell space-y-1">
          <dt className="news-byline flex items-center gap-1.5">
            <span aria-hidden="true"><Icon name="heart" /></span>
            <span>Hospitalized teammates</span>
          </dt>
          <dd className="text-2xl font-bold text-base-content ledger-num">{(meta.totalDefensiveHosps ?? 0).toLocaleString()}</dd>
        </div>
        <div className="news-ledger-cell space-y-1">
          <dt className="news-byline flex items-center gap-1.5">
            <span aria-hidden="true"><Icon name="shield" /></span>
            <span>Our faction revives</span>
          </dt>
          <dd className="text-2xl font-bold text-base-content ledger-num">{(meta.totalDefensiveRevives ?? 0).toLocaleString()}</dd>
        </div>
        <div className="news-ledger-cell space-y-1">
          <dt className="news-byline flex items-center gap-1.5">
            <span aria-hidden="true"><Icon name="bolt" /></span>
            <span>Other faction revives</span>
          </dt>
          <dd className="text-2xl font-bold text-base-content ledger-num">{(meta.totalOffensiveRevives ?? 0).toLocaleString()}</dd>
        </div>
      </dl>
      <details className="border border-[var(--theme-separator)] bg-base-100">
        <summary className={`cursor-pointer min-h-11 p-3 text-sm font-medium ${tableControlFocus}`}>How scores work</summary>
        <div className="p-3 pt-0 text-sm theme-prose space-y-2">
          <p>Average score includes all faction members in the report, even those with zero points. It sets each member’s score tier.</p>
          <p>Hospitalized teammates counts hits that put our own faction members in hospital. Revive counts include only successful revives.</p>
        </div>
      </details>
    </div>
  );
}
