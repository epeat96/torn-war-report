import { Icon } from '../ui/Icon';
import type { ReportMeta } from './types';
import { tableControlFocus } from '../../lib/table-accessibility-controls';

export function KpiTile({ meta }: { meta: ReportMeta }) {
  return (
    <div className="space-y-2">
      <dl className="stats news-clipping w-full p-0">
        <div className="stat place-items-center sm:place-items-start border-r border-[var(--theme-separator)]">
          <div aria-hidden="true" className="stat-figure text-primary text-xl"><Icon name="swords" /></div>
          <dt className="stat-title news-byline">Average score</dt>
          <dd className="stat-value text-primary text-2xl ledger-num">{(meta.factionMeanValidScore ?? 0).toFixed(1)}</dd>
        </div>
        <div className="stat place-items-center sm:place-items-start border-r border-[var(--theme-separator)]">
          <div aria-hidden="true" className="stat-figure text-secondary text-xl"><Icon name="heart" /></div>
          <dt className="stat-title news-byline">Hospitalized teammates</dt>
          <dd className="stat-value text-base-content text-2xl ledger-num">{(meta.totalDefensiveHosps ?? 0).toLocaleString()}</dd>
        </div>
        <div className="stat place-items-center sm:place-items-start border-r border-[var(--theme-separator)]">
          <div aria-hidden="true" className="stat-figure text-success text-xl"><Icon name="shield" /></div>
          <dt className="stat-title news-byline">Our faction revives</dt>
          <dd className="stat-value text-success text-2xl ledger-num">{(meta.totalDefensiveRevives ?? 0).toLocaleString()}</dd>
        </div>
        <div className="stat place-items-center sm:place-items-start">
          <div aria-hidden="true" className="stat-figure text-warning text-xl"><Icon name="bolt" /></div>
          <dt className="stat-title news-byline">Other faction revives</dt>
          <dd className="stat-value text-warning text-2xl ledger-num">{(meta.totalOffensiveRevives ?? 0).toLocaleString()}</dd>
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
