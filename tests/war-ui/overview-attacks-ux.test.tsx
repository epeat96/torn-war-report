import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import AttacksTable, {
  computeAttackTableFooter,
  computeDefaultVisibleColumns,
  filterAttackMembers,
} from '../../src/components/war/AttacksTable';
import {
  OverviewExecutiveSummary,
  formatScoringFormulaItems,
  summarizeExecutiveOverview,
} from '../../src/components/war/OverviewExecutiveSummary';
import { WarChartsSuite } from '../../src/components/war/WarChartsSuite';
import {
  WarLedgerApp,
  resolveSaveReportButtonState,
} from '../../src/components/war/WarLedgerApp';
import type {
  MemberAttackMetrics,
  ReportData,
  ReportMeta,
} from '../../src/components/war/types';
import type { SavedReportRecord } from '../../src/lib/local-db';
import {
  SNAPSHOT_APP_ID,
  SNAPSHOT_VERSION,
  type WarReportSnapshot,
} from '../../src/lib/report-snapshot';
import {
  buildFairFightRows,
  buildRespectRows,
  buildWarCombatRows,
} from '../../src/lib/war-chart-data';
import { createDefaultScoringConfig, type ScoringConfig } from '../../src/lib/warConfig';

const FORBIDDEN_UI_JARGON =
  /\b(IndexedDB|localStorage|sessionStorage|client-only|API v1|API v2|deflate|Base41|Alphanumeric|columnar binary|QR v40-L|23,648-bit|WAI-ARIA|payload|codec|hydration|sanitized|semver|UTC)\b/i;

function makeMember(overrides: Partial<MemberAttackMetrics> & { attackerId: number; member: string }): MemberAttackMetrics {
  return {
    rank: 'Member',
    total: 0,
    totalValid: 0,
    totalInvalid: 0,
    inside: 0,
    warWins: 0,
    verifiedAssists: 0,
    unverifiedAssists: 0,
    warLosses: 0,
    validOutside: 0,
    invalidOutside: 0,
    outsideLosses: 0,
    outsideNonChainWins: 0,
    outsideAssists: 0,
    warRespect: 0,
    chainBonusRespect: 0,
    outsideRespect: 0,
    totalRespect: 0,
    hospitalizations: 0,
    defensiveHosps: 0,
    defensiveRevives: 0,
    offensiveRevives: 0,
    outsideRevives: 0,
    failedRevives: 0,
    validScore: 0,
    deviationPct: -100,
    losses: 0,
    avgFairFight: 0,
    retaliationHits: 0,
    groupAttacks: 0,
    overseasAttacks: 0,
    chainBonusHits: 0,
    mugs: 0,
    stalemates: 0,
    ...overrides,
  };
}

function makeRichReport(): ReportData {
  const activeMembers: MemberAttackMetrics[] = [
    makeMember({
      attackerId: 2001,
      member: 'AceStriker',
      rank: 'Warlord',
      total: 46,
      totalValid: 44,
      totalInvalid: 2,
      inside: 42,
      warWins: 38,
      verifiedAssists: 4,
      unverifiedAssists: 0,
      warLosses: 0,
      validOutside: 0,
      invalidOutside: 2,
      outsideNonChainWins: 2,
      warRespect: 160.43,
      chainBonusRespect: 36.5,
      outsideRespect: 0,
      totalRespect: 196.93,
      hospitalizations: 30,
      defensiveHosps: 1,
      defensiveRevives: 0,
      offensiveRevives: 0,
      validScore: 42,
      deviationPct: 271.7,
      losses: 2,
      avgFairFight: 2.85,
      retaliationHits: 5,
      overseasAttacks: 3,
      mugs: 7,
    }),
    makeMember({
      attackerId: 2002,
      member: 'ChainMedic',
      rank: 'Officer',
      total: 20,
      totalValid: 20,
      totalInvalid: 0,
      inside: 18,
      warWins: 16,
      verifiedAssists: 2,
      unverifiedAssists: 0,
      warLosses: 0,
      validOutside: 0,
      invalidOutside: 0,
      warRespect: 72.1,
      totalRespect: 72.1,
      defensiveHosps: 2,
      defensiveRevives: 4,
      offensiveRevives: 1,
      validScore: 27,
      deviationPct: 138.9,
      losses: 4,
      avgFairFight: 2.45,
      retaliationHits: 2,
      overseasAttacks: 1,
      mugs: 1,
    }),
    makeMember({
      attackerId: 2003,
      member: 'OutsideWaster',
      rank: 'Member',
      total: 16,
      totalValid: 1,
      totalInvalid: 15,
      inside: 1,
      warWins: 1,
      verifiedAssists: 0,
      unverifiedAssists: 0,
      warLosses: 0,
      validOutside: 0,
      invalidOutside: 15,
      outsideNonChainWins: 15,
      warRespect: 3.5,
      totalRespect: 3.5,
      validScore: 1,
      deviationPct: -91.2,
      losses: 6,
      avgFairFight: 1.35,
      mugs: 0,
    }),
    makeMember({
      attackerId: 2004,
      member: 'ZeroHitGhost',
      rank: 'Member',
      total: 4,
      totalValid: 0,
      totalInvalid: 4,
      inside: 0,
      warWins: 0,
      invalidOutside: 4,
      outsideNonChainWins: 4,
      validScore: 0,
      deviationPct: -100,
      losses: 1,
      avgFairFight: 0,
    }),
    makeMember({
      attackerId: 2005,
      member: 'NoShowOne',
      rank: 'Recruit',
      validScore: 0,
      deviationPct: -100,
    }),
    makeMember({
      attackerId: 2006,
      member: 'NoShowTwo',
      rank: 'Recruit',
      validScore: 0,
      deviationPct: -100,
    }),
    makeMember({
      attackerId: 2007,
      member: 'NoShowThree',
      rank: 'Recruit',
      validScore: 0,
      deviationPct: -100,
    }),
    makeMember({
      attackerId: 2008,
      member: 'NoShowFour',
      rank: 'Recruit',
      validScore: 0,
      deviationPct: -100,
    }),
    makeMember({
      attackerId: 2009,
      member: 'NoShowFive',
      rank: 'Recruit',
      validScore: 0,
      deviationPct: -100,
    }),
    makeMember({
      attackerId: 2010,
      member: 'NoShowSix',
      rank: 'Recruit',
      validScore: 0,
      deviationPct: -100,
    }),
  ];

  const meanScore =
    activeMembers.reduce((sum, m) => sum + m.validScore, 0) / activeMembers.length;

  return {
    warResult: 'victory',
    provenance: {
      version: 1,
      from: 1760000000,
      to: 1760086400,
      factionId: 91000,
      factionName: 'Noir Syndicate',
      warId: 77889,
      outcome: 'victory',
    },
    meta: {
      ourFactionId: 91000,
      ourFactionName: 'Noir Syndicate',
      opposingFactionName: 'Velvet Ledger',
      factionMeanValidScore: meanScore,
      totalDefensiveHosps: 3,
      totalDefensiveRevives: 4,
      totalOffensiveRevives: 1,
      totalOutsideRevives: 0,
    },
    attacks: {
      total: 86,
      totalValid: 65,
      totalInvalid: 21,
      inside: 61,
      validOutside: 0,
      invalidOutside: 21,
      warRespect: 236.03,
      chainBonusRespect: 36.5,
      outsideRespect: 0,
      totalRespect: 272.53,
      uniqueAttackers: 4,
      members: activeMembers,
    },
    revives: {
      total: 6,
      successful: 5,
      failed: 1,
      uniqueRevivers: 1,
      members: [
        {
          reviverId: 2002,
          member: 'ChainMedic',
          total: 6,
          successful: 5,
          failed: 1,
          defensive: 4,
          offensive: 1,
          outside: 0,
          avgChancePct: 88.0,
        },
      ],
    },
  };
}

function makeSnapshotFromReport(report: ReportData, scoringConfig = createDefaultScoringConfig()): WarReportSnapshot {
  return {
    version: SNAPSHOT_VERSION,
    app: SNAPSHOT_APP_ID,
    exportedAt: '2026-12-20T12:00:00.000Z',
    report,
    scoringConfig,
  };
}

test('OverviewExecutiveSummary renders headline numbers, Top 3 performers, Needs Attention (0-hit expandable list + outside hitters), and active ScoringConfig formula in plain English', () => {
  const report = makeRichReport();
  const customScoring: ScoringConfig = {
    version: 1,
    weights: {
      warWin: 1,
      verifiedAssist: 0.5,
      unverifiedAssist: 0,
      warLoss: 0,
      validOutside: 1,
      defensiveRevive: 1,
      offensiveRevive: 2,
      defensiveHosp: 1,
    },
  };

  const summary = summarizeExecutiveOverview(report);
  assert.equal(summary.totalMembers, 10);
  assert.equal(summary.activeMembers, 3);
  assert.equal(summary.zeroWarHitMembers.length, 7);
  assert.equal(summary.totalRespect, 272.53);
  assert.equal(summary.totalOtherOutsideHits, 21);
  assert.equal(summary.topPerformers[0].member, 'AceStriker');
  assert.equal(summary.outsideHitters[0].member, 'OutsideWaster');
  assert.equal(summary.outsideHitters[0].otherOutsideHits, 15);
  assert.equal(summary.outsideHitters[0].warHits, 1);

  const formulaItems = formatScoringFormulaItems(customScoring);
  assert.ok(formulaItems.some(i => i.text === 'War Win = +1'));
  assert.ok(formulaItems.some(i => i.text === 'Verified Assist = +0.5'));
  assert.ok(formulaItems.some(i => i.text === 'Friendly Hosp = +1'));
  assert.ok(formulaItems.some(i => i.text === 'Offensive Revive = +2'));

  const html = renderToStaticMarkup(
    <OverviewExecutiveSummary
      report={report}
      scoringConfig={customScoring}
      rankedWarScore={{ ourScore: 1450, opposingScore: 980, isLive: false }}
    />,
  );

  // Headline strip
  assert.match(html, /Final War Score/);
  assert.match(html, /1,450 – 980/);
  assert.match(html, /Total Respect Earned/);
  assert.match(html, /272\.53/);
  assert.match(html, /3 active ·[\s\S]*7 with 0 war hits/);
  assert.match(html, /Other Outside Hits/);
  assert.match(html, />21</);

  // Top performers
  assert.match(html, /Top Performers/);
  assert.match(html, /#1/);
  assert.match(html, /AceStriker/);
  assert.match(html, /42 pts/);
  assert.match(html, /196\.93 respect/);

  // Needs Attention: 0 war hits (with expandable > 6 drawer) & Other Outside Hitters
  assert.match(html, /Needs Attention/);
  assert.match(html, /7 of 10[\s\S]*members had 0 war hits/);
  assert.match(html, /Show all 7 members with 0 war hits \(\+1 more\)/);
  assert.match(html, /OutsideWaster/);
  assert.match(html, /15 outside hits[\s\S]*1 war hit/);

  // Inline "How scores work" active formula
  assert.match(html, /How scores work/);
  assert.match(html, /War Win = \+1/);
  assert.match(html, /Verified Assist = \+0\.5/);
  assert.match(html, /Friendly Hosp = \+1/);
  assert.match(html, /Offensive Revive = \+2/);

  // Torn profile link in Top Performers / Needs Attention
  assert.match(html, /href="https:\/\/www\.torn\.com\/profiles\.php\?XID=2001"/);
  assert.doesNotMatch(html, FORBIDDEN_UI_JARGON);
});

test('WarLedgerApp Overview deduplicates KPIs, renders award stat numbers + secondary badge tooltips, and reflects Saved in Browser / Update Saved Copy button states', () => {
  const report = makeRichReport();
  const scoring = createDefaultScoringConfig();
  const snapshot = makeSnapshotFromReport(report, scoring);

  const optedInDb = {
    isStorageOptedIn: () => true,
  } as unknown as Parameters<typeof WarLedgerApp>[0]['localDb'];

  // 1. Unsaved state -> "Save in Browser"
  const unsavedHtml = renderToStaticMarkup(
    <WarLedgerApp initialSnapshot={snapshot} localDb={optedInDb} />,
  );
  assert.match(unsavedHtml, /Save in Browser/);
  assert.doesNotMatch(unsavedHtml, /Saved in Browser/);
  assert.doesNotMatch(unsavedHtml, /Update Saved Copy/);

  // Deduplicated KPIs: no redundant KpiTile labels ("Average score", "Our faction revives", "Other faction revives")
  assert.doesNotMatch(unsavedHtml, /<dt[^>]*>Average score<\/dt>/);
  assert.doesNotMatch(unsavedHtml, /<dt[^>]*>Our faction revives<\/dt>/);
  assert.doesNotMatch(unsavedHtml, /<dt[^>]*>Other faction revives<\/dt>/);
  assert.equal((unsavedHtml.match(/<dt[^>]*>Active Members<\/dt>/g) ?? []).length, 1);

  // Overview Awards show actual numeric stat values and secondary badge tooltips
  assert.match(unsavedHtml, /Front-Page War Awards/);
  assert.match(unsavedHtml, /<strong[^>]*>42 pts<\/strong>/);
  assert.match(unsavedHtml, /title="[^"]+:[^"]+\([^)]+\) — [^"]+"/);
  assert.match(unsavedHtml, /class="badge badge-outline badge-xs cursor-help">\+/);

  // 2. Already saved & unchanged -> "Saved in Browser"
  const savedRecord: SavedReportRecord = {
    id: 'saved:91000:77889',
    factionId: 91000,
    warId: 77889,
    name: 'Noir Syndicate vs Velvet Ledger',
    report,
    scoringConfig: scoring,
    updatedAt: 1760086500000,
  };
  const savedHtml = renderToStaticMarkup(
    <WarLedgerApp
      initialSnapshot={snapshot}
      localDb={optedInDb}
      initialSavedReports={[savedRecord]}
    />,
  );
  assert.match(savedHtml, /Saved in Browser/);
  assert.doesNotMatch(savedHtml, />Save in Browser</);

  // 3. Saved copy exists, but live or modified scoring -> "Update Saved Copy"
  const modifiedStatus = resolveSaveReportButtonState({
    activeReport: report,
    activeWarId: 77889,
    isLive: false,
    scoringConfig: {
      version: 1,
      weights: { ...scoring.weights, warWin: 2 },
    },
    savedReports: [savedRecord],
  });
  assert.equal(modifiedStatus.state, 'modified');
  assert.equal(modifiedStatus.label, 'Update Saved Copy');

  const liveStatus = resolveSaveReportButtonState({
    activeReport: report,
    activeWarId: 77889,
    isLive: true,
    scoringConfig: scoring,
    savedReports: [savedRecord],
  });
  assert.equal(liveStatus.state, 'modified');
  assert.equal(liveStatus.label, 'Update Saved Copy');

  const modifiedSnapshot = makeSnapshotFromReport(report, {
    version: 1,
    weights: { ...scoring.weights, warWin: 2 },
  });
  const updateHtml = renderToStaticMarkup(
    <WarLedgerApp
      initialSnapshot={modifiedSnapshot}
      localDb={optedInDb}
      initialSavedReports={[savedRecord]}
    />,
  );
  assert.match(updateHtml, /Update Saved Copy/);
  assert.doesNotMatch(unsavedHtml, FORBIDDEN_UI_JARGON);
});

test('AttacksTable hides all-zero optional columns by default while showing Other outside hits, Respect, and Avg Fair Fight; supports search, quick filters, Totals footer, and Torn profile links', () => {
  const members: MemberAttackMetrics[] = [
    makeMember({
      attackerId: 3001,
      member: 'AlphaWolf',
      rank: 'Leader',
      total: 25,
      totalValid: 20,
      totalInvalid: 5,
      inside: 20,
      warWins: 18,
      verifiedAssists: 2,
      unverifiedAssists: 0,
      warLosses: 0,
      validOutside: 0,
      invalidOutside: 5,
      defensiveHosps: 0,
      defensiveRevives: 0,
      offensiveRevives: 0,
      warRespect: 92.4,
      totalRespect: 92.4,
      avgFairFight: 2.6,
      mugs: 4,
      overseasAttacks: 2,
      retaliationHits: 3,
      validScore: 20,
      losses: 2,
    }),
    makeMember({
      attackerId: 3002,
      member: 'BetaScout',
      rank: 'Member',
      total: 10,
      totalValid: 10,
      totalInvalid: 0,
      inside: 10,
      warWins: 10,
      verifiedAssists: 0,
      unverifiedAssists: 0,
      warLosses: 0,
      validOutside: 0,
      invalidOutside: 0,
      defensiveHosps: 0,
      defensiveRevives: 0,
      offensiveRevives: 0,
      warRespect: 40.1,
      totalRespect: 40.1,
      avgFairFight: 2.2,
      mugs: 1,
      overseasAttacks: 0,
      retaliationHits: 1,
      validScore: 10,
      losses: 1,
    }),
    makeMember({
      attackerId: 3003,
      member: 'ZeroGamma',
      rank: 'Recruit',
      total: 3,
      totalValid: 0,
      totalInvalid: 3,
      inside: 0,
      warWins: 0,
      verifiedAssists: 0,
      unverifiedAssists: 0,
      warLosses: 0,
      validOutside: 0,
      invalidOutside: 3,
      defensiveHosps: 0,
      defensiveRevives: 0,
      offensiveRevives: 0,
      totalRespect: 0,
      avgFairFight: 0,
      validScore: 0,
      losses: 4,
    }),
  ];

  // Smart defaults: Other outside hits, Respect, Avg Fair Fight visible; 5 all-zero optional columns hidden
  const defaults = computeDefaultVisibleColumns(members);
  assert.equal(defaults.has('invalidOutside'), true);
  assert.equal(defaults.has('totalRespect'), true);
  assert.equal(defaults.has('avgFairFight'), true);
  assert.equal(defaults.has('unverifiedAssists'), false);
  assert.equal(defaults.has('validOutside'), false);
  assert.equal(defaults.has('defensiveHosps'), false);
  assert.equal(defaults.has('defensiveRevives'), false);
  assert.equal(defaults.has('offensiveRevives'), false);
  // Optional tactical columns hidden by default (toggleable in chooser)
  assert.equal(defaults.has('mugs'), false);
  assert.equal(defaults.has('overseasAttacks'), false);
  assert.equal(defaults.has('retaliationHits'), false);

  // Filter logic unit checks
  assert.equal(filterAttackMembers(members, { search: 'wolf', quickFilter: 'all' }).length, 1);
  assert.deepEqual(
    filterAttackMembers(members, { search: '', quickFilter: 'zero-war-hits' }).map(m => m.member),
    ['ZeroGamma'],
  );
  assert.deepEqual(
    filterAttackMembers(members, { search: '', quickFilter: 'below-average' }).map(m => m.member),
    ['ZeroGamma'],
  );
  assert.deepEqual(
    filterAttackMembers(members, { search: '', quickFilter: 'has-outside-hits' }).map(m => m.member),
    ['AlphaWolf', 'ZeroGamma'],
  );

  // Footer totals & averages unit check
  const footer = computeAttackTableFooter(members);
  assert.equal(footer.memberCount, 3);
  assert.equal(footer.warWins, 28);
  assert.equal(footer.invalidOutside, 8);
  assert.equal(Math.round((footer.totalRespect ?? 0) * 100) / 100, 132.5);
  assert.equal(Math.round((footer.meanAvgFairFight ?? 0) * 100) / 100, 2.4);
  assert.equal(footer.totalValidScore, 30);
  assert.equal(footer.meanValidScore, 10);
  assert.equal(footer.losses, 7);

  // Full SSR render checks
  const html = renderToStaticMarkup(
    <AttacksTable members={members} onExportCsv={() => {}} />,
  );

  assert.match(html, /Choose columns \(10 of 20 shown\)/);
  assert.match(html, /aria-label="Search members"/);
  assert.match(html, /aria-label="Quick member filters"/);
  assert.match(html, />All</);
  assert.match(html, />0 war hits</);
  assert.match(html, />Below average</);
  assert.match(html, />Has outside hits</);
  assert.match(html, /Showing 3 of 3 members/);

  // Visible columns rendered in table header & body
  assert.match(html, /Other outside hits/);
  assert.match(html, /Respect/);
  assert.match(html, /Avg Fair Fight/);
  assert.match(html, /92\.40/);
  assert.match(html, /2\.60x/);

  // Toggleable columns present in column chooser
  assert.match(html, /<span>Mugs<\/span>/);
  assert.match(html, /<span>Overseas Hits<\/span>/);
  assert.match(html, /<span>Retaliations<\/span>/);
  assert.match(html, /<span>Unverified Assists<\/span>/);
  assert.match(html, /<span>Outside hits \(chain\)<\/span>/);

  // Totals / Avg footer row (<tfoot>)
  assert.match(html, /<tfoot>[\s\S]*Totals \/ Avg[\s\S]*132\.50[\s\S]*2\.40x[\s\S]*30\.0[\s\S]*avg 10\.0[\s\S]*<\/tfoot>/);

  // Clickable Torn profile links
  assert.match(html, /href="https:\/\/www\.torn\.com\/profiles\.php\?XID=3001" target="_blank" rel="noopener noreferrer"/);
  assert.match(html, /href="https:\/\/www\.torn\.com\/profiles\.php\?XID=3003" target="_blank" rel="noopener noreferrer"/);

  // Filtered SSR state shows matching count & filtered rows only
  const zeroHitHtml = renderToStaticMarkup(
    <AttacksTable members={members} onExportCsv={() => {}} initialQuickFilter="zero-war-hits" />,
  );
  assert.match(zeroHitHtml, /Showing 1 of 3 members/);
  assert.match(zeroHitHtml, /ZeroGamma/);
  assert.doesNotMatch(zeroHitHtml, /AlphaWolf/);
  assert.doesNotMatch(html, FORBIDDEN_UI_JARGON);
});

test('WarChartsSuite Include 0-hit members toggle defaults OFF and includes 0-hit roster members in War Combat, Respect, and Fair Fight charts when ON', () => {
  const meta: ReportMeta = {
    ourFactionId: 91000,
    opposingFactionName: 'Velvet Ledger',
    factionMeanValidScore: 10,
    totalDefensiveHosps: 0,
    totalDefensiveRevives: 0,
    totalOffensiveRevives: 0,
  };
  const members: MemberAttackMetrics[] = [
    makeMember({
      attackerId: 4001,
      member: 'ActiveFighter',
      inside: 12,
      warWins: 12,
      warRespect: 65.5,
      totalRespect: 65.5,
      avgFairFight: 2.75,
      validScore: 12,
    }),
    makeMember({
      attackerId: 4002,
      member: 'BenchwarmerZero',
      inside: 0,
      warWins: 0,
      totalRespect: 0,
      avgFairFight: 0,
      validScore: 0,
    }),
  ];

  // Data builder behavior: OFF by default, includes 0-hit member when ON
  assert.deepEqual(buildWarCombatRows(members).map(r => r.member), ['ActiveFighter']);
  assert.deepEqual(
    buildWarCombatRows(members, { includeZeroHitMembers: true }).map(r => r.member),
    ['ActiveFighter', 'BenchwarmerZero'],
  );

  assert.deepEqual(buildRespectRows(members).map(r => r.member), ['ActiveFighter']);
  assert.deepEqual(
    buildRespectRows(members, { includeZeroHitMembers: true }).map(r => r.member),
    ['ActiveFighter', 'BenchwarmerZero'],
  );

  assert.deepEqual(buildFairFightRows(members).map(r => r.member), ['ActiveFighter']);
  const ffAll = buildFairFightRows(members, { includeZeroHitMembers: true });
  assert.deepEqual(ffAll.map(r => r.member), ['ActiveFighter', 'BenchwarmerZero']);
  assert.equal(ffAll[1].avgFairFight, 0);

  // SSR render with default (OFF)
  const offHtml = renderToStaticMarkup(
    <WarChartsSuite members={members} meta={meta} sectionPrefix="zero-off" />,
  );
  assert.match(offHtml, /Include 0-hit members/);
  assert.match(offHtml, /\(1\)/);
  const offCombatStart = offHtml.indexOf('id="zero-off-combat"');
  const offScoreStart = offHtml.indexOf('id="zero-off-score"');
  const offRespectStart = offHtml.indexOf('id="zero-off-respect"');
  const offTacticsStart = offHtml.indexOf('id="zero-off-tactics"');
  const offFairFightStart = offHtml.indexOf('id="zero-off-fairfight-heading"');

  assert.doesNotMatch(offHtml.slice(offCombatStart, offScoreStart), /BenchwarmerZero/);
  assert.doesNotMatch(offHtml.slice(offRespectStart, offTacticsStart), /BenchwarmerZero/);
  assert.doesNotMatch(offHtml.slice(offFairFightStart), /BenchwarmerZero/);

  // SSR render with toggle ON
  const onHtml = renderToStaticMarkup(
    <WarChartsSuite
      members={members}
      meta={meta}
      sectionPrefix="zero-on"
      defaultIncludeZeroHitMembers={true}
    />,
  );
  const onCombatStart = onHtml.indexOf('id="zero-on-combat"');
  const onScoreStart = onHtml.indexOf('id="zero-on-score"');
  const onRespectStart = onHtml.indexOf('id="zero-on-respect"');
  const onTacticsStart = onHtml.indexOf('id="zero-on-tactics"');
  const onFairFightStart = onHtml.indexOf('id="zero-on-fairfight-heading"');

  assert.match(onHtml.slice(onCombatStart, onScoreStart), /BenchwarmerZero/);
  assert.match(onHtml.slice(onRespectStart, onTacticsStart), /BenchwarmerZero/);
  assert.match(onHtml.slice(onFairFightStart), /BenchwarmerZero/);
  // Fair Fight table shows em-dash for 0-hit member rather than misleading 0.00x
  assert.match(onHtml.slice(onFairFightStart), /BenchwarmerZero<\/th><td[^>]*>—<\/td>/);
  assert.doesNotMatch(onHtml, FORBIDDEN_UI_JARGON);
});
