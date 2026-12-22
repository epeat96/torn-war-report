import assert from 'node:assert/strict';
import test from 'node:test';
import { Writable } from 'node:stream';
import { renderToPipeableStream, renderToStaticMarkup } from 'react-dom/server';
import { WarLedgerApp, type RawWarDataset } from '../../src/components/war/WarLedgerApp';
import type { ReportData } from '../../src/components/war/types';
import {
  SNAPSHOT_APP_ID,
  SNAPSHOT_VERSION,
  type WarReportSnapshot,
} from '../../src/lib/report-snapshot';
import { createDefaultScoringConfig } from '../../src/lib/warConfig';

const FORBIDDEN_UI_JARGON =
  /\b(IndexedDB|localStorage|sessionStorage|Local DB|Persisted|client-only|API v1|API v2|deflate|Base41|Alphanumeric|columnar binary|QR v40-L|23,648-bit|WAI-ARIA|payload|codec|hydration|sanitized|semver)\b/i;

function renderFullHtml(element: React.ReactElement): Promise<string> {
  return new Promise((resolve, reject) => {
    let html = '';
    const stream = new Writable({
      write(chunk, _encoding, callback) {
        html += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
        callback();
      },
    });
    stream.on('finish', () => resolve(html));
    stream.on('error', reject);

    const { pipe } = renderToPipeableStream(element, {
      onAllReady() {
        pipe(stream);
      },
      onError(err) {
        reject(err);
      },
    });
  });
}

function makeSampleSnapshot(): WarReportSnapshot {
  const members = [
    {
      attackerId: 1001,
      member: 'Vesper',
      rank: 'Warlord',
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
    },
    {
      attackerId: 1002,
      member: 'Marlowe',
      rank: 'Enforcer',
      total: 10,
      totalValid: 8,
      totalInvalid: 2,
      inside: 8,
      warWins: 5,
      verifiedAssists: 1,
      unverifiedAssists: 1,
      warLosses: 1,
      lostWarAttacks: 1,
      lostWarScore: 0,
      validOutside: 1,
      invalidOutside: 1,
      defensiveHosps: 0,
      defensiveRevives: 1,
      offensiveRevives: 0,
      validScore: 11,
      deviationPct: -31.3,
      losses: 2,
    },
  ];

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
      factionMeanValidScore: 13.5,
      totalDefensiveHosps: 1,
      totalDefensiveRevives: 3,
      totalOffensiveRevives: 1,
    },
    attacks: {
      total: 24,
      totalValid: 20,
      totalInvalid: 4,
      inside: 18,
      validOutside: 3,
      invalidOutside: 3,
      uniqueAttackers: 2,
      members,
    },
    revives: {
      total: 4,
      successful: 3,
      failed: 1,
      uniqueRevivers: 2,
      members: [
        {
          reviverId: 1001,
          member: 'Vesper',
          total: 3,
          successful: 2,
          failed: 1,
          offensive: 1,
          defensive: 2,
          avgChancePct: 85,
        },
      ],
    },
  };

  return {
    version: SNAPSHOT_VERSION,
    app: SNAPSHOT_APP_ID,
    exportedAt: '2026-12-22T12:00:00.000Z',
    report,
    scoringConfig: createDefaultScoringConfig(),
  };
}

function makeSampleRawDataset(): RawWarDataset {
  return {
    attacks: [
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
        is_ranked_war: true,
        is_interrupted: false,
        is_raid: false,
        mod_war: 2,
        chain: 1,
        result: 'Hospitalized',
        respect_gain: 4.5,
        mod_fair_fight: 3.0,
        mod_group: 1.0,
        mod_retaliation: 1.0,
        mod_overseas: 1.0,
        mod_chain: 1.0,
      },
    ],
    revives: [],
    ourFactionId: 77701,
    ourFactionName: 'Shadow Press',
    opposingFactionId: 88802,
    opposingFactionName: 'Iron Alibi',
    memberRoles: new Map([[101, 'Striker']]),
    memberNames: new Map([[101, 'Corvo']]),
    warId: 55100,
    from: 1760000000,
    to: 1760010000,
    isLive: false,
    warResult: 'victory',
  };
}

test('WarLedgerApp renders unchecked pre-login Enable Armory Status & History Tracking toggle before login (default OFF)', () => {
  const html = renderToStaticMarkup(<WarLedgerApp />);

  assert.match(html, /Connect with Your Torn API Key/);
  assert.match(html, /Enable Armory Status &amp; History Tracking/);
  assert.match(
    html,
    /Optional\. Lets you check current armory stock, compare armory Xanax against war attacks, and save faction item history\. Uses extra Torn requests—leave off for the fastest War Report\./,
  );
  assert.doesNotMatch(
    html,
    /Also turn on browser saving \(required to load full armory history\)/,
  );

  const armoryLabelMatch = html.match(
    /<label[^>]*>(?:(?!<\/label>)[\s\S])*?Enable Armory Status &amp; History Tracking(?:(?!<\/label>)[\s\S])*?<\/label>/,
  );
  assert.ok(armoryLabelMatch, 'Expected label for Enable Armory Status & History Tracking');

  const armoryCheckboxMatch = armoryLabelMatch[0].match(/<input[^>]*type="checkbox"[^>]*>/);
  assert.ok(armoryCheckboxMatch, 'Expected checkbox input for Armory Status & History Tracking');
  assert.doesNotMatch(
    armoryCheckboxMatch[0],
    /\bchecked(?:=""|\s|>)/,
    'Expected pre-login Armory Tracking checkbox to default to unchecked (OFF)',
  );
  assert.doesNotMatch(
    armoryCheckboxMatch[0],
    /\bdisabled(?:=""|\s|>)/,
    'Expected pre-login Armory Tracking checkbox to be interactive before login',
  );
  assert.doesNotMatch(html, FORBIDDEN_UI_JARGON);
});

test('WarLedgerApp with an initial report loaded and Armory Tracking OFF renders muted Armory Xanax notice with Turn On Armory Tracking button and hides Armory Xanax columns in AttacksTable', async () => {
  const snapshot = makeSampleSnapshot();

  // Charts tab resolves lazy WarChartsSuite and shows the muted Armory Xanax notice + button
  const chartsHtml = await renderFullHtml(
    <WarLedgerApp initialSnapshot={snapshot} initialTab="charts" />,
  );
  assert.match(chartsHtml, /Armory Xanax vs\. Attacks/);
  assert.match(chartsHtml, /Turned off/);
  assert.match(chartsHtml, /Armory Xanax tracking is turned off to keep War Reports fast\./);
  assert.match(chartsHtml, /<button[^>]*>Turn On Armory Tracking<\/button>/);
  assert.doesNotMatch(chartsHtml, FORBIDDEN_UI_JARGON);

  // Attacks tab hides Armory Xanax and Attacks / Xan columns when Armory Tracking is OFF
  const attacksHtml = renderToStaticMarkup(
    <WarLedgerApp initialSnapshot={snapshot} initialTab="attacks" />,
  );
  assert.match(attacksHtml, /Vesper/);
  assert.match(attacksHtml, /Marlowe/);
  assert.doesNotMatch(attacksHtml, /Armory Xanax/);
  assert.doesNotMatch(attacksHtml, /Attacks \/ Xan/);
  assert.doesNotMatch(attacksHtml, FORBIDDEN_UI_JARGON);
});

test('WarLedgerApp with a live raw war dataset and Armory Tracking OFF renders muted Armory Xanax notice, hides Armory Xanax columns, and uses plain-English copy everywhere', async () => {
  const rawDataset = makeSampleRawDataset();

  const chartsHtml = await renderFullHtml(
    <WarLedgerApp initialRawData={rawDataset} initialTab="charts" baseUrl="/torn-war-report/" />,
  );
  assert.match(chartsHtml, /Armory Xanax vs\. Attacks/);
  assert.match(chartsHtml, /Turn On Armory Tracking/);
  assert.doesNotMatch(chartsHtml, FORBIDDEN_UI_JARGON);

  const attacksHtml = renderToStaticMarkup(
    <WarLedgerApp initialRawData={rawDataset} initialTab="attacks" />,
  );
  assert.match(attacksHtml, /Corvo/);
  assert.doesNotMatch(attacksHtml, /Armory Xanax/);
  assert.doesNotMatch(attacksHtml, /Attacks \/ Xan/);
  assert.doesNotMatch(attacksHtml, FORBIDDEN_UI_JARGON);

  const privacyHtml = renderToStaticMarkup(<WarLedgerApp initialPrivacyOpen />);
  assert.doesNotMatch(privacyHtml, FORBIDDEN_UI_JARGON);
});
