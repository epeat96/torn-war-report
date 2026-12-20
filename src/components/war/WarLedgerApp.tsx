import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type SyntheticEvent,
} from 'react';
import { Icon } from '../ui/Icon';
import { assignAccolades, type MemberAccoladeData } from '../../lib/accolades';
import {
  forgetApiKey,
  loadStoredApiKey,
  saveApiKey,
  type ApiKeyPersistenceMode,
} from '../../lib/api-key-storage';
import { downloadCsv } from '../../lib/csv-export';
import { buildWarCsvExport } from '../../lib/csv-war-report';
import { buildDiscordDispatch } from '../../lib/discord-dispatch';
import {
  buildWarCacheKey,
  createLocalDb,
  type CachedWarData,
  type LocalDb,
  type SavedPayoutState,
  type SavedReportRecord,
  type StoredScoringConfig,
} from '../../lib/local-db';
import type { PayoutRosterMember } from '../../lib/payout-calculation';
import { familyFactionLabel, opponentFactionLabel } from '../../lib/report-faction';
import {
  createSnapshotBlob,
  parseReportSnapshot,
  triggerSnapshotDownload,
  type SnapshotPayoutState,
  type WarReportSnapshot,
} from '../../lib/report-snapshot';
import { tableControlFocus } from '../../lib/table-accessibility-controls';
import {
  computeIncrementalFrom,
  fetchFactionAttacks,
  fetchFactionMembers,
  fetchFactionRevivesFull,
  fetchRankedWars,
  mergeById,
  TornApiError,
  validateApiKey,
  type FactionRosterMember,
  type FetchProgress,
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
import AttacksTable from './AttacksTable';
import { KpiTile } from './KpiTile';
import {
  LocalPayoutSection,
  normalizeLocalPayoutState,
  type LocalPayoutInitialState,
  type LocalPayoutState,
} from './LocalPayoutSection';
import { PrivacyStorageControls } from './PrivacyStorageControls';
import { ReportCharts } from './ReportCharts';
import { ReportFactions } from './ReportFactions';
import { navigateWarSection } from './report-navigation';
import { RevivesTable } from './RevivesTable';
import { ScoringRulesPanel } from './ScoringRulesPanel';
import type { MemberAttackMetrics, ReportData } from './types';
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
  /** Optional LocalDb implementation override (defaults to browser LocalDb). */
  localDb?: LocalDb;
  /** Optional initial state of the Privacy & Storage drawer. */
  initialPrivacyOpen?: boolean;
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
  totalEffectiveShares: number;
  factionMeanValidScore: number;
}

export const REPORT_SECTIONS = [
  { id: 'section-overview', label: 'Overview & Charts' },
  { id: 'section-attacks', label: 'Attacks & Assists' },
  { id: 'section-revives', label: 'Revives' },
  { id: 'section-scoring', label: 'Scoring Rules' },
  { id: 'section-payouts', label: 'Local Payouts' },
] as const;

export function toScoringConfig(
  stored?: StoredScoringConfig | ScoringConfig | null,
  rosterPositions?: string[],
): ScoringConfig {
  const base = createDefaultScoringConfig(rosterPositions);
  if (!stored) return base;

  const partial: PartialScoringConfig = {
    version: 1,
    weights: stored.weights,
    maxMultiplier: stored.maxMultiplier,
    rankFloors: {
      ...base.rankFloors,
      ...(stored.rankFloors ?? {}),
    },
    ...(Array.isArray(stored.tiers) && stored.tiers.length > 0
      ? {
          tiers: stored.tiers.map(t => ({
            label: t.label,
            multiplier: typeof t.multiplier === 'number' && Number.isFinite(t.multiplier) ? t.multiplier : 0,
            minDeviation: t.minDeviation,
          })),
        }
      : {}),
  };

  return normalizeScoringConfig(partial);
}

export function recomputeWarReport(
  dataset: RawWarDataset,
  scoringConfig: ScoringConfig,
): ReportData {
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
  let totalEffectiveShares = 0;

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
    totalEffectiveShares += Number.isFinite(m.effectiveShares) ? m.effectiveShares : 0;
  }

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
    totalEffectiveShares,
    factionMeanValidScore: Number.isFinite(report.meta?.factionMeanValidScore)
      ? report.meta.factionMeanValidScore
      : 0,
  };
}

export function buildPayoutRosterFromReport(report: ReportData): PayoutRosterMember[] {
  return (report.attacks?.members ?? []).map(m => ({
    attackerId: m.attackerId,
    member: m.member,
    effectiveShares: m.effectiveShares,
  }));
}

export function deriveRosterPositions(
  roster: readonly FactionRosterMember[],
  report: ReportData | null,
  config: ScoringConfig,
): string[] {
  const seen = new Set<string>();
  const positions: string[] = [];
  const push = (value?: string | null) => {
    if (typeof value !== 'string') return;
    const trimmed = value.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      positions.push(trimmed);
    }
  };

  for (const m of roster) push(m.position);
  if (report) {
    for (const m of report.attacks.members) push(m.rank);
  }
  for (const rank of Object.keys(config.rankFloors)) push(rank);
  return positions;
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

function formatTornErrorGuidance(err: unknown): string {
  if (err instanceof TornApiError) {
    if (err.kind === 'invalid_key') {
      return `${err.message} Check your Torn Preferences → API Key and ensure a Limited Access key is pasted without extra spaces.`;
    }
    if (err.kind === 'no_faction_access') {
      return `${err.message} Ask your faction leadership to grant API Access to your faction role.`;
    }
    if (err.kind === 'rate_limited') {
      return `${err.message} Wait a few seconds before trying again.`;
    }
    return err.message;
  }
  return err instanceof Error ? err.message : 'Unable to reach Torn API v2. Check your connection and try again.';
}

// ── Main Broadsheet Workspace Component ─────────────────────────────────────

export function WarLedgerApp({
  initialSnapshot = null,
  initialRawData = null,
  localDb: providedDb,
  initialPrivacyOpen = false,
}: WarLedgerAppProps) {
  const dbRef = useRef<LocalDb | null>(providedDb ?? null);
  const getDb = useCallback((): LocalDb => {
    if (!dbRef.current) {
      dbRef.current = createLocalDb();
    }
    return dbRef.current;
  }, []);

  const idPrefix = useId();
  const apiKeyInputId = `${idPrefix}-api-key`;
  const rememberKeyId = `${idPrefix}-remember-key`;
  const offlineImportId = `${idPrefix}-offline-import`;
  const privacyDrawerId = `${idPrefix}-privacy-drawer`;

  // ── Connection & Wire Desk state ──
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [rememberApiKey, setRememberApiKey] = useState(false);
  const [apiKeyMode, setApiKeyMode] = useState<ApiKeyPersistenceMode | null>(null);
  const [session, setSession] = useState<TornUserSession | null>(null);
  const [wars, setWars] = useState<RankedWarSummary[]>([]);
  const [roster, setRoster] = useState<FactionRosterMember[]>([]);
  const [isConnecting, setIsConnecting] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [deskNotice, setDeskNotice] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const offlineFileInputRef = useRef<HTMLInputElement | null>(null);

  // ── Privacy & Opt-In IndexedDB state ──
  const [privacyOpen, setPrivacyOpen] = useState(initialPrivacyOpen);
  const [storageOptedIn, setStorageOptedIn] = useState(false);
  const [storagePersisted, setStoragePersisted] = useState<boolean | null>(null);
  const [warCacheMap, setWarCacheMap] = useState<Map<string, CachedWarData>>(() => new Map());
  const [savedReports, setSavedReports] = useState<SavedReportRecord[]>([]);

  // ── Active War / Snapshot / Scoring / Payout state ──
  const [selectedWarId, setSelectedWarId] = useState<number | null>(() => {
    const rawId = initialRawData?.warId ?? initialSnapshot?.report.provenance?.warId;
    return typeof rawId === 'number' && Number.isFinite(rawId) ? rawId : null;
  });
  const [rawDataset, setRawDataset] = useState<RawWarDataset | null>(initialRawData);
  const [snapshotReport, setSnapshotReport] = useState<ReportData | null>(
    initialRawData ? null : (initialSnapshot?.report ?? null),
  );
  const [isSnapshotSource, setIsSnapshotSource] = useState<boolean>(
    Boolean(!initialRawData && initialSnapshot),
  );
  const [activeReportMeta, setActiveReportMeta] = useState<{
    warId: number | string | null;
    from: number | null;
    to: number | null;
    isLive: boolean;
    reportName: string | null;
  }>(() => ({
    warId: initialRawData?.warId ?? initialSnapshot?.report.provenance?.warId ?? null,
    from: initialRawData?.from ?? initialSnapshot?.report.provenance?.from ?? null,
    to: initialRawData?.to ?? initialSnapshot?.report.provenance?.to ?? null,
    isLive: initialRawData?.isLive ?? false,
    reportName: initialSnapshot?.report.report?.name ?? null,
  }));

  const [scoringConfig, setScoringConfig] = useState<ScoringConfig>(() =>
    toScoringConfig(initialSnapshot?.scoringConfig ?? DEFAULT_SCORING_CONFIG),
  );

  const [payoutInitialState, setPayoutInitialState] = useState<LocalPayoutInitialState | null>(
    () => initialSnapshot?.payoutState ?? null,
  );
  const [payoutHydrationVersion, setPayoutHydrationVersion] = useState(0);
  const latestPayoutStateRef = useRef<LocalPayoutState>(
    normalizeLocalPayoutState(initialSnapshot?.payoutState ?? null),
  );

  // ── Fetch progress & cancellation ──
  const [isFetching, setIsFetching] = useState(false);
  const [fetchProgress, setFetchProgress] = useState<FetchProgress | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // ── Accolades & Discord UI state ──
  const [accoladePreviewOutcome, setAccoladePreviewOutcome] = useState<'victory' | 'defeat'>('victory');
  const [showAllAccolades, setShowAllAccolades] = useState(false);
  const [discordPreviewOpen, setDiscordPreviewOpen] = useState(false);
  const [copiedChunkIndex, setCopiedChunkIndex] = useState<number | null>(null);
  const copyResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Derived active report (live recalculation with ZERO API calls!) ──
  const activeReport = useMemo<ReportData | null>(() => {
    if (rawDataset) {
      return recomputeWarReport(rawDataset, scoringConfig);
    }
    return snapshotReport;
  }, [rawDataset, scoringConfig, snapshotReport]);

  const rosterMaps = useMemo(() => {
    const roles = new Map<number, string>();
    const names = new Map<number, string>();
    for (const m of roster) {
      roles.set(m.id, m.position);
      names.set(m.id, m.name);
    }
    return { roles, names };
  }, [roster]);

  const rosterPositions = useMemo(
    () => deriveRosterPositions(roster, activeReport, scoringConfig),
    [roster, activeReport, scoringConfig],
  );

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

  const discordDispatch = useMemo(() => {
    if (!activeReport) return null;
    return buildDiscordDispatch(activeReport, {
      warId: activeReportMeta.warId,
      isLive: activeReportMeta.isLive,
      from: activeReportMeta.from,
      to: activeReportMeta.to,
    });
  }, [activeReport, activeReportMeta]);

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
    const stored = loadStoredApiKey();
    if (stored.apiKey) {
      setApiKeyInput(stored.apiKey);
      setApiKeyMode(stored.mode);
      setRememberApiKey(stored.mode === 'device');
    }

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
      if (copyResetTimerRef.current) clearTimeout(copyResetTimerRef.current);
    };
  }, [getDb, refreshLocalIndex]);

  // ── Connect to Torn API v2 ──
  const connectWithKey = useCallback(
    async (rawKey: string, remember: boolean) => {
      const trimmed = rawKey.trim();
      if (!trimmed) {
        setConnectionError('Paste a Limited Access Torn API key to connect.');
        return;
      }

      setIsConnecting(true);
      setConnectionError(null);
      setDeskNotice(null);

      try {
        const userSession = await validateApiKey(trimmed);
        const saved = saveApiKey(trimmed, remember);
        setApiKeyInput(trimmed);
        setApiKeyMode(saved.mode);
        setRememberApiKey(remember);

        const [rankedWars, factionMembers] = await Promise.all([
          fetchRankedWars(trimmed, userSession.factionId),
          fetchFactionMembers(trimmed, userSession.factionId),
        ]);

        setSession(userSession);
        setWars(rankedWars);
        setRoster(factionMembers);

        const memberPositions = factionMembers.map(m => m.position);
        const db = getDb();
        if (db.isStorageOptedIn()) {
          const [preset] = await Promise.all([
            db.getScoringPreset(userSession.factionId),
            refreshLocalIndex(userSession.factionId),
          ]);
          setScoringConfig(toScoringConfig(preset?.config ?? null, memberPositions));
        } else {
          setScoringConfig(prev => toScoringConfig(prev, memberPositions));
        }
      } catch (err) {
        setConnectionError(formatTornErrorGuidance(err));
      } finally {
        setIsConnecting(false);
      }
    },
    [getDb, refreshLocalIndex],
  );

  const handleConnectSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    void connectWithKey(apiKeyInput, rememberApiKey);
  };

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
    }
  };

  const handleForgetApiKey = () => {
    abortControllerRef.current?.abort();
    forgetApiKey();
    setApiKeyInput('');
    setApiKeyMode(null);
    setRememberApiKey(false);
    setSession(null);
    setWars([]);
    setRoster([]);
    setConnectionError(null);
    setFetchError(null);
    setDeskNotice('Disconnected and cleared your Torn API key from memory, session, and device storage.');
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
    abortControllerRef.current?.abort();
    const db = getDb();
    await db.clearAllLocalData();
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
    setPayoutHydrationVersion(v => v + 1);
    setDeskNotice('All local IndexedDB caches, saved reports, preferences, and API keys have been cleared.');
  };

  // ── Hydrate payout state for a given faction/war key ──
  const hydratePayoutForWar = useCallback(
    async (factionId: number, warIdKey: string | number) => {
      const db = getDb();
      let saved: SavedPayoutState | null = null;
      if (db.isStorageOptedIn()) {
        saved = await db.getPayoutState(buildWarCacheKey(factionId, warIdKey));
      }
      setPayoutInitialState(saved);
      latestPayoutStateRef.current = normalizeLocalPayoutState(saved);
      setPayoutHydrationVersion(v => v + 1);
    },
    [getDb],
  );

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
            : 'Starting attack log fetch from Torn API v2…',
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
          message: 'Starting revives log fetch from Torn API v2…',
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

        const payoutWarKey = war ? war.warId : `custom-${windowFrom}-${windowTo}`;
        await hydratePayoutForWar(session.factionId, payoutWarKey);

        const db = getDb();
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

          const reportId = war
            ? `war:${session.factionId}:${war.warId}`
            : `custom:${session.factionId}:${windowFrom}:${windowTo}`;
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

        setDeskNotice(
          params.mode === 'incremental'
            ? `Merged ${fetchedAttacks.length} attack rows and ${fetchedRevives.length} revive rows (${mergedAttacks.length} total attacks, ${mergedRevives.length} total revives).`
            : `Fetched ${mergedAttacks.length} attacks and ${mergedRevives.length} revives for ${reportLabel}.`,
        );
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
      hydratePayoutForWar,
      getDb,
      refreshLocalIndex,
    ],
  );

  const handleSelectWar = async (war: RankedWarSummary) => {
    if (!session) return;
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
      await hydratePayoutForWar(session.factionId, war.warId);
      setDeskNotice(
        cached.warEnded
          ? `Loaded finalized War #${war.warId} from local cache (${cached.attacks.length} attacks, ${cached.revives.length} revives).`
          : `Loaded cached War #${war.warId} (recorded while live). Click "Refresh final flags" to overwrite with Torn's finalized war flags.`,
      );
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

  const handleRefreshFinalFlags = async (war: RankedWarSummary) => {
    await runWarFetch({ mode: 'full', war });
  };

  const handleFetchCustomRange = async (range: CustomWarRangeSelection) => {
    await runWarFetch({ mode: 'full', customRange: range });
  };

  const handleCancelFetch = () => {
    abortControllerRef.current?.abort();
  };

  // ── Scoring Rules live update & persistence ──
  const handleScoringConfigChange = (nextConfig: ScoringConfig) => {
    setScoringConfig(nextConfig);
    const factionId = session?.factionId ?? activeReport?.meta.ourFactionId;
    const db = getDb();
    if (factionId && db.isStorageOptedIn()) {
      void db.putScoringPreset(factionId, nextConfig);
    }
  };

  const handleResetScoringConfig = () => {
    const reset = createDefaultScoringConfig(rosterPositions);
    handleScoringConfigChange(reset);
  };

  // ── Local Payout persistence ──
  const handlePayoutStateChange = useCallback(
    (nextState: LocalPayoutState) => {
      latestPayoutStateRef.current = nextState;
      const db = getDb();
      if (!db.isStorageOptedIn() || !activeReport) return;

      const factionId = activeReport.meta.ourFactionId;
      const warKey =
        activeReportMeta.warId ??
        (activeReportMeta.from && activeReportMeta.to
          ? `custom-${activeReportMeta.from}-${activeReportMeta.to}`
          : 'snapshot');

      void db.putPayoutState(buildSavedPayoutRecord(factionId, warKey, nextState));
    },
    [getDb, activeReport, activeReportMeta],
  );

  // ── Offline JSON Snapshot Import & Export ──
  const handleImportSnapshot = useCallback(
    (snapshot: WarReportSnapshot) => {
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

      const importedPositions = snapshot.report.attacks.members
        .map(m => m.rank)
        .filter(Boolean);
      setScoringConfig(toScoringConfig(snapshot.scoringConfig ?? null, importedPositions));

      const importedPayout = snapshot.payoutState ?? null;
      setPayoutInitialState(importedPayout);
      latestPayoutStateRef.current = normalizeLocalPayoutState(importedPayout);
      setPayoutHydrationVersion(v => v + 1);
      setDeskNotice(
        `Loaded offline JSON snapshot (${familyFactionLabel(snapshot.report.meta)} vs. ${opponentFactionLabel(snapshot.report.meta)}).`,
      );
    },
    [],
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
        err instanceof Error ? err.message : 'Unable to parse the selected JSON snapshot file.',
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

  const handleSaveCurrentReport = async () => {
    const db = getDb();
    if (!db.isStorageOptedIn() || !activeReport) return;
    const warKey = activeReportMeta.warId ?? Date.now();
    const id = `saved:${activeReport.meta.ourFactionId}:${warKey}`;
    const name =
      activeReportMeta.reportName ??
      `${familyFactionLabel(activeReport.meta)} vs ${opponentFactionLabel(activeReport.meta)}`;
    await db.putSavedReport({
      id,
      factionId: activeReport.meta.ourFactionId,
      warId: activeReportMeta.warId,
      name,
      report: activeReport,
      scoringConfig,
      updatedAt: Date.now(),
    });
    await refreshLocalIndex(session?.factionId);
    setDeskNotice(`Saved "${name}" to local browser reports.`);
  };

  const handleLoadSavedReport = async (record: SavedReportRecord) => {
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

    const nextScoring = toScoringConfig(
      record.scoringConfig ?? null,
      record.report.attacks.members.map(m => m.rank),
    );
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
    await hydratePayoutForWar(record.factionId, record.warId ?? record.id);
    setDeskNotice(`Loaded saved report "${record.name}".`);
  };

  const handleDeleteSavedReport = async (id: string) => {
    const db = getDb();
    await db.deleteSavedReport(id);
    await refreshLocalIndex(session?.factionId);
  };

  // ── Export CSV & Discord Dispatch Copy ──
  const handleExportAttacksCsv = () => {
    if (!activeReport) return;
    const { blob, filename } = buildWarCsvExport(activeReport, activeReportMeta.reportName, 'attacks');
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
    ? familyFactionLabel(activeReport.meta)
    : session
      ? session.factionName
      : 'Wire Desk Ready';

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

  const payoutContextKey = activeReport
    ? `${activeReport.meta.ourFactionId}:${String(activeReportMeta.warId ?? 'custom')}:${payoutHydrationVersion}`
    : 'none';

  const displayedAccolades = showAllAccolades ? accolades : accolades.slice(0, 6);

  return (
    <div className="space-y-6">
      {/* ── Edition Status Dateline Strip ── */}
      <section
        aria-label="Edition status and workspace controls"
        className="theme-panel px-4 py-3 sm:px-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-sm sm:text-base text-base-content">
                {activeReport && activeOpponentLabel
                  ? `${activeFactionLabel} vs. ${activeOpponentLabel}`
                  : activeFactionLabel}
              </span>
              {activeReportMeta.warId !== null && (
                <span className="badge badge-ghost badge-sm ledger-num">
                  War #{String(activeReportMeta.warId)}
                </span>
              )}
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
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs theme-text-muted">
              <span className="ledger-num">
                {activeReport
                  ? formatEditionWindow(
                      activeReportMeta.from,
                      activeReportMeta.to,
                      activeReportMeta.isLive,
                    )
                  : 'Connect a Torn API v2 Limited Access key or import an offline JSON snapshot.'}
              </span>
              {session ? (
                <span className="inline-flex items-center gap-1.5 text-success font-medium">
                  <span className="w-2 h-2 rounded-full bg-success inline-block" aria-hidden="true" />
                  Connected: {session.userName} ({session.factionName})
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-base-content/40 inline-block" aria-hidden="true" />
                  {isSnapshotSource ? 'Offline snapshot mode' : 'Not connected'}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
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
                {storageOptedIn ? 'Local DB' : 'In-memory'}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* ── Collapsible Privacy, Storage & Snapshots Drawer ── */}
      {privacyOpen && (
        <div id={privacyDrawerId}>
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
          />
        </div>
      )}

      {/* ── Wire Desk: API Connection, Offline Import & War Picker ── */}
      <section aria-labelledby={`${idPrefix}-wire-heading`} className="theme-panel theme-panel-body space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id={`${idPrefix}-wire-heading`} className="theme-section-title flex items-center gap-2">
              <Icon name="targeting" />
              <span>Wire Desk</span>
            </h2>
            <p className="text-xs theme-text-muted mt-0.5">
              Direct browser connection to Torn API v2 via Authorization header. Keys are never sent to a server or placed in URLs.
            </p>
          </div>

          {session && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="badge badge-outline badge-sm">
                {roster.length} roster members
              </span>
              <span className="badge badge-ghost badge-sm">
                {apiKeyMode === 'device' ? 'Key remembered on device' : 'Key in session only'}
              </span>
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
                Import JSON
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

        {/* Hidden shared file input for offline JSON snapshot import */}
        <input
          ref={offlineFileInputRef}
          id={offlineImportId}
          type="file"
          accept=".json,application/json"
          className="sr-only"
          onChange={event => void handleWireDeskImportFile(event)}
          aria-label="Import offline JSON report snapshot"
        />

        {!session ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-3 border-t border-[var(--theme-separator)]">
            {/* API Key Connect Form */}
            <form
              onSubmit={handleConnectSubmit}
              className="lg:col-span-7 space-y-4"
              aria-label="Connect Torn API v2 key"
            >
              <div className="space-y-1">
                <label htmlFor={apiKeyInputId} className="block text-sm font-semibold text-base-content">
                  Limited Access Torn API Key
                </label>
                <p className="text-xs theme-text-muted">
                  Requires faction API access to load ranked wars, roster positions, attacks, and revives.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id={apiKeyInputId}
                  type={showApiKey ? 'text' : 'password'}
                  value={apiKeyInput}
                  onChange={event => setApiKeyInput(event.target.value)}
                  placeholder="Paste your 16-character Torn API key"
                  autoComplete="off"
                  spellCheck={false}
                  disabled={isConnecting}
                  className={`input input-bordered flex-1 min-w-0 ledger-num ${tableControlFocus}`}
                />
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    className={`btn btn-outline min-h-11 ${tableControlFocus}`}
                    onClick={() => setShowApiKey(prev => !prev)}
                    aria-pressed={showApiKey}
                  >
                    {showApiKey ? 'Hide' : 'Show'}
                  </button>
                  <button
                    type="submit"
                    className={`btn btn-primary min-h-11 flex-1 sm:flex-initial ${tableControlFocus}`}
                    disabled={isConnecting || !apiKeyInput.trim()}
                  >
                    {isConnecting ? 'Connecting…' : 'Connect'}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <label htmlFor={rememberKeyId} className="cursor-pointer inline-flex items-center gap-2 text-sm">
                  <input
                    id={rememberKeyId}
                    type="checkbox"
                    className="checkbox checkbox-sm checkbox-warning"
                    checked={rememberApiKey}
                    onChange={event => handleToggleRememberApiKey(event.target.checked)}
                    disabled={isConnecting}
                  />
                  <span>Remember API key on this device</span>
                </label>

                {apiKeyInput.trim() && (
                  <button
                    type="button"
                    className={`btn btn-xs btn-ghost text-error min-h-11 ${tableControlFocus}`}
                    onClick={handleForgetApiKey}
                  >
                    Forget Key
                  </button>
                )}
              </div>

              {rememberApiKey && (
                <div
                  role="note"
                  className="rounded border border-warning/60 bg-warning/10 p-3 text-xs text-base-content"
                >
                  <strong>Shared-device warning:</strong> Storing your key in localStorage keeps it across browser restarts until you click <em>Forget Key</em>. Leave this unchecked on shared or public computers to keep the key in sessionStorage only.
                </div>
              )}

              {connectionError && (
                <div
                  role="alert"
                  className="rounded border border-error bg-error/10 p-3 text-sm text-error"
                >
                  {connectionError}
                </div>
              )}
            </form>

            {/* Offline JSON Snapshot Import */}
            <div className="lg:col-span-5 lg:border-l lg:border-[var(--theme-separator)] lg:pl-6 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-base-content">
                  Offline JSON Snapshot
                </h3>
                <p className="text-xs theme-text-muted leading-relaxed">
                  Open a saved <code className="ledger-num">.json</code> war report snapshot directly in your browser without connecting a Torn API key. View full metrics, export Discord dispatches or CSVs, and calculate local payouts offline.
                </p>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  className={`btn btn-outline w-full sm:w-auto min-h-11 gap-2 ${tableControlFocus}`}
                  onClick={() => offlineFileInputRef.current?.click()}
                >
                  <Icon name="book" />
                  <span>Import JSON Snapshot</span>
                </button>
                {importError && (
                  <div role="alert" className="rounded border border-error bg-error/10 p-3 text-xs text-error">
                    {importError}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4 pt-3 border-t border-[var(--theme-separator)]">
            {connectionError && (
              <div role="alert" className="rounded border border-error bg-error/10 p-3 text-sm text-error">
                {connectionError}
              </div>
            )}
            {importError && (
              <div role="alert" className="rounded border border-error bg-error/10 p-3 text-sm text-error">
                {importError}
              </div>
            )}
            {fetchError && (
              <div role="alert" className="rounded border border-error bg-error/10 p-3 text-sm text-error">
                {fetchError}
              </div>
            )}

            <WarPickerPanel
              wars={wars}
              selectedWarId={selectedWarId}
              onSelectWar={war => void handleSelectWar(war)}
              onFetchCustomRange={range => void handleFetchCustomRange(range)}
              onIncrementalRefresh={war => void handleIncrementalRefresh(war)}
              onRefreshFinalFlags={war => void handleRefreshFinalFlags(war)}
              cachedWarIds={cachedWarIds}
              needsFinalRefreshWarIds={needsFinalRefreshWarIds}
              isFetching={isFetching}
              progress={fetchProgress}
              onCancelFetch={handleCancelFetch}
            />
          </div>
        )}

        {/* Saved Reports Switcher (when opt-in storage is enabled & saved reports exist) */}
        {storageOptedIn && savedReports.length > 0 && (
          <div className="pt-4 border-t border-[var(--theme-separator)] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider theme-text-muted">
                Saved Reports ({savedReports.length})
              </h3>
            </div>
            <div className="flex flex-wrap gap-2">
              {savedReports.map(rec => (
                <div
                  key={rec.id}
                  className="inline-flex items-center rounded border border-[var(--theme-separator)] bg-base-200/70"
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
      </section>

      {/* ── Front-Page Broadsheet Report Workspace ── */}
      {activeReport && kpis && (
        <article aria-label="War Dispatch Ledger" className="space-y-6">
          {/* Front-Page Headline, Matchup, KPIs, Accolades & Export Toolbar */}
          <section className="theme-panel theme-panel-body space-y-5">
            <header className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black tracking-tight text-base-content">
                    {activeFactionLabel} vs. {activeOpponentLabel}
                  </h1>
                  <p className="text-xs sm:text-sm theme-text-muted ledger-num">
                    {activeReportMeta.warId !== null ? `Ranked War #${String(activeReportMeta.warId)} · ` : ''}
                    {formatEditionWindow(
                      activeReportMeta.from,
                      activeReportMeta.to,
                      activeReportMeta.isLive,
                    )}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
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
                  {activeReport.warResult && activeReport.warResult !== 'unknown' && (
                    <span
                      className={`badge badge-sm font-semibold uppercase ${
                        activeReport.warResult === 'victory' ? 'badge-success' : 'badge-warning'
                      }`}
                    >
                      {activeReport.warResult}
                    </span>
                  )}
                </div>
              </div>

              <hr className="broadsheet-rule" />

              <ReportFactions identity={activeReport.meta} />
            </header>

            {isSnapshotSource && (
              <div
                role="note"
                className="rounded border border-[var(--theme-separator)] bg-base-200/70 px-3 py-2 text-xs theme-text-muted"
              >
                Viewing an offline JSON snapshot. Exports, Discord Dispatch, and Local Payouts are fully interactive; connect with your Torn API key to re-fetch raw rows for live scoring rule recalculation.
              </div>
            )}

            {/* 6-Metric Front-Page Broadsheet Ledger Grid */}
            <dl
              aria-label="Front-page war summary figures"
              className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3"
            >
              <div className="rounded border border-[var(--theme-separator)] bg-base-200/60 p-3 space-y-1">
                <dt className="text-xs font-medium theme-text-muted">War Wins</dt>
                <dd className="text-xl sm:text-2xl font-bold text-primary ledger-num">
                  {kpis.warWins.toLocaleString()}
                </dd>
                <dd className="text-xs theme-text-muted ledger-num">
                  {kpis.totalWarAttempts.toLocaleString()} war attempts
                </dd>
              </div>

              <div className="rounded border border-[var(--theme-separator)] bg-base-200/60 p-3 space-y-1">
                <dt className="text-xs font-medium theme-text-muted">Verified Assists</dt>
                <dd className="text-xl sm:text-2xl font-bold text-secondary ledger-num">
                  {kpis.verifiedAssists.toLocaleString()}
                </dd>
                <dd className="text-xs theme-text-muted ledger-num">
                  {kpis.unverifiedAssists.toLocaleString()} unverified
                </dd>
              </div>

              <div className="rounded border border-[var(--theme-separator)] bg-base-200/60 p-3 space-y-1">
                <dt className="text-xs font-medium theme-text-muted">War Losses</dt>
                <dd className="text-xl sm:text-2xl font-bold text-error ledger-num">
                  {kpis.warLosses.toLocaleString()}
                </dd>
                <dd className="text-xs theme-text-muted ledger-num">
                  {kpis.enemyHitsTaken.toLocaleString()} hits taken
                </dd>
              </div>

              <div className="rounded border border-[var(--theme-separator)] bg-base-200/60 p-3 space-y-1">
                <dt className="text-xs font-medium theme-text-muted">Valid Outside Hits</dt>
                <dd className="text-xl sm:text-2xl font-bold text-base-content ledger-num">
                  {kpis.validOutside.toLocaleString()}
                </dd>
                <dd className="text-xs theme-text-muted ledger-num">
                  {kpis.invalidOutside.toLocaleString()} other outside
                </dd>
              </div>

              <div className="rounded border border-[var(--theme-separator)] bg-base-200/60 p-3 space-y-1">
                <dt className="text-xs font-medium theme-text-muted">Friendly / Enemy Revives</dt>
                <dd className="text-xl sm:text-2xl font-bold text-success ledger-num">
                  {kpis.friendlyRevives.toLocaleString()} / {kpis.enemyRevives.toLocaleString()}
                </dd>
                <dd className="text-xs theme-text-muted">Successful revives</dd>
              </div>

              <div className="rounded border border-[var(--theme-separator)] bg-base-200/60 p-3 space-y-1">
                <dt className="text-xs font-medium theme-text-muted">Effective Shares</dt>
                <dd className="text-xl sm:text-2xl font-bold text-primary ledger-num">
                  {kpis.totalEffectiveShares.toFixed(2)}
                </dd>
                <dd className="text-xs theme-text-muted ledger-num">
                  Mean {kpis.factionMeanValidScore.toFixed(1)} pts
                </dd>
              </div>
            </dl>

            {/* Support & Mean Score Summary + Score Explainer */}
            <KpiTile meta={activeReport.meta} />

            {/* One-Click Export Toolbar */}
            <div className="pt-4 border-t border-[var(--theme-separator)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-semibold text-base-content">Dispatch &amp; Exports</h2>
                {discordDispatch && (
                  <span className="text-xs theme-text-muted ledger-num">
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
                  <span>Export JSON Snapshot</span>
                </button>

                {storageOptedIn && (
                  <button
                    type="button"
                    className={`btn btn-ghost btn-sm min-h-11 ${tableControlFocus}`}
                    onClick={() => void handleSaveCurrentReport()}
                  >
                    Save Report Locally
                  </button>
                )}
              </div>

              {discordPreviewOpen && discordDispatch && (
                <div className="space-y-3 pt-2">
                  {discordDispatch.chunks.map((chunk, idx) => (
                    <div
                      key={idx}
                      className="rounded border border-[var(--theme-separator)] bg-base-200 p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs theme-text-muted ledger-num">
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

            {/* Accolades Strip */}
            {accolades.length > 0 && (
              <div className="pt-4 border-t border-[var(--theme-separator)] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-base-content">
                      Front-Page Accolades ({effectiveAccoladeOutcome === 'victory' ? 'Victory' : 'Defeat'})
                    </h2>
                    <p className="text-xs theme-text-muted">
                      Top individual honors calculated from war hits, assists, revives, and combat modifiers.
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

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {displayedAccolades.map(member => {
                    const topAward = member.assigned[0] ?? member.applicable[0];
                    if (!topAward) return null;
                    return (
                      <div
                        key={member.memberId}
                        className="rounded border border-[var(--theme-separator)] bg-base-200/60 p-3 space-y-1.5"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-semibold text-sm text-primary">
                            {topAward.title}
                          </span>
                          <span className="text-xs font-medium text-base-content">
                            {member.memberName}
                          </span>
                        </div>
                        <p className="text-xs theme-text-muted">{topAward.metric}</p>
                        <p className="text-xs text-base-content/90 leading-relaxed">
                          {topAward.description}
                        </p>
                        {member.assigned.length > 1 && (
                          <div className="flex flex-wrap gap-1 pt-1">
                            {member.assigned.slice(1).map(extra => (
                              <span key={extra.id} className="badge badge-ghost badge-xs">
                                +{extra.title}
                              </span>
                            ))}
                          </div>
                        )}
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
                      ? 'Show fewer accolades'
                      : `Show all ${accolades.length} recipients`}
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Sticky Broadsheet Section Navigation */}
          <nav
            aria-label="Report sections"
            className="war-report-nav theme-panel"
          >
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 w-full">
              {REPORT_SECTIONS.map(section => (
                <button
                  key={section.id}
                  type="button"
                  className={`war-section-link cursor-pointer ${tableControlFocus}`}
                  onClick={() => navigateWarSection(section.id)}
                >
                  {section.label}
                </button>
              ))}
            </div>
          </nav>

          {/* Section 1: Overview & Charts */}
          <section
            id="section-overview"
            tabIndex={-1}
            className="war-section-target theme-panel theme-panel-body space-y-4"
          >
            <h2 className="theme-section-title flex items-center gap-2">
              <Icon name="chart" />
              <span>Overview &amp; Charts</span>
            </h2>
            <ReportCharts members={activeReport.attacks.members} meta={activeReport.meta} />
          </section>

          {/* Section 2: Attacks & Assists */}
          <section
            id="section-attacks"
            tabIndex={-1}
            className="war-section-target theme-panel theme-panel-body"
          >
            <AttacksTable
              members={activeReport.attacks.members}
              onExportCsv={handleExportAttacksCsv}
              scoringConfig={scoringConfig}
            />
          </section>

          {/* Section 3: Revives */}
          <section
            id="section-revives"
            tabIndex={-1}
            className="war-section-target theme-panel theme-panel-body"
          >
            <RevivesTable
              members={activeReport.revives.members}
              onExportCsv={handleExportRevivesCsv}
            />
          </section>

          {/* Section 4: Scoring Rules */}
          <section
            id="section-scoring"
            tabIndex={-1}
            className="war-section-target theme-panel theme-panel-body space-y-4"
          >
            {isSnapshotSource && (
              <p className="text-xs theme-text-muted">
                Snapshot mode: rule changes here are saved with future exports, while live score recalculation requires raw war rows fetched from Torn API v2.
              </p>
            )}
            <ScoringRulesPanel
              config={scoringConfig}
              rosterPositions={rosterPositions}
              onChange={handleScoringConfigChange}
              onReset={handleResetScoringConfig}
            />
          </section>

          {/* Section 5: Local Payouts */}
          <section
            id="section-payouts"
            tabIndex={-1}
            className="war-section-target theme-panel theme-panel-body"
          >
            <LocalPayoutSection
              key={payoutContextKey}
              factionId={activeReport.meta.ourFactionId}
              roster={payoutRoster}
              initialState={payoutInitialState}
              onStateChange={handlePayoutStateChange}
              storageOptedIn={storageOptedIn}
            />
          </section>
        </article>
      )}
    </div>
  );
}

export default WarLedgerApp;
