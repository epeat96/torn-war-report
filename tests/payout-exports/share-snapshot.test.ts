import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculatePayouts,
  createDefaultPayoutConfig,
  type PayoutMemberMetrics,
} from '../../src/lib/payout-engine';
import {
  buildShareSnapshotUrl,
  containsSensitiveShareField,
  createShareableSnapshot,
  decodeShareSnapshotPayload,
  encodeShareSnapshotPayload,
  encodeShareSnapshotPayloadSync,
  extractSharePayloadFromHash,
  parseShareSnapshotJson,
  serializeShareSnapshotJson,
  ShareSnapshotError,
  shareSnapshotLink,
} from '../../src/lib/share-snapshot';

function makeSampleSnapshotInput() {
  const members: PayoutMemberMetrics[] = [
    {
      memberId: 101,
      memberName: 'Kaladin',
      warHits: 25,
      respect: 110.25,
      outsideHits: 3,
      verifiedAssists: 4,
      unverifiedAssists: 1,
      warLosses: 1,
      mugs: 2,
      hospitalizations: 18,
      friendlyRevives: 1,
      enemyRevives: 0,
      defensiveHosps: 2,
      avgFairFight: 2.8,
      lossesTaken: 1,
    },
    {
      memberId: 202,
      memberName: 'Shallan',
      warHits: 2,
      respect: 5.0,
      outsideHits: 0,
      verifiedAssists: 0,
      unverifiedAssists: 0,
      warLosses: 0,
      mugs: 0,
      hospitalizations: 0,
      friendlyRevives: 0,
      enemyRevives: 0,
      defensiveHosps: 0,
      avgFairFight: 1.5,
      lossesTaken: 0,
    },
  ];

  const config = createDefaultPayoutConfig({
    mode: 'percentage',
    grossBudget: 50_000_000,
    expenses: 5_000_000,
    minAttacksRequired: 5,
    rules: [
      {
        id: 'ff-rule',
        name: 'High FF',
        enabled: true,
        metric: 'avgFairFight',
        operator: '>=',
        threshold: 2.5,
        effect: 'bonus',
        amountType: 'fixed',
        amount: 2_500_000,
      },
    ],
  });

  const result = calculatePayouts(members, config);
  return {
    warSummary: {
      warId: 77441,
      factionId: 55523,
      factionName: 'Bridge Four',
      opposingFactionName: 'Ghostbloods',
      countedTotalHits: 27,
      fullChainTotalHits: 35,
      countedTotalRespect: 115.25,
      fullChainTotalRespect: 140.75,
    },
    selectedChains: [
      {
        chainId: 9001,
        label: 'Evening Chain',
        countedHits: 27,
        fullChainHits: 35,
        countedRespect: 115.25,
        fullChainRespect: 140.75,
      },
    ],
    payoutCutoffTct: '2026-12-20 18:00:00 TCT',
    config,
    result,
    createdAt: '2026-12-20T19:00:00.000Z',
  };
}

test('compressed URL-hash snapshot round-trips war summary, selected chains, cutoff, config, and normalized result', async () => {
  const input = makeSampleSnapshotInput();
  const { url, payload, snapshot } = await buildShareSnapshotUrl(
    input,
    'https://example.test/war?tab=payouts#old-hash',
  );

  assert.ok(url.startsWith('https://example.test/war?tab=payouts#share='));
  assert.ok(payload.startsWith('z1.') || payload.startsWith('u1.'));
  assert.equal(extractSharePayloadFromHash(url), payload);

  const decoded = await decodeShareSnapshotPayload(url);
  assert.deepEqual(decoded, snapshot);
  assert.equal(decoded.warSummary.factionName, 'Bridge Four');
  assert.equal(decoded.warSummary.opposingFactionName, 'Ghostbloods');
  assert.equal(decoded.payoutCutoffTct, '2026-12-20 18:00:00 TCT');
  assert.equal(decoded.selectedChains.length, 1);
  assert.equal(decoded.result.budget.netCash, 45_000_000);
  assert.equal(decoded.result.slackers.length, 1);
  assert.equal(decoded.result.qualifiedMembers[0].finalPayout, 45_000_000);
});

test('uncompressed sync encoding (u1.) and portable JSON snapshot round-trip cleanly', async () => {
  const input = makeSampleSnapshotInput();
  const syncPayload = encodeShareSnapshotPayloadSync(input);
  assert.ok(syncPayload.startsWith('u1.'));

  const fromSync = await decodeShareSnapshotPayload(`#share=${syncPayload}`);
  assert.equal(fromSync.warSummary.warId, 77441);

  const json = serializeShareSnapshotJson(input);
  const fromJson = parseShareSnapshotJson(json);
  assert.deepEqual(fromJson, fromSync);
});

test('strictly strips and excludes API keys, tokens, and secrets at every nesting level', async () => {
  const secretKey = 'SECRET_TORN_API_KEY_99887766';
  const input = makeSampleSnapshotInput() as any;

  // Inject sensitive fields at top-level and deeply nested locations
  input.apiKey = secretKey;
  input.api_key = secretKey;
  input.warSummary.apiKey = secretKey;
  input.warSummary.torn_key = secretKey;
  input.config.authorization = `ApiKey ${secretKey}`;
  input.selectedChains[0].sessionToken = secretKey;
  input.result.secret = secretKey;

  assert.equal(containsSensitiveShareField(input), true);

  const snapshot = createShareableSnapshot(input);
  assert.equal(containsSensitiveShareField(snapshot), false);

  const json = serializeShareSnapshotJson(input);
  assert.equal(json.includes(secretKey), false, 'Serialized JSON must never contain API key');
  assert.equal(json.includes('apiKey'), false);
  assert.equal(json.includes('api_key'), false);
  assert.equal(json.includes('authorization'), false);

  const encoded = await encodeShareSnapshotPayload(input);
  assert.equal(encoded.includes(secretKey), false);

  const decoded = await decodeShareSnapshotPayload(encoded);
  assert.equal(containsSensitiveShareField(decoded), false);
  assert.equal(JSON.stringify(decoded).includes(secretKey), false);

  // Even if someone manually crafts raw JSON containing an apiKey field, parseShareSnapshotJson strips it
  const tamperedJson = JSON.stringify({
    ...snapshot,
    apiKey: secretKey,
    warSummary: { ...snapshot.warSummary, api_key: secretKey },
  });
  const parsed = parseShareSnapshotJson(tamperedJson);
  assert.equal(containsSensitiveShareField(parsed), false);
  assert.equal(JSON.stringify(parsed).includes(secretKey), false);
});

test('malformed, truncated, or wrong-version share payloads throw ShareSnapshotError', async () => {
  await assert.rejects(
    () => decodeShareSnapshotPayload('#share=badprefix.abc'),
    ShareSnapshotError,
  );
  await assert.rejects(
    () => decodeShareSnapshotPayload('#share=z1.not-valid-compressed-bytes'),
    ShareSnapshotError,
  );
  await assert.rejects(
    () => decodeShareSnapshotPayload(''),
    ShareSnapshotError,
  );

  assert.throws(() => parseShareSnapshotJson(''), ShareSnapshotError);
  assert.throws(() => parseShareSnapshotJson('{not json'), ShareSnapshotError);
  assert.throws(
    () => parseShareSnapshotJson(JSON.stringify({ version: 99, warSummary: { factionId: 1 } })),
    ShareSnapshotError,
  );
});

test('shareSnapshotLink uses Web Share API when available, handles cancellation, and falls back to clipboard or manual', async () => {
  // 1. Web Share API succeeds
  const sharedPayloads: Array<{ title?: string; text?: string; url?: string }> = [];
  const webShareRes = await shareSnapshotLink({
    title: 'War Payouts',
    text: 'Summary',
    url: 'https://example.test/#share=u1.abc',
    navigatorObj: {
      async share(data) {
        sharedPayloads.push(data);
      },
    },
  });
  assert.equal(webShareRes.method, 'web-share');
  assert.equal(webShareRes.success, true);
  assert.equal(sharedPayloads.length, 1);

  // 2. User cancels Web Share sheet (AbortError) -> does not overwrite clipboard
  const abortRes = await shareSnapshotLink({
    title: 'War Payouts',
    text: 'Summary',
    url: 'https://example.test/#share=u1.abc',
    navigatorObj: {
      async share() {
        const err = new Error('User cancelled');
        err.name = 'AbortError';
        throw err;
      },
      clipboard: {
        async writeText() {
          throw new Error('Should not call clipboard on AbortError');
        },
      },
    },
  });
  assert.equal(abortRes.method, 'web-share');
  assert.equal(abortRes.success, false);
  assert.equal(abortRes.cancelled, true);

  // 3. Clipboard fallback when Web Share unavailable
  const copied: string[] = [];
  const clipRes = await shareSnapshotLink({
    title: 'War Payouts',
    text: 'Summary',
    url: 'https://example.test/#share=u1.abc',
    navigatorObj: {
      clipboard: {
        async writeText(text) {
          copied.push(text);
        },
      },
    },
  });
  assert.equal(clipRes.method, 'clipboard');
  assert.equal(clipRes.success, true);
  assert.deepEqual(copied, ['https://example.test/#share=u1.abc']);

  // 4. Manual fallback when neither exists
  const manualRes = await shareSnapshotLink({
    title: 'War Payouts',
    text: 'Summary',
    url: 'https://example.test/#share=u1.abc',
    navigatorObj: {},
  });
  assert.equal(manualRes.method, 'manual');
  assert.equal(manualRes.success, false);
});
