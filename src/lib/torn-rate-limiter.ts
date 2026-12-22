export type TornRequestPriority = 'foreground' | 'backfill';

export interface RateLimitCooldownEvent {
  active: boolean;
  waitMs: number;
  reason: 'rate_limit' | 'budget';
  backfillSpacingMs: number;
}

export interface TornRateLimiterOptions {
  nowFn?: () => number;
  sleepFn?: (ms: number, signal?: AbortSignal) => Promise<void>;
  foregroundMinSpacingMs?: number;
  foregroundMaxPerMinute?: number;
  backfillMinSpacingMs?: number;
  backfillMaxPerMinute?: number;
  backfillCooldownSpacingMs?: number;
}

export interface TornRateLimiterStatus {
  recentRequestsLastMinute: number;
  cooldownUntil: number;
  backfillSpacingMs: number;
}

export interface TornRateLimiter {
  acquire(priority: TornRequestPriority, signal?: AbortSignal): Promise<void>;
  notifyRateLimited(retryAfterMs?: number): void;
  getStatus(): TornRateLimiterStatus;
  subscribe(listener: (event: RateLimitCooldownEvent) => void): () => void;
  reset(): void;
}

const ROLLING_WINDOW_MS = 60_000;
const DEFAULT_FOREGROUND_MIN_SPACING_MS = 750;
const DEFAULT_FOREGROUND_MAX_PER_MINUTE = 65;
const DEFAULT_BACKFILL_MIN_SPACING_MS = 1250;
const DEFAULT_BACKFILL_MAX_PER_MINUTE = 45;
const DEFAULT_BACKFILL_COOLDOWN_SPACING_MS = 2000;
const DEFAULT_RATE_LIMIT_COOLDOWN_MS = 15_000;

interface Waiter {
  priority: TornRequestPriority;
  signal?: AbortSignal;
  resolve: () => void;
  reject: (err: unknown) => void;
  settled: boolean;
  onAbort?: () => void;
}

function createAbortError(signal?: AbortSignal): Error {
  const err = new Error('Request cancelled.');
  err.name = 'AbortError';
  if (signal?.reason !== undefined) {
    (err as Error & { cause?: unknown }).cause = signal.reason;
  }
  return err;
}

function defaultAbortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError(signal));
  }
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError(signal));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function awaitSleep(
  sleepFn: (ms: number, signal?: AbortSignal) => Promise<void>,
  ms: number,
  signal: AbortSignal,
): Promise<void> {
  if (signal.aborted) {
    return Promise.reject(createAbortError(signal));
  }
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      reject(createAbortError(signal));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    sleepFn(ms, signal).then(
      () => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

function removeFromQueue(queue: Waiter[], waiter: Waiter): void {
  const idx = queue.indexOf(waiter);
  if (idx !== -1) {
    queue.splice(idx, 1);
  }
}

export function createTornRateLimiter(options: TornRateLimiterOptions = {}): TornRateLimiter {
  const nowFn = options.nowFn ?? (() => Date.now());
  const sleepFn = options.sleepFn ?? defaultAbortableSleep;
  const foregroundMinSpacingMs = Math.max(
    0,
    options.foregroundMinSpacingMs ?? DEFAULT_FOREGROUND_MIN_SPACING_MS,
  );
  const foregroundMaxPerMinute = Math.max(
    1,
    Math.floor(options.foregroundMaxPerMinute ?? DEFAULT_FOREGROUND_MAX_PER_MINUTE),
  );
  const baseBackfillMinSpacingMs = Math.max(
    0,
    options.backfillMinSpacingMs ?? DEFAULT_BACKFILL_MIN_SPACING_MS,
  );
  const backfillMaxPerMinute = Math.max(
    1,
    Math.floor(options.backfillMaxPerMinute ?? DEFAULT_BACKFILL_MAX_PER_MINUTE),
  );
  const backfillCooldownSpacingMs = Math.max(
    baseBackfillMinSpacingMs,
    options.backfillCooldownSpacingMs ?? DEFAULT_BACKFILL_COOLDOWN_SPACING_MS,
  );

  const timestamps: number[] = [];
  let lastRequestAt: number | null = null;
  let cooldownUntil = 0;
  let backfillSpacingMs = baseBackfillMinSpacingMs;
  let activeReason: 'rate_limit' | 'budget' | null = null;

  const listeners = new Set<(event: RateLimitCooldownEvent) => void>();
  const foregroundQueue: Waiter[] = [];
  const backfillQueue: Waiter[] = [];

  let draining = false;
  let drainScheduled = false;
  let activeWaiter: Waiter | null = null;
  let activeSleepController: AbortController | null = null;
  let preemptedActiveWaiter = false;

  function emit(event: RateLimitCooldownEvent): void {
    for (const listener of Array.from(listeners)) {
      try {
        listener(event);
      } catch {
        // Isolate subscriber exceptions so queue draining never stalls.
      }
    }
  }

  function pruneTimestamps(now: number): void {
    const cutoff = now - ROLLING_WINDOW_MS;
    while (timestamps.length > 0 && timestamps[0] <= cutoff) {
      timestamps.shift();
    }
  }

  function computeWait(priority: TornRequestPriority, now: number) {
    pruneTimestamps(now);
    const maxPerMinute =
      priority === 'foreground' ? foregroundMaxPerMinute : backfillMaxPerMinute;
    const minSpacingMs =
      priority === 'foreground' ? foregroundMinSpacingMs : backfillSpacingMs;

    const cooldownWaitMs = Math.max(0, cooldownUntil - now);

    let budgetWaitMs = 0;
    if (timestamps.length >= maxPerMinute) {
      const expireIndex = timestamps.length - maxPerMinute;
      budgetWaitMs = Math.max(0, timestamps[expireIndex] + ROLLING_WINDOW_MS - now);
    }

    const spacingWaitMs =
      lastRequestAt === null ? 0 : Math.max(0, lastRequestAt + minSpacingMs - now);

    const waitMs = Math.max(cooldownWaitMs, budgetWaitMs, spacingWaitMs);
    return { waitMs, cooldownWaitMs, budgetWaitMs, spacingWaitMs };
  }

  function settleResolve(waiter: Waiter): void {
    if (waiter.settled) return;
    waiter.settled = true;
    if (waiter.signal && waiter.onAbort) {
      waiter.signal.removeEventListener('abort', waiter.onAbort);
    }
    waiter.resolve();
  }

  function settleReject(waiter: Waiter, err: unknown): void {
    if (waiter.settled) return;
    waiter.settled = true;
    if (waiter.signal && waiter.onAbort) {
      waiter.signal.removeEventListener('abort', waiter.onAbort);
    }
    waiter.reject(err);
  }

  function scheduleDrain(): void {
    if (draining || drainScheduled) return;
    drainScheduled = true;
    queueMicrotask(() => {
      drainScheduled = false;
      void drain();
    });
  }

  async function drain(): Promise<void> {
    if (draining) return;
    draining = true;

    try {
      while (foregroundQueue.length > 0 || backfillQueue.length > 0) {
        const waiter =
          foregroundQueue.length > 0
            ? foregroundQueue.shift()!
            : backfillQueue.shift()!;

        if (waiter.settled || waiter.signal?.aborted) {
          if (!waiter.settled) {
            settleReject(waiter, createAbortError(waiter.signal));
          }
          continue;
        }

        activeWaiter = waiter;
        let completedWaiter = false;

        while (!completedWaiter) {
          if (waiter.settled || waiter.signal?.aborted) {
            if (!waiter.settled) {
              settleReject(waiter, createAbortError(waiter.signal));
            }
            break;
          }

          const now = nowFn();
          const { waitMs, cooldownWaitMs, budgetWaitMs } = computeWait(waiter.priority, now);

          if (cooldownUntil > 0 && now >= cooldownUntil) {
            cooldownUntil = 0;
          }

          if (waitMs <= 0) {
            if (
              (activeReason === 'rate_limit' && cooldownUntil === 0) ||
              (activeReason === 'budget' && budgetWaitMs === 0)
            ) {
              const clearedReason = activeReason;
              activeReason = null;
              emit({
                active: false,
                waitMs: 0,
                reason: clearedReason,
                backfillSpacingMs,
              });
            }

            timestamps.push(now);
            lastRequestAt = now;
            settleResolve(waiter);
            completedWaiter = true;
            break;
          }

          if (cooldownWaitMs > 0) {
            if (activeReason !== 'rate_limit') {
              activeReason = 'rate_limit';
              emit({
                active: true,
                waitMs: cooldownWaitMs,
                reason: 'rate_limit',
                backfillSpacingMs,
              });
            }
          } else if (budgetWaitMs > 0) {
            if (activeReason === 'rate_limit' && cooldownUntil === 0) {
              activeReason = null;
              emit({
                active: false,
                waitMs: 0,
                reason: 'rate_limit',
                backfillSpacingMs,
              });
            }
            if (activeReason !== 'budget') {
              activeReason = 'budget';
              emit({
                active: true,
                waitMs: budgetWaitMs,
                reason: 'budget',
                backfillSpacingMs,
              });
            }
          } else if (activeReason === 'rate_limit' && cooldownUntil === 0) {
            activeReason = null;
            emit({
              active: false,
              waitMs: 0,
              reason: 'rate_limit',
              backfillSpacingMs,
            });
          }

          const sleepController = new AbortController();
          activeSleepController = sleepController;
          preemptedActiveWaiter = false;

          try {
            await awaitSleep(sleepFn, waitMs, sleepController.signal);
          } catch (err) {
            activeSleepController = null;
            if (waiter.settled || waiter.signal?.aborted) {
              if (!waiter.settled) {
                settleReject(waiter, createAbortError(waiter.signal));
              }
              break;
            }
            if (preemptedActiveWaiter) {
              preemptedActiveWaiter = false;
              backfillQueue.unshift(waiter);
              break;
            }
            settleReject(waiter, err);
            break;
          }

          activeSleepController = null;

          if (waiter.settled || waiter.signal?.aborted) {
            if (!waiter.settled) {
              settleReject(waiter, createAbortError(waiter.signal));
            }
            break;
          }
          if (preemptedActiveWaiter) {
            preemptedActiveWaiter = false;
            backfillQueue.unshift(waiter);
            break;
          }
        }

        activeWaiter = null;
        activeSleepController = null;
        preemptedActiveWaiter = false;
      }

      if (activeReason === 'budget') {
        activeReason = null;
        emit({
          active: false,
          waitMs: 0,
          reason: 'budget',
          backfillSpacingMs,
        });
      }
    } finally {
      draining = false;
      if (foregroundQueue.length > 0 || backfillQueue.length > 0) {
        scheduleDrain();
      }
    }
  }

  return {
    acquire(priority: TornRequestPriority, signal?: AbortSignal): Promise<void> {
      if (signal?.aborted) {
        return Promise.reject(createAbortError(signal));
      }

      return new Promise<void>((resolve, reject) => {
        const queue = priority === 'foreground' ? foregroundQueue : backfillQueue;
        const waiter: Waiter = {
          priority,
          signal,
          resolve,
          reject,
          settled: false,
        };

        if (signal) {
          const onAbort = () => {
            if (waiter.settled) return;
            waiter.settled = true;
            removeFromQueue(queue, waiter);
            if (
              activeWaiter === waiter &&
              activeSleepController &&
              !activeSleepController.signal.aborted
            ) {
              activeSleepController.abort();
            }
            waiter.reject(createAbortError(signal));
          };
          waiter.onAbort = onAbort;
          signal.addEventListener('abort', onAbort, { once: true });
        }

        queue.push(waiter);

        if (
          priority === 'foreground' &&
          activeWaiter?.priority === 'backfill' &&
          activeSleepController &&
          !activeSleepController.signal.aborted
        ) {
          preemptedActiveWaiter = true;
          activeSleepController.abort();
        }

        scheduleDrain();
      });
    },

    notifyRateLimited(retryAfterMs: number = DEFAULT_RATE_LIMIT_COOLDOWN_MS): void {
      const now = nowFn();
      const effectiveRetryMs =
        typeof retryAfterMs === 'number' && Number.isFinite(retryAfterMs)
          ? Math.max(0, retryAfterMs)
          : DEFAULT_RATE_LIMIT_COOLDOWN_MS;

      cooldownUntil = Math.max(cooldownUntil, now + effectiveRetryMs);
      backfillSpacingMs = Math.max(backfillSpacingMs, backfillCooldownSpacingMs);
      activeReason = 'rate_limit';

      const waitMs = Math.max(0, cooldownUntil - now);
      emit({
        active: true,
        waitMs,
        reason: 'rate_limit',
        backfillSpacingMs,
      });
    },

    getStatus(): TornRateLimiterStatus {
      const now = nowFn();
      pruneTimestamps(now);
      return {
        recentRequestsLastMinute: timestamps.length,
        cooldownUntil: cooldownUntil > now ? cooldownUntil : 0,
        backfillSpacingMs,
      };
    },

    subscribe(listener: (event: RateLimitCooldownEvent) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    reset(): void {
      timestamps.length = 0;
      lastRequestAt = null;
      cooldownUntil = 0;
      backfillSpacingMs = baseBackfillMinSpacingMs;
      if (activeReason !== null) {
        const clearedReason = activeReason;
        activeReason = null;
        emit({
          active: false,
          waitMs: 0,
          reason: clearedReason,
          backfillSpacingMs,
        });
      }
    },
  };
}

export const sharedTornRateLimiter: TornRateLimiter = createTornRateLimiter();
