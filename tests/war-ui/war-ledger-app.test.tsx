import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  LAST_WAR_STORAGE_KEY,
  WarLedgerApp,
  WAR_REPORT_TABS,
  buildPayoutRosterFromReport,
  buildPayoutSectionKey,
  clearLastLoadedWarPointer,
  isSharedReadOnlyHash,
  loadLastLoadedWarPointer,
  parseLastLoadedWarPointer,
  recomputeWarReport,
  resolveWarPayoutKey,
  saveLastLoadedWarPointer,
  shouldAutoConnectWarLedger,
  shouldRestoreLastLoadedWar,
  summarizeReportKpis,
  toScoringConfig,
  type RawWarDataset,
  type WarReportTabId,
} from '../../src/components/war/WarLedgerApp';
import { PrivacyStorageControls } from '../../src/components/war/PrivacyStorageControls';
import type { ReportData } from '../../src/components/war/types';
import {
  SNAPSHOT_APP_ID,
  SNAPSHOT_VERSION,
  parseReportSnapshot,
  serializeReportSnapshot,
  type WarReportSnapshot,
} from '../../src/lib/report-snapshot';
import { createDefaultScoringConfig, DEFAULT_SCORING_CONFIG } from '../../src/lib/warConfig';
import type { RawAttack, RawRevive } from '../../src/lib/warMetrics';

function makeSampleSnapshot(memberCount = 2): WarReportSnapshot {
  const members = Array.from({ length: memberCount }, (_, idx) => {
    const id = 1001 + idx;
    return {
      attackerId: id,
      member: idx === 0 ? 'Vesper' : idx === 1 ? 'Marlowe' : `Operative_${idx + 1}`,
      rank: idx === 0 ? 'Warlord' : 'Enforcer',
      total: 14,
      totalValid: 12,
      totalInvalid: 2,
      inside: 10,
      warWins: 6,
      verifiedAssists: 2,
      unverifiedAssists: 1,
      warLosses: 1,
      lostWarAttacks: 1,
      lostWarScore: 0,
      validOutside: 2,
      invalidOutside: 2,
      defensiveHosps: 1,
      defensiveRevives: 2,
      offensiveRevives: 1,
      validScore: 16,
      deviationPct: 0,
      losses: 3,
    };
  });

  const report: ReportData = {
    warResult: 'victory',
    provenance: {
      version: 1,
      from: 1760000000,
      to: 1760086400,
      factionId: 91000,
      factionName: 'Noir Syndicate',
      warId: 44812,
      outcome: 'victory',
    },
    meta: {
      ourFactionId: 91000,
      ourFactionName: 'Noir Syndicate',
      opposingFactionName: 'Velvet Ledger',
      factionMeanValidScore: 16,
      totalDefensiveHosps: memberCount,
      totalDefensiveRevives: memberCount * 2,
      totalOffensiveRevives: memberCount,
    },
    attacks: {
      total: memberCount * 14,
      totalValid: memberCount * 12,
      totalInvalid: memberCount * 2,
      inside: memberCount * 10,
      validOutside: memberCount * 2,
      invalidOutside: memberCount * 2,
      uniqueAttackers: memberCount,
      members,
    },
    revives: {
      total: memberCount * 4,
      successful: memberCount * 3,
      failed: memberCount,
      uniqueRevivers: memberCount,
      members: members.map(m => ({
        reviverId: m.attackerId,
        member: m.member,
        total: 4,
        successful: 3,
        failed: 1,
        offensive: 1,
        defensive: 2,
        avgChancePct: 82.5,
      })),
    },
  };

  return {
    version: SNAPSHOT_VERSION,
    app: SNAPSHOT_APP_ID,
    exportedAt: '2026-12-20T12:00:00.000Z',
    report,
    scoringConfig: createDefaultScoringConfig(),
    payoutState: {
      factionId: 91000,
      warId: 44812,
      financial: {
        gross: '10000000',
        expenses: '1000000',
        factionPercent: '10',
        preferredFactionBase: 'after-expenses',
      },
      overrides: {},
      bonuses: {},
      enabledByMemberId: {},
      paidByMemberId: { '1001': true },
      updatedAt: 1760086500000,
    },
  };
}

function makeSampleRawDataset(): RawWarDataset {
  const attacks: RawAttack[] = [
    {
      id: 1,
      started: 1760000100,
      ended: 1760000105,
      attacker_id: 101,
      attacker_name: 'Corvo',
      attacker_faction_id: 77701,
      defender_id: 9001,
      defender_name: 'TargetOne',
      defender_faction_id: 88802,
      defender_faction_name: 'Iron Alibi',
      is_ranked_war: false,
      is_interrupted: false,
      is_raid: false,
      mod_war: 1,
      chain: 1,
      result: 'Assist',
      respect_gain: 0,
      mod_fair_fight: 3.0,
      mod_group: 1.0,
      mod_retaliation: 1.0,
      mod_overseas: 1.0,
      mod_chain: 1.0,
    },
    {
      id: 2,
      started: 1760000102,
      ended: 1760000108,
      attacker_id: 102,
      attacker_name: 'Sable',
      attacker_faction_id: 77701,
      defender_id: 9001,
      defender_name: 'TargetOne',
      defender_faction_id: 88802,
      defender_faction_name: 'Iron Alibi',
      is_ranked_war: true,
      is_interrupted: false,
      is_raid: false,
      mod_war: 2,
      chain: 2,
      result: 'Hospitalized',
      respect_gain: 4.5,
      mod_fair_fight: 3.0,
      mod_group: 1.25,
      mod_retaliation: 1.0,
      mod_overseas: 1.0,
      mod_chain: 1.0,
    },
    {
      id: 3,
      started: 1760000200,
      ended: 1760000204,
      attacker_id: 102,
      attacker_name: 'Sable',
      attacker_faction_id: 77701,
      defender_id: 9002,
      defender_name: 'TargetTwo',
      defender_faction_id: 88802,
      defender_faction_name: 'Iron Alibi',
      is_ranked_war: false,
      is_interrupted: false,
      is_raid: false,
      mod_war: 1,
      chain: 0,
      result: 'Lost',
      respect_gain: 0,
      mod_fair_fight: 1.0,
      mod_group: 1.0,
      mod_retaliation: 1.0,
      mod_overseas: 1.0,
      mod_chain: 1.0,
    },
  ];

  const revives: RawRevive[] = [
    {
      id: 50,
      timestamp: 1760000300,
      reviver_id: 101,
      reviver_name: 'Corvo',
      reviver_faction_id: 77701,
      target_id: 102,
      target_name: 'Sable',
      target_faction_id: 77701,
      target_faction_name: 'Shadow Press',
      success_chance: 90,
      result: 'success',
    },
  ];

  return {
    attacks,
    revives,
    ourFactionId: 77701,
    ourFactionName: 'Shadow Press',
    opposingFactionId: 88802,
    opposingFactionName: 'Iron Alibi',
    memberRoles: new Map([
      [101, 'Quartermaster'],
      [102, 'Striker'],
    ]),
    memberNames: new Map([
      [101, 'Corvo'],
      [102, 'Sable'],
    ]),
    warId: 55100,
    from: 1760000000,
    to: 1760010000,
    isLive: true,
    warResult: 'unknown',
  };
}

function assertTabSelectionState(html: string, activeTab: WarReportTabId) {
  assert.match(html, /role="tablist"[^>]*aria-label="War report sections"/);

  for (const tab of WAR_REPORT_TABS) {
    const isActive = tab.id === activeTab;
    const tabButtonRegex = new RegExp(
      `<button[^>]*role="tab"[^>]*id="tab-${tab.id}"[^>]*aria-selected="${isActive}"[^>]*aria-controls="panel-${tab.id}"[^>]*tabindex="${isActive ? '0' : '-1'}"`,
    );
    assert.match(
      html,
      tabButtonRegex,
      `Expected tab-${tab.id} to have aria-selected="${isActive}" and tabindex="${isActive ? '0' : '-1'}"`,
    );

    if (isActive) {
      assert.match(
        html,
        new RegExp(`id="tab-${tab.id}"[^>]*class="[^"]*min-h-11[^"]*bg-primary text-primary-content font-bold`),
        `Expected active tab-${tab.id} to include high-contrast styling and >= 44px touch target`,
      );
      assert.match(
        html,
        new RegExp(`role="tabpanel"[^>]*id="panel-${tab.id}"[^>]*aria-labelledby="tab-${tab.id}"[^>]*tabindex="0"`),
        `Expected active panel-${tab.id} to render with proper WAI-ARIA tabpanel attributes`,
      );
    } else {
      assert.doesNotMatch(
        html,
        new RegExp(`id="panel-${tab.id}"`),
        `Expected inactive panel-${tab.id} to be omitted when ${activeTab} is active`,
      );
    }
  }
}

test('initial disconnected Wire Desk renders API connect form, remember-key toggle, plain-English offline war file card, and privacy drawer with Close button safely in SSR', () => {
  const html = renderToStaticMarkup(<WarLedgerApp initialPrivacyOpen />);

  assert.match(html, /Connect &amp; Pick a War/);
  assert.match(html, /Connect with Your Torn API Key/);
  assert.match(html, /Remember API key on this device/);
  assert.match(html, /Open Saved War File/);
  assert.match(html, /aria-label="Open a saved war backup file"/);
  assert.match(html, /news-tearout self-start flex flex-col gap-4/);
  assert.doesNotMatch(html, /news-tearout[^"]*justify-between/);
  assert.match(html, /btn btn-outline w-full min-h-11 gap-2[^>]*>[\s\S]*Open Saved War File/);
  assert.match(html, /Privacy &amp; Storage/);
  assert.match(html, /Temporary/);
  assert.match(html, /aria-label="Close Privacy &amp; Saved Browser Data"[^>]*>Close</);
  assert.match(html, /Clear all local data/i);
  assert.doesNotMatch(html, /Local DB|Import JSON Snapshot|Export JSON Snapshot/);
  assert.doesNotMatch(html, /Noir Syndicate vs\. Velvet Ledger/);
  assert.doesNotMatch(html, /role="tablist"/);
});

test('default overview tab collapses Connect & Pick a War into a compact bar, renders uppercase outcome stamp, KPIs, exports, and awards while omitting inactive panels', () => {
  const snapshot = makeSampleSnapshot(2);
  // Exercise snapshot JSON serialization & parsing round-trip before rendering
  const roundTripped = parseReportSnapshot(serializeReportSnapshot(snapshot));
  const html = renderToStaticMarkup(<WarLedgerApp initialSnapshot={roundTripped} />);

  // Connection panel starts collapsed when a report is loaded
  assert.match(html, /aria-expanded="false"[^>]*>Change War \/ Connection</);
  assert.doesNotMatch(html, /Connect with Your Torn API Key/);

  // Compact matchup banner appears above the tablist
  const headlineIndex = html.indexOf('Noir Syndicate vs. Velvet Ledger');
  const tablistIndex = html.indexOf('role="tablist"');
  assert.ok(headlineIndex >= 0 && tablistIndex > headlineIndex, 'Expected matchup headline above tablist');

  assert.match(html, /War #44812/);
  assert.match(html, /SNAPSHOT/);
  // Outcome badge uses consistent uppercase broadsheet stamp styling
  assert.match(html, /dispatch-stamp[^>]*>VICTORY</);
  assert.doesNotMatch(html, />victory</);

  // Accessible tab semantics: overview active by default, other 4 panels omitted
  assertTabSelectionState(html, 'overview');

  // Front-page 6-tile KPI grid & KpiTile explainer
  assert.match(html, /War Wins/);
  assert.match(html, /Verified Assists/);
  assert.match(html, /War Losses/);
  assert.match(html, /Valid Outside Hits/);
  assert.match(html, /Friendly \/ Enemy Revives/);
  assert.match(html, /Active Members/);
  assert.doesNotMatch(html, /Effective Shares/);
  assert.match(html, /How scores work/);

  // Export toolbar & War Awards (plain-English backup copy)
  assert.match(html, /Copy Discord Dispatch/);
  assert.match(html, /Export Attacks CSV/);
  assert.match(html, /Export Revives CSV/);
  assert.match(html, /Save War Backup File/);
  assert.doesNotMatch(html, /Export JSON Snapshot/);
  assert.match(html, /Front-Page War Awards/);

  // Inactive tab contents are not stacked below overview
  assert.doesNotMatch(html, /War Charts/);
  assert.doesNotMatch(html, /Hospital &amp; Revives Report/);
  assert.doesNotMatch(html, /War Payouts/);
});

test('opted-in browser storage shows Browser saved badge and bordered Save in Browser button', () => {
  const snapshot = makeSampleSnapshot(2);
  const optedInDb = {
    isStorageOptedIn: () => true,
  } as unknown as Parameters<typeof WarLedgerApp>[0]['localDb'];

  const html = renderToStaticMarkup(
    <WarLedgerApp initialSnapshot={snapshot} localDb={optedInDb} />,
  );

  assert.match(html, /Browser saved/);
  assert.doesNotMatch(html, /Local DB/);
  assert.match(html, /btn btn-outline btn-sm min-h-11 gap-1\.5[^>]*>[\s\S]*Save in Browser/);
  assert.doesNotMatch(html, /Save Report Locally/);
});

test('switching tabs renders only the corresponding panel (charts auto-loaded without double-gating, attacks, revives, payouts) while keeping headline banner and hydrated payout state', () => {
  const snapshot = parseReportSnapshot(serializeReportSnapshot(makeSampleSnapshot(2)));

  // Charts tab auto-renders charts immediately without requiring a second "Show charts" click
  const chartsHtml = renderToStaticMarkup(<WarLedgerApp initialSnapshot={snapshot} initialTab="charts" />);
  assert.match(chartsHtml, /Noir Syndicate vs\. Velvet Ledger/);
  assertTabSelectionState(chartsHtml, 'charts');
  assert.match(chartsHtml, /War Charts/);
  assert.match(chartsHtml, /aria-expanded="true"[^>]*>Hide charts</);
  assert.match(chartsHtml, /Loading charts…/);
  assert.doesNotMatch(chartsHtml, />Show charts</);
  assert.doesNotMatch(chartsHtml, /Copy Discord Dispatch/);
  assert.doesNotMatch(chartsHtml, /War Payouts/);

  // Attacks & Assists tab
  const attacksHtml = renderToStaticMarkup(<WarLedgerApp initialSnapshot={snapshot} initialTab="attacks" />);
  assert.match(attacksHtml, /Noir Syndicate vs\. Velvet Ledger/);
  assertTabSelectionState(attacksHtml, 'attacks');
  assert.match(attacksHtml, /Vesper/);
  assert.match(attacksHtml, /Marlowe/);
  assert.doesNotMatch(attacksHtml, /War Charts/);
  assert.doesNotMatch(attacksHtml, /War Payouts/);

  // Revives tab
  const revivesHtml = renderToStaticMarkup(<WarLedgerApp initialSnapshot={snapshot} initialTab="revives" />);
  assert.match(revivesHtml, /Noir Syndicate vs\. Velvet Ledger/);
  assertTabSelectionState(revivesHtml, 'revives');
  assert.match(revivesHtml, /Hospital &amp; Revives Report/);
  assert.doesNotMatch(revivesHtml, /War Charts/);
  assert.doesNotMatch(revivesHtml, /War Payouts/);

  // Payouts tab (includes LocalPayoutSection hydrated with snapshot payoutState + collapsible Scoring Rules)
  const payoutsHtml = renderToStaticMarkup(<WarLedgerApp initialSnapshot={snapshot} initialTab="payouts" />);
  assert.match(payoutsHtml, /Noir Syndicate vs\. Velvet Ledger/);
  assertTabSelectionState(payoutsHtml, 'payouts');
  assert.match(payoutsHtml, /War Payouts/);
  assert.match(payoutsHtml, /value="10,000,000"/);
  assert.match(payoutsHtml, /1 \/ 2 paid/);
  assert.match(payoutsHtml, /Scoring Rules/);
  assert.doesNotMatch(payoutsHtml, /Share Tiers/);
  assert.doesNotMatch(payoutsHtml, /War Charts/);
  assert.doesNotMatch(payoutsHtml, /Hospital &amp; Revives Report/);
});

test('large rosters render numbered Copy Part 1/N buttons for Discord 2,000-char chunking', () => {
  const largeSnapshot = makeSampleSnapshot(45);
  const html = renderToStaticMarkup(<WarLedgerApp initialSnapshot={largeSnapshot} />);

  assert.match(html, /Copy Part 1\//);
  assert.match(html, /Copy Part 2\//);
  assert.match(html, /each ≤ 2,000 chars/);
});

test('live raw war dataset renders LIVE stamp, live assist classification, accolades preview toggle, and payout roster on payouts tab', () => {
  const rawDataset = makeSampleRawDataset();
  const overviewHtml = renderToStaticMarkup(<WarLedgerApp initialRawData={rawDataset} />);

  assert.match(overviewHtml, /Shadow Press vs\. Iron Alibi/);
  assert.match(overviewHtml, /dispatch-stamp dispatch-stamp-solid[^>]*>LIVE</);
  assert.match(overviewHtml, /Victory Preview/);
  assert.match(overviewHtml, /Defeat Preview/);

  const payoutsHtml = renderToStaticMarkup(<WarLedgerApp initialRawData={rawDataset} initialTab="payouts" />);
  assertTabSelectionState(payoutsHtml, 'payouts');
  assert.match(payoutsHtml, /Corvo/);
  assert.match(payoutsHtml, /Sable/);
  assert.match(payoutsHtml, /Scoring Rules/);
  assert.doesNotMatch(payoutsHtml, /Share Tiers|Rank Minimum/);
});

test('recomputeWarReport recalculates valid scores, KPIs, and payout roster immediately when ScoringConfig changes', () => {
  const rawDataset = makeSampleRawDataset();

  const defaultReport = recomputeWarReport(rawDataset, DEFAULT_SCORING_CONFIG);
  const defaultKpis = summarizeReportKpis(defaultReport);
  assert.equal(defaultKpis.warWins, 1);
  assert.equal(defaultKpis.verifiedAssists, 1);
  assert.equal(defaultKpis.warLosses, 1);
  assert.equal(defaultKpis.friendlyRevives, 1);
  assert.equal(defaultKpis.activeMembers, 2);
  assert.equal(defaultKpis.totalMembers, 2);

  const customConfig = toScoringConfig({
    version: 1,
    weights: {
      ...DEFAULT_SCORING_CONFIG.weights,
      verifiedAssist: 4,
      warLoss: 0.5,
    },
  });

  const updatedReport = recomputeWarReport(rawDataset, customConfig);
  const updatedKpis = summarizeReportKpis(updatedReport);
  const corvoDefault = defaultReport.attacks.members.find(m => m.attackerId === 101)!;
  const corvoUpdated = updatedReport.attacks.members.find(m => m.attackerId === 101)!;
  const sableUpdated = updatedReport.attacks.members.find(m => m.attackerId === 102)!;

  // Corvo: 1 verified assist (4 pts) + 1 friendly revive (1 pt) = 5 pts (was 2 pts)
  assert.equal(corvoDefault.validScore, 2);
  assert.equal(corvoUpdated.validScore, 5);
  // Sable: 1 war win (1 pt) + 1 war loss (0.5 pt) = 1.5 pts
  assert.equal(sableUpdated.validScore, 1.5);
  assert.equal(updatedKpis.activeMembers, 2);
  assert.equal(updatedKpis.factionMeanValidScore, 3.25);

  const payoutRoster = buildPayoutRosterFromReport(updatedReport);
  assert.equal(payoutRoster.length, 2);
  assert.equal(
    payoutRoster.find(p => p.attackerId === 101)?.validScore,
    corvoUpdated.validScore,
  );
});

test('auto-reconnect guards allow normal War Report routes when a key is saved and block shared snapshots, war movies, or missing keys', () => {
  // No key or blank key -> never auto-connect
  assert.equal(shouldAutoConnectWarLedger({ storedApiKey: null, hash: '' }), false);
  assert.equal(shouldAutoConnectWarLedger({ storedApiKey: '   ', hash: '' }), false);

  // Saved key on normal page or normal report tab hashes -> auto-connect
  assert.equal(shouldAutoConnectWarLedger({ storedApiKey: 'SAVED_KEY_123456', hash: '' }), true);
  assert.equal(shouldAutoConnectWarLedger({ storedApiKey: 'SAVED_KEY_123456', hash: '#overview' }), true);
  assert.equal(shouldAutoConnectWarLedger({ storedApiKey: 'SAVED_KEY_123456', hash: '#payouts' }), true);
  assert.equal(shouldAutoConnectWarLedger({ storedApiKey: 'SAVED_KEY_123456', hash: '#tab=attacks' }), true);

  // Shared read-only payout snapshots and war movie hashes -> never auto-connect
  for (const readOnlyHash of [
    '#share=z1.abc123',
    '#data=M3.XYZ999',
    '#movie=demo123',
    '#where-it-all-started',
    '#where-all-started',
    '#demo=24k',
    '#demo=diamond24k',
  ]) {
    assert.equal(isSharedReadOnlyHash(readOnlyHash), true, `Expected ${readOnlyHash} to be detected as read-only`);
    assert.equal(
      shouldAutoConnectWarLedger({ storedApiKey: 'SAVED_KEY_123456', hash: readOnlyHash }),
      false,
      `Expected auto-connect to stay disabled for ${readOnlyHash}`,
    );
  }

  // Active shared snapshot or movie state -> never auto-connect
  assert.equal(
    shouldAutoConnectWarLedger({ storedApiKey: 'SAVED_KEY_123456', hash: '', hasSharedSnapshot: true }),
    false,
  );
  assert.equal(
    shouldAutoConnectWarLedger({ storedApiKey: 'SAVED_KEY_123456', hash: '', hasSharedMovie: true }),
    false,
  );
});

test('last-loaded war pointer helpers round-trip safely in sessionStorage without ever storing secrets and skip shared links', () => {
  const store = new Map<string, string>();
  const mockSessionStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };

  assert.equal(loadLastLoadedWarPointer(mockSessionStorage), null);

  // Ranked war cache pointer
  assert.equal(
    saveLastLoadedWarPointer({ kind: 'war-cache', factionId: 12345, warId: 54830 }, mockSessionStorage),
    true,
  );
  const rawWarCache = store.get(LAST_WAR_STORAGE_KEY) ?? '';
  assert.doesNotMatch(rawWarCache, /apiKey/i);
  assert.deepEqual(loadLastLoadedWarPointer(mockSessionStorage), {
    kind: 'war-cache',
    factionId: 12345,
    warId: 54830,
  });

  // Saved report pointer strips unknown/secret fields if tampered
  assert.deepEqual(
    parseLastLoadedWarPointer(
      JSON.stringify({
        kind: 'saved-report',
        id: 'war:12345:44445',
        factionId: 12345,
        warId: 44445,
        apiKey: 'SHOULD_NEVER_KEEP',
      }),
    ),
    {
      kind: 'saved-report',
      id: 'war:12345:44445',
      factionId: 12345,
      warId: 44445,
    },
  );

  // Invalid / malformed entries return null
  assert.equal(parseLastLoadedWarPointer('not-json'), null);
  assert.equal(parseLastLoadedWarPointer(JSON.stringify({ kind: 'saved-report', id: '   ' })), null);
  assert.equal(parseLastLoadedWarPointer(JSON.stringify({ kind: 'war-cache', factionId: 0, warId: 10 })), null);

  // Restore guard allows normal routes and blocks shared links or pre-loaded reports
  const pointer = loadLastLoadedWarPointer(mockSessionStorage);
  assert.equal(shouldRestoreLastLoadedWar({ pointer, hash: '' }), true);
  assert.equal(shouldRestoreLastLoadedWar({ pointer, hash: '#attacks' }), true);
  assert.equal(shouldRestoreLastLoadedWar({ pointer, hash: '#data=M3.XYZ' }), false);
  assert.equal(shouldRestoreLastLoadedWar({ pointer, hash: '#movie=abc' }), false);
  assert.equal(shouldRestoreLastLoadedWar({ pointer, hash: '', hasInitialReport: true }), false);

  clearLastLoadedWarPointer(mockSessionStorage);
  assert.equal(loadLastLoadedWarPointer(mockSessionStorage), null);
});

test('payout section keys stay deterministic and strictly isolate different wars and custom windows', () => {
  const warA = buildPayoutSectionKey(91000, { warId: 54830, from: 1000, to: 2000 }, 1);
  const warB = buildPayoutSectionKey(91000, { warId: 44445, from: 1000, to: 2000 }, 1);
  assert.notEqual(warA, warB);
  assert.equal(warA, '91000:54830:1');
  assert.equal(warB, '91000:44445:1');

  const customA = resolveWarPayoutKey({ warId: null, from: 1000, to: 2000 });
  const customB = resolveWarPayoutKey({ warId: null, from: 3000, to: 4000 });
  assert.notEqual(customA, customB);
  assert.equal(customA, 'custom-1000-2000');
});

test('loaded war deduplicates header chrome, folds Change War / Connection into the top bar, uses non-sticky mobile tabs, and gives tabpanels top clearance', () => {
  const snapshot = makeSampleSnapshot(2);
  const html = renderToStaticMarkup(<WarLedgerApp initialSnapshot={snapshot} />);

  // War title, War #, and SNAPSHOT stamp appear once in the compact banner (never repeated in the top folio bar)
  assert.equal((html.match(/Noir Syndicate vs\. Velvet Ledger/g) ?? []).length, 1);
  assert.equal((html.match(/War #44812/g) ?? []).length, 1);
  assert.equal((html.match(/SNAPSHOT/g) ?? []).length, 1);

  // Redundant Faction / Opponent box is not stacked under the h1 matchup headline
  assert.doesNotMatch(html, /<dt[^>]*>Opponent<\/dt>/);

  // Tab bar is non-sticky on mobile (<640px) and sticky on sm+
  assert.match(html, /class="war-report-nav static! sm:sticky! sm:top-0! z-20"/);

  // Active tabpanel includes top padding, scroll-margin clearance, and clean z-index layering
  assert.match(
    html,
    /id="panel-overview"[^>]*class="[^"]*relative z-0 pt-5 sm:pt-6 scroll-mt-24 sm:scroll-mt-16/,
  );
});

test('Overview Revives KPI surfaces outside revives when meta.totalOutsideRevives > 0', () => {
  const snapshot = makeSampleSnapshot(2);
  snapshot.report.meta.totalOutsideRevives = 5;
  const html = renderToStaticMarkup(<WarLedgerApp initialSnapshot={snapshot} />);

  assert.match(html, /Outside revives: 5/);
  assert.equal(summarizeReportKpis(snapshot.report).outsideRevives, 5);
});

test('PrivacyStorageControls disables Remember API key toggle with plain-English note when no key is entered', () => {
  const emptyHtml = renderToStaticMarkup(
    <PrivacyStorageControls
      storageOptedIn={false}
      rememberApiKey={true}
      apiKeyMode={null}
      hasApiKey={false}
      onToggleStorageOptIn={() => {}}
      onToggleRememberApiKey={() => {}}
      onForgetApiKey={() => {}}
      onClearAllLocalData={() => {}}
    />,
  );

  assert.match(
    emptyHtml,
    /Enter or connect an API key first to remember it on this device\./,
  );
  const disabledToggleMatch = emptyHtml.match(/<input[^>]*id="privacy-storage-remember-key"[^>]*>/);
  assert.ok(disabledToggleMatch, 'Expected remember-key toggle input');
  assert.match(disabledToggleMatch[0], /\bdisabled(?:=""|\s|>)/);
  assert.doesNotMatch(disabledToggleMatch[0], /\bchecked(?:=""|\s|>)/);

  const activeHtml = renderToStaticMarkup(
    <PrivacyStorageControls
      storageOptedIn={false}
      rememberApiKey={true}
      apiKeyMode="device"
      hasApiKey={true}
      onToggleStorageOptIn={() => {}}
      onToggleRememberApiKey={() => {}}
      onForgetApiKey={() => {}}
      onClearAllLocalData={() => {}}
    />,
  );

  assert.doesNotMatch(
    activeHtml,
    /Enter or connect an API key first to remember it on this device\./,
  );
  const enabledToggleMatch = activeHtml.match(/<input[^>]*id="privacy-storage-remember-key"[^>]*>/);
  assert.ok(enabledToggleMatch, 'Expected remember-key toggle input when key exists');
  assert.doesNotMatch(enabledToggleMatch[0], /\bdisabled(?:=""|\s|>)/);
  assert.match(enabledToggleMatch[0], /\bchecked(?:=""|\s|>)/);
});

test('BaseLayout guards Cloudflare Web Analytics for production builds and skips localhost/loopback while keeping privacy disclosure', () => {
  const layoutPath = resolve(process.cwd(), 'src/layouts/BaseLayout.astro');
  const layout = readFileSync(layoutPath, 'utf8');

  assert.match(layout, /!import\.meta\.env\.DEV/);
  assert.match(layout, /host === 'localhost'/);
  assert.match(layout, /host === '127\.0\.0\.1'/);
  assert.match(layout, /host === '\[::1\]'/);
  assert.match(layout, /https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js/);
  assert.match(layout, /Privacy-first analytics:/);
});
