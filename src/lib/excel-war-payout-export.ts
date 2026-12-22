import writeXlsxFile, { type Row, type Sheet } from 'write-excel-file/universal-single-thread';
import {
  PERFORMANCE_METRIC_KEYS,
  PERFORMANCE_METRIC_LABELS,
  type PayoutCalculationResult,
  type PayoutEngineConfig,
} from './payout-engine';
import {
  formatCleanDecimal,
  formatDollarAmount,
  formatRuleSummary,
  normalizePenaltyCap,
} from './payout-rules';
import {
  tryBuildVaultPaymentLink,
  type VaultPaymentAction,
} from './torn-vault-links';
import type { MemberAttackMetrics } from '../components/war/types';
import type { WarArmoryXanaxAudit } from './war-armory-audit';

// ── Types ────────────────────────────────────────────────────────────────────

export interface SelectedChainExportSummary {
  chainId?: number | string;
  label?: string;
  startTct?: string;
  endTct?: string;
  countedHits?: number;
  fullChainHits?: number;
  countedRespect?: number;
  fullChainRespect?: number;
}

export interface WarPayoutExportOptions {
  exportedAt?: Date;
  factionId?: number;
  factionName?: string;
  opposingFactionName?: string;
  warId?: number | string | null;
  warWindowLabel?: string;
  payoutCutoffTct?: string | null;
  selectedChains?: readonly SelectedChainExportSummary[];
  countedTotalHits?: number;
  fullChainTotalHits?: number;
  countedTotalRespect?: number;
  fullChainTotalRespect?: number;
  paidByMemberId?: Readonly<Record<string, boolean>>;
  vaultAction?: VaultPaymentAction;
  armoryXanaxAudit?: WarArmoryXanaxAudit | null;
  armoryXanaxMembers?: readonly MemberAttackMetrics[];
}

export interface WarPayoutExcelExportResult {
  filename: string;
  sheetNames: string[];
}

export const WAR_PAYOUT_SHEET_NAMES = [
  'Payout Summary',
  'Member Payouts',
  'Individual Adjustments',
  'Allocations Overview',
  'Torn Vault Links',
] as const;

// ── Formatting & Sanitization ───────────────────────────────────────────────

const CURRENCY_FORMAT = '$#,##0;-$#,##0;$0';
const INTEGER_FORMAT = '#,##0';
const ONE_DECIMAL_FORMAT = '#,##0.0';
const DECIMAL_FORMAT = '#,##0.00';
const PERCENT_FORMAT = '0.00"%"';

const HEADER_FILL = '#1C1B18';
const HEADER_TEXT = '#F5F0E4';
const SUBHEADER_FILL = '#EAE2D2';
const SUBHEADER_TEXT = '#161513';
const TOTAL_FILL = '#E2DACB';
const BORDER_COLOR = '#23211E';
const LINK_TEXT = '#1B4D89';
const ERROR_TEXT = '#A31F24';

/**
 * Sanitizes Excel worksheet names (max 31 chars, no `\ / ? * [ ] :`, non-empty).
 */
export function sanitizeWarSheetName(name: string): string {
  const cleaned = name
    .replace(/[\\/?*[\]:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const base = cleaned || 'Sheet';
  return base.slice(0, 31).trim() || 'Sheet';
}

/**
 * Neutralizes spreadsheet formula injection prefixes (`=`, `+`, `-`, `@`, leading
 * control/whitespace + formula character, or leading tab/CR/LF) in untrusted text cells.
 */
export function sanitizeWarExcelText(value: string): string {
  if (!value) return value;
  const unsafe = /^[\s\u0000-\u001f\u007f]*[=+\-@＝＋－＠]/u.test(value) || /^[\t\r\n]/.test(value);
  return unsafe ? `'${value}` : value;
}

export function createWarPayoutExcelFilename(
  options: Pick<WarPayoutExportOptions, 'factionName' | 'opposingFactionName' | 'warId' | 'exportedAt'> = {},
): string {
  const exportedAt = options.exportedAt ?? new Date();
  const rawSlug =
    options.opposingFactionName
      ? `vs-${options.opposingFactionName}`
      : options.factionName ?? 'war';
  const slug =
    rawSlug
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36) || 'war';
  const warPart =
    options.warId !== null && options.warId !== undefined && String(options.warId).trim() !== ''
      ? `-war-${String(options.warId).replace(/[^a-zA-Z0-9_-]/g, '')}`
      : '';
  const dateStamp = exportedAt.toISOString().slice(0, 10);
  return `torn-war-payouts-${slug}${warPart}-${dateStamp}.xlsx`;
}

function headerCell(label: string, align: 'left' | 'right' = 'left') {
  return {
    value: label,
    type: String as StringConstructor,
    fontWeight: 'bold' as const,
    backgroundColor: HEADER_FILL,
    textColor: HEADER_TEXT,
    align,
    bottomBorderStyle: 'medium' as const,
    bottomBorderColor: BORDER_COLOR,
  };
}

function sectionBannerRow(title: string, colCount: number): Row {
  return [
    {
      value: title,
      type: String as StringConstructor,
      fontWeight: 'bold' as const,
      backgroundColor: SUBHEADER_FILL,
      textColor: SUBHEADER_TEXT,
      columnSpan: colCount,
      topBorderStyle: 'thin' as const,
      topBorderColor: BORDER_COLOR,
      bottomBorderStyle: 'thin' as const,
      bottomBorderColor: BORDER_COLOR,
    },
    ...Array.from({ length: Math.max(0, colCount - 1) }, () => null),
  ];
}

function totalTextCell(value: string, align: 'left' | 'right' = 'left') {
  return {
    value,
    type: String as StringConstructor,
    fontWeight: 'bold' as const,
    align,
    backgroundColor: TOTAL_FILL,
    topBorderStyle: 'thin' as const,
    topBorderColor: BORDER_COLOR,
  };
}

function totalNumberCell(value: number, format: string) {
  return {
    value,
    type: Number as NumberConstructor,
    format,
    fontWeight: 'bold' as const,
    align: 'right' as const,
    backgroundColor: TOTAL_FILL,
    topBorderStyle: 'thin' as const,
    topBorderColor: BORDER_COLOR,
  };
}

function formatPenaltyCapLabel(config: PayoutEngineConfig): string {
  const cap = normalizePenaltyCap(config.penaltyCap);
  if (!cap) return 'None ($0 floor only)';
  return cap.type === 'fixed'
    ? `Fixed cap: ${formatDollarAmount(cap.value)}`
    : `Percent cap: ${formatCleanDecimal(cap.value)}% of performance pay`;
}

function deriveCountedTotals(
  result: PayoutCalculationResult,
  options: WarPayoutExportOptions,
): {
  countedHits: number;
  fullChainHits: number;
  countedRespect: number;
  fullChainRespect: number;
} {
  const memberHitsSum = result.members.reduce((sum, m) => sum + m.metrics.warHits + m.metrics.outsideHits, 0);
  const memberRespectSum = Number(
    formatCleanDecimal(result.members.reduce((sum, m) => sum + m.metrics.respect, 0), 2),
  );
  const chains = options.selectedChains ?? [];
  const chainsCountedHits = chains.reduce((sum, c) => sum + (c.countedHits ?? 0), 0);
  const chainsFullHits = chains.reduce((sum, c) => sum + (c.fullChainHits ?? c.countedHits ?? 0), 0);
  const chainsCountedRespect = chains.reduce((sum, c) => sum + (c.countedRespect ?? 0), 0);
  const chainsFullRespect = chains.reduce(
    (sum, c) => sum + (c.fullChainRespect ?? c.countedRespect ?? 0),
    0,
  );

  const countedHits =
    options.countedTotalHits ?? (chains.length > 0 && chainsCountedHits > 0 ? chainsCountedHits : memberHitsSum);
  const fullChainHits =
    options.fullChainTotalHits ?? (chains.length > 0 && chainsFullHits > 0 ? chainsFullHits : countedHits);
  const countedRespect =
    options.countedTotalRespect ??
    (chains.length > 0 && chainsCountedRespect > 0 ? chainsCountedRespect : memberRespectSum);
  const fullChainRespect =
    options.fullChainTotalRespect ??
    (chains.length > 0 && chainsFullRespect > 0 ? chainsFullRespect : countedRespect);

  return { countedHits, fullChainHits, countedRespect, fullChainRespect };
}

// ── Sheet 1: Payout Summary ─────────────────────────────────────────────────

function buildPayoutSummarySheet(
  result: PayoutCalculationResult,
  config: PayoutEngineConfig,
  options: WarPayoutExportOptions,
  exportedIso: string,
): Sheet<ArrayBuffer | Blob> {
  const { budget, allocationBar } = result;
  const chains = options.selectedChains ?? [];
  const totals = deriveCountedTotals(result, options);
  const factionLabel = options.factionName
    ? options.factionId
      ? `${options.factionName} [#${options.factionId}]`
      : options.factionName
    : options.factionId
      ? `Faction #${options.factionId}`
      : 'Faction War';
  const opponentLabel = options.opposingFactionName || 'Unspecified Opponent';
  const warIdLabel =
    options.warId !== null && options.warId !== undefined && String(options.warId).trim() !== ''
      ? `#${String(options.warId)}`
      : 'Custom / Unspecified';
  const modeLabel = result.mode === 'percentage' ? 'Percentage Weight Mode' : 'Flat Rate Mode';
  const cutoffLabel = options.payoutCutoffTct?.trim() || 'None (Full War Window)';
  const minAttacks = config.minAttacksRequired ?? 0;
  const minMetricLabel = config.minAttacksMetric === 'totalHits' ? 'Total Hits (War + Outside)' : 'War Hits';

  const statusText =
    allocationBar.status === 'balanced'
      ? 'Balanced (Exact Reconciliation)'
      : allocationBar.status === 'over-budget'
        ? `Over Budget by ${formatDollarAmount(budget.overBudgetCash)}`
        : allocationBar.status === 'under-budget'
          ? `Remaining Surplus: ${formatDollarAmount(budget.remainingCash)}`
          : 'No Budget Configured';

  const rows: Row[] = [
    [
      {
        value: 'The Torn Pages — War Payout Summary',
        type: String,
        fontWeight: 'bold',
        fontSize: 13,
        backgroundColor: HEADER_FILL,
        textColor: HEADER_TEXT,
        columnSpan: 6,
      },
      null,
      null,
      null,
      null,
      null,
    ],
    [
      { value: 'Faction', type: String, fontWeight: 'bold' },
      { value: sanitizeWarExcelText(factionLabel), type: String, columnSpan: 2 },
      null,
      { value: 'Opponent', type: String, fontWeight: 'bold' },
      { value: sanitizeWarExcelText(opponentLabel), type: String, columnSpan: 2 },
      null,
    ],
    [
      { value: 'War ID', type: String, fontWeight: 'bold' },
      { value: sanitizeWarExcelText(warIdLabel), type: String, columnSpan: 2 },
      null,
      { value: 'Payout Mode', type: String, fontWeight: 'bold' },
      { value: modeLabel, type: String, columnSpan: 2 },
      null,
    ],
    [
      { value: 'TCT Payout Cutoff', type: String, fontWeight: 'bold' },
      { value: sanitizeWarExcelText(cutoffLabel), type: String, columnSpan: 2 },
      null,
      { value: 'Exported (UTC)', type: String, fontWeight: 'bold' },
      { value: exportedIso, type: String, columnSpan: 2 },
      null,
    ],
    [],
    sectionBannerRow('Budget & Variance Summary (Gross − Expenses = Net)', 6),
    [
      headerCell('Line Item', 'left'),
      headerCell('Amount ($)', 'right'),
      headerCell('% of Net', 'right'),
      headerCell('Notes', 'left'),
      headerCell('', 'left'),
      headerCell('', 'left'),
    ],
    [
      { value: 'Gross Budget', type: String, fontWeight: 'bold' },
      { value: budget.grossCash, type: Number, format: CURRENCY_FORMAT, align: 'right' },
      { value: '', type: String },
      { value: 'Total war reward proceeds before deductions', type: String, columnSpan: 3 },
      null,
      null,
    ],
    [
      { value: 'Expenses', type: String, fontWeight: 'bold' },
      { value: budget.expensesCash, type: Number, format: CURRENCY_FORMAT, align: 'right' },
      { value: '', type: String },
      { value: 'Deducted faction/war costs', type: String, columnSpan: 3 },
      null,
      null,
    ],
    [
      { value: 'Net Distributable Budget', type: String, fontWeight: 'bold' },
      { value: budget.netCash, type: Number, format: CURRENCY_FORMAT, align: 'right', fontWeight: 'bold' },
      { value: 100, type: Number, format: PERCENT_FORMAT, align: 'right' },
      { value: 'Gross − Expenses', type: String, columnSpan: 3 },
      null,
      null,
    ],
    [
      { value: 'Total Performance Pay', type: String },
      { value: budget.totalPerformanceCash, type: Number, format: CURRENCY_FORMAT, align: 'right' },
      { value: allocationBar.performancePct, type: Number, format: PERCENT_FORMAT, align: 'right' },
      { value: `Distributed across ${result.qualifiedMembers.length} qualified members`, type: String, columnSpan: 3 },
      null,
      null,
    ],
    [
      { value: 'Total Rule Bonuses', type: String },
      { value: budget.totalRuleBonusCash, type: Number, format: CURRENCY_FORMAT, align: 'right' },
      { value: '', type: String },
      { value: `${(config.rules ?? []).filter(r => r.enabled && r.effect === 'bonus').length} active bonus rule(s)`, type: String, columnSpan: 3 },
      null,
      null,
    ],
    [
      { value: 'Total Individual Bonuses', type: String },
      { value: budget.totalIndividualBonusCash, type: Number, format: CURRENCY_FORMAT, align: 'right' },
      { value: '', type: String },
      { value: 'Custom per-member bonus adjustments', type: String, columnSpan: 3 },
      null,
      null,
    ],
    [
      { value: 'Total Bonuses (Combined)', type: String, fontWeight: 'bold' },
      { value: budget.totalBonusCash, type: Number, format: CURRENCY_FORMAT, align: 'right' },
      { value: allocationBar.bonusPct, type: Number, format: PERCENT_FORMAT, align: 'right' },
      { value: 'Rule bonuses + individual bonuses', type: String, columnSpan: 3 },
      null,
      null,
    ],
    [
      { value: 'Total Raw Penalties', type: String },
      { value: budget.totalRawPenaltyCash, type: Number, format: CURRENCY_FORMAT, align: 'right' },
      { value: '', type: String },
      { value: `Penalty cap: ${formatPenaltyCapLabel(config)}`, type: String, columnSpan: 3 },
      null,
      null,
    ],
    [
      { value: 'Total Applied Penalties', type: String, fontWeight: 'bold' },
      { value: budget.totalAppliedPenaltyCash, type: Number, format: CURRENCY_FORMAT, align: 'right' },
      { value: allocationBar.penaltyPct, type: Number, format: PERCENT_FORMAT, align: 'right' },
      {
        value:
          budget.totalPenaltyCappedCash > 0
            ? `${formatDollarAmount(budget.totalPenaltyCappedCash)} waived by penalty cap / $0 floor`
            : 'No penalties capped',
        type: String,
        columnSpan: 3,
      },
      null,
      null,
    ],
    [
      totalTextCell('Total Allocated Payout'),
      totalNumberCell(budget.totalAllocatedCash, CURRENCY_FORMAT),
      totalNumberCell(allocationBar.allocatedPct, PERCENT_FORMAT),
      {
        value: statusText,
        type: String,
        fontWeight: 'bold',
        backgroundColor: TOTAL_FILL,
        topBorderStyle: 'thin',
        topBorderColor: BORDER_COLOR,
        columnSpan: 3,
      },
      null,
      null,
    ],
    [
      { value: 'Remaining / Variance (Net − Allocated)', type: String, fontWeight: 'bold' },
      { value: budget.varianceCash, type: Number, format: CURRENCY_FORMAT, align: 'right', fontWeight: 'bold' },
      {
        value: budget.isOverBudget ? -allocationBar.overBudgetPct : allocationBar.remainingPct,
        type: Number,
        format: PERCENT_FORMAT,
        align: 'right',
      },
      {
        value: budget.isOverBudget ? 'Over budget — adjust rates/bonuses or increase budget' : 'Positive value remains in faction treasury',
        type: String,
        columnSpan: 3,
      },
      null,
      null,
    ],
    [],
    sectionBannerRow('Qualification & Roster Summary', 6),
    [
      headerCell('Total Members', 'right'),
      headerCell('Qualified', 'right'),
      headerCell('Slackers', 'right'),
      headerCell('Excluded', 'right'),
      headerCell('Min Attacks Required', 'right'),
      headerCell('Qualification Metric', 'left'),
    ],
    [
      { value: result.members.length, type: Number, format: INTEGER_FORMAT, align: 'right' },
      { value: result.qualifiedMembers.length, type: Number, format: INTEGER_FORMAT, align: 'right' },
      { value: result.slackers.length, type: Number, format: INTEGER_FORMAT, align: 'right' },
      { value: result.excludedMembers.length, type: Number, format: INTEGER_FORMAT, align: 'right' },
      { value: minAttacks, type: Number, format: INTEGER_FORMAT, align: 'right' },
      { value: minMetricLabel, type: String },
    ],
    [],
    sectionBannerRow('Selected Chains & Counted vs. Full-Chain Totals', 6),
    [
      headerCell('Counted Total Hits', 'right'),
      headerCell('Full-Chain Total Hits', 'right'),
      headerCell('Counted Total Respect', 'right'),
      headerCell('Full-Chain Total Respect', 'right'),
      headerCell('Selected Chains Count', 'right'),
      headerCell('Cutoff Scope', 'left'),
    ],
    [
      { value: totals.countedHits, type: Number, format: INTEGER_FORMAT, align: 'right' },
      { value: totals.fullChainHits, type: Number, format: INTEGER_FORMAT, align: 'right' },
      { value: totals.countedRespect, type: Number, format: DECIMAL_FORMAT, align: 'right' },
      { value: totals.fullChainRespect, type: Number, format: DECIMAL_FORMAT, align: 'right' },
      { value: chains.length, type: Number, format: INTEGER_FORMAT, align: 'right' },
      { value: sanitizeWarExcelText(cutoffLabel), type: String },
    ],
    [
      headerCell('Chain ID / Label', 'left'),
      headerCell('Window (TCT)', 'left'),
      headerCell('Counted Hits', 'right'),
      headerCell('Full-Chain Hits', 'right'),
      headerCell('Counted Respect', 'right'),
      headerCell('Full-Chain Respect', 'right'),
    ],
  ];

  if (chains.length === 0) {
    rows.push([
      { value: 'No individual chains selected (full war window applied).', type: String, columnSpan: 6 },
      null,
      null,
      null,
      null,
      null,
    ]);
  } else {
    for (const chain of chains) {
      const chainLabel = chain.label
        ? chain.label
        : chain.chainId !== undefined
          ? `Chain #${chain.chainId}`
          : 'Selected Chain';
      const windowText =
        chain.startTct && chain.endTct
          ? `${chain.startTct} → ${chain.endTct}`
          : chain.startTct ?? chain.endTct ?? '—';
      rows.push([
        { value: sanitizeWarExcelText(chainLabel), type: String },
        { value: sanitizeWarExcelText(windowText), type: String },
        { value: chain.countedHits ?? 0, type: Number, format: INTEGER_FORMAT, align: 'right' },
        { value: chain.fullChainHits ?? chain.countedHits ?? 0, type: Number, format: INTEGER_FORMAT, align: 'right' },
        { value: chain.countedRespect ?? 0, type: Number, format: DECIMAL_FORMAT, align: 'right' },
        { value: chain.fullChainRespect ?? chain.countedRespect ?? 0, type: Number, format: DECIMAL_FORMAT, align: 'right' },
      ]);
    }
  }

  return {
    sheet: sanitizeWarSheetName(WAR_PAYOUT_SHEET_NAMES[0]),
    data: rows,
    columns: [
      { width: 32 },
      { width: 22 },
      { width: 16 },
      { width: 22 },
      { width: 20 },
      { width: 26 },
    ],
  };
}

function resolveArmoryXanaxLookup(
  result: PayoutCalculationResult,
  options: WarPayoutExportOptions,
): Map<number, { armoryXanaxTotal: number; attacksPerXanax: number | null }> | null {
  const map = new Map<number, { armoryXanaxTotal: number; attacksPerXanax: number | null }>();

  if (options.armoryXanaxAudit) {
    for (const row of options.armoryXanaxAudit.rows) {
      map.set(row.memberId, {
        armoryXanaxTotal: row.armoryXanaxTotal,
        attacksPerXanax: row.attacksPerXanax,
      });
    }
    return map;
  }

  if (options.armoryXanaxMembers?.some(m => m.armoryXanaxTotal !== undefined)) {
    for (const m of options.armoryXanaxMembers) {
      if (m.armoryXanaxTotal !== undefined) {
        map.set(m.attackerId, {
          armoryXanaxTotal: m.armoryXanaxTotal,
          attacksPerXanax: m.attacksPerXanax ?? null,
        });
      }
    }
    return map;
  }

  let hasOnMetrics = false;
  for (const row of result.members) {
    const ext = row.metrics as typeof row.metrics & {
      armoryXanaxTotal?: number;
      attacksPerXanax?: number | null;
    };
    if (ext.armoryXanaxTotal !== undefined) {
      hasOnMetrics = true;
      map.set(row.memberId, {
        armoryXanaxTotal: ext.armoryXanaxTotal,
        attacksPerXanax: ext.attacksPerXanax ?? null,
      });
    }
  }

  return hasOnMetrics ? map : null;
}

// ── Sheet 2: Member Payouts ─────────────────────────────────────────────────

function buildMemberPayoutsSheet(
  result: PayoutCalculationResult,
  config: PayoutEngineConfig,
  options: WarPayoutExportOptions,
): Sheet<ArrayBuffer | Blob> {
  const minAttacks = config.minAttacksRequired ?? 0;
  const paidMap = options.paidByMemberId ?? {};
  const armoryXanaxLookup = resolveArmoryXanaxLookup(result, options);
  const includeArmoryXanax = armoryXanaxLookup !== null;

  const rows: Row[] = [
    [
      headerCell('Member ID', 'right'),
      headerCell('Member Name', 'left'),
      headerCell('Status', 'left'),
      headerCell('Qualified For Payout', 'left'),
      headerCell('Minimum Attacks Required For Payout', 'right'),
      headerCell('Qualifying Attacks', 'right'),
      headerCell('War Hits', 'right'),
      headerCell('Respect', 'right'),
      headerCell('Outside Hits', 'right'),
      headerCell('Verified Assists', 'right'),
      headerCell('Unverified Assists', 'right'),
      headerCell('War Losses', 'right'),
      headerCell('Mugs', 'right'),
      headerCell('Hospitalizations', 'right'),
      headerCell('Friendly Revives', 'right'),
      headerCell('Enemy Revives', 'right'),
      headerCell('Defensive Hosps', 'right'),
      headerCell('Avg Fair Fight', 'right'),
      ...(includeArmoryXanax
        ? [headerCell('Armory Xanax', 'right'), headerCell('Attacks / Xan', 'right')]
        : []),
      headerCell('Performance Pay', 'right'),
      headerCell('Rule Bonus', 'right'),
      headerCell('Individual Bonus', 'right'),
      headerCell('Total Bonus', 'right'),
      headerCell('Raw Penalty', 'right'),
      headerCell('Applied Penalty', 'right'),
      headerCell('Penalty Capped', 'right'),
      headerCell('Final Payout', 'right'),
      headerCell('Share (%)', 'right'),
      headerCell('Paid', 'left'),
    ],
  ];

  let sumWarHits = 0;
  let sumRespect = 0;
  let sumOutside = 0;
  let sumVAssists = 0;
  let sumUAssists = 0;
  let sumWarLosses = 0;
  let sumMugs = 0;
  let sumHosps = 0;
  let sumFRevives = 0;
  let sumERevives = 0;
  let sumDHosps = 0;
  let sumArmoryXanax = 0;

  for (const row of result.members) {
    const m = row.metrics;
    const status = row.excluded ? 'Excluded' : row.qualified ? 'Qualified' : 'Slacker';
    const isPaid = Boolean(paidMap[String(row.memberId)]);
    const armoryXanax = armoryXanaxLookup?.get(row.memberId);

    sumWarHits += m.warHits;
    sumRespect += m.respect;
    sumOutside += m.outsideHits;
    sumVAssists += m.verifiedAssists;
    sumUAssists += m.unverifiedAssists;
    sumWarLosses += m.warLosses;
    sumMugs += m.mugs;
    sumHosps += m.hospitalizations;
    sumFRevives += m.friendlyRevives;
    sumERevives += m.enemyRevives;
    sumDHosps += m.defensiveHosps;
    sumArmoryXanax += armoryXanax?.armoryXanaxTotal ?? 0;

    rows.push([
      { value: row.memberId, type: Number, format: '0', align: 'right' },
      { value: sanitizeWarExcelText(row.memberName), type: String },
      { value: status, type: String },
      { value: row.qualified ? 'Yes' : 'No', type: String },
      { value: minAttacks, type: Number, format: INTEGER_FORMAT, align: 'right' },
      { value: row.qualifyingAttacks, type: Number, format: INTEGER_FORMAT, align: 'right' },
      { value: m.warHits, type: Number, format: INTEGER_FORMAT, align: 'right' },
      { value: Number(formatCleanDecimal(m.respect, 2)), type: Number, format: DECIMAL_FORMAT, align: 'right' },
      { value: m.outsideHits, type: Number, format: INTEGER_FORMAT, align: 'right' },
      { value: m.verifiedAssists, type: Number, format: INTEGER_FORMAT, align: 'right' },
      { value: m.unverifiedAssists, type: Number, format: INTEGER_FORMAT, align: 'right' },
      { value: m.warLosses, type: Number, format: INTEGER_FORMAT, align: 'right' },
      { value: m.mugs, type: Number, format: INTEGER_FORMAT, align: 'right' },
      { value: m.hospitalizations, type: Number, format: INTEGER_FORMAT, align: 'right' },
      { value: m.friendlyRevives, type: Number, format: INTEGER_FORMAT, align: 'right' },
      { value: m.enemyRevives, type: Number, format: INTEGER_FORMAT, align: 'right' },
      { value: m.defensiveHosps, type: Number, format: INTEGER_FORMAT, align: 'right' },
      { value: Number(formatCleanDecimal(m.avgFairFight, 2)), type: Number, format: DECIMAL_FORMAT, align: 'right' },
      ...(includeArmoryXanax
        ? [
            {
              value: armoryXanax?.armoryXanaxTotal ?? 0,
              type: Number as NumberConstructor,
              format: INTEGER_FORMAT,
              align: 'right' as const,
            },
            armoryXanax?.attacksPerXanax != null
              ? {
                  value: Number(formatCleanDecimal(armoryXanax.attacksPerXanax, 1)),
                  type: Number as NumberConstructor,
                  format: ONE_DECIMAL_FORMAT,
                  align: 'right' as const,
                }
              : {
                  value: '—',
                  type: String as StringConstructor,
                  align: 'right' as const,
                },
          ]
        : []),
      { value: row.performancePay, type: Number, format: CURRENCY_FORMAT, align: 'right' },
      { value: row.ruleBonus, type: Number, format: CURRENCY_FORMAT, align: 'right' },
      { value: row.individualBonus, type: Number, format: CURRENCY_FORMAT, align: 'right' },
      { value: row.totalBonus, type: Number, format: CURRENCY_FORMAT, align: 'right' },
      { value: row.rawTotalPenalty, type: Number, format: CURRENCY_FORMAT, align: 'right' },
      { value: row.appliedPenalty, type: Number, format: CURRENCY_FORMAT, align: 'right' },
      { value: row.penaltyCappedAmount, type: Number, format: CURRENCY_FORMAT, align: 'right' },
      { value: row.finalPayout, type: Number, format: CURRENCY_FORMAT, align: 'right', fontWeight: 'bold' },
      { value: row.shareOfAllocatedPct, type: Number, format: PERCENT_FORMAT, align: 'right' },
      { value: row.finalPayout > 0 ? (isPaid ? 'Yes' : 'No') : '—', type: String },
    ]);
  }

  rows.push([
    totalTextCell(''),
    totalTextCell(`Totals (${result.members.length} members)`),
    totalTextCell(`${result.qualifiedMembers.length} qualified`),
    totalTextCell(''),
    totalTextCell(''),
    totalTextCell(''),
    totalNumberCell(sumWarHits, INTEGER_FORMAT),
    totalNumberCell(Number(formatCleanDecimal(sumRespect, 2)), DECIMAL_FORMAT),
    totalNumberCell(sumOutside, INTEGER_FORMAT),
    totalNumberCell(sumVAssists, INTEGER_FORMAT),
    totalNumberCell(sumUAssists, INTEGER_FORMAT),
    totalNumberCell(sumWarLosses, INTEGER_FORMAT),
    totalNumberCell(sumMugs, INTEGER_FORMAT),
    totalNumberCell(sumHosps, INTEGER_FORMAT),
    totalNumberCell(sumFRevives, INTEGER_FORMAT),
    totalNumberCell(sumERevives, INTEGER_FORMAT),
    totalNumberCell(sumDHosps, INTEGER_FORMAT),
    totalTextCell(''),
    ...(includeArmoryXanax
      ? [totalNumberCell(sumArmoryXanax, INTEGER_FORMAT), totalTextCell('')]
      : []),
    totalNumberCell(result.budget.totalPerformanceCash, CURRENCY_FORMAT),
    totalNumberCell(result.budget.totalRuleBonusCash, CURRENCY_FORMAT),
    totalNumberCell(result.budget.totalIndividualBonusCash, CURRENCY_FORMAT),
    totalNumberCell(result.budget.totalBonusCash, CURRENCY_FORMAT),
    totalNumberCell(result.budget.totalRawPenaltyCash, CURRENCY_FORMAT),
    totalNumberCell(result.budget.totalAppliedPenaltyCash, CURRENCY_FORMAT),
    totalNumberCell(result.budget.totalPenaltyCappedCash, CURRENCY_FORMAT),
    totalNumberCell(result.budget.totalAllocatedCash, CURRENCY_FORMAT),
    totalNumberCell(result.budget.totalAllocatedCash > 0 ? 100 : 0, PERCENT_FORMAT),
    totalTextCell(''),
  ]);

  return {
    sheet: sanitizeWarSheetName(WAR_PAYOUT_SHEET_NAMES[1]),
    data: rows,
    stickyRowsCount: 1,
    columns: [
      { width: 12 },
      { width: 22 },
      { width: 12 },
      { width: 20 },
      { width: 32 },
      { width: 18 },
      { width: 11 },
      { width: 12 },
      { width: 12 },
      { width: 15 },
      { width: 17 },
      { width: 12 },
      { width: 10 },
      { width: 16 },
      { width: 16 },
      { width: 14 },
      { width: 16 },
      { width: 14 },
      ...(includeArmoryXanax ? [{ width: 14 }, { width: 14 }] : []),
      { width: 17 },
      { width: 15 },
      { width: 17 },
      { width: 15 },
      { width: 15 },
      { width: 16 },
      { width: 15 },
      { width: 17 },
      { width: 11 },
      { width: 10 },
    ],
  };
}

// ── Sheet 3: Individual Adjustments ─────────────────────────────────────────

function buildIndividualAdjustmentsSheet(
  result: PayoutCalculationResult,
  config: PayoutEngineConfig,
): Sheet<ArrayBuffer | Blob> {
  const rows: Row[] = [
    [
      headerCell('Member ID', 'right'),
      headerCell('Member Name', 'left'),
      headerCell('Qualified For Payout', 'left'),
      headerCell('Individual Bonus ($)', 'right'),
      headerCell('Individual Penalty ($)', 'right'),
      headerCell('Net Adjustment ($)', 'right'),
      headerCell('Note', 'left'),
    ],
  ];

  const memberById = new Map(result.members.map(m => [m.memberId, m]));
  const adjustments = config.individualAdjustments ?? {};
  const adjustmentIds = new Set<number>();

  for (const m of result.members) {
    if (m.individualBonus > 0 || m.individualPenalty > 0 || (m.individualNote && m.individualNote.trim().length > 0)) {
      adjustmentIds.add(m.memberId);
    }
  }
  for (const rawId of Object.keys(adjustments)) {
    const id = Number(rawId);
    const entry = adjustments[id];
    if (
      Number.isSafeInteger(id) &&
      entry &&
      ((entry.bonus ?? 0) > 0 || (entry.penalty ?? 0) > 0 || (entry.note && entry.note.trim().length > 0))
    ) {
      adjustmentIds.add(id);
    }
  }

  const sortedIds = [...adjustmentIds].sort((a, b) => a - b);

  if (sortedIds.length === 0) {
    rows.push([
      { value: 'No individual member adjustments configured.', type: String, columnSpan: 7 },
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
  } else {
    let totalBonus = 0;
    let totalPenalty = 0;

    for (const id of sortedIds) {
      const row = memberById.get(id);
      const raw = adjustments[id];
      const bonus = row?.qualified ? row.individualBonus : (raw?.bonus ?? 0);
      const penalty = row?.qualified ? row.individualPenalty : (raw?.penalty ?? 0);
      const note = row?.individualNote ?? raw?.note ?? '';
      const name = row?.memberName ?? `Member #${id}`;
      const qualifiedText = row ? (row.qualified ? 'Yes' : 'No (not applied)') : 'Not in roster';

      totalBonus += bonus;
      totalPenalty += penalty;

      rows.push([
        { value: id, type: Number, format: '0', align: 'right' },
        { value: sanitizeWarExcelText(name), type: String },
        { value: qualifiedText, type: String },
        { value: bonus, type: Number, format: CURRENCY_FORMAT, align: 'right' },
        { value: penalty, type: Number, format: CURRENCY_FORMAT, align: 'right' },
        { value: bonus - penalty, type: Number, format: CURRENCY_FORMAT, align: 'right' },
        { value: sanitizeWarExcelText(note), type: String, wrap: true },
      ]);
    }

    rows.push([
      totalTextCell(''),
      totalTextCell(`Totals (${sortedIds.length} member${sortedIds.length === 1 ? '' : 's'})`),
      totalTextCell(''),
      totalNumberCell(totalBonus, CURRENCY_FORMAT),
      totalNumberCell(totalPenalty, CURRENCY_FORMAT),
      totalNumberCell(totalBonus - totalPenalty, CURRENCY_FORMAT),
      totalTextCell(''),
    ]);
  }

  return {
    sheet: sanitizeWarSheetName(WAR_PAYOUT_SHEET_NAMES[2]),
    data: rows,
    stickyRowsCount: 1,
    columns: [
      { width: 12 },
      { width: 24 },
      { width: 20 },
      { width: 20 },
      { width: 22 },
      { width: 20 },
      { width: 40 },
    ],
  };
}

// ── Sheet 4: Allocations Overview ───────────────────────────────────────────

function buildAllocationsOverviewSheet(
  result: PayoutCalculationResult,
  config: PayoutEngineConfig,
): Sheet<ArrayBuffer | Blob> {
  const { allocationBar, weightValidation } = result;
  const rows: Row[] = [
    sectionBannerRow('Payout Mode & Allocation Pools', 6),
    [
      headerCell('Setting / Pool', 'left'),
      headerCell('Value', 'right'),
      headerCell('Share of Net', 'right'),
      headerCell('Details', 'left'),
      headerCell('', 'left'),
      headerCell('', 'left'),
    ],
    [
      { value: 'Payout Mode', type: String, fontWeight: 'bold' },
      { value: result.mode === 'percentage' ? 'Percentage Weight' : 'Flat Rate', type: String, align: 'right' },
      { value: '', type: String },
      {
        value:
          result.mode === 'percentage' && weightValidation
            ? `Total configured weight: ${formatCleanDecimal(weightValidation.totalWeight)}% (${weightValidation.status})`
            : 'Per-unit fixed dollar schedule',
        type: String,
        columnSpan: 3,
      },
      null,
      null,
    ],
    [
      { value: 'Redistribute 0-Activity Weights', type: String },
      { value: config.redistributeZeroMetrics ? 'Enabled' : 'Disabled', type: String, align: 'right' },
      { value: '', type: String },
      { value: 'Applies in Percentage mode when weighted metrics have 0 qualified units', type: String, columnSpan: 3 },
      null,
      null,
    ],
    [
      { value: 'Performance Pool Distributed', type: String, fontWeight: 'bold' },
      { value: allocationBar.performanceCash, type: Number, format: CURRENCY_FORMAT, align: 'right' },
      { value: allocationBar.performancePct, type: Number, format: PERCENT_FORMAT, align: 'right' },
      { value: 'Base metric-driven member earnings', type: String, columnSpan: 3 },
      null,
      null,
    ],
    [
      { value: 'Bonus Pool Distributed', type: String, fontWeight: 'bold' },
      { value: allocationBar.bonusCash, type: Number, format: CURRENCY_FORMAT, align: 'right' },
      { value: allocationBar.bonusPct, type: Number, format: PERCENT_FORMAT, align: 'right' },
      { value: 'Rule-based bonuses + individual member bonuses', type: String, columnSpan: 3 },
      null,
      null,
    ],
    [
      { value: 'Applied Penalties Deducted', type: String, fontWeight: 'bold' },
      { value: allocationBar.penaltyCash, type: Number, format: CURRENCY_FORMAT, align: 'right' },
      { value: allocationBar.penaltyPct, type: Number, format: PERCENT_FORMAT, align: 'right' },
      { value: formatPenaltyCapLabel(config), type: String, columnSpan: 3 },
      null,
      null,
    ],
    [
      { value: 'Remaining / Over-Budget', type: String, fontWeight: 'bold' },
      { value: allocationBar.varianceCash, type: Number, format: CURRENCY_FORMAT, align: 'right' },
      {
        value: allocationBar.overBudgetCash > 0 ? -allocationBar.overBudgetPct : allocationBar.remainingPct,
        type: Number,
        format: PERCENT_FORMAT,
        align: 'right',
      },
      { value: `Status: ${allocationBar.status}`, type: String, columnSpan: 3 },
      null,
      null,
    ],
    [],
    sectionBannerRow('Configured Metric Weights & Flat Rates', 6),
    [
      headerCell('Metric', 'left'),
      headerCell('Percentage Weight (%)', 'right'),
      headerCell('Flat Rate ($/unit)', 'right'),
      headerCell('Qualified Units', 'right'),
      headerCell('Allocated Cash ($)', 'right'),
      headerCell('Allocation Notes', 'left'),
    ],
  ];

  let totalWeight = 0;
  let totalAllocatedByMetric = 0;

  for (const key of PERFORMANCE_METRIC_KEYS) {
    const summary = result.metricBreakdowns[key];
    totalWeight += summary.weight;
    totalAllocatedByMetric += summary.allocatedCash;
    const note =
      summary.unallocatedReason === 'no-activity'
        ? '0 qualified activity'
        : summary.unallocatedReason === 'zero-weight'
          ? 'Not weighted / $0 rate'
          : 'Active';

    rows.push([
      { value: PERFORMANCE_METRIC_LABELS[key], type: String },
      { value: summary.weight, type: Number, format: PERCENT_FORMAT, align: 'right' },
      { value: summary.rate, type: Number, format: CURRENCY_FORMAT, align: 'right' },
      { value: Number(formatCleanDecimal(summary.totalUnits, 2)), type: Number, format: DECIMAL_FORMAT, align: 'right' },
      { value: summary.allocatedCash, type: Number, format: CURRENCY_FORMAT, align: 'right' },
      { value: note, type: String },
    ]);
  }

  rows.push([
    totalTextCell('Total Metrics'),
    totalNumberCell(Number(formatCleanDecimal(totalWeight, 4)), PERCENT_FORMAT),
    totalTextCell('—', 'right'),
    totalTextCell('—', 'right'),
    totalNumberCell(totalAllocatedByMetric, CURRENCY_FORMAT),
    totalTextCell(''),
  ]);

  rows.push([], sectionBannerRow('Configured Bonus & Penalty Rules', 6), [
    headerCell('Rule Name', 'left'),
    headerCell('Enabled', 'left'),
    headerCell('Effect', 'left'),
    headerCell('Amount', 'right'),
    headerCell('Human-Readable Rule Summary', 'left'),
    headerCell('', 'left'),
  ]);

  const rules = config.rules ?? [];
  if (rules.length === 0) {
    rows.push([
      { value: 'No bonus or penalty rules configured.', type: String, columnSpan: 6 },
      null,
      null,
      null,
      null,
      null,
    ]);
  } else {
    for (const rule of rules) {
      const amountText =
        rule.amountType === 'fixed'
          ? formatDollarAmount(rule.amount)
          : `${formatCleanDecimal(rule.amount)}%`;
      rows.push([
        { value: sanitizeWarExcelText(rule.name || rule.id), type: String },
        { value: rule.enabled ? 'Yes' : 'Disabled', type: String },
        { value: rule.effect === 'bonus' ? 'Bonus' : 'Penalty', type: String },
        { value: amountText, type: String, align: 'right' },
        { value: sanitizeWarExcelText(formatRuleSummary(rule)), type: String, columnSpan: 2, wrap: true },
        null,
      ]);
    }
  }

  return {
    sheet: sanitizeWarSheetName(WAR_PAYOUT_SHEET_NAMES[3]),
    data: rows,
    columns: [
      { width: 28 },
      { width: 22 },
      { width: 20 },
      { width: 18 },
      { width: 22 },
      { width: 32 },
    ],
  };
}

// ── Sheet 5: Torn Vault Links ───────────────────────────────────────────────

function buildTornVaultLinksSheet(
  result: PayoutCalculationResult,
  options: WarPayoutExportOptions,
): Sheet<ArrayBuffer | Blob> {
  const action: VaultPaymentAction = options.vaultAction ?? 'add-to-vault';
  const paidMap = options.paidByMemberId ?? {};
  const actionLabel = action === 'give-money' ? 'Give Cash' : 'Add to Vault';

  const rows: Row[] = [
    [
      headerCell('Member ID', 'right'),
      headerCell('Member Name', 'left'),
      headerCell('Final Payout ($)', 'right'),
      headerCell('Paid', 'left'),
      headerCell('Action', 'left'),
      headerCell('Plain-Language Description', 'left'),
      headerCell('Clickable Vault Link', 'left'),
      headerCell('Torn Vault URL', 'left'),
    ],
  ];

  const payableMembers = result.members.filter(m => !m.excluded && m.finalPayout !== 0);

  if (payableMembers.length === 0) {
    rows.push([
      { value: 'No payable members with a positive payout.', type: String, columnSpan: 8 },
      null,
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
  } else {
    let validTotalCash = 0;

    for (const member of payableMembers) {
      const built = tryBuildVaultPaymentLink(
        { memberId: member.memberId, amount: member.finalPayout },
        { action },
      );
      const isPaid = Boolean(paidMap[String(member.memberId)]);

      if (built.ok) {
        validTotalCash += built.amount;
        const description =
          action === 'give-money'
            ? `Give ${built.formattedAmount} directly to ${member.memberName} (Torn ID ${member.memberId})`
            : `Add ${built.formattedAmount} to ${member.memberName}'s faction vault balance (Torn ID ${member.memberId})`;
        const linkText =
          action === 'give-money'
            ? `Give ${built.formattedAmount} Cash`
            : `Add ${built.formattedAmount} to Vault`;

        rows.push([
          { value: member.memberId, type: Number, format: '0', align: 'right' },
          { value: sanitizeWarExcelText(member.memberName), type: String },
          { value: built.amount, type: Number, format: CURRENCY_FORMAT, align: 'right' },
          { value: isPaid ? 'Paid' : 'Unpaid', type: String },
          { value: actionLabel, type: String },
          { value: sanitizeWarExcelText(description), type: String, wrap: true },
          {
            value: `HYPERLINK("${built.url}","${linkText}")`,
            type: 'Formula',
            textColor: LINK_TEXT,
            fontWeight: 'bold',
          },
          { value: built.url, type: String },
        ]);
      } else {
        rows.push([
          { value: member.memberId, type: Number, format: '0', align: 'right' },
          { value: sanitizeWarExcelText(member.memberName), type: String },
          { value: member.finalPayout, type: Number, format: CURRENCY_FORMAT, align: 'right' },
          { value: isPaid ? 'Paid' : 'Unpaid', type: String },
          { value: 'Invalid', type: String, textColor: ERROR_TEXT },
          {
            value: sanitizeWarExcelText(`Validation error: ${built.errors.join(' ')}`),
            type: String,
            textColor: ERROR_TEXT,
            wrap: true,
          },
          { value: 'Invalid payment parameters', type: String, textColor: ERROR_TEXT },
          { value: '', type: String },
        ]);
      }
    }

    rows.push([
      totalTextCell(''),
      totalTextCell(`Total (${payableMembers.length} payable)`),
      totalNumberCell(validTotalCash, CURRENCY_FORMAT),
      totalTextCell(''),
      totalTextCell(''),
      totalTextCell(''),
      totalTextCell(''),
      totalTextCell(''),
    ]);
  }

  return {
    sheet: sanitizeWarSheetName(WAR_PAYOUT_SHEET_NAMES[4]),
    data: rows,
    stickyRowsCount: 1,
    columns: [
      { width: 12 },
      { width: 22 },
      { width: 18 },
      { width: 10 },
      { width: 14 },
      { width: 52 },
      { width: 28 },
      { width: 68 },
    ],
  };
}

// ── Public Workbook Builders & Browser Export ───────────────────────────────

/**
 * Builds the 5-sheet War Payout Excel workbook directly from the normalized
 * `PayoutCalculationResult` object and active `PayoutEngineConfig`.
 */
export function buildWarPayoutWorkbookSheets(
  result: PayoutCalculationResult,
  config: PayoutEngineConfig,
  options: WarPayoutExportOptions = {},
): Sheet<ArrayBuffer | Blob>[] {
  const exportedAt = options.exportedAt ?? new Date();
  const exportedIso = exportedAt.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';

  return [
    buildPayoutSummarySheet(result, config, options, exportedIso),
    buildMemberPayoutsSheet(result, config, options),
    buildIndividualAdjustmentsSheet(result, config),
    buildAllocationsOverviewSheet(result, config),
    buildTornVaultLinksSheet(result, options),
  ];
}

export async function generateWarPayoutWorkbookArrayBuffer(
  result: PayoutCalculationResult,
  config: PayoutEngineConfig,
  options: WarPayoutExportOptions = {},
): Promise<ArrayBuffer> {
  const sheets = buildWarPayoutWorkbookSheets(result, config, options);
  return writeXlsxFile(sheets, {
    fontFamily: 'Calibri',
    fontSize: 11,
  }).toArrayBuffer();
}

export async function generateWarPayoutWorkbookBlob(
  result: PayoutCalculationResult,
  config: PayoutEngineConfig,
  options: WarPayoutExportOptions = {},
): Promise<Blob> {
  const sheets = buildWarPayoutWorkbookSheets(result, config, options);
  return writeXlsxFile(sheets, {
    fontFamily: 'Calibri',
    fontSize: 11,
  }).toBlob();
}

export function triggerWarPayoutWorkbookDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  let link: HTMLAnchorElement | undefined;
  try {
    link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
  } finally {
    link?.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export async function exportWarPayoutWorkbook(
  result: PayoutCalculationResult,
  config: PayoutEngineConfig,
  options: WarPayoutExportOptions = {},
): Promise<WarPayoutExcelExportResult> {
  const exportedAt = options.exportedAt ?? new Date();
  const sheets = buildWarPayoutWorkbookSheets(result, config, { ...options, exportedAt });
  const sheetNames = sheets.map(s => s.sheet ?? 'Sheet');
  const blob = await writeXlsxFile(sheets, {
    fontFamily: 'Calibri',
    fontSize: 11,
  }).toBlob();
  const filename = createWarPayoutExcelFilename({ ...options, exportedAt });
  triggerWarPayoutWorkbookDownload(blob, filename);
  return { filename, sheetNames };
}
