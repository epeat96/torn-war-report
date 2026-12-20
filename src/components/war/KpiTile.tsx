import { Icon } from '../ui/Icon';
import type { ReportMeta } from './types';
import { tableControlFocus } from '../../lib/table-accessibility-controls';

export function KpiTile({ meta }: { meta: ReportMeta }) {
  return (
    <div>
      <dl className="stats theme-panel-raised w-full">
        <div className="stat place-items-center sm:place-items-start">
          <div aria-hidden="true" className="stat-figure text-primary text-2xl"><Icon name="swords" /></div>
          <dt className="stat-title font-cinzel text-xs uppercase tracking-wider">Average score</dt>
          <dd className="stat-value text-primary text-2xl">{(meta.factionMeanValidScore ?? 0).toFixed(1)}</dd>
        </div>
        <div className="stat place-items-center sm:place-items-start">
          <div aria-hidden="true" className="stat-figure text-primary text-2xl"><Icon name="heart" /></div>
          <dt className="stat-title font-cinzel text-xs uppercase tracking-wider">Hospitalized teammates</dt>
          <dd className="stat-value text-primary text-2xl">{(meta.totalDefensiveHosps ?? 0).toLocaleString()}</dd>
        </div>
        <div className="stat place-items-center sm:place-items-start">
          <div aria-hidden="true" className="stat-figure text-primary text-2xl"><Icon name="shield" /></div>
          <dt className="stat-title font-cinzel text-xs uppercase tracking-wider">Our faction revives</dt>
          <dd className="stat-value text-primary text-2xl">{(meta.totalDefensiveRevives ?? 0).toLocaleString()}</dd>
        </div>
        <div className="stat place-items-center sm:place-items-start">
          <div aria-hidden="true" className="stat-figure text-primary text-2xl"><Icon name="bolt" /></div>
          <dt className="stat-title font-cinzel text-xs uppercase tracking-wider">Other faction revives</dt>
          <dd className="stat-value text-primary text-2xl">{(meta.totalOffensiveRevives ?? 0).toLocaleString()}</dd>
        </div>
      </dl>
      <details className="mt-2 rounded border border-base-content/10 bg-base-100">
        <summary className={`cursor-pointer min-h-11 p-3 text-sm ${tableControlFocus}`}>How scores work</summary>
        <div className="p-3 pt-0 text-sm space-y-2">
          <p>Average score includes all faction members in the report, even those with zero points. It sets each member’s score tier.</p>
          <p>Hospitalized teammates counts hits that put our own faction members in hospital. Revive counts include only successful revives.</p>
        </div>
      </details>
    </div>
  );
}
