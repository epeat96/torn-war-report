import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARMORY_SELECTIONS_QUERY,
  fetchArmorySnapshot,
  fetchFactionArmoryRaw,
  fetchFactionBalanceRaw,
  fetchItemMarketValue,
  fetchTornItemMarketValues,
  type ArmoryFetchProgress,
} from '../../src/lib/torn-armory-client';
import { TornApiError } from '../../src/lib/torn-client';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

test('fetchFactionArmoryRaw uses header-only ApiKey auth and never puts key in URL', async () => {
  const seen: Array<{ url: string; headers: Headers }> = [];
  const fetchFn: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    seen.push({ url, headers: new Headers(init?.headers) });
    return jsonResponse({
      weapons: [{ ID: 399, name: 'Armalite M-15A4', quantity: 2, available: 2, loaned: 0 }],
    });
  };

  const data = await fetchFactionArmoryRaw('SECRET_ARMORY_KEY', { fetchFn });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, `https://api.torn.com/faction/?selections=${ARMORY_SELECTIONS_QUERY}`);
  assert.equal(seen[0].url.includes('SECRET_ARMORY_KEY'), false);
  assert.equal(seen[0].url.includes('key='), false);
  assert.equal(seen[0].headers.get('Authorization'), 'ApiKey SECRET_ARMORY_KEY');
  assert.equal(seen[0].headers.get('X-Http-Status-Codes'), 'true');
  assert.equal(seen[0].headers.get('Accept'), 'application/json');
  assert.ok(Array.isArray(data.weapons));
});

test('fetchFactionBalanceRaw and fetchTornItemMarketValues fall back to API v1 on Torn error 22', async () => {
  const balanceUrls: string[] = [];
  const balance = await fetchFactionBalanceRaw('V1_FALLBACK_KEY', {
    fetchFn: async (input) => {
      const url = String(input);
      balanceUrls.push(url);
      if (url.includes('/v2/')) {
        return jsonResponse({ error: { code: 22, error: 'This selection is only available in API v1' } }, 400);
      }
      return jsonResponse({ money: 50_000_000, donations: {} });
    },
  });
  assert.deepEqual(balanceUrls, [
    'https://api.torn.com/v2/faction/balance',
    'https://api.torn.com/faction/?selections=currency,donations',
  ]);
  assert.equal(balance.money, 50_000_000);

  const itemUrls: string[] = [];
  const items = await fetchTornItemMarketValues('V1_FALLBACK_KEY', {
    fetchFn: async (input) => {
      const url = String(input);
      itemUrls.push(url);
      if (url.includes('/v2/')) {
        return jsonResponse({ error: { code: 22, error: 'This selection is only available in API v1' } }, 400);
      }
      return jsonResponse({ items: { '206': { name: 'Xanax', market_value: 835_000 } } });
    },
  });
  assert.deepEqual(itemUrls, [
    'https://api.torn.com/v2/torn/items',
    'https://api.torn.com/torn/?selections=items',
  ]);
  assert.equal(items.get(206), 835_000);
});

test('fetchFactionArmoryRaw falls back to /v2/faction/inventory when Torn deprecates legacy selections (error 4)', async () => {
  const urls: string[] = [];
  const fetchFn: typeof fetch = async (input) => {
    const url = String(input);
    urls.push(url);
    if (url.includes('selections=')) {
      return jsonResponse({ error: { code: 4, error: 'Wrong fields' } }, 400);
    }
    return jsonResponse({
      inventory: [{ id: 206, name: 'Xanax', type: 'Drug', quantity: 50 }],
    });
  };

  const data = await fetchFactionArmoryRaw('V2_KEY', { fetchFn });
  assert.equal(urls.length, 2);
  assert.equal(urls[1], 'https://api.torn.com/v2/faction/inventory');
  assert.ok(Array.isArray(data.inventory));
});

test('error codes 2, 7, and 16 fail fast without retrying and return actionable messages', async () => {
  let code7Calls = 0;
  await assert.rejects(
    () =>
      fetchFactionArmoryRaw('NO_AA_KEY', {
        fetchFn: async () => {
          code7Calls++;
          return jsonResponse({ error: { code: 7, error: 'Incorrect ID-entity relation' } }, 403);
        },
      }),
    (err: unknown) => {
      assert.ok(err instanceof TornApiError);
      assert.equal(err.kind, 'no_faction_access');
      assert.equal(err.code, 7);
      assert.match(err.message, /Faction API access/i);
      return true;
    },
  );
  assert.equal(code7Calls, 1);

  let code16Calls = 0;
  await assert.rejects(
    () =>
      fetchFactionBalanceRaw('LOW_ACCESS_KEY', {
        fetchFn: async () => {
          code16Calls++;
          return jsonResponse({ error: { code: 16, error: 'Access level of this key is not high enough' } }, 403);
        },
      }),
    (err: unknown) => {
      assert.ok(err instanceof TornApiError);
      assert.equal(err.kind, 'no_faction_access');
      assert.equal(err.code, 16);
      assert.match(err.message, /access level/i);
      return true;
    },
  );
  assert.equal(code16Calls, 1);
});

test('rate limits (429 / code 5) retry with Retry-After and respect AbortSignal cancellation', async () => {
  let attempts = 0;
  const delays: number[] = [];

  const prices = await fetchTornItemMarketValues('RETRY_KEY', {
    fetchFn: async () => {
      attempts++;
      if (attempts === 1) {
        return jsonResponse({ error: { code: 5, error: 'Too many requests' } }, 429, {
          'Retry-After': '2',
        });
      }
      return jsonResponse({
        items: [{ id: 206, name: 'Xanax', value: { market_price: 840_000 } }],
      });
    },
    sleepFn: async (ms) => {
      delays.push(ms);
    },
  });

  assert.equal(attempts, 2);
  assert.deepEqual(delays, [2000]);
  assert.equal(prices.get(206), 840_000);

  const singlePrice = await fetchItemMarketValue('SINGLE_KEY', 206, {
    fetchFn: async () =>
      jsonResponse({
        itemmarket: {
          item: { id: 206, name: 'Xanax', average_price: 832_000 },
        },
      }),
  });
  assert.equal(singlePrice, 832_000);

  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    () =>
      fetchFactionArmoryRaw('CANCEL_KEY', {
        signal: controller.signal,
        fetchFn: async () => jsonResponse({ weapons: [] }),
      }),
    (err: unknown) => {
      assert.ok(err instanceof TornApiError);
      assert.equal(err.kind, 'aborted');
      return true;
    },
  );
});

test('fetchArmorySnapshot orchestrates full pipeline and degrades gracefully when balance or market prices fail', async () => {
  const seenUrls: string[] = [];
  const progressEvents: ArmoryFetchProgress[] = [];

  const fetchFn: typeof fetch = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('Authorization'), 'ApiKey FULL_PIPE_KEY');
    assert.equal(url.includes('FULL_PIPE_KEY'), false);
    seenUrls.push(url);

    if (url.includes('/user?selections=basic,faction')) {
      return jsonResponse({
        profile: { id: 1001, name: 'Quartermaster' },
        faction: { id: 55001, name: 'Midnight Press' },
      });
    }
    if (url.includes('/faction/?selections=')) {
      return jsonResponse({
        weapons: [{ ID: 399, name: 'Armalite M-15A4', quantity: 2, available: 1, loaned: 1, loaned_to: '2002' }],
        drugs: [{ ID: 206, name: 'Xanax', quantity: 10 }],
      });
    }
    if (url.includes('/faction/balance')) {
      // Simulate a role that has armory access but not banking access
      return jsonResponse({ error: { code: 7, error: 'Incorrect ID-entity relation' } }, 403);
    }
    if (url.includes('/faction/55001/members')) {
      return jsonResponse({
        members: [
          { id: 1001, name: 'Quartermaster', position: 'Co-leader' },
          { id: 2002, name: 'Sable', position: 'Enforcer' },
        ],
      });
    }
    if (url.includes('/torn/items')) {
      return jsonResponse({
        items: [
          { id: 399, name: 'Armalite M-15A4', value: { market_price: 24_000_000 } },
          { id: 206, name: 'Xanax', value: { market_price: 830_000 } },
        ],
      });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const { session, snapshot } = await fetchArmorySnapshot('FULL_PIPE_KEY', {
    fetchFn,
    pacingMs: 0,
    onProgress: progress => progressEvents.push(progress),
  });

  assert.equal(session.factionId, 55001);
  assert.equal(session.factionName, 'Midnight Press');
  assert.equal(seenUrls.length, 5);
  assert.ok(progressEvents.length >= 5);

  // Balance degradation should warn without crashing
  assert.equal(snapshot.balanceAvailable, false);
  assert.ok(snapshot.warnings.some(w => /balances were unavailable/i.test(w)));

  // Borrower name resolved from faction roster
  const armalite = snapshot.items.find(i => i.id === 399);
  assert.deepEqual(armalite?.loanedTo, [{ playerId: 2002, playerName: 'Sable' }]);
  assert.equal(snapshot.totalArmoryWorth, 2 * 24_000_000 + 10 * 830_000);
});
