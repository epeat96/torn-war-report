import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createTornRateLimiter,
  sharedTornRateLimiter,
  type RateLimitCooldownEvent,
  type TornRateLimiter,
} from '../../src/lib/torn-rate-limiter';
import { TornApiError, validateApiKey } from '../../src/lib/torn-client';
import { fetchArmorySnapshot, fetchFactionArmoryRaw } from '../../src/lib/torn-armory-client';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function createFakeClock(startMs = 1_000_000) {
  let now = startMs;
  const sleeps: number[] = [];
  return {
    nowFn: () => now,
    advance: (ms: number) => {
      now += ms;
    },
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

test('enforces default foreground (750ms) and backfill (1250ms) spacing and tracks status', async () => {
  const clock = createFakeClock(10_000);
  const limiter = createTornRateLimiter({
    nowFn: clock.nowFn,
    sleepFn: clock.sleepFn,
  });

  assert.deepEqual(limiter.getStatus(), {
    recentRequestsLastMinute: 0,
    cooldownUntil: 0,
    backfillSpacingMs: 1250,
  });

  await limiter.acquire('backfill');
  await limiter.acquire('backfill');
  await limiter.acquire('foreground');

  assert.deepEqual(clock.sleeps, [1250, 750]);
  assert.equal(clock.getNow(), 12_000);
  assert.deepEqual(limiter.getStatus(), {
    recentRequestsLastMinute: 3,
    cooldownUntil: 0,
    backfillSpacingMs: 1250,
  });

  // Advance past 60s window so old requests roll off
  clock.advance(60_000);
  assert.equal(limiter.getStatus().recentRequestsLastMinute, 0);
});

test('queued foreground waiters always dequeue ahead of queued backfill waiters', async () => {
  const clock = createFakeClock(50_000);
  const limiter = createTornRateLimiter({
    nowFn: clock.nowFn,
    sleepFn: clock.sleepFn,
  });

  // Prime lastRequestAt so queued waiters must wait
  await limiter.acquire('backfill');

  const order: string[] = [];
  const b1 = limiter.acquire('backfill').then(() => order.push('backfill-1'));
  const b2 = limiter.acquire('backfill').then(() => order.push('backfill-2'));
  const f1 = limiter.acquire('foreground').then(() => order.push('foreground-1'));
  const f2 = limiter.acquire('foreground').then(() => order.push('foreground-2'));

  await Promise.all([b1, b2, f1, f2]);

  assert.deepEqual(order, ['foreground-1', 'foreground-2', 'backfill-1', 'backfill-2']);
  assert.deepEqual(clock.sleeps, [750, 750, 1250, 1250]);
});

test('foreground waiter preempts a backfill waiter that is sleeping on a long wait', async () => {
  let now = 100_000;
  let sleepCalls = 0;
  let releaseSecondSleep: (() => void) | null = null;

  const limiter = createTornRateLimiter({
    nowFn: () => now,
    sleepFn: (ms, signal) =>
      new Promise<void>((resolve, reject) => {
        sleepCalls++;
        if (signal?.aborted) {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
          return;
        }
        const onAbort = () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        };
        signal?.addEventListener('abort', onAbort, { once: true });

        if (sleepCalls === 1) {
          // Hold backfill sleep open so foreground can arrive and preempt it
          releaseSecondSleep = () => {
            signal?.removeEventListener('abort', onAbort);
            now += ms;
            resolve();
          };
          return;
        }
        signal?.removeEventListener('abort', onAbort);
        now += ms;
        resolve();
      }),
  });

  await limiter.acquire('backfill');

  const order: string[] = [];
  const backfillPromise = limiter.acquire('backfill').then(() => order.push('backfill'));

  // Let drain() start sleeping on backfillPromise
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(sleepCalls, 1);

  const foregroundPromise = limiter.acquire('foreground').then(() => order.push('foreground'));
  await Promise.all([backfillPromise, foregroundPromise]);

  // Ensure the held sleep was aborted rather than manually released
  assert.ok(releaseSecondSleep !== null);
  assert.deepEqual(order, ['foreground', 'backfill']);
});

test('notifyRateLimited sets cooldown, steps backfill spacing down to 2000ms, emits subscriber events, and resets cleanly', async () => {
  const clock = createFakeClock(200_000);
  const limiter = createTornRateLimiter({
    nowFn: clock.nowFn,
    sleepFn: clock.sleepFn,
  });

  const events: RateLimitCooldownEvent[] = [];
  const unsubscribe = limiter.subscribe((event) => events.push(event));

  // Default retryAfterMs = 15_000
  limiter.notifyRateLimited();
  assert.deepEqual(limiter.getStatus(), {
    recentRequestsLastMinute: 0,
    cooldownUntil: 215_000,
    backfillSpacingMs: 2000,
  });

  // Shorter retryAfterMs must not shorten existing cooldown
  limiter.notifyRateLimited(3_000);
  assert.equal(limiter.getStatus().cooldownUntil, 215_000);

  // Acquiring waits for the full 15s cooldown and clears active state
  await limiter.acquire('backfill');
  assert.equal(clock.getNow(), 215_000);
  assert.deepEqual(clock.sleeps, [15_000]);

  // Subsequent backfill requests now use stepped-down 2000ms spacing
  await limiter.acquire('backfill');
  // Foreground still uses 750ms spacing
  await limiter.acquire('foreground');
  assert.deepEqual(clock.sleeps, [15_000, 2000, 750]);

  assert.equal(events.length, 3);
  assert.deepEqual(events[0], {
    active: true,
    waitMs: 15_000,
    reason: 'rate_limit',
    backfillSpacingMs: 2000,
  });
  assert.deepEqual(events[1], {
    active: true,
    waitMs: 15_000,
    reason: 'rate_limit',
    backfillSpacingMs: 2000,
  });
  assert.deepEqual(events[2], {
    active: false,
    waitMs: 0,
    reason: 'rate_limit',
    backfillSpacingMs: 2000,
  });

  unsubscribe();
  limiter.notifyRateLimited(5_000);
  assert.equal(events.length, 3, 'unsubscribed listener should not receive further events');

  limiter.reset();
  assert.deepEqual(limiter.getStatus(), {
    recentRequestsLastMinute: 0,
    cooldownUntil: 0,
    backfillSpacingMs: 1250,
  });
});

test('enforces rolling 60-second budget per lane and emits budget cooldown events', async () => {
  const clock = createFakeClock(1_000_000);
  const limiter = createTornRateLimiter({
    nowFn: clock.nowFn,
    sleepFn: clock.sleepFn,
    backfillMinSpacingMs: 1000,
    backfillMaxPerMinute: 45,
    foregroundMinSpacingMs: 750,
    foregroundMaxPerMinute: 65,
  });

  const events: RateLimitCooldownEvent[] = [];
  limiter.subscribe((e) => events.push(e));

  // Issue 45 backfill requests spaced by 1000ms: timestamps 1_000_000 .. 1_044_000
  for (let i = 0; i < 45; i++) {
    await limiter.acquire('backfill');
  }
  assert.equal(clock.getNow(), 1_044_000);
  assert.equal(limiter.getStatus().recentRequestsLastMinute, 45);
  assert.equal(events.length, 0);

  // Foreground still has budget (45 < 65), so it only waits 750ms spacing
  await limiter.acquire('foreground');
  assert.equal(clock.getNow(), 1_044_750);
  assert.equal(limiter.getStatus().recentRequestsLastMinute, 46);

  // Backfill needs < 45 requests in the rolling 60s window.
  // With 46 requests (at 1_000_000, 1_001_000, ..., 1_044_000, 1_044_750),
  // both 1_000_000 and 1_001_000 must age out -> ready at 1_061_000 (wait 16_250ms).
  await limiter.acquire('backfill');
  assert.equal(clock.getNow(), 1_061_000);
  assert.equal(limiter.getStatus().recentRequestsLastMinute, 45);

  assert.deepEqual(events, [
    {
      active: true,
      waitMs: 16_250,
      reason: 'budget',
      backfillSpacingMs: 1000,
    },
    {
      active: false,
      waitMs: 0,
      reason: 'budget',
      backfillSpacingMs: 1000,
    },
  ]);

  // Now fill up to 65 requests in the rolling window using foreground (65/min cap)
  const fgClock = createFakeClock(2_000_000);
  const fgLimiter = createTornRateLimiter({
    nowFn: fgClock.nowFn,
    sleepFn: fgClock.sleepFn,
    foregroundMinSpacingMs: 500,
    foregroundMaxPerMinute: 65,
  });
  for (let i = 0; i < 65; i++) {
    await fgLimiter.acquire('foreground');
  }
  // 65th request at 2_000_000 + 64*500 = 2_032_000
  assert.equal(fgClock.getNow(), 2_032_000);
  // 66th foreground request must wait until oldest (2_000_000) + 60_000 = 2_060_000
  await fgLimiter.acquire('foreground');
  assert.equal(fgClock.getNow(), 2_060_000);
});

test('AbortSignal cancels pre-aborted, queued, and sleeping waiters without wedging the queue', async () => {
  // 1. Pre-aborted signal rejects immediately without touching state
  const clock = createFakeClock(300_000);
  const limiter = createTornRateLimiter({
    nowFn: clock.nowFn,
    sleepFn: clock.sleepFn,
  });
  const preAborted = new AbortController();
  preAborted.abort();
  await assert.rejects(
    () => limiter.acquire('foreground', preAborted.signal),
    (err: unknown) => err instanceof Error && err.name === 'AbortError',
  );
  assert.equal(limiter.getStatus().recentRequestsLastMinute, 0);
  assert.equal(clock.sleeps.length, 0);

  // 2. Abort queued waiter before it reaches front of queue
  await limiter.acquire('backfill');
  const queuedController = new AbortController();
  const order: string[] = [];
  const p1 = limiter.acquire('backfill').then(() => order.push('p1'));
  const pAborted = limiter.acquire('backfill', queuedController.signal);
  const p2 = limiter.acquire('backfill').then(() => order.push('p2'));

  queuedController.abort();
  await assert.rejects(
    () => pAborted,
    (err: unknown) => err instanceof Error && err.name === 'AbortError',
  );
  await Promise.all([p1, p2]);
  assert.deepEqual(order, ['p1', 'p2']);
  assert.equal(limiter.getStatus().recentRequestsLastMinute, 3);

  // 3. Abort actively sleeping waiter and verify trailing waiter succeeds promptly
  let firstSleepStarted = false;
  const activeAbortLimiter = createTornRateLimiter({
    nowFn: () => Date.now(),
    foregroundMinSpacingMs: 25,
    backfillMinSpacingMs: 5000,
    sleepFn: (ms, signal) => {
      if (ms >= 1000) firstSleepStarted = true;
      return new Promise<void>((resolve, reject) => {
        if (signal?.aborted) {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
          return;
        }
        const onAbort = () => {
          clearTimeout(timer);
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        };
        const timer = setTimeout(() => {
          signal?.removeEventListener('abort', onAbort);
          resolve();
        }, ms);
        signal?.addEventListener('abort', onAbort, { once: true });
      });
    },
  });
  await activeAbortLimiter.acquire('foreground');

  const sleepingController = new AbortController();
  const start = Date.now();
  const sleepingBackfill = activeAbortLimiter.acquire('backfill', sleepingController.signal);
  // Wait for sleepingBackfill to actually enter sleepFn before aborting
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(firstSleepStarted, true);

  sleepingController.abort();
  const trailingForeground = activeAbortLimiter.acquire('foreground');

  await assert.rejects(
    () => sleepingBackfill,
    (err: unknown) => err instanceof Error && err.name === 'AbortError',
  );
  await trailingForeground;
  const elapsed = Date.now() - start;
  assert.ok(elapsed < 1000, `expected queue to continue promptly after abort, took ${elapsed}ms`);
  assert.equal(activeAbortLimiter.getStatus().recentRequestsLastMinute, 2);

  // Also test two backfill waiters where the first is actively sleeping when aborted
  let backfillSleepCount = 0;
  let now = 400_000;
  const controlledLimiter = createTornRateLimiter({
    nowFn: () => now,
    backfillMinSpacingMs: 1250,
    sleepFn: (ms, signal) =>
      new Promise<void>((resolve, reject) => {
        backfillSleepCount++;
        if (signal?.aborted) {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
          return;
        }
        if (backfillSleepCount === 1) {
          signal?.addEventListener(
            'abort',
            () => {
              const err = new Error('Aborted');
              err.name = 'AbortError';
              reject(err);
            },
            { once: true },
          );
          return;
        }
        now += ms;
        resolve();
      }),
  });
  await controlledLimiter.acquire('backfill');
  const firstController = new AbortController();
  const b1 = controlledLimiter.acquire('backfill', firstController.signal);
  const b2 = controlledLimiter.acquire('backfill');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(backfillSleepCount, 1);
  firstController.abort();
  await assert.rejects(
    () => b1,
    (err: unknown) => err instanceof Error && err.name === 'AbortError',
  );
  await b2;
  assert.equal(backfillSleepCount, 2);
  assert.equal(controlledLimiter.getStatus().recentRequestsLastMinute, 2);
});

test('torn-client and torn-armory-client integrate with rateLimiter and notify on 429 / code 5', async () => {
  assert.ok(sharedTornRateLimiter && typeof sharedTornRateLimiter.acquire === 'function');

  // Verify torn-client acquires and calls notifyRateLimited on 429 + Retry-After
  const clientEvents: string[] = [];
  const notifiedDelays: Array<number | undefined> = [];
  const spyLimiter: TornRateLimiter = {
    async acquire(priority) {
      clientEvents.push(`acquire:${priority}`);
    },
    notifyRateLimited(retryAfterMs) {
      notifiedDelays.push(retryAfterMs);
      clientEvents.push(`rate_limited:${retryAfterMs}`);
    },
    getStatus() {
      return { recentRequestsLastMinute: 0, cooldownUntil: 0, backfillSpacingMs: 1250 };
    },
    subscribe() {
      return () => {};
    },
    reset() {},
  };

  let clientAttempts = 0;
  const session = await validateApiKey('RATE_CLIENT_KEY', {
    rateLimiter: spyLimiter,
    retryBaseDelayMs: 500,
    sleepFn: async () => {},
    fetchFn: async () => {
      clientAttempts++;
      clientEvents.push(`fetch:${clientAttempts}`);
      if (clientAttempts === 1) {
        return jsonResponse({ error: { code: 5, error: 'Too many requests' } }, 429, {
          'Retry-After': '4',
        });
      }
      return jsonResponse({
        profile: { id: 10, name: 'Scout' },
        faction: { id: 20, name: 'Press' },
      });
    },
  });

  assert.equal(session.userName, 'Scout');
  assert.deepEqual(clientEvents, [
    'acquire:foreground',
    'fetch:1',
    'rate_limited:4000',
    'acquire:foreground',
    'fetch:2',
  ]);
  assert.deepEqual(notifiedDelays, [4000]);

  // Verify torn-armory-client acquires and calls notifyRateLimited on Torn code 5 (exponential delay)
  const armoryNotified: Array<number | undefined> = [];
  let armoryAcquireCount = 0;
  const armoryLimiter: TornRateLimiter = {
    async acquire(priority) {
      assert.equal(priority, 'foreground');
      armoryAcquireCount++;
    },
    notifyRateLimited(retryAfterMs) {
      armoryNotified.push(retryAfterMs);
    },
    getStatus() {
      return { recentRequestsLastMinute: 0, cooldownUntil: 0, backfillSpacingMs: 1250 };
    },
    subscribe() {
      return () => {};
    },
    reset() {},
  };

  let armoryAttempts = 0;
  const rawArmory = await fetchFactionArmoryRaw('RATE_ARMORY_KEY', {
    rateLimiter: armoryLimiter,
    retryBaseDelayMs: 750,
    sleepFn: async () => {},
    fetchFn: async () => {
      armoryAttempts++;
      if (armoryAttempts === 1) {
        return jsonResponse({ error: { code: 5, error: 'Too many requests' } }, 200);
      }
      return jsonResponse({
        drugs: [{ ID: 206, name: 'Xanax', quantity: 10 }],
      });
    },
  });

  assert.ok(Array.isArray(rawArmory.drugs));
  assert.equal(armoryAcquireCount, 2);
  assert.deepEqual(armoryNotified, [750]);

  // Verify abort during acquire translates to TornApiError('aborted')
  const abortController = new AbortController();
  const realAbortLimiter = createTornRateLimiter({
    foregroundMinSpacingMs: 5000,
  });
  await realAbortLimiter.acquire('foreground');
  setTimeout(() => abortController.abort(), 15);
  await assert.rejects(
    () =>
      fetchFactionArmoryRaw('ABORT_ARMORY_KEY', {
        rateLimiter: realAbortLimiter,
        signal: abortController.signal,
        fetchFn: async () => jsonResponse({ drugs: [] }),
      }),
    (err: unknown) => err instanceof TornApiError && err.kind === 'aborted',
  );

  // Verify fetchArmorySnapshot forwards rateLimiter to validateApiKey & fetchFactionMembers too
  let snapshotAcquires = 0;
  const snapshotLimiter: TornRateLimiter = {
    async acquire(priority) {
      assert.equal(priority, 'foreground');
      snapshotAcquires++;
    },
    notifyRateLimited() {},
    getStatus() {
      return { recentRequestsLastMinute: 0, cooldownUntil: 0, backfillSpacingMs: 1250 };
    },
    subscribe() {
      return () => {};
    },
    reset() {},
  };

  await fetchArmorySnapshot('SNAP_KEY', {
    rateLimiter: snapshotLimiter,
    pacingMs: 0,
    fetchFn: async (input) => {
      const url = String(input);
      if (url.includes('/user?selections=basic,faction')) {
        return jsonResponse({
          profile: { id: 1, name: 'QM' },
          faction: { id: 55, name: 'Press' },
        });
      }
      if (url.includes('/faction/?selections=')) {
        return jsonResponse({ drugs: [{ ID: 206, name: 'Xanax', quantity: 5 }] });
      }
      if (url.includes('/faction/balance')) {
        return jsonResponse({ balance: { money: 1000, points: 0 }, members: [] });
      }
      if (url.includes('/faction/55/members')) {
        return jsonResponse({ members: [{ id: 1, name: 'QM', position: 'Leader' }] });
      }
      if (url.includes('/torn/items')) {
        return jsonResponse({ items: [{ id: 206, name: 'Xanax', value: { market_price: 830_000 } }] });
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
  });
  assert.equal(snapshotAcquires, 5, 'all 5 snapshot requests should pass through rateLimiter');
});
