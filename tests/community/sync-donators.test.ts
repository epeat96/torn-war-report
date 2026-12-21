import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, test } from 'node:test';
import {
  DEFAULT_OUT_PATH,
  MAX_SHOUTOUT_LENGTH,
  createEmptyDonatorsData,
  extractXanaxDonationFromLog,
  normalizeLogResponse,
  parseCliArgs,
  parseDonationMessage,
  runCli,
  sanitizeShoutoutText,
  syncDonators,
} from '../../scripts/sync-donators.mjs';

const NOOP_SLEEP = async () => {};

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    },
  } as Response;
}

function asFetch(
  handler: (url: string, init?: RequestInit) => Promise<Response>,
): typeof fetch {
  return ((input: string | URL | Request, init?: RequestInit) =>
    handler(String(input), init)) as typeof fetch;
}

describe('sync-donators CLI argument parsing', () => {
  test('parses --api-key, flags, and defaults cleanly', () => {
    const opts = parseCliArgs([
      '--api-key',
      'SECRET_KEY_123',
      '--from',
      '1700000000',
      '--to=1700009999',
      '--out',
      'tmp/custom-donators.json',
      '--dry-run',
      '--full',
      '--refresh-names',
      '--limit',
      '10',
    ]);

    assert.equal(opts.apiKey, 'SECRET_KEY_123');
    assert.equal(opts.from, 1700000000);
    assert.equal(opts.to, 1700009999);
    assert.equal(opts.out, resolve('tmp/custom-donators.json'));
    assert.equal(opts.dryRun, true);
    assert.equal(opts.full, true);
    assert.equal(opts.refreshNames, true);
    assert.equal(opts.limit, 10);
    assert.equal(opts.help, false);
  });

  test('supports positional API key and --help without API key', () => {
    const positional = parseCliArgs(['POSITIONAL_KEY', '--dry-run']);
    assert.equal(positional.apiKey, 'POSITIONAL_KEY');
    assert.equal(positional.out, DEFAULT_OUT_PATH);
    assert.equal(positional.dryRun, true);

    const help = parseCliArgs(['--help']);
    assert.equal(help.help, true);
    assert.equal(help.apiKey, '');
  });

  test('reads EPEAT_FULL_ACCESS_APIKEY or TORN_API_KEY from env without CLI args, with CLI taking precedence', () => {
    const fromEnv = parseCliArgs([], { EPEAT_FULL_ACCESS_APIKEY: 'ENV_SECRET_KEY' });
    assert.equal(fromEnv.apiKey, 'ENV_SECRET_KEY');

    const fromFallbackEnv = parseCliArgs([], { TORN_API_KEY: 'FALLBACK_ENV_KEY' });
    assert.equal(fromFallbackEnv.apiKey, 'FALLBACK_ENV_KEY');

    const cliWins = parseCliArgs(['--api-key', 'CLI_KEY'], {
      EPEAT_FULL_ACCESS_APIKEY: 'ENV_SECRET_KEY',
    });
    assert.equal(cliWins.apiKey, 'CLI_KEY');
  });

  test('throws descriptive errors on missing key, unknown flags, or invalid ranges', () => {
    assert.throws(() => parseCliArgs([], {}), /Missing Torn Full Access API key/);
    assert.throws(() => parseCliArgs(['--bogus', 'KEY']), /Unknown option/);
    assert.throws(() => parseCliArgs(['KEY', '--from', '200', '--to', '100']), /--from timestamp/);
    assert.throws(() => parseCliArgs(['KEY', '--limit', '0']), /Invalid value for --limit/);
  });
});

describe('Torn log normalization and Xanax (206) extraction', () => {
  test('normalizes both array and object-map Torn log shapes', () => {
    const fromArray = normalizeLogResponse({
      log: [{ id: 'log_1', timestamp: 1700000100, log: 4103, data: { sender: 111, item: 206, qty: 2 } }],
    });
    assert.equal(fromArray.length, 1);
    assert.equal(fromArray[0].id, 'log_1');

    const fromMap = normalizeLogResponse({
      log: {
        log_map_1: { timestamp: 1700000200, log: 4103, data: { sender: 222, item: 206, qty: 4 } },
      },
    });
    assert.equal(fromMap.length, 1);
    assert.equal(fromMap[0].id, 'log_map_1');
  });

  test('extracts Xanax across data.items and data.item/data.qty shapes and filters invalid events', () => {
    // Shape A: data.items array with mixed items
    const shapeA = extractXanaxDonationFromLog({
      id: 'l1',
      log: 4103,
      timestamp: 1700001000,
      data: {
        sender: 1001,
        items: [
          { id: 180, qty: 10 },
          { id: 206, qty: 3 },
          { id: 206, qty: 2 },
        ],
      },
    });
    assert.deepEqual(shapeA, { logId: 'l1', senderId: 1001, xanaxQty: 5, timestamp: 1700001000 });

    // Shape B: data.item + data.qty
    const shapeB = extractXanaxDonationFromLog({
      id: 'l2',
      details: { id: 4103 },
      timestamp: 1700001100,
      data: { sender: '2002', item: 206, qty: 4 },
    });
    assert.deepEqual(shapeB, { logId: 'l2', senderId: 2002, xanaxQty: 4, timestamp: 1700001100 });

    // Non-Xanax item ignored
    assert.equal(
      extractXanaxDonationFromLog({
        id: 'l3',
        log: 4103,
        timestamp: 1700001200,
        data: { sender: 1001, items: [{ id: 180, qty: 5 }] },
      }),
      null,
    );

    // Anonymous send ignored
    assert.equal(
      extractXanaxDonationFromLog({
        id: 'l4',
        log: 4103,
        timestamp: 1700001300,
        data: { sender: 0, anonymous: 1, item: 206, qty: 10 },
      }),
      null,
    );

    // Self send (Epeat 3633222) ignored
    assert.equal(
      extractXanaxDonationFromLog({
        id: 'l5',
        log: 4103,
        timestamp: 1700001400,
        data: { sender: 3633222, item: 206, qty: 10 },
      }),
      null,
    );

    // Non-4103 log type ignored
    assert.equal(
      extractXanaxDonationFromLog({
        id: 'l6',
        log: 4102,
        timestamp: 1700001500,
        data: { sender: 1001, item: 206, qty: 2 },
      }),
      null,
    );
  });
});

describe('incremental sync, pagination, cache-first names, and API key security', () => {
  test('initial sync paginates, deduplicates, resolves names via Authorization header, and retries on 429/code 5', async () => {
    const apiKey = 'SUPER_SECRET_FULL_KEY_999';
    const seenUrls: string[] = [];
    const seenAuthHeaders: string[] = [];
    let pageCalls = 0;
    let code5Retries = 0;

    const mockFetch = asFetch(async (url, init) => {
      seenUrls.push(url);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      seenAuthHeaders.push(headers.Authorization ?? '');
      assert.equal(url.includes(apiKey), false, 'API key must never appear in request URL');

      if (url.includes('/user/log')) {
        // First log call simulates Torn rate-limit code 5 once
        if (code5Retries === 0) {
          code5Retries += 1;
          return jsonResponse({ error: { code: 5, error: 'Too many requests' } }, 200);
        }
        pageCalls += 1;
        if (pageCalls === 1) {
          // Full page (pageSize = 2) with boundary timestamp 1700002000
          return jsonResponse({
            log: [
              { id: 'log_a', log: 4103, timestamp: 1700003000, data: { sender: 101, items: [{ id: 206, qty: 3 }] } },
              { id: 'log_b', log: 4103, timestamp: 1700002000, data: { sender: 202, item: 206, qty: 5 } },
            ],
          });
        }
        if (pageCalls === 2) {
          // Page 2 overlaps boundary timestamp 1700002000 (repeats log_b) and returns older log_c
          return jsonResponse({
            log: {
              log_b: { log: 4103, timestamp: 1700002000, data: { sender: 202, item: 206, qty: 5 } },
              log_c: { log: 4103, timestamp: 1700001000, data: { sender: 303, item: 206, qty: 1 } },
            },
          });
        }
        // Page 3 has no older logs -> pagination terminates cleanly
        return jsonResponse({ log: [] });
      }

      if (url.endsWith('/user/101/basic')) {
        return jsonResponse({ profile: { id: 101, name: 'Vesper' } });
      }
      if (url.endsWith('/user/202/basic')) {
        return jsonResponse({ name: 'Marlowe' });
      }
      if (url.endsWith('/user/303/basic')) {
        return jsonResponse({ error: { code: 6, error: 'Incorrect ID' } }, 200);
      }

      throw new Error(`Unexpected URL: ${url}`);
    });

    const result = await syncDonators({
      apiKey,
      existingData: createEmptyDonatorsData(),
      nowUnixSeconds: 1700004000,
      fetchImpl: mockFetch,
      sleep: NOOP_SLEEP,
      paceMs: 0,
      baseBackoffMs: 0,
      pageSize: 2,
    });

    assert.ok(seenAuthHeaders.every((h) => h === `ApiKey ${apiKey}`));
    assert.equal(result.stats.logPagesFetched, 3);
    assert.equal(result.stats.nameLookups, 3);
    assert.equal(result.stats.newDonationsCount, 3);
    assert.equal(result.stats.newXanaxAdded, 9);
    assert.equal(result.data.syncState.latestLogTimestamp, 1700003000);
    assert.deepEqual(result.data.syncState.seenLogIds, ['log_a', 'log_b', 'log_c']);

    assert.deepEqual(result.data.donators, [
      { tornId: 202, name: 'Marlowe', xanaxCount: 5, firstDonatedAt: 1700002000, lastDonatedAt: 1700002000 },
      { tornId: 101, name: 'Vesper', xanaxCount: 3, firstDonatedAt: 1700003000, lastDonatedAt: 1700003000 },
      { tornId: 303, name: 'Player #303', xanaxCount: 1, firstDonatedAt: 1700001000, lastDonatedAt: 1700001000 },
    ]);

    // Ensure no secret leaked into serialized JSON
    assert.equal(JSON.stringify(result.data).includes(apiKey), false);
    assert.ok(seenUrls.some((u) => u.includes('to=1700002000')));
  });

  test('incremental second run derives from/to, makes 0 lookups for cached names, skips boundary duplicates, and preserves note/tier', async () => {
    const apiKey = 'INC_KEY_456';
    const existingData = {
      version: 1,
      recipient: { name: 'Epeat', tornId: 3633222 },
      item: { id: 206, name: 'Xanax' },
      syncState: {
        lastSyncedAt: 1700004000,
        latestLogTimestamp: 1700003000,
        seenLogIds: ['log_a', 'log_b'],
      },
      donators: [
        {
          tornId: 101,
          name: 'Vesper',
          xanaxCount: 3,
          firstDonatedAt: 1700003000,
          lastDonatedAt: 1700003000,
          note: 'Founding syndicate donor',
          tier: 'founding',
        },
        {
          tornId: 202,
          name: 'Marlowe',
          xanaxCount: 5,
          firstDonatedAt: 1700002000,
          lastDonatedAt: 1700002000,
        },
      ],
    };

    const requestedUrls: string[] = [];
    const mockFetch = asFetch(async (url) => {
      requestedUrls.push(url);
      if (url.includes('/user/log')) {
        return jsonResponse({
          log: [
            // Brand new donation from existing patron 101
            { id: 'log_d', log: 4103, timestamp: 1700005000, data: { sender: 101, item: 206, qty: 4 } },
            // Brand new donation from brand new patron 404
            { id: 'log_e', log: 4103, timestamp: 1700004500, data: { sender: 404, items: [{ id: 206, qty: 2 }] } },
            // Boundary duplicate log_a at timestamp 1700003000 — must NOT double-count!
            { id: 'log_a', log: 4103, timestamp: 1700003000, data: { sender: 101, items: [{ id: 206, qty: 3 }] } },
          ],
        });
      }
      if (url.endsWith('/user/404/basic')) {
        return jsonResponse({ profile: { id: 404, name: 'Kestrel' } });
      }
      throw new Error(`Unexpected redundant lookup: ${url}`);
    });

    const result = await syncDonators({
      apiKey,
      existingData,
      nowUnixSeconds: 1700006000,
      fetchImpl: mockFetch,
      sleep: NOOP_SLEEP,
      paceMs: 0,
    });

    // Auto-derived window from latestLogTimestamp to nowUnixSeconds
    assert.equal(result.stats.mode, 'incremental');
    assert.equal(result.stats.windowFrom, 1700003000);
    assert.equal(result.stats.windowTo, 1700006000);
    assert.ok(requestedUrls[0].includes('from=1700003000'));
    assert.ok(requestedUrls[0].includes('to=1700006000'));

    // Minimal API calls: 1 log page + 1 lookup ONLY for new patron 404 (0 lookups for 101 and 202!)
    assert.equal(result.stats.logPagesFetched, 1);
    assert.equal(result.stats.nameLookups, 1);
    assert.equal(result.stats.totalApiRequests, 2);
    assert.equal(result.stats.skippedDuplicateLogs, 1);
    assert.equal(result.stats.newDonationsCount, 2);
    assert.equal(result.stats.newXanaxAdded, 6);

    // 101 moves from 3 -> 7 (not 10!), preserving note & tier and keeping firstDonatedAt
    assert.deepEqual(result.data.donators, [
      {
        tornId: 101,
        name: 'Vesper',
        xanaxCount: 7,
        firstDonatedAt: 1700003000,
        lastDonatedAt: 1700005000,
        note: 'Founding syndicate donor',
        tier: 'founding',
      },
      {
        tornId: 202,
        name: 'Marlowe',
        xanaxCount: 5,
        firstDonatedAt: 1700002000,
        lastDonatedAt: 1700002000,
      },
      {
        tornId: 404,
        name: 'Kestrel',
        xanaxCount: 2,
        firstDonatedAt: 1700004500,
        lastDonatedAt: 1700004500,
      },
    ]);
  });

  test('--full rebuilds counts from scratch while reusing cached names and preserving note/tier', async () => {
    const existingData = {
      version: 1,
      recipient: { name: 'Epeat', tornId: 3633222 },
      item: { id: 206, name: 'Xanax' },
      syncState: {
        lastSyncedAt: 1700004000,
        latestLogTimestamp: 1700003000,
        seenLogIds: ['old_stale_log'],
      },
      donators: [
        {
          tornId: 101,
          name: 'Vesper',
          xanaxCount: 999,
          note: 'Verified founding patron',
          tier: 'benefactor',
        },
      ],
    };

    const urls: string[] = [];
    const mockFetch = asFetch(async (url) => {
      urls.push(url);
      if (url.includes('/user/log')) {
        return jsonResponse({
          log: [
            { id: 'fresh_1', log: 4103, timestamp: 1700002500, data: { sender: 101, item: 206, qty: 6 } },
          ],
        });
      }
      throw new Error(`Should not have fetched cached user name: ${url}`);
    });

    const result = await syncDonators({
      apiKey: 'FULL_KEY',
      existingData,
      full: true,
      nowUnixSeconds: 1700007000,
      fetchImpl: mockFetch,
      sleep: NOOP_SLEEP,
      paceMs: 0,
    });

    assert.equal(result.stats.mode, 'full');
    assert.equal(result.stats.windowFrom, null);
    assert.equal(urls[0].includes('from='), false);
    assert.equal(result.stats.nameLookups, 0);
    assert.deepEqual(result.data.syncState.seenLogIds, ['fresh_1']);
    assert.deepEqual(result.data.donators, [
      {
        tornId: 101,
        name: 'Vesper',
        xanaxCount: 6,
        firstDonatedAt: 1700002500,
        lastDonatedAt: 1700002500,
        note: 'Verified founding patron',
        tier: 'benefactor',
      },
    ]);
  });

  test('enforces and preserves syncState.minLogTimestamp across incremental and --full runs', async () => {
    const cutoff = 1797811200; // 2026-12-21T00:00:00Z
    const requestedUrls: string[] = [];

    const existingData = {
      ...createEmptyDonatorsData(),
      syncState: {
        minLogTimestamp: cutoff,
        lastSyncedAt: null,
        latestLogTimestamp: null,
        seenLogIds: [],
      },
    };

    const fetchImpl = asFetch(async (url) => {
      requestedUrls.push(url);
      if (url.includes('/user/log')) {
        return jsonResponse({
          log: [
            // Older than cutoff — must be ignored even if returned by Torn
            { id: 'old_log', timestamp: cutoff - 10, log: 4103, data: { sender: 111, item: 206, qty: 50 } },
            // On/after cutoff — must be counted
            { id: 'new_log', timestamp: cutoff + 60, log: 4103, data: { sender: 222, item: 206, qty: 3 } },
          ],
        });
      }
      if (url.includes('/user/222/basic')) {
        return jsonResponse({ profile: { id: 222, name: 'FreshPatron' } });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const result = await syncDonators({
      apiKey: 'TEST_KEY',
      existingData,
      full: true,
      nowUnixSeconds: cutoff + 300,
      fetchImpl,
      sleep: NOOP_SLEEP,
    });

    assert.equal(result.stats.windowFrom, cutoff);
    assert.ok(requestedUrls[0].includes(`from=${cutoff}`), 'Expected from=cutoff in Torn query');
    assert.equal(result.data.syncState.minLogTimestamp, cutoff);
    assert.equal(result.data.donators.length, 1);
    assert.equal(result.data.donators[0].name, 'FreshPatron');
    assert.equal(result.data.donators[0].xanaxCount, 3);
  });

  test('parseDonationMessage & sanitizeShoutoutText parse shoutout, anon, and gift commands safely', () => {
    assert.deepEqual(parseDonationMessage(''), {
      isAnonymous: false,
      giftTornId: null,
      shoutout: null,
    });
    assert.deepEqual(parseDonationMessage('anon'), {
      isAnonymous: true,
      giftTornId: null,
      shoutout: null,
    });
    assert.deepEqual(parseDonationMessage('Please keep me anonymous'), {
      isAnonymous: true,
      giftTornId: null,
      shoutout: null,
    });
    assert.deepEqual(parseDonationMessage('shoutout Go Anonymous Heroes!'), {
      isAnonymous: false,
      giftTornId: null,
      shoutout: 'Go Anonymous Heroes!',
    });
    assert.deepEqual(parseDonationMessage('gift 3416165'), {
      isAnonymous: false,
      giftTornId: 3416165,
      shoutout: null,
    });
    assert.deepEqual(parseDonationMessage('gift [3416165] shoutout Best war caller!'), {
      isAnonymous: false,
      giftTornId: 3416165,
      shoutout: 'Best war caller!',
    });
    assert.deepEqual(parseDonationMessage('gift 3416165 anon'), {
      isAnonymous: true,
      giftTornId: 3416165,
      shoutout: null,
    });

    // Strips URLs, angle brackets, and clamps to MAX_SHOUTOUT_LENGTH
    assert.equal(
      sanitizeShoutoutText('Visit https://evil.example <script>Go Team!</script>'),
      'Visit script Go Team! /script',
    );
    const veryLong = 'A'.repeat(120);
    assert.equal(sanitizeShoutoutText(veryLong)?.length, MAX_SHOUTOUT_LENGTH);
  });

  test('syncDonators applies shoutout notes chronologically, credits gift <playerId>, and skips anon messages', async () => {
    const fetchImpl = asFetch(async (url) => {
      if (url.includes('/user/log')) {
        return jsonResponse({
          log: [
            // Newer shoutout from 111 (sent in reverse chronological order like Torn API)
            {
              id: 'log_new_shout',
              timestamp: 1797820000,
              log: 4103,
              data: { sender: 111, item: 206, qty: 2, message: 'shoutout Second shoutout wins!' },
            },
            // Gift from 111 to 222 with shoutout
            {
              id: 'log_gift',
              timestamp: 1797815000,
              log: 4103,
              data: { sender: 111, item: 206, qty: 4, message: 'gift 222 shoutout For our leader' },
            },
            // Anonymous command from 333 (must be excluded)
            {
              id: 'log_anon',
              timestamp: 1797814000,
              log: 4103,
              data: { sender: 333, item: 206, qty: 10, message: 'anon' },
            },
            // Earlier shoutout from 111
            {
              id: 'log_old_shout',
              timestamp: 1797812000,
              log: 4103,
              data: { sender: 111, item: 206, qty: 1, message: 'shoutout First shoutout' },
            },
          ],
        });
      }
      if (url.includes('/user/111/basic')) {
        return jsonResponse({ profile: { id: 111, name: 'SenderOne' } });
      }
      if (url.includes('/user/222/basic')) {
        return jsonResponse({ profile: { id: 222, name: 'GiftedLeader' } });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const result = await syncDonators({
      apiKey: 'TEST_KEY',
      existingData: createEmptyDonatorsData(),
      nowUnixSeconds: 1797830000,
      fetchImpl,
      sleep: NOOP_SLEEP,
    });

    assert.equal(result.data.donators.length, 2);
    assert.equal(result.data.donators[0].tornId, 222);
    assert.equal(result.data.donators[0].name, 'GiftedLeader');
    assert.equal(result.data.donators[0].xanaxCount, 4);
    assert.equal(result.data.donators[0].note, 'For our leader');

    assert.equal(result.data.donators[1].tornId, 111);
    assert.equal(result.data.donators[1].name, 'SenderOne');
    assert.equal(result.data.donators[1].xanaxCount, 3);
    assert.equal(result.data.donators[1].note, 'Second shoutout wins!');
  });

  test('runCli supports --dry-run (no disk writes), file writes, --limit, and --refresh-names', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'torn-donators-test-'));
    try {
      const outPath = join(dir, 'donators.json');
      const outputLines: string[] = [];

      const mockFetch = asFetch(async (url) => {
        if (url.includes('/user/log')) {
          return jsonResponse({
            log: [
              { id: 'c1', log: 4103, timestamp: 1700010000, data: { sender: 10, item: 206, qty: 8 } },
              { id: 'c2', log: 4103, timestamp: 1700010100, data: { sender: 20, item: 206, qty: 2 } },
            ],
          });
        }
        if (url.endsWith('/user/10/basic')) {
          return jsonResponse({ profile: { name: 'AlphaPatron' } });
        }
        if (url.endsWith('/user/20/basic')) {
          return jsonResponse({ profile: { name: 'BetaPatron' } });
        }
        throw new Error(`Unexpected URL: ${url}`);
      });

      // Dry run prints summary and does NOT create file
      await runCli(['--api-key', 'CLI_SECRET', '--out', outPath, '--dry-run'], {
        fetchImpl: mockFetch,
        sleep: NOOP_SLEEP,
        paceMs: 0,
        nowUnixSeconds: 1700010200,
        stdout: (line: string) => outputLines.push(line),
      });
      assert.equal(existsSync(outPath), false);
      assert.match(outputLines.join('\n'), /dry-run/);
      assert.equal(outputLines.join('\n').includes('CLI_SECRET'), false);

      // Real run with --limit 1 writes valid JSON with top 1 patron
      await runCli(['--api-key', 'CLI_SECRET', '--out', outPath, '--limit', '1'], {
        fetchImpl: mockFetch,
        sleep: NOOP_SLEEP,
        paceMs: 0,
        nowUnixSeconds: 1700010200,
        stdout: () => {},
      });
      assert.equal(existsSync(outPath), true);
      const written = JSON.parse(readFileSync(outPath, 'utf8'));
      assert.equal(written.donators.length, 1);
      assert.equal(written.donators[0].name, 'AlphaPatron');
      assert.equal(written.donators[0].xanaxCount, 8);

      // Seed renamed name and verify --refresh-names updates it
      writeFileSync(
        outPath,
        `${JSON.stringify({ ...written, donators: [{ ...written.donators[0], name: 'OldName' }] }, null, 2)}\n`,
      );
      let refreshLookupCount = 0;
      await runCli(['--api-key', 'CLI_SECRET', '--out', outPath, '--refresh-names'], {
        fetchImpl: asFetch(async (url) => {
          if (url.includes('/user/log')) return jsonResponse({ log: [] });
          if (url.endsWith('/user/10/basic')) {
            refreshLookupCount += 1;
            return jsonResponse({ profile: { name: 'RenamedPatron' } });
          }
          throw new Error(`Unexpected URL: ${url}`);
        }),
        sleep: NOOP_SLEEP,
        paceMs: 0,
        nowUnixSeconds: 1700010300,
        stdout: () => {},
      });
      assert.equal(refreshLookupCount, 1);
      const refreshed = JSON.parse(readFileSync(outPath, 'utf8'));
      assert.equal(refreshed.donators[0].name, 'RenamedPatron');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
