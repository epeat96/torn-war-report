import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARMORY_NEWS_CATEGORIES,
  ARMORY_NEWS_ENDPOINT,
  ARMORY_NEWS_PAGE_LIMIT,
  fetchWarArmoryWindow,
  runArmoryHistoricalBackfill,
  syncIncrementalArmoryNews,
  validateArmoryNewsPaginationUrl,
  type ArmoryNewsSyncProgress,
} from '../../src/lib/torn-armory-news-client';
import { TornApiError } from '../../src/lib/torn-client';
import { createTornRateLimiter } from '../../src/lib/torn-rate-limiter';
import {
  isRangeCovered,
  mergeCoveredRanges,
  type ArmoryLedgerMeta,
  type ArmoryLedgerMetaUpdate,
  type LocalDb,
} from '../../src/lib/local-db';
import type { ArmoryLedgerEvent } from '../../src/lib/armory-news-parser';

function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function makeRawNewsEntry(id: string, timestamp: number, player = 'Alpha', xid = 101) {
  return {
    id,
    timestamp,
    text: `<a href="https://www.torn.com/profiles.php?XID=${xid}">${player}</a> used one of the faction's Xanax items`,
  };
}

function createFakeClock(startMs = 1_000_000) {
  let now = startMs;
  const sleeps: number[] = [];
  return {
    nowFn: () => now,
    getNow: () => now,
    sleeps,
    sleepFn: async (ms: number, signal?: AbortSignal) => {
      if (signal?.aborted) {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        throw err;
      }
      sleeps.push(ms);
      now += ms;
    },
  };
}

function createInMemoryLocalDb(initialOptIn = true) {
  let optedIn = initialOptIn;
  const eventsByFaction = new Map<number, Map<string, ArmoryLedgerEvent>>();
  const metaByFaction = new Map<number, ArmoryLedgerMeta>();
  const batchWriteLog: Array<{
    factionId: number;
    eventCount: number;
    metaUpdate?: ArmoryLedgerMetaUpdate;
  }> = [];

  function getFactionMap(factionId: number): Map<string, ArmoryLedgerEvent> {
    let map = eventsByFaction.get(factionId);
    if (!map) {
      map = new Map();
      eventsByFaction.set(factionId, map);
    }
    return map;
  }

  const db: LocalDb = {
    getStorageConsent: () => optedIn,
    isStorageOptedIn: () => optedIn,
    setStorageConsent: async (enabled: boolean) => {
      optedIn = enabled;
      return { enabled, persisted: null };
    },
    getPersistedStorageStatus: async () => null,
    getWarCache: async () => null,
    putWarCache: async () => false,
    deleteWarCache: async () => false,
    listWarCache: async () => [],
    getSavedReport: async () => null,
    putSavedReport: async () => false,
    deleteSavedReport: async () => false,
    listSavedReports: async () => [],
    getScoringPreset: async () => null,
    putScoringPreset: async () => false,
    getPayoutState: async () => null,
    putPayoutState: async () => false,
    getArmoryLedgerMeta: async (factionId: number) => {
      if (!optedIn) return null;
      const meta = metaByFaction.get(factionId);
      return meta ? { ...meta, coveredRanges: meta.coveredRanges.map(r => ({ ...r })) } : null;
    },
    putArmoryLedgerBatch: async (
      factionId: number,
      events: readonly ArmoryLedgerEvent[],
      metaUpdate?: ArmoryLedgerMetaUpdate,
    ) => {
      if (!optedIn) return null;
      batchWriteLog.push({ factionId, eventCount: events.length, metaUpdate });
      const map = getFactionMap(factionId);
      for (const event of events) {
        map.set(event.id, event);
      }

      const existing = metaByFaction.get(factionId) ?? null;
      const oldestCandidates: number[] = [];
      const newestCandidates: number[] = [];
      if (existing?.oldestSyncedTs != null) oldestCandidates.push(existing.oldestSyncedTs);
      if (metaUpdate?.oldestSyncedTs != null) oldestCandidates.push(metaUpdate.oldestSyncedTs);
      if (existing?.newestSyncedTs != null) newestCandidates.push(existing.newestSyncedTs);
      if (metaUpdate?.newestSyncedTs != null) newestCandidates.push(metaUpdate.newestSyncedTs);
      for (const event of events) {
        oldestCandidates.push(event.timestamp);
        newestCandidates.push(event.timestamp);
      }

      const ranges = [
        ...(existing?.coveredRanges ?? []),
        ...(metaUpdate?.coveredRanges ?? []),
        ...(metaUpdate?.addCoveredRange ? [metaUpdate.addCoveredRange] : []),
      ];

      const nextMeta: ArmoryLedgerMeta = {
        factionId,
        oldestSyncedTs: oldestCandidates.length > 0 ? Math.min(...oldestCandidates) : null,
        newestSyncedTs: newestCandidates.length > 0 ? Math.max(...newestCandidates) : null,
        fullHistoryComplete:
          metaUpdate?.fullHistoryComplete !== undefined
            ? Boolean(metaUpdate.fullHistoryComplete)
            : Boolean(existing?.fullHistoryComplete),
        coveredRanges: mergeCoveredRanges(ranges),
        totalEvents: map.size,
        updatedAt: Date.now(),
      };
      metaByFaction.set(factionId, nextMeta);
      return { ...nextMeta, coveredRanges: nextMeta.coveredRanges.map(r => ({ ...r })) };
    },
    getArmoryLedgerEventsInRange: async (factionId: number, fromTs: number, toTs: number) => {
      if (!optedIn) return [];
      const map = getFactionMap(factionId);
      return [...map.values()]
        .filter(e => e.timestamp >= fromTs && e.timestamp <= toTs)
        .sort((a, b) => (a.timestamp !== b.timestamp ? a.timestamp - b.timestamp : a.id.localeCompare(b.id)));
    },
    listArmoryLedgerEvents: async (factionId: number) => {
      if (!optedIn) return [];
      const map = getFactionMap(factionId);
      return [...map.values()].sort((a, b) =>
        a.timestamp !== b.timestamp ? a.timestamp - b.timestamp : a.id.localeCompare(b.id),
      );
    },
    clearArmoryLedger: async (factionId: number) => {
      if (!optedIn) return false;
      eventsByFaction.delete(factionId);
      metaByFaction.delete(factionId);
      return true;
    },
    clearAllLocalData: async () => {
      eventsByFaction.clear();
      metaByFaction.clear();
    },
  };

  return {
    db,
    batchWriteLog,
    setOptedIn: (next: boolean) => {
      optedIn = next;
    },
  };
}

test('validateArmoryNewsPaginationUrl rebuilds canonical Torn news URLs and rejects unsafe inputs', () => {
  assert.equal(ARMORY_NEWS_ENDPOINT, 'https://api.torn.com/v2/faction/news');
  assert.equal(ARMORY_NEWS_CATEGORIES, 'armoryAction,armoryDeposit');
  assert.equal(ARMORY_NEWS_PAGE_LIMIT, 100);

  const rebuiltAsc = validateArmoryNewsPaginationUrl(
    'https://api.torn.com/v2/faction/news?from=1500&to=2000&extra=dropme&cat=other',
    'asc',
    { from: 1000, to: 2000 },
  );
  const ascUrl = new URL(rebuiltAsc);
  assert.equal(ascUrl.origin, 'https://api.torn.com');
  assert.equal(ascUrl.pathname, '/v2/faction/news');
  assert.equal(ascUrl.searchParams.get('cat'), 'armoryAction,armoryDeposit');
  assert.equal(ascUrl.searchParams.get('limit'), '100');
  assert.equal(ascUrl.searchParams.get('sort'), 'ASC');
  assert.equal(ascUrl.searchParams.get('striptags'), 'false');
  assert.equal(ascUrl.searchParams.get('from'), '1500');
  assert.equal(ascUrl.searchParams.get('to'), '2000');
  assert.equal(ascUrl.searchParams.get('extra'), null);

  const rebuiltDesc = validateArmoryNewsPaginationUrl(
    'https://api.torn.com/v2/faction/news?to=900&sort=ASC&striptags=true',
    'desc',
    { to: 1000 },
  );
  const descUrl = new URL(rebuiltDesc);
  assert.equal(descUrl.searchParams.get('sort'), 'DESC');
  assert.equal(descUrl.searchParams.get('striptags'), 'false');
  assert.equal(descUrl.searchParams.get('to'), '900');

  // Foreign origin
  assert.throws(
    () => validateArmoryNewsPaginationUrl('https://evil.example/v2/faction/news?from=100', 'asc'),
    (err: unknown) => err instanceof TornApiError && err.kind === 'api_error',
  );
  // HTTP instead of HTTPS
  assert.throws(
    () => validateArmoryNewsPaginationUrl('http://api.torn.com/v2/faction/news?from=100', 'asc'),
    (err: unknown) => err instanceof TornApiError && err.kind === 'api_error',
  );
  // Unexpected path
  assert.throws(
    () => validateArmoryNewsPaginationUrl('https://api.torn.com/v2/faction/attacks?from=100', 'asc'),
    (err: unknown) => err instanceof TornApiError && err.kind === 'api_error',
  );
  // Embedded credentials
  assert.throws(
    () => validateArmoryNewsPaginationUrl('https://user:pass@api.torn.com/v2/faction/news?from=100', 'asc'),
    (err: unknown) => err instanceof TornApiError && err.kind === 'api_error',
  );
  // Hash fragment
  assert.throws(
    () => validateArmoryNewsPaginationUrl('https://api.torn.com/v2/faction/news?from=100#frag', 'asc'),
    (err: unknown) => err instanceof TornApiError && err.kind === 'api_error',
  );
  // Non-integer or out-of-bounds cursor
  assert.throws(
    () => validateArmoryNewsPaginationUrl('https://api.torn.com/v2/faction/news?from=abc', 'asc'),
    (err: unknown) => err instanceof TornApiError && err.kind === 'api_error',
  );
  assert.throws(
    () => validateArmoryNewsPaginationUrl('https://api.torn.com/v2/faction/news?from=500', 'asc', { from: 1000 }),
    (err: unknown) => err instanceof TornApiError && err.kind === 'api_error',
  );
  assert.throws(
    () => validateArmoryNewsPaginationUrl('https://api.torn.com/v2/faction/news?to=1500', 'desc', { to: 1000 }),
    (err: unknown) => err instanceof TornApiError && err.kind === 'api_error',
  );
});

test('fetchWarArmoryWindow returns cached data with 0 fetch calls when range is covered, and saves on cache miss', async () => {
  const { db, batchWriteLog } = createInMemoryLocalDb(true);
  const requests: Array<{ url: string; auth: string | null }> = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const headers = new Headers(init?.headers);
    requests.push({ url, auth: headers.get('Authorization') });

    return jsonResponse({
      news: [
        makeRawNewsEntry('w1', 1100, 'Alpha', 101),
        makeRawNewsEntry('w2', 1500, 'Bravo', 102),
      ],
      _metadata: { links: { prev: null, next: null } },
    });
  };

  // Cache miss: fetches from API and stores in DB
  const missResult = await fetchWarArmoryWindow({
    apiKey: 'TEST_KEY',
    factionId: 9001,
    fromTs: 1000,
    toTs: 2000,
    db,
    fetchFn: mockFetch,
  });

  assert.equal(missResult.fromCache, false);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].auth, 'ApiKey TEST_KEY');
  const reqUrl = new URL(requests[0].url);
  assert.equal(reqUrl.searchParams.get('sort'), 'ASC');
  assert.equal(reqUrl.searchParams.get('from'), '1000');
  assert.equal(reqUrl.searchParams.get('to'), '2000');
  assert.equal(reqUrl.searchParams.get('cat'), 'armoryAction,armoryDeposit');
  assert.equal(reqUrl.searchParams.get('striptags'), 'false');
  assert.equal(missResult.events.length, 2);
  assert.equal(missResult.meta?.totalEvents, 2);
  assert.equal(isRangeCovered(missResult.meta?.coveredRanges ?? [], 1000, 2000), true);
  assert.equal(batchWriteLog.length, 1);

  // Cache hit: 0 fetch calls for covered sub-range
  const hitResult = await fetchWarArmoryWindow({
    apiKey: 'TEST_KEY',
    factionId: 9001,
    fromTs: 1100,
    toTs: 1800,
    db,
    fetchFn: mockFetch,
  });

  assert.equal(hitResult.fromCache, true);
  assert.equal(requests.length, 1);
  assert.deepEqual(
    hitResult.events.map(e => e.id),
    ['w1', 'w2'],
  );
});

test('fetchWarArmoryWindow works in memory without DB writes when browser saving is OFF', async () => {
  const { db, batchWriteLog } = createInMemoryLocalDb(false);
  let calls = 0;

  const mockFetch: typeof fetch = async () => {
    calls += 1;
    return jsonResponse({
      news: [
        makeRawNewsEntry('m2', 1500),
        makeRawNewsEntry('m1', 1200),
        makeRawNewsEntry('m1', 1200), // duplicate ID
      ],
      _metadata: { links: { prev: null, next: null } },
    });
  };

  const result = await fetchWarArmoryWindow({
    apiKey: 'TEST_KEY',
    factionId: 9001,
    fromTs: 1000,
    toTs: 2000,
    db,
    fetchFn: mockFetch,
  });

  assert.equal(calls, 1);
  assert.equal(result.fromCache, false);
  assert.equal(result.meta, null);
  assert.equal(batchWriteLog.length, 0);
  assert.deepEqual(
    result.events.map(e => e.id),
    ['m1', 'm2'],
  );
});

test('runArmoryHistoricalBackfill rejects immediately when browser saving is OFF', async () => {
  const { db } = createInMemoryLocalDb(false);
  let fetchCalled = false;

  await assert.rejects(
    runArmoryHistoricalBackfill({
      apiKey: 'TEST_KEY',
      factionId: 9001,
      db,
      fetchFn: async () => {
        fetchCalled = true;
        return jsonResponse({ news: [] });
      },
    }),
    /Turn on browser saving first before loading all historical armory data\./,
  );
  assert.equal(fetchCalled, false);
});

test('runArmoryHistoricalBackfill checkpoints every page, pauses cleanly on abort, and resumes to completion', async () => {
  const { db, batchWriteLog } = createInMemoryLocalDb(true);
  const clock = createFakeClock(100_000);
  const limiter = createTornRateLimiter({
    nowFn: clock.nowFn,
    sleepFn: clock.sleepFn,
  });

  const requestedCursors: Array<{ sort: string | null; to: string | null }> = [];
  const mockFetch: typeof fetch = async (input) => {
    const u = new URL(typeof input === 'string' ? input : input.toString());
    const to = u.searchParams.get('to');
    requestedCursors.push({ sort: u.searchParams.get('sort'), to });

    if (to === '5000') {
      return jsonResponse({
        news: [
          makeRawNewsEntry('p1_a', 4500),
          makeRawNewsEntry('p1_b', 3000),
        ],
        _metadata: {
          links: {
            prev: 'https://api.torn.com/v2/faction/news?to=3000',
            next: null,
          },
        },
      });
    }
    if (to === '3000') {
      return jsonResponse({
        news: [
          makeRawNewsEntry('p1_b', 3000),
          makeRawNewsEntry('p2_a', 2000),
        ],
        _metadata: {
          links: {
            prev: 'https://api.torn.com/v2/faction/news?to=2000',
            next: null,
          },
        },
      });
    }
    if (to === '2000') {
      return jsonResponse({
        news: [],
        _metadata: { links: { prev: null, next: null } },
      });
    }
    throw new Error(`Unexpected cursor to=${to}`);
  };

  // Run 1: abort immediately after page 1 is checkpointed
  const controller = new AbortController();
  const progressEvents: ArmoryNewsSyncProgress[] = [];

  const pausedResult = await runArmoryHistoricalBackfill({
    apiKey: 'TEST_KEY',
    factionId: 9001,
    db,
    rateLimiter: limiter,
    fetchFn: mockFetch,
    signal: controller.signal,
    nowTs: 5000,
    onProgress: (p) => {
      progressEvents.push(p);
      if (p.pagesLoaded === 1) {
        controller.abort();
      }
    },
  });

  assert.equal(pausedResult.paused, true);
  assert.equal(pausedResult.completed, false);
  assert.equal(pausedResult.meta.fullHistoryComplete, false);
  assert.equal(pausedResult.meta.oldestSyncedTs, 3000);
  assert.equal(pausedResult.meta.totalEvents, 2);
  assert.equal(batchWriteLog.length, 1);

  // Run 2: resume from saved checkpoint (oldestSyncedTs = 3000) to completion
  const resumedResult = await runArmoryHistoricalBackfill({
    apiKey: 'TEST_KEY',
    factionId: 9001,
    db,
    rateLimiter: limiter,
    fetchFn: mockFetch,
    nowTs: 5000,
  });

  assert.equal(resumedResult.paused, false);
  assert.equal(resumedResult.completed, true);
  assert.equal(resumedResult.meta.fullHistoryComplete, true);
  assert.equal(resumedResult.meta.oldestSyncedTs, 2000);
  assert.equal(resumedResult.meta.totalEvents, 3);
  assert.deepEqual(requestedCursors, [
    { sort: 'DESC', to: '5000' },
    { sort: 'DESC', to: '3000' },
    { sort: 'DESC', to: '2000' },
  ]);
  // Backfill lane enforced >=1250ms spacing between requests
  assert.ok(clock.sleeps.some(ms => ms >= 1250));
});

test('handles identical-timestamp page boundary during backfill without skipping siblings or looping infinitely (Review Focus #4)', async () => {
  const { db } = createInMemoryLocalDb(true);
  const fetchedToCursors: string[] = [];

  // Build a realistic 100-item page 1: 97 entries at ts 1001..1097 + 3 entries at ts=1000
  const page1Entries = [
    ...Array.from({ length: 97 }, (_, idx) =>
      makeRawNewsEntry(`newer_${idx}`, 1097 - idx),
    ),
    makeRawNewsEntry('tie_1', 1000),
    makeRawNewsEntry('tie_2', 1000),
    makeRawNewsEntry('tie_3', 1000),
  ];

  // Page 2 at to=1000 returns the 3 already-seen entries at ts=1000 + 2 unseen siblings at ts=1000 + 2 older entries
  const page2Entries = [
    makeRawNewsEntry('tie_1', 1000),
    makeRawNewsEntry('tie_2', 1000),
    makeRawNewsEntry('tie_3', 1000),
    makeRawNewsEntry('tie_4', 1000),
    makeRawNewsEntry('tie_5', 1000),
    makeRawNewsEntry('older_1', 900),
    makeRawNewsEntry('older_2', 800),
  ];

  const mockFetch: typeof fetch = async (input) => {
    const u = new URL(typeof input === 'string' ? input : input.toString());
    const to = Number(u.searchParams.get('to'));
    fetchedToCursors.push(String(to));

    if (to === 2000) {
      // Simulate Torn even offering prev=999 on a full page — client must still overlap at minTs=1000!
      return jsonResponse({
        news: page1Entries,
        _metadata: {
          links: {
            prev: 'https://api.torn.com/v2/faction/news?to=999',
            next: null,
          },
        },
      });
    }
    if (to === 1000) {
      return jsonResponse({
        news: page2Entries,
        _metadata: {
          links: {
            prev: 'https://api.torn.com/v2/faction/news?to=800',
            next: null,
          },
        },
      });
    }
    if (to === 800) {
      // Subsequent page yields only already-seen entry (zero unseen IDs) -> must terminate cleanly!
      return jsonResponse({
        news: [makeRawNewsEntry('older_2', 800)],
        _metadata: {
          links: {
            prev: 'https://api.torn.com/v2/faction/news?to=800',
            next: null,
          },
        },
      });
    }
    throw new Error(`Unexpected infinite/out-of-order cursor to=${to}`);
  };

  const result = await runArmoryHistoricalBackfill({
    apiKey: 'TEST_KEY',
    factionId: 9001,
    db,
    fetchFn: mockFetch,
    nowTs: 2000,
    maxPages: 10,
  });

  assert.equal(result.completed, true);
  assert.equal(result.paused, false);
  assert.equal(result.meta.fullHistoryComplete, true);
  assert.deepEqual(fetchedToCursors, ['2000', '1000', '800']);

  const saved = await db.listArmoryLedgerEvents(9001);
  const ts1000Ids = saved.filter(e => e.timestamp === 1000).map(e => e.id).sort();
  assert.deepEqual(ts1000Ids, ['tie_1', 'tie_2', 'tie_3', 'tie_4', 'tie_5']);
  assert.equal(saved.length, 97 + 5 + 2);
});

test('syncIncrementalArmoryNews uses 60-second overlap, deduplicates existing entries, and returns accurate addedCount', async () => {
  const { db } = createInMemoryLocalDb(true);
  await db.putArmoryLedgerBatch(
    9001,
    [
      {
        id: 'old_1',
        timestamp: 960,
        action: 'used',
        actorId: 101,
        actorName: 'Alpha',
        targetId: null,
        targetName: null,
        attributedMemberId: 101,
        attributedMemberName: 'Alpha',
        itemName: 'Xanax',
        itemKey: 'xanax',
        quantity: 1,
        rawText: "Alpha used one of the faction's Xanax items",
      },
      {
        id: 'old_2',
        timestamp: 1000,
        action: 'used',
        actorId: 101,
        actorName: 'Alpha',
        targetId: null,
        targetName: null,
        attributedMemberId: 101,
        attributedMemberName: 'Alpha',
        itemName: 'Xanax',
        itemKey: 'xanax',
        quantity: 1,
        rawText: "Alpha used one of the faction's Xanax items",
      },
    ],
    { newestSyncedTs: 1000, oldestSyncedTs: 960, addCoveredRange: { from: 960, to: 1000 } },
  );

  const seenUrls: URL[] = [];
  const mockFetch: typeof fetch = async (input) => {
    const u = new URL(typeof input === 'string' ? input : input.toString());
    seenUrls.push(u);
    return jsonResponse({
      news: [
        makeRawNewsEntry('old_1', 960),
        makeRawNewsEntry('old_2', 1000),
        makeRawNewsEntry('new_1', 1050),
        makeRawNewsEntry('new_2', 1100),
      ],
      _metadata: { links: { prev: null, next: null } },
    });
  };

  const result = await syncIncrementalArmoryNews({
    apiKey: 'TEST_KEY',
    factionId: 9001,
    db,
    fetchFn: mockFetch,
    nowTs: 1200,
  });

  assert.equal(seenUrls.length, 1);
  assert.equal(seenUrls[0].searchParams.get('sort'), 'ASC');
  assert.equal(seenUrls[0].searchParams.get('from'), '940'); // 1000 - 60
  assert.equal(seenUrls[0].searchParams.get('to'), '1200');
  assert.equal(result.addedCount, 2);
  assert.equal(result.meta.totalEvents, 4);
  assert.equal(result.meta.newestSyncedTs, 1100);
});

test('maps Torn error 7, 16, 2 and retries HTTP 429 / error 5 with rate-limiter cooldown progress', async () => {
  // Error 7 -> no_faction_access
  await assert.rejects(
    fetchWarArmoryWindow({
      apiKey: 'TEST_KEY',
      factionId: 9001,
      fromTs: 1000,
      toTs: 2000,
      fetchFn: async () => jsonResponse({ error: { code: 7, error: 'Incorrect ID-entity relation' } }, 200),
    }),
    (err: unknown) =>
      err instanceof TornApiError && err.kind === 'no_faction_access' && err.code === 7,
  );

  // Error 16 -> no_faction_access
  await assert.rejects(
    fetchWarArmoryWindow({
      apiKey: 'TEST_KEY',
      factionId: 9001,
      fromTs: 1000,
      toTs: 2000,
      fetchFn: async () => jsonResponse({ error: { code: 16, error: 'Access level of this key is not high enough' } }, 200),
    }),
    (err: unknown) =>
      err instanceof TornApiError && err.kind === 'no_faction_access' && err.code === 16,
  );

  // Error 2 -> invalid_key
  await assert.rejects(
    fetchWarArmoryWindow({
      apiKey: 'TEST_KEY',
      factionId: 9001,
      fromTs: 1000,
      toTs: 2000,
      fetchFn: async () => jsonResponse({ error: { code: 2, error: 'Incorrect key' } }, 200),
    }),
    (err: unknown) =>
      err instanceof TornApiError && err.kind === 'invalid_key' && err.code === 2,
  );

  // HTTP 429 -> notifies rate limiter, emits plain-English cooldown progress, retries and succeeds
  const clock = createFakeClock(500_000);
  const limiter = createTornRateLimiter({
    nowFn: clock.nowFn,
    sleepFn: clock.sleepFn,
  });
  let attempt = 0;
  const progress: ArmoryNewsSyncProgress[] = [];

  const recovered = await fetchWarArmoryWindow({
    apiKey: 'TEST_KEY',
    factionId: 9001,
    fromTs: 1000,
    toTs: 2000,
    rateLimiter: limiter,
    onProgress: p => progress.push(p),
    fetchFn: async () => {
      attempt += 1;
      if (attempt === 1) {
        return jsonResponse(
          { error: { code: 5, error: 'Too many requests' } },
          429,
          { 'Retry-After': '8' },
        );
      }
      return jsonResponse({
        news: [makeRawNewsEntry('ok_1', 1500)],
        _metadata: { links: { prev: null, next: null } },
      });
    },
  });

  assert.equal(attempt, 2);
  assert.equal(recovered.events.length, 1);
  assert.equal(limiter.getStatus().backfillSpacingMs, 2000);
  const cooldownProgress = progress.find(p => p.cooldownWaitMs !== null && p.cooldownWaitMs >= 8000);
  assert.ok(cooldownProgress, 'expected onProgress to receive cooldownWaitMs');
  assert.match(cooldownProgress.message, /Torn asked us to slow down — waiting 8s…/);
});

test('exhausts 4 retries on repeated HTTP 429 / error 5 and throws rate_limited TornApiError', async () => {
  const clock = createFakeClock(700_000);
  const limiter = createTornRateLimiter({
    nowFn: clock.nowFn,
    sleepFn: clock.sleepFn,
  });
  let attempts = 0;

  await assert.rejects(
    fetchWarArmoryWindow({
      apiKey: 'TEST_KEY',
      factionId: 9001,
      fromTs: 1000,
      toTs: 2000,
      rateLimiter: limiter,
      fetchFn: async () => {
        attempts += 1;
        return jsonResponse(
          { error: { code: 5, error: 'Too many requests' } },
          429,
          { 'Retry-After': '2' },
        );
      },
    }),
    (err: unknown) =>
      err instanceof TornApiError && err.kind === 'rate_limited' && err.code === 5,
  );
  assert.equal(attempts, 5); // 1 initial attempt + 4 retries
});

test('fetchWarArmoryWindow preserves identical-timestamp siblings across full 100-item forward pages', async () => {
  const { db } = createInMemoryLocalDb(true);
  const requestedFroms: number[] = [];

  const page1 = [
    ...Array.from({ length: 97 }, (_, idx) => makeRawNewsEntry(`f_${idx}`, 1001 + idx)),
    makeRawNewsEntry('ftie_1', 1100),
    makeRawNewsEntry('ftie_2', 1100),
    makeRawNewsEntry('ftie_3', 1100),
  ];
  const page2 = [
    makeRawNewsEntry('ftie_1', 1100),
    makeRawNewsEntry('ftie_2', 1100),
    makeRawNewsEntry('ftie_3', 1100),
    makeRawNewsEntry('ftie_4', 1100),
    makeRawNewsEntry('ftie_5', 1100),
    makeRawNewsEntry('after_1', 1500),
  ];

  const mockFetch: typeof fetch = async (input) => {
    const u = new URL(typeof input === 'string' ? input : input.toString());
    const from = Number(u.searchParams.get('from'));
    requestedFroms.push(from);

    if (from === 1000) {
      return jsonResponse({
        news: page1,
        _metadata: {
          links: {
            prev: null,
            next: 'https://api.torn.com/v2/faction/news?from=1101&to=2000',
          },
        },
      });
    }
    if (from === 1100) {
      return jsonResponse({
        news: page2,
        _metadata: { links: { prev: null, next: null } },
      });
    }
    throw new Error(`Unexpected forward cursor from=${from}`);
  };

  const result = await fetchWarArmoryWindow({
    apiKey: 'TEST_KEY',
    factionId: 9001,
    fromTs: 1000,
    toTs: 2000,
    db,
    fetchFn: mockFetch,
  });

  assert.deepEqual(requestedFroms, [1000, 1100]);
  const ts1100Ids = result.events.filter(e => e.timestamp === 1100).map(e => e.id).sort();
  assert.deepEqual(ts1100Ids, ['ftie_1', 'ftie_2', 'ftie_3', 'ftie_4', 'ftie_5']);
  assert.equal(result.events.length, 97 + 5 + 1);
});

test('runArmoryHistoricalBackfill tops up newer entries before resuming backward and stops if consent is revoked', async () => {
  const { db, setOptedIn } = createInMemoryLocalDb(true);
  await db.putArmoryLedgerBatch(
    9001,
    [
      {
        id: 'seed_1',
        timestamp: 3000,
        action: 'used',
        actorId: 101,
        actorName: 'Alpha',
        targetId: null,
        targetName: null,
        attributedMemberId: 101,
        attributedMemberName: 'Alpha',
        itemName: 'Xanax',
        itemKey: 'xanax',
        quantity: 1,
        rawText: "Alpha used one of the faction's Xanax items",
      },
      {
        id: 'seed_2',
        timestamp: 4000,
        action: 'used',
        actorId: 101,
        actorName: 'Alpha',
        targetId: null,
        targetName: null,
        attributedMemberId: 101,
        attributedMemberName: 'Alpha',
        itemName: 'Xanax',
        itemKey: 'xanax',
        quantity: 1,
        rawText: "Alpha used one of the faction's Xanax items",
      },
    ],
    {
      oldestSyncedTs: 3000,
      newestSyncedTs: 4000,
      addCoveredRange: { from: 3000, to: 4000 },
    },
  );

  const calls: Array<{ sort: string | null; from: string | null; to: string | null }> = [];
  const mockFetch: typeof fetch = async (input) => {
    const u = new URL(typeof input === 'string' ? input : input.toString());
    const sort = u.searchParams.get('sort');
    const from = u.searchParams.get('from');
    const to = u.searchParams.get('to');
    calls.push({ sort, from, to });

    if (sort === 'ASC') {
      return jsonResponse({
        news: [
          makeRawNewsEntry('seed_2', 4000),
          makeRawNewsEntry('topup_1', 4800),
        ],
        _metadata: { links: { prev: null, next: null } },
      });
    }
    if (sort === 'DESC' && to === '3000') {
      return jsonResponse({
        news: [
          makeRawNewsEntry('seed_1', 3000),
          makeRawNewsEntry('older_1', 2000),
        ],
        _metadata: {
          links: {
            prev: 'https://api.torn.com/v2/faction/news?to=2000',
            next: null,
          },
        },
      });
    }
    if (sort === 'DESC' && to === '2000') {
      return jsonResponse({
        news: [],
        _metadata: { links: { prev: null, next: null } },
      });
    }
    throw new Error(`Unexpected call sort=${sort} from=${from} to=${to}`);
  };

  const completed = await runArmoryHistoricalBackfill({
    apiKey: 'TEST_KEY',
    factionId: 9001,
    db,
    fetchFn: mockFetch,
    nowTs: 5000,
  });

  assert.equal(completed.completed, true);
  assert.equal(completed.meta.newestSyncedTs, 4800);
  assert.equal(completed.meta.oldestSyncedTs, 2000);
  assert.equal(completed.meta.totalEvents, 4);
  assert.deepEqual(calls, [
    { sort: 'ASC', from: '3940', to: '5000' },
    { sort: 'DESC', from: null, to: '3000' },
    { sort: 'DESC', from: null, to: '2000' },
  ]);

  // Verify syncIncrementalArmoryNews rejects when browser saving is turned OFF
  setOptedIn(false);
  await assert.rejects(
    syncIncrementalArmoryNews({
      apiKey: 'TEST_KEY',
      factionId: 9001,
      db,
      fetchFn: mockFetch,
    }),
    /Turn on browser saving first/,
  );
});

test('handles real Torn API v2 sort=DESC prev=from (newer) / next=to (older) links and 19-digit nanostamp cursors', async () => {
  // Direct validator accepts 19-digit nanostamp and converts cleanly to Unix seconds
  const nanoUrl = validateArmoryNewsPaginationUrl(
    'https://api.torn.com/v2/faction/news?cat=armoryAction,armoryDeposit&to=1766400000123456789&sort=DESC',
    'desc',
    { to: 1_766_500_000 },
  );
  assert.equal(new URL(nanoUrl).searchParams.get('to'), '1766400000');

  const { db } = createInMemoryLocalDb(true);
  const requestedTo: Array<string | null> = [];

  const mockFetch: typeof fetch = async (input) => {
    const u = new URL(typeof input === 'string' ? input : input.toString());
    const to = u.searchParams.get('to');
    requestedTo.push(to);

    if (to === '1766500000') {
      // Torn API v2 sort=DESC real behavior: `prev` points NEWER via `from=` (no `to=`),
      // while `next` points OLDER via `to=` (including 19-digit nanostamp).
      return jsonResponse({
        news: [
          makeRawNewsEntry('d1', 1_766_490_000),
          makeRawNewsEntry('d2', 1_766_450_000),
        ],
        _metadata: {
          links: {
            prev: 'https://api.torn.com/v2/faction/news?cat=armoryAction,armoryDeposit&limit=100&sort=DESC&from=1766490001',
            next: 'https://api.torn.com/v2/faction/news?cat=armoryAction,armoryDeposit&limit=100&sort=DESC&to=1766449999123456789',
          },
        },
      });
    }
    if (to === '1766449999') {
      return jsonResponse({
        news: [makeRawNewsEntry('d3', 1_766_400_000)],
        _metadata: {
          links: {
            prev: 'https://api.torn.com/v2/faction/news?cat=armoryAction,armoryDeposit&limit=100&sort=DESC&from=1766450000',
            next: null,
          },
        },
      });
    }
    throw new Error(`Unexpected backfill to=${to}`);
  };

  const result = await runArmoryHistoricalBackfill({
    apiKey: 'TEST_KEY',
    factionId: 9001,
    db,
    fetchFn: mockFetch,
    nowTs: 1_766_500_000,
  });

  assert.equal(result.completed, true);
  assert.equal(result.meta.totalEvents, 3);
  assert.deepEqual(requestedTo, ['1766500000', '1766449999']);

  // Foreign origin inside metadata links is still strictly rejected
  const maliciousFetch: typeof fetch = async () =>
    jsonResponse({
      news: [makeRawNewsEntry('bad1', 1_766_490_000)],
      _metadata: {
        links: {
          prev: 'https://evil.example/v2/faction/news?from=1766490001',
          next: null,
        },
      },
    });

  await assert.rejects(
    runArmoryHistoricalBackfill({
      apiKey: 'TEST_KEY',
      factionId: 9002,
      db,
      fetchFn: maliciousFetch,
      nowTs: 1_766_500_000,
    }),
    (err: unknown) => err instanceof TornApiError && err.kind === 'api_error',
  );
});

test('runArmoryHistoricalBackfill follows nanostamp cursors for dense same-second bursts and pulls crime + rankedWar armory rewards without storing vault cash noise', async () => {
  const { db } = createInMemoryLocalDb(true);
  const requestedUrls: string[] = [];

  const mockFetch: typeof fetch = async (input) => {
    const urlStr = String(input);
    requestedUrls.push(urlStr);
    const parsed = new URL(urlStr);
    const cat = parsed.searchParams.get('cat');
    const nano = parsed.searchParams.get('nanostamp');

    if (cat === 'armoryAction,armoryDeposit') {
      if (!nano) {
        return jsonResponse({
          news: [
            { id: 'burst-1', timestamp: 1_777_918_463, text: 'That_bitch deposited 1x Axe' },
          ],
          _metadata: {
            links: {
              prev: 'https://api.torn.com/v2/faction/news?limit=100&cat=armoryAction,armoryDeposit&nanostamp=1777918463500000000&sort=desc',
              next: null,
            },
          },
        });
      }
      if (nano === '1777918463500000000') {
        return jsonResponse({
          news: [
            { id: 'burst-2', timestamp: 1_777_918_463, text: 'That_bitch deposited 1x Spear' },
          ],
          _metadata: { links: { prev: null, next: null } },
        });
      }
    }

    if (cat === 'crime') {
      return jsonResponse({
        news: [
          {
            id: 'oc-xan-12',
            timestamp: 1_797_502_507,
            text: 'hexyyyy and Jvnee successfully completed Stage Fright receiving 12x Xanax which has been deposited into the faction armory (+118.00) [view]',
          },
          {
            id: 'oc-cash-skip',
            timestamp: 1_797_589_145,
            text: 'RayXBruh and Jvnee successfully completed Mob Mentality receiving $1,077,000 which has been deposited into the faction vault (+46.00) [view]',
          },
        ],
        _metadata: { links: { prev: null, next: null } },
      });
    }

    if (cat === 'rankedWar') {
      return jsonResponse({
        news: [
          {
            id: 'rw-melee',
            timestamp: 1_795_000_000,
            text: 'The Dark Covenant remained at Silver and received 657 bonus respect, 1x Melee Cache',
          },
        ],
        _metadata: { links: { prev: null, next: null } },
      });
    }

    throw new Error(`Unexpected request: ${urlStr}`);
  };

  const result = await runArmoryHistoricalBackfill({
    apiKey: 'TEST_KEY',
    factionId: 56416,
    db,
    fetchFn: mockFetch,
    nowTs: 1_798_000_000,
    includeRewardCategories: true,
  });

  assert.equal(result.completed, true);
  assert.ok(requestedUrls.some(u => u.includes('nanostamp=1777918463500000000')));
  assert.ok(requestedUrls.some(u => u.includes('cat=crime')));
  assert.ok(requestedUrls.some(u => u.includes('cat=rankedWar')));

  const saved = await db.listArmoryLedgerEvents(56416);
  const byId = new Map(saved.map(e => [e.id, e]));
  assert.equal(saved.length, 4, 'saves both same-second burst items + OC Xanax + RW Cache, skipping vault cash');
  assert.ok(byId.has('burst-1'));
  assert.ok(byId.has('burst-2'));
  assert.equal(byId.get('oc-xan-12')?.itemKey, 'xanax');
  assert.equal(byId.get('oc-xan-12')?.quantity, 12);
  assert.equal(byId.get('rw-melee')?.itemKey, 'melee cache');
  assert.equal(byId.has('oc-cash-skip'), false);
});


