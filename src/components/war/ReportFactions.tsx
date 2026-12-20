import { familyFactionLabel, opponentFactionLabel, type ReportFactionIdentity } from '../../lib/report-faction';

export function ReportFactions({ identity }: { identity: ReportFactionIdentity }) {
  return (
    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm min-w-0">
      <div className="min-w-0 break-words [overflow-wrap:anywhere]">
        <dt className="font-semibold">Family faction</dt>
        <dd>{familyFactionLabel(identity)}</dd>
      </div>
      <div className="min-w-0 break-words [overflow-wrap:anywhere]">
        <dt className="font-semibold">Opponent</dt>
        <dd>{opponentFactionLabel(identity)}</dd>
      </div>
    </dl>
  );
}
