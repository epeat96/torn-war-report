import { familyFactionLabel, opponentFactionLabel, type ReportFactionIdentity } from '../../lib/report-faction';

export function ReportFactions({ identity }: { identity: ReportFactionIdentity }) {
  return (
    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm min-w-0 py-2 border-b border-[var(--theme-separator)]">
      <div className="min-w-0 break-words [overflow-wrap:anywhere] sm:pr-4 sm:border-r sm:border-[var(--theme-separator)]">
        <dt className="news-byline">Faction</dt>
        <dd className="text-base font-semibold text-base-content mt-0.5">{familyFactionLabel(identity)}</dd>
      </div>
      <div className="min-w-0 break-words [overflow-wrap:anywhere] sm:pl-1">
        <dt className="news-byline">Opponent</dt>
        <dd className="text-base font-semibold text-base-content mt-0.5">{opponentFactionLabel(identity)}</dd>
      </div>
    </dl>
  );
}
