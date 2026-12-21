import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SNAPSHOT_APP_ID,
  SNAPSHOT_VERSION,
  createSnapshotBlob,
  parseReportSnapshot,
  serializeReportSnapshot,
} from '../src/lib/report-snapshot';
import { report as makeFixtureReport } from './exports-charts/fixtures';

test('serializeReportSnapshot produces versioned pretty-printed JSON and strips apiKey/key/token fields defensively', () => {
  const fixture = makeFixtureReport();
  const dirtyInput = {
    apiKey: 'TOP_SECRET_KEY',
    key: 'SHOULD_STRIP_TOP_KEY',
    token: 'TOP_SECRET_TOKEN',
    exportedAt: '2026-12-20T12:00:00.000Z',
    report: {
      ...fixture,
      snapshotToken: 'LEGACY_SERVER_TOKEN',
      apiKey: 'REPORT_LEVEL_KEY',
      meta: {
        ...fixture.meta,
        key: 'NESTED_KEY_SECRET',
        token: 'NESTED_TOKEN_SECRET',
      },
    },
    scoringConfig: {
      version: 1,
      weights: { warWin: 1, verifiedAssist: 1, unverifiedAssist: 0, warLoss: 0, validOutside: 1, defensiveRevive: 1, offensiveRevive: 3, defensiveHosp: 1 },
      api_key: 'SCORING_SECRET',
    },
    payoutState: {
      key: '42:9001',
      factionId: 42,
      warId: 9001,
      financial: { gross: '100000000', token: 'PAYOUT_SECRET_TOKEN' },
      overrides: {},
      bonuses: {},
      enabledByMemberId: { '1': true },
      paidByMemberId: { '1': true },
      updatedAt: 1700000000000,
    },
  };

  const json = serializeReportSnapshot(dirtyInput as any);

  // Pretty-printed with indentation
  assert.ok(json.includes('\n  "version": 1'));

  // Zero leaked secret values
  for (const secret of [
    'TOP_SECRET_KEY',
    'SHOULD_STRIP_TOP_KEY',
    'TOP_SECRET_TOKEN',
    'LEGACY_SERVER_TOKEN',
    'REPORT_LEVEL_KEY',
    'NESTED_KEY_SECRET',
    'NESTED_TOKEN_SECRET',
    'SCORING_SECRET',
    'PAYOUT_SECRET_TOKEN',
  ]) {
    assert.ok(!json.includes(secret), `Secret ${secret} must not appear in serialized snapshot`);
  }

  // Caller input was not mutated
  assert.equal((dirtyInput as any).apiKey, 'TOP_SECRET_KEY');
  assert.equal((dirtyInput.report as any).snapshotToken, 'LEGACY_SERVER_TOKEN');

  // Round-trip parse succeeds
  const parsed = parseReportSnapshot(json);
  assert.equal(parsed.version, SNAPSHOT_VERSION);
  assert.equal(parsed.app, SNAPSHOT_APP_ID);
  assert.equal(parsed.exportedAt, '2026-12-20T12:00:00.000Z');
  assert.equal(parsed.report.meta.ourFactionId, 42);
  assert.equal(parsed.report.attacks.members.length, 1);
  assert.equal(parsed.report.revives.members.length, 1);
  assert.equal(parsed.scoringConfig?.weights.warWin, 1);
  assert.deepEqual(parsed.payoutState?.paidByMemberId, { '1': true });
});

test('parseReportSnapshot never accepts or retains API keys or tokens from untrusted JSON', () => {
  const fixture = makeFixtureReport();
  const untrustedJson = JSON.stringify({
    version: 1,
    app: 'the-torn-pages',
    exportedAt: '2026-12-20T12:00:00.000Z',
    apiKey: 'INJECTED_KEY',
    key: 'INJECTED_PLAIN_KEY',
    token: 'INJECTED_TOKEN',
    report: {
      ...fixture,
      snapshotToken: 'OLD_TOKEN',
      tornApiKey: 'NESTED_TORN_KEY',
    },
  });

  const parsed = parseReportSnapshot(untrustedJson) as unknown as Record<string, any>;
  assert.equal('apiKey' in parsed, false);
  assert.equal('key' in parsed, false);
  assert.equal('token' in parsed, false);
  assert.equal('snapshotToken' in parsed.report, false);
  assert.equal('tornApiKey' in parsed.report, false);
  assert.ok(!JSON.stringify(parsed).includes('INJECTED_'));
  assert.ok(!JSON.stringify(parsed).includes('OLD_TOKEN'));
  assert.ok(!JSON.stringify(parsed).includes('NESTED_TORN_KEY'));
});

test('parseReportSnapshot rejects malformed JSON, wrong version, wrong app, and missing report structures with clear messages', () => {
  const validReport = makeFixtureReport();

  assert.throws(() => parseReportSnapshot(''), /empty|JSON/i);
  assert.throws(() => parseReportSnapshot('{not-valid-json'), /JSON/i);
  assert.throws(() => parseReportSnapshot('[]'), /object/i);
  assert.throws(() => parseReportSnapshot('null'), /object/i);
  assert.throws(
    () => parseReportSnapshot(JSON.stringify({ version: 2, app: 'the-torn-pages', report: validReport })),
    /version/i,
  );
  assert.throws(
    () => parseReportSnapshot(JSON.stringify({ app: 'the-torn-pages', report: validReport })),
    /version/i,
  );
  assert.throws(
    () => parseReportSnapshot(JSON.stringify({ version: 1, app: 'other-app', report: validReport })),
    /app|snapshot/i,
  );
  assert.throws(
    () => parseReportSnapshot(JSON.stringify({ version: 1, app: 'the-torn-pages' })),
    /report/i,
  );
  assert.throws(
    () => parseReportSnapshot(JSON.stringify({ version: 1, app: 'the-torn-pages', report: { attacks: validReport.attacks, revives: validReport.revives } })),
    /meta/i,
  );
  assert.throws(
    () => parseReportSnapshot(JSON.stringify({ version: 1, app: 'the-torn-pages', report: { meta: validReport.meta, attacks: { total: 0, members: 'not-array' }, revives: validReport.revives } })),
    /attacks/i,
  );
  assert.throws(
    () => parseReportSnapshot(JSON.stringify({ version: 1, app: 'the-torn-pages', report: { meta: validReport.meta, attacks: validReport.attacks, revives: { total: 0 } } })),
    /revives/i,
  );
});

test('createSnapshotBlob builds a UTF-8 JSON Blob and sanitized torn-pages-snapshot filename', async () => {
  const fixture = makeFixtureReport();
  const { blob, filename } = createSnapshotBlob(
    {
      version: 1,
      app: 'the-torn-pages',
      exportedAt: '2026-12-20T15:30:00.000Z',
      report: fixture,
    },
    'Kholin #50% / War 9001',
  );

  assert.equal(filename, 'torn-pages-snapshot-kholin-50-war-9001-2026-12-20.json');
  assert.match(blob.type, /^application\/json/i);

  const text = await blob.text();
  const parsed = parseReportSnapshot(text);
  assert.equal(parsed.report.meta.opposingFactionName, 'Kholin #50%');
});

test('createSnapshotBlob falls back cleanly when hint is omitted or symbols-only and parseReportSnapshot safely loads legacy snapshots with deprecated fields', async () => {
  const fixture = makeFixtureReport();
  const { blob, filename } = createSnapshotBlob({
    report: fixture,
    exportedAt: '2026-12-20T09:00:00.000Z',
    scoringConfig: {
      version: 1,
      weights: { warWin: 2 },
    },
  });

  assert.equal(filename, 'torn-pages-snapshot-kholin-50-2026-12-20.json');
  const parsed = parseReportSnapshot(await blob.text());
  assert.equal(parsed.scoringConfig?.weights.warWin, 2);

  // Older saved snapshot containing deprecated share-tier/rank-floor/alliance-cut fields still parses cleanly
  const legacyJson = JSON.stringify({
    version: 1,
    app: 'the-torn-pages',
    exportedAt: '2026-12-20T09:00:00.000Z',
    report: {
      ...fixture,
      attacks: {
        ...fixture.attacks,
        members: fixture.attacks.members.map(m => ({ ...m, legacyTag: '1.0x', oldMultiplier: 1.0 })),
      },
    },
    scoringConfig: {
      version: 1,
      weights: { warWin: 2 },
      legacyTiers: [{ label: '1.0x', multiplier: 1, minDeviation: -0.25 }],
      legacyMax: 2,
    },
    payoutState: {
      factionId: 42,
      warId: 9001,
      financial: { gross: '1000', expenses: '100', factionPercent: '10', deprecatedCut: '5', deprecatedLabel: 'Old' },
      overrides: {},
      bonuses: {},
      enabledByMemberId: {},
      paidByMemberId: {},
      updatedAt: 1700000000000,
    },
  });
  const legacyParsed = parseReportSnapshot(legacyJson);
  assert.equal(legacyParsed.report.meta.ourFactionId, 42);
  assert.equal(legacyParsed.scoringConfig?.weights.warWin, 2);

  const fallback = createSnapshotBlob(
    { report: fixture, exportedAt: '2026-12-20T09:00:00.000Z' },
    '!!!###',
  );
  assert.equal(fallback.filename, 'torn-pages-snapshot-war-2026-12-20.json');
});
