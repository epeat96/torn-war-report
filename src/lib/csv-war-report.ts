import type { ReportData } from '../components/war/types';
import { createCsvBlob, type CsvCell } from './csv-export';
import { isFactionName, opponentFactionLabel } from './report-faction';

export function buildWarCsvExport(
  report: ReportData,
  reportName: string | null,
  kind: 'attacks' | 'revives',
  exportedAt = new Date(),
): { blob: Blob; filename: string } {
  const metadataHeaders = ['Report Name', 'Our Faction ID', 'Our Faction Name', 'Opposing Faction', 'Exported At (TCT)', 'Export Timezone'];
  const timestamp = exportedAt.toISOString();
  const metadata: CsvCell[] = [reportName ?? '', report.meta.ourFactionId,
    isFactionName(report.meta.ourFactionName) ? report.meta.ourFactionName : 'Unknown',
    opponentFactionLabel(report.meta), timestamp, 'TCT'];
  // Keep one rectangular CSV with its regular header first, for easy reimport.
  const hasArmoryXanax =
    kind === 'attacks' &&
    report.attacks.members.some(m => m.armoryXanaxTotal !== undefined);
  const headers = kind === 'attacks'
    ? ['Member', 'Rank', 'Total', 'Inside', 'War Wins', 'Verified Assists', 'Unverified Assists', 'War Losses',
      'Lost War Attacks', 'Lost War Points', 'Valid Outside', 'Invalid Outside',
      'Defensive Hosps', 'Defensive Revives', 'Offensive Revives', 'Valid Score',
      'Deviation %', 'Losses',
      ...(hasArmoryXanax ? ['Armory Xanax', 'Attacks / Xan'] : [])]
    : ['Member', 'Total Revives', 'Successful Revives', 'Offensive Revives',
      'Defensive Revives', 'Failed Revives', 'Avg Chance %'];
  const rows: CsvCell[][] = kind === 'attacks'
    ? report.attacks.members.map(m => [m.member, m.rank, m.total, m.inside,
      m.warWins ?? '', m.verifiedAssists ?? '', m.unverifiedAssists ?? '', m.warLosses ?? '',
      m.lostWarAttacks ?? '', m.lostWarScore ?? '',
      m.validOutside, m.invalidOutside, m.defensiveHosps, m.defensiveRevives,
      m.offensiveRevives, m.validScore, m.deviationPct, m.losses,
      ...(hasArmoryXanax ? [m.armoryXanaxTotal ?? '', m.attacksPerXanax ?? ''] : [])])
    : report.revives.members.map(m => [m.member, m.total, m.successful,
      m.offensive, m.defensive, m.failed, m.avgChancePct]);

  const identity = (reportName || report.meta.opposingFactionName)
    .normalize('NFKC').replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'report';
  return {
    blob: createCsvBlob([[...headers, ...metadataHeaders], ...rows.map(row => [...row, ...metadata])]),
    filename: `war_${kind}_faction-${report.meta.ourFactionId}_${identity}_${timestamp.replaceAll(/[:.]/g, '-')}.csv`,
  };
}
