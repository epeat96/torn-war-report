import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PACING_MS,
  TornApiError,
  computeIncrementalFrom,
  fetchFactionAttacks,
  fetchFactionMembers,
  fetchFactionRevivesFull,
  fetchRankedWars,
  mergeById,
  validateApiKey,
  type FetchProgress,
} from '../src/lib/torn-client';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

test('validateApiKey sends required headers without putting key in URL and parses Torn v2 user session', async () => {
  const calls: Array<{ url: string; headers: Headers }> = [];
  const fetchFn: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, headers: new Headers(init?.headers) });
    return jsonResponse({
      profile: { id: 123456, name: 'NoirDetective' },
      faction: { id: 55001, name: 'Midnight Press' },
    });
  };

  const session = await validateApiKey('SECRET_TEST_KEY_99', { fetchFn });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.torn.com/v2/user?selections=basic,faction');
  assert.equal(calls[0].url.includes('SECRET_TEST_KEY_99'), false);
  assert.equal(calls[0].url.includes('key='), false);
  assert.equal(calls[0].headers.get('Authorization'), 'ApiKey SECRET_TEST_KEY_99');
  assert.equal(calls[0].headers.get('X-Http-Status-Codes'), 'true');
  assert.equal(calls[0].headers.get('Accept'), 'application/json');

  assert.deepEqual(session, {
    userId: 123456,
    userName: 'NoirDetective',
    factionId: 55001,
    factionName: 'Midnight Press',
  });
});

test('validateApiKey also accepts flat profile and faction_id/faction_name response fields', async () => {
  const fetchFn: typeof fetch = async () =>
    jsonResponse({
      player_id: 7788,
      name: 'Gumshoe',
      faction: { faction_id: 9901, faction_name: 'Ink Syndicate' },
    });

  const session = await validateApiKey('FLAT_KEY', { fetchFn });
  assert.deepEqual(session, {
    userId: 7788,
    userName: 'Gumshoe',
    factionId: 9901,
    factionName: 'Ink Syndicate',
  });
});

test('error mapping translates blank keys, Torn code 2, Torn code 7, and no-faction accounts cleanly', async () => {
  await assert.rejects(
    () => validateApiKey('   ', { fetchFn: async () => jsonResponse({}) }),
    (err: unknown) => {
      assert.ok(err instanceof TornApiError);
      assert.equal(err.kind, 'invalid_key');
      assert.match(err.message, /API key/i);
      return true;
    },
  );

  let attempts = 0;
  await assert.rejects(
    () =>
      validateApiKey('BAD_KEY', {
        fetchFn: async () => {
          attempts++;
          return jsonResponse({ error: { code: 2, error: 'Incorrect key' } }, 401);
        },
      }),
    (err: unknown) => {
      assert.ok(err instanceof TornApiError);
      assert.equal(err.kind, 'invalid_key');
      assert.equal(err.code, 2);
      assert.equal(err.status, 401);
      assert.match(err.message, /Limited Access|API key/i);
      return true;
    },
  );
  assert.equal(attempts, 1, 'code 2 must not be retried');

  let code7Attempts = 0;
  await assert.rejects(
    () =>
      fetchFactionMembers('NO_FAC_ACCESS_KEY', 55001, {
        fetchFn: async () => {
          code7Attempts++;
          return jsonResponse({ error: { code: 7, error: 'Incorrect ID-entity relation' } }, 403);
        },
      }),
    (err: unknown) => {
      assert.ok(err instanceof TornApiError);
      assert.equal(err.kind, 'no_faction_access');
      assert.equal(err.code, 7);
      assert.equal(err.status, 403);
      assert.match(err.message, /faction API access/i);
      return true;
    },
  );
  assert.equal(code7Attempts, 1, 'code 7 must not be retried');

  await assert.rejects(
    () =>
      validateApiKey('UNFACTIONED_KEY', {
        fetchFn: async () =>
          jsonResponse({
            profile: { id: 42, name: 'Loner' },
            faction: { id: 0, name: 'None' },
          }),
      }),
    (err: unknown) => {
      assert.ok(err instanceof TornApiError);
      assert.equal(err.kind, 'no_faction_access');
      assert.match(err.message, /faction/i);
      return true;
    },
  );
});

test('fetchRankedWars parses Torn v2 array shape, distinguishes live vs finished, and sorts live first', async () => {
  const seenUrls: string[] = [];
  const fetchFn: typeof fetch = async (input) => {
    seenUrls.push(String(input));
    return jsonResponse({
      rankedwars: [
        {
          id: 4001,
          start: 1700000000,
          end: 1700100000,
          target: 5000,
          winner: 100,
          factions: [
            { id: 100, name: 'Midnight Press', score: 5020, chain: 100 },
            { id: 200, name: 'Red Gazette', score: 3100, chain: 50 },
          ],
        },
        {
          id: 4002,
          start: 1700500000,
          end: 0,
          target: 6000,
          winner: null,
          factions: [
            { id: 300, name: 'Shadow Herald', score: 1950, chain: 25 },
            { id: 100, name: 'Midnight Press', score: 2400, chain: 40 },
          ],
        },
        {
          id: 4003,
          start: 1700300000,
          end: 1700400000,
          target: 4500,
          winner: 400,
          factions: [
            { id: 100, name: 'Midnight Press', score: 2100 },
            { id: 400, name: 'Copper Wire', score: 4510 },
          ],
        },
      ],
    });
  };

  const wars = await fetchRankedWars('KEY_RW', 100, { fetchFn });
  assert.equal(seenUrls[0], 'https://api.torn.com/v2/faction/rankedwars?limit=20');
  assert.equal(wars.length, 3);

  assert.deepEqual(wars[0], {
    warId: 4002,
    start: 1700500000,
    end: 0,
    isLive: true,
    target: 6000,
    winnerId: null,
    ourFactionId: 100,
    ourFactionName: 'Midnight Press',
    ourScore: 2400,
    opposingFactionId: 300,
    opposingFactionName: 'Shadow Herald',
    opposingScore: 1950,
  });

  assert.equal(wars[1].warId, 4003);
  assert.equal(wars[1].isLive, false);
  assert.equal(wars[1].winnerId, 400);
  assert.equal(wars[2].warId, 4001);
  assert.equal(wars[2].winnerId, 100);
});

test('fetchRankedWars parses object-map rankedwars and object-map factions shapes', async () => {
  const fetchFn: typeof fetch = async () =>
    jsonResponse({
      rankedwars: {
        '8812': {
          war: { start: 1710000000, end: 1710086400, target: 3000, winner: 777 },
          factions: {
            '777': { name: 'Our Press', score: 3015 },
            '888': { name: 'Rival Broadsheet', score: 1840 },
          },
        },
      },
    });

  const wars = await fetchRankedWars('KEY_MAP', 777, { fetchFn });
  assert.equal(wars.length, 1);
  assert.deepEqual(wars[0], {
    warId: 8812,
    start: 1710000000,
    end: 1710086400,
    isLive: false,
    target: 3000,
    winnerId: 777,
    ourFactionId: 777,
    ourFactionName: 'Our Press',
    ourScore: 3015,
    opposingFactionId: 888,
    opposingFactionName: 'Rival Broadsheet',
    opposingScore: 1840,
  });
});

test('fetchFactionMembers calls /v2/faction/{id}/members and supports both array and map responses', async () => {
  const urls: string[] = [];
  const arrayFetch: typeof fetch = async (input) => {
    urls.push(String(input));
    return jsonResponse({
      members: [
        { id: 10, name: 'Alice', position: 'Leader', level: 100 },
        { id: 11, name: 'Bob', position: 'Reporter' },
      ],
    });
  };

  const fromArray = await fetchFactionMembers('KEY_MEM', 55001, { fetchFn: arrayFetch });
  assert.equal(urls[0], 'https://api.torn.com/v2/faction/55001/members');
  assert.deepEqual(fromArray, [
    { id: 10, name: 'Alice', position: 'Leader', level: 100 },
    { id: 11, name: 'Bob', position: 'Reporter' },
  ]);

  const mapFetch: typeof fetch = async () =>
    jsonResponse({
      members: {
        '21': { name: 'Clara', position: 'Co-leader', level: 82 },
        '22': { name: 'Dan', position: 'Typesetter' },
      },
    });
  const fromMap = await fetchFactionMembers('KEY_MEM', 55001, { fetchFn: mapFetch });
  assert.deepEqual(fromMap, [
    { id: 21, name: 'Clara', position: 'Co-leader', level: 82 },
    { id: 22, name: 'Dan', position: 'Typesetter' },
  ]);
});

test('fetchFactionAttacks paginates with 650ms default pacing, flattens, dedupes by id, strips leaked keys, and emits progress', async () => {
  assert.equal(DEFAULT_PACING_MS, 650);

  const requestedUrls: string[] = [];
  const sleepCalls: number[] = [];
  const progressEvents: FetchProgress[] = [];

  const fetchFn: typeof fetch = async (input, init) => {
    const url = String(input);
    requestedUrls.push(url);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('Authorization'), 'ApiKey KEY_ATK');
    assert.equal(url.includes('KEY_ATK'), false);
    assert.equal(url.includes('key='), false);

    if (requestedUrls.length === 1) {
      return jsonResponse({
        attacks: [
          {
            id: 101,
            started: 1005,
            ended: 1010,
            attacker: { id: 1, name: 'Ace', faction: { id: 100, name: 'Us' } },
            defender: { id: 2, name: 'Foe', faction: { id: 200, name: 'Them' } },
            result: 'Hospitalized',
            respect_gain: 4.5,
            chain: 12,
            is_ranked_war: false,
            modifiers: { fair_fight: 3, war: 2 },
          },
          {
            id: 102,
            started: 1020,
            ended: 1025,
            attacker: { id: 1, name: 'Ace', faction: { id: 100, name: 'Us' } },
            defender: { id: 3, name: 'Foe2', faction: { id: 200, name: 'Them' } },
            result: 'Assist',
            respect_gain: 0,
            chain: 13,
            is_ranked_war: false,
            modifiers: { fair_fight: 1, war: 1 },
          },
        ],
        _metadata: {
          links: {
            next: 'https://api.torn.com/v2/faction/attacks?from=1020&to=9999&key=LEAKED&sort=DESC&limit=999',
          },
        },
      });
    }

    return jsonResponse({
      attacks: [
        // Duplicate id 102 with updated finalized flag
        {
          id: 102,
          started: 1020,
          ended: 1025,
          attacker: { id: 1, name: 'Ace', faction: { id: 100, name: 'Us' } },
          defender: { id: 3, name: 'Foe2', faction: { id: 200, name: 'Them' } },
          result: 'Assist',
          respect_gain: 0,
          chain: 13,
          is_ranked_war: true,
          modifiers: { fair_fight: 1, war: 2 },
        },
        {
          id: 103,
          started: 1040,
          ended: 1045,
          attacker: { id: 4, name: 'Bea', faction: { id: 100, name: 'Us' } },
          defender: { id: 5, name: 'Foe3', faction: { id: 200, name: 'Them' } },
          result: 'Attacked',
          respect_gain: 5.1,
          chain: 14,
          is_ranked_war: true,
          modifiers: { fair_fight: 3, war: 2 },
        },
      ],
      _metadata: {
        links: { next: null },
      },
    });
  };

  const attacks = await fetchFactionAttacks(
    'KEY_ATK',
    { from: 1000, to: 1100 },
    {
      fetchFn,
      sleepFn: async (ms) => {
        sleepCalls.push(ms);
      },
      onProgress: (p) => progressEvents.push(p),
    },
  );

  assert.deepEqual(requestedUrls, [
    'https://api.torn.com/v2/faction/attacks?from=1000&to=1100&sort=ASC&limit=100',
    'https://api.torn.com/v2/faction/attacks?from=1020&to=1100&sort=ASC&limit=100',
  ]);
  assert.deepEqual(sleepCalls, [650], 'should pace 650ms between page 1 and 2 and not sleep after final page');

  assert.equal(attacks.length, 3);
  assert.deepEqual(
    attacks.map((a) => a.id),
    [101, 102, 103],
  );
  assert.equal(attacks[1].is_ranked_war, true, 'later duplicate row overwrites earlier row');
  assert.equal(attacks[1].mod_war, 2);

  assert.equal(progressEvents.length, 2);
  assert.equal(progressEvents[0].phase, 'attacks');
  assert.equal(progressEvents[0].page, 1);
  assert.equal(progressEvents[0].rowsFetched, 2);
  assert.equal(progressEvents[1].page, 2);
  assert.equal(progressEvents[1].rowsFetched, 3);
});

test('fetchFactionRevivesFull paginates /v2/faction/revivesFull with limit=1000, flattens, dedupes, and respects exhaustion', async () => {
  const requestedUrls: string[] = [];
  const progressEvents: FetchProgress[] = [];

  const fetchFn: typeof fetch = async (input) => {
    const url = String(input);
    requestedUrls.push(url);
    if (requestedUrls.length === 1) {
      return jsonResponse({
        revives: [
          {
            id: 501,
            timestamp: 2010,
            reviver: { id: 10, name: 'Doc', skill: 95, faction: { id: 100, name: 'Us' } },
            target: { id: 11, name: 'Mate', faction: { id: 100, name: 'Us' } },
            success_chance: 92.5,
            result: 'success',
          },
        ],
        _metadata: {
          links: {
            next: 'https://api.torn.com/v2/faction/revivesFull?from=2050&to=9999&key=BAD',
          },
        },
      });
    }

    return jsonResponse({
      revives: [
        {
          id: 501,
          timestamp: 2010,
          reviver: { id: 10, name: 'Doc', skill: 95, faction: { id: 100, name: 'Us' } },
          target: { id: 11, name: 'Mate', faction: { id: 100, name: 'Us' } },
          success_chance: 92.5,
          result: 'success',
        },
        {
          id: 502,
          timestamp: 2060,
          reviver: { id: 10, name: 'Doc', skill: 96, faction: { id: 100, name: 'Us' } },
          target: { id: 22, name: 'Enemy', faction: { id: 200, name: 'Them' } },
          success_chance: 80,
          result: 'failure',
        },
      ],
      _metadata: {
        links: {
          // Exhausted because from >= target to (2100)
          next: 'https://api.torn.com/v2/faction/revivesFull?from=2100&to=2100',
        },
      },
    });
  };

  const revives = await fetchFactionRevivesFull(
    'KEY_REV',
    { from: 2000, to: 2100 },
    {
      fetchFn,
      pacingMs: 0,
      onProgress: (p) => progressEvents.push(p),
    },
  );

  assert.deepEqual(requestedUrls, [
    'https://api.torn.com/v2/faction/revivesFull?from=2000&to=2100&sort=ASC&limit=1000',
    'https://api.torn.com/v2/faction/revivesFull?from=2050&to=2100&sort=ASC&limit=1000',
  ]);
  assert.equal(revives.length, 2);
  assert.equal(revives[0].reviver_name, 'Doc');
  assert.equal(revives[1].target_faction_id, 200);
  assert.equal(progressEvents.length, 2);
  assert.equal(progressEvents[0].phase, 'revives');
  assert.equal(progressEvents[1].rowsFetched, 2);
});

test('backoff respects Retry-After on HTTP 429 and exponential backoff on Torn code 5, failing cleanly once exhausted', async () => {
  const backoffDelays: number[] = [];
  let callCount = 0;

  const fetchFn: typeof fetch = async () => {
    callCount++;
    if (callCount === 1) {
      return jsonResponse({ error: { code: 5, error: 'Too many requests' } }, 429, { 'Retry-After': '3' });
    }
    if (callCount === 2) {
      return jsonResponse({ error: { code: 5, error: 'Too many requests' } }, 200);
    }
    if (callCount === 3) {
      return jsonResponse({ error: { code: 5, error: 'Too many requests' } }, 429);
    }
    return jsonResponse({
      profile: { id: 1, name: 'Survivor' },
      faction: { id: 2, name: 'Press' },
    });
  };

  const session = await validateApiKey('KEY_RETRY', {
    fetchFn,
    maxRetries: 4,
    retryBaseDelayMs: 500,
    sleepFn: async (ms) => {
      backoffDelays.push(ms);
    },
  });

  assert.equal(session.userName, 'Survivor');
  // Attempt 0: Retry-After: 3 -> 3000ms
  // Attempt 1: 500 * 2^1 = 1000ms
  // Attempt 2: 500 * 2^2 = 2000ms
  assert.deepEqual(backoffDelays, [3000, 1000, 2000]);

  const exhaustedDelays: number[] = [];
  await assert.rejects(
    () =>
      validateApiKey('KEY_EXHAUSTED', {
        fetchFn: async () => jsonResponse({ error: { code: 5, error: 'Too many requests' } }, 429),
        maxRetries: 2,
        retryBaseDelayMs: 250,
        sleepFn: async (ms) => {
          exhaustedDelays.push(ms);
        },
      }),
    (err: unknown) => {
      assert.ok(err instanceof TornApiError);
      assert.equal(err.kind, 'rate_limited');
      assert.equal(err.code, 5);
      assert.equal(err.status, 429);
      return true;
    },
  );
  assert.deepEqual(exhaustedDelays, [250, 500]);
});

test('AbortSignal cancels immediately before fetch, during in-flight fetch, and during real pacing sleep', async () => {
  // 1. Already aborted
  const preAborted = new AbortController();
  preAborted.abort();
  let called = false;
  await assert.rejects(
    () =>
      validateApiKey('KEY_ABORT', {
        signal: preAborted.signal,
        fetchFn: async () => {
          called = true;
          return jsonResponse({});
        },
      }),
    (err: unknown) => err instanceof TornApiError && err.kind === 'aborted',
  );
  assert.equal(called, false);

  // 2. Aborted during in-flight fetch
  const inFlightController = new AbortController();
  const inFlightPromise = validateApiKey('KEY_ABORT2', {
    signal: inFlightController.signal,
    fetchFn: async (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const abortErr = new Error('The operation was aborted.');
          abortErr.name = 'AbortError';
          reject(abortErr);
        });
      }),
  });
  inFlightController.abort();
  await assert.rejects(
    () => inFlightPromise,
    (err: unknown) => err instanceof TornApiError && err.kind === 'aborted',
  );

  // 3. Aborted during real pacing sleep between pages
  const sleepController = new AbortController();
  let pageCalls = 0;
  const start = Date.now();
  const pagedPromise = fetchFactionAttacks(
    'KEY_ABORT3',
    { from: 100, to: 500 },
    {
      signal: sleepController.signal,
      pacingMs: 5000,
      fetchFn: async () => {
        pageCalls++;
        if (pageCalls === 1) {
          setTimeout(() => sleepController.abort(), 25);
          return jsonResponse({
            attacks: [],
            _metadata: { links: { next: 'https://api.torn.com/v2/faction/attacks?from=200&to=500' } },
          });
        }
        return jsonResponse({ attacks: [], _metadata: { links: { next: null } } });
      },
    },
  );
  await assert.rejects(
    () => pagedPromise,
    (err: unknown) => err instanceof TornApiError && err.kind === 'aborted',
  );
  const elapsed = Date.now() - start;
  assert.equal(pageCalls, 1);
  assert.ok(elapsed < 1000, `expected sleep abort quickly, took ${elapsed}ms`);

  // 4. Network error maps to kind: 'network'
  await assert.rejects(
    () =>
      validateApiKey('KEY_NET', {
        fetchFn: async () => {
          throw new TypeError('Failed to fetch');
        },
      }),
    (err: unknown) => err instanceof TornApiError && err.kind === 'network',
  );
});

test('computeIncrementalFrom and mergeById handle overlap windows and overwrite stale rows by id', () => {
  assert.equal(computeIncrementalFrom(1000, null), 1000);
  assert.equal(computeIncrementalFrom(1000, undefined), 1000);
  assert.equal(computeIncrementalFrom(1000, 1002), 1000, 'clamps to windowFrom');
  assert.equal(computeIncrementalFrom(1000, 1500), 1495, 'subtracts 5s overlap');

  const existing = [
    { id: 1, is_ranked_war: false, result: 'Assist' },
    { id: 2, is_ranked_war: false, result: 'Lost' },
  ];
  const incoming = [
    { id: 2, is_ranked_war: true, result: 'Lost' },
    { id: 3, is_ranked_war: true, result: 'Hospitalized' },
  ];
  const merged = mergeById(existing, incoming);
  assert.deepEqual(merged, [
    { id: 1, is_ranked_war: false, result: 'Assist' },
    { id: 2, is_ranked_war: true, result: 'Lost' },
    { id: 3, is_ranked_war: true, result: 'Hospitalized' },
  ]);
});

test('pagination rejects untrusted next origins and stops cleanly on stalled cursors', async () => {
  await assert.rejects(
    () =>
      fetchFactionAttacks(
        'KEY_ORIGIN',
        { from: 100, to: 500 },
        {
          pacingMs: 0,
          fetchFn: async () =>
            jsonResponse({
              attacks: [],
              _metadata: { links: { next: 'https://evil.example/v2/faction/attacks?from=200' } },
            }),
        },
      ),
    /Invalid Torn pagination/i,
  );

  await assert.rejects(
    () =>
      fetchFactionRevivesFull(
        'KEY_ORIGIN_REV',
        { from: 100, to: 500 },
        {
          pacingMs: 0,
          fetchFn: async () =>
            jsonResponse({
              revives: [],
              _metadata: { links: { next: 'https://evil.example/v2/faction/revivesFull?from=200' } },
            }),
        },
      ),
    /Invalid Torn pagination/i,
  );

  let stalledPages = 0;
  const rows = await fetchFactionAttacks(
    'KEY_STALL',
    { from: 100, to: 500 },
    {
      pacingMs: 0,
      fetchFn: async () => {
        stalledPages++;
        return jsonResponse({
          attacks: [{ id: 901, started: 100 }],
          _metadata: { links: { next: 'https://api.torn.com/v2/faction/attacks?from=100&to=500' } },
        });
      },
    },
  );
  assert.equal(stalledPages, 1, 'must stop when next cursor does not advance');
  assert.equal(rows.length, 1);

  await assert.rejects(
    () =>
      validateApiKey('KEY_500', {
        fetchFn: async () => new Response('Server Error', { status: 500, statusText: 'Internal Server Error' }),
      }),
    (err: unknown) => err instanceof TornApiError && err.kind === 'api_error' && err.status === 500,
  );
});

