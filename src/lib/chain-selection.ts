import type { FactionChainSummary } from './torn-client';

export const MIN_COMPLETED_CHAIN_LENGTH = 10;

export type OutsideHitSimpleMode = 'chains-10-plus' | 'all-outside';
export type ChainSelectionViewMode = 'simple' | 'fine-tune';
export type ChainBoundaryStatus =
  | 'within-war'
  | 'crosses-start'
  | 'crosses-end'
  | 'spans-war'
  | 'outside-war';

export interface WarTimeWindow {
  start: number;
  /** War end Unix timestamp in seconds; `null` or `0` means the war is currently live. */
  end: number | null;
}

export interface ClassifiedChainOption {
  chainId: number;
  length: number;
  respect: number;
  start: number;
  end: number;
  reportUrl: string;
  isCompletedChain: boolean;
  boundaryStatus: ChainBoundaryStatus;
  /** Chain window clamped to the war bounds so hits outside the war stay excluded from official war totals. */
  effectiveStart: number;
  effectiveEnd: number;
  overlapsWar: boolean;
  selected: boolean;
}

export interface OutsideHitSelectionConfig {
  viewMode: ChainSelectionViewMode;
  simpleMode: OutsideHitSimpleMode;
  /** Per-chain inclusion map used in fine-tune mode (`chainId -> included`). */
  selectedChainIds: Record<number, boolean>;
}

export interface IncludedChainWindow {
  chainId: number;
  start: number;
  end: number;
  length: number;
}

export interface OutsideHitFilter {
  mode: 'chains-10-plus' | 'all-outside' | 'selected-chains';
  warStart?: number | null;
  warEnd?: number | null;
  includedChains?: IncludedChainWindow[];
  minChainLength?: number;
}

export interface IncludedContributionsConfig {
  excludeNonChainOutsideHits: boolean;
  excludeChainBonusRespect: boolean;
  excludeOutsideRespect: boolean;
  excludeNonWarAssists: boolean;
  excludeNonWarLosses: boolean;
  excludedMemberIds: number[];
}

export const DEFAULT_INCLUDED_CONTRIBUTIONS: IncludedContributionsConfig = {
  excludeNonChainOutsideHits: false,
  excludeChainBonusRespect: false,
  excludeOutsideRespect: false,
  excludeNonWarAssists: false,
  excludeNonWarLosses: false,
  excludedMemberIds: [],
};

export function createDefaultIncludedContributions(): IncludedContributionsConfig {
  return {
    ...DEFAULT_INCLUDED_CONTRIBUTIONS,
    excludedMemberIds: [],
  };
}

export function normalizeIncludedContributions(
  partial?: Partial<IncludedContributionsConfig> | null,
): IncludedContributionsConfig {
  const excludedMemberIds = Array.from(
    new Set(
      (partial?.excludedMemberIds ?? []).filter(
        (id): id is number => typeof id === 'number' && Number.isSafeInteger(id) && id > 0,
      ),
    ),
  ).sort((a, b) => a - b);

  return {
    excludeNonChainOutsideHits: Boolean(partial?.excludeNonChainOutsideHits),
    excludeChainBonusRespect: Boolean(partial?.excludeChainBonusRespect),
    excludeOutsideRespect: Boolean(partial?.excludeOutsideRespect),
    excludeNonWarAssists: Boolean(partial?.excludeNonWarAssists),
    excludeNonWarLosses: Boolean(partial?.excludeNonWarLosses),
    excludedMemberIds,
  };
}

export function buildTornChainReportUrl(chainId: number): string {
  return `https://www.torn.com/war.php?step=chainreport&chainID=${chainId}`;
}

export function createDefaultOutsideHitSelection(
  chains: readonly FactionChainSummary[] = [],
  warWindow?: WarTimeWindow | null,
): OutsideHitSelectionConfig {
  const selectedChainIds: Record<number, boolean> = {};
  for (const chain of chains) {
    const boundary = classifyChainBoundary(chain, warWindow);
    if (chain.chain >= MIN_COMPLETED_CHAIN_LENGTH && boundary.overlapsWar) {
      selectedChainIds[chain.id] = true;
    }
  }
  return {
    viewMode: 'simple',
    simpleMode: 'chains-10-plus',
    selectedChainIds,
  };
}

export function classifyChainBoundary(
  chain: Pick<FactionChainSummary, 'start' | 'end'>,
  warWindow?: WarTimeWindow | null,
): {
  boundaryStatus: ChainBoundaryStatus;
  effectiveStart: number;
  effectiveEnd: number;
  overlapsWar: boolean;
} {
  const chainStart = chain.start;
  const chainEnd = Math.max(chain.start, chain.end);

  if (!warWindow || !Number.isFinite(warWindow.start) || warWindow.start <= 0) {
    return {
      boundaryStatus: 'within-war',
      effectiveStart: chainStart,
      effectiveEnd: chainEnd,
      overlapsWar: true,
    };
  }

  const warStart = warWindow.start;
  const hasWarEnd = typeof warWindow.end === 'number' && Number.isFinite(warWindow.end) && warWindow.end > 0;
  const warEnd = hasWarEnd ? (warWindow.end as number) : Number.POSITIVE_INFINITY;

  if (chainEnd < warStart || chainStart > warEnd) {
    return {
      boundaryStatus: 'outside-war',
      effectiveStart: chainStart,
      effectiveEnd: chainEnd,
      overlapsWar: false,
    };
  }

  const crossesStart = chainStart < warStart;
  const crossesEnd = hasWarEnd && chainEnd > warEnd;

  let boundaryStatus: ChainBoundaryStatus = 'within-war';
  if (crossesStart && crossesEnd) boundaryStatus = 'spans-war';
  else if (crossesStart) boundaryStatus = 'crosses-start';
  else if (crossesEnd) boundaryStatus = 'crosses-end';

  return {
    boundaryStatus,
    effectiveStart: Math.max(chainStart, warStart),
    effectiveEnd: hasWarEnd ? Math.min(chainEnd, warEnd) : chainEnd,
    overlapsWar: true,
  };
}

/**
 * Classifies chains relative to the war window and selection config, attaching Torn chain report
 * links, boundary-crossing metadata, clamped war-window bounds, and completed-chain eligibility.
 */
export function classifyChainsForWar(
  chains: readonly FactionChainSummary[],
  warWindow?: WarTimeWindow | null,
  selectionConfig?: OutsideHitSelectionConfig | null,
): ClassifiedChainOption[] {
  const sorted = [...chains].sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    return a.id - b.id;
  });

  return sorted.map((chain) => {
    const isCompletedChain = chain.chain >= MIN_COMPLETED_CHAIN_LENGTH;
    const { boundaryStatus, effectiveStart, effectiveEnd, overlapsWar } = classifyChainBoundary(
      chain,
      warWindow,
    );

    let selected = false;
    if (isCompletedChain && overlapsWar) {
      if (
        selectionConfig &&
        Object.prototype.hasOwnProperty.call(selectionConfig.selectedChainIds, chain.id)
      ) {
        selected = Boolean(selectionConfig.selectedChainIds[chain.id]);
      } else {
        selected = true;
      }
    }

    return {
      chainId: chain.id,
      length: chain.chain,
      respect: chain.respect,
      start: chain.start,
      end: Math.max(chain.start, chain.end),
      reportUrl: buildTornChainReportUrl(chain.id),
      isCompletedChain,
      boundaryStatus,
      effectiveStart,
      effectiveEnd,
      overlapsWar,
      selected,
    };
  });
}

/**
 * Converts UI outside-hit selection state + fetched chains + war bounds into an `OutsideHitFilter`
 * consumed by `buildWarMetrics` / `classifyOutgoingAttacks`.
 */
export function buildOutsideHitFilter(
  selectionConfig: OutsideHitSelectionConfig,
  chains?: readonly FactionChainSummary[],
  warWindow?: WarTimeWindow | null,
): OutsideHitFilter {
  const warStart =
    warWindow && Number.isFinite(warWindow.start) && warWindow.start > 0 ? warWindow.start : null;
  const warEnd =
    warWindow && typeof warWindow.end === 'number' && Number.isFinite(warWindow.end) && warWindow.end > 0
      ? warWindow.end
      : null;

  if (selectionConfig.viewMode === 'simple') {
    if (selectionConfig.simpleMode === 'all-outside') {
      return {
        mode: 'all-outside',
        warStart,
        warEnd,
      };
    }

    if (chains === undefined) {
      return {
        mode: 'chains-10-plus',
        warStart,
        warEnd,
        minChainLength: MIN_COMPLETED_CHAIN_LENGTH,
      };
    }

    const eligible = classifyChainsForWar(chains, warWindow, selectionConfig).filter(
      (c) => c.isCompletedChain && c.overlapsWar,
    );

    return {
      mode: 'chains-10-plus',
      warStart,
      warEnd,
      minChainLength: MIN_COMPLETED_CHAIN_LENGTH,
      includedChains: eligible.map((c) => ({
        chainId: c.chainId,
        start: c.effectiveStart,
        end: c.effectiveEnd,
        length: c.length,
      })),
    };
  }

  const classified = classifyChainsForWar(chains ?? [], warWindow, selectionConfig);
  const selectedChains = classified.filter((c) => c.isCompletedChain && c.overlapsWar && c.selected);

  return {
    mode: 'selected-chains',
    warStart,
    warEnd,
    minChainLength: MIN_COMPLETED_CHAIN_LENGTH,
    includedChains: selectedChains.map((c) => ({
      chainId: c.chainId,
      start: c.effectiveStart,
      end: c.effectiveEnd,
      length: c.length,
    })),
  };
}

// ── Day-first DD/MM/YYYY + 24-hour TCT Payout Cutoff Parsing & Formatting ───

export interface ParsedPayoutCutoff {
  timestamp: number | null;
  error: string | null;
}

export interface FormattedPayoutCutoff {
  date: string;
  time: string;
  display: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Parses a day-first `DD/MM/YYYY` date and 24-hour `HH:MM` (or `HH:MM:SS`) TCT time
 * into a Unix timestamp (seconds, UTC/TCT). Empty inputs return `{ timestamp: null, error: null }`.
 */
export function parsePayoutCutoffTct(
  dateInput: string,
  timeInput = '',
): ParsedPayoutCutoff {
  const trimmedDate = dateInput.trim();
  const trimmedTime = timeInput.trim();

  if (!trimmedDate && !trimmedTime) {
    return { timestamp: null, error: null };
  }

  if (!trimmedDate) {
    return {
      timestamp: null,
      error: 'Enter a cutoff date in DD/MM/YYYY format.',
    };
  }

  const dateMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmedDate);
  if (!dateMatch) {
    return {
      timestamp: null,
      error: 'Cutoff date must use day-first DD/MM/YYYY format (for example 20/12/2026).',
    };
  }

  const day = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const year = Number(dateMatch[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 2000 || year > 2100) {
    return {
      timestamp: null,
      error: 'Enter a valid calendar date in DD/MM/YYYY format.',
    };
  }

  let hours = 23;
  let minutes = 59;
  let seconds = 59;

  if (trimmedTime) {
    const timeMatch = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(trimmedTime);
    if (!timeMatch) {
      return {
        timestamp: null,
        error: 'Cutoff time must use 24-hour TCT format HH:MM (for example 18:30).',
      };
    }
    hours = Number(timeMatch[1]);
    minutes = Number(timeMatch[2]);
    seconds = timeMatch[3] !== undefined ? Number(timeMatch[3]) : 0;
  }

  const utcMs = Date.UTC(year, month - 1, day, hours, minutes, seconds);
  const check = new Date(utcMs);
  if (
    !Number.isFinite(utcMs) ||
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return {
      timestamp: null,
      error: `Invalid calendar date "${trimmedDate}". Check day and month in DD/MM/YYYY format.`,
    };
  }

  return {
    timestamp: Math.floor(utcMs / 1000),
    error: null,
  };
}

/**
 * Formats a Unix timestamp (seconds) into day-first `DD/MM/YYYY` + 24-hour TCT strings.
 */
export function formatPayoutCutoffTct(
  timestamp: number | null | undefined,
  options: { includeSeconds?: boolean } = {},
): FormattedPayoutCutoff | null {
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp <= 0) {
    return null;
  }
  const d = new Date(timestamp * 1000);
  if (!Number.isFinite(d.getTime())) return null;

  const date = `${pad2(d.getUTCDate())}/${pad2(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
  const baseTime = `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
  const time = options.includeSeconds ? `${baseTime}:${pad2(d.getUTCSeconds())}` : baseTime;
  return {
    date,
    time,
    display: `${date} ${time} TCT`,
  };
}

/**
 * Formats a chain Unix timestamp (seconds) as `DD/MM/YYYY HH:MM TCT`.
 */
export function formatChainTimestampTct(timestamp: number): string {
  return formatPayoutCutoffTct(timestamp)?.display ?? 'Invalid time (TCT)';
}
