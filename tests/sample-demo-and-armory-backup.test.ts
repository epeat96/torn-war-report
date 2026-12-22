import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { Writable } from 'node:stream';
import { renderToPipeableStream, renderToStaticMarkup } from 'react-dom/server';
import { ArmoryManagerApp } from '../src/components/armory/ArmoryManagerApp';
import { WarLedgerApp } from '../src/components/war/WarLedgerApp';
import {
  ARMORY_BACKUP_APP_ID,
  ARMORY_BACKUP_KIND,
  ARMORY_BACKUP_VERSION,
  createArmoryBackupBlob,
  parseArmoryBackup,
  serializeArmoryBackup,
} from '../src/lib/armory-backup';
import { buildArmoryReconciliation } from '../src/lib/armory-reconciliation';
import {
  createSampleArmoryDemo,
  createSampleWarReportData,
} from '../src/lib/sample-demo-data';
import { buildWarMovieReel } from '../src/lib/war-movie-timeline';

const FORBIDDEN_UI_JARGON =
  /\b(JSON|IndexedDB|localStorage|sessionStorage|Local DB|Persisted|client-only|API v1|API v2|deflate|Base41|Alphanumeric|columnar binary|QR v40-L|23,648-bit|WAI-ARIA|payload|codec|hydration|sanitized|semver|schema|UTC)\b/i;

function renderFullHtml(element: ReturnType<typeof createElement>): Promise<string> {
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

function stripHtmlAttributes(html: string): string {
  // Check visible copy (ignore `accept=".json,application/json"` HTML attribute on hidden file inputs)
  return html.replace(/<[^>]+>/g, ' ');
}

test('createSampleWarReportData produces realistic war metrics, attacks, revives, payouts, charts, War Movie, and Armory Xanax diversity', () => {
  const sample = createSampleWarReportData();

  assert.equal(sample.report.warResult, 'victory');
  assert.equal(sample.report.attacks.members.length, 16);
  assert.ok(sample.report.attacks.total > 200, 'Expected substantial attack volume');
  assert.ok(sample.report.attacks.inside > 180, 'Expected substantial ranked war hits');
  assert.ok(sample.report.attacks.validOutside > 20, 'Expected valid chain outside hits');
  assert.ok(sample.report.attacks.invalidOutside > 5, 'Expected non-chain outside hits');
  assert.ok(sample.report.revives.total > 15, 'Expected multiple war revives');
  assert.ok(sample.report.revives.members.length >= 3, 'Expected multiple revivers');
  assert.equal(sample.chains.length, 2, 'Expected completed sample chains');

  // Diversity: strong top hitters, high Fair Fight players, non-chain outside hitters, and 2-3 zero-hit slackers
  const zeroHitMembers = sample.report.attacks.members.filter(m => m.total === 0);
  assert.ok(
    zeroHitMembers.length >= 2 && zeroHitMembers.length <= 4,
    `Expected 2-4 zero-hit slackers, got ${zeroHitMembers.length}`,
  );

  const nonChainOutsideHitters = sample.report.attacks.members.filter(
    m => m.invalidOutside >= 4 && m.validOutside === 0,
  );
  assert.ok(
    nonChainOutsideHitters.length >= 2,
    `Expected at least 2 non-chain outside hitters, got ${nonChainOutsideHitters.length}`,
  );

  const highFairFightHitters = sample.report.attacks.members.filter(
    m => (m.avgFairFight ?? 0) >= 2.8 && (m.warWins ?? 0) >= 20,
  );
  assert.ok(highFairFightHitters.length >= 2, 'Expected strong Fair Fight top hitters');

  // Payout plan & financial breakdown are populated and balanced
  const payout = sample.report.payout;
  if (!payout) {
    assert.fail('Expected populated sample payout plan');
  }
  assert.ok(payout.budget > 1_000_000_000, 'Expected realistic $1B+ reward budget');
  assert.equal(payout.distribution.length, 16);
  const paidMembers = payout.distribution.filter(r => r.amount > 0);
  assert.ok(paidMembers.length >= 12, 'Expected active members to receive payouts');
  for (const slacker of zeroHitMembers) {
    const slackerRow: (typeof payout.distribution)[number] | undefined =
      payout.distribution.find(r => r.memberId === slacker.attackerId);
    assert.equal(slackerRow?.amount, 0, `Expected 0-hit slacker ${slacker.member} to get $0`);
  }

  // Armory Xanax audit works and surfaces both on-track and below-expected members
  assert.ok(sample.armoryXanaxAudit.summary.totalArmoryXanax > 25);
  assert.ok(sample.armoryXanaxAudit.summary.membersUsingArmoryXanax >= 10);
  assert.ok(
    sample.armoryXanaxAudit.summary.belowExpectedCount >= 2,
    'Expected at least 2 below-expected Xanax efficiency rows',
  );
  const onTrackRows = sample.armoryXanaxAudit.rows.filter(r => r.status === 'on-track');
  assert.ok(onTrackRows.length >= 8, 'Expected on-track Armory Xanax members');

  // Raw attacks build a full War Movie reel without errors
  const reel = buildWarMovieReel({
    attacks: sample.rawDataset.attacks,
    ourFactionId: sample.rawDataset.ourFactionId,
    ourFactionName: sample.rawDataset.ourFactionName,
    opposingFactionId: sample.rawDataset.opposingFactionId,
    opposingFactionName: sample.rawDataset.opposingFactionName,
    warId: sample.rawDataset.warId,
    warStart: sample.rawDataset.from,
    warEnd: sample.rawDataset.to,
    warTarget: sample.warTarget,
    warResult: sample.rawDataset.warResult,
    isLive: false,
  });
  assert.ok(reel.hits.length > 200, 'Expected rich War Movie hit timeline');
  assert.ok(reel.totalDurationSec > 10, 'Expected playable War Movie duration');
});

test('createSampleArmoryDemo reconciles cleanly with buildArmoryReconciliation including combat-consumed Flash Grenades', () => {
  const demo = createSampleArmoryDemo();

  assert.ok(demo.snapshot.items.length >= 15, 'Expected diverse armory inventory');
  assert.equal(demo.snapshot.memberBalances.length, 16);
  assert.ok(demo.snapshot.totalArmoryWorth > 1_000_000_000);
  assert.ok(demo.snapshot.totalLoaned > 10, 'Expected active weapon/armor/temp loans');
  assert.ok(demo.ledgerEvents.length > 50, 'Expected rich armory history ledger');
  assert.equal(demo.ledgerMeta.fullHistoryComplete, true);

  const reconciliation = buildArmoryReconciliation(
    demo.ledgerEvents,
    demo.snapshot,
    demo.ledgerMeta,
  );

  assert.equal(reconciliation.summary.fullHistoryComplete, true);
  assert.equal(reconciliation.summary.unclassifiedCount, 0);

  // Every tracked item reconciles cleanly (no negative implied starting stock / needs-review)
  const needsReview = reconciliation.items.filter(row => row.status === 'needs-review');
  assert.deepEqual(
    needsReview.map(r => r.itemName),
    [],
    'Expected every sample armory item to reconcile cleanly',
  );

  // Verify Xanax, Medical, Weapons/Armor loans, and combat-consumed Flash Grenades are all present
  const xanaxRow = reconciliation.items.find(r => r.itemKey === 'xanax');
  assert.ok(xanaxRow && xanaxRow.used > 0 && xanaxRow.retrievedOrGiven > 0 && xanaxRow.deposited > 0);
  assert.equal(xanaxRow.status, 'reconciled');

  const fakRow = reconciliation.items.find(r => r.itemKey === 'first aid kit');
  assert.ok(fakRow && fakRow.used > 0 && fakRow.deposited > 0);
  assert.equal(fakRow.status, 'reconciled');

  const armaliteRow = reconciliation.items.find(r => r.itemKey === 'armalite m-15a4');
  assert.ok(armaliteRow && armaliteRow.loaned > 0 && armaliteRow.returned > 0 && (armaliteRow.currentLoaned ?? 0) > 0);
  assert.equal(armaliteRow.status, 'reconciled');

  const flashRow = reconciliation.items.find(r => r.itemKey === 'flash grenade');
  assert.ok(flashRow, 'Expected Flash Grenade row in reconciliation');
  assert.equal(flashRow.category, 'temporary');
  assert.ok(
    flashRow.consumedTemporary > 0,
    `Expected combat-consumed Flash Grenades > 0, got ${flashRow.consumedTemporary}`,
  );
  assert.equal(flashRow.status, 'reconciled');
});

test('serializeArmoryBackup, createArmoryBackupBlob, and parseArmoryBackup round-trip cleanly and strip sensitive keys', async () => {
  const demo = createSampleArmoryDemo();
  const dirtySnapshot = {
    ...demo.snapshot,
    apiKey: 'SECRET_API_KEY_VALUE',
    token: 'SECRET_TOKEN_VALUE',
  } as typeof demo.snapshot & { apiKey: string; token: string };

  const serialized = serializeArmoryBackup(
    dirtySnapshot,
    demo.ledgerEvents,
    demo.ledgerMeta,
    '2026-12-20T18:30:00.000Z',
  );

  assert.ok(!serialized.includes('SECRET_API_KEY_VALUE'));
  assert.ok(!serialized.includes('SECRET_TOKEN_VALUE'));

  const parsed = parseArmoryBackup(serialized);
  assert.equal(parsed.version, ARMORY_BACKUP_VERSION);
  assert.equal(parsed.app, ARMORY_BACKUP_APP_ID);
  assert.equal(parsed.kind, ARMORY_BACKUP_KIND);
  assert.equal(parsed.exportedAt, '2026-12-20T18:30:00.000Z');
  assert.equal(parsed.snapshot.factionName, demo.snapshot.factionName);
  assert.equal(parsed.snapshot.items.length, demo.snapshot.items.length);
  assert.equal(parsed.ledgerEvents.length, demo.ledgerEvents.length);
  assert.equal(parsed.ledgerMeta?.fullHistoryComplete, true);

  // Preserves `itemKey` on ledger events (must NOT be stripped as sensitive key)
  assert.ok(
    parsed.ledgerEvents.every(ev => typeof ev.itemKey === 'string' && ev.itemKey.length > 0),
    'Expected itemKey to be preserved on round-tripped ledger events',
  );

  // Blob filename format matches `torn-armory-backup-<faction>-<date>.json`
  const { blob, filename } = createArmoryBackupBlob(
    demo.snapshot,
    demo.ledgerEvents,
    demo.ledgerMeta,
    '2026-12-20T18:30:00.000Z',
  );
  assert.equal(filename, 'torn-armory-backup-inkwell-syndicate-2026-12-20.json');
  const blobParsed = parseArmoryBackup(await blob.text());
  assert.equal(blobParsed.snapshot.uniqueItems, demo.snapshot.uniqueItems);
  assert.equal(blobParsed.ledgerEvents.length, demo.ledgerEvents.length);

  // Works when ledgerEvents & ledgerMeta are omitted
  const snapshotOnly = serializeArmoryBackup(demo.snapshot);
  const parsedSnapshotOnly = parseArmoryBackup(snapshotOnly);
  assert.deepEqual(parsedSnapshotOnly.ledgerEvents, []);
  assert.equal(parsedSnapshotOnly.ledgerMeta, null);
});

test('parseArmoryBackup rejects empty, invalid, wrong-type, or corrupt files with plain-English errors (no JSON/schema jargon)', () => {
  const cases: Array<{ label: string; input: string }> = [
    { label: 'empty string', input: '' },
    { label: 'invalid syntax', input: '{not valid' },
    { label: 'array root', input: '[]' },
    {
      label: 'war report backup instead of armory backup',
      input: JSON.stringify({ version: 1, app: 'the-torn-pages', report: { meta: {} } }),
    },
    {
      label: 'wrong app',
      input: JSON.stringify({ version: 1, app: 'other-tool', kind: 'armory-backup', snapshot: {} }),
    },
    {
      label: 'unsupported version',
      input: JSON.stringify({ version: 99, app: 'the-torn-pages', kind: 'armory-backup', snapshot: {} }),
    },
    {
      label: 'missing snapshot',
      input: JSON.stringify({ version: 1, app: 'the-torn-pages', kind: 'armory-backup' }),
    },
    {
      label: 'corrupt item entry',
      input: JSON.stringify({
        version: 1,
        app: 'the-torn-pages',
        kind: 'armory-backup',
        snapshot: {
          fetchedAt: '2026-12-20T18:30:00.000Z',
          items: [{ id: 'bad', name: '', category: 'invalid' }],
          memberBalances: [],
        },
      }),
    },
    {
      label: 'corrupt ledger events',
      input: JSON.stringify({
        version: 1,
        app: 'the-torn-pages',
        kind: 'armory-backup',
        snapshot: {
          fetchedAt: '2026-12-20T18:30:00.000Z',
          items: [],
          memberBalances: [],
        },
        ledgerEvents: [{ id: 123, action: 'unknown' }],
      }),
    },
  ];

  for (const testCase of cases) {
    assert.throws(
      () => parseArmoryBackup(testCase.input),
      (err: unknown) => {
        assert.ok(err instanceof Error, `Expected Error for ${testCase.label}`);
        assert.ok(err.message.length > 10, `Expected readable message for ${testCase.label}`);
        assert.doesNotMatch(
          err.message,
          FORBIDDEN_UI_JARGON,
          `Error message for ${testCase.label} must stay plain English: ${err.message}`,
        );
        return true;
      },
    );
  }
});

test('SSR: WarLedgerApp renders Try Sample War pre-login and clean Sample Demo War banner + Armory Xanax chart in demo mode with plain-English copy', async () => {
  const preLoginHtml = renderToStaticMarkup(createElement(WarLedgerApp));
  assert.match(preLoginHtml, /Try Sample War/);
  assert.match(
    preLoginHtml,
    /Explore a full sample war report, charts, payouts, and war movie — no API key needed\./,
  );
  assert.doesNotMatch(stripHtmlAttributes(preLoginHtml), FORBIDDEN_UI_JARGON);

  const demoOverviewHtml = renderToStaticMarkup(
    createElement(WarLedgerApp, { initialSampleDemo: true, initialTab: 'overview' }),
  );
  assert.match(demoOverviewHtml, /Sample Demo War/);
  assert.match(demoOverviewHtml, /Viewing a sample war report with fictional faction data\./);
  assert.match(demoOverviewHtml, /Connect Your Real Faction/);
  assert.match(demoOverviewHtml, /Inkwell Syndicate/);
  assert.match(demoOverviewHtml, /Brass Monocle/);
  assert.doesNotMatch(stripHtmlAttributes(demoOverviewHtml), FORBIDDEN_UI_JARGON);

  // Charts tab in demo mode renders the Armory Xanax chart without requiring Armory Tracking to be turned on globally
  const demoChartsHtml = await renderFullHtml(
    createElement(WarLedgerApp, { initialSampleDemo: true, initialTab: 'charts' }),
  );
  assert.match(demoChartsHtml, /Armory Xanax vs\. Attacks/);
  assert.doesNotMatch(demoChartsHtml, /Armory Xanax tracking is turned off/);
  assert.doesNotMatch(stripHtmlAttributes(demoChartsHtml), FORBIDDEN_UI_JARGON);
});

test('SSR: ArmoryManagerApp renders Try Sample Armory, Save Backup File, and Load Backup File with plain-English copy (zero JSON jargon)', () => {
  // Pre-login OFF state shows Try Sample Armory and Load Backup File
  const offHtml = renderToStaticMarkup(createElement(ArmoryManagerApp));
  assert.match(offHtml, /Try Sample Armory/);
  assert.match(offHtml, /Load Backup File/);
  assert.doesNotMatch(stripHtmlAttributes(offHtml), FORBIDDEN_UI_JARGON);

  // Pre-login ON state also shows Try Sample Armory and Load Backup File
  const onHtml = renderToStaticMarkup(
    createElement(ArmoryManagerApp, { initialArmoryTrackingEnabled: true }),
  );
  assert.match(onHtml, /Try Sample Armory/);
  assert.match(onHtml, /Load Backup File/);
  assert.doesNotMatch(stripHtmlAttributes(onHtml), FORBIDDEN_UI_JARGON);

  // Loaded sample armory state shows sample banner, Save Backup File, Load Backup File, and History & Reconciliation works with zero browser saving
  const sampleAllHtml = renderToStaticMarkup(
    createElement(ArmoryManagerApp, { initialSampleDemo: true, initialTab: 'all' }),
  );
  assert.match(sampleAllHtml, /Viewing sample armory data/);
  assert.match(sampleAllHtml, /Connect Your Real Faction/);
  assert.match(sampleAllHtml, /Save Backup File/);
  assert.match(sampleAllHtml, /Load Backup File/);
  assert.match(sampleAllHtml, /Inkwell Syndicate/);
  assert.match(sampleAllHtml, /Flash Grenade/);
  assert.doesNotMatch(stripHtmlAttributes(sampleAllHtml), FORBIDDEN_UI_JARGON);

  // History & Reconciliation tab in sample mode renders full reconciliation table (bypassing browser-saving gate!)
  const sampleHistoryHtml = renderToStaticMarkup(
    createElement(ArmoryManagerApp, { initialSampleDemo: true, initialTab: 'history' }),
  );
  assert.match(sampleHistoryHtml, /Per-Item Reconciliation/);
  assert.match(sampleHistoryHtml, /Flash Grenade/);
  assert.match(sampleHistoryHtml, /Armalite M-15A4/);
  assert.match(sampleHistoryHtml, /Xanax/);
  assert.doesNotMatch(sampleHistoryHtml, /Turn on browser saving to load full armory history/);
  assert.doesNotMatch(stripHtmlAttributes(sampleHistoryHtml), FORBIDDEN_UI_JARGON);
});
