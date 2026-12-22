import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from 'react';
import { AccoladeMark, Icon } from '../ui/Icon';
import { assignAccolades, type MemberAccoladeData } from '../../lib/accolades';
import {
  clearLoggedInSession,
  forgetApiKey,
  loadLoggedInSession,
  loadStoredApiKey,
  saveApiKey,
  saveLoggedInSession,
  subscribeApiKeyChange,
  type ApiKeyPersistenceMode,
  type StoredApiKeyResult,
} from '../../lib/api-key-storage';
import { downloadCsv } from '../../lib/csv-export';
import { buildWarCsvExport } from '../../lib/csv-war-report';
import { buildDiscordDispatch } from '../../lib/discord-dispatch';
import { pushToast } from '../../lib/toast-store';
import {
  buildWarCacheKey,
  createLocalDb,
  type CachedWarData,
  type LocalDb,
  type SavedPayoutState,
  type SavedReportRecord,
  type StorageLike,
  type StoredScoringConfig,
} from '../../lib/local-db';
import type { PayoutRosterMember } from '../../lib/payout-calculation';
import { ourFactionLabel, opponentFactionLabel } from '../../lib/report-faction';
import {
  createSnapshotBlob,
  parseReportSnapshot,
  triggerSnapshotDownload,
  type SnapshotPayoutState,
  type WarReportSnapshot,
} from '../../lib/report-snapshot';
import {
  buildOutsideHitFilter,
  classifyChainsForWar,
  createDefaultIncludedContributions,
  createDefaultOutsideHitSelection,
  formatPayoutCutoffTct,
  type IncludedContributionsConfig,
  type OutsideHitSelectionConfig,
} from '../../lib/chain-selection';
import {
  decodeShareSnapshotPayload,
  extractSharePayloadFromHash,
  type ShareablePayoutSnapshot,
} from '../../lib/share-snapshot';
import { loadWhereItAllStartedMovie } from '../../lib/easter-egg-where-it-all-started';
import {
  decodeWarMovieDataPayload,
  extractMovieDataFromHash,
  type DecodedSharedWarMovie,
} from '../../lib/war-movie-share';
import { createDiamond24kMockWarMovieInput } from '../../lib/war-movie-timeline';
import { createSampleWarReportData } from '../../lib/sample-demo-data';
import { tableControlFocus } from '../../lib/table-accessibility-controls';
import { isMissingPermissionError } from '../../lib/torn-api-helper';
import type { ArmoryLedgerEvent } from '../../lib/armory-news-parser';
import { fetchWarArmoryWindow } from '../../lib/torn-armory-news-client';
import { useArmoryLedgerConfig } from '../../lib/use-armory-ledger-config';
import {
  attachArmoryXanaxToMembers,
  buildWarArmoryXanaxAudit,
  resolveWarArmoryAuditRange,
  type WarArmoryXanaxAudit,
} from '../../lib/war-armory-audit';
import {
  computeIncrementalFrom,
  fetchFactionAttacks,
  fetchFactionChains,
  fetchFactionMembers,
  fetchFactionRevivesFull,
  fetchRankedWarReport,
  fetchRankedWars,
  loadChainsProgressively,
  mergeById,
  TornApiError,
  validateApiKey,
  type FactionChainSummary,
  type FactionRosterMember,
  type FetchProgress,
  type ProgressiveChainLoadState,
  type RankedWarSummary,
  type TornUserSession,
} from '../../lib/torn-client';
import { formatWarControlsUTC } from '../../lib/war-controls-state';
import {
  createDefaultScoringConfig,
  DEFAULT_SCORING_CONFIG,
  normalizeScoringConfig,
  type PartialScoringConfig,
  type ScoringConfig,
} from '../../lib/warConfig';
import {
  buildWarMetrics,
  type RawAttack,
  type RawRevive,
  type WarMetricsResult,
} from '../../lib/warMetrics';
import { ApiKeyConnectForm } from './ApiKeyConnectForm';
import AttacksTable from './AttacksTable';
import { ChainPickerPanel } from './ChainPickerPanel';
import { IncludedContributionsPanel } from './IncludedContributionsPanel';
import {
  LocalPayoutSection,
  normalizeLocalPayoutState,
  type LocalPayoutInitialState,
  type LocalPayoutState,
} from './LocalPayoutSection';
import {
  OverviewExecutiveSummary,
  type RankedWarScoreSummary,
} from './OverviewExecutiveSummary';
import { PrivacyStorageControls } from './PrivacyStorageControls';
import { ReportCharts } from './ReportCharts';
import {
  DEFAULT_WAR_REPORT_TAB,
  WAR_REPORT_TABS,
  getWarReportPanelElementId,
  getWarReportTabElementId,
  parseWarReportTabHash,
  resolveNextWarReportTab,
  syncWarReportTabHash,
  type WarReportTabId,
} from './report-navigation';
import { RevivesTable } from './RevivesTable';
import { ScoringRulesPanel } from './ScoringRulesPanel';
import { SharedSnapshotView } from './SharedSnapshotView';
import type { MemberAttackMetrics, ReportData } from './types';
import { WarMoviePlayer } from './WarMoviePlayer';
import { WarPickerPanel, type CustomWarRangeSelection } from './WarPickerPanel';

// ── Public Data Contracts & Pure Helpers ────────────────────────────────────

export interface RawWarDataset {
  attacks: RawAttack[];
  revives: RawRevive[];
  ourFactionId: number;
  ourFactionName?: string;
  opposingFactionId?: number | null;
  opposingFactionName?: string;
  memberRoles: Map<number, string>;
  memberNames: Map<number, string>;
  warId: number | string | null;
  from: number;
  to: number;
  isLive: boolean;
  warResult: 'unknown' | 'victory' | 'defeat';
}

export interface WarLedgerAppProps {
  /** Optional pre-loaded report snapshot (e.g., offline import or test harness). */
  initialSnapshot?: WarReportSnapshot | null;
  /** Optional pre-loaded raw war dataset for live scoring tests or hydration. */
  initialRawData?: RawWarDataset | null;
  /** Optional pre-loaded sample demo war mode (useful for SSR tests). */
  initialSampleDemo?: boolean;
  /** Optional LocalDb implementation override (defaults to browser LocalDb). */
  localDb?: LocalDb;
  /** Optional initial state of the Privacy & Storage drawer. */
  initialPrivacyOpen?: boolean;
  /** Optional initial active report tab (defaults to 'overview'; client mount syncs URL hash). */
  initialTab?: WarReportTabId;
  /** Optional base URL prefix for static assets (e.g. `import.meta.env.BASE_URL`). */
  baseUrl?: string;
  /** Optional pre-loaded saved browser reports (used by tests or initial hydration). */
  initialSavedReports?: SavedReportRecord[];
}

export interface ReportKpiSummary {
  warWins: number;
  totalWarAttempts: number;
  verifiedAssists: number;
  unverifiedAssists: number;
  warLosses: number;
  enemyHitsTaken: number;
  validOutside: number;
  invalidOutside: number;
  friendlyRevives: number;
  enemyRevives: number;
  outsideRevives: number;
  activeMembers: number;
  totalMembers: number;
  factionMeanValidScore: number;
}

export { DEFAULT_WAR_REPORT_TAB, WAR_REPORT_TABS, type WarReportTabId } from './report-navigation';
export const REPORT_SECTIONS = WAR_REPORT_TABS;

const EMPTY_ATTACK_MEMBERS: MemberAttackMetrics[] = [];

export function toScoringConfig(
  stored?: StoredScoringConfig | ScoringConfig | null,
): ScoringConfig {
  if (!stored) return createDefaultScoringConfig();

  const partial: PartialScoringConfig = {
    version: 1,
    weights: stored.weights,
  };

  return normalizeScoringConfig(partial);
}

export interface RecomputeWarReportFilters {
  payoutCutoffTs?: number | null;
  outsideHitSelection?: OutsideHitSelectionConfig;
  chains?: readonly FactionChainSummary[];
  contributions?: IncludedContributionsConfig;
}

export function recomputeWarReport(
  dataset: RawWarDataset,
  scoringConfig: ScoringConfig,
  filters?: RecomputeWarReportFilters,
): ReportData {
  const outsideHitFilter =
    filters?.chains && filters.chains.length > 0 && filters.outsideHitSelection
      ? buildOutsideHitFilter(
          filters.outsideHitSelection,
          filters.chains,
          { start: dataset.from, end: dataset.isLive ? null : dataset.to },
        )
      : undefined;

  const metrics = buildWarMetrics(
    dataset.attacks,
    dataset.revives,
    dataset.ourFactionId,
    dataset.memberRoles,
    dataset.memberNames,
    {
      opposingFactionId: dataset.opposingFactionId,
      opposingFactionName: dataset.opposingFactionName,
      ourFactionName: dataset.ourFactionName,
      scoringConfig,
      ...(filters?.payoutCutoffTs ? { payoutCutoffTs: filters.payoutCutoffTs } : {}),
      ...(outsideHitFilter ? { outsideHitFilter } : {}),
      ...(filters?.contributions ? { contributions: filters.contributions } : {}),
    },
  );

  return {
    ...metrics,
    warResult: dataset.warResult,
    provenance: {
      version: 1,
      from: dataset.from,
      to: dataset.to,
      factionId: dataset.ourFactionId,
      ...(dataset.ourFactionName ? { factionName: dataset.ourFactionName } : {}),
      warId: dataset.warId,
      outcome: dataset.warResult,
    },
  };
}

export function summarizeReportKpis(report: ReportData): ReportKpiSummary {
  const members = report.attacks?.members ?? [];

  let warWins = 0;
  let totalWarAttempts = 0;
  let verifiedAssists = 0;
  let unverifiedAssists = 0;
  let warLosses = 0;
  let enemyHitsTaken = 0;
  let validOutside = 0;
  let invalidOutside = 0;
  let sumFriendlyRevives = 0;
  let sumEnemyRevives = 0;
  let sumOutsideRevives = 0;
  let activeMembers = 0;

  for (const m of members) {
    const hasBreakdown =
      m.warWins !== undefined ||
      m.verifiedAssists !== undefined ||
      m.unverifiedAssists !== undefined ||
      m.warLosses !== undefined;

    if (hasBreakdown) {
      const wins = m.warWins ?? 0;
      const vAssists = m.verifiedAssists ?? 0;
      const uAssists = m.unverifiedAssists ?? 0;
      const losses = m.warLosses ?? m.lostWarAttacks ?? 0;
      warWins += wins;
      verifiedAssists += vAssists;
      unverifiedAssists += uAssists;
      warLosses += losses;
      totalWarAttempts += m.inside ?? (wins + vAssists + uAssists + losses);
    } else {
      const losses = m.lostWarAttacks ?? 0;
      const inside = m.inside ?? 0;
      warWins += Math.max(0, inside - losses);
      warLosses += losses;
      totalWarAttempts += inside;
    }

    enemyHitsTaken += m.losses ?? 0;
    validOutside += m.validOutside ?? 0;
    invalidOutside += m.invalidOutside ?? 0;
    sumFriendlyRevives += m.defensiveRevives ?? 0;
    sumEnemyRevives += m.offensiveRevives ?? 0;
    sumOutsideRevives += m.outsideRevives ?? 0;
    if (Number.isFinite(m.validScore) && m.validScore > 0) {
      activeMembers += 1;
    }
  }

  const reviveMembersOutside = (report.revives?.members ?? []).reduce(
    (sum, r) => sum + (r.outside ?? 0),
    0,
  );
  const outsideRevives = Math.max(
    sumOutsideRevives,
    reviveMembersOutside,
    report.meta?.totalOutsideRevives ?? 0,
  );

  return {
    warWins,
    totalWarAttempts: totalWarAttempts > 0 ? totalWarAttempts : (report.attacks?.inside ?? 0),
    verifiedAssists,
    unverifiedAssists,
    warLosses,
    enemyHitsTaken,
    validOutside: validOutside > 0 ? validOutside : (report.attacks?.validOutside ?? 0),
    invalidOutside: invalidOutside > 0 ? invalidOutside : (report.attacks?.invalidOutside ?? 0),
    friendlyRevives: sumFriendlyRevives > 0 ? sumFriendlyRevives : (report.meta?.totalDefensiveRevives ?? 0),
    enemyRevives: sumEnemyRevives > 0 ? sumEnemyRevives : (report.meta?.totalOffensiveRevives ?? 0),
    outsideRevives,
    activeMembers,
    totalMembers: members.length,
    factionMeanValidScore: Number.isFinite(report.meta?.factionMeanValidScore)
      ? report.meta.factionMeanValidScore
      : 0,
  };
}

export type SaveReportButtonState = 'unsaved' | 'saved' | 'modified';

export interface SaveReportButtonStatus {
  state: SaveReportButtonState;
  label: string;
  matchedRecord: SavedReportRecord | null;
}

function scoringWeightsEqual(
  a?: ScoringConfig['weights'] | null,
  b?: ScoringConfig['weights'] | null,
): boolean {
  if (!a || !b) return true;
  return (
    a.warWin === b.warWin &&
    a.verifiedAssist === b.verifiedAssist &&
    a.unverifiedAssist === b.unverifiedAssist &&
    a.warLoss === b.warLoss &&
    a.validOutside === b.validOutside &&
    a.defensiveRevive === b.defensiveRevive &&
    a.offensiveRevive === b.offensiveRevive &&
    a.defensiveHosp === b.defensiveHosp
  );
}

/**
 * Determines whether the currently loaded war report is already saved in this browser
 * and whether its local copy should show "Save in Browser", "Saved in Browser",
 * or "Update Saved Copy".
 */
export function resolveSaveReportButtonState(params: {
  activeReport: ReportData | null;
  activeWarId: number | string | null;
  activeReportName?: string | null;
  isLive?: boolean;
  scoringConfig: ScoringConfig;
  savedReports: SavedReportRecord[];
}): SaveReportButtonStatus {
  const { activeReport, activeWarId, activeReportName, isLive, scoringConfig, savedReports } = params;
  if (!activeReport || savedReports.length === 0) {
    return { state: 'unsaved', label: 'Save in Browser', matchedRecord: null };
  }

  const factionId = activeReport.meta.ourFactionId;
  const fallbackName =
    activeReportName ??
    `${ourFactionLabel(activeReport.meta)} vs ${opponentFactionLabel(activeReport.meta)}`;

  const matched =
    savedReports.find(rec => {
      if (rec.factionId !== factionId) return false;
      if (activeWarId !== null) {
        if (rec.warId !== null && String(rec.warId) === String(activeWarId)) return true;
        if (rec.id === `saved:${factionId}:${activeWarId}`) return true;
        return false;
      }
      return rec.warId === null && rec.name === fallbackName;
    }) ?? null;

  if (!matched) {
    return { state: 'unsaved', label: 'Save in Browser', matchedRecord: null };
  }

  const savedWeights = matched.scoringConfig
    ? toScoringConfig(matched.scoringConfig).weights
    : null;
  const isModified =
    Boolean(isLive) ||
    !scoringWeightsEqual(scoringConfig.weights, savedWeights) ||
    activeReport.attacks.total !== matched.report.attacks.total ||
    Math.abs(
      (activeReport.meta.factionMeanValidScore ?? 0) -
        (matched.report.meta.factionMeanValidScore ?? 0),
    ) > 0.001;

  if (isModified) {
    return { state: 'modified', label: 'Update Saved Copy', matchedRecord: matched };
  }

  return { state: 'saved', label: 'Saved in Browser', matchedRecord: matched };
}

export function buildPayoutRosterFromReport(report: ReportData): PayoutRosterMember[] {
  return (report.attacks?.members ?? []).map(m => ({
    attackerId: m.attackerId,
    member: m.member,
    validScore: Number.isFinite(m.validScore) ? m.validScore : 0,
  }));
}

function getMaxAttackTimestamp(attacks: readonly RawAttack[]): number | null {
  let maxTs: number | null = null;
  for (const a of attacks) {
    const ts = a.ended ?? a.started;
    if (typeof ts === 'number' && Number.isFinite(ts)) {
      if (maxTs === null || ts > maxTs) maxTs = ts;
    }
  }
  return maxTs;
}

function getMaxReviveTimestamp(revives: readonly RawRevive[]): number | null {
  let maxTs: number | null = null;
  for (const r of revives) {
    if (typeof r.timestamp === 'number' && Number.isFinite(r.timestamp)) {
      if (maxTs === null || r.timestamp > maxTs) maxTs = r.timestamp;
    }
  }
  return maxTs;
}

function resolveWarOutcome(war: RankedWarSummary): 'unknown' | 'victory' | 'defeat' {
  if (war.isLive || war.end === 0 || war.winnerId === null) return 'unknown';
  return war.winnerId === war.ourFactionId ? 'victory' : 'defeat';
}

function formatWarOutcomeStamp(result?: string | null): string | null {
  if (!result || result === 'unknown') return null;
  if (result === 'victory') return 'VICTORY';
  if (result === 'defeat') return 'DEFEAT';
  if (result === 'draw') return 'DRAW';
  return result.toUpperCase();
}

function normalizeForAccolades(report: ReportData): WarMetricsResult {
  const safeMembers = (report.attacks?.members ?? []).map((m: MemberAttackMetrics) => {
    const rec = m as unknown as Partial<WarMetricsResult['attacks']['members'][number]>;
    return {
      ...m,
      avgFairFight: typeof rec.avgFairFight === 'number' && Number.isFinite(rec.avgFairFight) ? rec.avgFairFight : 0,
      avgFairFightLosses:
        typeof rec.avgFairFightLosses === 'number' && Number.isFinite(rec.avgFairFightLosses)
          ? rec.avgFairFightLosses
          : 0,
      retaliationHits: typeof rec.retaliationHits === 'number' ? rec.retaliationHits : 0,
      groupAttacks: typeof rec.groupAttacks === 'number' ? rec.groupAttacks : 0,
      overseasAttacks: typeof rec.overseasAttacks === 'number' ? rec.overseasAttacks : 0,
      chainBonusHits: typeof rec.chainBonusHits === 'number' ? rec.chainBonusHits : 0,
      mugs: typeof rec.mugs === 'number' ? rec.mugs : 0,
      stalemates: typeof rec.stalemates === 'number' ? rec.stalemates : 0,
    };
  });

  return {
    meta: report.meta,
    attacks: {
      ...report.attacks,
      members: safeMembers,
      raw: [],
    },
    revives: {
      ...report.revives,
      raw: [],
    },
  };
}

function formatEditionWindow(from?: number | null, to?: number | null, isLive?: boolean): string {
  const hasFrom = typeof from === 'number' && Number.isFinite(from) && from > 0;
  const hasTo = typeof to === 'number' && Number.isFinite(to) && to > 0;
  if (hasFrom && hasTo) {
    return isLive
      ? `${formatWarControlsUTC(from)} → In progress (LIVE)`
      : `${formatWarControlsUTC(from)} → ${formatWarControlsUTC(to)}`;
  }
  if (hasFrom) {
    return `${formatWarControlsUTC(from)} → Ongoing`;
  }
  return 'Window not recorded';
}

function buildSavedPayoutRecord(
  factionId: number,
  warIdKey: string | number,
  state: LocalPayoutState,
): SavedPayoutState {
  return {
    key: buildWarCacheKey(factionId, warIdKey),
    factionId,
    warId: warIdKey,
    financial: { ...state.financial },
    overrides: { ...state.overrides },
    bonuses: { ...state.bonuses },
    enabledByMemberId: { ...state.enabledByMemberId },
    paidByMemberId: { ...state.paidByMemberId },
    updatedAt: Date.now(),
  };
}

function formatTornErrorGuidance(
  err: unknown,
  options?: { isAutoConnect?: boolean },
): string {
  if (err instanceof TornApiError) {
    if (err.kind === 'invalid_key') {
      return options?.isAutoConnect
        ? 'Your saved Torn API key no longer works. Paste a working key from Torn Preferences → API Key, or click Forget Key to remove it.'
        : 'That Torn API key did not work. Check Torn Preferences → API Key and paste a Limited Access key without extra spaces.';
    }
    if (err.kind === 'no_faction_access') {
      return 'Your Torn API key does not have faction access. Ask a faction leader or co-leader to turn on Faction API access for your role, or create a new key with faction access.';
    }
    if (err.kind === 'rate_limited') {
      return 'Torn asked us to slow down for a moment. Wait a few seconds and try again.';
    }
    return err.message;
  }
  return err instanceof Error ? err.message : 'Could not reach Torn right now. Check your internet connection and try again.';
}

export function isSharedReadOnlyHash(hash: string | null | undefined): boolean {
  if (!hash) return false;
  const trimmed = hash.trim();
  if (!trimmed) return false;
  const normalized = trimmed.toLowerCase();
  if (
    normalized === '#where-all-started' ||
    normalized === '#where-it-all-started' ||
    normalized === '#demo=24k' ||
    normalized === '#demo=diamond24k' ||
    normalized.startsWith('#movie=') ||
    normalized.includes('&movie=')
  ) {
    return true;
  }
  return Boolean(extractMovieDataFromHash(trimmed) || extractSharePayloadFromHash(trimmed));
}

export function shouldAutoConnectWarLedger(options: {
  storedApiKey: string | null;
  hash?: string | null;
  hasSharedSnapshot?: boolean;
  hasSharedMovie?: boolean;
}): boolean {
  if (!options.storedApiKey || !options.storedApiKey.trim()) return false;
  if (options.hasSharedSnapshot || options.hasSharedMovie) return false;
  if (isSharedReadOnlyHash(options.hash)) return false;
  return true;
}

// ── Last-Loaded War Pointer (non-secret sessionStorage) ─────────────────────

export const LAST_WAR_STORAGE_KEY = 'torn-pages:last-war';

export type LastLoadedWarPointer =
  | {
      kind: 'saved-report';
      id: string;
      factionId?: number;
      warId?: number | string | null;
    }
  | {
      kind: 'war-cache';
      factionId: number;
      warId: number;
    };

function resolveSessionStorage(override?: StorageLike | null): StorageLike | null {
  if (override !== undefined) return override;
  try {
    return typeof globalThis !== 'undefined' && 'sessionStorage' in globalThis
      ? (globalThis.sessionStorage ?? null)
      : null;
  } catch {
    return null;
  }
}

export function parseLastLoadedWarPointer(
  raw: string | null | undefined,
): LastLoadedWarPointer | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object') return null;

    if (parsed.kind === 'saved-report') {
      const id = typeof parsed.id === 'string' ? parsed.id.trim() : '';
      if (!id) return null;
      const factionId =
        typeof parsed.factionId === 'number' && Number.isFinite(parsed.factionId) && parsed.factionId > 0
          ? parsed.factionId
          : undefined;
      const warId =
        typeof parsed.warId === 'number' && Number.isFinite(parsed.warId)
          ? parsed.warId
          : typeof parsed.warId === 'string' && parsed.warId.trim()
            ? parsed.warId.trim()
            : parsed.warId === null
              ? null
              : undefined;
      return {
        kind: 'saved-report',
        id,
        ...(factionId !== undefined ? { factionId } : {}),
        ...(warId !== undefined ? { warId } : {}),
      };
    }

    if (parsed.kind === 'war-cache') {
      const factionId = parsed.factionId;
      const warId = parsed.warId;
      if (
        typeof factionId === 'number' &&
        Number.isFinite(factionId) &&
        factionId > 0 &&
        typeof warId === 'number' &&
        Number.isFinite(warId) &&
        warId > 0
      ) {
        return { kind: 'war-cache', factionId, warId };
      }
    }

    return null;
  } catch {
    return null;
  }
}

export function loadLastLoadedWarPointer(
  storage?: StorageLike | null,
): LastLoadedWarPointer | null {
  const target = resolveSessionStorage(storage);
  if (!target) return null;
  try {
    return parseLastLoadedWarPointer(target.getItem(LAST_WAR_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function saveLastLoadedWarPointer(
  pointer: LastLoadedWarPointer,
  storage?: StorageLike | null,
): boolean {
  const target = resolveSessionStorage(storage);
  if (!target) return false;
  const sanitized =
    pointer.kind === 'saved-report'
      ? {
          kind: 'saved-report' as const,
          id: pointer.id,
          ...(pointer.factionId !== undefined ? { factionId: pointer.factionId } : {}),
          ...(pointer.warId !== undefined ? { warId: pointer.warId } : {}),
        }
      : {
          kind: 'war-cache' as const,
          factionId: pointer.factionId,
          warId: pointer.warId,
        };
  try {
    target.setItem(LAST_WAR_STORAGE_KEY, JSON.stringify(sanitized));
    return true;
  } catch {
    return false;
  }
}

export function clearLastLoadedWarPointer(storage?: StorageLike | null): void {
  const target = resolveSessionStorage(storage);
  if (!target) return;
  try {
    target.removeItem(LAST_WAR_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors in restricted browser environments.
  }
}

export function shouldRestoreLastLoadedWar(options: {
  pointer: LastLoadedWarPointer | null;
  hash?: string | null;
  hasInitialReport?: boolean;
  hasSharedSnapshot?: boolean;
  hasSharedMovie?: boolean;
}): boolean {
  if (!options.pointer) return false;
  if (options.hasInitialReport || options.hasSharedSnapshot || options.hasSharedMovie) return false;
  if (isSharedReadOnlyHash(options.hash)) return false;
  return true;
}

// ── Payout Context & Tab Scroll Helpers ─────────────────────────────────────

export interface PayoutContextMeta {
  warId: number | string | null;
  from?: number | null;
  to?: number | null;
  reportName?: string | null;
  fallbackId?: string | null;
}

export function resolveWarPayoutKey(meta: PayoutContextMeta): string | number {
  if (meta.warId !== null && meta.warId !== undefined && String(meta.warId).trim() !== '') {
    return meta.warId;
  }
  if (meta.from && meta.to) {
    return `custom-${meta.from}-${meta.to}`;
  }
  if (meta.fallbackId && meta.fallbackId.trim()) {
    return meta.fallbackId.trim();
  }
  if (meta.reportName && meta.reportName.trim()) {
    return `report-${meta.reportName.trim()}`;
  }
  return 'snapshot';
}

export function buildPayoutSectionKey(
  factionId: number,
  meta: PayoutContextMeta,
  hydrationVersion: number,
): string {
  return `${factionId}:${String(resolveWarPayoutKey(meta))}:${hydrationVersion}`;
}

export interface TabScrollAnchorLike {
  getBoundingClientRect(): { top: number };
}

export interface TabScrollWindowLike {
  scrollY: number;
  scrollTo(options: ScrollToOptions): void;
}

/**
 * When the user switches war report tabs after scrolling deep into a panel,
 * reset scroll back to the top of the tab bar so the new panel's heading,
 * Export CSV, and Choose columns are immediately visible below the sticky bar.
 */
export function scrollToTabBarIfScrolledPast(
  anchor: TabScrollAnchorLike | null | undefined,
  win?: TabScrollWindowLike | null,
): boolean {
  const targetWindow =
    win !== undefined
      ? win
      : typeof window !== 'undefined'
        ? window
        : null;
  if (!anchor || !targetWindow || typeof targetWindow.scrollTo !== 'function') {
    return false;
  }
  const anchorTop = anchor.getBoundingClientRect().top;
  if (!Number.isFinite(anchorTop) || anchorTop >= 0) {
    return false;
  }
  const targetY = Math.max(0, Math.floor(targetWindow.scrollY + anchorTop));
  targetWindow.scrollTo({ top: targetY, behavior: 'auto' });
  return true;
}

// ── Main Broadsheet Workspace Component ─────────────────────────────────────

export function WarLedgerApp({
  initialSnapshot = null,
  initialRawData = null,
  initialSampleDemo = false,
  localDb: providedDb,
  initialPrivacyOpen = false,
  initialTab = DEFAULT_WAR_REPORT_TAB,
  baseUrl = '',
  initialSavedReports = [],
}: WarLedgerAppProps) {
  const initialSampleBundle = useMemo(
    () => (initialSampleDemo && !initialRawData && !initialSnapshot ? createSampleWarReportData() : null),
    [initialSampleDemo, initialRawData, initialSnapshot],
  );
  const dbRef = useRef<LocalDb | null>(providedDb ?? null);
  const getDb = useCallback((): LocalDb => {
    if (!dbRef.current) {
      dbRef.current = createLocalDb();
    }
    return dbRef.current;
  }, []);

  const idPrefix = useId();
  const offlineImportId = `${idPrefix}-offline-import`;
  const privacyDrawerId = `${idPrefix}-privacy-drawer`;
  const wireHeadingId = `${idPrefix}-wire-heading`;
  const wireDeskBodyId = `${idPrefix}-wire-desk-body`;
  const privacyTriggerRef = useRef<HTMLButtonElement | null>(null);
  const reportArticleRef = useRef<HTMLElement | null>(null);
  const tabBarAnchorRef = useRef<HTMLDivElement | null>(null);
  const lastWarRestoreStateRef = useRef<'idle' | 'restoring' | 'done'>('idle');
  const hasInitialReport = Boolean(initialRawData || initialSnapshot || initialSampleBundle);
  const [wireDeskOpen, setWireDeskOpen] = useState<boolean>(() => !hasInitialReport);

  const revealLoadedReport = useCallback(() => {
    setWireDeskOpen(false);
    if (typeof window === 'undefined') return;
    window.requestAnimationFrame(() => {
      const el = reportArticleRef.current;
      if (!el || typeof el.scrollIntoView !== 'function') return;
      const rect = el.getBoundingClientRect();
      if (rect.top >= 0 && rect.top <= window.innerHeight * 0.55) {
        return;
      }
      const prefersReduced =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({
        behavior: prefersReduced ? 'auto' : 'smooth',
        block: 'start',
      });
    });
  }, []);

  // ── Connection & Wire Desk state ──
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [rememberApiKey, setRememberApiKey] = useState(false);
  const [apiKeyMode, setApiKeyMode] = useState<ApiKeyPersistenceMode | null>(null);
  const {
    armoryTrackingEnabled,
    xanaxLookbackHours,
    setArmoryTrackingEnabled,
    setXanaxLookbackHours,
    resetArmoryConfig,
  } = useArmoryLedgerConfig();
  const [armoryWindowEvents, setArmoryWindowEvents] = useState<ArmoryLedgerEvent[] | null>(
    () => initialSampleBundle?.armoryEvents ?? null,
  );
  const [armoryWindowFromCache, setArmoryWindowFromCache] = useState(false);
  const [armoryWindowLoading, setArmoryWindowLoading] = useState(false);
  const [armoryWindowError, setArmoryWindowError] = useState<unknown>(null);
  const armoryAbortRef = useRef<AbortController | null>(null);
  const [session, setSession] = useState<TornUserSession | null>(null);
  const [wars, setWars] = useState<RankedWarSummary[]>([]);
  const [roster, setRoster] = useState<FactionRosterMember[]>([]);
  const [isConnecting, setIsConnecting] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [connectionNeedsScopedKey, setConnectionNeedsScopedKey] = useState(false);
  const connectAbortControllerRef = useRef<AbortController | null>(null);
  const autoConnectStateRef = useRef<'idle' | 'in_flight' | 'done' | 'forgotten'>('idle');
  const [warIdLookupError, setWarIdLookupError] = useState<string | null>(null);
  const [sharedSnapshot, setSharedSnapshot] = useState<ShareablePayoutSnapshot | null>(null);
  const [sharedMovie, setSharedMovie] = useState<DecodedSharedWarMovie | null>(null);
  const [sharedMovieError, setSharedMovieError] = useState<string | null>(null);
  const [deskNotice, setDeskNotice] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const offlineFileInputRef = useRef<HTMLInputElement | null>(null);

  // ── Chain picker & Included Contributions filter state ──
  const [warChains, setWarChains] = useState<FactionChainSummary[]>(
    () => initialSampleBundle?.chains ?? [],
  );
  const [chainLoadState, setChainLoadState] = useState<ProgressiveChainLoadState | null>(null);
  const [outsideHitSelection, setOutsideHitSelection] = useState<OutsideHitSelectionConfig>(
    () => createDefaultOutsideHitSelection(),
  );
  const [contributions, setContributions] = useState<IncludedContributionsConfig>(
    () => createDefaultIncludedContributions(),
  );
  const [payoutCutoffTs, setPayoutCutoffTs] = useState<number | null>(null);
  const chainAbortControllerRef = useRef<AbortController | null>(null);

  // ── Privacy & Opt-In IndexedDB state ──
  const [privacyOpen, setPrivacyOpen] = useState(initialPrivacyOpen);
  const [storageOptedIn, setStorageOptedIn] = useState<boolean>(
    () => providedDb?.isStorageOptedIn() ?? false,
  );
  const [storagePersisted, setStoragePersisted] = useState<boolean | null>(null);
  const [warCacheMap, setWarCacheMap] = useState<Map<string, CachedWarData>>(() => new Map());
  const [savedReports, setSavedReports] = useState<SavedReportRecord[]>(initialSavedReports);

  // ── Active War / Snapshot / Scoring / Payout state ──
  const [isSampleDemo, setIsSampleDemo] = useState<boolean>(() => Boolean(initialSampleBundle));
  const [sampleWarTarget, setSampleWarTarget] = useState<number | null>(
    () => initialSampleBundle?.warTarget ?? null,
  );
  const [selectedWarId, setSelectedWarId] = useState<number | null>(() => {
    const rawId =
      initialRawData?.warId ??
      initialSnapshot?.report.provenance?.warId ??
      initialSampleBundle?.rawDataset.warId;
    return typeof rawId === 'number' && Number.isFinite(rawId) ? rawId : null;
  });
  const [rawDataset, setRawDataset] = useState<RawWarDataset | null>(
    () => initialRawData ?? initialSampleBundle?.rawDataset ?? null,
  );
  const [snapshotReport, setSnapshotReport] = useState<ReportData | null>(
    initialRawData || initialSampleBundle ? null : (initialSnapshot?.report ?? null),
  );
  const [isSnapshotSource, setIsSnapshotSource] = useState<boolean>(
    Boolean(!initialRawData && !initialSampleBundle && initialSnapshot),
  );
  const [activeReportMeta, setActiveReportMeta] = useState<{
    warId: number | string | null;
    from: number | null;
    to: number | null;
    isLive: boolean;
    reportName: string | null;
  }>(() => ({
    warId:
      initialRawData?.warId ??
      initialSnapshot?.report.provenance?.warId ??
      initialSampleBundle?.rawDataset.warId ??
      null,
    from:
      initialRawData?.from ??
      initialSnapshot?.report.provenance?.from ??
      initialSampleBundle?.rawDataset.from ??
      null,
    to:
      initialRawData?.to ??
      initialSnapshot?.report.provenance?.to ??
      initialSampleBundle?.rawDataset.to ??
      null,
    isLive: initialRawData?.isLive ?? false,
    reportName: initialSnapshot?.report.report?.name ?? null,
  }));

  const [scoringConfig, setScoringConfig] = useState<ScoringConfig>(() =>
    toScoringConfig(initialSnapshot?.scoringConfig ?? DEFAULT_SCORING_CONFIG),
  );

  const [payoutInitialState, setPayoutInitialState] = useState<LocalPayoutInitialState | null>(
    () => initialSnapshot?.payoutState ?? initialSampleBundle?.payoutState ?? null,
  );
  const [payoutHydrationVersion, setPayoutHydrationVersion] = useState(0);
  const latestPayoutStateRef = useRef<LocalPayoutState>(
    normalizeLocalPayoutState(initialSnapshot?.payoutState ?? initialSampleBundle?.payoutState ?? null),
  );

  // ── Fetch progress & cancellation ──
  const [isFetching, setIsFetching] = useState(false);
  const [fetchProgress, setFetchProgress] = useState<FetchProgress | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // ── Report tab navigation state ──
  const [activeTab, setActiveTab] = useState<WarReportTabId>(initialTab);
  const tabRefs = useRef<Partial<Record<WarReportTabId, HTMLButtonElement | null>>>({});

  // ── Accolades & Discord UI state ──
  const [accoladePreviewOutcome, setAccoladePreviewOutcome] = useState<'victory' | 'defeat'>('victory');
  const [showAllAccolades, setShowAllAccolades] = useState(false);
  const [discordPreviewOpen, setDiscordPreviewOpen] = useState(false);
  const [copiedChunkIndex, setCopiedChunkIndex] = useState<number | null>(null);
  const copyResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Derived active report (live recalculation with ZERO API calls!) ──
  const activeReport = useMemo<ReportData | null>(() => {
    if (rawDataset) {
      return recomputeWarReport(rawDataset, scoringConfig, {
        payoutCutoffTs,
        outsideHitSelection,
        chains: warChains,
        contributions,
      });
    }
    return snapshotReport;
  }, [rawDataset, scoringConfig, snapshotReport, payoutCutoffTs, outsideHitSelection, warChains, contributions]);

  const rosterMaps = useMemo(() => {
    const roles = new Map<number, string>();
    const names = new Map<number, string>();
    for (const m of roster) {
      roles.set(m.id, m.position);
      names.set(m.id, m.name);
    }
    return { roles, names };
  }, [roster]);

  const kpis = useMemo(
    () => (activeReport ? summarizeReportKpis(activeReport) : null),
    [activeReport],
  );

  const payoutRoster = useMemo(
    () => (activeReport ? buildPayoutRosterFromReport(activeReport) : []),
    [activeReport],
  );

  const effectiveAccoladeOutcome: 'victory' | 'defeat' =
    activeReport?.warResult === 'victory'
      ? 'victory'
      : activeReport?.warResult === 'defeat'
        ? 'defeat'
        : accoladePreviewOutcome;

  const accolades = useMemo<MemberAccoladeData[]>(() => {
    if (!activeReport) return [];
    if (activeReport.attacks.members.length === 0 && activeReport.revives.members.length === 0) {
      return [];
    }
    return assignAccolades(
      normalizeForAccolades(activeReport),
      effectiveAccoladeOutcome === 'victory',
    );
  }, [activeReport, effectiveAccoladeOutcome]);

  const activeMembers = activeReport?.attacks.members ?? EMPTY_ATTACK_MEMBERS;

  const activeWarWindow = useMemo(() => {
    const selectedWar =
      selectedWarId !== null ? wars.find(w => w.warId === selectedWarId) ?? null : null;
    const rawStart =
      rawDataset?.from ??
      activeReportMeta.from ??
      activeReport?.provenance?.from ??
      selectedWar?.start ??
      0;
    const warStart =
      typeof rawStart === 'number' && Number.isFinite(rawStart) && rawStart > 0 ? rawStart : 0;
    const isLiveWar = Boolean(rawDataset?.isLive || activeReportMeta.isLive || selectedWar?.isLive);
    const rawEnd = isLiveWar
      ? null
      : (rawDataset?.to ??
          activeReportMeta.to ??
          activeReport?.provenance?.to ??
          (selectedWar && selectedWar.end > 0 ? selectedWar.end : null) ??
          null);
    const warEnd =
      typeof rawEnd === 'number' && Number.isFinite(rawEnd) && rawEnd > 0 ? rawEnd : null;
    return { warStart, warEnd };
  }, [selectedWarId, wars, rawDataset, activeReportMeta, activeReport]);

  const activeArmoryFactionId =
    session?.factionId ?? rawDataset?.ourFactionId ?? activeReport?.meta.ourFactionId ?? null;

  const warArmoryXanaxAudit = useMemo<WarArmoryXanaxAudit | null>(() => {
    if (
      (!armoryTrackingEnabled && !isSampleDemo) ||
      armoryWindowEvents === null ||
      activeMembers.length === 0 ||
      activeWarWindow.warStart <= 0
    ) {
      return null;
    }
    return buildWarArmoryXanaxAudit(armoryWindowEvents, activeMembers, {
      warStart: activeWarWindow.warStart,
      warEnd: activeWarWindow.warEnd,
      lookbackHours: xanaxLookbackHours,
      payoutCutoffTs,
    });
  }, [
    armoryTrackingEnabled,
    isSampleDemo,
    armoryWindowEvents,
    activeMembers,
    activeWarWindow.warStart,
    activeWarWindow.warEnd,
    xanaxLookbackHours,
    payoutCutoffTs,
  ]);

  const displayAttackMembers = useMemo(
    () => attachArmoryXanaxToMembers(activeMembers, warArmoryXanaxAudit),
    [activeMembers, warArmoryXanaxAudit],
  );

  const displayReport = useMemo<ReportData | null>(() => {
    if (!activeReport) return null;
    if (!warArmoryXanaxAudit) return activeReport;
    return {
      ...activeReport,
      attacks: {
        ...activeReport.attacks,
        members: displayAttackMembers,
      },
    };
  }, [activeReport, warArmoryXanaxAudit, displayAttackMembers]);

  const armoryPageHref = useMemo(() => {
    const trimmed = baseUrl.trim();
    if (!trimmed || trimmed === '/') return '/armory';
    return `${trimmed.endsWith('/') ? trimmed : `${trimmed}/`}armory`;
  }, [baseUrl]);

  const clearArmoryWindowState = useCallback(() => {
    armoryAbortRef.current?.abort();
    armoryAbortRef.current = null;
    setArmoryWindowEvents(null);
    setArmoryWindowFromCache(false);
    setArmoryWindowLoading(false);
    setArmoryWindowError(null);
  }, []);

  const loadWarArmoryXanax = useCallback(async () => {
    const trimmedKey = apiKeyInput.trim();
    if (!trimmedKey) {
      const message = 'Connect a Torn API key first to load Armory Xanax logs for this war.';
      setDeskNotice(message);
      pushToast({ variant: 'info', title: 'API key needed', message });
      setWireDeskOpen(true);
      return;
    }
    if (
      !armoryTrackingEnabled ||
      !activeArmoryFactionId ||
      activeArmoryFactionId <= 0 ||
      activeWarWindow.warStart <= 0
    ) {
      return;
    }

    armoryAbortRef.current?.abort();
    const controller = new AbortController();
    armoryAbortRef.current = controller;

    const effectiveWindow = resolveWarArmoryAuditRange({
      warStart: activeWarWindow.warStart,
      warEnd: activeWarWindow.warEnd,
      lookbackHours: xanaxLookbackHours,
      payoutCutoffTs,
    });

    setArmoryWindowLoading(true);
    setArmoryWindowError(null);

    try {
      const result = await fetchWarArmoryWindow({
        apiKey: trimmedKey,
        factionId: activeArmoryFactionId,
        fromTs: effectiveWindow.fromTs,
        toTs: effectiveWindow.toTs,
        db: getDb(),
        signal: controller.signal,
      });
      if (controller.signal.aborted || armoryAbortRef.current !== controller) {
        return;
      }
      setArmoryWindowEvents(result.events);
      setArmoryWindowFromCache(result.fromCache);
      setArmoryWindowError(null);
    } catch (err) {
      if (
        controller.signal.aborted ||
        armoryAbortRef.current !== controller ||
        (err instanceof TornApiError && err.kind === 'aborted') ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        return;
      }
      setArmoryWindowError(err);
    } finally {
      if (armoryAbortRef.current === controller) {
        armoryAbortRef.current = null;
        setArmoryWindowLoading(false);
      }
    }
  }, [
    armoryTrackingEnabled,
    apiKeyInput,
    activeArmoryFactionId,
    activeWarWindow.warStart,
    activeWarWindow.warEnd,
    xanaxLookbackHours,
    payoutCutoffTs,
    getDb,
  ]);

  const hasActiveReport = Boolean(activeReport);
  const activeWarIdentityKey = activeReport
    ? `${activeReport.meta.ourFactionId}:${String(activeReportMeta.warId ?? 'custom')}:${activeWarWindow.warStart}:${activeWarWindow.warEnd ?? 'live'}`
    : 'none';
  const prevArmoryWarKeyRef = useRef<string>(activeWarIdentityKey);

  useEffect(() => {
    if (isSampleDemo) {
      prevArmoryWarKeyRef.current = activeWarIdentityKey;
      return;
    }

    if (prevArmoryWarKeyRef.current !== activeWarIdentityKey) {
      prevArmoryWarKeyRef.current = activeWarIdentityKey;
      clearArmoryWindowState();
    }

    if (!armoryTrackingEnabled) {
      clearArmoryWindowState();
      return;
    }

    const trimmedKey = apiKeyInput.trim();
    if (
      !hasActiveReport ||
      !session ||
      !trimmedKey ||
      !activeArmoryFactionId ||
      activeArmoryFactionId <= 0 ||
      activeWarWindow.warStart <= 0
    ) {
      return;
    }

    void loadWarArmoryXanax();
  }, [
    isSampleDemo,
    activeWarIdentityKey,
    hasActiveReport,
    armoryTrackingEnabled,
    session,
    apiKeyInput,
    activeArmoryFactionId,
    activeWarWindow.warStart,
    activeWarWindow.warEnd,
    xanaxLookbackHours,
    payoutCutoffTs,
    clearArmoryWindowState,
    loadWarArmoryXanax,
  ]);

  const discordDispatch = useMemo(() => {
    if (!displayReport) return null;
    return buildDiscordDispatch(displayReport, {
      warId: activeReportMeta.warId,
      isLive: activeReportMeta.isLive,
      from: activeReportMeta.from,
      to: activeReportMeta.to,
    });
  }, [displayReport, activeReportMeta]);

  const { cachedWarIds, needsFinalRefreshWarIds } = useMemo(() => {
    const cachedSet = new Set<number>();
    const needsFinalSet = new Set<number>();
    if (!session) return { cachedWarIds: cachedSet, needsFinalRefreshWarIds: needsFinalSet };

    for (const war of wars) {
      const key = buildWarCacheKey(session.factionId, war.warId);
      const cached = warCacheMap.get(key);
      if (cached) {
        cachedSet.add(war.warId);
        if (cached.warEnded === false && !war.isLive && war.end > 0) {
          needsFinalSet.add(war.warId);
        }
      }
    }
    return { cachedWarIds: cachedSet, needsFinalRefreshWarIds: needsFinalSet };
  }, [session, wars, warCacheMap]);

  // ── Accessible Tab Switching & URL Hash Sync ──
  const activateTab = useCallback(
    (
      nextTab: WarReportTabId,
      options?: { syncHash?: boolean; focusTab?: boolean; scrollToTabBar?: boolean },
    ) => {
      // Commit latest in-memory payout edits before unmounting/remounting the Payouts tab panel.
      setPayoutInitialState(latestPayoutStateRef.current);
      setActiveTab(nextTab);
      if (options?.syncHash) {
        syncWarReportTabHash(nextTab);
      }
      if (options?.scrollToTabBar) {
        scrollToTabBarIfScrolledPast(tabBarAnchorRef.current);
      }
      if (options?.focusTab) {
        tabRefs.current[nextTab]?.focus({ preventScroll: Boolean(options.scrollToTabBar) });
      }
    },
    [],
  );

  const handleSelectTab = useCallback(
    (nextTab: WarReportTabId) => {
      activateTab(nextTab, { syncHash: true, scrollToTabBar: true });
    },
    [activateTab],
  );

  const handleTabKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, currentTab: WarReportTabId) => {
      const nextTab = resolveNextWarReportTab(currentTab, event.key);
      if (!nextTab) return;
      event.preventDefault();
      activateTab(nextTab, { syncHash: true, focusTab: true, scrollToTabBar: true });
    },
    [activateTab],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;
    const tryDecodeSpecialHash = (): boolean => {
      const normalizedHash = window.location.hash.trim().toLowerCase();
      if (
        normalizedHash === '#where-all-started' ||
        normalizedHash === '#where-it-all-started'
      ) {
        setSharedMovieError(null);
        setSharedSnapshot(null);
        void loadWhereItAllStartedMovie()
          .then(decoded => {
            if (!cancelled) {
              setSharedMovie(decoded);
            }
          })
          .catch(err => {
            if (!cancelled) {
              setSharedMovie(null);
              setSharedMovieError(
                err instanceof Error ? err.message : 'Could not open this archive reel.',
              );
            }
          });
        return true;
      }

      if (normalizedHash === '#demo=24k' || normalizedHash === '#demo=diamond24k') {
        const mockInput = createDiamond24kMockWarMovieInput();
        setSharedMovieError(null);
        setSharedSnapshot(null);
        setSharedMovie({
          movieInput: mockInput,
          originalHitCount: mockInput.attacks.length,
          includedHitCount: mockInput.attacks.length,
          isHighlightsEdition: false,
        });
        return true;
      }

      const moviePayload = extractMovieDataFromHash(window.location.hash);
      if (moviePayload) {
        setSharedMovieError(null);
        void decodeWarMovieDataPayload(moviePayload)
          .then(decoded => {
            if (!cancelled) {
              setSharedMovie(decoded);
              setSharedSnapshot(null);
            }
          })
          .catch(err => {
            if (!cancelled) {
              setSharedMovie(null);
              setSharedMovieError(
                err instanceof Error ? err.message : 'Unable to open shared war movie link.',
              );
            }
          });
        return true;
      }

      const payload = extractSharePayloadFromHash(window.location.hash);
      if (!payload) return false;
      void decodeShareSnapshotPayload(payload)
        .then(decoded => {
          if (!cancelled) {
            setSharedSnapshot(decoded);
            setSharedMovie(null);
          }
        })
        .catch(() => {
          // Invalid or corrupted share hash; keep normal app view.
        });
      return true;
    };
    if (!tryDecodeSpecialHash()) {
      const initialHashTab = parseWarReportTabHash(window.location.hash);
      if (initialHashTab) {
        setActiveTab(initialHashTab);
      }
    }
    const onHashChange = () => {
      if (tryDecodeSpecialHash()) return;
      setSharedMovie(null);
      setSharedMovieError(null);
      const hashTab = parseWarReportTabHash(window.location.hash);
      if (hashTab) {
        activateTab(hashTab, { syncHash: false });
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      cancelled = true;
      window.removeEventListener('hashchange', onHashChange);
    };
  }, [activateTab]);

  // ── Hydrate local storage state on mount ──
  const refreshLocalIndex = useCallback(
    async (factionId?: number) => {
      const db = getDb();
      if (!db.isStorageOptedIn()) {
        setWarCacheMap(new Map());
        setSavedReports([]);
        return;
      }
      const [caches, reports] = await Promise.all([
        db.listWarCache(factionId),
        db.listSavedReports(factionId),
      ]);
      const nextCacheMap = new Map<string, CachedWarData>();
      for (const item of caches) {
        nextCacheMap.set(item.key, item);
      }
      setWarCacheMap(nextCacheMap);
      setSavedReports(reports);
    },
    [getDb],
  );

  useEffect(() => {
    let active = true;
    const db = getDb();
    const optedIn = db.isStorageOptedIn();
    setStorageOptedIn(optedIn);

    void (async () => {
      const persisted = await db.getPersistedStorageStatus();
      if (!active) return;
      setStoragePersisted(persisted);
      if (optedIn) {
        await refreshLocalIndex();
      }
    })();

    return () => {
      active = false;
      abortControllerRef.current?.abort();
      chainAbortControllerRef.current?.abort();
      armoryAbortRef.current?.abort();
      if (copyResetTimerRef.current) clearTimeout(copyResetTimerRef.current);
    };
  }, [getDb, refreshLocalIndex]);

  // ── Connect to Torn API ──
  const connectWithKey = useCallback(
    async (
      rawKey: string,
      remember: boolean,
      options?: { isAutoConnect?: boolean },
    ): Promise<boolean> => {
      const trimmed = rawKey.trim();
      if (!trimmed) {
        setConnectionError('Paste a Limited Access Torn API key to connect.');
        return false;
      }

      connectAbortControllerRef.current?.abort();
      const controller = new AbortController();
      connectAbortControllerRef.current = controller;

      setIsConnecting(true);
      setConnectionError(null);
      setConnectionNeedsScopedKey(false);
      if (!options?.isAutoConnect) {
        setDeskNotice(null);
      }

      try {
        const userSession = await validateApiKey(trimmed, { signal: controller.signal });
        if (controller.signal.aborted) return false;

        const saved = saveApiKey(trimmed, remember);
        saveLoggedInSession(userSession, saved.mode === 'device');
        setApiKeyInput(trimmed);
        setApiKeyMode(saved.mode);
        setRememberApiKey(remember);
        setSession(userSession);

        const [rankedWars, factionMembers] = await Promise.all([
          fetchRankedWars(trimmed, userSession.factionId, { signal: controller.signal }),
          fetchFactionMembers(trimmed, userSession.factionId, { signal: controller.signal }),
        ]);
        if (controller.signal.aborted) return false;

        setWars(rankedWars);
        setRoster(factionMembers);

        const db = getDb();
        if (db.isStorageOptedIn()) {
          const [preset] = await Promise.all([
            db.getScoringPreset(userSession.factionId),
            refreshLocalIndex(userSession.factionId),
          ]);
          if (!controller.signal.aborted) {
            setScoringConfig(toScoringConfig(preset?.config ?? null));
          }
        } else {
          setScoringConfig(prev => toScoringConfig(prev));
        }
        return true;
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err instanceof TornApiError && err.kind === 'aborted')
        ) {
          return false;
        }

        if (
          err instanceof TornApiError &&
          (err.kind === 'invalid_key' || err.kind === 'no_faction_access')
        ) {
          clearLoggedInSession();
          setSession(null);
          setWars([]);
          setRoster([]);
        }

        setConnectionError(formatTornErrorGuidance(err, { isAutoConnect: options?.isAutoConnect }));
        setConnectionNeedsScopedKey(isMissingPermissionError(err));
        return false;
      } finally {
        if (connectAbortControllerRef.current === controller) {
          connectAbortControllerRef.current = null;
          setIsConnecting(false);
        }
      }
    },
    [getDb, refreshLocalIndex],
  );

  // ── Hydrate saved API key & auto-reconnect on mount ──
  useEffect(() => {
    let effectCleanedUp = false;
    const stored = loadStoredApiKey();
    const cachedSession = loadLoggedInSession();
    const currentHash = typeof window !== 'undefined' ? window.location.hash : '';

    if (stored.apiKey) {
      setApiKeyInput(stored.apiKey);
      setApiKeyMode(stored.mode);
      setRememberApiKey(stored.mode === 'device');
    }

    let startedAutoConnect = false;
    if (
      autoConnectStateRef.current === 'idle' &&
      shouldAutoConnectWarLedger({
        storedApiKey: stored.apiKey,
        hash: currentHash,
      }) &&
      stored.apiKey
    ) {
      if (cachedSession.session) {
        setSession({
          userId: cachedSession.session.userId,
          userName: cachedSession.session.userName,
          factionId: cachedSession.session.factionId,
          factionName: cachedSession.session.factionName,
        });
      }
      startedAutoConnect = true;
      autoConnectStateRef.current = 'in_flight';
      void connectWithKey(stored.apiKey, stored.mode === 'device', {
        isAutoConnect: true,
      }).then(() => {
        if (!effectCleanedUp && autoConnectStateRef.current === 'in_flight') {
          autoConnectStateRef.current = 'done';
        }
      });
    }

    return () => {
      effectCleanedUp = true;
      if (startedAutoConnect && autoConnectStateRef.current === 'in_flight') {
        autoConnectStateRef.current = 'idle';
      }
      connectAbortControllerRef.current?.abort();
    };
  }, [connectWithKey]);

  // ── Sync API key / logout across tabs & routes ──
  useEffect(() => {
    return subscribeApiKeyChange((next: StoredApiKeyResult) => {
      if (!next.apiKey) {
        autoConnectStateRef.current = 'forgotten';
        lastWarRestoreStateRef.current = 'done';
        clearLastLoadedWarPointer();
        connectAbortControllerRef.current?.abort();
        abortControllerRef.current?.abort();
        chainAbortControllerRef.current?.abort();
        clearArmoryWindowState();
        setApiKeyInput('');
        setApiKeyMode(null);
        setRememberApiKey(false);
        setSession(null);
        setWars([]);
        setRoster([]);
        setConnectionError(null);
        setConnectionNeedsScopedKey(false);
        setFetchError(null);
        return;
      }

      setApiKeyInput(next.apiKey);
      setApiKeyMode(next.mode);
      setRememberApiKey(next.mode === 'device');
    });
  }, [clearArmoryWindowState]);

  const handleReloadWars = async () => {
    const key = apiKeyInput.trim();
    if (!key || !session) return;
    setIsConnecting(true);
    setConnectionError(null);
    try {
      const [rankedWars, factionMembers] = await Promise.all([
        fetchRankedWars(key, session.factionId),
        fetchFactionMembers(key, session.factionId),
      ]);
      setWars(rankedWars);
      setRoster(factionMembers);
      setDeskNotice(`Reloaded ${rankedWars.length} ranked wars and ${factionMembers.length} roster members.`);
    } catch (err) {
      setConnectionError(formatTornErrorGuidance(err));
    } finally {
      setIsConnecting(false);
    }
  };

  const handleToggleRememberApiKey = (remember: boolean) => {
    setRememberApiKey(remember);
    const trimmed = apiKeyInput.trim();
    if (trimmed) {
      const saved = saveApiKey(trimmed, remember);
      setApiKeyMode(saved.mode);
      if (session) {
        saveLoggedInSession(session, saved.mode === 'device');
      }
    }
  };

  const handleForgetApiKey = () => {
    autoConnectStateRef.current = 'forgotten';
    lastWarRestoreStateRef.current = 'done';
    clearLastLoadedWarPointer();
    connectAbortControllerRef.current?.abort();
    abortControllerRef.current?.abort();
    chainAbortControllerRef.current?.abort();
    clearArmoryWindowState();
    forgetApiKey();
    setApiKeyInput('');
    setApiKeyMode(null);
    setRememberApiKey(false);
    setSession(null);
    setWars([]);
    setRoster([]);
    setConnectionError(null);
    setConnectionNeedsScopedKey(false);
    setFetchError(null);
    setDeskNotice('Disconnected and removed your Torn API key from this browser.');
  };

  // ── Opt-In Storage & Clear All ──
  const handleToggleStorageOptIn = async (enabled: boolean) => {
    const db = getDb();
    const result = await db.setStorageConsent(enabled);
    setStorageOptedIn(result.enabled);
    setStoragePersisted(result.persisted);
    if (result.enabled) {
      await refreshLocalIndex(session?.factionId);
      if (session) {
        await db.putScoringPreset(session.factionId, scoringConfig);
      }
    } else {
      setWarCacheMap(new Map());
      setSavedReports([]);
    }
  };

  const handleClearAllLocalData = async () => {
    autoConnectStateRef.current = 'forgotten';
    lastWarRestoreStateRef.current = 'done';
    clearLastLoadedWarPointer();
    connectAbortControllerRef.current?.abort();
    abortControllerRef.current?.abort();
    chainAbortControllerRef.current?.abort();
    clearArmoryWindowState();
    const db = getDb();
    await db.clearAllLocalData();
    resetArmoryConfig();
    forgetApiKey();
    setStorageOptedIn(false);
    setStoragePersisted(null);
    setWarCacheMap(new Map());
    setSavedReports([]);
    setApiKeyInput('');
    setApiKeyMode(null);
    setRememberApiKey(false);
    setSession(null);
    setWars([]);
    setRoster([]);
    setSelectedWarId(null);
    setRawDataset(null);
    setSnapshotReport(null);
    setIsSnapshotSource(false);
    setPayoutInitialState(null);
    latestPayoutStateRef.current = normalizeLocalPayoutState(null);
    setPayoutHydrationVersion(v => v + 1);
    setWireDeskOpen(true);
    setDeskNotice('All saved wars, reports, settings, and API keys have been cleared from this browser.');
  };

  // ── Read & apply payout state atomically for a given faction/war key ──
  const readSavedPayoutForWar = useCallback(
    async (factionId: number, warIdKey: string | number): Promise<SavedPayoutState | null> => {
      const db = getDb();
      if (!db.isStorageOptedIn()) return null;
      return db.getPayoutState(buildWarCacheKey(factionId, warIdKey));
    },
    [getDb],
  );

  const applyPayoutStateForWar = useCallback((saved: LocalPayoutInitialState | null) => {
    setPayoutInitialState(saved);
    latestPayoutStateRef.current = normalizeLocalPayoutState(saved);
    setPayoutHydrationVersion(v => v + 1);
  }, []);

  // ── Core Cancellable Fetch Pipeline ──
  const runWarFetch = useCallback(
    async (params: {
      mode: 'full' | 'incremental';
      war?: RankedWarSummary;
      customRange?: CustomWarRangeSelection;
      existingCache?: CachedWarData | null;
    }) => {
      const key = apiKeyInput.trim();
      if (!key || !session) {
        setFetchError('Connect with your Torn API key before fetching war logs.');
        return;
      }

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setIsFetching(true);
      setFetchError(null);
      setDeskNotice(null);

      const nowTs = Math.floor(Date.now() / 1000);
      const isRanked = Boolean(params.war);
      const war = params.war;
      const windowFrom = war ? war.start : params.customRange!.from;
      const windowTo = war
        ? war.isLive || war.end === 0
          ? nowTs
          : war.end
        : params.customRange!.to;
      const isLive = war ? war.isLive || war.end === 0 : false;
      const warEnded = war ? !war.isLive && war.end > 0 : true;
      const opposingFactionId = war
        ? war.opposingFactionId || null
        : params.customRange?.opposingFactionId ?? null;
      const opposingFactionName = war ? war.opposingFactionName : undefined;
      const warId: number | string | null = war ? war.warId : null;
      const warResult = war ? resolveWarOutcome(war) : 'unknown';

      const attacksFrom =
        params.mode === 'incremental' && params.existingCache
          ? computeIncrementalFrom(windowFrom, params.existingCache.lastAttackTs)
          : windowFrom;
      const revivesFrom =
        params.mode === 'incremental' && params.existingCache
          ? computeIncrementalFrom(windowFrom, params.existingCache.lastReviveTs)
          : windowFrom;

      setFetchProgress({
        phase: 'attacks',
        page: 0,
        rowsFetched: 0,
        message:
          params.mode === 'incremental'
            ? 'Checking for new attack rows since last cache…'
            : 'Loading attack log from Torn…',
      });

      try {
        const fetchedAttacks = await fetchFactionAttacks(
          key,
          { from: attacksFrom, to: windowTo },
          {
            signal: controller.signal,
            onProgress: progress => setFetchProgress(progress),
          },
        );

        setFetchProgress({
          phase: 'revives',
          page: 0,
          rowsFetched: 0,
          message: 'Loading revives log from Torn…',
        });

        const fetchedRevives = await fetchFactionRevivesFull(
          key,
          { from: revivesFrom, to: windowTo },
          {
            signal: controller.signal,
            onProgress: progress => setFetchProgress(progress),
          },
        );

        const mergedAttacks =
          params.mode === 'incremental' && params.existingCache
            ? mergeById(params.existingCache.attacks, fetchedAttacks)
            : fetchedAttacks;
        const mergedRevives =
          params.mode === 'incremental' && params.existingCache
            ? mergeById(params.existingCache.revives, fetchedRevives)
            : fetchedRevives;

        const nextDataset: RawWarDataset = {
          attacks: mergedAttacks,
          revives: mergedRevives,
          ourFactionId: session.factionId,
          ourFactionName: session.factionName,
          opposingFactionId,
          opposingFactionName,
          memberRoles: rosterMaps.roles,
          memberNames: rosterMaps.names,
          warId,
          from: windowFrom,
          to: windowTo,
          isLive,
          warResult,
        };

        const computed = recomputeWarReport(nextDataset, scoringConfig);
        const reportLabel = isRanked && war
          ? `War #${war.warId} vs ${war.opposingFactionName}`
          : `Custom Window vs ${computed.meta.opposingFactionName}`;

        const payoutWarKey = war ? war.warId : `custom-${windowFrom}-${windowTo}`;
        const savedPayout = await readSavedPayoutForWar(session.factionId, payoutWarKey);

        lastWarRestoreStateRef.current = 'done';
        setIsSampleDemo(false);
        setSampleWarTarget(null);
        setSelectedWarId(war ? war.warId : null);
        setRawDataset(nextDataset);
        setSnapshotReport(null);
        setIsSnapshotSource(false);
        setActiveReportMeta({
          warId,
          from: windowFrom,
          to: windowTo,
          isLive,
          reportName: reportLabel,
        });
        applyPayoutStateForWar(savedPayout);

        const db = getDb();
        const reportId = war
          ? `war:${session.factionId}:${war.warId}`
          : `custom:${session.factionId}:${windowFrom}:${windowTo}`;
        if (db.isStorageOptedIn()) {
          if (war) {
            const cacheRecord: CachedWarData = {
              key: buildWarCacheKey(session.factionId, war.warId),
              factionId: session.factionId,
              warId: war.warId,
              opposingFactionId: opposingFactionId,
              opposingFactionName: computed.meta.opposingFactionName,
              from: windowFrom,
              to: windowTo,
              warEnded,
              attacks: mergedAttacks,
              revives: mergedRevives,
              lastAttackTs: getMaxAttackTimestamp(mergedAttacks),
              lastReviveTs: getMaxReviveTimestamp(mergedRevives),
              updatedAt: Date.now(),
            };
            await db.putWarCache(cacheRecord);
          }

          await db.putSavedReport({
            id: reportId,
            factionId: session.factionId,
            warId,
            name: reportLabel,
            report: computed,
            scoringConfig,
            updatedAt: Date.now(),
          });
          await refreshLocalIndex(session.factionId);
        }

        if (war) {
          saveLastLoadedWarPointer({
            kind: 'war-cache',
            factionId: session.factionId,
            warId: war.warId,
          });
        } else if (db.isStorageOptedIn()) {
          saveLastLoadedWarPointer({
            kind: 'saved-report',
            id: reportId,
            factionId: session.factionId,
            warId: null,
          });
        }

        setDeskNotice(
          params.mode === 'incremental'
            ? `Merged ${fetchedAttacks.length} attack rows and ${fetchedRevives.length} revive rows (${mergedAttacks.length} total attacks, ${mergedRevives.length} total revives).`
            : `Fetched ${mergedAttacks.length} attacks and ${mergedRevives.length} revives for ${reportLabel}.`,
        );
        revealLoadedReport();
      } catch (err) {
        if (err instanceof TornApiError && err.kind === 'aborted') {
          setDeskNotice('Fetch cancelled before completion.');
        } else {
          setFetchError(formatTornErrorGuidance(err));
        }
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        setIsFetching(false);
        setFetchProgress(null);
      }
    },
    [
      apiKeyInput,
      session,
      rosterMaps,
      scoringConfig,
      readSavedPayoutForWar,
      applyPayoutStateForWar,
      getDb,
      refreshLocalIndex,
      revealLoadedReport,
    ],
  );

  const handleSelectWar = async (
    war: RankedWarSummary,
    options?: { skipScrollReveal?: boolean },
  ) => {
    if (!session) return;
    lastWarRestoreStateRef.current = 'done';
    const db = getDb();
    const cacheKey = buildWarCacheKey(session.factionId, war.warId);
    const cached = db.isStorageOptedIn()
      ? (warCacheMap.get(cacheKey) ?? (await db.getWarCache(cacheKey)))
      : null;

    if (cached && !war.isLive) {
      // Load immediately from local cache; if cached while live, surface final-flags notice.
      const nextDataset: RawWarDataset = {
        attacks: cached.attacks,
        revives: cached.revives,
        ourFactionId: session.factionId,
        ourFactionName: session.factionName,
        opposingFactionId: war.opposingFactionId || cached.opposingFactionId,
        opposingFactionName: war.opposingFactionName || cached.opposingFactionName,
        memberRoles: rosterMaps.roles,
        memberNames: rosterMaps.names,
        warId: war.warId,
        from: war.start,
        to: war.end > 0 ? war.end : cached.to,
        isLive: false,
        warResult: resolveWarOutcome(war),
      };
      const savedPayout = await readSavedPayoutForWar(session.factionId, war.warId);
      setIsSampleDemo(false);
      setSampleWarTarget(null);
      setSelectedWarId(war.warId);
      setRawDataset(nextDataset);
      setSnapshotReport(null);
      setIsSnapshotSource(false);
      setActiveReportMeta({
        warId: war.warId,
        from: war.start,
        to: war.end > 0 ? war.end : cached.to,
        isLive: false,
        reportName: `War #${war.warId} vs ${war.opposingFactionName}`,
      });
      applyPayoutStateForWar(savedPayout);
      saveLastLoadedWarPointer({
        kind: 'war-cache',
        factionId: session.factionId,
        warId: war.warId,
      });
      setDeskNotice(
        cached.warEnded
          ? `Loaded finalized War #${war.warId} from saved browser data (${cached.attacks.length} attacks, ${cached.revives.length} revives).`
          : `Loaded saved War #${war.warId} (recorded while live). Click "Refresh final flags" to overwrite with Torn's finalized war flags.`,
      );
      if (options?.skipScrollReveal) {
        setWireDeskOpen(false);
      } else {
        revealLoadedReport();
      }
      return;
    }

    if (cached && war.isLive) {
      await runWarFetch({ mode: 'incremental', war, existingCache: cached });
      return;
    }

    await runWarFetch({ mode: 'full', war });
  };

  const handleIncrementalRefresh = async (war: RankedWarSummary) => {
    if (!session) return;
    const db = getDb();
    const cacheKey = buildWarCacheKey(session.factionId, war.warId);
    const cached = db.isStorageOptedIn()
      ? (warCacheMap.get(cacheKey) ?? (await db.getWarCache(cacheKey)))
      : null;

    const existingCache: CachedWarData | null =
      cached ??
      (rawDataset && rawDataset.warId === war.warId
        ? {
            key: cacheKey,
            factionId: session.factionId,
            warId: war.warId,
            opposingFactionId: rawDataset.opposingFactionId ?? null,
            opposingFactionName: rawDataset.opposingFactionName ?? war.opposingFactionName,
            from: rawDataset.from,
            to: rawDataset.to,
            warEnded: !war.isLive && war.end > 0,
            attacks: rawDataset.attacks,
            revives: rawDataset.revives,
            lastAttackTs: getMaxAttackTimestamp(rawDataset.attacks),
            lastReviveTs: getMaxReviveTimestamp(rawDataset.revives),
            updatedAt: Date.now(),
          }
        : null);

    await runWarFetch({
      mode: existingCache ? 'incremental' : 'full',
      war,
      existingCache,
    });
  };

  // ── Progressive chain report loader (non-blocking after war attacks/revives load) ──
  const loadWarChainsInBackground = useCallback(
    async (
      key: string,
      fromTs: number,
      toTs: number,
      existingState?: ProgressiveChainLoadState | null,
    ) => {
      chainAbortControllerRef.current?.abort();
      const controller = new AbortController();
      chainAbortControllerRef.current = controller;

      try {
        const summaries =
          existingState && existingState.entries.length > 0
            ? existingState.entries.map(e => e.summary)
            : await fetchFactionChains(
                key,
                { from: Math.max(1, fromTs - 86_400), to: toTs + 3_600 },
                { signal: controller.signal },
              );
        if (controller.signal.aborted) return;
        setWarChains(summaries);

        await loadChainsProgressively(key, summaries, {
          signal: controller.signal,
          previousState: existingState ?? undefined,
          onUpdate: nextState => {
            if (!controller.signal.aborted) {
              setChainLoadState(nextState);
            }
          },
        });
      } catch (err) {
        if (err instanceof TornApiError && err.kind === 'aborted') return;
        // Non-fatal: war report summary & hits remain visible even if chains fail to load.
      }
    },
    [],
  );

  const handleRetryFailedChains = useCallback(() => {
    const key = apiKeyInput.trim();
    if (!key || !rawDataset) return;
    void loadWarChainsInBackground(key, rawDataset.from, rawDataset.to, chainLoadState);
  }, [apiKeyInput, rawDataset, chainLoadState, loadWarChainsInBackground]);

  const handleLookupWarId = async (warId: number) => {
    const key = apiKeyInput.trim();
    if (!key || !session) {
      setWarIdLookupError('Connect with your Torn API key before looking up a War ID.');
      return;
    }
    setWarIdLookupError(null);
    setFetchError(null);
    try {
      const report = await fetchRankedWarReport(key, warId);
      const ours = report.factions.find(f => f.id === session.factionId) ?? report.factions[0];
      const opp = report.factions.find(f => f.id !== (ours?.id ?? session.factionId)) ?? report.factions[1];
      const summary: RankedWarSummary = {
        warId: report.warId,
        start: report.start,
        end: report.end,
        isLive: report.end === 0,
        target: 0,
        winnerId: report.winnerId,
        ourFactionId: ours?.id ?? session.factionId,
        ourFactionName: ours?.name ?? session.factionName,
        ourScore: ours?.score ?? 0,
        opposingFactionId: opp?.id ?? 0,
        opposingFactionName: opp?.name ?? 'Unknown opponent',
        opposingScore: opp?.score ?? 0,
      };
      setWars(prev => (prev.some(w => w.warId === summary.warId) ? prev : [summary, ...prev]));
      await handleSelectWar(summary);
      void loadWarChainsInBackground(key, summary.start, summary.end > 0 ? summary.end : Math.floor(Date.now() / 1000));
    } catch (err) {
      setWarIdLookupError(formatTornErrorGuidance(err));
    }
  };

  const handleRefreshFinalFlags = async (war: RankedWarSummary) => {
    await runWarFetch({ mode: 'full', war });
  };

  const handleFetchCustomRange = async (range: CustomWarRangeSelection) => {
    await runWarFetch({ mode: 'full', customRange: range });
    const key = apiKeyInput.trim();
    if (key) {
      void loadWarChainsInBackground(key, range.from, range.to);
    }
  };

  const handleCancelFetch = () => {
    abortControllerRef.current?.abort();
    chainAbortControllerRef.current?.abort();
  };

  // ── Scoring Rules live update & persistence ──
  const handleScoringConfigChange = (nextConfig: ScoringConfig) => {
    setScoringConfig(nextConfig);
    if (isSampleDemo) return;
    const factionId = session?.factionId ?? activeReport?.meta.ourFactionId;
    const db = getDb();
    if (factionId && db.isStorageOptedIn()) {
      void db.putScoringPreset(factionId, nextConfig);
    }
  };

  const handleResetScoringConfig = () => {
    const reset = createDefaultScoringConfig();
    handleScoringConfigChange(reset);
  };

  // ── Local Payout persistence ──
  const handlePayoutStateChange = useCallback(
    (nextState: LocalPayoutState) => {
      latestPayoutStateRef.current = nextState;
      if (isSampleDemo) return;
      const db = getDb();
      if (!db.isStorageOptedIn() || !activeReport) return;

      const factionId = activeReport.meta.ourFactionId;
      const warKey = resolveWarPayoutKey(activeReportMeta);

      void db.putPayoutState(buildSavedPayoutRecord(factionId, warKey, nextState));
    },
    [getDb, activeReport, activeReportMeta, isSampleDemo],
  );

  // ── One-Click Sample War Demo (in-memory only; never touches browser storage or real API key) ──
  const handleLoadSampleWar = useCallback(() => {
    abortControllerRef.current?.abort();
    chainAbortControllerRef.current?.abort();
    armoryAbortRef.current?.abort();
    lastWarRestoreStateRef.current = 'done';

    const sample = createSampleWarReportData();
    setImportError(null);
    setFetchError(null);
    setIsSampleDemo(true);
    setSampleWarTarget(sample.warTarget);
    setIsSnapshotSource(false);
    setSnapshotReport(null);
    setRawDataset(sample.rawDataset);
    setWarChains(sample.chains);
    setChainLoadState(null);
    setOutsideHitSelection(createDefaultOutsideHitSelection());
    setContributions(createDefaultIncludedContributions());
    setPayoutCutoffTs(null);
    setSelectedWarId(sample.rawDataset.warId);
    setActiveReportMeta({
      warId: sample.rawDataset.warId,
      from: sample.rawDataset.from,
      to: sample.rawDataset.to,
      isLive: false,
      reportName: null,
    });
    setScoringConfig(createDefaultScoringConfig());
    applyPayoutStateForWar(sample.payoutState);
    setArmoryWindowEvents(sample.armoryEvents);
    setArmoryWindowFromCache(false);
    setArmoryWindowLoading(false);
    setArmoryWindowError(null);
    setDeskNotice(null);
    revealLoadedReport();
  }, [applyPayoutStateForWar, revealLoadedReport]);

  const handleExitSampleWar = useCallback(() => {
    setIsSampleDemo(false);
    setSampleWarTarget(null);
    setRawDataset(null);
    setSnapshotReport(null);
    setIsSnapshotSource(false);
    setWarChains([]);
    setSelectedWarId(null);
    setActiveReportMeta({
      warId: null,
      from: null,
      to: null,
      isLive: false,
      reportName: null,
    });
    clearArmoryWindowState();
    setDeskNotice(null);
    setWireDeskOpen(true);
  }, [clearArmoryWindowState]);

  // ── Offline Backup File Import & Export ──
  const handleImportSnapshot = useCallback(
    (snapshot: WarReportSnapshot) => {
      lastWarRestoreStateRef.current = 'done';
      setIsSampleDemo(false);
      setSampleWarTarget(null);
      setImportError(null);
      setFetchError(null);
      setRawDataset(null);
      setSnapshotReport(snapshot.report);
      setIsSnapshotSource(true);

      const importedWarId = snapshot.report.provenance?.warId ?? null;
      setSelectedWarId(typeof importedWarId === 'number' ? importedWarId : null);
      setActiveReportMeta({
        warId: importedWarId,
        from: snapshot.report.provenance?.from ?? null,
        to: snapshot.report.provenance?.to ?? null,
        isLive: false,
        reportName: snapshot.report.report?.name ?? null,
      });

      setScoringConfig(toScoringConfig(snapshot.scoringConfig ?? null));

      applyPayoutStateForWar(snapshot.payoutState ?? null);
      setDeskNotice(
        `Opened saved war file (${ourFactionLabel(snapshot.report.meta)} vs. ${opponentFactionLabel(snapshot.report.meta)}).`,
      );
      revealLoadedReport();
    },
    [applyPayoutStateForWar, revealLoadedReport],
  );

  const handleWireDeskImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setImportError(null);
    try {
      const text = await file.text();
      const snapshot = parseReportSnapshot(text);
      handleImportSnapshot(snapshot);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Could not read that saved war file. Make sure you chose a valid war backup file.',
      );
    } finally {
      if (offlineFileInputRef.current) offlineFileInputRef.current.value = '';
    }
  };

  const handleExportSnapshot = () => {
    if (!activeReport) return;
    const warKey = activeReportMeta.warId ?? 'report';
    const snapshotPayoutState: SnapshotPayoutState = {
      factionId: activeReport.meta.ourFactionId,
      warId: warKey,
      financial: { ...latestPayoutStateRef.current.financial },
      overrides: { ...latestPayoutStateRef.current.overrides },
      bonuses: { ...latestPayoutStateRef.current.bonuses },
      enabledByMemberId: { ...latestPayoutStateRef.current.enabledByMemberId },
      paidByMemberId: { ...latestPayoutStateRef.current.paidByMemberId },
      updatedAt: Date.now(),
    };
    const { blob, filename } = createSnapshotBlob(
      {
        report: activeReport,
        scoringConfig,
        payoutState: snapshotPayoutState,
      },
      activeReportMeta.reportName ?? activeReport.meta.opposingFactionName,
    );
    triggerSnapshotDownload(blob, filename);
  };

  const saveButtonStatus = useMemo(
    () =>
      resolveSaveReportButtonState({
        activeReport,
        activeWarId: activeReportMeta.warId,
        activeReportName: activeReportMeta.reportName,
        isLive: activeReportMeta.isLive,
        scoringConfig,
        savedReports,
      }),
    [activeReport, activeReportMeta, scoringConfig, savedReports],
  );

  const activeRankedWarScore = useMemo<RankedWarScoreSummary | null>(() => {
    if (selectedWarId === null) return null;
    const matchedWar = wars.find(w => w.warId === selectedWarId);
    if (!matchedWar) return null;
    return {
      ourScore: matchedWar.ourScore,
      opposingScore: matchedWar.opposingScore,
      target: matchedWar.target,
      isLive: matchedWar.isLive,
    };
  }, [selectedWarId, wars]);

  const handleSaveCurrentReport = async () => {
    if (isSampleDemo) return;
    const db = getDb();
    if (!db.isStorageOptedIn() || !activeReport) return;
    const warKey = activeReportMeta.warId ?? Date.now();
    const id =
      saveButtonStatus.matchedRecord?.id ??
      `saved:${activeReport.meta.ourFactionId}:${warKey}`;
    const name =
      activeReportMeta.reportName ??
      `${ourFactionLabel(activeReport.meta)} vs ${opponentFactionLabel(activeReport.meta)}`;
    await db.putSavedReport({
      id,
      factionId: activeReport.meta.ourFactionId,
      warId: activeReportMeta.warId,
      name,
      report: activeReport,
      scoringConfig,
      updatedAt: Date.now(),
    });
    saveLastLoadedWarPointer({
      kind: 'saved-report',
      id,
      factionId: activeReport.meta.ourFactionId,
      warId: activeReportMeta.warId,
    });
    await refreshLocalIndex(session?.factionId);
    setDeskNotice(`Saved "${name}" in this browser.`);
  };

  const handleLoadSavedReport = async (
    record: SavedReportRecord,
    options?: { skipScrollReveal?: boolean },
  ) => {
    lastWarRestoreStateRef.current = 'done';
    setIsSampleDemo(false);
    setSampleWarTarget(null);
    const db = getDb();
    let hydratedRaw: RawWarDataset | null = null;
    if (record.warId !== null && db.isStorageOptedIn()) {
      const cached = await db.getWarCache(buildWarCacheKey(record.factionId, record.warId));
      if (cached) {
        const roles = new Map<number, string>(rosterMaps.roles);
        const names = new Map<number, string>(rosterMaps.names);
        for (const m of record.report.attacks.members) {
          if (!roles.has(m.attackerId) && m.rank) roles.set(m.attackerId, m.rank);
          if (!names.has(m.attackerId) && m.member) names.set(m.attackerId, m.member);
        }
        hydratedRaw = {
          attacks: cached.attacks,
          revives: cached.revives,
          ourFactionId: record.factionId,
          ourFactionName: record.report.meta.ourFactionName,
          opposingFactionId: cached.opposingFactionId,
          opposingFactionName: cached.opposingFactionName,
          memberRoles: roles,
          memberNames: names,
          warId: record.warId,
          from: cached.from,
          to: cached.to,
          isLive: !cached.warEnded,
          warResult: record.report.warResult ?? 'unknown',
        };
      }
    }

    const payoutWarKey = resolveWarPayoutKey({
      warId: record.warId,
      from: record.report.provenance?.from ?? null,
      to: record.report.provenance?.to ?? null,
      reportName: record.name,
      fallbackId: record.id,
    });
    const savedPayout = await readSavedPayoutForWar(record.factionId, payoutWarKey);

    const nextScoring = toScoringConfig(record.scoringConfig ?? null);
    setScoringConfig(nextScoring);

    if (hydratedRaw) {
      setRawDataset(hydratedRaw);
      setSnapshotReport(null);
      setIsSnapshotSource(false);
    } else {
      setRawDataset(null);
      setSnapshotReport(record.report);
      setIsSnapshotSource(true);
    }

    setSelectedWarId(typeof record.warId === 'number' ? record.warId : null);
    setActiveReportMeta({
      warId: record.warId,
      from: record.report.provenance?.from ?? null,
      to: record.report.provenance?.to ?? null,
      isLive: hydratedRaw ? hydratedRaw.isLive : false,
      reportName: record.name,
    });
    applyPayoutStateForWar(savedPayout);
    saveLastLoadedWarPointer({
      kind: 'saved-report',
      id: record.id,
      factionId: record.factionId,
      warId: record.warId,
    });
    setDeskNotice(`Loaded saved report "${record.name}".`);
    if (options?.skipScrollReveal) {
      setWireDeskOpen(false);
    } else {
      revealLoadedReport();
    }
  };

  const handleDeleteSavedReport = async (id: string) => {
    const db = getDb();
    await db.deleteSavedReport(id);
    const currentPointer = loadLastLoadedWarPointer();
    if (currentPointer?.kind === 'saved-report' && currentPointer.id === id) {
      clearLastLoadedWarPointer();
    }
    await refreshLocalIndex(session?.factionId);
  };

  // ── Restore last-loaded war when navigating back from /armory (or reloading tab) ──
  const restoreHandlersRef = useRef({
    handleSelectWar,
    handleLookupWarId,
    handleLoadSavedReport,
    loadWarChainsInBackground,
  });
  restoreHandlersRef.current = {
    handleSelectWar,
    handleLookupWarId,
    handleLoadSavedReport,
    loadWarChainsInBackground,
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (lastWarRestoreStateRef.current !== 'idle') return;

    const pointer = loadLastLoadedWarPointer();
    const currentHash = window.location.hash;
    if (
      !shouldRestoreLastLoadedWar({
        pointer,
        hash: currentHash,
        hasInitialReport,
        hasSharedSnapshot: Boolean(sharedSnapshot),
        hasSharedMovie: Boolean(sharedMovie),
      }) ||
      !pointer
    ) {
      lastWarRestoreStateRef.current = 'done';
      return;
    }

    const db = getDb();
    if (!db.isStorageOptedIn()) {
      if (pointer.kind === 'saved-report') {
        lastWarRestoreStateRef.current = 'done';
      }
      return;
    }

    let cancelled = false;
    lastWarRestoreStateRef.current = 'restoring';

    void (async () => {
      try {
        if (pointer.kind === 'saved-report') {
          const record = await db.getSavedReport(pointer.id);
          if (cancelled) return;
          if (record) {
            await restoreHandlersRef.current.handleLoadSavedReport(record, {
              skipScrollReveal: true,
            });
          } else {
            clearLastLoadedWarPointer();
          }
          lastWarRestoreStateRef.current = 'done';
          return;
        }

        const cacheKey = buildWarCacheKey(pointer.factionId, pointer.warId);
        const [cached, savedRecord] = await Promise.all([
          db.getWarCache(cacheKey),
          db.getSavedReport(`war:${pointer.factionId}:${pointer.warId}`),
        ]);
        if (cancelled) return;

        if (cached) {
          const roles = new Map<number, string>();
          const names = new Map<number, string>();
          for (const m of savedRecord?.report.attacks.members ?? []) {
            if (m.rank) roles.set(m.attackerId, m.rank);
            if (m.member) names.set(m.attackerId, m.member);
          }
          const nextDataset: RawWarDataset = {
            attacks: cached.attacks,
            revives: cached.revives,
            ourFactionId: cached.factionId,
            ourFactionName: savedRecord?.report.meta.ourFactionName,
            opposingFactionId: cached.opposingFactionId,
            opposingFactionName: cached.opposingFactionName,
            memberRoles: roles,
            memberNames: names,
            warId: pointer.warId,
            from: cached.from,
            to: cached.to,
            isLive: !cached.warEnded,
            warResult: savedRecord?.report.warResult ?? 'unknown',
          };
          const savedPayout = await readSavedPayoutForWar(pointer.factionId, pointer.warId);
          if (cancelled) return;

          if (savedRecord?.scoringConfig) {
            setScoringConfig(toScoringConfig(savedRecord.scoringConfig));
          }
          setSelectedWarId(pointer.warId);
          setRawDataset(nextDataset);
          setSnapshotReport(null);
          setIsSnapshotSource(false);
          setActiveReportMeta({
            warId: pointer.warId,
            from: cached.from,
            to: cached.to,
            isLive: !cached.warEnded,
            reportName:
              savedRecord?.name ??
              `War #${pointer.warId} vs ${cached.opposingFactionName}`,
          });
          applyPayoutStateForWar(savedPayout);
          setWireDeskOpen(false);
          lastWarRestoreStateRef.current = 'done';
          return;
        }

        if (savedRecord) {
          await restoreHandlersRef.current.handleLoadSavedReport(savedRecord, {
            skipScrollReveal: true,
          });
          lastWarRestoreStateRef.current = 'done';
          return;
        }

        // Not cached locally yet; wait for auto-reconnect wars list to restore live war ID.
        lastWarRestoreStateRef.current = 'idle';
      } catch {
        if (!cancelled) {
          lastWarRestoreStateRef.current = 'idle';
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    applyPayoutStateForWar,
    getDb,
    hasInitialReport,
    readSavedPayoutForWar,
    sharedMovie,
    sharedSnapshot,
  ]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (lastWarRestoreStateRef.current !== 'idle') return;
    if (hasActiveReport || !session || isConnecting) return;

    const key = apiKeyInput.trim();
    if (!key) return;

    const pointer = loadLastLoadedWarPointer();
    if (
      !shouldRestoreLastLoadedWar({
        pointer,
        hash: window.location.hash,
        hasInitialReport,
        hasSharedSnapshot: Boolean(sharedSnapshot),
        hasSharedMovie: Boolean(sharedMovie),
      }) ||
      !pointer ||
      pointer.kind !== 'war-cache' ||
      pointer.factionId !== session.factionId
    ) {
      return;
    }

    if (wars.length === 0) return;

    lastWarRestoreStateRef.current = 'restoring';
    const matchedWar = wars.find(w => w.warId === pointer.warId);
    if (matchedWar) {
      void restoreHandlersRef.current
        .handleSelectWar(matchedWar, { skipScrollReveal: true })
        .then(() => {
          void restoreHandlersRef.current.loadWarChainsInBackground(
            key,
            matchedWar.start,
            matchedWar.end > 0 ? matchedWar.end : Math.floor(Date.now() / 1000),
          );
        })
        .finally(() => {
          lastWarRestoreStateRef.current = 'done';
        });
    } else {
      void restoreHandlersRef.current.handleLookupWarId(pointer.warId).finally(() => {
        lastWarRestoreStateRef.current = 'done';
      });
    }
  }, [
    apiKeyInput,
    hasActiveReport,
    hasInitialReport,
    isConnecting,
    session,
    sharedMovie,
    sharedSnapshot,
    wars,
  ]);

  // ── Export CSV & Discord Dispatch Copy ──
  const handleExportAttacksCsv = () => {
    if (!displayReport) return;
    const { blob, filename } = buildWarCsvExport(displayReport, activeReportMeta.reportName, 'attacks');
    downloadCsv(blob, filename);
  };

  const handleExportRevivesCsv = () => {
    if (!activeReport) return;
    const { blob, filename } = buildWarCsvExport(activeReport, activeReportMeta.reportName, 'revives');
    downloadCsv(blob, filename);
  };

  const handleCopyDiscordChunk = async (chunkIndex: number) => {
    if (!discordDispatch) return;
    const text = discordDispatch.chunks[chunkIndex];
    if (!text) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopiedChunkIndex(chunkIndex);
        if (copyResetTimerRef.current) clearTimeout(copyResetTimerRef.current);
        copyResetTimerRef.current = setTimeout(() => setCopiedChunkIndex(null), 2500);
      } else {
        setDiscordPreviewOpen(true);
      }
    } catch {
      setDiscordPreviewOpen(true);
    }
  };

  // ── Derived Display Strings ──
  const activeFactionLabel = activeReport
    ? ourFactionLabel(activeReport.meta)
    : session
      ? session.factionName
      : 'Ready to Load a War';

  const activeOpponentLabel = activeReport
    ? opponentFactionLabel(activeReport.meta)
    : null;

  const editionStampLabel = !activeReport
    ? null
    : activeReportMeta.isLive
      ? 'LIVE'
      : isSnapshotSource
        ? 'SNAPSHOT'
        : 'FINAL';

  const outcomeStampLabel = formatWarOutcomeStamp(activeReport?.warResult);
  const isWireDeskExpanded = !activeReport || wireDeskOpen;

  const payoutContextKey = activeReport
    ? buildPayoutSectionKey(
        activeReport.meta.ourFactionId,
        activeReportMeta,
        payoutHydrationVersion,
      )
    : 'none';

  const displayedAccolades = showAllAccolades ? accolades : accolades.slice(0, 6);

  if (sharedMovie) {
    const exitSharedMovie = () => {
      setSharedMovie(null);
      setSharedMovieError(null);
      if (typeof window !== 'undefined' && window.history?.replaceState) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    };
    return (
      <div className="news-entry space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--theme-separator)]">
          <span className="dispatch-stamp">Shared Newsreel Edition</span>
          <button
            type="button"
            onClick={exitSharedMovie}
            className={`btn btn-outline btn-xs min-h-9 ${tableControlFocus}`}
          >
            Open Full War Ledger &rarr;
          </button>
        </div>
        <WarMoviePlayer
          movieInput={sharedMovie.movieInput}
          baseUrl={baseUrl}
          sharedNotice={
            sharedMovie.isHighlightsEdition
              ? `Watching a shared Highlights War Movie (${sharedMovie.includedHitCount.toLocaleString('en-US')} of ${sharedMovie.originalHitCount.toLocaleString('en-US')} hits).`
              : `Watching a shared War Movie (${sharedMovie.includedHitCount.toLocaleString('en-US')} hits — no Torn API key needed).`
          }
        />
      </div>
    );
  }

  if (sharedSnapshot) {
    return (
      <div className="news-entry">
        <SharedSnapshotView
          snapshot={sharedSnapshot}
          onExit={() => {
            setSharedSnapshot(null);
            if (typeof window !== 'undefined' && window.history?.replaceState) {
              window.history.replaceState(null, '', window.location.pathname + window.location.search);
            }
          }}
        />
      </div>
    );
  }

  return (
    <div>
      {/* Hidden shared file input for opening a saved war backup file */}
      <input
        ref={offlineFileInputRef}
        id={offlineImportId}
        type="file"
        accept=".json,application/json"
        className="sr-only"
        onChange={event => void handleWireDeskImportFile(event)}
        aria-label="Open a saved war backup file"
      />

      {/* ── Edition Folio & Dateline Strip ── */}
      <section
        aria-label="Edition status and workspace controls"
        className="news-folio-bar"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          {activeReport ? (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0 text-xs theme-text-muted">
              {session ? (
                <span className="inline-flex items-center gap-1.5 text-success font-medium">
                  <span className="w-2 h-2 rounded-full bg-success inline-block" aria-hidden="true" />
                  Connected: {session.userName} ({session.factionName})
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-base-content/40 inline-block" aria-hidden="true" />
                  {isSampleDemo ? 'Sample demo war' : isSnapshotSource ? 'Offline backup file' : 'Not connected'}
                </span>
              )}
              {storageOptedIn && savedReports.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="ledger-num">
                    {savedReports.length} saved {savedReports.length === 1 ? 'report' : 'reports'}
                  </span>
                </>
              )}
            </div>
          ) : (
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-sm sm:text-base text-base-content">
                  {activeFactionLabel}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs theme-text-muted">
                <span className="ledger-num">
                  Connect your Torn API key or open a saved war backup file.
                </span>
                {session ? (
                  <span className="inline-flex items-center gap-1.5 text-success font-medium">
                    <span className="w-2 h-2 rounded-full bg-success inline-block" aria-hidden="true" />
                    Connected: {session.userName} ({session.factionName})
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-base-content/40 inline-block" aria-hidden="true" />
                    Not connected
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {activeReport && (
              <button
                type="button"
                className={`btn btn-sm btn-outline min-h-11 shrink-0 ${tableControlFocus}`}
                aria-expanded={isWireDeskExpanded}
                aria-controls={wireDeskBodyId}
                onClick={() => setWireDeskOpen(open => !open)}
              >
                {isWireDeskExpanded ? 'Hide Connection' : 'Change War / Connection'}
              </button>
            )}
            <button
              ref={privacyTriggerRef}
              type="button"
              className={`btn btn-sm btn-outline min-h-11 gap-2 ${tableControlFocus}`}
              aria-expanded={privacyOpen}
              aria-controls={privacyDrawerId}
              onClick={() => setPrivacyOpen(open => !open)}
            >
              <Icon name="settings" />
              <span>Privacy &amp; Storage</span>
              <span
                className={`badge badge-xs ${storageOptedIn ? 'badge-success' : 'badge-ghost'}`}
              >
                {storageOptedIn ? 'Browser saved' : 'Temporary'}
              </span>
            </button>
          </div>
        </div>

        {!isWireDeskExpanded && (deskNotice || sharedMovieError) && (
          <div className="mt-1.5 space-y-1">
            {deskNotice && (
              <p role="status" aria-live="polite" className="text-xs theme-text-muted">
                {deskNotice}
              </p>
            )}
            {sharedMovieError && (
              <div role="alert" className="news-clipping border-error text-xs text-error">
                {sharedMovieError}
              </div>
            )}
          </div>
        )}
      </section>

      {/* ── Collapsible Privacy, Storage & Snapshots Entry ── */}
      {privacyOpen && (
        <div id={privacyDrawerId} className="news-entry bg-base-200/35">
          <PrivacyStorageControls
            storageOptedIn={storageOptedIn}
            storagePersisted={storagePersisted}
            onToggleStorageOptIn={handleToggleStorageOptIn}
            rememberApiKey={rememberApiKey}
            apiKeyMode={apiKeyMode}
            hasApiKey={Boolean(apiKeyInput.trim())}
            onToggleRememberApiKey={handleToggleRememberApiKey}
            onForgetApiKey={handleForgetApiKey}
            onClearAllLocalData={handleClearAllLocalData}
            canExportSnapshot={Boolean(activeReport)}
            onExportSnapshot={handleExportSnapshot}
            onImportSnapshot={handleImportSnapshot}
            onClose={() => {
              setPrivacyOpen(false);
              privacyTriggerRef.current?.focus();
            }}
          />
        </div>
      )}

      {/* ── News Entry 1: Wire Desk (API Connection, Offline Archive & War Picker) ── */}
      {isWireDeskExpanded && (
        <section
          aria-labelledby={wireHeadingId}
          className="news-entry space-y-5"
        >
            <div className="news-entry-header">
              <div className="space-y-1">
                <h2 id={wireHeadingId} className="theme-section-title">Connect &amp; Pick a War</h2>
                <p className="news-byline">
                  Direct Connection to Torn · Your Key Never Leaves Your Browser
                </p>
              </div>

              {session && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="badge badge-outline badge-sm ledger-num">
                    {roster.length} roster members
                  </span>
                  <span className="badge badge-ghost badge-sm">
                    {apiKeyMode === 'device' ? 'Key remembered on device' : 'Key in session only'}
                  </span>
                  <button
                    type="button"
                    className={`btn btn-sm min-h-11 ${
                      armoryTrackingEnabled ? 'btn-primary btn-outline' : 'btn-ghost'
                    } ${tableControlFocus}`}
                    aria-pressed={armoryTrackingEnabled}
                    onClick={() => setArmoryTrackingEnabled(!armoryTrackingEnabled)}
                  >
                    Armory Tracking: {armoryTrackingEnabled ? 'On' : 'Off'}
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm btn-ghost min-h-11 gap-1.5 ${tableControlFocus}`}
                    onClick={() => void handleReloadWars()}
                    disabled={isConnecting || isFetching}
                  >
                    <Icon name="refresh" />
                    <span>Reload Wars</span>
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm btn-outline min-h-11 ${tableControlFocus}`}
                    onClick={() => offlineFileInputRef.current?.click()}
                  >
                    Open War File
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm btn-error btn-outline min-h-11 ${tableControlFocus}`}
                    onClick={handleForgetApiKey}
                  >
                    Disconnect / Forget Key
                  </button>
                </div>
              )}
            </div>

            <div id={wireDeskBodyId} className="space-y-5">
              {!session ? (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-2 items-start">
                  {/* Column 1: API Key Wire Dispatch */}
                  <ApiKeyConnectForm
                    apiKey={apiKeyInput}
                    rememberApiKey={rememberApiKey}
                    apiKeyMode={apiKeyMode}
                    isConnecting={isConnecting}
                    error={
                      connectionError
                        ? connectionNeedsScopedKey
                          ? { kind: 'no_faction_access', message: connectionError }
                          : connectionError
                        : null
                    }
                    heading="Connect with Your Torn API Key"
                    description="Needs a Limited Access key with faction access to load wars, members, hits, assists, and revives."
                    onApiKeyChange={setApiKeyInput}
                    onRememberChange={handleToggleRememberApiKey}
                    onConnect={async (key, remember) => {
                      autoConnectStateRef.current = 'done';
                      await connectWithKey(key, remember);
                    }}
                    onForget={handleForgetApiKey}
                    armoryTrackingEnabled={armoryTrackingEnabled}
                    onArmoryTrackingChange={setArmoryTrackingEnabled}
                    storageOptedIn={storageOptedIn}
                    onToggleStorageOptIn={handleToggleStorageOptIn}
                    className="lg:col-span-7"
                  />

                  {/* Column 2: Sample War Demo & Offline Backup Clipping */}
                  <div className="lg:col-span-5 flex flex-col gap-4 self-start">
                    <div className="news-tearout self-start flex flex-col gap-4 w-full">
                      <div className="space-y-2">
                        <h3 className="text-lg font-bold text-base-content">
                          Try a Sample War First
                        </h3>
                        <p className="news-deck">
                          Explore a full sample war report, charts, payouts, and war movie — no API key needed.
                        </p>
                      </div>

                      <button
                        type="button"
                        className={`btn btn-secondary w-full min-h-11 gap-2 ${tableControlFocus}`}
                        onClick={handleLoadSampleWar}
                      >
                        <Icon name="swords" />
                        <span>Try Sample War</span>
                      </button>
                    </div>

                    <div className="news-tearout self-start flex flex-col gap-4 w-full">
                      <div className="space-y-2">
                        <h3 className="text-lg font-bold text-base-content">
                          Open a Saved War File (Offline)
                        </h3>
                        <p className="news-deck">
                          Open a saved war backup file right in your browser — no API key needed. View stats, copy Discord summaries or spreadsheets, and work out payouts offline.
                        </p>
                      </div>

                      <div className="space-y-2">
                        <button
                          type="button"
                          className={`btn btn-outline w-full min-h-11 gap-2 ${tableControlFocus}`}
                          onClick={() => offlineFileInputRef.current?.click()}
                        >
                          <Icon name="book" />
                          <span>Open Saved War File</span>
                        </button>
                        {importError && (
                          <div role="alert" className="news-clipping border-error text-xs text-error">
                            {importError}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-4 pt-3 border-t border-[var(--theme-separator)]">
                  {connectionError && (
                    <div role="alert" className="news-clipping border-error text-sm text-error">
                      {connectionError}
                    </div>
                  )}
                  {importError && (
                    <div role="alert" className="news-clipping border-error text-sm text-error">
                      {importError}
                    </div>
                  )}
                  {fetchError && (
                    <div role="alert" className="news-clipping border-error text-sm text-error">
                      {fetchError}
                    </div>
                  )}

                  {isConnecting && wars.length === 0 ? (
                    <div
                      role="status"
                      aria-live="polite"
                      className="news-clipping flex items-center gap-3 text-sm"
                    >
                      <span className="loading loading-spinner loading-sm text-primary" aria-hidden="true" />
                      <span>Loading your faction&apos;s Ranked Wars and member list from Torn…</span>
                    </div>
                  ) : (
                    <WarPickerPanel
                      wars={wars}
                      selectedWarId={selectedWarId}
                      onSelectWar={war => {
                        void handleSelectWar(war).then(() => {
                          const key = apiKeyInput.trim();
                          if (key) {
                            void loadWarChainsInBackground(
                              key,
                              war.start,
                              war.end > 0 ? war.end : Math.floor(Date.now() / 1000),
                            );
                          }
                        });
                      }}
                      onLookupWarId={warId => void handleLookupWarId(warId)}
                      warIdError={warIdLookupError}
                      onFetchCustomRange={range => void handleFetchCustomRange(range)}
                      onIncrementalRefresh={war => void handleIncrementalRefresh(war)}
                      onRefreshFinalFlags={war => void handleRefreshFinalFlags(war)}
                      cachedWarIds={cachedWarIds}
                      needsFinalRefreshWarIds={needsFinalRefreshWarIds}
                      isFetching={isFetching}
                      progress={fetchProgress}
                      onCancelFetch={handleCancelFetch}
                    />
                  )}
                </div>
              )}

              {/* Saved Reports Switcher (when opt-in storage is enabled & saved reports exist) */}
              {storageOptedIn && savedReports.length > 0 && (
                <div className="pt-4 border-t border-[var(--theme-separator)] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="news-byline">
                      Saved Reports in This Browser ({savedReports.length})
                    </h3>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {savedReports.map(rec => (
                      <div
                        key={rec.id}
                        className="inline-flex items-center border border-[var(--theme-separator)] bg-base-300/50"
                      >
                        <button
                          type="button"
                          className={`btn btn-xs btn-ghost min-h-11 px-3 ${tableControlFocus}`}
                          onClick={() => void handleLoadSavedReport(rec)}
                        >
                          {rec.name}
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete saved report ${rec.name}`}
                          className={`btn btn-xs btn-ghost text-error min-h-11 px-2 ${tableControlFocus}`}
                          onClick={() => void handleDeleteSavedReport(rec.id)}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {deskNotice && (
                <p role="status" aria-live="polite" className="text-xs theme-text-muted">
                  {deskNotice}
                </p>
              )}
              {sharedMovieError && (
                <div role="alert" className="news-clipping border-error text-xs text-error">
                  {sharedMovieError}
                </div>
              )}
            </div>
        </section>
      )}

      {/* ── Front-Page Broadsheet Report Workspace ── */}
      {activeReport && kpis && (
        <article ref={reportArticleRef} aria-label="War Dispatch Ledger">
          {isSampleDemo && (
            <div
              role="status"
              aria-live="polite"
              className="px-4 sm:px-8 py-3 border-b border-[var(--theme-separator)] bg-warning/15 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="dispatch-stamp">Sample Demo War</span>
                <p className="text-sm font-medium text-base-content">
                  Viewing a sample war report with fictional faction data.
                </p>
              </div>
              <button
                type="button"
                className={`btn btn-sm btn-primary min-h-11 shrink-0 ${tableControlFocus}`}
                onClick={handleExitSampleWar}
              >
                Connect Your Real Faction
              </button>
            </div>
          )}

          {/* Compact War Headline & Matchup Banner (single source of war title, ID, dates & stamps) */}
          <header className="px-4 sm:px-8 py-3 sm:py-4 border-b border-[var(--theme-separator)]">
            <div className="flex flex-wrap items-start justify-between gap-2 sm:gap-3">
              <div className="space-y-1 min-w-0">
                <h1 className="text-xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-base-content">
                  {activeFactionLabel} vs. {activeOpponentLabel}
                </h1>
                <p className="news-byline">
                  {activeReportMeta.warId !== null ? `Ranked War #${String(activeReportMeta.warId)} · ` : ''}
                  {formatEditionWindow(
                    activeReportMeta.from,
                    activeReportMeta.to,
                    activeReportMeta.isLive,
                  )}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
                {editionStampLabel && (
                  <span
                    className={
                      editionStampLabel === 'LIVE'
                        ? 'dispatch-stamp dispatch-stamp-solid'
                        : 'dispatch-stamp'
                    }
                  >
                    {editionStampLabel}
                  </span>
                )}
                {outcomeStampLabel && (
                  <span
                    className={`dispatch-stamp tabular-nums ${
                      activeReport.warResult === 'victory'
                        ? 'border-success text-success'
                        : activeReport.warResult === 'defeat'
                          ? 'border-warning text-warning'
                          : 'border-base-content/50 text-base-content'
                    }`}
                  >
                    {outcomeStampLabel}
                  </span>
                )}
              </div>
            </div>
          </header>

          {/* Non-sticky scroll sentinel positioned immediately above the tab bar */}
          <div ref={tabBarAnchorRef} aria-hidden="true" />

          {/* Accessible Tab Bar (non-sticky on mobile < 640px so scrolling stays clear; sticky on >= 640px) */}
          <div className="war-report-nav static! sm:sticky! sm:top-0! z-20">
            <div
              role="tablist"
              aria-label="War report sections"
              className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-px bg-[var(--theme-separator)] w-full"
            >
              {WAR_REPORT_TABS.map((tab) => {
                const isActive = activeTab === tab.id;
                const tabId = getWarReportTabElementId(tab.id);
                const panelId = getWarReportPanelElementId(tab.id);
                return (
                  <button
                    key={tab.id}
                    ref={el => {
                      tabRefs.current[tab.id] = el;
                    }}
                    type="button"
                    role="tab"
                    id={tabId}
                    aria-selected={isActive}
                    aria-controls={panelId}
                    tabIndex={isActive ? 0 : -1}
                    className={`flex items-center justify-center min-h-11 px-2.5 py-2 text-center font-[var(--theme-font-mono)] text-xs tracking-[0.04em] uppercase break-words [overflow-wrap:anywhere] min-w-0 cursor-pointer transition-colors duration-150 border-b-[3px] ${
                      isActive
                        ? 'bg-primary text-primary-content font-bold border-b-accent'
                        : 'bg-base-100 text-base-content font-semibold border-b-transparent hover:bg-base-300'
                    } ${tableControlFocus}`}
                    onClick={() => handleSelectTab(tab.id)}
                    onKeyDown={event => handleTabKeyDown(event, tab.id)}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tab Panel 1: Overview & Awards */}
          {activeTab === 'overview' && (
            <section
              role="tabpanel"
              id={getWarReportPanelElementId('overview')}
              aria-labelledby={getWarReportTabElementId('overview')}
              tabIndex={0}
              className="news-entry border-t-0 relative z-0 pt-5 sm:pt-6 scroll-mt-24 sm:scroll-mt-16 space-y-6 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--theme-focus)]"
            >
              {isSnapshotSource && (
                <div
                  role="note"
                  className="news-clipping text-xs theme-text-muted"
                >
                  Viewing a saved war backup. Exports, Discord copy, and payout math all work; connect your Torn API key to reload full fight logs if you want to change scoring rules live.
                </div>
              )}

              {/* Executive Summary: Headline Figures, Top Performers, Needs Attention & Formula */}
              <OverviewExecutiveSummary
                report={activeReport}
                scoringConfig={scoringConfig}
                rankedWarScore={activeRankedWarScore}
              />

              {/* Front-Page Newspaper Box-Score Combat & Support Breakdown */}
              <dl
                aria-label="Front-page war combat and support breakdown"
                className="news-box-score"
              >
                <div className="news-box-score-cell space-y-1">
                  <dt className="news-byline">War Wins</dt>
                  <dd className="text-2xl sm:text-3xl font-bold text-base-content ledger-num">
                    {kpis.warWins.toLocaleString()}
                  </dd>
                  <dd className="text-xs theme-text-muted ledger-num">
                    {kpis.totalWarAttempts.toLocaleString()} war attempts
                  </dd>
                </div>

                <div className="news-box-score-cell space-y-1">
                  <dt className="news-byline">Verified Assists</dt>
                  <dd className="text-2xl sm:text-3xl font-bold text-base-content ledger-num">
                    {kpis.verifiedAssists.toLocaleString()}
                  </dd>
                  <dd className="text-xs theme-text-muted ledger-num">
                    {kpis.unverifiedAssists.toLocaleString()} unverified
                  </dd>
                </div>

                <div className="news-box-score-cell space-y-1">
                  <dt className="news-byline">War Losses</dt>
                  <dd className="text-2xl sm:text-3xl font-bold text-error ledger-num">
                    {kpis.warLosses.toLocaleString()}
                  </dd>
                  <dd className="text-xs theme-text-muted ledger-num">
                    {kpis.enemyHitsTaken.toLocaleString()} hits taken
                  </dd>
                </div>

                <div className="news-box-score-cell space-y-1">
                  <dt className="news-byline">Valid Outside Hits</dt>
                  <dd className="text-2xl sm:text-3xl font-bold text-base-content ledger-num">
                    {kpis.validOutside.toLocaleString()}
                  </dd>
                  <dd className="text-xs theme-text-muted ledger-num">
                    Chain-qualified hits
                  </dd>
                </div>

                <div className="news-box-score-cell space-y-1">
                  <dt className="news-byline">Friendly / Enemy Revives</dt>
                  <dd className="text-2xl sm:text-3xl font-bold text-success ledger-num">
                    {kpis.friendlyRevives.toLocaleString()} / {kpis.enemyRevives.toLocaleString()}
                  </dd>
                  <dd className="text-xs theme-text-muted ledger-num">
                    {kpis.outsideRevives > 0
                      ? `Outside revives: ${kpis.outsideRevives.toLocaleString()}`
                      : 'Successful revives'}
                  </dd>
                </div>

                <div className="news-box-score-cell space-y-1">
                  <dt className="news-byline">Hospitalized Teammates</dt>
                  <dd className="text-2xl sm:text-3xl font-bold text-base-content ledger-num">
                    {(activeReport.meta.totalDefensiveHosps ?? 0).toLocaleString()}
                  </dd>
                  <dd className="text-xs theme-text-muted ledger-num">
                    Friendly hosps
                  </dd>
                </div>
              </dl>

              {/* Wire Room Export Desk */}
              <div className="pt-5 border-t border-[var(--theme-separator)] space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <h2 className="text-lg font-bold text-base-content">Share &amp; Export This Report</h2>
                  {discordDispatch && (
                    <span className="news-byline">
                      Discord dispatch: {discordDispatch.chunks.length === 1
                        ? `${discordDispatch.chunks[0].length.toLocaleString()} / 2,000 chars`
                        : `${discordDispatch.chunks.length} parts (each ≤ 2,000 chars)`}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {discordDispatch && discordDispatch.chunks.length === 1 ? (
                    <button
                      type="button"
                      className={`btn btn-primary btn-sm min-h-11 gap-1.5 ${tableControlFocus}`}
                      onClick={() => void handleCopyDiscordChunk(0)}
                    >
                      <Icon name={copiedChunkIndex === 0 ? 'check' : 'letters'} />
                      <span>{copiedChunkIndex === 0 ? 'Copied Dispatch!' : 'Copy Discord Dispatch'}</span>
                    </button>
                  ) : (
                    discordDispatch?.chunks.map((_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        className={`btn btn-primary btn-sm min-h-11 gap-1.5 ${tableControlFocus}`}
                        onClick={() => void handleCopyDiscordChunk(idx)}
                      >
                        <Icon name={copiedChunkIndex === idx ? 'check' : 'letters'} />
                        <span>
                          {copiedChunkIndex === idx
                            ? `Copied Part ${idx + 1}/${discordDispatch.chunks.length}`
                            : `Copy Part ${idx + 1}/${discordDispatch.chunks.length}`}
                        </span>
                      </button>
                    ))
                  )}

                  {discordDispatch && (
                    <button
                      type="button"
                      className={`btn btn-outline btn-sm min-h-11 ${tableControlFocus}`}
                      aria-expanded={discordPreviewOpen}
                      onClick={() => setDiscordPreviewOpen(prev => !prev)}
                    >
                      {discordPreviewOpen ? 'Hide Discord Preview' : 'Preview Discord'}
                    </button>
                  )}

                  <button
                    type="button"
                    className={`btn btn-outline btn-sm min-h-11 gap-1.5 ${tableControlFocus}`}
                    onClick={handleExportAttacksCsv}
                  >
                    <Icon name="download" />
                    <span>Export Attacks CSV</span>
                  </button>

                  <button
                    type="button"
                    className={`btn btn-outline btn-sm min-h-11 gap-1.5 ${tableControlFocus}`}
                    onClick={handleExportRevivesCsv}
                  >
                    <Icon name="download" />
                    <span>Export Revives CSV</span>
                  </button>

                  <button
                    type="button"
                    className={`btn btn-outline btn-sm min-h-11 gap-1.5 ${tableControlFocus}`}
                    onClick={handleExportSnapshot}
                  >
                    <Icon name="download" />
                    <span>Save War Backup File</span>
                  </button>

                  {storageOptedIn && (
                    <button
                      type="button"
                      className={`btn btn-outline btn-sm min-h-11 gap-1.5 ${
                        saveButtonStatus.state === 'saved' ? 'border-success text-success' : ''
                      } ${tableControlFocus}`}
                      onClick={() => void handleSaveCurrentReport()}
                    >
                      <Icon name={saveButtonStatus.state === 'saved' ? 'check' : 'book'} />
                      <span>{saveButtonStatus.label}</span>
                    </button>
                  )}
                </div>

                {discordPreviewOpen && discordDispatch && (
                  <div className="space-y-3 pt-2">
                    {discordDispatch.chunks.map((chunk, idx) => (
                      <div
                        key={idx}
                        className="news-clipping space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2 news-byline">
                          <span>
                            Part {idx + 1} of {discordDispatch.chunks.length} ({chunk.length.toLocaleString()} chars)
                          </span>
                          <button
                            type="button"
                            className={`btn btn-xs btn-outline min-h-8 ${tableControlFocus}`}
                            onClick={() => void handleCopyDiscordChunk(idx)}
                          >
                            {copiedChunkIndex === idx ? 'Copied!' : 'Copy'}
                          </button>
                        </div>
                        <pre className="overflow-x-auto text-xs ledger-num whitespace-pre text-base-content leading-relaxed">
                          {chunk}
                        </pre>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Front-Page Honors & Editorial Briefs */}
              {accolades.length > 0 && (
                <div className="pt-5 border-t border-[var(--theme-separator)] space-y-3">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div className="space-y-0.5">
                      <h2 className="text-lg font-bold text-base-content">
                        Front-Page War Awards ({effectiveAccoladeOutcome === 'victory' ? 'Victory' : 'Defeat'})
                      </h2>
                      <p className="news-deck text-sm">
                        Top player awards based on war hits, assists, and revives.
                      </p>
                    </div>

                    {(!activeReport.warResult || activeReport.warResult === 'unknown') && (
                      <div className="join" role="group" aria-label="Preview accolades by war outcome">
                        <button
                          type="button"
                          className={`btn btn-xs join-item min-h-9 ${
                            accoladePreviewOutcome === 'victory' ? 'btn-primary' : 'btn-outline'
                          }`}
                          aria-pressed={accoladePreviewOutcome === 'victory'}
                          onClick={() => setAccoladePreviewOutcome('victory')}
                        >
                          Victory Preview
                        </button>
                        <button
                          type="button"
                          className={`btn btn-xs join-item min-h-9 ${
                            accoladePreviewOutcome === 'defeat' ? 'btn-warning' : 'btn-outline'
                          }`}
                          aria-pressed={accoladePreviewOutcome === 'defeat'}
                          onClick={() => setAccoladePreviewOutcome('defeat')}
                        >
                          Defeat Preview
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="news-briefs-grid">
                    {displayedAccolades.map(member => {
                      const topAward = member.assigned[0] ?? member.applicable[0];
                      if (!topAward) return null;
                      return (
                        <div
                          key={member.memberId}
                          className="news-brief flex items-start gap-3"
                        >
                          <AccoladeMark accoladeId={topAward.id} />
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex items-baseline justify-between gap-2">
                              <h3 className="text-base font-bold text-base-content leading-snug">
                                {topAward.title}
                              </h3>
                              <span className="news-byline shrink-0">
                                {member.memberName}
                              </span>
                            </div>
                            <p className="text-xs ledger-num theme-text-muted">
                              <strong className="text-base-content font-semibold">{topAward.statLabel}</strong>
                              {' · '}
                              <span>{topAward.metric}</span>
                            </p>
                            <p className="theme-prose text-sm text-base-content/95 leading-snug">
                              {topAward.description}
                            </p>
                            {member.assigned.length > 1 && (
                              <div className="flex flex-wrap gap-1 pt-1">
                                {member.assigned.slice(1).map(extra => {
                                  const badgeSummary = `${extra.title}: ${extra.metric} (${extra.statLabel})`;
                                  return (
                                    <span
                                      key={extra.id}
                                      title={`${badgeSummary} — ${extra.description}`}
                                      aria-label={badgeSummary}
                                      className="badge badge-outline badge-xs cursor-help"
                                    >
                                      +{extra.title}
                                    </span>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {accolades.length > 6 && (
                    <button
                      type="button"
                      className={`btn btn-xs btn-ghost min-h-9 ${tableControlFocus}`}
                      onClick={() => setShowAllAccolades(prev => !prev)}
                    >
                      {showAllAccolades
                        ? 'Show fewer awards'
                        : `Show all ${accolades.length} recipients`}
                    </button>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Tab Panel 2: Charts */}
          {activeTab === 'charts' && (
            <section
              role="tabpanel"
              id={getWarReportPanelElementId('charts')}
              aria-labelledby={getWarReportTabElementId('charts')}
              tabIndex={0}
              className="news-entry border-t-0 relative z-0 pt-5 sm:pt-6 scroll-mt-24 sm:scroll-mt-16 space-y-5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--theme-focus)]"
            >
              <div className="news-entry-header">
                <div className="space-y-1">
                  <h2 className="theme-section-title">War Charts</h2>
                  <p className="news-byline">
                    Overview · War Hits &amp; Assists · Score · Outside &amp; Xanax · Losses · Revives · Respect · Tactics
                  </p>
                </div>
                {armoryTrackingEnabled && (
                  <button
                    type="button"
                    className={`btn btn-sm btn-outline min-h-11 shrink-0 ${tableControlFocus}`}
                    onClick={() => setArmoryTrackingEnabled(false)}
                  >
                    Turn Off Armory Tracking
                  </button>
                )}
              </div>
              <ReportCharts
                members={displayAttackMembers}
                meta={activeReport.meta}
                revives={activeReport.revives.members}
                scoringConfig={scoringConfig}
                armoryTrackingEnabled={isSampleDemo ? true : armoryTrackingEnabled}
                armoryXanaxAudit={warArmoryXanaxAudit}
                armoryXanaxLoading={armoryWindowLoading}
                armoryXanaxError={armoryWindowError}
                armoryXanaxFromCache={armoryWindowFromCache}
                xanaxLookbackHours={xanaxLookbackHours}
                onChangeLookbackHours={setXanaxLookbackHours}
                onLoadWarArmoryXanax={
                  !isSampleDemo && apiKeyInput.trim() ? () => void loadWarArmoryXanax() : undefined
                }
                onEnableArmoryTracking={() => setArmoryTrackingEnabled(true)}
                armoryPageHref={armoryPageHref}
              />
            </section>
          )}

          {/* Tab Panel 3: Attacks & Assists Ledger */}
          {activeTab === 'attacks' && (
            <section
              role="tabpanel"
              id={getWarReportPanelElementId('attacks')}
              aria-labelledby={getWarReportTabElementId('attacks')}
              tabIndex={0}
              className="news-entry border-t-0 relative z-0 pt-5 sm:pt-6 scroll-mt-24 sm:scroll-mt-16 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--theme-focus)]"
            >
              <AttacksTable
                members={displayAttackMembers}
                onExportCsv={handleExportAttacksCsv}
                scoringConfig={scoringConfig}
              />
            </section>
          )}

          {/* Tab Panel 4: Medical / Revives Dispatch */}
          {activeTab === 'revives' && (
            <section
              role="tabpanel"
              id={getWarReportPanelElementId('revives')}
              aria-labelledby={getWarReportTabElementId('revives')}
              tabIndex={0}
              className="news-entry border-t-0 relative z-0 pt-5 sm:pt-6 scroll-mt-24 sm:scroll-mt-16 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--theme-focus)]"
            >
              <RevivesTable
                members={activeReport.revives.members}
                onExportCsv={handleExportRevivesCsv}
              />
            </section>
          )}

          {/* Tab Panel 5: Treasury, Local Payouts & Scoring Rules */}
          {activeTab === 'payouts' && (
            <section
              role="tabpanel"
              id={getWarReportPanelElementId('payouts')}
              aria-labelledby={getWarReportTabElementId('payouts')}
              tabIndex={0}
              className="news-entry border-t-0 relative z-0 pt-5 sm:pt-6 scroll-mt-24 sm:scroll-mt-16 space-y-6 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--theme-focus)]"
            >
              {rawDataset && (
                <div className="space-y-4">
                  <details className="war-disclosure war-disclosure-inset">
                    <summary className={tableControlFocus}>
                      <span className="war-disclosure-title">Outside-Hit Chains &amp; Included Contributions</span>
                      <span className="war-disclosure-hint">
                        Select completed chains, set an optional DD/MM/YYYY TCT payout cutoff, or exclude specific respect sources and members.
                      </span>
                    </summary>
                    <div className="war-disclosure-body space-y-5">
                      <ChainPickerPanel
                        chains={warChains}
                        warWindow={{ start: rawDataset.from, end: rawDataset.isLive ? null : rawDataset.to }}
                        selection={outsideHitSelection}
                        onChangeSelection={setOutsideHitSelection}
                        loadState={chainLoadState}
                        onRetryFailedChains={handleRetryFailedChains}
                      />
                      <IncludedContributionsPanel
                        contributions={contributions}
                        onChangeContributions={setContributions}
                        payoutCutoffTs={payoutCutoffTs}
                        onChangePayoutCutoffTs={setPayoutCutoffTs}
                        members={activeReport.attacks.members.map(m => ({
                          id: m.attackerId,
                          name: m.member,
                          rank: m.rank,
                        }))}
                      />
                    </div>
                  </details>
                </div>
              )}

              <LocalPayoutSection
                key={payoutContextKey}
                factionId={activeReport.meta.ourFactionId}
                roster={payoutRoster}
                memberMetrics={displayAttackMembers}
                warSummary={{
                  warId: activeReportMeta.warId,
                  factionId: activeReport.meta.ourFactionId,
                  factionName: activeFactionLabel,
                  opposingFactionName: activeOpponentLabel ?? undefined,
                  from: activeReportMeta.from,
                  to: activeReportMeta.to,
                  isLive: activeReportMeta.isLive,
                  warResult: activeReport.warResult,
                }}
                selectedChains={
                  rawDataset && warChains.length > 0
                    ? classifyChainsForWar(
                        warChains,
                        { start: rawDataset.from, end: rawDataset.isLive ? null : rawDataset.to },
                        outsideHitSelection,
                      )
                        .filter(c => c.selected)
                        .map(c => ({
                          chainId: c.chainId,
                          length: c.length,
                          respect: c.respect,
                          startTct: formatWarControlsUTC(c.start),
                          endTct: formatWarControlsUTC(c.end),
                          included: c.selected,
                        }))
                    : undefined
                }
                payoutCutoffTct={
                  payoutCutoffTs
                    ? (() => {
                        const fmt = formatPayoutCutoffTct(payoutCutoffTs);
                        return fmt ? `${fmt.date} ${fmt.time} TCT` : null;
                      })()
                    : null
                }
                initialState={payoutInitialState}
                onStateChange={handlePayoutStateChange}
                storageOptedIn={storageOptedIn}
              />

              <details className="war-disclosure war-disclosure-inset">
                <summary className={tableControlFocus}>
                  <span className="war-disclosure-title">Scoring Rules</span>
                  <span className="war-disclosure-hint">
                    Customize point weights to recalculate war scores live without re-fetching.
                  </span>
                </summary>
                <div className="war-disclosure-body space-y-4">
                  {isSnapshotSource && (
                    <p className="news-clipping text-xs theme-text-muted">
                      Saved backup mode: rule changes are saved with future exports. Connect your Torn API key to reload the full fight log for live score updates.
                    </p>
                  )}
                  <ScoringRulesPanel
                    config={scoringConfig}
                    onChange={handleScoringConfigChange}
                    onReset={handleResetScoringConfig}
                  />
                </div>
              </details>
            </section>
          )}

          {/* Tab Panel 6: Silent Sepia War Movie Newsreel */}
          {activeTab === 'movie' && (
            <section
              role="tabpanel"
              id={getWarReportPanelElementId('movie')}
              aria-labelledby={getWarReportTabElementId('movie')}
              tabIndex={0}
              className="news-entry border-t-0 relative z-0 pt-5 sm:pt-6 scroll-mt-24 sm:scroll-mt-16 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--theme-focus)]"
            >
              <WarMoviePlayer
                baseUrl={baseUrl}
                movieInput={
                  rawDataset
                    ? {
                        attacks: rawDataset.attacks,
                        ourFactionId: rawDataset.ourFactionId,
                        ourFactionName: rawDataset.ourFactionName,
                        opposingFactionId: rawDataset.opposingFactionId,
                        opposingFactionName: rawDataset.opposingFactionName,
                        warId: rawDataset.warId,
                        warStart: rawDataset.from,
                        warEnd: rawDataset.to,
                        warTarget: isSampleDemo
                          ? sampleWarTarget
                          : (wars.find(w => w.warId === rawDataset.warId)?.target ?? null),
                        warResult: rawDataset.warResult,
                        isLive: rawDataset.isLive,
                        accolades: accolades.flatMap(member =>
                          member.assigned.map(acc => ({
                            id: `${acc.id}-${member.memberId}`,
                            title: acc.title,
                            memberName: member.memberName,
                            metricLabel: acc.metric,
                            tagline: acc.description,
                          })),
                        ),
                      }
                    : null
                }
              />
            </section>
          )}
        </article>
      )}
    </div>
  );
}

export default WarLedgerApp;
