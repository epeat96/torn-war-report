# The Torn Pages — Design Specification

**Date:** 2026-12-20  
**Repository:** `epeat96/torn-war-report`  
**Brand:** **The Torn Pages** — Torn City Noir Newspaper / Underworld Broadsheet  
**Architecture:** 100% static client-only Astro (`output: 'static'`) + React 19 + Tailwind 4 + DaisyUI 5 + Recharts (`WarLedgerApp`) + pure unit-tested TypeScript modules in `src/lib/`. Zero backend, zero database servers, zero server-side API key handling, zero extra state/DB libraries.

---

## 1. Product Goals & Global Constraints

- **Universal Faction Tool:** Works for any Torn City faction with zero hardcoded faction IDs, faction names, or rank hierarchies.
- **Privacy-First, Client-Only:** All Torn API v2 requests go directly from the user's browser to `https://api.torn.com/v2/...` using `Authorization: ApiKey <key>` (never in URL query strings).
- **Zero-Write-by-Default Persistence:** Works 100% in-memory by default. IndexedDB caching and `localStorage` API key remembering are strictly separate, explicit opt-in toggles.
- **Verification Gate:** Every milestone must pass `npm run verify` (`astro check` + `npm test` + `astro build`).
- **Dual Noir Newspaper Identity:** Dark Noir Broadsheet (`torn-noir`) default + 1-click Aged Newsprint Light (`torn-newsprint`) toggle, both WCAG AA compliant.

---

## 2. Part 1 — Direct Torn API v2 Client, War Picker, Metrics & Editable Scoring

### 2.1 Direct Torn API v2 Browser Client (`src/lib/torn-client.ts`) — Epic #12 · Issue #1
- Base URL: `https://api.torn.com/v2`
- Request headers on every call:
  - `Authorization: ApiKey <key>`
  - `X-Http-Status-Codes: true`
  - `Accept: application/json`
- Never place the API key in URL query parameters.
- Endpoints:
  - `GET /v2/user?selections=basic,faction` — validates key, returns player ID/name and faction ID/name.
  - `GET /v2/faction/rankedwars?limit=20` — lists live (`end === 0`) and past ranked wars with opponent faction ID/name, score, start/end UTC timestamps, and winner.
  - `GET /v2/faction/{factionId}/members` — loads roster names and dynamic `position` strings (used for rank floors).
  - `GET /v2/faction/attacks?from=<from>&to=<to>&sort=ASC&limit=100` — paginated via existing cursor/window strategy (`src/lib/torn-pagination.ts`), flattened via `flattenAttackToDrizzle`.
  - `GET /v2/faction/revivesFull?from=<from>&to=<to>&sort=ASC&limit=1000` — 10x fewer calls than standard revives endpoint, flattened via `flattenReviveToDrizzle`.
- Pacing, Backoff & Cancellation:
  - Default request pacing: `650ms` between paginated requests (configurable for tests).
  - Automatic exponential backoff on HTTP `429` or Torn API error code `5` (Too many requests), respecting `Retry-After` if present, up to configurable retry cap.
  - Full `AbortSignal` support across both `fetch` and pacing/backoff delays.
  - Live progress callback (`onProgress({ phase, page, rowsFetched, message })`).
- Actionable Error Mapping (`TornApiError`):
  - Code `2` (Incorrect key): clear message prompting user to verify Limited Access API key.
  - Code `7` (Incorrect ID-entity relation / missing faction API access): clear message explaining faction API access permission is required.
  - Code `5` / HTTP `429`: rate limit guidance after retries exhausted.
  - Network / abort errors distinguished cleanly (`AbortError`).

### 2.2 War Picker & Incremental Refresh (`src/components/war/WarPickerPanel.tsx`) — Epic #12 · Issue #2
- Displays live (`end === 0`, stamped `LIVE`) and historical ranked wars with opponent name, war ID, score, winner/outcome, and start/end UTC timestamps.
- Selecting a war automatically passes `opposingFactionId`, `opposingFactionName`, `from`, `to` (or `now` for live wars), and `warId` into fetch and metrics calculation.
- Custom UTC date/time range picker reusing `src/lib/war-controls-state.ts` (including optional manual opposing faction ID override or auto-inference from `mod_war === 2`).
- Incremental refresh helpers:
  - When cached raw rows exist for a war, resume fetching from `max(from, maxTimestamp - 5)` and deduplicate rows by `id` (newer row wins so finalized flags overwrite live flags).
  - When a previously live war has ended (`end > 0` and cache was recorded while live), surface a 1-click **"Refresh final flags"** full re-fetch button to replace live-war `is_ranked_war: false` rows with Torn's finalized flags.

### 2.3 Live-War Classification & Pre-Window Chain Fix (`src/lib/warMetrics.ts`) — Epic #13 · Issue #3
- Verified Torn API v2 behavior: during an active ranked war, Torn sets `is_ranked_war: false` and `modifiers.war: 1` on non-winning war attacks (`Assist`, `Lost`, `Interrupted`, `Stalemate`, `Escape`) until after the war concludes.
- Classification fixes in `classifyOutgoingAttacks(attacks, ourFactionId, options?)`:
  - Accept optional `opposingFactionId?: number | null`. When omitted, infer `opposingFactionId` from outgoing attacks with `mod_war === 2` (or `is_ranked_war === true`).
  - Classify an outgoing attack as a **war attempt** (`category: 'inside'`) when:
    - `attack.is_ranked_war === true`, OR
    - `attack.mod_war === 2`, OR
    - `opposingFactionId != null && attack.defender_faction_id === opposingFactionId && !attack.is_raid` (excluding territory/raid wars).
  - **Pre-window chain group fix:** If a chain starts before the report `from` window, the first observed attack in the window has `chain > 1` (never seeing `chain === 1`). Start a new chain group whenever `chain > 0` and either `chain === 1` OR `currentGroup === 0` OR `chain <= prevChain` (reset/new chain).
  - **`chain: null` transition safety (Jan 1, 2027):** Treat `chain == null` cleanly as `0` (not part of a chain group) without throwing or breaking outside classification.

### 2.4 Verified vs. Interrupted War Assists (`src/lib/warMetrics.ts`, `AttacksTable.tsx`) — Epic #13 · Issue #4
- Extend `RawAttack` with optional `ended?: number | null`, `is_interrupted?: boolean | null`, `is_raid?: boolean | null`.
- Split outgoing war attempts per member into four non-overlapping buckets (while preserving `inside` as total outgoing war attempts and `lostWarAttacks` for backward compatibility):
  - `warWins`: outgoing war attempts with winning results (not `Assist`, `Lost`, `Interrupted`, `Stalemate`, `Escape`, and `!is_interrupted`).
  - `verifiedAssists`: outgoing war attempts with `result === 'Assist'`, `!is_interrupted`, AND matched in-memory to a teammate's (`attacker_faction_id === ourFactionId && attacker_id !== assist.attacker_id`) winning war hit on the same `defender_id` with `(mod_group ?? 1) > 1` where `|hitTimestamp - assistTimestamp| <= 10` seconds (comparing `ended ?? started`).
  - `unverifiedAssists`: outgoing war attempts with `result === 'Assist'` that are either `is_interrupted === true` or do not match a qualifying teammate group-hit win within ±10s.
  - `warLosses`: outgoing war attempts with non-winning, non-assist results (`Lost`, `Interrupted`, `Stalemate`, `Escape`, or `is_interrupted === true`).
- `AttacksTable.tsx` displays separate columns for **War Wins**, **Verified Assists**, **Unverified Assists**, and **War Losses** with clear header tooltips explaining how verified vs. interrupted/unmatched assists are determined.

### 2.5 Parameterized `ScoringConfig` (`src/lib/warConfig.ts`, `ScoringRulesPanel.tsx`) — Epic #13 · Issue #5
- Replace Rosharan-specific hardcoded weights and rank names with a plain JSON-serializable `ScoringConfig`:
  ```ts
  export interface ScoringWeights {
    warWin: number;          // default 1
    verifiedAssist: number;  // default 1
    unverifiedAssist: number;// default 0
    warLoss: number;         // default 0
    validOutside: number;    // default 1
    defensiveRevive: number; // default 1 (Friendly Revives)
    offensiveRevive: number; // default 3 (Enemy Revives)
    defensiveHosp: number;   // default 1
  }

  export interface ShareTierRule {
    label: string;
    multiplier: number;
    minDeviation: number; // fraction e.g. 0.75 = +75%, -Infinity for zero tier
  }

  export interface ScoringConfig {
    version: 1;
    weights: ScoringWeights;
    tiers: ShareTierRule[];
    maxMultiplier: number; // default 2.0
    rankFloors: Record<string, number>; // initialized dynamically from faction roster positions, default 0
  }
  ```
- `DEFAULT_SCORING_CONFIG` uses the approved defaults: War Wins = `1`, Verified War Assists = `1`, Unverified Assists = `0`, War Losses = `0`, Valid Outside = `1`, Friendly Revives = `1`, Enemy Revives = `3`, Def. Hosps = `1`, empty `rankFloors: {}`.
- `createDefaultScoringConfig(rosterPositions?: string[])` initializes every unique roster position with floor `0`.
- `buildWarMetrics`, `computeValidScore`, `computeShareTier`, `computeEffectiveShares`, and `chart-score-contributions.ts` accept optional `config: ScoringConfig` (defaulting cleanly to `DEFAULT_SCORING_CONFIG`).
- Inline `ScoringRulesPanel.tsx` lets officers edit weights, tiers, and dynamic rank floors and immediately recalculates scores, shares, charts, and payouts without re-fetching Torn API.

---

## 3. Part 2 — Opt-In Storage, Privacy, Local Payouts, Exports & Noir Broadsheet Theme

### 3.1 Opt-In IndexedDB Cache & Privacy Controls (`src/lib/local-db.ts`, `src/lib/api-key-storage.ts`, `src/lib/report-snapshot.ts`) — Epic #14 · Issues #6 & #7
- **IndexedDB (`src/lib/local-db.ts`):**
  - Database name: `the-torn-pages-db`, version `1`, zero external dependencies.
  - Four object stores:
    1. `war_cache` (key: `${factionId}:${warId}`): `{ key, factionId, warId, opposingFactionId, opposingFactionName, from, to, warEnded, attacks, revives, lastAttackTs, lastReviveTs, updatedAt }`.
    2. `reports` (key: `reportId`): saved war report snapshots.
    3. `scoring_presets` (key: `factionId`): saved `ScoringConfig` per faction.
    4. `payout_state` (key: `${factionId}:${warId}`): saved financial fields, member overrides/bonuses, and local `paidByMemberId` map.
  - **Consent gating:** No IndexedDB database is opened or written until `isStorageOptedIn()` is explicitly `true`. When the user enables opt-in storage, call `navigator.storage?.persist?.()` best-effort. When disabled or unavailable, all reads return `null`/`[]` and writes are no-ops (in-memory only).
  - **One-click Clear All Local Data:** Deletes `the-torn-pages-db`, clears storage consent & theme/key preferences, and resets in-memory state.
- **API Key Privacy (`src/lib/api-key-storage.ts`):**
  - Default mode: **Memory + `sessionStorage`** (auto-cleared on tab close). Never written to IndexedDB.
  - Separate opt-in checkbox (*"Remember API key on this device"*) stores key in `localStorage` with a visible shared-device warning.
  - Instant `forgetApiKey()` clears memory, `sessionStorage`, and `localStorage` immediately.
- **Portable JSON Snapshots (`src/lib/report-snapshot.ts`):**
  - Versioned `WarReportSnapshot` (`version: 1`, `exportedAt`, `report`, `scoringConfig`, optional `payoutState`).
  - Export explicitly omits any API key fields; import validates structure and rejects malformed JSON cleanly with user-friendly messages.
  - Imported snapshots load directly into the full viewer even with no API key connected.

### 3.2 Local Payout Calculator, Discord Dispatch & CSV Export — Epic #15 · Issues #8 & #9
- **Generic Client-Only Payout Calculator (`src/lib/payout-calculation.ts`, `PayoutFinancialFields.tsx`, `PayoutFinancialBreakdown.tsx`, `LocalPayoutSection.tsx`):**
  - Removes all Rosharan/RA hardcoding (`factionId === 55523`, hardcoded `"RA cut"`).
  - Replaces `raBasisPoints` with generic optional custom cut: `customCutBasisPoints` (0–10000, default `0`) and `customCutLabel` (default `"Custom / Alliance cut"`).
  - Financial controls: **Cache Sales ($)**, **War Costs ($)**, **Faction Cut (%)** with selectable base (`'after-expenses'` default or `'gross'`), and optional **Custom Cut (%)** with editable label.
  - Preserves exact `BigInt` whole-dollar share math (`allocateSharePool`), per-member include toggle, base amount overrides, bonuses, rounding remainder display, and live recalculation on scoring edits.
  - Local **Paid** checkboxes per member (persisted to IndexedDB only when storage opt-in is enabled), 1-click **Copy amount**, and quick Torn send-money/profile link (`https://www.torn.com/profiles.php?XID=<id>`).
- **Discord Dispatch (`src/lib/discord-dispatch.ts`):**
  - Generates clean Markdown + monospace code-block war summary: headline (faction vs. opponent, war ID, UTC window, Live/Final stamp), KPI totals, and aligned roster table with **War Wins, Verified Assists, Unverified Assists, War Losses, Valid Outside, Def. Hosps, Friendly/Enemy Revives, and Shares**.
  - Respects Discord's 2,000-character message limit by splitting into numbered copyable chunks (`messages: string[]`) when rosters exceed 2,000 characters.
- **CSV Export (`src/lib/csv-war-report.ts`, `src/lib/csv-export.ts`):**
  - Updates attacks CSV columns to include **War Wins**, **Verified Assists**, **Unverified Assists**, and **War Losses** alongside existing metrics and shares.
  - Preserves existing formula-injection escaping (`=`, `+`, `-`, `@`, `\t`, `\r`) and UTF-8 BOM.

### 3.3 "The Torn Pages" Dual Noir Newspaper Theme, Broadsheet Layout & Deploy — Epic #16 · Issues #10 & #11
- **Dual DaisyUI 5 Themes (`src/styles/global.css`, `src/lib/chart-theme.ts`, `src/lib/theme-preference.ts`, `src/layouts/BaseLayout.astro`):**
  - **`torn-noir` (Dark Noir Broadsheet, default):**
    - Canvas (`base-200`): `#0E0E10` | Panel (`base-100`): `#17171B` | Raised (`base-300`): `#222228`
    - Body ink (`base-content`): `#EFECE4` | Muted ink: `#A8A399` | Rules/separators: `#3A3A42`
    - Primary brass: `#C9A45C` (`primary-content`: `#0E0E10`) | Crimson dispatch stamp (`error`/`accent`): `#E0524D` (`#0E0E10`) | Secondary steel-teal: `#6EB5B8` | Success: `#5EB37A` | Warning: `#E5A93B`
  - **`torn-newsprint` (Aged Newsprint Light):**
    - Canvas (`base-200`): `#F4EFE6` | Panel (`base-100`): `#FAF6EE` | Raised (`base-300`): `#EAE2D3`
    - Body ink (`base-content`): `#141311` | Muted ink: `#575148` | Rules/separators: `#C8BFA8`
    - Primary ink-brass: `#8C6214` (`primary-content`: `#FAF6EE`) | Crimson rubber stamp: `#A61C1C` (`#FAF6EE`) | Secondary slate-teal: `#21666B` | Success: `#236B3E` | Warning: `#9C5E08`
  - **Typography:** Broadsheet display serif (`Playfair Display`, Georgia, serif) for masthead & section headlines; clean system UI sans for labels; monospace (`IBM Plex Mono`, ui-monospace) with `font-variant-numeric: tabular-nums` for ledger figures, timestamps, and dollar totals.
  - **Live Re-Theming:** 1-click masthead toggle flips `document.documentElement.dataset.theme` between `torn-noir` and `torn-newsprint`; Recharts consumes semantic `--theme-chart-*` CSS variables dynamically.
- **Broadsheet Workspace (`src/components/war/WarLedgerApp.tsx`, `src/pages/index.astro`):**
  - Double-rule newspaper masthead (**"THE TORN PAGES"**), dateline bar (faction name, UTC date, `[LIVE]` / `[FINAL]` stamp), connection pill, theme toggle, and Privacy/Storage settings drawer.
  - Responsive desktop broadsheet & mobile-friendly flow:
    1. **Wire Desk** (API Key Connect + Offline JSON Import + War Picker + Cancellable Fetch Progress)
    2. **Front-Page Summary** (KPI tiles + Accolades + Discord/CSV/JSON export toolbar)
    3. **Sticky Section Nav** (Charts · Attacks & Assists · Revives · Scoring Rules · Local Payouts)
- **Automated Static Deploy (`.github/workflows/deploy.yml`):**
  - Triggers on push to `main` (and `workflow_dispatch`).
  - Runs `npm ci`, `npm run verify` with `BASE_PATH: /${{ github.event.repository.name }}` (or configurable repo variable), and deploys `dist/` via `actions/upload-pages-artifact` + `actions/deploy-pages`.

---

## 4. Module Ownership & Parallel Execution Waves

| Wave | Worktree | Epic / Issues | Owned Files (Strictly Disjoint) |
| --- | --- | --- | --- |
| Wave 1 | `wt-api-picker` | Epic #12 (#1, #2) | `src/lib/torn-client.ts`, `src/components/war/WarPickerPanel.tsx`, `tests/torn-client.test.ts`, `tests/war-picker.test.ts` |
| Wave 1 | `wt-metrics-scoring` | Epic #13 (#3, #4, #5) | `src/lib/warConfig.ts`, `src/lib/warMetrics.ts`, `src/lib/chart-score-contributions.ts`, `src/components/war/types.ts`, `src/components/war/AttacksTable.tsx`, `src/components/war/ScoringRulesPanel.tsx`, `tests/war-metrics.test.ts`, `tests/exports-charts/score-contributions.test.ts` |
| Wave 1 | `wt-storage-privacy` | Epic #14 (#6, #7) | `src/lib/local-db.ts`, `src/lib/api-key-storage.ts`, `src/lib/report-snapshot.ts`, `src/components/war/PrivacyStorageControls.tsx`, `tests/local-db.test.ts`, `tests/api-key-storage.test.ts`, `tests/report-snapshot.test.ts` |
| Wave 1 | `wt-theme-noir` | Epic #16 (#10) | `src/styles/global.css`, `src/styles/app-shell.css`, `src/lib/chart-theme.ts`, `src/lib/theme-preference.ts`, `src/layouts/BaseLayout.astro`, `tests/theme.test.ts` |
| Wave 2 | `wt-payouts` | Epic #15 (#8) | `src/lib/payout-calculation.ts`, `src/lib/payout-financial-plan.ts`, `src/components/war/PayoutFinancialFields.tsx`, `src/components/war/PayoutFinancialBreakdown.tsx`, `src/components/war/LocalPayoutSection.tsx`, `tests/payout-financial/*` |
| Wave 2 | `wt-exports` | Epic #15 (#9) | `src/lib/discord-dispatch.ts`, `src/lib/csv-war-report.ts`, `tests/exports-charts/csv.test.ts`, `tests/exports-charts/discord-dispatch.test.ts` |
| Wave 3 | `wt-war-ledger-deploy` | Epic #16 (#11) | `src/components/war/WarLedgerApp.tsx`, `src/pages/index.astro`, `.github/workflows/deploy.yml`, integration verification |
