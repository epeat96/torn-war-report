# Armory Ledger, Resource Reconciliation & War Xanax vs. Attacks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an optional (default OFF) pre-login Armory Status & History Tracking subsystem backed by a rate-limited, browser-saved Torn armory ledger that powers War Report Armory Xanax vs. Attacks (`-72h` configurable lookback) and Armory Page all-resource movement & current stock reconciliation.

**Architecture:** Isolate preferences, rate limiting, Torn news parsing, IndexedDB v2 storage, news syncing, war Xanax auditing, and inventory reconciliation into small pure TypeScript modules under `src/lib/`, then wire them into `ApiKeyConnectForm`, `WarLedgerApp` / `WarChartsSuite` / `AttacksTable`, and `ArmoryManagerApp` / `ArmoryHistoryReconciliationSection`. Heavy historical backfills require browser saving opt-in, checkpoint after every page, and pace conservatively (~45 req/min) via a shared rolling-60s limiter.

**Tech Stack:** Astro 5 (`output: 'static'`), React 19, TypeScript 6, Recharts 3, Tailwind CSS 4 + DaisyUI 5, `write-excel-file`, IndexedDB, Node 22 built-in test runner (`node scripts/run-tests.mjs`).

**Spec:** [docs/superpowers/specs/2026-12-22-armory-ledger-and-xanax-audit-design.md](file:///Users/epeat/Documents/repos/torn-war-report/docs/superpowers/specs/2026-12-22-armory-ledger-and-xanax-audit-design.md)

## Global Constraints

- **100% static client-only (`output: 'static'`):** Zero server routes, zero server-side API key handling, and zero mock API code in `src/` or `dist/`.
- **Plain-English Copy Policy (`AGENTS.md`):** Everyday 5th-grade English in all UI labels, tooltips, banners, errors, and changelog entries; never expose `IndexedDB`, `localStorage`, `sessionStorage`, `Local DB`, `Persisted`, `payload`, `hydration`, `AA`, or `API v1/v2` in user-facing text.
- **Pre-login toggle default:** `armoryTrackingEnabled` defaults to `false` (OFF); `xanaxLookbackHours` defaults to `72` (integer clamped to `[0, 168]`). When OFF, zero armory API calls run.
- **Persistence gate:** `"Load all historical data"` strictly requires `db.isStorageOptedIn() === true`; `"Clear all saved data"` wipes both new armory ledger stores and `torn-pages:armory-ledger-config`.
- **Rate-limit safety:** Shared rolling-60s limiter with `foreground` (`750ms` spacing / `65 req/min`) and `backfill` (`1250ms` spacing / `45 req/min`) lanes; foreground yields precedence over backfill; HTTP 429 / Torn error `5` pauses all callers and steps down backfill pace to `2000ms`.
- **Permission preservation:** Missing armory/news permission (`code 7` / `no_faction_access`) shows plain-English guidance + scoped key link without clearing the saved War Report key or loaded war data.
- **UI & Charts:** Dual theme (`torn-noir` + `torn-newsprint`) using CSS variables, opaque sticky first table columns, 44px minimum touch targets, Recharts v3 compliance (no `<Cell>`, `isAnimationActive={false}`, `wrapperStyle={{ paddingTop: 12 }}` on `<Legend>`), and accessible `<details>` data table under every chart.
- **Release notes & verification:** Update `src/lib/changelog.ts`; pass `npm run verify` (`astro check` + all tests + `astro build`), `impeccable detect --json`, and isolated-port preview check (`4337`).

## Review Focus

1. **Corrupted or restricted storage on pre-login config load:** Malformed JSON, out-of-range `xanaxLookbackHours` (`-5`, `NaN`, `9999`), or throwing `localStorage` must safely default to `{ armoryTrackingEnabled: false, xanaxLookbackHours: 72 }` without breaking login (pinned in Task 1).
2. **Torn news HTML entities, comma quantities, and recipient attribution:** Armory news lines containing `&apos;`/`&amp;` item names, comma-formatted counts (`1,000x`), bracketed player names, or officer `"gave Nx Item to Member"` must extract exact numeric XIDs, attribute `given` items to the recipient (not the officer), and emit HTML-free plain text (pinned in Task 3).
3. **IndexedDB v1 → v2 migration & mid-sync consent revocation:** Upgrading an existing v1 database must retain all `war_cache`, `reports`, `scoring_presets`, and `payout_state` rows untouched, and revoking browser-saving consent must immediately stop further armory ledger writes (pinned in Task 4).
4. **Identical-timestamp page boundaries during backfill:** Multiple armory events sharing the same Unix timestamp across a 100-item page boundary must not skip sibling entries or enter an infinite pagination loop (pinned in Task 5).
5. **Zero-attack armory Xanax users & active payout cutoff:** A member who took armory Xanax during `[warStart - lookbackHours, effectiveEnd]` and made `0` attacks must still appear in the audit as `below-expected` (`0` attacks, `0.0` attacks/Xanax), and an active payout cutoff must cap `effectiveEnd` at `min(warEnd ?? now, payoutCutoffTs)` without mutating stored ledger events (pinned in Task 6).

---

## Parallel Worktree Execution Map

Tasks are partitioned so an orchestrator can parallelize cleanly across child worktrees branched from `main`:

- **Wave 1 (Foundation — 3 parallel worktrees, then 2 sequential merges):**
  - Parallel A: **Task 1** (Armory Config + Scoped Key URL)
  - Parallel B: **Task 2** (Shared Torn Rate Limiter + Client Wiring)
  - Parallel C: **Task 3** (Pure Armory News Parser)
  - Then **Task 4** (IndexedDB v2 Storage — depends on Tasks 1 & 3)
  - Then **Task 5** (Armory News Client — depends on Tasks 2, 3 & 4)
- **Wave 2 (Pure Domain Engines — 2 parallel worktrees after Wave 1):**
  - Parallel D: **Task 6** (War Armory Xanax Audit Engine)
  - Parallel E: **Task 7** (Armory All-Resource Reconciliation Engine)
- **Wave 3 (UI & Exports — 3 parallel worktrees after Wave 2):**
  - Parallel F: **Task 8** (Pre-Login Toggle & Cross-Route Gating)
  - Parallel G: **Task 9** (War Report Xanax vs. Attacks UI, Charts, Table & Exports)
  - Parallel H: **Task 10** (Armory Page Full Historical Backfill, Reconciliation UI & Excel/CSV Export)
- **Wave 4 (Final Integration & Release Gate):**
  - **Task 11** (`changelog.ts`, `npm run verify`, `impeccable detect --json`, isolated preview smoke test on port `4337`)

---

### Task 1: Standalone Armory Ledger Config & Scoped API Key URL

**Files:**
- Create: `src/lib/armory-ledger-config.ts`
- Modify: `src/lib/torn-api-helper.ts:12-30`
- Modify: `src/components/armory/ArmoryManagerApp.tsx:45-47`
- Test: `tests/armory-ledger/armory-ledger-config.test.ts`

**Interfaces:**
- Consumes: `StorageLike` from `src/lib/local-db.ts`
- Produces:
  - `ARMORY_LEDGER_CONFIG_STORAGE_KEY = 'torn-pages:armory-ledger-config'`
  - `ARMORY_LEDGER_CONFIG_CHANGE_EVENT = 'torn-pages:armory-config-change'`
  - `DEFAULT_XANAX_LOOKBACK_HOURS = 72`, `MIN_XANAX_LOOKBACK_HOURS = 0`, `MAX_XANAX_LOOKBACK_HOURS = 168`
  - `ArmoryLedgerConfig = { armoryTrackingEnabled: boolean; xanaxLookbackHours: number }`
  - `DEFAULT_ARMORY_LEDGER_CONFIG: Readonly<ArmoryLedgerConfig>`
  - `normalizeArmoryLedgerConfig(partial?: Partial<ArmoryLedgerConfig> | null): ArmoryLedgerConfig`
  - `loadArmoryLedgerConfig(env?: ArmoryLedgerConfigEnv): ArmoryLedgerConfig`
  - `saveArmoryLedgerConfig(next: Partial<ArmoryLedgerConfig>, env?: ArmoryLedgerConfigEnv): ArmoryLedgerConfig`
  - `clearArmoryLedgerConfig(env?: ArmoryLedgerConfigEnv): ArmoryLedgerConfig`
  - `subscribeArmoryLedgerConfig(listener: (config: ArmoryLedgerConfig) => void, env?: ArmoryLedgerConfigEnv): () => void`
  - Updated `TORN_MINIMAL_API_SELECTIONS.faction` and `TORN_ARMORY_KEY_CREATE_URL` including `'armorynews'`

- [ ] **Step 1: Write failing tests in `tests/armory-ledger/armory-ledger-config.test.ts`**

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARMORY_LEDGER_CONFIG_STORAGE_KEY,
  DEFAULT_ARMORY_LEDGER_CONFIG,
  clearArmoryLedgerConfig,
  loadArmoryLedgerConfig,
  normalizeArmoryLedgerConfig,
  saveArmoryLedgerConfig,
  subscribeArmoryLedgerConfig,
} from '../../src/lib/armory-ledger-config';
import { buildTornScopedApiKeyUrl } from '../../src/lib/torn-api-helper';

test('defaults armoryTrackingEnabled to false and xanaxLookbackHours to 72', () => {
  assert.deepEqual(DEFAULT_ARMORY_LEDGER_CONFIG, { armoryTrackingEnabled: false, xanaxLookbackHours: 72 });
  assert.deepEqual(normalizeArmoryLedgerConfig({ xanaxLookbackHours: -5 }), { armoryTrackingEnabled: false, xanaxLookbackHours: 0 });
  assert.deepEqual(normalizeArmoryLedgerConfig({ xanaxLookbackHours: 9999 }), { armoryTrackingEnabled: false, xanaxLookbackHours: 168 });
  assert.deepEqual(normalizeArmoryLedgerConfig({ xanaxLookbackHours: Number.NaN }), { armoryTrackingEnabled: false, xanaxLookbackHours: 72 });
});

test('load/save/clear handle malformed JSON and throwing storage safely (Review Focus #1)', () => {
  const brokenStorage = {
    getItem: () => { throw new Error('blocked'); },
    setItem: () => { throw new Error('quota'); },
    removeItem: () => { throw new Error('blocked'); },
  };
  assert.deepEqual(loadArmoryLedgerConfig({ localStorage: brokenStorage }), DEFAULT_ARMORY_LEDGER_CONFIG);
  assert.deepEqual(saveArmoryLedgerConfig({ armoryTrackingEnabled: true, xanaxLookbackHours: 48 }, { localStorage: brokenStorage }), { armoryTrackingEnabled: true, xanaxLookbackHours: 48 });

  const map = new Map<string, string>([[ARMORY_LEDGER_CONFIG_STORAGE_KEY, '{not-json']]);
  const mem = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
  };
  assert.deepEqual(loadArmoryLedgerConfig({ localStorage: mem }), DEFAULT_ARMORY_LEDGER_CONFIG);

  const seen: boolean[] = [];
  const et = new EventTarget();
  const unsub = subscribeArmoryLedgerConfig((cfg) => seen.push(cfg.armoryTrackingEnabled), { localStorage: mem, eventTarget: et });
  saveArmoryLedgerConfig({ armoryTrackingEnabled: true, xanaxLookbackHours: 24 }, { localStorage: mem, eventTarget: et });
  assert.deepEqual(loadArmoryLedgerConfig({ localStorage: mem }), { armoryTrackingEnabled: true, xanaxLookbackHours: 24 });
  clearArmoryLedgerConfig({ localStorage: mem, eventTarget: et });
  assert.deepEqual(loadArmoryLedgerConfig({ localStorage: mem }), DEFAULT_ARMORY_LEDGER_CONFIG);
  assert.deepEqual(seen, [true, false]);
  unsub();
});

test('scoped Torn API key URL includes armorynews permission', () => {
  const url = buildTornScopedApiKeyUrl();
  assert.match(url, /faction=[^&]*armorynews/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node scripts/run-tests.mjs tests/armory-ledger/armory-ledger-config.test.ts`
Expected: FAIL with missing module `armory-ledger-config`.

- [ ] **Step 3: Implement `src/lib/armory-ledger-config.ts` and add `armorynews` to `src/lib/torn-api-helper.ts` & `src/components/armory/ArmoryManagerApp.tsx`**

Mirror the `EventTarget` + `storage` cross-tab sync pattern from `src/lib/api-key-storage.ts`. Clamp `xanaxLookbackHours` with `Math.round` into `[0, 168]` (falling back to `72` when non-finite). Merge partial updates in `saveArmoryLedgerConfig` against the current stored value before persisting and dispatching `ARMORY_LEDGER_CONFIG_CHANGE_EVENT`. Add `'armorynews'` to `TORN_MINIMAL_API_SELECTIONS.faction` and `TORN_ARMORY_KEY_CREATE_URL`.

- [ ] **Step 4: Run tests and verify they pass**

Run: `node scripts/run-tests.mjs tests/armory-ledger/armory-ledger-config.test.ts`
Expected: PASS (3/3 tests).

- [ ] **Step 5: Commit**

```bash
git add src/lib/armory-ledger-config.ts src/lib/torn-api-helper.ts src/components/armory/ArmoryManagerApp.tsx tests/armory-ledger/armory-ledger-config.test.ts
git commit -m "feat: add standalone armory ledger config and armorynews key scope"
```

---

### Task 2: Shared Torn Rate-Limit Guard & Client Integration

**Files:**
- Create: `src/lib/torn-rate-limiter.ts`
- Modify: `src/lib/torn-client.ts:360-440`
- Modify: `src/lib/torn-armory-client.ts:150-240`
- Test: `tests/armory-ledger/torn-rate-limiter.test.ts`

**Interfaces:**
- Consumes: `abortableSleep` from `src/lib/torn-client.ts` (or local abortable sleep helper to avoid circular imports)
- Produces:
  - `TornRequestPriority = 'foreground' | 'backfill'`
  - `RateLimitCooldownEvent = { active: boolean; waitMs: number; reason: 'rate_limit' | 'budget'; backfillSpacingMs: number }`
  - `TornRateLimiterOptions = { nowFn?: () => number; sleepFn?: (ms: number, signal?: AbortSignal) => Promise<void>; foregroundMinSpacingMs?: number; foregroundMaxPerMinute?: number; backfillMinSpacingMs?: number; backfillMaxPerMinute?: number; backfillCooldownSpacingMs?: number }`
  - `TornRateLimiter`:
    - `acquire(priority: TornRequestPriority, signal?: AbortSignal): Promise<void>`
    - `notifyRateLimited(retryAfterMs?: number): void`
    - `getStatus(): { recentRequestsLastMinute: number; cooldownUntil: number; backfillSpacingMs: number }`
    - `subscribe(listener: (event: RateLimitCooldownEvent) => void): () => void`
    - `reset(): void`
  - `createTornRateLimiter(options?: TornRateLimiterOptions): TornRateLimiter`
  - `sharedTornRateLimiter: TornRateLimiter`

- [ ] **Step 1: Write failing tests in `tests/armory-ledger/torn-rate-limiter.test.ts`**

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTornRateLimiter, type RateLimitCooldownEvent } from '../../src/lib/torn-rate-limiter';

test('enforces conservative backfill spacing (~1250ms / <=45 req/min) and lets foreground run ahead of queued backfill', async () => {
  let now = 1_000_000;
  const sleeps: number[] = [];
  const limiter = createTornRateLimiter({
    nowFn: () => now,
    sleepFn: async (ms) => { sleeps.push(ms); now += ms; },
  });

  await limiter.acquire('backfill');
  const order: string[] = [];
  const pBackfill = limiter.acquire('backfill').then(() => order.push('backfill'));
  const pForeground = limiter.acquire('foreground').then(() => order.push('foreground'));
  await Promise.all([pBackfill, pForeground]);

  assert.deepEqual(order, ['foreground', 'backfill']);
  assert.ok(sleeps.some((ms) => ms >= 750));
});

test('notifyRateLimited pauses queued callers, emits cooldown status, and steps down backfill spacing to 2000ms', async () => {
  let now = 2_000_000;
  const events: RateLimitCooldownEvent[] = [];
  const limiter = createTornRateLimiter({
    nowFn: () => now,
    sleepFn: async (ms) => { now += ms; },
  });
  const unsub = limiter.subscribe((e) => events.push(e));

  limiter.notifyRateLimited(15_000);
  await limiter.acquire('backfill');
  assert.equal(now, 2_015_000);
  assert.equal(limiter.getStatus().backfillSpacingMs, 2000);
  assert.ok(events.some((e) => e.active && e.reason === 'rate_limit' && e.waitMs >= 15_000));
  unsub();
});

test('respects AbortSignal while waiting for a rate-limit slot', async () => {
  const controller = new AbortController();
  const limiter = createTornRateLimiter({
    nowFn: () => 5_000,
    sleepFn: (_ms, signal) => new Promise((_res, rej) => {
      signal?.addEventListener('abort', () => rej(new DOMException('Aborted', 'AbortError')));
    }),
  });
  limiter.notifyRateLimited(30_000);
  const promise = limiter.acquire('backfill', controller.signal);
  controller.abort();
  await assert.rejects(promise, /Abort/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node scripts/run-tests.mjs tests/armory-ledger/torn-rate-limiter.test.ts`
Expected: FAIL with missing module `torn-rate-limiter`.

- [ ] **Step 3: Implement `src/lib/torn-rate-limiter.ts` and integrate with `torn-client.ts` & `torn-armory-client.ts`**

Implement a priority queue (`foreground` before `backfill`) drained serially by a single pump loop checking: (1) `cooldownUntil - now`, (2) rolling-60s cap (`65` foreground / `45` backfill), and (3) minimum spacing since the last request (`750ms` foreground / `1250ms` backfill, stepped up to `2000ms` after `notifyRateLimited` until a clean window passes). In `torn-client.ts` (`tornGetJson`) and `torn-armory-client.ts` (`tornArmoryGetJson`), accept an optional `rateLimiter?: TornRateLimiter | null` (defaulting to `sharedTornRateLimiter` only when `fetchFn` is the live default, or when explicitly passed, so existing mock-fetch unit tests stay instant!), call `acquire('foreground', signal)` before `fetch`, and call `notifyRateLimited(retryAfterMs)` when HTTP 429 / Torn error `5` occurs.

- [ ] **Step 4: Run limiter + existing client tests to verify no regressions**

Run: `node scripts/run-tests.mjs tests/armory-ledger/torn-rate-limiter.test.ts tests/torn-client.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/torn-rate-limiter.ts src/lib/torn-client.ts src/lib/torn-armory-client.ts tests/armory-ledger/torn-rate-limiter.test.ts
git commit -m "feat: add shared Torn rate-limit guard with foreground and backfill lanes"
```

---

### Task 3: Pure Armory News Parser

**Files:**
- Create: `src/lib/armory-news-parser.ts`
- Test: `tests/armory-ledger/armory-news-parser.test.ts`

**Interfaces:**
- Consumes: none (pure TypeScript)
- Produces:
  - `ArmoryLedgerAction = 'used' | 'retrieved' | 'given' | 'deposited' | 'loaned' | 'returned' | 'other'`
  - `RawTornNewsEntry = { id: string; timestamp: number; text: string }`
  - `ArmoryLedgerEvent = { id: string; timestamp: number; action: ArmoryLedgerAction; actorId: number | null; actorName: string; targetId: number | null; targetName: string | null; attributedMemberId: number | null; attributedMemberName: string; itemName: string | null; itemKey: string | null; quantity: number; rawText: string }`
  - `normalizeArmoryItemKey(itemName: string): string`
  - `stripTornNewsHtml(html: string): string`
  - `parseArmoryNewsEntry(entry: RawTornNewsEntry): ArmoryLedgerEvent`
  - `parseArmoryNewsBatch(entries: readonly RawTornNewsEntry[]): ArmoryLedgerEvent[]`

- [ ] **Step 1: Write failing tests in `tests/armory-ledger/armory-news-parser.test.ts`**

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeArmoryItemKey,
  parseArmoryNewsEntry,
} from '../../src/lib/armory-news-parser';

test('parses used, retrieved, deposited, loaned, and returned HTML entries with numeric XIDs', () => {
  const used = parseArmoryNewsEntry({
    id: 'n1',
    timestamp: 1_735_000_000,
    text: `<a href = "http://www.torn.com/profiles.php?XID=101">Alpha</a> used one of the faction's Xanax items`,
  });
  assert.equal(used.action, 'used');
  assert.equal(used.actorId, 101);
  assert.equal(used.attributedMemberId, 101);
  assert.equal(used.itemName, 'Xanax');
  assert.equal(used.itemKey, 'xanax');
  assert.equal(used.quantity, 1);

  const retrieved = parseArmoryNewsEntry({
    id: 'n2',
    timestamp: 1_735_000_010,
    text: `<a href="https://www.torn.com/profiles.php?XID=102">Bravo</a> retrieved 3x Xanax from the faction armory`,
  });
  assert.equal(retrieved.action, 'retrieved');
  assert.equal(retrieved.quantity, 3);
  assert.equal(retrieved.attributedMemberId, 102);

  const deposited = parseArmoryNewsEntry({
    id: 'n3',
    timestamp: 1_735_000_020,
    text: `<a href="https://www.torn.com/profiles.php?XID=103">Charlie</a> deposited 1,000x Xanax into the faction armory`,
  });
  assert.equal(deposited.action, 'deposited');
  assert.equal(deposited.quantity, 1000);
  assert.equal(deposited.itemName, 'Xanax');

  const loaned = parseArmoryNewsEntry({
    id: 'n4',
    timestamp: 1_735_000_030,
    text: `<a href="https://www.torn.com/profiles.php?XID=104">Delta</a> loaned Armalite M-15A4 from the faction armory`,
  });
  assert.equal(loaned.action, 'loaned');
  assert.equal(loaned.itemName, 'Armalite M-15A4');
  assert.equal(loaned.quantity, 1);

  const returned = parseArmoryNewsEntry({
    id: 'n5',
    timestamp: 1_735_000_040,
    text: `<a href="https://www.torn.com/profiles.php?XID=104">Delta</a> returned Armalite M-15A4 to the faction armory`,
  });
  assert.equal(returned.action, 'returned');
  assert.equal(returned.itemName, 'Armalite M-15A4');
});

test('attributes given items to recipient XID, decodes HTML entities, supports bracket fallback, and preserves unclassified lines (Review Focus #2)', () => {
  const given = parseArmoryNewsEntry({
    id: 'n6',
    timestamp: 1_735_000_050,
    text: `<a href='http://www.torn.com/profiles.php?XID=200'>Officer</a> gave 4x Xanax to <a href='http://www.torn.com/profiles.php?XID=305'>Recipient</a> from the faction armory`,
  });
  assert.equal(given.action, 'given');
  assert.equal(given.actorId, 200);
  assert.equal(given.targetId, 305);
  assert.equal(given.attributedMemberId, 305);
  assert.equal(given.attributedMemberName, 'Recipient');
  assert.equal(given.quantity, 4);

  const entity = parseArmoryNewsEntry({
    id: 'n7',
    timestamp: 1_735_000_060,
    text: `Player [401] used one of the faction&apos;s St. Patrick&apos;s Day &amp; Beer items`,
  });
  assert.equal(entity.actorId, 401);
  assert.equal(entity.itemName, `St. Patrick's Day & Beer`);
  assert.equal(entity.rawText.includes('<'), false);

  const other = parseArmoryNewsEntry({
    id: 'n8',
    timestamp: 1_735_000_070,
    text: `<a href="http://www.torn.com/profiles.php?XID=101">Alpha</a> filled one of the faction's Empty Blood Bag items`,
  });
  assert.equal(other.action, 'other');
  assert.equal(other.rawText, `Alpha filled one of the faction's Empty Blood Bag items`);
  assert.equal(normalizeArmoryItemKey('  Xanax  '), 'xanax');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node scripts/run-tests.mjs tests/armory-ledger/armory-news-parser.test.ts`
Expected: FAIL with missing module `armory-news-parser`.

- [ ] **Step 3: Implement `src/lib/armory-news-parser.ts`**

Extract all `<a ... XID=(\d+) ...>Name</a>` anchors in order before stripping tags and decoding common HTML entities (`&apos;`, `&#039;`, `&#39;`, `&quot;`, `&amp;`, `&lt;`, `&gt;`, `&nbsp;`). Fall back to `Name [12345]` patterns when HTML links are absent. Parse comma-formatted numeric quantities (`1,000x` or `1,000`) and singular forms (`one of the faction's ...`, `a/an ...`), trim trailing `" item"` / `" items"` / `"."`, and classify unrecognized lines as `action: 'other'` with `quantity: 0` and clean `rawText`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node scripts/run-tests.mjs tests/armory-ledger/armory-news-parser.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/armory-news-parser.ts tests/armory-ledger/armory-news-parser.test.ts
git commit -m "feat: add pure Torn armory news parser with XID and recipient attribution"
```

---

### Task 4: Browser Database v2 Upgrade for Armory Ledger (`local-db.ts`)

**Files:**
- Modify: `src/lib/local-db.ts:1-532`
- Test: `tests/local-db.test.ts`

**Interfaces:**
- Consumes: `ArmoryLedgerEvent` from `src/lib/armory-news-parser.ts`; `ARMORY_LEDGER_CONFIG_STORAGE_KEY` from `src/lib/armory-ledger-config.ts`
- Produces:
  - `DB_VERSION = 2`
  - `STORE_NAMES.armoryLedgerEvents = 'armory_ledger_events'`, `STORE_NAMES.armoryLedgerMeta = 'armory_ledger_meta'`
  - `ArmoryLedgerRange = { from: number; to: number }`
  - `ArmoryLedgerMeta = { factionId: number; oldestSyncedTs: number | null; newestSyncedTs: number | null; fullHistoryComplete: boolean; coveredRanges: ArmoryLedgerRange[]; totalEvents: number; updatedAt: number }`
  - `StoredArmoryLedgerEvent = ArmoryLedgerEvent & { key: string; factionId: number }`
  - `mergeCoveredRanges(ranges: readonly ArmoryLedgerRange[]): ArmoryLedgerRange[]`
  - `isRangeCovered(ranges: readonly ArmoryLedgerRange[], fromTs: number, toTs: number): boolean`
  - New `LocalDb` methods (+ default exports):
    - `getArmoryLedgerMeta(factionId: number): Promise<ArmoryLedgerMeta | null>`
    - `putArmoryLedgerBatch(factionId: number, events: readonly ArmoryLedgerEvent[], metaUpdate: Partial<Omit<ArmoryLedgerMeta, 'factionId' | 'totalEvents' | 'updatedAt'>> & { addCoveredRange?: ArmoryLedgerRange }): Promise<ArmoryLedgerMeta | null>`
    - `getArmoryLedgerEventsInRange(factionId: number, fromTs: number, toTs: number): Promise<ArmoryLedgerEvent[]>`
    - `listArmoryLedgerEvents(factionId: number): Promise<ArmoryLedgerEvent[]>`
    - `clearArmoryLedger(factionId: number): Promise<boolean>`

- [ ] **Step 1: Add failing tests to `tests/local-db.test.ts`**

Add tests verifying:
1. Upgrading an existing `DB_VERSION = 1` fake IndexedDB with `war_cache`, `reports`, `scoring_presets`, and `payout_state` records to `DB_VERSION = 2` creates `armory_ledger_events` (with `by_faction` and `by_faction_ts` indexes) and `armory_ledger_meta` while preserving every v1 record untouched (**Review Focus #3**).
2. `putArmoryLedgerBatch` returns `null` when storage consent is OFF, deduplicates events by `${factionId}:${id}` when ON, merges `coveredRanges`, updates `oldestSyncedTs` / `newestSyncedTs` / `totalEvents` transactionally, and stops writing immediately once `setStorageConsent(false)` is called (**Review Focus #3**).
3. `getArmoryLedgerEventsInRange(factionId, fromTs, toTs)` returns only events inside `[fromTs, toTs]` sorted chronologically.
4. `clearAllLocalData()` removes `armory_ledger_events`, `armory_ledger_meta`, and `torn-pages:armory-ledger-config`.

- [ ] **Step 2: Run test to verify new cases fail**

Run: `node scripts/run-tests.mjs tests/local-db.test.ts`
Expected: FAIL with missing `putArmoryLedgerBatch` / `DB_VERSION` mismatch.

- [ ] **Step 3: Implement `DB_VERSION = 2` armory ledger stores & methods in `src/lib/local-db.ts`**

Update `ensureSchema(db)` to create `armory_ledger_events` (`keyPath: 'key'`, indexes `by_faction` and `by_faction_ts` on `['factionId', 'timestamp']`) and `armory_ledger_meta` (`keyPath: 'factionId'`) non-destructively. Implement `putArmoryLedgerBatch` inside a single `readwrite` transaction spanning both stores (counting unique events for `factionId` cleanly, merging intervals via `mergeCoveredRanges` with 1-second adjacency). Ensure `clearPrefixedKeys` clears `torn-pages:armory-ledger-config`.

- [ ] **Step 4: Run `tests/local-db.test.ts` to verify all existing and new tests pass**

Run: `node scripts/run-tests.mjs tests/local-db.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/local-db.ts tests/local-db.test.ts
git commit -m "feat: upgrade local-db to v2 with opt-in armory ledger stores"
```

---

### Task 5: Armory News Sync Client (War Window, Resumable Backfill & Incremental Refresh)

**Files:**
- Create: `src/lib/torn-armory-news-client.ts`
- Test: `tests/armory-ledger/torn-armory-news-client.test.ts`

**Interfaces:**
- Consumes: `TornApiError`, `TORN_API_BASE_URL` from `src/lib/torn-client.ts`; `TornRateLimiter`, `sharedTornRateLimiter` from `src/lib/torn-rate-limiter.ts`; `parseArmoryNewsEntry`, `ArmoryLedgerEvent` from `src/lib/armory-news-parser.ts`; `LocalDb`, `ArmoryLedgerMeta`, `isRangeCovered` from `src/lib/local-db.ts`
- Produces:
  - `ArmoryNewsSyncProgress = { mode: 'war-window' | 'backfill' | 'incremental'; pagesLoaded: number; eventsFetched: number; totalSavedEvents: number; oldestTsReached: number | null; newestTsReached: number | null; cooldownWaitMs: number | null; message: string }`
  - `ArmoryNewsClientOptions = { apiKey: string; factionId: number; db?: LocalDb; rateLimiter?: TornRateLimiter; fetchFn?: typeof fetch; signal?: AbortSignal; onProgress?: (progress: ArmoryNewsSyncProgress) => void; maxPages?: number }`
  - `fetchWarArmoryWindow(options: ArmoryNewsClientOptions & { fromTs: number; toTs: number }): Promise<{ events: ArmoryLedgerEvent[]; fromCache: boolean; meta: ArmoryLedgerMeta | null }>`
  - `runArmoryHistoricalBackfill(options: ArmoryNewsClientOptions): Promise<{ meta: ArmoryLedgerMeta; completed: boolean; paused: boolean }>`
  - `syncIncrementalArmoryNews(options: ArmoryNewsClientOptions): Promise<{ meta: ArmoryLedgerMeta; addedCount: number }>`
  - `validateArmoryNewsPaginationUrl(rawUrl: string, direction: 'asc' | 'desc', bounds?: { from?: number; to?: number }): string`

- [ ] **Step 1: Write failing tests in `tests/armory-ledger/torn-armory-news-client.test.ts`**

Write tests covering:
1. `fetchWarArmoryWindow`: returns cached events with `fromCache: true` and `0` `fetch` calls when `db` already covers `[fromTs, toTs]`; fetches via `foreground` lane and stores batch when uncached (and works in memory when browser saving is OFF).
2. `runArmoryHistoricalBackfill`: rejects immediately with a plain-English error if `db.isStorageOptedIn() === false`; checkpoints after every page so aborting after page 1 preserves `oldestSyncedTs` and a second call resumes from page 2 until empty page marks `fullHistoryComplete: true`.
3. **Identical-timestamp page boundary (Review Focus #4):** When page 1 ends with 3 entries at timestamp `1000` and page 2 starts with 2 more entries at timestamp `1000` (overlapping by 1s), all 5 unique IDs are stored without skipping any sibling and termination triggers cleanly when a subsequent page yields zero unseen IDs.
4. `syncIncrementalArmoryNews`: fetches `from = newestSyncedTs - 60` (`sort=ASC`), deduplicates overlap, and returns exact `addedCount`.
5. Missing permission (`code 7`): throws `TornApiError` with `kind: 'no_faction_access'`, `code: 7`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node scripts/run-tests.mjs tests/armory-ledger/torn-armory-news-client.test.ts`
Expected: FAIL with missing module `torn-armory-news-client`.

- [ ] **Step 3: Implement `src/lib/torn-armory-news-client.ts`**

Use `GET https://api.torn.com/v2/faction/news?cat=armoryAction,armoryDeposit&limit=100` with `Authorization: ApiKey ...` and `X-Http-Status-Codes: true`. Rebuild pagination URLs strictly against `https://api.torn.com/v2/faction/news`. For backward backfill (`sort=DESC`), track `seenIds` across the session; step `to` using `_metadata.links.prev` (or `minTs` overlap when a full 100-item page shares a boundary timestamp, stepping to `minTs - 1` once all IDs at `minTs` are seen), checkpointing every page to `db.putArmoryLedgerBatch` and returning `{ meta, completed: false, paused: true }` cleanly on abort.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node scripts/run-tests.mjs tests/armory-ledger/torn-armory-news-client.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/torn-armory-news-client.ts tests/armory-ledger/torn-armory-news-client.test.ts
git commit -m "feat: add rate-limited Torn armory news sync client with resumable backfill"
```

---

### Task 6: War Armory Xanax vs. Attacks Pure Audit Engine

**Files:**
- Create: `src/lib/war-armory-audit.ts`
- Modify: `src/components/war/types.ts:1-60` (add optional `armoryXanaxUsed`, `armoryXanaxPulled`, `armoryXanaxTotal`, `attacksPerXanax` on `MemberAttackMetrics` for clean table/export wiring)
- Test: `tests/armory-ledger/war-armory-audit.test.ts`

**Interfaces:**
- Consumes: `ArmoryLedgerEvent` from `src/lib/armory-news-parser.ts`; `MemberAttackMetrics` from `src/components/war/types.ts`
- Produces:
  - `WarArmoryAuditWindow = { warStart: number; warEnd: number | null; lookbackHours: number; payoutCutoffTs?: number | null; nowTs?: number }`
  - `WarArmoryXanaxStatus = 'below-expected' | 'on-track' | 'no-armory-xan'`
  - `WarArmoryXanaxRow = { memberId: number; member: string; rank: string; xanaxUsed: number; xanaxRetrievedOrGiven: number; armoryXanaxTotal: number; xanaxDeposited: number; totalAttacks: number; warWinsAndVerifiedAssists: number; expectedAttacksFromArmory: number; attacksPerXanax: number | null; status: WarArmoryXanaxStatus }`
  - `WarArmoryXanaxAudit = { fromTs: number; toTs: number; lookbackHours: number; cappedByPayoutCutoff: boolean; rows: WarArmoryXanaxRow[]; summary: { totalArmoryXanax: number; totalXanaxUsed: number; totalXanaxPulled: number; membersUsingArmoryXanax: number; totalAttacksByArmoryUsers: number; averageAttacksPerXanax: number | null; belowExpectedCount: number } }`
  - `resolveWarArmoryAuditRange(window: WarArmoryAuditWindow): { fromTs: number; toTs: number; cappedByPayoutCutoff: boolean }`
  - `buildWarArmoryXanaxAudit(events: readonly ArmoryLedgerEvent[], members: readonly MemberAttackMetrics[], window: WarArmoryAuditWindow): WarArmoryXanaxAudit`
  - `attachArmoryXanaxToMembers(members: readonly MemberAttackMetrics[], audit: WarArmoryXanaxAudit | null): MemberAttackMetrics[]`

- [ ] **Step 1: Write failing tests in `tests/armory-ledger/war-armory-audit.test.ts`**

Write tests verifying:
1. Default `72h` lookback (`fromTs = warStart - 72 * 3600`) and custom `24h` / `0h` lookback filter events accurately, counting Option 1 (`used + retrieved + given` attributed to recipient) without subtracting `deposited` (while exposing `xanaxDeposited` separately).
2. Non-Xanax items (`First Aid Kit`, `Empty Blood Bag`) are ignored.
3. **Zero-attack Xanax taker & payout cutoff (Review Focus #5):** A member who pulled `4` armory Xanax during `-72h → warEnd` and is absent from `members` (or has `total: 0`) still appears in `audit.rows` with `totalAttacks: 0`, `expectedAttacksFromArmory: 40`, `attacksPerXanax: 0`, `status: 'below-expected'`; when `payoutCutoffTs < warEnd`, `toTs` is capped at `payoutCutoffTs` with `cappedByPayoutCutoff: true` and post-cutoff Xanax is excluded without mutating the input array.
4. `attachArmoryXanaxToMembers` enriches matching `MemberAttackMetrics` rows cleanly when `audit !== null`, and leaves rows unchanged when `audit === null`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node scripts/run-tests.mjs tests/armory-ledger/war-armory-audit.test.ts`
Expected: FAIL with missing module `war-armory-audit`.

- [ ] **Step 3: Implement `src/lib/war-armory-audit.ts` and add optional fields to `src/components/war/types.ts`**

Sort `audit.rows` by `armoryXanaxTotal` descending, then `totalAttacks` ascending (so highest Xanax / lowest attacks surface first). Set `status = 'below-expected'` when `armoryXanaxTotal >= 2 && totalAttacks < armoryXanaxTotal * 10 * 0.7`, `'on-track'` when `armoryXanaxTotal > 0`, and `'no-armory-xan'` when `armoryXanaxTotal === 0`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node scripts/run-tests.mjs tests/armory-ledger/war-armory-audit.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/war-armory-audit.ts src/components/war/types.ts tests/armory-ledger/war-armory-audit.test.ts
git commit -m "feat: add pure war armory Xanax vs attacks audit engine"
```

---

### Task 7: All-Resource Movement & Current Stock Reconciliation Engine

**Files:**
- Create: `src/lib/armory-reconciliation.ts`
- Test: `tests/armory-ledger/armory-reconciliation.test.ts`

**Interfaces:**
- Consumes: `ArmoryLedgerEvent`, `normalizeArmoryItemKey` from `src/lib/armory-news-parser.ts`; `ArmorySnapshot`, `ArmoryCategory` from `src/lib/armory.ts`; `ArmoryLedgerMeta` from `src/lib/local-db.ts`
- Produces:
  - `ReconciliationStatus = 'reconciled' | 'partial-history' | 'needs-review'`
  - `ArmoryReconciliationRow = { itemKey: string; itemName: string; category: ArmoryCategory | 'other'; deposited: number; used: number; retrieved: number; given: number; retrievedOrGiven: number; loaned: number; returned: number; netLoggedChange: number; currentAvailable: number | null; currentLoaned: number | null; currentStock: number | null; impliedStartingStock: number | null; status: ReconciliationStatus }`
  - `ArmoryMemberMovementRow = { memberId: number | null; memberName: string; used: number; retrievedOrGiven: number; deposited: number; loaned: number; returned: number; netTaken: number }`
  - `ArmoryReconciliationReport = { items: ArmoryReconciliationRow[]; otherEvents: ArmoryLedgerEvent[]; summary: { trackedItems: number; totalDeposited: number; totalUsed: number; totalRetrievedOrGiven: number; totalLoanedActions: number; totalReturnedActions: number; unclassifiedCount: number; fullHistoryComplete: boolean; oldestSyncedTs: number | null; newestSyncedTs: number | null } }`
  - `buildArmoryReconciliation(events: readonly ArmoryLedgerEvent[], snapshot: ArmorySnapshot | null, meta: ArmoryLedgerMeta | null): ArmoryReconciliationReport`
  - `buildMemberResourceSummary(events: readonly ArmoryLedgerEvent[], options?: { itemKey?: string | null; fromTs?: number | null; toTs?: number | null }): ArmoryMemberMovementRow[]`

- [ ] **Step 1: Write failing tests in `tests/armory-ledger/armory-reconciliation.test.ts`**

Write tests verifying:
1. Consumable reconciliation: `deposited: 100`, `used: 35`, `retrieved: 5`, `given: 10` → `netLoggedChange = 50`; with live stock `available: 80, loaned: 0` → `currentStock = 80`, `impliedStartingStock = 30`, `status = 'reconciled'` (when `fullHistoryComplete: true`).
2. Gear loan/return neutrality: `loaned: 3`, `returned: 2` with `deposited: 2` → `netLoggedChange = 2` (loaned gear stays faction-owned and is NOT subtracted from `netLoggedChange`), live `available: 1, loaned: 1` → `currentStock = 2`, `impliedStartingStock = 0`, `status = 'reconciled'`.
3. Partial history vs negative implied starting stock: `fullHistoryComplete: false` sets `status = 'partial-history'`; `fullHistoryComplete: true` with `impliedStartingStock < 0` sets `status = 'needs-review'`.
4. Live-only items (in `snapshot.items` with zero logged events) appear with `netLoggedChange = 0` and `impliedStartingStock = currentStock`.
5. `otherEvents` collects all `action === 'other'` entries newest-first without inflating item totals.
6. `buildMemberResourceSummary` filters by `itemKey` and `[fromTs, toTs]` and attributes `given` items to the recipient.

- [ ] **Step 2: Run test to verify it fails**

Run: `node scripts/run-tests.mjs tests/armory-ledger/armory-reconciliation.test.ts`
Expected: FAIL with missing module `armory-reconciliation`.

- [ ] **Step 3: Implement `src/lib/armory-reconciliation.ts`**

Join live `ArmorySnapshot.items` and parsed `events` by `normalizeArmoryItemKey(name)`. Preserve live item `category` when matched, else `'other'`. Compute `netLoggedChange = deposited - used - retrievedOrGiven`, `currentStock = currentAvailable + currentLoaned`, and `impliedStartingStock = currentStock - netLoggedChange`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node scripts/run-tests.mjs tests/armory-ledger/armory-reconciliation.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/armory-reconciliation.ts tests/armory-ledger/armory-reconciliation.test.ts
git commit -m "feat: add pure armory resource movement and current stock reconciliation engine"
```

---

### Task 8: Pre-Login Armory Toggle & Cross-Route Gating

**Files:**
- Modify: `src/components/war/ApiKeyConnectForm.tsx`
- Modify: `src/components/war/PrivacyStorageControls.tsx`
- Modify: `src/components/armory/ArmoryManagerApp.tsx`
- Modify: `src/components/war/WarLedgerApp.tsx`
- Test: `tests/armory-ledger/pre-login-gating.test.tsx`

**Interfaces:**
- Consumes: `armory-ledger-config.ts`, `local-db.ts` (`getStorageConsent`, `setStorageConsent`)
- Produces:
  - Optional pre-login props on `ApiKeyConnectForm`: `armoryTrackingEnabled?: boolean`, `onArmoryTrackingChange?: (enabled: boolean) => void`, `storageOptedIn?: boolean`, `onToggleStorageOptIn?: (enabled: boolean) => void | Promise<void>`, `showArmoryTrackingOption?: boolean`
  - Shared hook `useArmoryLedgerConfig()` in `src/lib/armory-ledger-config.ts` (or `ApiKeyConnectForm.tsx`) keeping `/` and `/armory` in sync across navigation/tabs

- [ ] **Step 1: Write failing UI tests in `tests/armory-ledger/pre-login-gating.test.tsx`**

Verify via SSR / React render tests (matching `tests/war-ui/` conventions):
1. `ApiKeyConnectForm` renders the unchecked **"Enable Armory Status & History Tracking"** checkbox by default with plain-English helper text (zero forbidden jargon words).
2. When `armoryTrackingEnabled={true}` and `storageOptedIn={false}`, `ApiKeyConnectForm` renders the inline companion prompt to turn on browser saving for full armory history.
3. `ArmoryManagerApp` with `armoryTrackingEnabled={false}` renders the disabled notice with **"Turn On Armory Tracking"** button and `shouldAutoFetchArmory` returns `false` (zero armory API calls).
4. `PrivacyStorageControls` copy mentions saved armory history alongside war reports in plain English.

- [ ] **Step 2: Run test to verify it fails**

Run: `node scripts/run-tests.mjs tests/armory-ledger/pre-login-gating.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Wire pre-login toggle & disabled gating in `ApiKeyConnectForm.tsx`, `PrivacyStorageControls.tsx`, `ArmoryManagerApp.tsx`, and `WarLedgerApp.tsx`**

Update `shouldAutoFetchArmory` in `ArmoryManagerApp.tsx` to require `armoryTrackingEnabled === true`. When disabled on `/armory`, render a calm themed card explaining Armory Status & History Tracking is off with a **"Turn On Armory Tracking"** button (and optional 1-click **"Turn On Browser Saving"** toggle). Update `WarLedgerApp.tsx` connect form and header/settings so users can enable/disable Armory Tracking before or after connecting. Ensure permission errors (`code 7`) never wipe the saved War Report key.

- [ ] **Step 4: Run new and existing UI tests**

Run: `node scripts/run-tests.mjs tests/armory-ledger/pre-login-gating.test.tsx tests/war-ui/war-ledger-app.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/war/ApiKeyConnectForm.tsx src/components/war/PrivacyStorageControls.tsx src/components/armory/ArmoryManagerApp.tsx src/components/war/WarLedgerApp.tsx tests/armory-ledger/pre-login-gating.test.tsx
git commit -m "feat: add pre-login armory tracking toggle and disabled-state gating"
```

---

### Task 9: War Report — Armory Xanax vs. Attacks UI, Charts, Table & Exports

**Files:**
- Modify: `src/components/war/WarChartsSuite.tsx`
- Modify: `src/components/war/ReportCharts.tsx`
- Modify: `src/components/war/AttacksTable.tsx`
- Modify: `src/components/war/WarLedgerApp.tsx`
- Modify: `src/lib/csv-war-report.ts`
- Modify: `src/lib/excel-war-payout-export.ts`
- Modify: `src/lib/discord-dispatch.ts`
- Test: `tests/armory-ledger/war-xanax-ui-and-exports.test.tsx`

**Interfaces:**
- Consumes: `buildWarArmoryXanaxAudit`, `attachArmoryXanaxToMembers`, `WarArmoryXanaxAudit` from `src/lib/war-armory-audit.ts`; `fetchWarArmoryWindow` from `src/lib/torn-armory-news-client.ts`; `armory-ledger-config.ts`
- Produces:
  - Optional props on `WarChartsSuite` & `ReportCharts`: `armoryTrackingEnabled?: boolean`, `armoryXanaxAudit?: WarArmoryXanaxAudit | null`, `armoryXanaxLoading?: boolean`, `armoryXanaxError?: unknown`, `armoryXanaxFromCache?: boolean`, `xanaxLookbackHours?: number`, `onChangeLookbackHours?: (hours: number) => void`, `onLoadWarArmoryXanax?: () => void`, `onEnableArmoryTracking?: () => void`, `armoryPageHref?: string`
  - Optional `hasArmoryXanax?: boolean` behavior in `AttacksTable`, `buildWarCsvExport`, `excel-war-payout-export`, and `formatDiscordDispatch`

- [ ] **Step 1: Write failing tests in `tests/armory-ledger/war-xanax-ui-and-exports.test.tsx`**

Verify:
1. When `armoryTrackingEnabled={false}`, `WarChartsSuite` renders a compact muted/grayed-out Armory Xanax notice with **"Turn On Armory Tracking"** button, and `AttacksTable` hides `Armory Xanax` and `Attacks / Xan` columns.
2. When `armoryTrackingEnabled={true}` and `armoryXanaxAudit` is provided, `WarChartsSuite` renders:
   - The plain-English armory-only & OD disclaimer mentioning `{lookbackHours} hours before war start` and checking faction chat for overdoses.
   - Lookback controls (`0h`, `24h`, `48h`, `72h`, `96h`, custom input) and the **Armory Xanax vs. Attacks** chart + accessible `<details>` plain-English data table showing expected (`×10`) vs actual attacks and Used/Pulled breakdown.
3. `AttacksTable` displays `Armory Xanax` and `Attacks / Xan` columns when `armoryXanaxTotal` is populated, and hides them when omitted.
4. `buildWarCsvExport` and `formatDiscordDispatch` include Armory Xanax columns only when members carry armory Xanax data (preserving backward compatibility when OFF).

- [ ] **Step 2: Run test to verify it fails**

Run: `node scripts/run-tests.mjs tests/armory-ledger/war-xanax-ui-and-exports.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement War Report Armory Xanax integration**

Wire `WarLedgerApp` so when `armoryTrackingEnabled` is ON and a war is loaded, it checks local browser-saved ledger coverage via `fetchWarArmoryWindow` (auto-loading from cache with 0 API calls when already covered, or offering a 1-click **"Load Armory Xanax"** button / automatic war-window load when connected, respecting `xanaxLookbackHours` and active `payoutCutoffTs`). Add the grouped horizontal Recharts v3 bar chart (no `<Cell>`, `isAnimationActive={false}`, `wrapperStyle={{ paddingTop: 12 }}` on `<Legend>`, accessible `<details>` table) right alongside Chart #4 in `WarChartsSuite.tsx`, add Jump-to link, add toggleable columns to `AttacksTable.tsx`, and extend CSV/Excel/Discord exports cleanly when armory Xanax data is present.

- [ ] **Step 4: Run War UI & export test suites**

Run: `node scripts/run-tests.mjs tests/armory-ledger/war-xanax-ui-and-exports.test.tsx tests/war-ui/charts.test.tsx tests/exports-charts/csv.test.ts tests/exports-charts/discord-dispatch.test.ts tests/payout-exports/excel-war-payout-export.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/war/WarChartsSuite.tsx src/components/war/ReportCharts.tsx src/components/war/AttacksTable.tsx src/components/war/WarLedgerApp.tsx src/lib/csv-war-report.ts src/lib/excel-war-payout-export.ts src/lib/discord-dispatch.ts tests/armory-ledger/war-xanax-ui-and-exports.test.tsx
git commit -m "feat: add war report armory Xanax vs attacks audit, chart, table columns, and exports"
```

---

### Task 10: Armory Page — Full Historical Backfill, Reconciliation UI & Export

**Files:**
- Create: `src/components/armory/ArmoryHistoryReconciliationSection.tsx`
- Modify: `src/components/armory/ArmoryManagerApp.tsx`
- Modify: `src/lib/armory.ts` (add `'history'` to `ArmoryTabId` if tab list uses it)
- Modify: `src/lib/excel-armory-export.ts` (optional `reconciliation?: ArmoryReconciliationReport | null` worksheet + CSV helper)
- Test: `tests/armory-ledger/armory-history-ui.test.tsx`

**Interfaces:**
- Consumes: `buildArmoryReconciliation`, `buildMemberResourceSummary`, `ArmoryReconciliationReport` from `src/lib/armory-reconciliation.ts`; `runArmoryHistoricalBackfill`, `syncIncrementalArmoryNews`, `ArmoryNewsSyncProgress` from `src/lib/torn-armory-news-client.ts`; `local-db.ts` (`getArmoryLedgerMeta`, `listArmoryLedgerEvents`, `setStorageConsent`)
- Produces:
  - `ArmoryHistoryReconciliationSection` React component (persistence gate, upfront rate-limit heads-up, Load All Historical Data / Resume / Pause / Stop / Check for New Entries controls, Per-Item Reconciliation table with search/category/sort + sticky opaque first column, By-Member Resource Activity view with item & date filters, Unclassified Entries drawer, CSV/Excel export trigger)
  - Optional `Reconciliation` worksheet in `exportArmoryWorkbook` when reconciliation data is passed

- [ ] **Step 1: Write failing tests in `tests/armory-ledger/armory-history-ui.test.tsx`**

Verify:
1. When `storageOptedIn={false}`, `ArmoryHistoryReconciliationSection` disables **"Load All Historical Data"**, shows the plain-English browser-saving requirement notice, and renders the **"Turn On Browser Saving"** button.
2. When `storageOptedIn={true}` with partial history (`fullHistoryComplete: false`), renders **"Resume Historical Load"**, coverage date range, and the upfront gentle-pace rate-limit explanation (~45 requests/min, saves after every page).
3. When `storageOptedIn={true}` with complete history, renders **"Check for New Entries"**, the Per-Item Reconciliation table (`Deposited`, `Used`, `Retrieved / Given`, `Loaned / Returned`, `Net Logged Change`, `Current Stock`, `Implied Starting Stock`, status badges), the By-Member Resource Activity filter/table, and the Unclassified Entries drawer when `otherEvents.length > 0`.
4. `exportArmoryWorkbook` adds a `Reconciliation` sheet cleanly when `reconciliation` is supplied and keeps existing sheets unchanged when omitted.

- [ ] **Step 2: Run test to verify it fails**

Run: `node scripts/run-tests.mjs tests/armory-ledger/armory-history-ui.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `ArmoryHistoryReconciliationSection.tsx` and wire into `ArmoryManagerApp.tsx` & `excel-armory-export.ts`**

Add the `History & Reconciliation` tab to `ArmoryManagerApp.tsx`. Load `ArmoryLedgerMeta` and stored events from `local-db.ts` when `armoryTrackingEnabled && storageOptedIn && session?.factionId`. Wire `AbortController` refs for Pause/Stop during `runArmoryHistoricalBackfill`, display live progress + cooldown countdowns from `onProgress`, and refresh the reconciliation view after every checkpoint batch. Follow dual-theme variables, opaque sticky first columns, 44px touch targets, and plain-English copy throughout.

- [ ] **Step 4: Run Armory UI & Excel export tests**

Run: `node scripts/run-tests.mjs tests/armory-ledger/armory-history-ui.test.tsx tests/armory/`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/armory/ArmoryHistoryReconciliationSection.tsx src/components/armory/ArmoryManagerApp.tsx src/lib/armory.ts src/lib/excel-armory-export.ts tests/armory-ledger/armory-history-ui.test.tsx
git commit -m "feat: add persistence-gated armory historical backfill and inventory reconciliation UI"
```

---

### Task 11: Release Notes, Full Verification & Live Browser Smoke Test

**Files:**
- Modify: `src/lib/changelog.ts`

- [ ] **Step 1: Add plain-English release notes entry to `src/lib/changelog.ts`**

Add a clear, plain-English entry (no technical jargon) documenting:
- Optional pre-login **Armory Status & History Tracking** toggle (off by default).
- War Report **Armory Xanax vs. Attacks** comparison with configurable pre-war lookback (`72h` default) and armory-only / OD notes.
- Browser-saved **"Load All Historical Data"** armory ledger with gentle Torn rate-limit pacing, pause/resume, and all-resource reconciliation against current armory stock.

- [ ] **Step 2: Run full project verification**

Run: `npm run verify`
Expected: `astro check` 0 errors / 0 warnings, all tests passing, `astro build` completes cleanly with all static pages built.

- [ ] **Step 3: Run `impeccable` UI audit on new & modified components**

Run: `npx impeccable detect --json src/components/armory/ArmoryHistoryReconciliationSection.tsx src/components/armory/ArmoryManagerApp.tsx src/components/war/ApiKeyConnectForm.tsx src/components/war/WarChartsSuite.tsx src/components/war/AttacksTable.tsx src/components/war/PrivacyStorageControls.tsx` (or repo's configured impeccable command).
Expected: 0 findings (or fix any reported findings and re-run).

- [ ] **Step 4: Live preview smoke test on isolated port `4337`**

Start `npx astro preview --port 4337`, inspect `/` and `/armory` in Orca's browser across desktop and `390×844` mobile in both `torn-noir` (Dark) and `torn-newsprint` (Light) themes:
- Verify pre-login toggle defaults to OFF and `/armory` shows the calm disabled state with zero armory calls.
- Verify enabling Armory Tracking + browser saving surfaces War Xanax controls/disclaimers and `/armory` History & Reconciliation persistence gate/controls with zero console errors or horizontal overflow.
- Stop the preview server on port `4337` cleanly afterward.

- [ ] **Step 5: Commit final release notes & any polish**

```bash
git add src/lib/changelog.ts
git commit -m "docs: add plain-English release notes for armory ledger and war Xanax audit"
```
