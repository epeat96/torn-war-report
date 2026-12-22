# Armory Ledger, Resource Reconciliation & War Xanax vs. Attacks — Design Spec

**Date:** 2026-12-22  
**Base Commit:** `main` (`5492150`)  
**Scope:** Unified optional feature combining pre-login armory gating, a shared rate-limited Torn armory news ledger persisted in browser storage, War Report Armory Xanax vs. Attacks auditing (`-72h` configurable lookback), and Armory Page all-resource movement tracking & current inventory reconciliation.

---

## 1. Goals & Non-Goals

### Goals
1. **Non-mandatory, pre-login opt-in (default OFF):** Users can enable or disable **Armory Status & History Tracking** before connecting their Torn API key (and toggle it anytime afterward). When OFF, zero armory API calls run, and dependent features on `/` and `/armory` are cleanly hidden or muted/disabled.
2. **Persistence-gated full historical ledger ("Load all historical data"):** When browser saving is turned ON, users can load the faction's full armory news history (`armoryAction` + `armoryDeposit`), saving progress after every page so the heavy initial load happens once, can be paused/resumed safely, and stays fast via incremental sync thereafter.
3. **Rate-limit safety across Torn tools:** Introduce a shared client-side Torn request scheduler so heavy historical backfills pace conservatively (~45–50 req/min) and yield to foreground war/armory refreshes, leaving headroom for a player's other Torn tools (TornTools, TornPDA, YATA) under Torn's 100 req/min per-user limit.
4. **War Report — Armory Xanax vs. Attacks:** Compare each member's faction-armory Xanax (`Used + Retrieved/Given`) over `[warStart - lookbackHours, warEnd]` (default `72h`, configurable `0–168h`) against their actual attacks, with abundantly clear plain-English disclaimers that only armory Xanax is counted and overdoses / personal Xanax are not tracked.
5. **Armory Page — Full Resource Movement & Current Stock Reconciliation:** Parse all items moved through the faction armory (`deposited`, `used`, `retrieved`, `given`, `loaned`, `returned`, plus auditable `other` entries) and reconcile logged movement against current live armory stock.
6. **Future-ready configuration boundary:** Keep the new armory settings isolated in a dedicated config module so they can plug cleanly into a future Configuration Center without refactoring consumers.

### Non-Goals
- **No personal inventory tracking:** Torn's faction armory news only sees faction-armory items; personal Xanax cannot be detected.
- **No overdose detection:** Overdoses are handled in faction chat and are explicitly called out as outside the tool's visibility.
- **No full Configuration Center yet:** Only the standalone armory preference module is introduced here.
- **No server routes or production mock code:** Remains 100% static client-only (`output: 'static'`), with zero mock API code in `src/` or `dist/`.

---

## 2. Plain-English Copy & Existing Project Constraints

All UI text (labels, tooltips, status pills, empty states, error banners, and changelog entries) must follow `AGENTS.md`:
- Plain everyday 5th-grade English.
- Avoid technical jargon (`IndexedDB`, `localStorage`, `sessionStorage`, `Local DB`, `Persisted`, `payload`, `hydration`, `AA`, `API v1/v2`). Use plain terms like `"Saved in browser"`, `"Temporary"`, `"Turn on browser saving"`, `"Faction API access"`.
- Support both `torn-noir` (dark) and `torn-newsprint` (light) CSS variables (`--theme-surface-panel`, `--theme-surface-raised`, `--theme-chart-*`), sticky opaque first table columns, singular/plural grammar, and 44px minimum touch targets.
- Recharts v3 rules: no deprecated `<Cell>` (put `fill` on datum objects), `isAnimationActive={false}`, `wrapperStyle={{ paddingTop: 12 }}` on `<Legend>` below axis labels, and an accessible `<details>` plain-English data table under every chart.

---

## 3. Architecture & Module Map

```mermaid
flowchart TD
    Config["armory-ledger-config.ts\n(armoryTrackingEnabled=false,\nxanaxLookbackHours=72)"]
    Limiter["torn-rate-limiter.ts\n(shared rolling-60s budget,\nforeground vs backfill priority)"]
    NewsClient["torn-armory-news-client.ts\n(/v2/faction/news\narmoryAction,armoryDeposit)"]
    Parser["armory-news-parser.ts\n(HTML XID + action/qty parser)"]
    DB["local-db.ts (v2)\n(armory_ledger_events +\narmory_ledger_meta)"]
    WarAudit["war-armory-audit.ts\n(War Xanax vs Attacks)"]
    Reconcile["armory-reconciliation.ts\n(Item & Member Reconciliation)"]

    Config --> WarUI["War Report (/)\nApiKeyConnectForm, WarChartsSuite,\nAttacksTable, Exports"]
    Config --> ArmoryUI["Armory Page (/armory)\nArmoryManagerApp,\nArmoryHistoryReconciliationSection"]
    Limiter --> NewsClient
    Limiter --> ExistingClients["torn-client.ts &\ntorn-armory-client.ts"]
    NewsClient --> Parser
    Parser --> DB
    DB --> WarAudit --> WarUI
    DB --> Reconcile --> ArmoryUI
    ExistingClients --> Reconcile
```

### 3.1 Standalone Armory Preference Store (`src/lib/armory-ledger-config.ts`)
- Non-secret browser preference store with cross-tab synchronization (`torn-pages:armory-config-change` custom event + `storage` listener), matching the pattern in `src/lib/api-key-storage.ts`.
- Storage key: `torn-pages:armory-ledger-config`.
- Shape:
  ```ts
  export interface ArmoryLedgerConfig {
    armoryTrackingEnabled: boolean; // default: false
    xanaxLookbackHours: number;     // default: 72, integer clamped to [0, 168]
  }
  ```
- Exported helpers: `DEFAULT_ARMORY_LEDGER_CONFIG`, `normalizeArmoryLedgerConfig`, `loadArmoryLedgerConfig`, `saveArmoryLedgerConfig`, `clearArmoryLedgerConfig`, `subscribeArmoryLedgerConfig`.
- Cleared automatically inside `local-db.ts`'s `clearAllLocalData()`.

### 3.2 Shared Torn Rate-Limit Guard (`src/lib/torn-rate-limiter.ts`)
- Coordinates Torn API pacing across `torn-client.ts`, `torn-armory-client.ts`, and `torn-armory-news-client.ts` so concurrent features never exceed Torn's 100 requests/min per-user cap.
- Two priority lanes sharing a single rolling 60-second request timestamp window:
  - **`foreground`** (war loads, chain reports, live armory snapshots, short targeted war-window news fetches): minimum spacing `750ms`, soft cap `65 req/min`.
  - **`backfill`** ("Load all historical data" multi-page sync): minimum spacing `1250ms`, soft cap `45 req/min` (leaving >50% of Torn's 100/min quota free for TornTools, TornPDA, YATA, and normal browsing).
- **Priority yielding:** Queued `foreground` requests run ahead of queued `backfill` requests.
- **Adaptive cooldown:** Exposes `notifyRateLimited(retryAfterMs?: number)` so if any Torn client receives HTTP 429 or Torn error code `5`, all queued callers pause until the cooldown expires, backfill spacing steps up temporarily (e.g., to `2000ms`), and listeners receive live countdown updates for plain-English status display.
- Fully injectable clock/sleep dependencies for fast, deterministic unit tests.

### 3.3 Pure Armory News Parser (`src/lib/armory-news-parser.ts`)
- Parses raw Torn `/v2/faction/news` items (`{ id, timestamp, text }`) without rendering raw HTML.
- Extracts numeric player IDs (`XID`) from Torn profile anchor tags (`profiles.php?XID=12345`) with plain-text bracket fallback (`PlayerName [12345]`), then strips HTML tags to store a safe plain-text `rawText`.
- Canonical action types & attribution:
  - `'used'`: `"[Actor] used one of the faction's [Item] items"` → `quantity = 1`, `attributedMemberId = actorId`.
  - `'retrieved'`: `"[Actor] retrieved [N]x [Item] from the faction armory"` (and singular `"retrieved a/an/1 [Item]"`) → `quantity = N`, `attributedMemberId = actorId`.
  - `'given'`: `"[Actor] gave [N]x [Item] to [Target]"` (or singular) → `quantity = N`, `actorId = officer`, `targetId = recipient`, `attributedMemberId = targetId` (the recipient who received the item).
  - `'deposited'`: `"[Actor] deposited [N]x [Item] into the faction armory"` (or `"added"` / singular) → `quantity = N`, `attributedMemberId = actorId`.
  - `'loaned'`: `"[Actor] loaned [Item] to [Target]"` or `"[Actor] loaned [Item] from the faction armory"` → `quantity = N || 1`, `attributedMemberId = targetId ?? actorId`.
  - `'returned'`: `"[Actor] returned [Item] to the faction armory"` → `quantity = N || 1`, `attributedMemberId = actorId`.
  - `'other'`: Any wording not matching the above (e.g., `"filled one of the faction's Empty Blood Bag items"`, faction upgrades, future Torn wording). Stored verbatim with `rawText` so nothing is silently dropped and reconciliation can disclose the exact count of unclassified lines.
- Normalized item names trim trailing `" item"` / `" items"` / punctuation and collapse whitespace so `"Xanax"` matches live armory `"Xanax"` cleanly (case-insensitive canonical key for reconciliation).

### 3.4 Browser Storage Upgrade (`src/lib/local-db.ts`, `DB_VERSION = 2`)
- Upgrading `DB_VERSION` from `1` to `2` keeps all existing stores (`war_cache`, `reports`, `scoring_presets`, `payout_state`) intact and adds:
  1. `armory_ledger_events` (`keyPath: 'key'`, where `key = "${factionId}:${id}"`):
     - Indexes: `by_faction` (`factionId`), `by_faction_ts` (`[factionId, timestamp]`).
     - Stores `StoredArmoryLedgerEvent` (`key`, `factionId`, plus all `ArmoryLedgerEvent` fields).
  2. `armory_ledger_meta` (`keyPath: 'factionId'`):
     - Tracks:
       ```ts
       export interface ArmoryLedgerMeta {
         factionId: number;
         oldestSyncedTs: number | null;
         newestSyncedTs: number | null;
         fullHistoryComplete: boolean;
         coveredRanges: Array<{ from: number; to: number }>;
         totalEvents: number;
         updatedAt: number;
       }
       ```
- **Strict opt-in gating:** All reads/writes return empty/`false` when `db.isStorageOptedIn()` is `false`.
- **Batch checkpointing:** `putArmoryLedgerBatch(factionId, events, metaUpdate)` writes a page of events and updates `armory_ledger_meta` inside a single IndexedDB transaction so a crash, refresh, or pause never leaves metadata out of sync with stored events.
- **Range queries:** `getArmoryLedgerEventsInRange(factionId, fromTs, toTs)` uses an `IDBKeyRange.bound([factionId, fromTs], [factionId, toTs])` cursor on `by_faction_ts` for fast war-window queries.
- **`clearAllLocalData()`:** Clears both new stores (via database deletion + prefix clear including `torn-pages:armory-ledger-config`).

### 3.5 Armory News Client (`src/lib/torn-armory-news-client.ts`)
- Calls `GET https://api.torn.com/v2/faction/news?cat=armoryAction,armoryDeposit&limit=100` (keeping `striptags=false` for numeric XIDs).
- **Strict pagination URL safety & loop guards:** Rebuilds every next/prev page URL strictly against `https://api.torn.com/v2/faction/news` using validated timestamp cursors (never blindly following unvalidated URLs):
  - **Forward syncs** (war-window & incremental top-ups): `sort=ASC` advancing the `from` cursor via `_metadata.links.next` (falling back to `maxTimestamp + 1` when full page returned without link), terminating if a page is empty, `cursor >= toTs`, or no new event IDs are seen.
  - **Backward backfill** ("Load all historical data"): `sort=DESC` stepping the `to` cursor backward via `_metadata.links.prev` (falling back to `minTimestamp - 1`), terminating cleanly when Torn returns an empty page, `to <= 0`, or no new older event IDs are returned.
- Supports three operations:
  1. **`fetchWarArmoryWindow({ apiKey, factionId, fromTs, toTs, db, signal, onProgress })`**
     - Checks `db.getArmoryLedgerMeta(factionId)` first (when browser saving is ON). If `coveredRanges` already covers `[fromTs, toTs]`, returns immediately from local browser storage with **0 API calls**.
     - Otherwise fetches pages covering `[fromTs, toTs]` using the `foreground` rate-limiter lane, merges into `db` if opted in (updating `coveredRanges`), and returns the parsed events for the window.
  2. **`runArmoryHistoricalBackfill({ apiKey, factionId, db, signal, onProgress })`**
     - **Requires `db.isStorageOptedIn() === true`** (throws a clear typed error if browser saving is OFF).
     - Loads existing `ArmoryLedgerMeta` for `factionId`:
       - First runs an incremental top-up from `newestSyncedTs` to `now` (if `newestSyncedTs` exists) so newer entries are captured.
       - Then walks backward from `oldestSyncedTs` (or `now` on first run) using the `backfill` rate-limiter lane, saving each batch (~100 entries) transactionally to `db`.
       - Stops cleanly when Torn returns an empty page or no earlier pagination link, marking `fullHistoryComplete = true`.
       - On `signal.aborted` (Pause/Stop), preserves all saved batches and cursor so the next run resumes seamlessly.
  3. **`syncIncrementalArmoryNews({ apiKey, factionId, db, signal, onProgress })`**
     - Fetches only entries newer than `newestSyncedTs` (overlapping by 60 seconds to prevent boundary-second misses; deduplicated by `newsId`).
- **API Key Scope Update (`src/lib/torn-api-helper.ts` & `ArmoryManagerApp.tsx`):**
  - Add `armorynews` to `TORN_MINIMAL_API_SELECTIONS.faction` and `TORN_ARMORY_KEY_CREATE_URL`.
  - Missing-permission errors (`code 7` / `no_faction_access`) surface plain-English guidance + scoped key CTA **without clearing the saved War Report key or loaded war report**.

### 3.6 War Armory Xanax Audit (`src/lib/war-armory-audit.ts`)
- Pure module taking:
  - `events: readonly ArmoryLedgerEvent[]`
  - `members: readonly MemberAttackMetrics[]`
  - `window: { fromTs: number; toTs: number; lookbackHours: number; warStart: number; warEnd: number | null; payoutCutoffTs?: number | null }`
- Counts per member (matched by `attackerId === attributedMemberId`, plus armory-only members who took Xanax during the window even if they made `0` attacks!):
  - Filter events to `timestamp >= fromTs && timestamp <= toTs` and normalized `itemName === 'xanax'`.
  - `xanaxUsed`: sum of `quantity` where `action === 'used'`.
  - `xanaxRetrievedOrGiven`: sum of `quantity` where `action === 'retrieved' || action === 'given'`.
  - `armoryXanaxTotal`: `xanaxUsed + xanaxRetrievedOrGiven`.
  - `xanaxDeposited`: sum of `quantity` where `action === 'deposited'` (shown as informational context in details only, NOT subtracted from `armoryXanaxTotal`).
  - `totalAttacks`: member's total outgoing attack attempts (`member.total`, covering War Wins + Verified Assists + Unverified Assists + War Losses + Valid Outside + Non-Chain Outside + Outside Losses + Outside Assists — every 25E outgoing attempt).
  - `warHitsAndVerifiedAssists`: `(member.warWins ?? 0) + (member.verifiedAssists ?? 0)`.
  - `expectedAttacksFromArmory`: `armoryXanaxTotal * 10`.
  - `attacksPerXanax`: `armoryXanaxTotal > 0 ? round1(totalAttacks / armoryXanaxTotal) : null`.
  - `status`: `'below-expected'` when `armoryXanaxTotal >= 2 && totalAttacks < expectedAttacksFromArmory * 0.7`, `'on-track'` when `armoryXanaxTotal > 0` and above threshold, `'no-armory-xan'` when `armoryXanaxTotal === 0`.
- Summary totals: `totalArmoryXanax`, `totalXanaxUsed`, `totalXanaxPulled`, `membersUsingArmoryXanax`, `totalAttacksByArmoryUsers`, `averageAttacksPerXanax`, `belowExpectedCount`.

### 3.7 All-Resource Movement & Reconciliation (`src/lib/armory-reconciliation.ts`)
- Pure module taking:
  - `events: readonly ArmoryLedgerEvent[]`
  - `snapshot: ArmorySnapshot | null` (current live stock from `/armory`)
  - `meta: ArmoryLedgerMeta | null`
  - Optional date-range filter (`fromTs`, `toTs`) for member activity drilldown.
- **Per-Item Reconciliation (`buildArmoryReconciliation`):**
  - Joins all unique items seen in `events` (excluding `action === 'other'` without an `itemName`) and all live items in `snapshot.items` by normalized item name.
  - Computes per item:
    - `deposited`, `used`, `retrieved`, `given`, `retrievedOrGiven` (`retrieved + given`), `loaned`, `returned`
    - `netLoggedChange = deposited - used - retrievedOrGiven` (loaned/returned gear stays faction-owned so it does not reduce total stock)
    - `currentAvailable`, `currentLoaned`, `currentStock = currentAvailable + currentLoaned` (from live snapshot, or `null` if snapshot unavailable)
    - `impliedStartingStock = currentStock !== null ? currentStock - netLoggedChange : null`
    - `reconciliationNote`: plain-English badge:
      - If `!meta?.fullHistoryComplete`: `"Partial history"` (more older entries may exist)
      - Else if `impliedStartingStock !== null && impliedStartingStock < 0`: `"Needs review"` (e.g., older deposits predating Torn's retained log or unclassified entries)
      - Else: `"Reconciled"`
- **Per-Member Movement Breakdown (`buildMemberResourceSummary`):**
  - Filterable by item name (e.g., `"Xanax"`, `"First Aid Kit"`, or `"All Items"`) and time window (`All saved history`, `Last 7 days`, `Last 30 days`, or custom dates).
  - Aggregates per member: `used`, `retrievedOrGiven`, `deposited`, `loaned`, `returned`, `netTaken` (`used + retrievedOrGiven - deposited`).
- **Unclassified Audit List:** Returns `otherEvents` (`action === 'other'`) sorted newest-first so the UI can show the exact count and expandable plain-text log lines.

---

## 4. User Experience & UI Integration

### 4.1 Pre-Login Toggle & Cross-Route Gating
- **`ApiKeyConnectForm.tsx` (used on `/` and `/armory`):**
  - Adds an optional unchecked-by-default checkbox before Connect:
    - **"Enable Armory Status & History Tracking"**
    - Helper copy: *"Optional. Lets you check current armory stock, compare armory Xanax against war attacks, and save faction item history. Uses extra Torn requests—leave off for the fastest War Report."*
  - When checked and browser saving is currently OFF, shows an inline companion checkbox:
    - **"Also turn on browser saving (required to load full armory history)"**
- **When `armoryTrackingEnabled === false`:**
  - Zero armory API calls on login, auto-reconnect, or war load.
  - **`/armory` page (`ArmoryManagerApp.tsx`):** Shows a calm disabled panel explaining Armory Status & History Tracking is off, with a single **"Turn On Armory Tracking"** button (and if browser saving is off, explains that browser saving is needed for full history).
  - **War Report (`/`):**
    - `AttacksTable`: Armory Xanax columns are omitted/hidden.
    - `WarChartsSuite`: Shows a compact muted/grayed-out card for **Armory Xanax vs. Attacks** stating tracking is off, with a quick **"Turn On Armory Tracking"** button.
- **Post-login control:** Users can toggle Armory Tracking ON or OFF anytime from the Armory banner or War Report Armory card without re-entering their API key.

### 4.2 War Report Integration (`/`)
- **Armory Xanax Controls Bar** (visible when Armory Tracking is ON):
  - Configurable pre-war lookback: quick buttons (`0h`, `24h`, `48h`, `72h` default, `96h`) + custom numeric input (`0–168` hours).
  - Coverage status pill: *"Loaded from saved history"* / *"War window loaded"* / *"Load Armory Xanax"* button (and a link to `/armory` to load full faction history).
  - Prominent plain-English disclaimer box:
    > **Note:** This only counts Xanax taken from the **faction armory** (from {lookbackHours} hours before war start through war end). Personal Xanax is not tracked, and overdoses are not shown here—please check faction chat before drawing conclusions.
- **New Chart in `WarChartsSuite.tsx`:**
  - Placed right alongside Chart #4 (**Outside Hits & Xanax Energy Audit**):
  - **Armory Xanax vs. Attacks** — grouped horizontal bars per member (ranked by Armory Xanax taken, highest first) comparing **Expected Attacks from Armory Xan (`Xanax × 10`)** vs. **Actual Total Attacks**, with legend spacing (`paddingTop: 12`), no animation, dual-theme colors, and an expandable plain-English `<details>` table showing `Armory Xanax (Used / Pulled)`, `Total Attacks`, `War Wins + Verified Assists`, `Attacks per Xanax`, and status.
- **Toggleable Columns in `AttacksTable.tsx`:**
  - `Armory Xanax` (with hover/title detail: `"X used, Y pulled/given from armory"`) and `Attacks / Xan`.
  - Shown by default when Armory Tracking is ON & war armory data is loaded; hidden when OFF.
- **Exports (`csv-war-report.ts`, `excel-war-payout-export.ts`, `discord-dispatch.ts`):**
  - Append `Armory Xanax` and `Attacks / Xan` when Armory Tracking is ON and data is loaded; keep existing output unchanged when OFF.

### 4.3 Armory Page Integration (`/armory`)
- Adds a new **`History & Reconciliation`** tab alongside existing inventory/vault tabs in `ArmoryManagerApp.tsx` (implemented in a dedicated component `src/components/armory/ArmoryHistoryReconciliationSection.tsx`).
- **Persistence Gate:**
  - If **Save in browser** is OFF, **"Load All Historical Data"** is disabled and accompanied by a plain-English callout + 1-click **"Turn On Browser Saving"** button.
- **Historical Sync Controls (when Browser Saving is ON):**
  - Coverage summary strip: Saved entries count, Date range (`oldest` → `newest`), Sync status (`Not started` / `Paused` / `Complete`).
  - Clear upfront rate-limit notice before starting: *"Busy factions can have thousands of armory entries. Loading runs gently (~45 requests/min) to stay well within Torn's limit, saves after every page, and can be paused or resumed anytime."*
  - Primary action: **"Load All Historical Data"** → switches to **"Resume Historical Load"** if paused/partial → once complete, **"Check for New Entries"** runs fast incremental top-ups.
  - While running: live progress bar/counters (pages loaded, entries saved, oldest date reached, rate-limit cooldown countdown if triggered) + **Pause** and **Stop** buttons.
- **Views inside `History & Reconciliation`:**
  1. **Item Reconciliation Table:** Searchable, category-filterable, sortable table with sticky opaque first column showing `Item`, `Deposited`, `Used`, `Retrieved / Given`, `Loaned / Returned`, `Net Logged Change`, `Current Stock (Available / Loaned)`, `Implied Starting Stock`, and status badge. Includes CSV/Excel export (`excel-armory-export.ts`).
  2. **Member Resource Activity Table:** Pick any item (quick pills for `Xanax`, `All Items`, etc.) + timeframe (`All saved`, `Last 7d`, `Last 30d`, custom) to see per-member `Used`, `Retrieved / Given`, `Deposited`, `Loaned / Returned`.
  3. **Unclassified Entries Drawer:** Collapsible panel shown when `otherEvents.length > 0`, displaying the exact count and plain-text lines.

---

## 5. Error Handling & Edge Cases

| Scenario | Behavior |
|---|---|
| Armory Tracking OFF before login | Zero armory API calls; `/armory` shows disabled card; War Report hides/mutes armory views. |
| Browser saving OFF when clicking Load All Historical Data | Button disabled; inline plain-English prompt with 1-click button to turn browser saving ON. |
| API key lacks armory/news permission (`code 7`) | Show inline plain-English error + scoped key creation link; **never** wipe saved War Report key or loaded war data. |
| Torn rate limit (`code 5` / HTTP 429) | Shared limiter pauses all callers for `Retry-After` / backoff, steps down backfill pace, shows live countdown, preserves all already-saved pages. |
| Tab closed or paused mid-backfill | Every completed page (~100 entries) is already committed in IndexedDB with updated `oldestSyncedTs`; reopening `/armory` offers **"Resume Historical Load"**. |
| Payout cutoff active on War Report | Armory Xanax window caps `toTs` at `payoutCutoffTs` and displays the exact active UTC range. |
| Member took armory Xanax but made 0 attacks | Included in Armory Xanax vs. Attacks audit with `0` attacks and `0.0` attacks/Xanax so non-hitters are never invisible. |
| Unrecognized Torn armory news text | Stored as `action: 'other'` with safe plain-text `rawText`, counted and inspectable in the Unclassified Entries drawer. |
| User clicks "Clear all saved data" | Deletes IndexedDB (`armory_ledger_events`, `armory_ledger_meta`, and all existing stores) and clears `torn-pages:armory-ledger-config`. |

---

## 6. Testing & Verification Plan

1. **Unit Tests (Node test runner via `npm run verify`):**
   - `tests/armory-ledger/armory-ledger-config.test.ts` — default OFF, lookback clamping (`0–168`), persistence, cross-tab sync, clear.
   - `tests/armory-ledger/torn-rate-limiter.test.ts` — rolling 60s window, `foreground` vs `backfill` spacing & priority yielding, 429/error-5 cooldown step-down, abort handling.
   - `tests/armory-ledger/armory-news-parser.test.ts` — all Torn wording variants (`used`, `retrieved`, `gave` recipient attribution, `deposited`, `loaned`, `returned`, HTML XID extraction, bracketed fallback, unrecognized -> `other`, HTML stripping safety).
   - `tests/local-db.test.ts` — v1→v2 upgrade preserving all existing war caches/reports/presets/payouts, opt-in enforcement, dedup by `newsId`, transactional batch checkpointing, range queries, `clearAllLocalData`.
   - `tests/armory-ledger/torn-armory-news-client.test.ts` — war-window cache hit (0 calls) vs miss, resumable backfill pause/resume/complete, incremental sync overlap dedup, permission error (`code 7`) preservation.
   - `tests/armory-ledger/war-armory-audit.test.ts` — `-72h` & custom lookback, Option 1 (`used + retrieved/given`), 0-attack Xanax takers, payout cutoff cap, expected-attacks ratio & flags.
   - `tests/armory-ledger/armory-reconciliation.test.ts` — consumables, gear loans/returns not reducing owned stock, implied starting stock, partial-history vs reconciled vs needs-review badges, member breakdown, `otherEvents` disclosure.
2. **UI Component Tests:**
   - Pre-login toggle OFF blocks armory calls on both `/` and `/armory`; toggling ON reveals inline browser-saving option.
   - Persistence gate on `/armory` blocks historical backfill until browser saving is ON.
   - War Report renders Armory Xanax disclaimer, lookback controls, chart + accessible data table, and toggleable `AttacksTable` columns.
   - Armory page renders reconciliation table, member breakdown, and unclassified drawer.
3. **Full Verification Gates:**
   - `npm run verify` (`astro check` 0 errors/warnings, all unit/UI tests passing, `astro build` static build clean).
   - `impeccable detect --json` (0 findings across modified/new UI files).
   - Plain-English copy audit across all new UI strings and `src/lib/changelog.ts` release notes entry.
   - Live browser smoke test on an isolated preview port (e.g., `4337`) verifying both `torn-noir` and `torn-newsprint` themes, mobile responsiveness, zero console errors, and clean teardown.
