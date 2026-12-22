import type { MemberAttackMetrics, ReportData } from '../components/war/types';
import {
  PERFORMANCE_METRIC_KEYS,
  PERFORMANCE_METRIC_LABELS,
  type MemberPayoutBreakdown,
  type PayoutCalculationResult,
  type PayoutEngineConfig,
} from './payout-engine';
import { formatCleanDecimal, formatDollarAmount } from './payout-rules';
import { isFactionName, opponentFactionLabel } from './report-faction';

export interface DiscordDispatchOptions {
  title?: string;
  warId?: number | string | null;
  isLive?: boolean;
  from?: number | null;
  to?: number | null;
  maxChunkLength?: number;
}

export interface DiscordDispatchResult {
  fullText: string;
  chunks: string[];
}

const DEFAULT_MAX_CHUNK_LENGTH = 2000;
const MAX_MEMBER_NAME_LENGTH = 16;
const MAX_LABEL_LENGTH = 80;

interface ResolvedRow {
  member: string;
  warWins: number;
  verifiedAssists: number;
  unverifiedAssists: number;
  warLosses: number;
  validOutside: number;
  losses: number;
  defensiveHosps: number;
  defensiveRevives: number;
  offensiveRevives: number;
  validScore: number;
  armoryXanaxTotal?: number;
}

function sanitizeInlineText(value: string, maxLength?: number): string {
  const cleaned = value
    .replace(/`/g, "'")
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (maxLength && cleaned.length > maxLength) {
    return `${cleaned.slice(0, Math.max(1, maxLength - 1))}…`;
  }
  return cleaned;
}

function safeInt(value: number | undefined | null): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 0;
}

function safeNum(value: number | undefined | null): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function formatUtcTimestamp(ts: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const ms = Math.abs(ts) >= 1e12 ? ts : ts * 1000;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '';

  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  const hours = String(date.getUTCHours()).padStart(2, '0');
  const minutes = String(date.getUTCMinutes()).padStart(2, '0');
  return `${year}-${month}-${day} ${hours}:${minutes} TCT`;
}

function resolveOurFactionName(report: ReportData): string {
  if (isFactionName(report.meta.ourFactionName)) {
    return sanitizeInlineText(report.meta.ourFactionName, MAX_LABEL_LENGTH);
  }
  if (isFactionName(report.provenance?.factionName)) {
    return sanitizeInlineText(report.provenance.factionName, MAX_LABEL_LENGTH);
  }
  if (Number.isSafeInteger(report.meta.ourFactionId) && report.meta.ourFactionId > 0) {
    return `Faction #${report.meta.ourFactionId}`;
  }
  return 'Unknown Faction';
}

function resolveMemberRow(m: MemberAttackMetrics): ResolvedRow {
  const hasBreakdown =
    m.warWins !== undefined ||
    m.verifiedAssists !== undefined ||
    m.unverifiedAssists !== undefined ||
    m.warLosses !== undefined;

  let warWins: number;
  let verifiedAssists: number;
  let unverifiedAssists: number;
  let warLosses: number;

  if (hasBreakdown) {
    warWins = safeInt(m.warWins);
    verifiedAssists = safeInt(m.verifiedAssists);
    unverifiedAssists = safeInt(m.unverifiedAssists);
    warLosses = safeInt(m.warLosses ?? m.lostWarAttacks);
  } else {
    warLosses = safeInt(m.lostWarAttacks);
    warWins = Math.max(0, safeInt(m.inside) - warLosses);
    verifiedAssists = 0;
    unverifiedAssists = 0;
  }

  return {
    member: sanitizeInlineText(m.member || `Member #${m.attackerId}`, MAX_MEMBER_NAME_LENGTH) || 'Unknown',
    warWins,
    verifiedAssists,
    unverifiedAssists,
    warLosses,
    validOutside: safeInt(m.validOutside),
    losses: safeInt(m.losses),
    defensiveHosps: safeInt(m.defensiveHosps),
    defensiveRevives: safeInt(m.defensiveRevives),
    offensiveRevives: safeInt(m.offensiveRevives),
    validScore: safeNum(m.validScore),
    ...(m.armoryXanaxTotal !== undefined
      ? { armoryXanaxTotal: safeInt(m.armoryXanaxTotal) }
      : {}),
  };
}

interface TableSpec {
  headerLine: string;
  separatorLine: string;
  rowLines: string[];
}

function buildAlignedTable(rows: ResolvedRow[], includeArmoryXanax: boolean): TableSpec {
  const columns: Array<{
    header: string;
    align: 'left' | 'right';
    value: (row: ResolvedRow) => string;
  }> = [
    { header: 'Member', align: 'left', value: r => r.member },
    { header: 'Win', align: 'right', value: r => String(r.warWins) },
    { header: 'Ast', align: 'right', value: r => String(r.verifiedAssists) },
    { header: 'UAs', align: 'right', value: r => String(r.unverifiedAssists) },
    { header: 'WLs', align: 'right', value: r => String(r.warLosses) },
    { header: 'Out', align: 'right', value: r => String(r.validOutside) },
    { header: 'Rec', align: 'right', value: r => String(r.losses) },
    { header: 'Hsp', align: 'right', value: r => String(r.defensiveHosps) },
    { header: 'FRv', align: 'right', value: r => String(r.defensiveRevives) },
    { header: 'ERv', align: 'right', value: r => String(r.offensiveRevives) },
    { header: 'Pts', align: 'right', value: r => r.validScore.toFixed(1) },
    ...(includeArmoryXanax
      ? [{ header: 'Xan', align: 'right' as const, value: (r: ResolvedRow) => String(r.armoryXanaxTotal ?? 0) }]
      : []),
  ];

  const stringRows = rows.map(row => columns.map(col => col.value(row)));
  const widths = columns.map((col, colIndex) =>
    Math.max(col.header.length, ...stringRows.map(cells => cells[colIndex].length)),
  );

  const formatLine = (cells: string[]): string =>
    cells
      .map((cell, colIndex) =>
        columns[colIndex].align === 'left'
          ? cell.padEnd(widths[colIndex])
          : cell.padStart(widths[colIndex]),
      )
      .join(' ');

  const headerLine = formatLine(columns.map(c => c.header));
  const separatorLine = widths.map(w => '-'.repeat(w)).join(' ');
  const rowLines =
    stringRows.length > 0
      ? stringRows.map(formatLine)
      : ['(No member activity recorded)'.padEnd(headerLine.length)];

  return { headerLine, separatorLine, rowLines };
}

function packChunks(
  rowLines: string[],
  headerLine: string,
  separatorLine: string,
  buildFirstPrefix: (part: number, total: number) => string,
  buildContinuationPrefix: (part: number, total: number) => string,
  maxChunkLength: number,
): string[] {
  const formatChunk = (prefix: string, rows: string[]): string =>
    `${prefix}\n\`\`\`\n${headerLine}\n${separatorLine}\n${rows.join('\n')}\n\`\`\``;

  let estimatedTotal = 2;

  for (let attempt = 0; attempt < 10; attempt++) {
    const groups: string[][] = [];
    let currentRows: string[] = [];

    for (const row of rowLines) {
      const chunkIndex = groups.length + 1;
      const denom = Math.max(estimatedTotal, chunkIndex);
      const prefix =
        chunkIndex === 1
          ? buildFirstPrefix(chunkIndex, denom)
          : buildContinuationPrefix(chunkIndex, denom);

      const candidateRows = [...currentRows, row];
      const candidateText = formatChunk(prefix, candidateRows);

      if (candidateText.length <= maxChunkLength || currentRows.length === 0) {
        currentRows = candidateRows;
      } else {
        groups.push(currentRows);
        currentRows = [row];
      }
    }

    if (currentRows.length > 0) {
      groups.push(currentRows);
    }

    const actualTotal = groups.length;
    if (actualTotal <= estimatedTotal) {
      const rendered = groups.map((rows, idx) => {
        const part = idx + 1;
        const prefix =
          part === 1
            ? buildFirstPrefix(part, actualTotal)
            : buildContinuationPrefix(part, actualTotal);
        return formatChunk(prefix, rows);
      });

      if (rendered.every(chunk => chunk.length <= maxChunkLength)) {
        return rendered;
      }
    }

    estimatedTotal = Math.max(actualTotal, estimatedTotal + 1);
  }

  // Last-resort safeguard if maxChunkLength is smaller than a full header + single row.
  const total = Math.max(1, rowLines.length);
  return rowLines.map((row, idx) => {
    const part = idx + 1;
    const prefix =
      part === 1 ? buildFirstPrefix(part, total) : buildContinuationPrefix(part, total);
    const full = formatChunk(prefix, [row]);
    if (full.length <= maxChunkLength) return full;

    const compactPrefix = `Part ${part}/${total}`;
    const compact = formatChunk(compactPrefix, [row]);
    if (compact.length <= maxChunkLength) return compact;

    // Trim inside code block while preserving balanced fences.
    const fenceOverhead = compactPrefix.length + '\n```\n'.length + '\n```'.length;
    const allowedBody = Math.max(0, maxChunkLength - fenceOverhead);
    const body = `${headerLine}\n${separatorLine}\n${row}`.slice(0, allowedBody);
    return `${compactPrefix}\n\`\`\`\n${body}\n\`\`\``;
  });
}

export function buildDiscordDispatch(
  report: ReportData,
  options: DiscordDispatchOptions = {},
): DiscordDispatchResult {
  const maxChunkLength =
    typeof options.maxChunkLength === 'number' &&
    Number.isFinite(options.maxChunkLength) &&
    options.maxChunkLength > 0
      ? Math.floor(options.maxChunkLength)
      : DEFAULT_MAX_CHUNK_LENGTH;

  const statusTag = options.isLive ? '[LIVE]' : '[FINAL]';
  const rawTitle = options.title ? sanitizeInlineText(options.title, MAX_LABEL_LENGTH) : '';
  const headlineTitle = rawTitle || 'THE TORN PAGES — WAR DISPATCH';
  const ourFaction = resolveOurFactionName(report);
  const opponent = sanitizeInlineText(opponentFactionLabel(report.meta), MAX_LABEL_LENGTH);

  const rawWarId = options.warId ?? report.provenance?.warId ?? null;
  const warIdStr =
    rawWarId !== null && rawWarId !== undefined && String(rawWarId).trim() !== ''
      ? sanitizeInlineText(String(rawWarId), 32)
      : '';

  const fromTs = options.from ?? report.provenance?.from ?? null;
  const toTs = options.to ?? report.provenance?.to ?? null;
  const fromStr = fromTs != null ? formatUtcTimestamp(fromTs) : '';
  const toStr = toTs != null ? formatUtcTimestamp(toTs) : '';

  let windowStr = '';
  if (fromStr && toStr) {
    windowStr = `${fromStr} – ${toStr}`;
  } else if (fromStr) {
    windowStr = options.isLive ? `From ${fromStr} (ongoing)` : `From ${fromStr}`;
  } else if (toStr) {
    windowStr = `Until ${toStr}`;
  }

  const matchupParts = [`**${ourFaction}** vs. **${opponent}**`];
  if (warIdStr) matchupParts.push(`War #${warIdStr}`);
  if (windowStr) matchupParts.push(windowStr);
  const matchupLine = matchupParts.join(' · ');

  const rawMembers = report.attacks?.members ?? [];
  const hasArmoryXanax = rawMembers.some(m => m.armoryXanaxTotal !== undefined);
  const resolvedRows = rawMembers.map(resolveMemberRow);

  const totalWarWins = resolvedRows.reduce((sum, r) => sum + r.warWins, 0);
  const totalVerifiedAssists = resolvedRows.reduce((sum, r) => sum + r.verifiedAssists, 0);
  const totalUnverifiedAssists = resolvedRows.reduce((sum, r) => sum + r.unverifiedAssists, 0);
  const totalWarLosses = resolvedRows.reduce((sum, r) => sum + r.warLosses, 0);
  const totalValidOutside = resolvedRows.reduce((sum, r) => sum + r.validOutside, 0);
  const totalEnemyHitsTaken = resolvedRows.reduce((sum, r) => sum + r.losses, 0);
  const totalArmoryXanax = resolvedRows.reduce((sum, r) => sum + (r.armoryXanaxTotal ?? 0), 0);

  const sumDefHosps = resolvedRows.reduce((sum, r) => sum + r.defensiveHosps, 0);
  const sumFriendlyRevives = resolvedRows.reduce((sum, r) => sum + r.defensiveRevives, 0);
  const sumEnemyRevives = resolvedRows.reduce((sum, r) => sum + r.offensiveRevives, 0);

  const totalDefHosps =
    sumDefHosps === 0 ? safeInt(report.meta.totalDefensiveHosps) : sumDefHosps;
  const totalFriendlyRevives =
    sumFriendlyRevives === 0 ? safeInt(report.meta.totalDefensiveRevives) : sumFriendlyRevives;
  const totalEnemyRevives =
    sumEnemyRevives === 0 ? safeInt(report.meta.totalOffensiveRevives) : sumEnemyRevives;

  const secondKpiLine = hasArmoryXanax
    ? `Enemy Hits Taken: ${totalEnemyHitsTaken} · Def. Hosps: ${totalDefHosps} · Friendly Revives: ${totalFriendlyRevives} · Enemy Revives: ${totalEnemyRevives} · Armory Xanax: ${totalArmoryXanax}`
    : `Enemy Hits Taken: ${totalEnemyHitsTaken} · Def. Hosps: ${totalDefHosps} · Friendly Revives: ${totalFriendlyRevives} · Enemy Revives: ${totalEnemyRevives}`;

  const kpiLines = [
    `**Totals:** War Wins: ${totalWarWins} · Verified Assists: ${totalVerifiedAssists} · Unverified Assists: ${totalUnverifiedAssists} · War Losses: ${totalWarLosses} · Valid Outside: ${totalValidOutside}`,
    secondKpiLine,
  ];

  const { headerLine, separatorLine, rowLines } = buildAlignedTable(resolvedRows, hasArmoryXanax);

  const fullHeader = [`**${headlineTitle}** ${statusTag}`, matchupLine, ...kpiLines].join('\n');
  const fullText = `${fullHeader}\n\`\`\`\n${headerLine}\n${separatorLine}\n${rowLines.join('\n')}\n\`\`\``;

  if (fullText.length <= maxChunkLength) {
    return {
      fullText,
      chunks: [fullText],
    };
  }

  const buildFirstPrefix = (part: number, total: number): string =>
    [
      `**${headlineTitle}** ${statusTag} — Part ${part}/${total}`,
      matchupLine,
      ...kpiLines,
    ].join('\n');

  const buildContinuationPrefix = (part: number, total: number): string =>
    `**${ourFaction} vs. ${opponent}** ${statusTag} — Part ${part}/${total}`;

  const chunks = packChunks(
    rowLines,
    headerLine,
    separatorLine,
    buildFirstPrefix,
    buildContinuationPrefix,
    maxChunkLength,
  );

  return {
    fullText,
    chunks,
  };
}

// ── Discord Payout Summary Formatter ────────────────────────────────────────

export interface DiscordPayoutSummaryOptions {
  title?: string;
  factionName?: string;
  opposingFactionName?: string;
  warId?: number | string | null;
  payoutCutoffTct?: string | null;
  generatedAt?: Date | number | string;
  maxChunkLength?: number;
}

function formatCompactSignedDollars(delta: number): string {
  if (!Number.isFinite(delta) || delta === 0) return '$0';
  const sign = delta > 0 ? '+' : '-';
  const abs = Math.abs(delta);
  if (abs >= 1_000_000 && abs % 100_000 === 0) {
    return `${sign}$${formatCleanDecimal(abs / 1_000_000, 1)}M`;
  }
  if (abs >= 1_000 && abs % 1_000 === 0) {
    return `${sign}$${formatCleanDecimal(abs / 1_000, 1)}K`;
  }
  return `${sign}${formatDollarAmount(abs)}`;
}

function resolveGeneratedTct(generatedAt?: Date | number | string): string {
  let date: Date;
  if (generatedAt instanceof Date) {
    date = generatedAt;
  } else if (typeof generatedAt === 'number') {
    const ms = Math.abs(generatedAt) >= 1e12 ? generatedAt : generatedAt * 1000;
    date = new Date(ms);
  } else if (typeof generatedAt === 'string' && generatedAt.trim()) {
    date = new Date(generatedAt);
  } else {
    date = new Date();
  }

  if (Number.isNaN(date.getTime())) {
    date = new Date();
  }

  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  const hours = String(date.getUTCHours()).padStart(2, '0');
  const minutes = String(date.getUTCMinutes()).padStart(2, '0');
  return `${year}-${month}-${day} ${hours}:${minutes} TCT`;
}

function formatModeSummaryLine(config: PayoutEngineConfig): string {
  const minReq = config.minAttacksRequired ?? 0;
  const minSuffix =
    minReq > 0
      ? ` · Min ${config.minAttacksMetric === 'totalHits' ? 'total hits' : 'war hits'}: ${minReq}`
      : '';

  if (config.mode === 'percentage') {
    const active = PERFORMANCE_METRIC_KEYS
      .map(key => ({ key, weight: config.weights?.[key] ?? 0 }))
      .filter(entry => entry.weight > 0);
    const detail =
      active.length > 0
        ? active
            .map(entry => `${PERFORMANCE_METRIC_LABELS[entry.key]} ${formatCleanDecimal(entry.weight)}%`)
            .join(' · ')
        : 'No weights set';
    return `**Mode:** Percentage (${detail})${minSuffix}`;
  }

  const activeRates = PERFORMANCE_METRIC_KEYS
    .map(key => ({ key, rate: config.flatRates?.[key] ?? 0 }))
    .filter(entry => entry.rate > 0);
  const detail =
    activeRates.length > 0
      ? activeRates
          .map(entry => `${PERFORMANCE_METRIC_LABELS[entry.key]} ${formatDollarAmount(entry.rate)}/unit`)
          .join(' · ')
      : 'No rates set';
  return `**Mode:** Flat Rate (${detail})${minSuffix}`;
}

function formatPayoutMemberLine(row: MemberPayoutBreakdown, rank: number): string {
  const name = sanitizeInlineText(row.memberName || `Member #${row.memberId}`, 40) || 'Unknown';
  const hitsLabel = `${formatCleanDecimal(row.metrics.warHits, 1)} ${row.metrics.warHits === 1 ? 'hit' : 'hits'}`;
  const respectLabel = `${formatCleanDecimal(row.metrics.respect, 2)} respect`;

  const details: string[] = [hitsLabel, respectLabel];

  const ruleNet = row.ruleBonus - row.rawRulePenalty;
  if (row.triggeredRules.length > 0 || ruleNet !== 0) {
    if (row.triggeredRules.length === 1) {
      const only = row.triggeredRules[0];
      details.push(`Rules: ${formatCompactSignedDollars(ruleNet)} (${sanitizeInlineText(only.label, 32)})`);
    } else if (row.triggeredRules.length > 1) {
      const parts = row.triggeredRules
        .map(r => `${sanitizeInlineText(r.label, 24)} ${formatCompactSignedDollars(r.delta)}`)
        .join(', ');
      details.push(`Rules: ${formatCompactSignedDollars(ruleNet)} (${parts})`);
    } else {
      details.push(`Rules: ${formatCompactSignedDollars(ruleNet)}`);
    }
  }

  const manualNet = row.individualBonus - row.individualPenalty;
  if (manualNet !== 0) {
    details.push(`Manual: ${formatCompactSignedDollars(manualNet)}`);
  }

  if (row.slackerOverridden) {
    details.push('Included via override');
  }

  if (row.wasPenaltyCapped) {
    details.push('Penalty capped');
  }

  return `${rank}. ${name} — ${formatDollarAmount(row.finalPayout)} (${details.join(' · ')})`;
}

function packTextLinesIntoChunks(
  bodyLines: string[],
  buildFirstPrefix: (part: number, total: number) => string,
  buildContinuationPrefix: (part: number, total: number) => string,
  maxChunkLength: number,
): string[] {
  const safeLines = bodyLines.length > 0 ? bodyLines : ['(No paid members)'];

  const joinChunk = (prefix: string, lines: string[]): string =>
    lines.length > 0 ? `${prefix}\n${lines.join('\n')}` : prefix;

  let estimatedTotal = 2;

  for (let attempt = 0; attempt < 10; attempt++) {
    const groups: string[][] = [];
    let currentLines: string[] = [];

    for (const rawLine of safeLines) {
      const chunkIndex = groups.length + 1;
      const denom = Math.max(estimatedTotal, chunkIndex);
      const prefix =
        chunkIndex === 1
          ? buildFirstPrefix(chunkIndex, denom)
          : buildContinuationPrefix(chunkIndex, denom);

      const candidateLines = [...currentLines, rawLine];
      const candidateText = joinChunk(prefix, candidateLines);

      if (candidateText.length <= maxChunkLength || currentLines.length === 0) {
        currentLines = candidateLines;
      } else {
        groups.push(currentLines);
        currentLines = [rawLine];
      }
    }

    if (currentLines.length > 0) {
      groups.push(currentLines);
    }

    const actualTotal = groups.length;
    if (actualTotal <= estimatedTotal) {
      const rendered = groups.map((lines, idx) => {
        const part = idx + 1;
        const prefix =
          part === 1
            ? buildFirstPrefix(part, actualTotal)
            : buildContinuationPrefix(part, actualTotal);
        return joinChunk(prefix, lines);
      });

      if (rendered.every(chunk => chunk.length <= maxChunkLength)) {
        return rendered;
      }
    }

    estimatedTotal = Math.max(actualTotal, estimatedTotal + 1);
  }

  // Safeguard if a single line plus header exceeds maxChunkLength
  const total = Math.max(1, safeLines.length);
  return safeLines.map((line, idx) => {
    const part = idx + 1;
    const prefix =
      part === 1 ? buildFirstPrefix(part, total) : buildContinuationPrefix(part, total);
    const combined = joinChunk(prefix, [line]);
    if (combined.length <= maxChunkLength) return combined;

    const compactPrefix = `Part ${part}/${total}`;
    const compact = joinChunk(compactPrefix, [line]);
    if (compact.length <= maxChunkLength) return compact;

    const allowedLine = Math.max(0, maxChunkLength - compactPrefix.length - 1);
    return `${compactPrefix}\n${line.slice(0, allowedLine)}`;
  });
}

/**
 * Format a Ranked War payout breakdown for Discord, automatically chunked
 * safely under Discord's 2,000-character message limit.
 */
export function buildDiscordPayoutSummary(
  result: PayoutCalculationResult,
  config: PayoutEngineConfig,
  options: DiscordPayoutSummaryOptions = {},
): DiscordDispatchResult {
  const maxChunkLength =
    typeof options.maxChunkLength === 'number' &&
    Number.isFinite(options.maxChunkLength) &&
    options.maxChunkLength > 0
      ? Math.floor(options.maxChunkLength)
      : DEFAULT_MAX_CHUNK_LENGTH;

  const rawTitle = options.title ? sanitizeInlineText(options.title, MAX_LABEL_LENGTH) : '';
  const headlineTitle = rawTitle || 'WAR PAYOUT SUMMARY';

  const factionName = options.factionName ? sanitizeInlineText(options.factionName, MAX_LABEL_LENGTH) : '';
  const opposingFactionName = options.opposingFactionName
    ? sanitizeInlineText(options.opposingFactionName, MAX_LABEL_LENGTH)
    : '';
  const rawWarId = options.warId ?? null;
  const warIdStr =
    rawWarId !== null && rawWarId !== undefined && String(rawWarId).trim() !== ''
      ? sanitizeInlineText(String(rawWarId), 32)
      : '';

  const matchupParts: string[] = [];
  if (factionName && opposingFactionName) {
    matchupParts.push(`**${factionName}** vs. **${opposingFactionName}**`);
  } else if (factionName) {
    matchupParts.push(`**${factionName}**`);
  } else if (opposingFactionName) {
    matchupParts.push(`vs. **${opposingFactionName}**`);
  }
  if (warIdStr) matchupParts.push(`War #${warIdStr}`);
  const matchupLine = matchupParts.join(' · ');

  const tctStamp = resolveGeneratedTct(options.generatedAt);
  const cutoffStr = options.payoutCutoffTct
    ? sanitizeInlineText(options.payoutCutoffTct, 60)
    : '';
  const timestampLine = cutoffStr
    ? `Updated: ${tctStamp} · Payout Cutoff: ${cutoffStr}`
    : `Updated: ${tctStamp}`;

  const budgetParts = [
    `Gross ${formatDollarAmount(result.budget.grossCash)}`,
    `Expenses ${formatDollarAmount(result.budget.expensesCash)}`,
    `Net Distributable ${formatDollarAmount(result.budget.netCash)}`,
    `Total Paid ${formatDollarAmount(result.budget.totalAllocatedCash)}`,
  ];
  if (result.budget.isOverBudget) {
    budgetParts.push(`Over Budget ${formatDollarAmount(result.budget.overBudgetCash)}`);
  } else if (result.budget.remainingCash > 0) {
    budgetParts.push(`Remaining ${formatDollarAmount(result.budget.remainingCash)}`);
  }
  const budgetLine = `**Budget:** ${budgetParts.join(' · ')}`;
  const modeLine = formatModeSummaryLine(config);

  const headerLines = [
    `**${headlineTitle}**`,
    ...(matchupLine ? [matchupLine] : []),
    timestampLine,
    budgetLine,
    modeLine,
  ];

  // Ranked member payout lines (qualified members sorted by payout desc, respect desc, hits desc, id asc)
  const rankedMembers = [...result.qualifiedMembers].sort((a, b) => {
    if (b.finalPayout !== a.finalPayout) return b.finalPayout - a.finalPayout;
    if (b.metrics.respect !== a.metrics.respect) return b.metrics.respect - a.metrics.respect;
    if (b.metrics.warHits !== a.metrics.warHits) return b.metrics.warHits - a.metrics.warHits;
    return a.memberId - b.memberId;
  });

  const memberLines =
    rankedMembers.length > 0
      ? rankedMembers.map((row, idx) => formatPayoutMemberLine(row, idx + 1))
      : ['(No qualified members for payout)'];

  // Excluded, slacker, and overridden notes
  const noteLines: string[] = [];
  const minReq = config.minAttacksRequired ?? 0;

  const overriddenMembers = result.members.filter(m => m.slackerOverridden);
  if (overriddenMembers.length > 0) {
    const names = overriddenMembers
      .map(m => `${sanitizeInlineText(m.memberName, 32)} (${formatCleanDecimal(m.qualifyingAttacks, 1)}/${minReq})`)
      .join(', ');
    noteLines.push(`**Included via override (${overriddenMembers.length}):** ${names}`);
  }

  if (result.slackers.length > 0) {
    const names = result.slackers
      .map(m => `${sanitizeInlineText(m.memberName, 32)} (${formatCleanDecimal(m.qualifyingAttacks, 1)}/${minReq})`)
      .join(', ');
    noteLines.push(`**Below minimum hits — not paid (${result.slackers.length}):** ${names}`);
  }

  if (result.excludedMembers.length > 0) {
    const names = result.excludedMembers
      .map(m => sanitizeInlineText(m.memberName, 32))
      .join(', ');
    noteLines.push(`**Excluded (${result.excludedMembers.length}):** ${names}`);
  }

  const bodyLines = [
    ...memberLines,
    ...(noteLines.length > 0 ? ['', ...noteLines] : []),
  ];

  const fullText = `${headerLines.join('\n')}\n\n${bodyLines.join('\n')}`;

  if (fullText.length <= maxChunkLength) {
    return {
      fullText,
      chunks: [fullText],
    };
  }

  const continuationLabel = matchupLine || `**${headlineTitle}**`;
  const buildFirstPrefix = (part: number, total: number): string =>
    [
      `**${headlineTitle}** — Part ${part}/${total}`,
      ...(matchupLine ? [matchupLine] : []),
      timestampLine,
      budgetLine,
      modeLine,
      '',
    ].join('\n');

  const buildContinuationPrefix = (part: number, total: number): string =>
    `${continuationLabel} — Payouts Part ${part}/${total}`;

  const chunks = packTextLinesIntoChunks(
    bodyLines,
    buildFirstPrefix,
    buildContinuationPrefix,
    maxChunkLength,
  );

  return {
    fullText,
    chunks,
  };
}
