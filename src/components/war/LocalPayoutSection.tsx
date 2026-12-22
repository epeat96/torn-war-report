import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  calculateFinancialPayout,
  type FinancialRecipientInput,
  type PayoutFinancialBreakdown as FinancialBreakdown,
  type PayoutRosterMember,
  type PreferredFactionBase,
} from '../../lib/payout-calculation';
import {
  calculatePayouts,
  createDefaultPayoutConfig,
  estimateWarRewardValue,
  PERFORMANCE_METRIC_KEYS,
  PERFORMANCE_METRIC_LABELS,
  type FlatRateSchedule,
  type IndividualAdjustment,
  type MemberPayoutBreakdown,
  type MinAttacksMetric,
  type PayoutCalculationResult,
  type PayoutEngineConfig,
  type PayoutMemberMetrics,
  type PayoutMode,
  type PercentageWeights,
  type PerformanceMetricKey,
  type RewardItemInput,
  type WarRewardValuationInput,
} from '../../lib/payout-engine';
import {
  parseCashInput,
  parsePercentInput,
  PayoutCalculationError,
} from '../../lib/payout-financial-input';
import {
  applyPresetToConfig,
  createPreset,
  deletePreset,
  deserializeDraft,
  deserializePresets,
  getPresetById,
  isPresetModified,
  serializeDraft,
  serializePresets,
  updatePresetConfig,
  upsertPreset,
  type PayoutPreset,
} from '../../lib/payout-presets';
import {
  formatCleanDecimal,
  formatDollarAmount,
  type PayoutRule,
  type PenaltyCap,
} from '../../lib/payout-rules';
import {
  exportWarPayoutWorkbook,
  type SelectedChainExportSummary,
} from '../../lib/excel-war-payout-export';
import { buildDiscordPayoutSummary } from '../../lib/discord-dispatch';
import {
  createShareableSnapshot,
  decodeShareSnapshotPayload,
  extractSharePayloadFromHash,
  type ShareablePayoutSnapshot,
  type ShareableWarSummary,
} from '../../lib/share-snapshot';
import { tableControlFocus } from '../../lib/table-accessibility-controls';
import {
  formatBulkVaultLinksText,
  getUnpaidVaultLinks,
  tryBuildVaultPaymentLink,
  type GeneratedVaultLink,
  type VaultPaymentAction,
  type VaultPaymentEntry,
} from '../../lib/torn-vault-links';
import { evaluateWarAchievementsFromPayout } from '../../lib/war-achievements';
import { resolveOtherOutsideHits } from '../../lib/war-chart-data';
import { Icon } from '../ui/Icon';
import {
  DEFAULT_FINANCIAL_FIELD_VALUES,
  type FinancialFieldValues,
} from './PayoutFinancialFields';
import { PayoutAllocationBar } from './PayoutAllocationBar';
import { PayoutNumberInput } from './PayoutNumberInput';
import { PayoutRulesEditor } from './PayoutRulesEditor';
import { PayoutShareModal } from './PayoutShareModal';
import { SharedSnapshotView } from './SharedSnapshotView';
import type { MemberAttackMetrics } from './types';
import { WarAchievementsGrid } from './WarAchievementsGrid';

// ── Public Backwards-Compatible Contracts ───────────────────────────────────

export interface MemberBonusDraft {
  enabled: boolean;
  amount: string;
}

export interface LocalPayoutState {
  financial: FinancialFieldValues;
  overrides: Record<string, string>;
  bonuses: Record<string, MemberBonusDraft>;
  enabledByMemberId: Record<string, boolean>;
  paidByMemberId: Record<string, boolean>;
  /** Optional extended dual-mode payout configuration persisted alongside legacy fields. */
  engineConfig?: Partial<PayoutEngineConfig>;
}

export interface LocalPayoutInitialState {
  financial?: Partial<{
    gross: string | number;
    expenses: string | number;
    factionPercent: string | number;
    preferredFactionBase: PreferredFactionBase;
  }>;
  overrides?: Record<string, string | number | null>;
  bonuses?: Record<string, unknown>;
  enabledByMemberId?: Record<string, boolean>;
  paidByMemberId?: Record<string, boolean>;
  engineConfig?: Partial<PayoutEngineConfig>;
}

export interface LocalPayoutSectionProps {
  factionId: number;
  roster: PayoutRosterMember[];
  initialState?: LocalPayoutInitialState | Partial<LocalPayoutState> | null;
  onStateChange?: (state: LocalPayoutState) => void;
  storageOptedIn?: boolean;
  /** Optional richer member combat/revive metrics (accepts PayoutMemberMetrics or MemberAttackMetrics). */
  memberMetrics?: ReadonlyArray<PayoutMemberMetrics | MemberAttackMetrics>;
  /** Optional war metadata for Excel export & shareable snapshots. */
  warSummary?: Partial<ShareableWarSummary>;
  /** Optional selected chains for Excel summary & shareable snapshots. */
  selectedChains?: readonly SelectedChainExportSummary[];
  /** Optional TCT payout cutoff timestamp string. */
  payoutCutoffTct?: string | null;
  /** Optional pre-populated war reward valuation items/points. */
  rewardValuation?: WarRewardValuationInput | null;
  /** Optional pre-loaded read-only shared snapshot to display directly. */
  initialSharedSnapshot?: ShareablePayoutSnapshot | null;
}

export interface LocalPayoutEvaluation {
  breakdown: FinancialBreakdown | null;
  error: string | null;
  hasOverrides: boolean;
  paidCount: number;
  eligibleCount: number;
}

export interface BulkTabOpenResult {
  attempted: number;
  opened: number;
  blocked: number;
  popupBlocked: boolean;
}

const TORN_PROFILE_BASE = 'https://www.torn.com/profiles.php?XID=';
const PRESETS_STORAGE_PREFIX = 'torn-pages:payout-presets:v1:';
const DRAFT_STORAGE_PREFIX = 'torn-pages:payout-draft:v1:';
const DRAFT_AUTOSAVE_DEBOUNCE_MS = 350;

export function buildTornProfileUrl(memberId: number): string {
  return `${TORN_PROFILE_BASE}${memberId}`;
}

function toDraftString(value: unknown, fallback: string): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return fallback;
}

function normalizeBonusEntry(raw: unknown): MemberBonusDraft | null {
  if (raw && typeof raw === 'object') {
    const record = raw as Record<string, unknown>;
    if (typeof record.enabled === 'boolean') {
      return {
        enabled: record.enabled,
        amount: toDraftString(record.amount, '0'),
      };
    }
    if (typeof record.receivesBonus === 'boolean') {
      return {
        enabled: record.receivesBonus,
        amount: toDraftString(record.bonusCash, '0'),
      };
    }
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return { enabled: true, amount: String(raw) };
  }
  return null;
}

export function normalizeLocalPayoutState(
  initial?: LocalPayoutInitialState | Partial<LocalPayoutState> | null,
): LocalPayoutState {
  const rawFinancial = initial?.financial;
  const financial: FinancialFieldValues = {
    gross: toDraftString(rawFinancial?.gross, DEFAULT_FINANCIAL_FIELD_VALUES.gross),
    expenses: toDraftString(rawFinancial?.expenses, DEFAULT_FINANCIAL_FIELD_VALUES.expenses),
    factionPercent: toDraftString(rawFinancial?.factionPercent, DEFAULT_FINANCIAL_FIELD_VALUES.factionPercent),
    preferredFactionBase: rawFinancial?.preferredFactionBase === 'gross' ? 'gross' : 'after-expenses',
  };

  const overrides: Record<string, string> = {};
  if (initial?.overrides && typeof initial.overrides === 'object') {
    for (const [key, value] of Object.entries(initial.overrides)) {
      if (value === null || value === undefined || value === '') continue;
      if (typeof value === 'string') overrides[key] = value;
      else if (typeof value === 'number' && Number.isFinite(value)) overrides[key] = String(value);
    }
  }

  const bonuses: Record<string, MemberBonusDraft> = {};
  if (initial?.bonuses && typeof initial.bonuses === 'object') {
    for (const [key, value] of Object.entries(initial.bonuses)) {
      const normalized = normalizeBonusEntry(value);
      if (normalized) bonuses[key] = normalized;
    }
  }

  const enabledByMemberId: Record<string, boolean> = {};
  if (initial?.enabledByMemberId && typeof initial.enabledByMemberId === 'object') {
    for (const [key, value] of Object.entries(initial.enabledByMemberId)) {
      if (typeof value === 'boolean') enabledByMemberId[key] = value;
    }
  }

  const paidByMemberId: Record<string, boolean> = {};
  if (initial?.paidByMemberId && typeof initial.paidByMemberId === 'object') {
    for (const [key, value] of Object.entries(initial.paidByMemberId)) {
      if (typeof value === 'boolean') paidByMemberId[key] = value;
    }
  }

  return {
    financial,
    overrides,
    bonuses,
    enabledByMemberId,
    paidByMemberId,
    ...(initial?.engineConfig ? { engineConfig: initial.engineConfig } : {}),
  };
}

/**
 * Legacy-compatible financial evaluation helper preserved for existing callers and tests.
 */
export function evaluateLocalPayout(
  factionId: number,
  roster: PayoutRosterMember[],
  state: LocalPayoutState,
): LocalPayoutEvaluation {
  const hasOverrides = Object.values(state.overrides).some(value => value !== '');
  const enabledRoster = roster.filter(member => state.enabledByMemberId[String(member.attackerId)] ?? true);

  const fallbackEligibleCount = enabledRoster.length;
  const fallbackPaidCount = enabledRoster.filter(
    member => Boolean(state.paidByMemberId[String(member.attackerId)]),
  ).length;

  try {
    const grossCash = parseCashInput(state.financial.gross);
    const expensesCash = parseCashInput(state.financial.expenses);
    const factionBasisPoints = parsePercentInput(state.financial.factionPercent);

    const recipients: FinancialRecipientInput[] = roster.map(member => {
      const idKey = String(member.attackerId);
      const enabled = state.enabledByMemberId[idKey] ?? true;
      const bonusDraft = state.bonuses[idKey];
      const receivesBonus = enabled && Boolean(bonusDraft?.enabled);
      const bonusCash = receivesBonus ? parseCashInput(bonusDraft?.amount ?? '0') : 0;
      const overrideRaw = state.overrides[idKey];
      const hasOverride = enabled && overrideRaw !== undefined && overrideRaw !== '';
      const baseAmountOverrideCash = hasOverride ? parseCashInput(overrideRaw) : undefined;
      return {
        memberId: member.attackerId,
        weight: member.validScore,
        enabled,
        receivesBonus,
        bonusCash,
        ...(baseAmountOverrideCash !== undefined ? { baseAmountOverrideCash } : {}),
      };
    });

    const breakdown = calculateFinancialPayout(
      factionId,
      roster,
      {
        version: 1,
        grossCash,
        expensesCash,
        factionBasisPoints,
      },
      recipients,
      state.financial.preferredFactionBase,
    );

    const payableRows = breakdown.distribution.filter(row => row.enabled && row.amount > 0);
    const paidCount = payableRows.filter(row => Boolean(state.paidByMemberId[String(row.memberId)])).length;

    return {
      breakdown,
      error: null,
      hasOverrides,
      paidCount,
      eligibleCount: payableRows.length,
    };
  } catch (error) {
    const message =
      error instanceof PayoutCalculationError || error instanceof Error
        ? error.message
        : 'Could not calculate payouts. Check the entered numbers.';
    return {
      breakdown: null,
      error: message,
      hasOverrides,
      paidCount: fallbackPaidCount,
      eligibleCount: fallbackEligibleCount,
    };
  }
}

export async function copyPlainPayoutAmount(
  amount: number,
  clipboard: { writeText(text: string): Promise<void> } | undefined = typeof navigator !== 'undefined'
    ? navigator.clipboard
    : undefined,
): Promise<boolean> {
  if (!Number.isSafeInteger(amount) || amount < 0 || !clipboard?.writeText) return false;
  try {
    await clipboard.writeText(String(amount));
    return true;
  } catch {
    return false;
  }
}

/**
 * Pure helper for bulk "Open all in tabs" vault payment links (#27).
 * Detects popup blockers whenever `windowOpen(url, '_blank', 'noopener,noreferrer')` returns `null`.
 */
export function openBulkVaultLinksInTabs(
  links: readonly GeneratedVaultLink[],
  windowOpen:
    | ((url: string, target?: string, features?: string) => Window | null | undefined)
    | undefined = typeof window !== 'undefined' ? window.open.bind(window) : undefined,
): BulkTabOpenResult {
  if (!windowOpen || links.length === 0) {
    return { attempted: links.length, opened: 0, blocked: links.length, popupBlocked: links.length > 0 };
  }

  let opened = 0;
  let blocked = 0;
  for (const link of links) {
    try {
      const win = windowOpen(link.url, '_blank', 'noopener,noreferrer');
      if (win === null || win === undefined) {
        blocked += 1;
      } else {
        opened += 1;
      }
    } catch {
      blocked += 1;
    }
  }

  return {
    attempted: links.length,
    opened,
    blocked,
    popupBlocked: blocked > 0,
  };
}

// ── Member Metric Derivation (Backwards-Compatible with Roster-Only Callers) ─

type ExtendedAttackMetrics = MemberAttackMetrics & {
  respect?: number;
  totalRespect?: number;
  warRespect?: number;
  chainBonusRespect?: number;
  outsideRespect?: number;
  mugs?: number;
  hospitalizations?: number;
  avgFairFight?: number;
};

function isPayoutMemberMetrics(
  entry: PayoutMemberMetrics | MemberAttackMetrics,
): entry is PayoutMemberMetrics {
  return 'memberId' in entry && 'memberName' in entry && 'warHits' in entry;
}

function hasRealRespectFields(entry: ExtendedAttackMetrics): boolean {
  return (
    entry.totalRespect !== undefined ||
    entry.respect !== undefined ||
    entry.warRespect !== undefined ||
    entry.chainBonusRespect !== undefined ||
    entry.outsideRespect !== undefined
  );
}

/**
 * Build a stable per-war scope key so auto-saved drafts and live state
 * remain strictly isolated between different wars of the same faction.
 */
export function buildPayoutWarScopeKey(
  factionId: number,
  warSummary?: Partial<ShareableWarSummary>,
): string {
  const rawWarId = warSummary?.warId;
  if (rawWarId !== null && rawWarId !== undefined && String(rawWarId).trim() !== '') {
    return `${factionId}:war:${String(rawWarId).trim()}`;
  }
  if (warSummary?.from || warSummary?.to) {
    return `${factionId}:window:${warSummary.from ?? 0}-${warSummary.to ?? 0}`;
  }
  if (warSummary?.opposingFactionName && warSummary.opposingFactionName.trim() !== '') {
    return `${factionId}:opp:${warSummary.opposingFactionName.trim().toLowerCase()}`;
  }
  return `${factionId}:default`;
}

/**
 * Guard against hydrating a stale `SavedPayoutState` from a different war or faction
 * while async war hydration is in flight.
 */
export function resolveInitialStateForWar(
  factionId: number,
  warSummary: Partial<ShareableWarSummary> | undefined,
  initialState: LocalPayoutInitialState | Partial<LocalPayoutState> | null | undefined,
): LocalPayoutInitialState | Partial<LocalPayoutState> | null {
  if (!initialState || typeof initialState !== 'object') return null;
  const scoped = initialState as Record<string, unknown>;
  if (typeof scoped.factionId === 'number' && Number.isFinite(scoped.factionId) && scoped.factionId !== factionId) {
    return null;
  }
  const activeWarId = warSummary?.warId;
  const savedWarId = scoped.warId;
  if (
    activeWarId !== null &&
    activeWarId !== undefined &&
    String(activeWarId).trim() !== '' &&
    savedWarId !== null &&
    savedWarId !== undefined &&
    String(savedWarId).trim() !== '' &&
    String(savedWarId).trim() !== String(activeWarId).trim()
  ) {
    return null;
  }
  return initialState;
}

/**
 * Derive normalized `PayoutMemberMetrics[]` from optional richer `memberMetrics`
 * (`PayoutMemberMetrics` or `MemberAttackMetrics`) or gracefully from `roster`
 * (`PayoutRosterMember[]`) when only `roster` is supplied.
 */
export function derivePayoutMembers(
  roster: readonly PayoutRosterMember[],
  memberMetrics: ReadonlyArray<PayoutMemberMetrics | MemberAttackMetrics> | undefined,
  enabledByMemberId: Readonly<Record<string, boolean>>,
): PayoutMemberMetrics[] {
  if (memberMetrics && memberMetrics.length > 0) {
    const hasAnyRealRespect = memberMetrics.some(
      entry => !isPayoutMemberMetrics(entry) && hasRealRespectFields(entry as ExtendedAttackMetrics),
    );

    return memberMetrics.map(entry => {
      if (isPayoutMemberMetrics(entry)) {
        const enabled = enabledByMemberId[String(entry.memberId)] ?? !entry.excluded;
        return {
          ...entry,
          excluded: !enabled,
        };
      }
      const ext = entry as ExtendedAttackMetrics;
      const losses = ext.warLosses ?? ext.lostWarAttacks ?? 0;
      const warHits = ext.warWins ?? Math.max(0, (ext.inside ?? 0) - losses);
      const enabled = enabledByMemberId[String(ext.attackerId)] ?? true;

      let respectValue: number;
      if (hasAnyRealRespect) {
        const rawRespect =
          ext.totalRespect !== undefined
            ? ext.totalRespect
            : ext.respect !== undefined
              ? ext.respect
              : (ext.warRespect ?? 0) + (ext.chainBonusRespect ?? 0) + (ext.outsideRespect ?? 0);
        respectValue = Number.isFinite(rawRespect) ? Math.max(0, rawRespect) : 0;
      } else {
        respectValue = Number.isFinite(ext.validScore) ? Math.max(0, ext.validScore) : 0;
      }

      return {
        memberId: ext.attackerId,
        memberName: ext.member,
        warHits: Math.max(0, warHits),
        respect: respectValue,
        outsideHits: Math.max(0, ext.validOutside ?? 0),
        otherOutsideHits: resolveOtherOutsideHits(ext),
        verifiedAssists: Math.max(0, ext.verifiedAssists ?? 0),
        unverifiedAssists: Math.max(0, ext.unverifiedAssists ?? 0),
        warLosses: Math.max(0, losses),
        mugs: Math.max(0, ext.mugs ?? 0),
        hospitalizations: Math.max(0, ext.hospitalizations ?? 0),
        friendlyRevives: Math.max(0, ext.defensiveRevives ?? 0),
        enemyRevives: Math.max(0, ext.offensiveRevives ?? 0),
        outsideRevives: Math.max(0, ext.outsideRevives ?? 0),
        defensiveHosps: Math.max(0, ext.defensiveHosps ?? 0),
        avgFairFight: Math.max(0, ext.avgFairFight ?? 0),
        lossesTaken: Math.max(0, ext.losses ?? 0),
        ...(ext.armoryXanaxTotal !== undefined
          ? { armoryXanaxTaken: Math.max(0, ext.armoryXanaxTotal) }
          : {}),
        excluded: !enabled,
      };
    });
  }

  return roster.map(member => {
    const score = Number.isFinite(member.validScore) && member.validScore > 0 ? member.validScore : 0;
    const enabled = enabledByMemberId[String(member.attackerId)] ?? true;
    return {
      memberId: member.attackerId,
      memberName: member.member,
      warHits: score,
      respect: score,
      outsideHits: 0,
      otherOutsideHits: 0,
      verifiedAssists: 0,
      unverifiedAssists: 0,
      warLosses: 0,
      mugs: 0,
      hospitalizations: 0,
      friendlyRevives: 0,
      enemyRevives: 0,
      outsideRevives: 0,
      defensiveHosps: 0,
      avgFairFight: 0,
      lossesTaken: 0,
      excluded: !enabled,
    };
  });
}

function safeParseWholeCash(raw: string): number {
  const cleaned = raw.replace(/,/g, '').trim();
  if (!cleaned) return 0;
  try {
    return parseCashInput(cleaned);
  } catch {
    return 0;
  }
}

function buildInitialEngineConfig(
  normalized: LocalPayoutState,
): PayoutEngineConfig {
  const base = createDefaultPayoutConfig(normalized.engineConfig);
  const grossBudget =
    normalized.engineConfig?.grossBudget ?? safeParseWholeCash(normalized.financial.gross);
  const expenses =
    normalized.engineConfig?.expenses ?? safeParseWholeCash(normalized.financial.expenses);

  const mergedAdjustments: Record<number, IndividualAdjustment> = {
    ...(base.individualAdjustments ?? {}),
  };

  for (const [idKey, draft] of Object.entries(normalized.bonuses)) {
    const memberId = Number(idKey);
    if (!Number.isSafeInteger(memberId) || memberId <= 0) continue;
    if (!draft.enabled) continue;
    const bonus = safeParseWholeCash(draft.amount);
    if (bonus > 0 && !mergedAdjustments[memberId]?.bonus) {
      mergedAdjustments[memberId] = {
        ...(mergedAdjustments[memberId] ?? {}),
        bonus,
      };
    }
  }

  return {
    ...base,
    grossBudget,
    expenses,
    individualAdjustments: mergedAdjustments,
  };
}

function safeReadLocalStorage(key: string): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeWriteLocalStorage(key: string, value: string): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function safeRemoveLocalStorage(key: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

// ── Main Dual-Mode Payout Workspace Component ───────────────────────────────

export function LocalPayoutSection({
  factionId,
  roster,
  initialState = null,
  onStateChange,
  storageOptedIn = false,
  memberMetrics,
  warSummary,
  selectedChains = [],
  payoutCutoffTct = null,
  rewardValuation = null,
  initialSharedSnapshot = null,
}: LocalPayoutSectionProps) {
  const warScopeKey = useMemo(
    () => buildPayoutWarScopeKey(factionId, warSummary),
    [factionId, warSummary?.warId, warSummary?.from, warSummary?.to, warSummary?.opposingFactionName],
  );

  const scopedInitialState = useMemo(
    () => resolveInitialStateForWar(factionId, warSummary, initialState),
    [factionId, warSummary?.warId, initialState],
  );

  const initialNormalized = useMemo(
    () => normalizeLocalPayoutState(scopedInitialState),
    [scopedInitialState],
  );

  const initialStateFingerprint = useMemo(() => {
    try {
      return JSON.stringify(initialNormalized);
    } catch {
      return '';
    }
  }, [initialNormalized]);

  const [legacyState, setLegacyState] = useState<LocalPayoutState>(() => initialNormalized);
  const [engineConfig, setEngineConfig] = useState<PayoutEngineConfig>(() =>
    buildInitialEngineConfig(initialNormalized),
  );
  const [grossDraft, setGrossDraft] = useState<string>(() =>
    String(buildInitialEngineConfig(initialNormalized).grossBudget),
  );
  const [expensesDraft, setExpensesDraft] = useState<string>(() =>
    String(buildInitialEngineConfig(initialNormalized).expenses),
  );
  const [weightDrafts, setWeightDrafts] = useState<Partial<Record<PerformanceMetricKey, string>>>({});
  const [rateDrafts, setRateDrafts] = useState<Partial<Record<PerformanceMetricKey, string>>>({});
  const [budgetInputError, setBudgetInputError] = useState<string | null>(null);

  // Presets & auto-saved drafts
  const [presets, setPresets] = useState<PayoutPreset[]>([]);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [draftStatusText, setDraftStatusText] = useState<string | null>(null);
  const [restoredDraftNotice, setRestoredDraftNotice] = useState<string | null>(null);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasHydratedRef = useRef(false);
  const hasEditedCurrentWarRef = useRef(false);
  const lastAppliedScopeRef = useRef<{ warScopeKey: string; initialStateFingerprint: string }>({
    warScopeKey,
    initialStateFingerprint,
  });
  const lastEmittedFingerprintRef = useRef<string | null>(null);

  // War Reward Valuation helper state
  const [rewardItems, setRewardItems] = useState<RewardItemInput[]>(() =>
    rewardValuation?.items && rewardValuation.items.length > 0
      ? [...rewardValuation.items]
      : [
          { name: 'Armor Cache', quantity: 0, unitPrice: null },
          { name: 'Heavy Arms Cache', quantity: 0, unitPrice: null },
        ],
  );
  const [rewardPoints, setRewardPoints] = useState<number>(() => rewardValuation?.points ?? 0);
  const [rewardPointPrice, setRewardPointPrice] = useState<string>(() =>
    rewardValuation?.pointPrice !== null && rewardValuation?.pointPrice !== undefined
      ? String(rewardValuation.pointPrice)
      : '',
  );
  const [rewardBonusCash, setRewardBonusCash] = useState<string>(() =>
    String(rewardValuation?.bonusCash ?? 0),
  );

  // Table & Vault actions UI state
  const [hideSlackers, setHideSlackers] = useState(false);
  const [vaultAction, setVaultAction] = useState<VaultPaymentAction>('add-to-vault');
  const [copiedMemberId, setCopiedMemberId] = useState<number | null>(null);
  const [copiedDiscordChunkIndex, setCopiedDiscordChunkIndex] = useState<number | null>(null);
  const [bulkStatusMessage, setBulkStatusMessage] = useState<string | null>(null);
  const [popupBlockerWarning, setPopupBlockerWarning] = useState<string | null>(null);
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [sharedSnapshotView, setSharedSnapshotView] = useState<ShareablePayoutSnapshot | null>(
    initialSharedSnapshot,
  );
  const [shareDecodeError, setShareDecodeError] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const discordCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const presetsStorageKey = `${PRESETS_STORAGE_PREFIX}${factionId}`;
  const draftStorageKey = `${DRAFT_STORAGE_PREFIX}${warScopeKey}`;

  // Hydrate presets & `#share=` URL hash on mount (client-only)
  useEffect(() => {
    const storedPresetsRaw = safeReadLocalStorage(presetsStorageKey);
    if (storedPresetsRaw) {
      const parsed = deserializePresets(storedPresetsRaw);
      setPresets(parsed.presets);
    }

    const tryLoadFromHash = () => {
      if (typeof window === 'undefined') return;
      const payload = extractSharePayloadFromHash(window.location.hash);
      if (!payload) return;
      void decodeShareSnapshotPayload(payload)
        .then(decoded => {
          setSharedSnapshotView(decoded);
          setShareDecodeError(null);
        })
        .catch(err => {
          setShareDecodeError(
            err instanceof Error ? err.message : 'Could not decode shared payout snapshot.',
          );
        });
    };

    tryLoadFromHash();
    if (typeof window !== 'undefined') {
      window.addEventListener('hashchange', tryLoadFromHash);
      return () => {
        window.removeEventListener('hashchange', tryLoadFromHash);
      };
    }
    return undefined;
  }, [presetsStorageKey]);

  // Isolate and reset ALL draft state whenever the active war or saved initialState changes
  useEffect(() => {
    const scopeChanged = lastAppliedScopeRef.current.warScopeKey !== warScopeKey;
    const initialChanged =
      lastAppliedScopeRef.current.initialStateFingerprint !== initialStateFingerprint;
    const isEchoOfLocalEdit =
      !scopeChanged &&
      initialChanged &&
      lastEmittedFingerprintRef.current !== null &&
      initialStateFingerprint === lastEmittedFingerprintRef.current;

    if (hasHydratedRef.current && !scopeChanged && (!initialChanged || isEchoOfLocalEdit)) {
      return;
    }

    if (draftTimerRef.current) {
      clearTimeout(draftTimerRef.current);
      draftTimerRef.current = null;
    }

    hasEditedCurrentWarRef.current = false;
    lastAppliedScopeRef.current = { warScopeKey, initialStateFingerprint };
    if (scopeChanged) {
      lastEmittedFingerprintRef.current = null;
    }

    const freshConfig = buildInitialEngineConfig(initialNormalized);
    let resolvedConfig = freshConfig;
    let resolvedPresetId: string | null = null;
    let resolvedRestoredNotice: string | null = null;

    if (storageOptedIn && !scopedInitialState?.engineConfig) {
      const storedDraftRaw = safeReadLocalStorage(draftStorageKey);
      const draft = deserializeDraft(storedDraftRaw);
      if (draft) {
        resolvedConfig = draft.config;
        resolvedPresetId = draft.activePresetId;
        resolvedRestoredNotice = `Restored auto-saved payout draft from ${draft.savedAt.slice(0, 19).replace('T', ' ')} TCT.`;
      }
    }

    if (scopeChanged || initialChanged || resolvedRestoredNotice !== null) {
      setLegacyState(initialNormalized);
      setEngineConfig(resolvedConfig);
      setGrossDraft(String(resolvedConfig.grossBudget));
      setExpensesDraft(String(resolvedConfig.expenses));
      setWeightDrafts({});
      setRateDrafts({});
      setBudgetInputError(null);
      setActivePresetId(resolvedPresetId);
      setRestoredDraftNotice(resolvedRestoredNotice);
      setDraftStatusText(null);
      setConfirmingReset(false);
    }

    if (scopeChanged) {
      setHideSlackers(false);
      setBulkStatusMessage(null);
      setPopupBlockerWarning(null);
      setExportNotice(null);
      setShareModalOpen(false);
      setRewardItems(
        rewardValuation?.items && rewardValuation.items.length > 0
          ? [...rewardValuation.items]
          : [
              { name: 'Armor Cache', quantity: 0, unitPrice: null },
              { name: 'Heavy Arms Cache', quantity: 0, unitPrice: null },
            ],
      );
      setRewardPoints(rewardValuation?.points ?? 0);
      setRewardPointPrice(
        rewardValuation?.pointPrice !== null && rewardValuation?.pointPrice !== undefined
          ? String(rewardValuation.pointPrice)
          : '',
      );
      setRewardBonusCash(String(rewardValuation?.bonusCash ?? 0));
    }

    hasHydratedRef.current = true;
  }, [
    warScopeKey,
    initialStateFingerprint,
    initialNormalized,
    scopedInitialState?.engineConfig,
    storageOptedIn,
    draftStorageKey,
    rewardValuation,
  ]);

  useEffect(
    () => () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (discordCopyTimerRef.current) clearTimeout(discordCopyTimerRef.current);
      if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
    },
    [],
  );

  // Sync legacyState upward whenever core payout values change
  const notifyParent = useCallback(
    (nextLegacy: LocalPayoutState, nextConfig: PayoutEngineConfig) => {
      hasEditedCurrentWarRef.current = true;
      const bonusesFromAdj: Record<string, MemberBonusDraft> = {};
      for (const [idKey, adj] of Object.entries(nextConfig.individualAdjustments ?? {})) {
        if ((adj.bonus ?? 0) > 0) {
          bonusesFromAdj[idKey] = { enabled: true, amount: String(adj.bonus) };
        }
      }
      const synced: LocalPayoutState = {
        ...nextLegacy,
        financial: {
          ...nextLegacy.financial,
          gross: String(nextConfig.grossBudget),
          expenses: String(nextConfig.expenses),
        },
        bonuses: bonusesFromAdj,
        engineConfig: nextConfig,
      };
      try {
        lastEmittedFingerprintRef.current = JSON.stringify(synced);
      } catch {
        lastEmittedFingerprintRef.current = null;
      }
      setLegacyState(synced);
      onStateChange?.(synced);
    },
    [onStateChange],
  );

  // Debounced per-war draft auto-save (only after an actual edit in the current war)
  useEffect(() => {
    if (!hasHydratedRef.current || !hasEditedCurrentWarRef.current) return;
    if (draftTimerRef.current) clearTimeout(draftTimerRef.current);

    const activeDraftKey = draftStorageKey;
    draftTimerRef.current = setTimeout(() => {
      const nowIso = new Date().toISOString();
      if (storageOptedIn) {
        const serialized = serializeDraft({
          version: 1,
          savedAt: nowIso,
          activePresetId,
          config: engineConfig,
        });
        const saved = safeWriteLocalStorage(activeDraftKey, serialized);
        if (saved) {
          setDraftStatusText(`Draft auto-saved at ${nowIso.slice(11, 19)} TCT`);
        }
      } else {
        setDraftStatusText('Draft active in memory');
      }
    }, DRAFT_AUTOSAVE_DEBOUNCE_MS);

    return () => {
      if (draftTimerRef.current) {
        clearTimeout(draftTimerRef.current);
        draftTimerRef.current = null;
      }
    };
  }, [engineConfig, activePresetId, storageOptedIn, draftStorageKey]);

  const updateEngineConfig = useCallback(
    (updater: (prev: PayoutEngineConfig) => PayoutEngineConfig) => {
      setEngineConfig(prev => {
        const next = updater(prev);
        notifyParent(legacyState, next);
        return next;
      });
    },
    [legacyState, notifyParent],
  );

  // Derive members & calculate deterministic dual-mode payouts
  const payoutMembers = useMemo(
    () => derivePayoutMembers(roster, memberMetrics, legacyState.enabledByMemberId),
    [roster, memberMetrics, legacyState.enabledByMemberId],
  );

  const hasArmoryXanaxData = useMemo(() => {
    if (!memberMetrics || memberMetrics.length === 0) return false;
    return memberMetrics.some(entry =>
      isPayoutMemberMetrics(entry)
        ? entry.armoryXanaxTaken !== undefined
        : entry.armoryXanaxTotal !== undefined,
    );
  }, [memberMetrics]);

  const calculation = useMemo<{
    result: PayoutCalculationResult | null;
    error: string | null;
  }>(() => {
    try {
      const result = calculatePayouts(payoutMembers, engineConfig);
      return { result, error: null };
    } catch (err) {
      return {
        result: null,
        error: err instanceof Error ? err.message : 'Unable to calculate payouts.',
      };
    }
  }, [payoutMembers, engineConfig]);

  const result = calculation.result;

  // Achievements (always 8 cards)
  const achievements = useMemo(
    () => (result ? evaluateWarAchievementsFromPayout(result) : []),
    [result],
  );

  // Torn Faction Vault entries & live paid progress
  const vaultEntries = useMemo<VaultPaymentEntry[]>(() => {
    if (!result) return [];
    return result.members.map(row => ({
      memberId: row.memberId,
      memberName: row.memberName,
      amount: row.finalPayout,
      paid: Boolean(legacyState.paidByMemberId[String(row.memberId)]),
      excluded: row.excluded,
    }));
  }, [result, legacyState.paidByMemberId]);

  const unpaidVaultSummary = useMemo(
    () => getUnpaidVaultLinks(vaultEntries, { action: vaultAction }),
    [vaultEntries, vaultAction],
  );

  // Active preset & dirty check
  const activePreset = useMemo(
    () => getPresetById(presets, activePresetId) ?? null,
    [presets, activePresetId],
  );
  const presetDirty = useMemo(
    () => isPresetModified(engineConfig, activePreset),
    [engineConfig, activePreset],
  );

  // Reward valuation live calculation
  const valuationResult = useMemo(() => {
    const parsedPointPrice =
      rewardPointPrice.trim() === ''
        ? null
        : Number.isFinite(Number(rewardPointPrice)) && Number(rewardPointPrice) >= 0
          ? Number(rewardPointPrice)
          : null;
    return estimateWarRewardValue({
      items: rewardItems,
      points: Math.max(0, Math.round(rewardPoints || 0)),
      pointPrice: parsedPointPrice,
      bonusCash: safeParseWholeCash(rewardBonusCash),
    });
  }, [rewardItems, rewardPoints, rewardPointPrice, rewardBonusCash]);

  const warSummaryKey = useMemo(() => {
    try {
      return JSON.stringify(warSummary ?? null);
    } catch {
      return '';
    }
  }, [warSummary]);

  const selectedChainsKey = useMemo(() => {
    try {
      return JSON.stringify(selectedChains);
    } catch {
      return '';
    }
  }, [selectedChains]);

  // Shareable snapshot built from normalized result (strictly zero API keys).
  // Keyed on stable serialized summary/chains so unrelated parent renders don't churn the share modal.
  const shareableSnapshot = useMemo<ShareablePayoutSnapshot | null>(() => {
    if (!result) return null;
    return createShareableSnapshot({
      warSummary: {
        factionId,
        ...warSummary,
      },
      selectedChains,
      payoutCutoffTct,
      config: engineConfig,
      result,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, factionId, warSummaryKey, selectedChainsKey, payoutCutoffTct, engineConfig]);

  // Visible members in main table (honoring Hide Slackers toggle)
  const visibleMembers = useMemo<MemberPayoutBreakdown[]>(() => {
    if (!result) return [];
    return hideSlackers ? result.members.filter(m => !m.isSlacker) : result.members;
  }, [result, hideSlackers]);

  // Discord payout summary (auto-chunked under Discord's 2,000-character limit)
  const discordPayoutSummary = useMemo(() => {
    if (!result) return null;
    return buildDiscordPayoutSummary(result, engineConfig, {
      factionName: warSummary?.factionName,
      opposingFactionName: warSummary?.opposingFactionName,
      warId: warSummary?.warId,
      payoutCutoffTct,
    });
  }, [
    result,
    engineConfig,
    warSummary?.factionName,
    warSummary?.opposingFactionName,
    warSummary?.warId,
    payoutCutoffTct,
  ]);

  // Footer totals summed across included/paid members
  const footerTotals = useMemo(() => {
    if (!result) return null;
    const paidMembers = result.qualifiedMembers;
    let warHits = 0;
    let respect = 0;
    let weightedFfSum = 0;
    let weightedFfHits = 0;
    let simpleFfSum = 0;
    let simpleFfCount = 0;
    let performancePay = 0;
    let ruleNet = 0;
    let individualBonus = 0;
    let individualPenalty = 0;
    let finalPayout = 0;
    let paidCount = 0;

    for (const row of paidMembers) {
      warHits += row.metrics.warHits;
      respect += row.metrics.respect;
      if (row.metrics.avgFairFight > 0) {
        if (row.metrics.warHits > 0) {
          weightedFfSum += row.metrics.avgFairFight * row.metrics.warHits;
          weightedFfHits += row.metrics.warHits;
        }
        simpleFfSum += row.metrics.avgFairFight;
        simpleFfCount += 1;
      }
      performancePay += row.performancePay;
      ruleNet += row.ruleBonus - row.rawRulePenalty;
      individualBonus += row.individualBonus;
      individualPenalty += row.individualPenalty;
      finalPayout += row.finalPayout;
      if (row.finalPayout > 0) paidCount += 1;
    }

    const avgFairFight =
      weightedFfHits > 0
        ? weightedFfSum / weightedFfHits
        : simpleFfCount > 0
          ? simpleFfSum / simpleFfCount
          : 0;

    return {
      memberCount: paidMembers.length,
      paidCount,
      warHits,
      respect,
      avgFairFight,
      performancePay,
      ruleNet,
      individualBonus,
      individualPenalty,
      finalPayout,
    };
  }, [result]);

  // ── Handlers ──────────────────────────────────────────────────────────────

  const handleGrossChange = (raw: string) => {
    setGrossDraft(raw);
    try {
      const cash = parseCashInput(raw);
      setBudgetInputError(null);
      updateEngineConfig(prev => ({ ...prev, grossBudget: cash }));
    } catch (err) {
      setBudgetInputError(err instanceof Error ? err.message : 'Enter a whole-dollar Gross Budget.');
    }
  };

  const handleExpensesChange = (raw: string) => {
    setExpensesDraft(raw);
    try {
      const cash = parseCashInput(raw);
      setBudgetInputError(null);
      updateEngineConfig(prev => ({ ...prev, expenses: cash }));
    } catch (err) {
      setBudgetInputError(err instanceof Error ? err.message : 'Enter a whole-dollar Expenses amount.');
    }
  };

  const handleApplyRewardValuation = () => {
    const estimated = valuationResult.estimatedGrossCash;
    setGrossDraft(String(estimated));
    setBudgetInputError(null);
    updateEngineConfig(prev => ({ ...prev, grossBudget: estimated }));
  };

  const handleModeChange = (mode: PayoutMode) => {
    updateEngineConfig(prev => ({ ...prev, mode }));
  };

  const handleWeightChange = (metric: PerformanceMetricKey, raw: string) => {
    setWeightDrafts(prev => ({ ...prev, [metric]: raw }));
    const trimmed = raw.trim();
    const num = trimmed === '' ? 0 : Number(trimmed);
    if (!Number.isFinite(num) || num < 0) return;
    const clean = Number(formatCleanDecimal(num));
    updateEngineConfig(prev => ({
      ...prev,
      weights: { ...(prev.weights ?? {}), [metric]: clean } as PercentageWeights,
    }));
  };

  const handleFlatRateChange = (metric: PerformanceMetricKey, raw: string) => {
    setRateDrafts(prev => ({ ...prev, [metric]: raw }));
    const cleaned = raw.replace(/,/g, '').trim();
    const num = cleaned === '' ? 0 : Number(cleaned);
    if (!Number.isFinite(num) || num < 0) return;
    const clean = Number(formatCleanDecimal(num));
    updateEngineConfig(prev => ({
      ...prev,
      flatRates: { ...(prev.flatRates ?? {}), [metric]: clean } as FlatRateSchedule,
    }));
  };

  const handleIndividualAdjustmentChange = (
    memberId: number,
    field: 'bonus' | 'penalty' | 'note',
    raw: string,
  ) => {
    updateEngineConfig(prev => {
      const nextAdj = { ...(prev.individualAdjustments ?? {}) };
      const existing = { ...(nextAdj[memberId] ?? {}) };
      if (field === 'note') {
        const trimmed = raw.trim();
        if (trimmed) existing.note = trimmed;
        else delete existing.note;
      } else {
        const amount = safeParseWholeCash(raw);
        if (amount > 0) existing[field] = amount;
        else delete existing[field];
      }

      if (!existing.bonus && !existing.penalty && !existing.note) {
        delete nextAdj[memberId];
      } else {
        nextAdj[memberId] = existing;
      }
      return { ...prev, individualAdjustments: nextAdj };
    });
  };

  const handleToggleInclude = (memberId: number, checked: boolean) => {
    const idKey = String(memberId);
    const nextLegacy: LocalPayoutState = {
      ...legacyState,
      enabledByMemberId: { ...legacyState.enabledByMemberId, [idKey]: checked },
    };
    notifyParent(nextLegacy, engineConfig);
  };

  const handleToggleSlackerOverride = (memberId: number, includeAnyway: boolean) => {
    const idKey = String(memberId);
    updateEngineConfig(prev => {
      const nextSet = new Set((prev.slackerOverrideIds ?? []).map(String));
      if (includeAnyway) nextSet.add(idKey);
      else nextSet.delete(idKey);
      return {
        ...prev,
        slackerOverrideIds: Array.from(nextSet).sort((a, b) => Number(a) - Number(b)),
      };
    });
  };

  const handleCopyDiscordSummary = async (chunkIndex: number) => {
    if (!discordPayoutSummary) return;
    const text = discordPayoutSummary.chunks[chunkIndex];
    if (!text) return;
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
        setExportNotice('Could not copy to clipboard in this browser.');
        return;
      }
      await navigator.clipboard.writeText(text);
      setCopiedDiscordChunkIndex(chunkIndex);
      setExportNotice(
        discordPayoutSummary.chunks.length === 1
          ? 'Copied Discord payout summary to clipboard.'
          : `Copied Discord payout summary Part ${chunkIndex + 1} of ${discordPayoutSummary.chunks.length}.`,
      );
      if (discordCopyTimerRef.current) clearTimeout(discordCopyTimerRef.current);
      discordCopyTimerRef.current = setTimeout(() => {
        setCopiedDiscordChunkIndex(current => (current === chunkIndex ? null : current));
      }, 2000);
    } catch {
      setExportNotice('Clipboard write failed — check browser clipboard permissions.');
    }
  };

  const handleTogglePaid = (memberId: number, checked: boolean) => {
    const idKey = String(memberId);
    const nextLegacy: LocalPayoutState = {
      ...legacyState,
      paidByMemberId: { ...legacyState.paidByMemberId, [idKey]: checked },
    };
    notifyParent(nextLegacy, engineConfig);
  };

  const handleCopyAmount = async (memberId: number, amount: number) => {
    const copied = await copyPlainPayoutAmount(amount);
    if (!copied) return;
    setCopiedMemberId(memberId);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      setCopiedMemberId(current => (current === memberId ? null : current));
    }, 1500);
  };

  const handleCopyAllVaultLinks = async () => {
    const text = formatBulkVaultLinksText(vaultEntries, {
      action: vaultAction,
      unpaidOnly: true,
      header: warSummary?.opposingFactionName
        ? `War Payout Vault Links vs. ${warSummary.opposingFactionName}`
        : 'Torn Faction Vault Payment Links',
    });
    if (!text) {
      setBulkStatusMessage('No unpaid vault links available to copy.');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setBulkStatusMessage(
        `Copied ${unpaidVaultSummary.unpaidCount} unpaid vault link${unpaidVaultSummary.unpaidCount === 1 ? '' : 's'} to clipboard.`,
      );
      setPopupBlockerWarning(null);
    } catch {
      setBulkStatusMessage('Clipboard write failed — check browser clipboard permissions.');
    }
  };

  const handleOpenAllVaultTabs = () => {
    if (unpaidVaultSummary.links.length === 0) {
      setBulkStatusMessage('All payable members are already marked Paid (no unpaid links to open).');
      return;
    }
    const outcome = openBulkVaultLinksInTabs(unpaidVaultSummary.links);
    if (outcome.popupBlocked) {
      setPopupBlockerWarning(
        `Your browser blocked ${outcome.blocked} of ${outcome.attempted} vault tab${outcome.attempted === 1 ? '' : 's'}. Allow pop-ups for this site in your browser address bar, or click "Copy all links" to open them manually.`,
      );
      setBulkStatusMessage(
        outcome.opened > 0
          ? `Opened ${outcome.opened} tab${outcome.opened === 1 ? '' : 's'}; ${outcome.blocked} blocked by popup blocker.`
          : null,
      );
    } else {
      setPopupBlockerWarning(null);
      setBulkStatusMessage(
        `Opened ${outcome.opened} unpaid Torn Faction Vault tab${outcome.opened === 1 ? '' : 's'}.`,
      );
    }
  };

  const handleSelectPreset = (presetId: string | null) => {
    setActivePresetId(presetId);
    if (!presetId) return;
    const found = getPresetById(presets, presetId);
    if (!found) return;
    const applied = applyPresetToConfig(engineConfig, found);
    setWeightDrafts({});
    setRateDrafts({});
    updateEngineConfig(() => applied);
  };

  const handleSavePreset = (name: string, overwriteExistingId?: string) => {
    let nextPresets: PayoutPreset[];
    let nextActiveId: string;

    if (overwriteExistingId) {
      nextPresets = updatePresetConfig(presets, overwriteExistingId, engineConfig);
      nextActiveId = overwriteExistingId;
    } else {
      const created = createPreset(name, engineConfig);
      nextPresets = upsertPreset(presets, created);
      nextActiveId = created.id;
    }

    setPresets(nextPresets);
    setActivePresetId(nextActiveId);
    safeWriteLocalStorage(presetsStorageKey, serializePresets(nextPresets));
  };

  const handleDeletePreset = (presetId: string) => {
    const nextPresets = deletePreset(presets, presetId);
    setPresets(nextPresets);
    if (activePresetId === presetId) setActivePresetId(null);
    safeWriteLocalStorage(presetsStorageKey, serializePresets(nextPresets));
  };

  const handleResetDefaults = () => {
    const fresh = createDefaultPayoutConfig({
      grossBudget: engineConfig.grossBudget,
      expenses: engineConfig.expenses,
    });
    setWeightDrafts({});
    setRateDrafts({});
    setActivePresetId(null);
    setRestoredDraftNotice(null);
    setConfirmingReset(false);
    safeRemoveLocalStorage(draftStorageKey);
    const nextLegacy: LocalPayoutState = {
      ...legacyState,
      overrides: {},
      bonuses: {},
      enabledByMemberId: {},
    };
    setEngineConfig(fresh);
    notifyParent(nextLegacy, fresh);
  };

  const handleExportExcel = async () => {
    if (!result) return;
    setIsExportingExcel(true);
    setExportNotice(null);
    try {
      const exported = await exportWarPayoutWorkbook(result, engineConfig, {
        factionId,
        factionName: warSummary?.factionName,
        opposingFactionName: warSummary?.opposingFactionName,
        warId: warSummary?.warId,
        payoutCutoffTct,
        selectedChains,
        countedTotalHits: warSummary?.countedTotalHits,
        fullChainTotalHits: warSummary?.fullChainTotalHits,
        countedTotalRespect: warSummary?.countedTotalRespect,
        fullChainTotalRespect: warSummary?.fullChainTotalRespect,
        paidByMemberId: legacyState.paidByMemberId,
        vaultAction,
        armoryXanaxMembers: memberMetrics?.filter(
          (m): m is MemberAttackMetrics => 'attackerId' in m,
        ),
      });
      setExportNotice(
        `Exported ${exported.filename} (${exported.sheetNames.length} sheets: ${exported.sheetNames.join(', ')}).`,
      );
    } catch (err) {
      setExportNotice(
        err instanceof Error ? `Excel export failed: ${err.message}` : 'Excel export failed.',
      );
    } finally {
      setIsExportingExcel(false);
    }
  };

  // If viewing a shared read-only snapshot, render SharedSnapshotView cleanly
  if (sharedSnapshotView) {
    return (
      <section className="archive-payout-panel" aria-label="Shared payout snapshot view">
        <SharedSnapshotView
          snapshot={sharedSnapshotView}
          onExit={() => {
            setSharedSnapshotView(null);
            if (typeof window !== 'undefined' && window.location.hash.startsWith('#share=')) {
              try {
                window.history.replaceState(null, '', window.location.pathname + window.location.search);
              } catch {
                // ignore history restrictions
              }
            }
          }}
        />
      </section>
    );
  }

  const netCash = result ? result.budget.netCash : engineConfig.grossBudget - engineConfig.expenses;
  const activeError = budgetInputError ?? calculation.error;

  return (
    <section className="archive-payout-panel space-y-5" aria-label="Local payout calculator">
      {/* Header */}
      <div className="news-entry-header">
        <div className="space-y-1">
          <h3 className="theme-section-title">War Payouts</h3>
          <p className="news-deck text-sm">
            Split your war payout by Percentage or Flat Rates after expenses, add custom bonus or penalty rules, open Torn Faction Vault pay links, download Excel reports, or share a read-only link.
          </p>
        </div>
      </div>

      {!storageOptedIn && (
        <p className="text-xs theme-text-muted">
          Paid checkmarks and draft payout numbers clear when you leave unless you turn on browser saving in Privacy &amp; Storage.
        </p>
      )}

      {shareDecodeError && (
        <div role="alert" className="news-clipping border-error text-error text-sm flex items-center justify-between gap-2">
          <span>Shared snapshot link could not be loaded: {shareDecodeError}</span>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            onClick={() => setShareDecodeError(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {restoredDraftNotice && (
        <div
          role="status"
          className="news-clipping border-info text-sm flex flex-wrap items-center justify-between gap-2"
        >
          <span>{restoredDraftNotice}</span>
          <button
            type="button"
            className={`btn btn-ghost btn-xs min-h-8 ${tableControlFocus}`}
            onClick={() => setRestoredDraftNotice(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Allocation Bar & Primary Export / Share Actions (inline, never colliding with sticky report tabs) */}
      {result && (
        <PayoutAllocationBar
          allocationBar={result.allocationBar}
          budget={result.budget}
          paidCount={unpaidVaultSummary.paidCount}
          payableCount={unpaidVaultSummary.totalPayableCount}
          isExportingExcel={isExportingExcel}
          onExportExcel={() => void handleExportExcel()}
          onShareResults={() => setShareModalOpen(true)}
          discordChunksCount={discordPayoutSummary?.chunks.length ?? 1}
          copiedDiscordChunkIndex={copiedDiscordChunkIndex}
          onCopyDiscordSummary={idx => void handleCopyDiscordSummary(idx)}
        />
      )}

      {exportNotice && (
        <p role="status" aria-live="polite" className="text-xs font-medium text-success">
          {exportNotice}
        </p>
      )}

      {/* Gross − Expenses = Net Budget Card */}
      <div className="theme-panel p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--theme-separator)]">
          <h4 className="font-bold text-sm text-base-content">Budget &amp; Expenses</h4>
          {confirmingReset ? (
            <div
              className="inline-flex flex-wrap items-center gap-2 rounded border border-warning/60 bg-base-200 px-2.5 py-1 text-xs"
              role="alert"
            >
              <span className="font-semibold text-base-content">Reset payout settings?</span>
              <button
                type="button"
                className={`btn btn-error btn-xs min-h-8 ${tableControlFocus}`}
                onClick={handleResetDefaults}
              >
                Yes, Reset
              </button>
              <button
                type="button"
                className={`btn btn-ghost btn-xs min-h-8 ${tableControlFocus}`}
                onClick={() => setConfirmingReset(false)}
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              className={`btn btn-ghost btn-xs min-h-9 gap-1.5 ${tableControlFocus}`}
              onClick={() => setConfirmingReset(true)}
            >
              <Icon name="reset" />
              <span>Reset to defaults</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <label className="theme-field" htmlFor="local-payout-gross">
            <span className="text-xs font-bold">Gross Budget ($)</span>
            <PayoutNumberInput
              id="local-payout-gross"
              className="input input-bordered input-sm w-full text-right"
              placeholder="0"
              value={grossDraft}
              onChange={handleGrossChange}
            />
          </label>

          <label className="theme-field" htmlFor="local-payout-expenses">
            <span className="text-xs font-bold">Expenses ($)</span>
            <PayoutNumberInput
              id="local-payout-expenses"
              className="input input-bordered input-sm w-full text-right"
              placeholder="0"
              value={expensesDraft}
              onChange={handleExpensesChange}
            />
          </label>

          <div className="theme-panel-raised p-2.5 flex flex-col justify-center">
            <span className="news-byline">Net Distributable Budget (Gross − Expenses)</span>
            <span
              className={`text-lg font-bold ledger-num ${
                netCash < 0 ? 'text-error' : 'text-base-content'
              }`}
            >
              {formatDollarAmount(netCash)}
            </span>
          </div>
        </div>

        {/* Optional War Reward Valuation Helper */}
        <details className="war-disclosure war-disclosure-inset">
          <summary className="flex flex-wrap items-center justify-between gap-2">
            <span className="war-disclosure-title text-sm flex items-center gap-1.5">
              <Icon name="coins" />
              <span>War Reward Valuation Helper (Caches, Items &amp; Points)</span>
            </span>
            <span className="text-xs font-bold ledger-num text-primary">
              Est. {formatDollarAmount(valuationResult.estimatedGrossCash)}
            </span>
          </summary>
          <div className="war-disclosure-body space-y-3">
            <p className="text-xs theme-text-muted">
              Estimate the cash value of Ranked War reward caches, items, and points alongside your Gross budget.
            </p>

            <div className="space-y-2">
              {rewardItems.map((item, idx) => (
                <div key={`${item.name}-${idx}`} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
                  <label className="theme-field sm:col-span-2">
                    <span className="text-xs theme-text-muted">Cache / Item Name</span>
                    <input
                      type="text"
                      className="input input-bordered input-sm"
                      value={item.name}
                      onChange={e =>
                        setRewardItems(prev =>
                          prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row)),
                        )
                      }
                    />
                  </label>
                  <label className="theme-field">
                    <span className="text-xs theme-text-muted">Qty</span>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      className="input input-bordered input-sm text-right"
                      value={item.quantity}
                      onChange={e => {
                        const qty = Math.max(0, Math.round(Number(e.target.value) || 0));
                        setRewardItems(prev =>
                          prev.map((row, i) => (i === idx ? { ...row, quantity: qty } : row)),
                        );
                      }}
                    />
                  </label>
                  <label className="theme-field">
                    <span className="text-xs theme-text-muted">Unit Market Value ($)</span>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      className="input input-bordered input-sm text-right"
                      placeholder="Market price"
                      value={item.unitPrice ?? ''}
                      onChange={e => {
                        const raw = e.target.value.trim();
                        const price = raw === '' ? null : Math.max(0, Number(raw) || 0);
                        setRewardItems(prev =>
                          prev.map((row, i) => (i === idx ? { ...row, unitPrice: price } : row)),
                        );
                      }}
                    />
                  </label>
                </div>
              ))}

              <button
                type="button"
                className={`btn btn-ghost btn-xs min-h-9 ${tableControlFocus}`}
                onClick={() =>
                  setRewardItems(prev => [...prev, { name: 'War Cache', quantity: 1, unitPrice: null }])
                }
              >
                + Add Cache / Item Row
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label className="theme-field">
                <span className="text-xs theme-text-muted">Reward Points</span>
                <input
                  type="number"
                  min={0}
                  step={1}
                  className="input input-bordered input-sm text-right"
                  value={rewardPoints}
                  onChange={e => setRewardPoints(Math.max(0, Math.round(Number(e.target.value) || 0)))}
                />
              </label>
              <label className="theme-field">
                <span className="text-xs theme-text-muted">Point Price ($)</span>
                <input
                  type="number"
                  min={0}
                  step={1}
                  className="input input-bordered input-sm text-right"
                  placeholder="e.g. 45000"
                  value={rewardPointPrice}
                  onChange={e => setRewardPointPrice(e.target.value)}
                />
              </label>
              <label className="theme-field">
                <span className="text-xs theme-text-muted">Direct Cash Bonus ($)</span>
                <PayoutNumberInput
                  className="input input-bordered input-sm text-right"
                  value={rewardBonusCash}
                  onChange={setRewardBonusCash}
                />
              </label>
            </div>

            {valuationResult.hasIncompletePricing && (
              <p className="text-xs text-warning">
                Missing market price for: {valuationResult.missingPriceItems.join(', ')}.
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--theme-separator)]">
              <div className="text-xs ledger-num">
                Items: <strong>{formatDollarAmount(valuationResult.itemsTotalCash)}</strong> · Points:{' '}
                <strong>{formatDollarAmount(valuationResult.pointsTotalCash)}</strong> · Estimated Gross:{' '}
                <strong className="text-primary">
                  {formatDollarAmount(valuationResult.estimatedGrossCash)}
                </strong>
              </div>
              <button
                type="button"
                className={`btn btn-outline btn-xs sm:btn-sm min-h-9 ${tableControlFocus}`}
                onClick={handleApplyRewardValuation}
              >
                Apply Estimated Gross
              </button>
            </div>
          </div>
        </details>
      </div>

      {/* Mode Toggle + Metric Weights / Flat Rates Panel */}
      <div className="theme-panel p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h4 className="font-bold text-sm text-base-content">Payout Mode &amp; Metric Schedule</h4>
            <p className="text-xs theme-text-muted">
              Switch between Percentage Weights (split Net pool by %) and Flat Rates (fixed $ per hit/unit).
            </p>
          </div>

          <div className="join" role="group" aria-label="Payout calculation mode">
            <button
              type="button"
              className={`btn btn-sm join-item min-h-10 ${
                engineConfig.mode === 'percentage' ? 'btn-primary' : 'btn-outline'
              } ${tableControlFocus}`}
              aria-pressed={engineConfig.mode === 'percentage'}
              onClick={() => handleModeChange('percentage')}
            >
              Percentage Mode (%)
            </button>
            <button
              type="button"
              className={`btn btn-sm join-item min-h-10 ${
                engineConfig.mode === 'flat-rate' ? 'btn-primary' : 'btn-outline'
              } ${tableControlFocus}`}
              aria-pressed={engineConfig.mode === 'flat-rate'}
              onClick={() => handleModeChange('flat-rate')}
            >
              Flat Rate Mode ($)
            </button>
          </div>
        </div>

        {engineConfig.mode === 'percentage' && result?.weightValidation && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`badge badge-sm font-semibold ${
                  result.weightValidation.status === 'valid'
                    ? 'badge-success'
                    : result.weightValidation.status === 'over'
                      ? 'badge-error'
                      : 'badge-warning'
                }`}
              >
                Total Weight: {formatCleanDecimal(result.weightValidation.totalWeight)}%
                {result.weightValidation.status === 'valid'
                  ? ' (100% Balanced)'
                  : result.weightValidation.status === 'under'
                    ? ` (${formatCleanDecimal(result.weightValidation.remainingWeight)}% remaining)`
                    : result.weightValidation.status === 'over'
                      ? ` (${formatCleanDecimal(result.weightValidation.excessWeight)}% over 100%)`
                      : ' (Empty)'}
              </span>
            </div>

            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                className="checkbox checkbox-primary checkbox-xs"
                checked={engineConfig.redistributeZeroMetrics === true}
                onChange={e =>
                  updateEngineConfig(prev => ({
                    ...prev,
                    redistributeZeroMetrics: e.target.checked,
                  }))
                }
              />
              <span>Redistribute weights from 0-activity metrics</span>
            </label>
          </div>
        )}

        {/* Metric Inputs Grid — always editable even when totalUnits === 0 */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {PERFORMANCE_METRIC_KEYS.map(metricKey => {
            const breakdown = result?.metricBreakdowns[metricKey];
            const totalUnits = breakdown?.totalUnits ?? 0;
            const allocatedCash = breakdown?.allocatedCash ?? 0;
            const isPercentage = engineConfig.mode === 'percentage';
            const inputValue = isPercentage
              ? weightDrafts[metricKey] ?? formatCleanDecimal(engineConfig.weights[metricKey] ?? 0)
              : rateDrafts[metricKey] ?? formatCleanDecimal(engineConfig.flatRates[metricKey] ?? 0);

            return (
              <div key={metricKey} className="theme-panel-raised p-2.5 space-y-1.5">
                <div className="flex items-center justify-between gap-1 text-xs">
                  <label
                    htmlFor={`local-payout-metric-${metricKey}`}
                    className="font-semibold text-base-content truncate"
                  >
                    {PERFORMANCE_METRIC_LABELS[metricKey]}
                  </label>
                  <span className="badge badge-ghost badge-xs ledger-num shrink-0">
                    {formatCleanDecimal(totalUnits, 1)} units
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <input
                    id={`local-payout-metric-${metricKey}`}
                    type="text"
                    inputMode="decimal"
                    className="input input-bordered input-sm w-full text-right ledger-num"
                    aria-label={
                      isPercentage
                        ? `${PERFORMANCE_METRIC_LABELS[metricKey]} percentage weight`
                        : `${PERFORMANCE_METRIC_LABELS[metricKey]} flat rate dollars`
                    }
                    value={inputValue}
                    onChange={e =>
                      isPercentage
                        ? handleWeightChange(metricKey, e.target.value)
                        : handleFlatRateChange(metricKey, e.target.value)
                    }
                    onBlur={() => {
                      if (isPercentage) {
                        setWeightDrafts(prev => {
                          const next = { ...prev };
                          delete next[metricKey];
                          return next;
                        });
                      } else {
                        setRateDrafts(prev => {
                          const next = { ...prev };
                          delete next[metricKey];
                          return next;
                        });
                      }
                    }}
                  />
                  <span className="text-xs font-bold theme-text-muted shrink-0">
                    {isPercentage ? '%' : '$/u'}
                  </span>
                </div>

                <div className="flex items-center justify-between text-xs theme-text-muted ledger-num">
                  <span>Pool: {formatDollarAmount(allocatedCash)}</span>
                  {breakdown?.unallocatedReason === 'no-activity' && (
                    <span className="text-warning">0 activity</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Validation Errors & Warnings */}
      {activeError && (
        <div id="local-payout-error" role="alert" className="news-clipping border-error text-error text-sm">
          <span>{activeError}</span>
        </div>
      )}

      {result && result.validationIssues.length > 0 && (
        <ul className="space-y-1.5" aria-label="Payout validation notices">
          {result.validationIssues.map((issue, idx) => (
            <li
              key={`${issue.code}-${idx}`}
              role={issue.severity === 'error' ? 'alert' : 'status'}
              className={`news-clipping text-xs ${
                issue.severity === 'error'
                  ? 'border-error text-error font-semibold'
                  : issue.severity === 'warning'
                    ? 'border-warning text-warning'
                    : 'border-info theme-text-muted'
              }`}
            >
              {issue.message}
            </li>
          ))}
        </ul>
      )}

      {/* Rules, Qualification, Penalty Cap & Named Presets Editor */}
      <PayoutRulesEditor
        idPrefix="local-payout-rules"
        minAttacksRequired={engineConfig.minAttacksRequired ?? 0}
        minAttacksMetric={engineConfig.minAttacksMetric ?? 'warHits'}
        penaltyCap={engineConfig.penaltyCap ?? null}
        rules={engineConfig.rules ?? []}
        presets={presets}
        activePresetId={activePresetId}
        isPresetDirty={presetDirty}
        draftStatusText={draftStatusText}
        hasArmoryXanaxData={hasArmoryXanaxData}
        onMinAttacksChange={(minAttacksRequired, minAttacksMetric: MinAttacksMetric) =>
          updateEngineConfig(prev => ({ ...prev, minAttacksRequired, minAttacksMetric }))
        }
        onPenaltyCapChange={(penaltyCap: PenaltyCap) =>
          updateEngineConfig(prev => ({ ...prev, penaltyCap }))
        }
        onRulesChange={(rules: PayoutRule[]) =>
          updateEngineConfig(prev => ({ ...prev, rules }))
        }
        onSelectPreset={handleSelectPreset}
        onSavePreset={handleSavePreset}
        onDeletePreset={handleDeletePreset}
      />

      {/* Torn Faction Vault Bulk Actions Bar & Paid Progress (#27) */}
      <div
        className="theme-panel p-4 space-y-3"
        role="region"
        aria-label="Torn Faction Vault bulk payment actions"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="font-bold text-sm text-base-content">Torn Faction Vault Payments</h4>
              <span className="badge badge-success badge-sm font-bold ledger-num">
                {unpaidVaultSummary.paidCount} / {unpaidVaultSummary.totalPayableCount} paid
              </span>
              <span className="text-xs theme-text-muted ledger-num">
                ({formatDollarAmount(unpaidVaultSummary.paidCash)} of{' '}
                {formatDollarAmount(unpaidVaultSummary.totalPayableCash)})
              </span>
            </div>
            <p className="text-xs theme-text-muted">
              Generate validated pre-filled Torn Faction Vault links for each payable member or pay unpaid members in bulk.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs">
              <span className="theme-text-muted">Vault action:</span>
              <select
                aria-label="Torn Vault payment action"
                className="select select-bordered select-xs min-h-9"
                value={vaultAction}
                onChange={e =>
                  setVaultAction(e.target.value === 'give-money' ? 'give-money' : 'add-to-vault')
                }
              >
                <option value="add-to-vault">Add to Vault</option>
                <option value="give-money">Give Cash</option>
              </select>
            </label>

            <button
              type="button"
              className={`btn btn-outline btn-xs sm:btn-sm min-h-10 ${tableControlFocus}`}
              disabled={unpaidVaultSummary.unpaidCount === 0}
              onClick={() => void handleCopyAllVaultLinks()}
            >
              Copy all links ({unpaidVaultSummary.unpaidCount})
            </button>

            <button
              type="button"
              className={`btn btn-primary btn-xs sm:btn-sm min-h-10 ${tableControlFocus}`}
              disabled={unpaidVaultSummary.unpaidCount === 0}
              onClick={handleOpenAllVaultTabs}
            >
              Open all in tabs ({unpaidVaultSummary.unpaidCount})
            </button>

            <label className="inline-flex items-center gap-1.5 cursor-pointer text-xs font-semibold pl-1">
              <input
                type="checkbox"
                className={`toggle toggle-xs toggle-primary ${tableControlFocus}`}
                checked={hideSlackers}
                onChange={e => setHideSlackers(e.target.checked)}
              />
              <span>Hide Slackers</span>
            </label>
          </div>
        </div>

        {bulkStatusMessage && (
          <p role="status" aria-live="polite" className="text-xs font-medium text-success">
            {bulkStatusMessage}
          </p>
        )}

        {popupBlockerWarning && (
          <div role="alert" className="news-clipping border-warning text-warning text-xs space-y-1">
            <p className="font-semibold">Popup Blocker Detected</p>
            <p>{popupBlockerWarning}</p>
          </div>
        )}

        {unpaidVaultSummary.invalid.length > 0 && (
          <div role="alert" className="news-clipping border-error text-error text-xs space-y-1">
            <p className="font-semibold">
              {unpaidVaultSummary.invalid.length} member payment link(s) failed validation:
            </p>
            <ul className="list-disc pl-5">
              {unpaidVaultSummary.invalid.map((inv, idx) => (
                <li key={`${String(inv.memberId)}-${idx}`}>
                  {inv.memberName || `ID ${String(inv.memberId)}`}: {inv.errors.join(' ')}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Member Payouts Table */}
      <div className="overflow-x-auto theme-panel-raised">
        <table className="table table-sm table-zebra w-full min-w-max">
          <caption className="sr-only">Dual-mode war member payout breakdown and Torn vault checklist</caption>
          <thead>
            <tr>
              <th scope="col" className="text-center whitespace-nowrap">Include</th>
              <th
                scope="col"
                className="text-left whitespace-nowrap sticky left-0 z-20 bg-[var(--theme-surface-panel)] border-r border-[var(--theme-separator)]"
              >
                Member
              </th>
              <th scope="col" className="text-right whitespace-nowrap">War Hits</th>
              <th scope="col" className="text-right whitespace-nowrap">Respect</th>
              <th scope="col" className="text-right whitespace-nowrap">Avg Fair Fight</th>
              <th scope="col" className="text-right whitespace-nowrap">Performance</th>
              <th scope="col" className="text-right whitespace-nowrap">Rules (±)</th>
              <th scope="col" className="text-right whitespace-nowrap">Custom Bonus ($)</th>
              <th scope="col" className="text-right whitespace-nowrap">Custom Penalty ($)</th>
              <th scope="col" className="text-right whitespace-nowrap">Final Payout</th>
              <th scope="col" className="text-left whitespace-nowrap">Vault Link</th>
              <th scope="col" className="text-center whitespace-nowrap">Paid</th>
            </tr>
          </thead>
          <tbody>
            {visibleMembers.map(row => {
              const idKey = String(row.memberId);
              const enabled = !row.excluded;
              const paid = Boolean(legacyState.paidByMemberId[idKey]);
              const adj = engineConfig.individualAdjustments?.[row.memberId];
              const ruleNet = row.ruleBonus - row.rawRulePenalty;
              const vaultCheck =
                row.finalPayout !== 0 && enabled
                  ? tryBuildVaultPaymentLink(
                      { memberId: row.memberId, amount: row.finalPayout },
                      { action: vaultAction },
                    )
                  : null;
              const canCopy = enabled && row.finalPayout > 0;
              const paidDisabled = !enabled || row.finalPayout <= 0;

              return (
                <tr key={row.memberId} className={row.qualified ? undefined : 'opacity-65'}>
                  <td className="text-center whitespace-nowrap">
                    <label className="payout-include" htmlFor={`local-payout-include-${row.memberId}`}>
                      <input
                        id={`local-payout-include-${row.memberId}`}
                        type="checkbox"
                        className="checkbox checkbox-primary checkbox-sm"
                        aria-label={`Include ${row.memberName} in payout`}
                        checked={enabled}
                        onChange={e => handleToggleInclude(row.memberId, e.target.checked)}
                      />
                    </label>
                  </td>
                  <th
                    scope="row"
                    className="text-left font-medium whitespace-nowrap sticky left-0 z-10 bg-[var(--theme-surface-panel)] border-r border-[var(--theme-separator)]"
                  >
                    <div className="flex flex-col gap-0.5">
                      <a
                        href={buildTornProfileUrl(row.memberId)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`link link-hover font-medium whitespace-nowrap ${tableControlFocus}`}
                      >
                        {row.memberName}
                      </a>
                      {(row.isSlacker || row.slackerOverridden || row.excluded || row.wasPenaltyCapped) && (
                        <div className="flex flex-wrap items-center gap-1">
                          {row.isSlacker && (
                            <span className="badge badge-warning badge-xs">Slacker</span>
                          )}
                          {row.slackerOverridden && (
                            <span
                              className="badge badge-info badge-xs"
                              title="Below minimum hits, included via override"
                            >
                              Override
                            </span>
                          )}
                          {row.excluded && (
                            <span className="badge badge-ghost badge-xs">Excluded</span>
                          )}
                          {row.wasPenaltyCapped && (
                            <span
                              className="badge badge-warning badge-xs"
                              title={`Penalty capped by ${formatDollarAmount(row.penaltyCappedAmount)}`}
                            >
                              Cap applied
                            </span>
                          )}
                        </div>
                      )}
                      {row.belowMinAttacks && (
                        <label
                          htmlFor={`local-payout-slacker-override-${row.memberId}`}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-base-content cursor-pointer whitespace-nowrap"
                          title="Override minimum hits for an excused absence or support role"
                        >
                          <input
                            id={`local-payout-slacker-override-${row.memberId}`}
                            type="checkbox"
                            className={`checkbox checkbox-info checkbox-xs ${tableControlFocus}`}
                            aria-label={`Include ${row.memberName} anyway`}
                            checked={row.slackerOverridden}
                            onChange={e =>
                              handleToggleSlackerOverride(row.memberId, e.target.checked)
                            }
                          />
                          <span>Include anyway</span>
                        </label>
                      )}
                    </div>
                  </th>
                  <td className="text-right whitespace-nowrap tabular-nums ledger-num">
                    {formatCleanDecimal(row.metrics.warHits, 1)}
                  </td>
                  <td className="text-right whitespace-nowrap tabular-nums ledger-num">
                    {formatCleanDecimal(row.metrics.respect, 2)}
                  </td>
                  <td className="text-right whitespace-nowrap tabular-nums ledger-num">
                    {row.metrics.avgFairFight > 0 ? row.metrics.avgFairFight.toFixed(2) : '—'}
                  </td>
                  <td className="text-right whitespace-nowrap tabular-nums ledger-num">
                    {formatDollarAmount(row.performancePay)}
                  </td>
                  <td className="text-right whitespace-nowrap tabular-nums ledger-num">
                    <div className="flex flex-col items-end gap-0.5">
                      <span
                        className={`whitespace-nowrap tabular-nums ${
                          ruleNet > 0
                            ? 'text-success font-medium'
                            : ruleNet < 0
                              ? 'text-warning font-medium'
                              : 'theme-text-muted'
                        }`}
                        title={
                          row.ruleMatches.length > 0
                            ? row.ruleMatches.map(m => m.summary).join(' | ')
                            : 'No rule matches'
                        }
                      >
                        {ruleNet > 0
                          ? `+${formatDollarAmount(ruleNet)}`
                          : ruleNet < 0
                            ? formatDollarAmount(ruleNet)
                            : '$0'}
                      </span>
                      {row.triggeredRules.length > 0 && (
                        <ul
                          className="flex flex-col items-end gap-0.5"
                          aria-label={`Triggered rules for ${row.memberName}`}
                        >
                          {row.triggeredRules.map(tr => (
                            <li
                              key={tr.ruleId}
                              title={tr.summary}
                              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] leading-tight whitespace-nowrap ${
                                tr.delta >= 0
                                  ? 'bg-success/10 text-success'
                                  : 'bg-warning/15 text-warning'
                              }`}
                            >
                              <span>{tr.label}</span>
                              <span className="tabular-nums font-semibold">
                                ({tr.delta >= 0 ? `+${formatDollarAmount(tr.delta)}` : formatDollarAmount(tr.delta)})
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </td>
                  <td className="text-right whitespace-nowrap">
                    <PayoutNumberInput
                      id={`local-payout-bonus-${row.memberId}`}
                      aria-label={`Individual bonus for ${row.memberName}`}
                      placeholder="0"
                      className="input input-bordered input-xs w-28 min-w-[6.5rem] max-w-[7rem] text-right ledger-num tabular-nums"
                      disabled={!row.qualified}
                      value={adj?.bonus ? String(adj.bonus) : '0'}
                      onChange={value =>
                        handleIndividualAdjustmentChange(row.memberId, 'bonus', value)
                      }
                    />
                  </td>
                  <td className="text-right whitespace-nowrap">
                    <PayoutNumberInput
                      id={`local-payout-penalty-${row.memberId}`}
                      aria-label={`Individual penalty for ${row.memberName}`}
                      placeholder="0"
                      className="input input-bordered input-xs w-28 min-w-[6.5rem] max-w-[7rem] text-right ledger-num tabular-nums"
                      disabled={!row.qualified}
                      value={adj?.penalty ? String(adj.penalty) : '0'}
                      onChange={value =>
                        handleIndividualAdjustmentChange(row.memberId, 'penalty', value)
                      }
                    />
                  </td>
                  <td className="text-right whitespace-nowrap tabular-nums">
                    <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
                      <span className="font-bold whitespace-nowrap tabular-nums ledger-num">
                        {formatDollarAmount(row.finalPayout)}
                      </span>
                      <button
                        type="button"
                        className={`btn btn-ghost btn-xs min-h-8 !whitespace-nowrap shrink-0 ${tableControlFocus}`}
                        aria-label={`Copy payout amount for ${row.memberName}`}
                        disabled={!canCopy}
                        onClick={() => void handleCopyAmount(row.memberId, row.finalPayout)}
                      >
                        {copiedMemberId === row.memberId ? 'Copied' : 'Copy $'}
                      </button>
                    </div>
                  </td>
                  <td className="text-left whitespace-nowrap">
                    {vaultCheck === null ? (
                      <span className="text-xs theme-text-muted">—</span>
                    ) : vaultCheck.ok ? (
                      <a
                        href={vaultCheck.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`btn btn-outline btn-xs min-h-8 !whitespace-nowrap ${tableControlFocus}`}
                        aria-label={`Add to Vault for ${row.memberName} (${vaultCheck.formattedAmount})`}
                      >
                        {vaultAction === 'give-money' ? 'Give Cash' : 'Add to Vault'}
                      </a>
                    ) : (
                      <span role="alert" className="text-xs text-error font-medium">
                        {vaultCheck.errors.join(' ')}
                      </span>
                    )}
                  </td>
                  <td className="text-center whitespace-nowrap">
                    <label className="payout-include" htmlFor={`local-payout-paid-${row.memberId}`}>
                      <input
                        id={`local-payout-paid-${row.memberId}`}
                        type="checkbox"
                        className="checkbox checkbox-success checkbox-sm"
                        aria-label={`Mark ${row.memberName} as paid`}
                        checked={paid}
                        disabled={paidDisabled}
                        onChange={e => handleTogglePaid(row.memberId, e.target.checked)}
                      />
                    </label>
                  </td>
                </tr>
              );
            })}
            {visibleMembers.length === 0 && (
              <tr>
                <td colSpan={12} className="py-4 text-center italic theme-text-muted">
                  {roster.length === 0 && (!memberMetrics || memberMetrics.length === 0)
                    ? 'No faction members available for payout calculation.'
                    : 'No members match the current filter (try disabling Hide Slackers).'}
                </td>
              </tr>
            )}
          </tbody>
          {footerTotals && visibleMembers.length > 0 && (
            <tfoot>
              <tr className="border-t-2 border-[var(--theme-border)] bg-base-200/60 font-bold text-base-content">
                <td className="text-center whitespace-nowrap" />
                <th
                  scope="row"
                  className="text-left font-bold whitespace-nowrap sticky left-0 z-10 bg-[var(--theme-surface-panel)] border-r border-[var(--theme-separator)]"
                >
                  Totals{footerTotals.paidCount > 0 ? ` (${footerTotals.paidCount} paid)` : ''}
                </th>
                <td className="text-right whitespace-nowrap tabular-nums ledger-num">
                  {formatCleanDecimal(footerTotals.warHits, 1)}
                </td>
                <td className="text-right whitespace-nowrap tabular-nums ledger-num">
                  {formatCleanDecimal(footerTotals.respect, 2)}
                </td>
                <td className="text-right whitespace-nowrap tabular-nums ledger-num">
                  {footerTotals.avgFairFight > 0 ? footerTotals.avgFairFight.toFixed(2) : '—'}
                </td>
                <td className="text-right whitespace-nowrap tabular-nums ledger-num">
                  {formatDollarAmount(footerTotals.performancePay)}
                </td>
                <td className="text-right whitespace-nowrap tabular-nums ledger-num">
                  {footerTotals.ruleNet > 0
                    ? `+${formatDollarAmount(footerTotals.ruleNet)}`
                    : footerTotals.ruleNet < 0
                      ? formatDollarAmount(footerTotals.ruleNet)
                      : '$0'}
                </td>
                <td className="text-right whitespace-nowrap tabular-nums ledger-num">
                  {footerTotals.individualBonus > 0
                    ? `+${formatDollarAmount(footerTotals.individualBonus)}`
                    : '$0'}
                </td>
                <td className="text-right whitespace-nowrap tabular-nums ledger-num">
                  {footerTotals.individualPenalty > 0
                    ? `-${formatDollarAmount(footerTotals.individualPenalty)}`
                    : '$0'}
                </td>
                <td className="text-right whitespace-nowrap tabular-nums ledger-num">
                  {formatDollarAmount(footerTotals.finalPayout)}
                </td>
                <td className="text-left whitespace-nowrap theme-text-muted">—</td>
                <td className="text-center whitespace-nowrap tabular-nums ledger-num">
                  {unpaidVaultSummary.paidCount}/{unpaidVaultSummary.totalPayableCount}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* Slackers & 8 Per-War Achievements Grid */}
      {result && (
        <WarAchievementsGrid
          achievements={achievements}
          slackers={result.slackers}
          minAttacksRequired={engineConfig.minAttacksRequired ?? 0}
          hideSlackers={hideSlackers}
          onToggleHideSlackers={setHideSlackers}
        />
      )}

      {/* Client-Only Read-Only Share Modal */}
      <PayoutShareModal
        open={shareModalOpen}
        snapshot={shareableSnapshot}
        unpaidCount={unpaidVaultSummary.unpaidCount}
        totalPayableCount={unpaidVaultSummary.totalPayableCount}
        unpaidCash={unpaidVaultSummary.unpaidCash}
        onClose={() => setShareModalOpen(false)}
        onPreviewSnapshot={snap => setSharedSnapshotView(snap)}
      />
    </section>
  );
}
