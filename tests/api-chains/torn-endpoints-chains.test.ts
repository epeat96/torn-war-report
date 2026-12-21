import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TornApiError,
  fetchChainReport,
  fetchFactionChains,
  fetchRankedWarReport,
  fetchWarRewardPrices,
  loadChainsProgressively,
  rankedWarReportToSummary,
  type ChainReport,
  type FactionChainSummary,
  type ProgressiveChainLoadState,
} from '../../src/lib/torn-client';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

test('fetchRankedWarReport fetches /v2/faction/{warId}/rankedwarreport with Authorization header and parses scores, members, and rewards', async () => {
  const seen: Array<{ url: string; auth: string | null }> = [];
  const fetchFn: typeof fetch = async (input, init) => {
    const url = String(input);
    seen.push({ url, auth: new Headers(init?.headers).get('Authorization') });
    return jsonResponse({
      rankedwarreport: {
        id: 44812,
        start: 1760000000,
        end: 1760086400,
        winner: 100,
        forfeit: false,
        target: 5000,
        factions: [
          {
            id: 100,
            name: 'Midnight Press',
            score: 5010,
            attacks: 620,
            rank: { before: 'Gold II', after: 'Gold III' },
            rewards: {
              respect: 3200,
              points: 2500,
              items: [
                { id: 1118, name: 'Armor Cache', quantity: 2 },
                { id: 1119, name: 'Melee Cache', quantity: 1 },
              ],
            },
            members: [
              { id: 1, name: 'Vesper', level: 85, attacks: 52, score: 412.5 },
              { id: 2, name: 'Marlowe', level: 72, attacks: 31, score: 210.0 },
            ],
          },
          {
            id: 200,
            name: 'Red Gazette',
            score: 3420,
            attacks: 440,
            rank: { before: 'Gold II', after: 'Gold I' },
            rewards: {
              respect: 1100,
              points: 800,
              items: [{ id: 1120, name: 'Small Arms Cache', quantity: 1 }],
            },
            members: [],
          },
        ],
      },
    });
  };

  const report = await fetchRankedWarReport('RW_SECRET_KEY', 44812, { fetchFn });

  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, 'https://api.torn.com/v2/faction/44812/rankedwarreport');
  assert.equal(seen[0].url.includes('RW_SECRET_KEY'), false);
  assert.equal(seen[0].auth, 'ApiKey RW_SECRET_KEY');

  assert.equal(report.warId, 44812);
  assert.equal(report.isLive, false);
  assert.equal(report.winnerId, 100);
  assert.equal(report.factions.length, 2);
  assert.equal(report.factions[0].rewards.points, 2500);
  assert.equal(report.factions[0].rewards.items.length, 2);
  assert.equal(report.factions[0].rewards.items[0].name, 'Armor Cache');
  assert.equal(report.factions[0].members.length, 2);

  const summary = rankedWarReportToSummary(report, 100);
  assert.deepEqual(summary, {
    warId: 44812,
    start: 1760000000,
    end: 1760086400,
    isLive: false,
    target: 5000,
    winnerId: 100,
    ourFactionId: 100,
    ourFactionName: 'Midnight Press',
    ourScore: 5010,
    opposingFactionId: 200,
    opposingFactionName: 'Red Gazette',
    opposingScore: 3420,
  });

  await assert.rejects(
    () => fetchRankedWarReport('RW_SECRET_KEY', 0, { fetchFn }),
    (err: unknown) => err instanceof TornApiError && err.kind === 'api_error',
  );
});

test('fetchFactionChains paginates /v2/faction/chains with pacing and rejects untrusted next origins', async () => {
  const urls: string[] = [];
  const sleeps: number[] = [];

  const fetchFn: typeof fetch = async (input, init) => {
    const url = String(input);
    urls.push(url);
    assert.equal(new Headers(init?.headers).get('Authorization'), 'ApiKey CHAIN_KEY');
    if (urls.length === 1) {
      return jsonResponse({
        chains: [
          { id: 9002, chain: 100, respect: 420.5, start: 1760010000, end: 1760013600 },
          { id: 9001, chain: 8, respect: 18.2, start: 1760001000, end: 1760001500 },
        ],
        _metadata: {
          links: {
            next: 'https://api.torn.com/v2/faction/chains?from=1760020000&to=9999999999&key=LEAK',
          },
        },
      });
    }
    return jsonResponse({
      chains: [
        { id: 9003, chain: 250, respect: 1210.0, start: 1760030000, end: 1760040000 },
      ],
      _metadata: { links: { next: null } },
    });
  };

  const chains = await fetchFactionChains(
    'CHAIN_KEY',
    { from: 1760000000, to: 1760050000 },
    {
      fetchFn,
      pacingMs: 500,
      sleepFn: async (ms) => {
        sleeps.push(ms);
      },
    },
  );

  assert.deepEqual(urls, [
    'https://api.torn.com/v2/faction/chains?sort=ASC&limit=100&from=1760000000&to=1760050000',
    'https://api.torn.com/v2/faction/chains?from=1760020000&sort=ASC&limit=100&to=1760050000',
  ]);
  assert.deepEqual(sleeps, [500]);
  assert.deepEqual(
    chains.map((c) => c.id),
    [9001, 9002, 9003],
  );

  await assert.rejects(
    () =>
      fetchFactionChains(
        'CHAIN_KEY',
        { from: 1760000000, to: 1760050000 },
        {
          pacingMs: 0,
          fetchFn: async () =>
            jsonResponse({
              chains: [],
              _metadata: { links: { next: 'https://evil.example/v2/faction/chains?from=1760020000' } },
            }),
        },
      ),
    /Invalid Torn pagination/i,
  );
});

test('fetchChainReport parses chainreport details, bonuses, and attackers cleanly', async () => {
  const fetchFn: typeof fetch = async (input) => {
    assert.equal(String(input), 'https://api.torn.com/v2/faction/9002/chainreport');
    return jsonResponse({
      chainreport: {
        id: 9002,
        faction_id: 100,
        start: 1760010000,
        end: 1760013600,
        details: {
          chain: 100,
          respect: 420.5,
          members: 12,
          targets: 80,
          war: 60,
          best: 80,
          leave: 10,
          mug: 5,
          hospitalize: 85,
          assists: 4,
          retaliations: 2,
          overseas: 3,
          draws: 0,
          escapes: 1,
          losses: 2,
        },
        bonuses: [
          { attacker_id: 1, defender_id: 500, chain: 10, respect: 10 },
          { attacker_id: 2, defender_id: 501, chain: 100, respect: 80 },
        ],
        attackers: [
          {
            id: 1,
            attacks: { total: 40, leave: 4, mug: 2, hospitalize: 34, assists: 2, retaliations: 1, overseas: 1, draws: 0, escape: 0, losses: 1 },
            respect: { total: 180.5, average: 4.51, best: 10 },
          },
        ],
      },
    });
  };

  const report = await fetchChainReport('KEY_CR', 9002, { fetchFn });
  assert.equal(report.id, 9002);
  assert.equal(report.factionId, 100);
  assert.equal(report.details.chain, 100);
  assert.equal(report.bonuses.length, 2);
  assert.equal(report.attackers.length, 1);
  assert.equal(report.attackers[0].attacks.hospitalize, 34);
  assert.equal(report.attackers[0].respect.total, 180.5);
});

test('fetchWarRewardPrices fetches points average cost and item market prices gracefully while capturing partial errors', async () => {
  const seenUrls: string[] = [];
  const fetchFn: typeof fetch = async (input) => {
    const url = String(input);
    seenUrls.push(url);
    if (url.endsWith('/v2/torn/stats')) {
      return jsonResponse({ stats: { points_averagecost: 44500 } });
    }
    if (url.endsWith('/v2/market/1118/itemmarket')) {
      return jsonResponse({
        itemmarket: {
          item: { id: 1118, name: 'Armor Cache', average_price: 290_000_000 },
          listings: [{ price: 285_000_000 }, { price: 295_000_000 }],
        },
      });
    }
    return jsonResponse({ error: { code: 6, error: 'Incorrect ID' } }, 400);
  };

  const result = await fetchWarRewardPrices('KEY_PRICE', [1118, 999999, 1118], {
    fetchFn,
    pacingMs: 0,
  });

  assert.deepEqual(seenUrls, [
    'https://api.torn.com/v2/torn/stats',
    'https://api.torn.com/v2/market/1118/itemmarket',
    'https://api.torn.com/v2/market/999999/itemmarket',
  ]);
  assert.equal(result.pointsPrice, 44500);
  assert.equal(result.hasErrors, true);
  assert.equal(result.items[1118].price, 285_000_000);
  assert.equal(result.items[1118].averagePrice, 290_000_000);
  assert.equal(result.items[999999].price, null);
  assert.ok(result.items[999999].error);
});

test('loadChainsProgressively emits progressive updates, flags failed and mismatched chains without estimating, and retries ONLY failed chains while preserving user settings', async () => {
  const chains: FactionChainSummary[] = [
    { id: 101, chain: 25, respect: 90, start: 1000, end: 1500 },
    { id: 102, chain: 50, respect: 210, start: 2000, end: 2600 },
    { id: 103, chain: 100, respect: 450, start: 3000, end: 4000 },
  ];

  const makeValidReport = (summary: FactionChainSummary): ChainReport => ({
    id: summary.id,
    factionId: 55,
    start: summary.start,
    end: summary.end,
    details: {
      chain: summary.chain,
      respect: summary.respect,
      members: 5,
      targets: summary.chain,
      war: 10,
      best: 20,
      leave: 0,
      mug: 0,
      hospitalize: summary.chain,
      assists: 0,
      retaliations: 0,
      overseas: 0,
      draws: 0,
      escapes: 0,
      losses: 0,
    },
    bonuses: [],
    attackers: [
      {
        id: 1,
        attacks: { total: summary.chain, leave: 0, mug: 0, hospitalize: summary.chain, assists: 0, retaliations: 0, overseas: 0, draws: 0, escape: 0, losses: 0 },
        respect: { total: summary.respect, average: 3, best: 20 },
      },
    ],
  });

  // External user settings that must stay completely preserved across retries
  const userSettings = {
    budget: 500_000_000,
    cutoffDate: '20/12/2026',
    selectedChainIds: { 101: true, 102: true, 103: false },
  };

  const firstRunFetchedIds: number[] = [];
  const snapshots: ProgressiveChainLoadState[] = [];

  const firstState = await loadChainsProgressively('KEY_PROG', chains, {
    expectedFactionId: 55,
    pacingMs: 0,
    onUpdate: (state) => snapshots.push(state),
    fetchChainReportFn: async (_key, chainId) => {
      firstRunFetchedIds.push(chainId);
      if (chainId === 101) return makeValidReport(chains[0]);
      if (chainId === 102) {
        throw new TornApiError('Temporary network error', { kind: 'network' });
      }
      // Chain 103 returns mismatched chain length (99 instead of 100)
      return {
        ...makeValidReport(chains[2]),
        details: { ...makeValidReport(chains[2]).details, chain: 99 },
      };
    },
  });

  assert.deepEqual(firstRunFetchedIds, [101, 102, 103]);
  assert.ok(snapshots.length >= 4, 'should emit progressive updates during fetch');
  assert.equal(snapshots[0].isLoading, true);
  assert.equal(firstState.isLoading, false);
  assert.equal(firstState.loadedCount, 1);
  assert.equal(firstState.failedCount, 1);
  assert.equal(firstState.mismatchedCount, 1);
  assert.equal(firstState.hasFailures, true);
  assert.deepEqual(firstState.failedChainIds, [102, 103]);
  // Mismatched and failed chains MUST have report: null (never silently estimated)
  assert.equal(firstState.entries[1].report, null);
  assert.equal(firstState.entries[2].report, null);
  assert.match(firstState.entries[2].mismatchReason ?? '', /hit count mismatch/i);

  // Retry ONLY failed/mismatched chains — chain 101 must NOT be re-fetched!
  const retryFetchedIds: number[] = [];
  const retriedState = await loadChainsProgressively('KEY_PROG', chains, {
    expectedFactionId: 55,
    pacingMs: 0,
    previousState: firstState,
    retryOnlyFailed: true,
    fetchChainReportFn: async (_key, chainId) => {
      retryFetchedIds.push(chainId);
      const summary = chains.find((c) => c.id === chainId)!;
      return makeValidReport(summary);
    },
  });

  assert.deepEqual(retryFetchedIds, [102, 103], 'must only re-fetch failed and mismatched chains');
  assert.equal(retriedState.loadedCount, 3);
  assert.equal(retriedState.hasFailures, false);
  assert.deepEqual(retriedState.failedChainIds, []);
  assert.equal(retriedState.entries[0].attempts, 1, 'already-loaded chain untouched');
  assert.equal(retriedState.entries[1].attempts, 2);
  assert.equal(retriedState.entries[2].attempts, 2);
  // Preserved user settings remain untouched
  assert.deepEqual(userSettings, {
    budget: 500_000_000,
    cutoffDate: '20/12/2026',
    selectedChainIds: { 101: true, 102: true, 103: false },
  });
});
