# The Torn Pages Implementation Plan

> **For agentic workers:** Execute via parallel Orca worktree workers per wave, keeping strict file ownership boundaries and running `npm run verify` before committing each worktree branch. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver v1 of **The Torn Pages** — a 100% static, client-only Torn Ranked War reporting, live assist verification, editable scoring, opt-in browser storage, local payout calculator, Discord/CSV/JSON export, and dual Noir/Newsprint broadsheet web app.

**Architecture:** Single-page static Astro shell (`output: 'static'`) hosting a modular React 19 `WarLedgerApp` backed by pure, unit-tested TypeScript modules in `src/lib/`. Work is organized into 3 conflict-free parallel Orca worktree waves aligned to GitHub Epics #12–#16 and Issues #1–#11.

**Tech Stack:** Astro 7, React 19, TypeScript 6, Tailwind CSS 4, DaisyUI 5, Recharts 3, Node built-in test runner (`node:test` via `tsx`).

**Spec:** `docs/superpowers/specs/2026-12-20-the-torn-pages-design.md`

## Global Constraints

- 100% static client-only (`output: 'static'`); zero server routes, zero databases, zero third-party proxies, zero extra npm dependencies.
- Never place Torn API keys in URL query parameters; always send `Authorization: ApiKey <key>` and `X-Http-Status-Codes: true`.
- Zero writes to IndexedDB or `localStorage` without explicit user opt-in; app works 100% in-memory by default.
- Zero hardcoded faction IDs, faction names, or Rosharan-specific rank names or cuts.
- Every worktree branch must pass `npm run verify` (`astro check && npm test && npm run build`) cleanly before settling.

## Review Focus

- **Live-war non-winning attacks (`is_ranked_war: false`, `mod_war: 1`):** Must still classify as war attempts (`inside`) when `defender_faction_id === opposingFactionId` and `!is_raid`, and split into `warWins`, `verifiedAssists`, `unverifiedAssists`, and `warLosses`.
- **Pre-window chain continuation & `chain: null`:** First observed hit in window with `chain > 1` must start a chain group so reaching a war bonus hit credits earlier outside chain hits; `chain: null` must never crash or award false chain credit.
- **API key isolation:** JSON snapshot exports and IndexedDB stores must never include API keys; forgetting a key must wipe memory, `sessionStorage`, and `localStorage`.
- **Discord 2,000-char limit & CSV formula injection:** Large 100-member rosters must split cleanly under 2,000 chars per Discord message; member/faction names starting with `=`, `+`, `-`, `@` must stay sanitized in CSV output.
- **WCAG AA contrast & chart re-theming:** Both `torn-noir` and `torn-newsprint` must maintain readable contrast for panels, tables, stamps, and Recharts tooltips/axes without page reload.

---

## Wave 1 — Parallel Core Modules (4 Disjoint Orca Worktrees)

### Task 1 (`wt-api-picker`): Direct Torn API v2 Client & War Picker (Epic #12 · Issues #1, #2)

**Files:**
- Create: `src/lib/torn-client.ts`
- Create: `src/components/war/WarPickerPanel.tsx`
- Create: `tests/torn-client.test.ts`
- Create: `tests/war-picker.test.ts`

**Interfaces:**
- Consumes: `flattenAttackToDrizzle`, `flattenReviveToDrizzle` (`src/lib/import-mappers.ts`), `buildTornPaginationStep` (`src/lib/torn-pagination.ts`), `war-controls-state.ts` (`src/lib/war-controls-state.ts`), `RawAttack`, `RawRevive` (`src/lib/warMetrics.ts`).
- Produces:
  - `TornApiError` (with `code?: number`, `status?: number`, `kind: 'invalid_key' | 'no_faction_access' | 'rate_limited' | 'network' | 'aborted' | 'api_error'`)
  - `TornUserSession`: `{ userId: number; userName: string; factionId: number; factionName: string }`
  - `RankedWarSummary`: `{ warId: number; start: number; end: number; isLive: boolean; target: number; winnerId: number | null; ourFactionId: number; ourFactionName: string; ourScore: number; opposingFactionId: number; opposingFactionName: string; opposingScore: number }`
  - `FactionRosterMember`: `{ id: number; name: string; position: string; level?: number }`
  - `FetchProgress`: `{ phase: 'attacks' | 'revives'; page: number; rowsFetched: number; message: string }`
  - `validateApiKey(apiKey, opts?)`, `fetchRankedWars(apiKey, ourFactionId, opts?)`, `fetchFactionMembers(apiKey, factionId, opts?)`, `fetchFactionAttacks(apiKey, params, opts?)`, `fetchFactionRevivesFull(apiKey, params, opts?)`
  - `computeIncrementalFrom(windowFrom, cachedMaxTs)`, `mergeById<T extends { id: number }>(existing, incoming)`
  - `WarPickerPanel` React component accepting `wars`, `selectedWarId`, `onSelectWar`, `onFetchCustomRange`, `onIncrementalRefresh`, `onRefreshFinalFlags`, `cachedWarIds`, `needsFinalRefreshWarIds`, `isFetching`, `progress`, `onCancelFetch`.

- [ ] **Step 1:** Write failing unit tests in `tests/torn-client.test.ts` covering header auth (no key in URL), `validateApiKey`, `fetchRankedWars`, `fetchFactionMembers`, paginated `fetchFactionAttacks` + `fetchFactionRevivesFull`, 650ms pacing, 429/code-5 backoff, `AbortSignal` cancellation, code 2 & code 7 error mapping, `computeIncrementalFrom`, and `mergeById`.
- [ ] **Step 2:** Implement `src/lib/torn-client.ts` and verify `tests/torn-client.test.ts` passes.
- [ ] **Step 3:** Write `tests/war-picker.test.ts` and implement `src/components/war/WarPickerPanel.tsx` supporting live/past ranked wars, custom UTC range via `war-controls-state.ts`, incremental refresh, and "Refresh final flags" trigger.
- [ ] **Step 4:** Run `npm run verify` and commit on worktree branch.

---

### Task 2 (`wt-metrics-scoring`): War Metrics, Assist Verification & Editable Scoring (Epic #13 · Issues #3, #4, #5)

**Files:**
- Modify: `src/lib/warConfig.ts`
- Modify: `src/lib/warMetrics.ts`
- Modify: `src/lib/chart-score-contributions.ts`
- Modify: `src/components/war/types.ts`
- Modify: `src/components/war/AttacksTable.tsx`
- Create: `src/components/war/ScoringRulesPanel.tsx`
- Modify: `tests/war-metrics.test.ts`
- Modify: `tests/exports-charts/score-contributions.test.ts`

**Interfaces:**
- Produces:
  - `ScoringWeights`, `ShareTierRule`, `ScoringConfig`, `DEFAULT_SCORING_CONFIG`, `createDefaultScoringConfig(rosterPositions?: string[])`, `normalizeScoringConfig(partial)` in `src/lib/warConfig.ts` (preserving `WAR_CONFIG` compatibility).
  - Updated `RawAttack` (`ended?`, `is_interrupted?`, `is_raid?`) and `MemberAttackMetrics` (`warWins`, `verifiedAssists`, `unverifiedAssists`, `warLosses`, preserving `inside` and `lostWarAttacks`) in both `src/lib/warMetrics.ts` and `src/components/war/types.ts`.
  - Updated `classifyOutgoingAttacks(attacks, ourFactionId, options?: { opposingFactionId?: number | null })`.
  - Updated `computeValidScore(metrics, config?)`, `computeShareTier(deviation, config?)`, `computeEffectiveShares(tierMultiplier, rank, config?)`.
  - Updated `buildWarMetrics(allAttacks, allRevives, ourFactionId, memberRoles, memberNames?, options?: { opposingFactionId?: number | null; opposingFactionName?: string; ourFactionName?: string; scoringConfig?: ScoringConfig })`.
  - `ScoringRulesPanel` React component accepting `config`, `rosterPositions`, `onChange`, `onReset`.

- [ ] **Step 1:** Add failing tests in `tests/war-metrics.test.ts` for live-war non-winning attacks (`is_ranked_war: false`, `mod_war: 1` against `opposingFactionId`), raid exclusion (`is_raid: true`), pre-window chains (`chain > 1` on first hit), `chain: null` safety, verified vs. interrupted vs. unmatched assists (±10s window + teammate winning `mod_group > 1` on same `defender_id`), and custom `ScoringConfig` weights/tiers/dynamic rank floors.
- [ ] **Step 2:** Implement `ScoringConfig` in `src/lib/warConfig.ts` and live-war/assist/scoring updates in `src/lib/warMetrics.ts`, `src/lib/chart-score-contributions.ts`, and `src/components/war/types.ts`.
- [ ] **Step 3:** Update `src/components/war/AttacksTable.tsx` with separate **War Wins**, **Verified Assists**, **Unverified Assists**, and **War Losses** columns + tooltips, and build `src/components/war/ScoringRulesPanel.tsx`.
- [ ] **Step 4:** Run `npm run verify` (including `tests/table-accessibility/tables.test.ts` and `tests/exports-charts/score-contributions.test.ts`) and commit.

---

### Task 3 (`wt-storage-privacy`): Opt-In IndexedDB Cache, API Key Privacy & JSON Backup/Restore (Epic #14 · Issues #6, #7)

**Files:**
- Create: `src/lib/local-db.ts`
- Create: `src/lib/api-key-storage.ts`
- Create: `src/lib/report-snapshot.ts`
- Create: `src/components/war/PrivacyStorageControls.tsx`
- Create: `tests/local-db.test.ts`
- Create: `tests/api-key-storage.test.ts`
- Create: `tests/report-snapshot.test.ts`

**Interfaces:**
- Produces:
  - `src/lib/local-db.ts`: `CachedWarData`, `SavedReportRecord`, `SavedPayoutState`, `createLocalDb(options?)`, `getStorageConsent()`, `setStorageConsent(enabled)` (best-effort `navigator.storage?.persist?.()`), `getWarCache(key)`, `putWarCache(record)`, `listWarCache(factionId?)`, `getSavedReport(id)`, `putSavedReport(record)`, `listSavedReports()`, `getScoringPreset(factionId)`, `putScoringPreset(factionId, config)`, `getPayoutState(key)`, `putPayoutState(record)`, `clearAllLocalData()`.
  - `src/lib/api-key-storage.ts`: `ApiKeyPersistenceMode` (`'session' | 'device'`), `loadStoredApiKey(storage?)`, `saveApiKey(key, rememberOnDevice, storage?)`, `forgetApiKey(storage?)`.
  - `src/lib/report-snapshot.ts`: `WarReportSnapshot`, `serializeReportSnapshot(input)`, `parseReportSnapshot(jsonText)`, `createSnapshotDownload(snapshot, filenameHint?)`.
  - `PrivacyStorageControls` React component for opt-in browser storage toggle, remember-key toggle with shared-device warning, Clear All Local Data, and Export/Import JSON snapshot actions.

- [ ] **Step 1:** Write failing unit tests in `tests/local-db.test.ts`, `tests/api-key-storage.test.ts`, and `tests/report-snapshot.test.ts` (including zero-write when consent is false, clear-all wiping stores/flags, session vs localStorage key isolation, and API-key stripping/rejection in JSON snapshots).
- [ ] **Step 2:** Implement `src/lib/local-db.ts`, `src/lib/api-key-storage.ts`, `src/lib/report-snapshot.ts`, and `src/components/war/PrivacyStorageControls.tsx`.
- [ ] **Step 3:** Run `npm run verify` and commit.

---

### Task 4 (`wt-theme-noir`): Dual Noir Newspaper Theme, Typography & Base Layout (Epic #16 · Issue #10)

**Files:**
- Modify: `src/styles/global.css`
- Modify: `src/styles/app-shell.css`
- Modify: `src/lib/chart-theme.ts`
- Create: `src/lib/theme-preference.ts`
- Modify: `src/layouts/BaseLayout.astro`
- Create: `tests/theme.test.ts`

**Interfaces:**
- Produces:
  - DaisyUI themes `torn-noir` (default dark) and `torn-newsprint` (light) in `src/styles/global.css` with broadsheet hairline/double-rule utility classes (`.broadsheet-masthead`, `.broadsheet-rule`, `.dispatch-stamp`, `.ledger-num`).
  - `src/lib/theme-preference.ts`: `BroadsheetTheme` (`'torn-noir' | 'torn-newsprint'`), `DEFAULT_THEME`, `resolveInitialTheme(storage?)`, `applyTheme(theme, doc?)`, `toggleTheme(current)`.
  - Updated `src/lib/chart-theme.ts` consuming semantic CSS variables cleanly across both themes.
  - Updated `src/layouts/BaseLayout.astro` with `data-theme="torn-noir"`, **"The Torn Pages"** masthead chrome, and clean no-flash theme hydration script.

- [ ] **Step 1:** Write `tests/theme.test.ts` checking theme resolution, toggling, contrast ratios (WCAG AA >= 4.5:1 for primary body/muted/button/stamp color pairs in both `torn-noir` and `torn-newsprint`), and absence of Rosharan-only theme naming.
- [ ] **Step 2:** Implement `src/lib/theme-preference.ts`, update `src/styles/global.css`, `src/styles/app-shell.css`, `src/lib/chart-theme.ts`, and `src/layouts/BaseLayout.astro`.
- [ ] **Step 3:** Run `npm run verify` and commit.

---

## Wave 2 — Parallel Payouts & Exports (2 Disjoint Orca Worktrees, After Wave 1 Merge)

### Task 5 (`wt-payouts`): Generic Client-Only Local Payout Calculator (Epic #15 · Issue #8)

**Files:**
- Modify: `src/lib/payout-calculation.ts`
- Modify: `src/lib/payout-financial-plan.ts`
- Modify: `src/components/war/PayoutFinancialFields.tsx`
- Modify: `src/components/war/PayoutFinancialBreakdown.tsx`
- Create: `src/components/war/LocalPayoutSection.tsx`
- Modify: `tests/payout-financial/*.test.ts*`

**Interfaces:**
- Removes `factionId === 55523` and hardcoded `"RA cut"`.
- Replaces `raBasisPoints` with generic `customCutBasisPoints` (0–10000, default `0`) and `customCutLabel` (default `'Custom cut'`), plus selectable `preferredFactionBase: 'after-expenses' | 'gross'`.
- `LocalPayoutSection` accepts `factionId`, `roster`, `initialState?`, `onStateChange?`, `storageOptedIn`, providing financial inputs, breakdown, per-member toggles/overrides/bonuses, local Paid checkboxes, 1-click Copy amount, and Torn quick link.

- [ ] **Step 1:** Update tests in `tests/payout-financial/` for generic custom cut & zero hardcoded faction IDs; run to see failures.
- [ ] **Step 2:** Update `payout-calculation.ts`, `payout-financial-plan.ts`, `PayoutFinancialFields.tsx`, `PayoutFinancialBreakdown.tsx`, and create `LocalPayoutSection.tsx`.
- [ ] **Step 3:** Run `npm run verify` and commit.

---

### Task 6 (`wt-exports`): Discord Dispatch & Updated CSV Export (Epic #15 · Issue #9)

**Files:**
- Create: `src/lib/discord-dispatch.ts`
- Modify: `src/lib/csv-war-report.ts`
- Modify: `tests/exports-charts/csv.test.ts`
- Create: `tests/exports-charts/discord-dispatch.test.ts`

**Interfaces:**
- `buildDiscordDispatch(report, options?: { title?: string; isLive?: boolean; from?: number; to?: number; warId?: number | null; maxChunkLength?: number }): { fullText: string; chunks: string[] }`
- Updated `buildWarCsvExport` including **War Wins**, **Verified Assists**, **Unverified Assists**, and **War Losses** columns with formula-injection protection preserved.

- [ ] **Step 1:** Write failing tests in `tests/exports-charts/discord-dispatch.test.ts` (including 100-member chunking under 2,000 chars) and update `tests/exports-charts/csv.test.ts` for the new columns.
- [ ] **Step 2:** Implement `src/lib/discord-dispatch.ts` and update `src/lib/csv-war-report.ts`.
- [ ] **Step 3:** Run `npm run verify` and commit.

---

## Wave 3 — Full War Ledger Broadsheet Wiring & GitHub Pages Deploy (After Wave 2 Merge)

### Task 7 (`wt-war-ledger-deploy`): `WarLedgerApp` Integration, Responsive Polish & Deploy Workflow (Epic #16 · Issue #11)

**Files:**
- Create: `src/components/war/WarLedgerApp.tsx`
- Modify: `src/pages/index.astro`
- Create: `.github/workflows/deploy.yml`
- Create: `tests/war-ui/war-ledger-app.test.tsx`

**Interfaces:**
- Wires all Wave 1 & Wave 2 modules into `WarLedgerApp` (`client:load` in `src/pages/index.astro`):
  - Masthead edition metadata + live/final stamp + theme toggle + connection pill + Privacy/Storage drawer
  - Connect (API key + offline JSON import) -> War Picker -> Summary KPIs & Accolades -> Export bar (Discord Dispatch, CSV, JSON) -> Charts -> Attacks & Assists Table -> Revives Table -> Inline Scoring Rules Editor -> Local Payouts
- Adds `.github/workflows/deploy.yml` running `npm ci`, `npm run verify` with `BASE_PATH`, and deploying `dist/` to GitHub Pages.

- [ ] **Step 1:** Build `WarLedgerApp.tsx`, wire `src/pages/index.astro`, and add `.github/workflows/deploy.yml`.
- [ ] **Step 2:** Add smoke/render tests in `tests/war-ui/war-ledger-app.test.tsx`.
- [ ] **Step 3:** Run `npm run verify`, inspect rendered UI in both `torn-noir` and `torn-newsprint` themes (desktop + mobile), and commit.
