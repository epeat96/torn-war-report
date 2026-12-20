import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  WarLedgerApp,
  buildPayoutRosterFromReport,
  deriveRosterPositions,
  recomputeWarReport,
  summarizeReportKpis,
  toScoringConfig,
  type RawWarDataset,
} from '../../src/components/war/WarLedgerApp';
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
      shareTier: '1.0x',
      deviationPct: 0,
      effectiveShares: 1.0,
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
    scoringConfig: createDefaultScoringConfig(['Warlord', 'Enforcer']),
    payoutState: {
      factionId: 91000,
      warId: 44812,
      financial: {
        gross: '10000000',
        expenses: '1000000',
        factionPercent: '10',
        customCutPercent: '0',
        customCutLabel: '',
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

test('initial disconnected Wire Desk renders API connect form, remember-key toggle, offline JSON import, and privacy drawer safely in SSR', () => {
  const html = renderToStaticMarkup(<WarLedgerApp initialPrivacyOpen />);

  assert.match(html, /Connect &amp; Pick a War/);
  assert.match(html, /Connect with Your Torn API Key/);
  assert.match(html, /Remember API key on this device/);
  assert.match(html, /Import JSON Snapshot/);
  assert.match(html, /Privacy &amp; Storage/);
  assert.match(html, /In-memory/);
  assert.match(html, /Clear all local data/i);
  assert.doesNotMatch(html, /Noir Syndicate vs\. Velvet Ledger/);
});

test('rendering WarLedgerApp with an imported JSON snapshot displays KPIs, Discord Dispatch, CSV/JSON exports, all 5 sections, tables, scoring, and local payouts', () => {
  const snapshot = makeSampleSnapshot(2);
  // Exercise snapshot JSON serialization & parsing round-trip before rendering
  const roundTripped = parseReportSnapshot(serializeReportSnapshot(snapshot));
  const html = renderToStaticMarkup(<WarLedgerApp initialSnapshot={roundTripped} />);

  // Headline & status stamps
  assert.match(html, /Noir Syndicate vs\. Velvet Ledger/);
  assert.match(html, /War #44812/);
  assert.match(html, /SNAPSHOT/);

  // Front-page 6-tile KPI grid & KpiTile explainer
  assert.match(html, /War Wins/);
  assert.match(html, /Verified Assists/);
  assert.match(html, /War Losses/);
  assert.match(html, /Valid Outside Hits/);
  assert.match(html, /Friendly \/ Enemy Revives/);
  assert.match(html, /Effective Shares/);
  assert.match(html, /How scores work/);

  // Export toolbar
  assert.match(html, /Copy Discord Dispatch/);
  assert.match(html, /Export Attacks CSV/);
  assert.match(html, /Export Revives CSV/);
  assert.match(html, /Export JSON Snapshot/);

  // Sticky section nav & all 5 target section IDs
  assert.match(html, /id="section-overview"/);
  assert.match(html, /id="section-attacks"/);
  assert.match(html, /id="section-revives"/);
  assert.match(html, /id="section-scoring"/);
  assert.match(html, /id="section-payouts"/);

  // Embedded child sections
  assert.match(html, /Show charts/);
  assert.match(html, /Vesper/);
  assert.match(html, /Marlowe/);
  assert.match(html, /Hospital &amp; Revives Report/);
  assert.match(html, /Scoring Rules/);
  assert.match(html, /Warlord/);
  assert.match(html, /Enforcer/);
  assert.match(html, /War Payouts/);
});

test('large rosters render numbered Copy Part 1/N buttons for Discord 2,000-char chunking', () => {
  const largeSnapshot = makeSampleSnapshot(45);
  const html = renderToStaticMarkup(<WarLedgerApp initialSnapshot={largeSnapshot} />);

  assert.match(html, /Copy Part 1\//);
  assert.match(html, /Copy Part 2\//);
  assert.match(html, /each ≤ 2,000 chars/);
});

test('live raw war dataset renders LIVE stamp, live assist classification, and Victory/Defeat accolades preview toggle', () => {
  const rawDataset = makeSampleRawDataset();
  const html = renderToStaticMarkup(<WarLedgerApp initialRawData={rawDataset} />);

  assert.match(html, /Shadow Press vs\. Iron Alibi/);
  assert.match(html, /dispatch-stamp dispatch-stamp-solid[^>]*>LIVE</);
  assert.match(html, /Victory Preview/);
  assert.match(html, /Defeat Preview/);
  assert.match(html, /Quartermaster/);
  assert.match(html, /Striker/);
});

test('recomputeWarReport recalculates valid scores, effective shares, KPIs, and payout roster immediately when ScoringConfig changes', () => {
  const rawDataset = makeSampleRawDataset();

  const defaultReport = recomputeWarReport(rawDataset, DEFAULT_SCORING_CONFIG);
  const defaultKpis = summarizeReportKpis(defaultReport);
  assert.equal(defaultKpis.warWins, 1);
  assert.equal(defaultKpis.verifiedAssists, 1);
  assert.equal(defaultKpis.warLosses, 1);
  assert.equal(defaultKpis.friendlyRevives, 1);

  const customConfig = toScoringConfig(
    {
      version: 1,
      weights: {
        ...DEFAULT_SCORING_CONFIG.weights,
        verifiedAssist: 4,
        warLoss: 0.5,
      },
      rankFloors: {
        Quartermaster: 1.5,
        Striker: 0,
      },
    },
    ['Quartermaster', 'Striker'],
  );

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
  // Corvo hits rank floor / higher tier and total effective shares reflect live recalculation
  assert.ok(corvoUpdated.effectiveShares >= 1.5);
  assert.ok(updatedKpis.totalEffectiveShares > 0);

  const payoutRoster = buildPayoutRosterFromReport(updatedReport);
  assert.equal(payoutRoster.length, 2);
  assert.equal(
    payoutRoster.find(p => p.attackerId === 101)?.effectiveShares,
    corvoUpdated.effectiveShares,
  );

  const positions = deriveRosterPositions([], updatedReport, customConfig);
  assert.deepEqual(positions, ['Quartermaster', 'Striker']);
});
