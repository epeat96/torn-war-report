/** Names are captured at generation time; never resolve saved reports against current membership. */
export interface ReportFactionIdentity {
  ourFactionId?: number | null;
  ourFactionName?: string | null;
  opposingFactionName?: string | null;
}

export function isFactionName(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 200;
}

export function familyFactionLabel(identity: ReportFactionIdentity): string {
  const id = identity.ourFactionId;
  if (!Number.isSafeInteger(id) || !id || id < 1) return 'Unknown faction';
  return isFactionName(identity.ourFactionName)
    ? identity.ourFactionName : 'Unknown faction';
}

export function opponentFactionLabel(identity: ReportFactionIdentity): string {
  return isFactionName(identity.opposingFactionName) ? identity.opposingFactionName : 'Unknown opponent';
}
