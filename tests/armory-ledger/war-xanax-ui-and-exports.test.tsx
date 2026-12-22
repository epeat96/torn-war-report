import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { unzipSync, strFromU8 } from 'fflate';
import AttacksTable from '../../src/components/war/AttacksTable';
import { ReportCharts } from '../../src/components/war/ReportCharts';
import { WarChartsSuite } from '../../src/components/war/WarChartsSuite';
import type { MemberAttackMetrics, ReportData, ReportMeta } from '../../src/components/war/types';
import { buildWarCsvExport } from '../../src/lib/csv-war-report';
import { buildDiscordDispatch } from '../../src/lib/discord-dispatch';
import {
  buildWarPayoutWorkbookSheets,
  generateWarPayoutWorkbookArrayBuffer,
} from '../../src/lib/excel-war-payout-export';
import {
  calculatePayouts,
  createDefaultPayoutConfig,
  type PayoutMemberMetrics,
} from '../../src/lib/payout-engine';
import { TornApiError } from '../../src/lib/torn-client';
import {
  attachArmoryXanaxToMembers,
  buildWarArmoryXanaxAudit,
  type WarArmoryXanaxAudit,
} from '../../src/lib/war-armory-audit';
import type { ArmoryLedgerEvent } from '../../src/lib/armory-news-parser';

const FORBIDDEN_UI_JARGON =
  /\b(IndexedDB|localStorage|sessionStorage|client-only|API v1|API v2|deflate|Base41|Alphanumeric|columnar binary|QR v40-L|23,648-bit|WAI-ARIA|payload|codec|hydration|sanitized|semver)\b/i;

function parseCsv(csv: string): string[][] {
  return JSON.parse(
    execFileSync(
      'python3',
      [
        '-c',
        'import csv,io,json,sys; print(json.dumps(list(csv.reader(io.StringIO(sys.stdin.read().lstrip("\\ufeff"), newline="")))))',
      ],
      { input: csv, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 },
    ),
  );
}

const sampleMeta: ReportMeta = {
  ourFactionId: 55523,
  ourFactionName: 'Bridge Four',
  opposingFactionName: 'Sadeas Vanguard',
  factionMeanValidScore: 20,
  totalDefensiveHosps: 1,
  totalDefensiveRevives: 2,
  totalOffensiveRevives: 1,
};

function makeBaseMembers(): MemberAttackMetrics[] {
  return [
    {
      attackerId: 101,
      member: 'Kaladin',
      rank: 'Leader',
      total: 42,
      totalValid: 38,
      totalInvalid: 4,
      inside: 34,
      warWins: 28,
      verifiedAssists: 4,
      unverifiedAssists: 1,
      warLosses: 1,
      validOutside: 6,
      invalidOutside: 2,
      defensiveHosps: 1,
      defensiveRevives: 0,
      offensiveRevives: 0,
      validScore: 39.5,
      deviationPct: 97.5,
      losses: 3,
    },
    {
      attackerId: 102,
      member: 'Moash',
      rank: 'Member',
      total: 12,
      totalValid: 10,
      totalInvalid: 2,
      inside: 10,
      warWins: 8,
      verifiedAssists: 1,
      unverifiedAssists: 0,
      warLosses: 1,
      validOutside: 1,
      invalidOutside: 1,
      defensiveHosps: 0,
      defensiveRevives: 0,
      offensiveRevives: 0,
      validScore: 10.5,
      deviationPct: -47.5,
      losses: 5,
    },
    {
      attackerId: 103,
      member: 'Teft',
      rank: 'Officer',
      total: 18,
      totalValid: 16,
      totalInvalid: 2,
      inside: 16,
      warWins: 14,
      verifiedAssists: 2,
      unverifiedAssists: 0,
      warLosses: 0,
      validOutside: 2,
      invalidOutside: 0,
      defensiveHosps: 0,
      defensiveRevives: 2,
      offensiveRevives: 1,
      validScore: 21.0,
      deviationPct: 5.0,
      losses: 2,
    },
  ];
}

function makeSampleAudit(lookbackHours = 72): WarArmoryXanaxAudit {
  const warStart = 1_760_000_000;
  const warEnd = warStart + 48 * 3600;
  const events: ArmoryLedgerEvent[] = [
    {
      id: 'ev-1',
      timestamp: warStart - 10 * 3600,
      action: 'used',
      actorId: 102,
      actorName: 'Moash',
      targetId: null,
      targetName: null,
      attributedMemberId: 102,
      attributedMemberName: 'Moash',
      itemName: 'Xanax',
      itemKey: 'xanax',
      quantity: 3,
      rawText: "Moash used one of the faction's Xanax items",
    },
    {
      id: 'ev-2',
      timestamp: warStart + 2 * 3600,
      action: 'retrieved',
      actorId: 102,
      actorName: 'Moash',
      targetId: null,
      targetName: null,
      attributedMemberId: 102,
      attributedMemberName: 'Moash',
      itemName: 'Xanax',
      itemKey: 'xanax',
      quantity: 2,
      rawText: 'Moash retrieved 2x Xanax from the faction armory',
    },
    {
      id: 'ev-3',
      timestamp: warStart - 6 * 3600,
      action: 'used',
      actorId: 101,
      actorName: 'Kaladin',
      targetId: null,
      targetName: null,
      attributedMemberId: 101,
      attributedMemberName: 'Kaladin',
      itemName: 'Xanax',
      itemKey: 'xanax',
      quantity: 2,
      rawText: "Kaladin used one of the faction's Xanax items",
    },
    {
      id: 'ev-4',
      timestamp: warStart + 4 * 3600,
      action: 'given',
      actorId: 103,
      actorName: 'Teft',
      targetId: 101,
      targetName: 'Kaladin',
      attributedMemberId: 101,
      attributedMemberName: 'Kaladin',
      itemName: 'Xanax',
      itemKey: 'xanax',
      quantity: 1,
      rawText: 'Teft gave 1x Xanax to Kaladin',
    },
  ];
  return buildWarArmoryXanaxAudit(events, makeBaseMembers(), {
    warStart,
    warEnd,
    lookbackHours,
  });
}

function makeReportData(members: MemberAttackMetrics[]): ReportData {
  return {
    meta: { ...sampleMeta },
    attacks: {
      total: members.reduce((sum, m) => sum + m.total, 0),
      totalValid: members.reduce((sum, m) => sum + m.totalValid, 0),
      totalInvalid: members.reduce((sum, m) => sum + m.totalInvalid, 0),
      inside: members.reduce((sum, m) => sum + m.inside, 0),
      validOutside: members.reduce((sum, m) => sum + m.validOutside, 0),
      invalidOutside: members.reduce((sum, m) => sum + m.invalidOutside, 0),
      uniqueAttackers: members.length,
      members,
    },
    revives: {
      total: 3,
      successful: 3,
      failed: 0,
      uniqueRevivers: 1,
      members: [],
    },
  };
}

test('WarChartsSuite renders muted disabled Armory Xanax card with 1-click enable button when tracking is OFF', () => {
  const html = renderToStaticMarkup(
    <WarChartsSuite
      members={makeBaseMembers()}
      meta={sampleMeta}
      armoryTrackingEnabled={false}
      onEnableArmoryTracking={() => {}}
      sectionPrefix="test-charts"
    />,
  );

  assert.match(html, /data-jump-target="test-charts-armory-xanax"/);
  assert.match(html, /Armory Xanax/);
  assert.match(html, /id="test-charts-armory-xanax"/);
  assert.match(html, /turned off/i);
  assert.match(html, /Turn On Armory Tracking/);
  assert.match(html, /min-h-11/);
  // Should not show lookback controls or enabled table when OFF
  assert.doesNotMatch(html, /Load Armory Xanax/);
  assert.doesNotMatch(html, /View armory Xanax vs\. attacks table/);
  assert.doesNotMatch(html, FORBIDDEN_UI_JARGON);

  // Undefined armoryTrackingEnabled with onEnableArmoryTracking also renders disabled card
  const implicitOffHtml = renderToStaticMarkup(
    <WarChartsSuite
      members={makeBaseMembers()}
      meta={sampleMeta}
      onEnableArmoryTracking={() => {}}
    />,
  );
  assert.match(implicitOffHtml, /Turn On Armory Tracking/);

  // Existing callers passing no armory props do not render the Armory Xanax section
  const legacyCallerHtml = renderToStaticMarkup(
    <WarChartsSuite members={makeBaseMembers()} meta={sampleMeta} />,
  );
  assert.doesNotMatch(legacyCallerHtml, /Turn On Armory Tracking/);
  assert.doesNotMatch(legacyCallerHtml, /Armory Xanax vs\. Attacks/);
});

test('WarChartsSuite renders enabled Armory Xanax section with lookback presets, plain-English disclaimer, KPIs, and accessible table', () => {
  const audit = makeSampleAudit(48);
  const html = renderToStaticMarkup(
    <WarChartsSuite
      members={makeBaseMembers()}
      meta={sampleMeta}
      armoryTrackingEnabled={true}
      armoryXanaxAudit={audit}
      armoryXanaxFromCache={true}
      xanaxLookbackHours={48}
      onChangeLookbackHours={() => {}}
      onLoadWarArmoryXanax={() => {}}
      armoryPageHref="/armory"
      sectionPrefix="war"
    />,
  );

  // Placed right after Chart #4 ("Outside Hits & Xanax Energy Audit") and before Losses
  const outsideIdx = html.indexOf('Outside Hits &amp; Xanax Energy Audit');
  const armoryIdx = html.indexOf('Armory Xanax vs. Attacks');
  const lossesIdx = html.indexOf('Enemy Hits Taken &amp; War Losses');
  assert.ok(outsideIdx > -1 && armoryIdx > outsideIdx && lossesIdx > armoryIdx);

  // Jump-to button (preserves #charts URL hash)
  assert.match(html, /data-jump-target="war-armory-xanax"[^>]*>Armory Xanax<\/button>/);

  // Lookback preset buttons & custom input
  for (const preset of ['0h', '24h', '48h', '72h', '96h']) {
    assert.ok(html.includes(`>${preset}<`), `Expected lookback preset ${preset}`);
  }
  assert.match(html, /aria-pressed="true"[^>]*>48h</);
  assert.match(html, /min="0"[^>]*max="168"/);

  // Status pill, action button, and Armory page link
  assert.match(html, /Loaded from saved history/);
  assert.match(html, /Refresh/);
  assert.match(html, /href="\/armory"/);
  assert.match(html, /Load full faction history in Armory/);

  // Plain-English armory-only & OD disclaimer
  assert.match(html, /Only counts Xanax taken from the/);
  assert.match(html, /faction armory/);
  assert.match(html, /from 48 hours before war start through war end/);
  assert.match(html, /Personal Xanax is not tracked/);
  assert.match(html, /overdoses are not shown here/);
  assert.match(html, /check faction chat before drawing conclusions/i);

  // KPI strip
  assert.match(html, /Total Armory Xanax/);
  assert.match(html, /5 used · 3 pulled\/given/);
  assert.match(html, /Members Using Armory Xanax/);
  assert.match(html, /Avg Attacks \/ Xanax/);
  assert.match(html, /Below-Expected Count/);

  // Accessible details table ranked by Armory Xanax descending (Moash 5 before Kaladin 3)
  const armorySectionHtml = html.slice(armoryIdx, lossesIdx);
  assert.match(armorySectionHtml, /Armory Xanax \(Used \/ Pulled\)/);
  assert.match(armorySectionHtml, /Expected Attacks \(×10\)/);
  assert.match(armorySectionHtml, /Total Attacks/);
  assert.match(armorySectionHtml, /War Wins \+ Verified Assists/);
  assert.match(armorySectionHtml, /Attacks \/ Xan/);
  assert.match(armorySectionHtml, /Check in chat/);
  assert.match(armorySectionHtml, /On track/);
  assert.ok(armorySectionHtml.indexOf('Moash') > -1 && armorySectionHtml.indexOf('Kaladin') > -1);
  assert.ok(armorySectionHtml.indexOf('Moash') < armorySectionHtml.indexOf('Kaladin'));

  // Zero forbidden technical jargon
  assert.doesNotMatch(html, FORBIDDEN_UI_JARGON);
});

test('WarChartsSuite handles empty armory Xanax audit, loading state, permission error guidance, and ReportCharts forwards armory props', () => {
  const emptyAudit = buildWarArmoryXanaxAudit([], makeBaseMembers(), {
    warStart: 1_760_000_000,
    warEnd: 1_760_100_000,
    lookbackHours: 72,
  });

  const emptyHtml = renderToStaticMarkup(
    <WarChartsSuite
      members={makeBaseMembers()}
      meta={sampleMeta}
      armoryTrackingEnabled={true}
      armoryXanaxAudit={emptyAudit}
      armoryXanaxFromCache={false}
      xanaxLookbackHours={72}
    />,
  );
  assert.match(emptyHtml, /War window loaded/);
  assert.match(emptyHtml, /No faction armory Xanax was taken during this window\./);
  assert.match(emptyHtml, /from 72 hours before war start through war end/);
  assert.doesNotMatch(emptyHtml, FORBIDDEN_UI_JARGON);

  const loadingHtml = renderToStaticMarkup(
    <WarChartsSuite
      members={makeBaseMembers()}
      meta={sampleMeta}
      armoryTrackingEnabled={true}
      armoryXanaxLoading={true}
      onLoadWarArmoryXanax={() => {}}
    />,
  );
  assert.match(loadingHtml, /role="status"/);
  assert.match(loadingHtml, /Loading/i);
  assert.doesNotMatch(loadingHtml, FORBIDDEN_UI_JARGON);

  const permErr = new TornApiError('Missing armory news access.', {
    kind: 'no_faction_access',
    code: 7,
  });
  const errorHtml = renderToStaticMarkup(
    <WarChartsSuite
      members={makeBaseMembers()}
      meta={sampleMeta}
      armoryTrackingEnabled={true}
      armoryXanaxError={permErr}
      onLoadWarArmoryXanax={() => {}}
    />,
  );
  assert.match(errorHtml, /role="alert"/);
  assert.match(errorHtml, /Create scoped API key on Torn/);
  assert.match(errorHtml, /Not loaded yet/);
  assert.match(errorHtml, /Load Armory Xanax/);
  assert.doesNotMatch(errorHtml, FORBIDDEN_UI_JARGON);

  // ReportCharts accepts and forwards armory props cleanly
  const reportChartsHtml = renderToStaticMarkup(
    <ReportCharts
      members={makeBaseMembers()}
      meta={sampleMeta}
      defaultVisible={false}
      armoryTrackingEnabled={true}
      armoryXanaxAudit={emptyAudit}
      armoryXanaxFromCache={false}
      xanaxLookbackHours={72}
      onChangeLookbackHours={() => {}}
      onLoadWarArmoryXanax={() => {}}
      onEnableArmoryTracking={() => {}}
      armoryPageHref="/armory"
    />,
  );
  assert.match(reportChartsHtml, /Show charts/);
});

test('AttacksTable omits Armory Xanax columns when absent and auto-shows them with plain-English tooltips when present', () => {
  const baseMembers = makeBaseMembers();
  const offHtml = renderToStaticMarkup(
    <AttacksTable members={baseMembers} onExportCsv={() => {}} />,
  );
  assert.match(offHtml, /Choose columns \(15 of 20 shown\)/);
  assert.doesNotMatch(offHtml, /Armory Xanax/);
  assert.doesNotMatch(offHtml, /Attacks \/ Xan/);

  const enriched = attachArmoryXanaxToMembers(baseMembers, makeSampleAudit(72));
  const onHtml = renderToStaticMarkup(
    <AttacksTable members={enriched} onExportCsv={() => {}} />,
  );
  assert.match(onHtml, /Choose columns \(17 of 22 shown\)/);
  assert.match(onHtml, /Armory Xanax/);
  assert.match(onHtml, /Attacks \/ Xan/);
  assert.match(
    onHtml,
    /Xanax used from or pulled\/given from the faction armory during the selected pre-war and war window\. Does not include personal Xanax or overdoses\./,
  );
  assert.match(
    onHtml,
    /Total outgoing attacks divided by faction armory Xanax taken \(1 Xanax = 250 energy, about 10 standard attacks\)\./,
  );
  assert.match(onHtml, /title="3 used, 2 pulled\/given from armory"/);
  assert.match(onHtml, /title="2 used, 1 pulled\/given from armory"/);
  assert.match(onHtml, /14\.0/);
  assert.match(onHtml, /2\.4/);
  assert.doesNotMatch(onHtml, FORBIDDEN_UI_JARGON);
});

test('buildWarCsvExport includes Armory Xanax and Attacks / Xan columns only when armory data is present', async () => {
  const baseMembers = makeBaseMembers();
  const offCsv = buildWarCsvExport(makeReportData(baseMembers), 'War Off', 'attacks');
  const [offHeaders] = parseCsv(await offCsv.blob.text());
  assert.equal(offHeaders.includes('Armory Xanax'), false);
  assert.equal(offHeaders.includes('Attacks / Xan'), false);

  const enriched = attachArmoryXanaxToMembers(baseMembers, makeSampleAudit(72));
  const onCsv = buildWarCsvExport(makeReportData(enriched), 'War On', 'attacks');
  const [onHeaders, row1, row2, row3] = parseCsv(await onCsv.blob.text());
  assert.equal(onHeaders.includes('Armory Xanax'), true);
  assert.equal(onHeaders.includes('Attacks / Xan'), true);

  const rec1 = Object.fromEntries(onHeaders.map((h, i) => [h, row1[i]]));
  const rec2 = Object.fromEntries(onHeaders.map((h, i) => [h, row2[i]]));
  const rec3 = Object.fromEntries(onHeaders.map((h, i) => [h, row3[i]]));
  assert.equal(rec1['Armory Xanax'], '3');
  assert.equal(rec1['Attacks / Xan'], '14');
  assert.equal(rec2['Armory Xanax'], '5');
  assert.equal(rec2['Attacks / Xan'], '2.4');
  assert.equal(rec3['Armory Xanax'], '0');
  assert.equal(rec3['Attacks / Xan'], '');
});

test('Excel war payout export adds Armory Xanax columns only when armory Xanax data is provided', async () => {
  const payoutMembers: PayoutMemberMetrics[] = [
    {
      memberId: 101,
      memberName: 'Kaladin',
      warHits: 28,
      respect: 150,
      outsideHits: 6,
      verifiedAssists: 4,
      unverifiedAssists: 1,
      warLosses: 1,
      mugs: 0,
      hospitalizations: 20,
      friendlyRevives: 0,
      enemyRevives: 0,
      defensiveHosps: 1,
      avgFairFight: 2.7,
      lossesTaken: 3,
    },
    {
      memberId: 102,
      memberName: 'Moash',
      warHits: 8,
      respect: 40,
      outsideHits: 1,
      verifiedAssists: 1,
      unverifiedAssists: 0,
      warLosses: 1,
      mugs: 0,
      hospitalizations: 4,
      friendlyRevives: 0,
      enemyRevives: 0,
      defensiveHosps: 0,
      avgFairFight: 2.1,
      lossesTaken: 5,
    },
    {
      memberId: 103,
      memberName: 'Teft',
      warHits: 14,
      respect: 70,
      outsideHits: 2,
      verifiedAssists: 2,
      unverifiedAssists: 0,
      warLosses: 0,
      mugs: 0,
      hospitalizations: 8,
      friendlyRevives: 2,
      enemyRevives: 1,
      defensiveHosps: 0,
      avgFairFight: 2.4,
      lossesTaken: 2,
    },
  ];
  const config = createDefaultPayoutConfig({ grossBudget: 50_000_000 });
  const result = calculatePayouts(payoutMembers, config);

  // Without armory Xanax data
  const offSheets = buildWarPayoutWorkbookSheets(result, config);
  const offMemberHeader = (offSheets[1] as { data: Array<Array<{ value?: unknown } | null>> }).data[0];
  const offLabels = offMemberHeader.map(cell => cell?.value);
  assert.equal(offLabels.includes('Armory Xanax'), false);
  assert.equal(offLabels.includes('Attacks / Xan'), false);

  // With armoryXanaxAudit
  const audit = makeSampleAudit(72);
  const onSheets = buildWarPayoutWorkbookSheets(result, config, { armoryXanaxAudit: audit });
  const onMemberData = (onSheets[1] as { data: Array<Array<{ value?: unknown } | null>> }).data;
  const onLabels = onMemberData[0].map(cell => cell?.value);
  assert.equal(onLabels.includes('Armory Xanax'), true);
  assert.equal(onLabels.includes('Attacks / Xan'), true);

  const xanIdx = onLabels.indexOf('Armory Xanax');
  const ratioIdx = onLabels.indexOf('Attacks / Xan');
  assert.equal(onMemberData[1][xanIdx]?.value, 3);
  assert.equal(onMemberData[1][ratioIdx]?.value, 14);
  assert.equal(onMemberData[2][xanIdx]?.value, 5);
  assert.equal(onMemberData[2][ratioIdx]?.value, 2.4);
  assert.equal(onMemberData[3][xanIdx]?.value, 0);
  assert.equal(onMemberData[3][ratioIdx]?.value, '—');

  // Totals row sums Armory Xanax (3 + 5 + 0 = 8)
  const totalsRow = onMemberData[onMemberData.length - 1];
  assert.equal(totalsRow[xanIdx]?.value, 8);

  // Also generates a valid .xlsx archive
  const buffer = await generateWarPayoutWorkbookArrayBuffer(result, config, {
    armoryXanaxMembers: attachArmoryXanaxToMembers(makeBaseMembers(), audit),
  });
  const archive = unzipSync(new Uint8Array(buffer));
  const combined = [
    archive['xl/sharedStrings.xml'] ? strFromU8(archive['xl/sharedStrings.xml']) : '',
    strFromU8(archive['xl/worksheets/sheet2.xml']),
  ].join('\n');
  assert.match(combined, /Armory Xanax/);
  assert.match(combined, /Attacks \/ Xan/);
});

test('buildDiscordDispatch appends compact Xan column and Armory Xanax total only when armory data is present', () => {
  const baseMembers = makeBaseMembers();
  const offDispatch = buildDiscordDispatch(makeReportData(baseMembers));
  assert.ok(!offDispatch.fullText.includes('Armory Xanax:'));
  const offCodeBlock = offDispatch.fullText.match(/```\n([\s\S]*?)\n```/)?.[1] ?? '';
  assert.ok(!offCodeBlock.split('\n')[0].includes('Xan'));

  const enriched = attachArmoryXanaxToMembers(baseMembers, makeSampleAudit(72));
  const onDispatch = buildDiscordDispatch(makeReportData(enriched));
  assert.ok(onDispatch.fullText.includes('Armory Xanax: 8'));

  const onCodeBlock = onDispatch.fullText.match(/```\n([\s\S]*?)\n```/)?.[1] ?? '';
  const lines = onCodeBlock.split('\n');
  assert.ok(lines[0].includes('Xan'));
  for (const line of lines) {
    assert.equal(line.length, lines[0].length, 'all monospace table rows must remain aligned');
  }
  assert.match(lines[2], /Kaladin.*\b3$/);
  assert.match(lines[3], /Moash.*\b5$/);
  assert.match(lines[4], /Teft.*\b0$/);
});
