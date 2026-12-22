import type { MemberAttackMetrics } from '../components/war/types';
import {
  DEFAULT_XANAX_LOOKBACK_HOURS,
  MAX_XANAX_LOOKBACK_HOURS,
  MIN_XANAX_LOOKBACK_HOURS,
} from './armory-ledger-config';
import { upgradeParsedArmoryEvent, type ArmoryLedgerEvent } from './armory-news-parser';

export interface WarArmoryAuditWindow {
  warStart: number;
  warEnd: number | null;
  lookbackHours: number;
  payoutCutoffTs?: number | null;
  nowTs?: number;
}

export type WarArmoryXanaxStatus = 'below-expected' | 'on-track' | 'no-armory-xan';

export interface WarArmoryXanaxRow {
  memberId: number;
  member: string;
  rank: string;
  xanaxUsed: number;
  xanaxRetrievedOrGiven: number;
  armoryXanaxTotal: number;
  xanaxDeposited: number;
  totalAttacks: number;
  warWinsAndVerifiedAssists: number;
  expectedAttacksFromArmory: number;
  attacksPerXanax: number | null;
  status: WarArmoryXanaxStatus;
}

export interface WarArmoryXanaxSummary {
  totalArmoryXanax: number;
  totalXanaxUsed: number;
  totalXanaxPulled: number;
  membersUsingArmoryXanax: number;
  totalAttacksByArmoryUsers: number;
  averageAttacksPerXanax: number | null;
  belowExpectedCount: number;
}

export interface WarArmoryXanaxAudit {
  fromTs: number;
  toTs: number;
  lookbackHours: number;
  cappedByPayoutCutoff: boolean;
  rows: WarArmoryXanaxRow[];
  summary: WarArmoryXanaxSummary;
}

export interface WarArmoryAuditRange {
  fromTs: number;
  toTs: number;
  cappedByPayoutCutoff: boolean;
  lookbackHours: number;
}

interface MemberXanaxCounts {
  xanaxUsed: number;
  xanaxRetrievedOrGiven: number;
  xanaxDeposited: number;
  fallbackName: string;
}

const SECONDS_PER_HOUR = 3600;
const EXPECTED_ATTACKS_PER_XANAX = 10;
const BELOW_EXPECTED_MIN_XANAX = 2;
const BELOW_EXPECTED_THRESHOLD_TENTHS = 7; // 0.7 (70%) in exact integer tenths

function clampLookbackHours(rawHours: number): number {
  if (typeof rawHours !== 'number' || !Number.isFinite(rawHours)) {
    return DEFAULT_XANAX_LOOKBACK_HOURS;
  }
  const clamped = Math.min(
    MAX_XANAX_LOOKBACK_HOURS,
    Math.max(MIN_XANAX_LOOKBACK_HOURS, Math.round(rawHours)),
  );
  return clamped === 0 ? 0 : clamped;
}

function roundToOneDecimal(value: number): number {
  const rounded = Math.round(value * 10) / 10;
  return rounded === 0 ? 0 : rounded;
}

function classifyArmoryXanaxStatus(
  armoryXanaxTotal: number,
  totalAttacks: number,
  expectedAttacksFromArmory: number,
): WarArmoryXanaxStatus {
  if (armoryXanaxTotal === 0) {
    return 'no-armory-xan';
  }
  if (
    armoryXanaxTotal >= BELOW_EXPECTED_MIN_XANAX &&
    totalAttacks * 10 < expectedAttacksFromArmory * BELOW_EXPECTED_THRESHOLD_TENTHS
  ) {
    return 'below-expected';
  }
  return 'on-track';
}

export function resolveWarArmoryAuditRange(window: WarArmoryAuditWindow): WarArmoryAuditRange {
  const lookbackHours = clampLookbackHours(window.lookbackHours);
  const safeWarStart =
    typeof window.warStart === 'number' && Number.isFinite(window.warStart) ? window.warStart : 0;
  const fromTs = Math.max(0, safeWarStart - lookbackHours * SECONDS_PER_HOUR);

  const fallbackNow =
    typeof window.nowTs === 'number' && Number.isFinite(window.nowTs)
      ? window.nowTs
      : Math.floor(Date.now() / 1000);

  const baseEnd =
    typeof window.warEnd === 'number' && Number.isFinite(window.warEnd) && window.warEnd > 0
      ? window.warEnd
      : fallbackNow;

  const hasValidCutoff =
    typeof window.payoutCutoffTs === 'number' &&
    Number.isFinite(window.payoutCutoffTs) &&
    window.payoutCutoffTs > 0 &&
    window.payoutCutoffTs < baseEnd;

  return {
    fromTs,
    toTs: hasValidCutoff ? (window.payoutCutoffTs as number) : baseEnd,
    cappedByPayoutCutoff: hasValidCutoff,
    lookbackHours,
  };
}

export function buildWarArmoryXanaxAudit(
  events: readonly ArmoryLedgerEvent[],
  members: readonly MemberAttackMetrics[],
  window: WarArmoryAuditWindow,
): WarArmoryXanaxAudit {
  const { fromTs, toTs, cappedByPayoutCutoff, lookbackHours } = resolveWarArmoryAuditRange(window);

  const countsByMemberId = new Map<number, MemberXanaxCounts>();

  for (const rawEvent of events) {
    const event = upgradeParsedArmoryEvent(rawEvent);
    if (event.timestamp < fromTs || event.timestamp > toTs) {
      continue;
    }
    if (event.itemKey !== 'xanax') {
      continue;
    }
    const memberId = event.attributedMemberId;
    if (typeof memberId !== 'number' || !Number.isFinite(memberId) || memberId <= 0) {
      continue;
    }
    const qty =
      typeof event.quantity === 'number' && Number.isFinite(event.quantity) && event.quantity > 0
        ? event.quantity
        : 0;
    if (qty <= 0) {
      continue;
    }

    if (
      event.action !== 'used' &&
      event.action !== 'retrieved' &&
      event.action !== 'given' &&
      event.action !== 'deposited'
    ) {
      continue;
    }

    let entry = countsByMemberId.get(memberId);
    if (!entry) {
      entry = {
        xanaxUsed: 0,
        xanaxRetrievedOrGiven: 0,
        xanaxDeposited: 0,
        fallbackName: '',
      };
      countsByMemberId.set(memberId, entry);
    }

    if (!entry.fallbackName && event.attributedMemberName) {
      const trimmed = event.attributedMemberName.trim();
      if (trimmed) {
        entry.fallbackName = trimmed;
      }
    }

    if (event.action === 'used') {
      entry.xanaxUsed += qty;
    } else if (event.action === 'retrieved' || event.action === 'given') {
      entry.xanaxRetrievedOrGiven += qty;
    } else if (event.action === 'deposited') {
      entry.xanaxDeposited += qty;
    }
  }

  const membersById = new Map<number, MemberAttackMetrics>();
  const allMemberIds = new Set<number>();

  for (const member of members) {
    membersById.set(member.attackerId, member);
    allMemberIds.add(member.attackerId);
  }

  for (const [memberId, counts] of countsByMemberId) {
    if (counts.xanaxUsed + counts.xanaxRetrievedOrGiven > 0) {
      allMemberIds.add(memberId);
    }
  }

  const rows: WarArmoryXanaxRow[] = [];
  let totalXanaxUsed = 0;
  let totalXanaxPulled = 0;
  let totalArmoryXanax = 0;
  let membersUsingArmoryXanax = 0;
  let totalAttacksByArmoryUsers = 0;
  let belowExpectedCount = 0;

  for (const memberId of allMemberIds) {
    const memberMetrics = membersById.get(memberId);
    const counts = countsByMemberId.get(memberId);

    const xanaxUsed = counts?.xanaxUsed ?? 0;
    const xanaxRetrievedOrGiven = counts?.xanaxRetrievedOrGiven ?? 0;
    const armoryXanaxTotal = xanaxUsed + xanaxRetrievedOrGiven;
    const xanaxDeposited = counts?.xanaxDeposited ?? 0;

    const totalAttacks = memberMetrics?.total ?? 0;
    const warWinsAndVerifiedAssists =
      (memberMetrics?.warWins ?? 0) + (memberMetrics?.verifiedAssists ?? 0);
    const expectedAttacksFromArmory = armoryXanaxTotal * EXPECTED_ATTACKS_PER_XANAX;
    const attacksPerXanax =
      armoryXanaxTotal > 0 ? roundToOneDecimal(totalAttacks / armoryXanaxTotal) : null;
    const status = classifyArmoryXanaxStatus(
      armoryXanaxTotal,
      totalAttacks,
      expectedAttacksFromArmory,
    );

    const memberName =
      memberMetrics?.member || counts?.fallbackName || `Player [${memberId}]`;

    rows.push({
      memberId,
      member: memberName,
      rank: memberMetrics?.rank ?? '',
      xanaxUsed,
      xanaxRetrievedOrGiven,
      armoryXanaxTotal,
      xanaxDeposited,
      totalAttacks,
      warWinsAndVerifiedAssists,
      expectedAttacksFromArmory,
      attacksPerXanax,
      status,
    });

    totalXanaxUsed += xanaxUsed;
    totalXanaxPulled += xanaxRetrievedOrGiven;
    totalArmoryXanax += armoryXanaxTotal;
    if (armoryXanaxTotal > 0) {
      membersUsingArmoryXanax += 1;
      totalAttacksByArmoryUsers += totalAttacks;
    }
    if (status === 'below-expected') {
      belowExpectedCount += 1;
    }
  }

  rows.sort((a, b) => {
    if (b.armoryXanaxTotal !== a.armoryXanaxTotal) {
      return b.armoryXanaxTotal - a.armoryXanaxTotal;
    }
    if (a.totalAttacks !== b.totalAttacks) {
      return a.totalAttacks - b.totalAttacks;
    }
    const nameComparison = a.member.localeCompare(b.member, undefined, { sensitivity: 'base' });
    if (nameComparison !== 0) {
      return nameComparison;
    }
    return a.memberId - b.memberId;
  });

  const averageAttacksPerXanax =
    totalArmoryXanax > 0
      ? roundToOneDecimal(totalAttacksByArmoryUsers / totalArmoryXanax)
      : null;

  return {
    fromTs,
    toTs,
    lookbackHours,
    cappedByPayoutCutoff,
    rows,
    summary: {
      totalArmoryXanax,
      totalXanaxUsed,
      totalXanaxPulled,
      membersUsingArmoryXanax,
      totalAttacksByArmoryUsers,
      averageAttacksPerXanax,
      belowExpectedCount,
    },
  };
}

export function attachArmoryXanaxToMembers(
  members: readonly MemberAttackMetrics[],
  audit: WarArmoryXanaxAudit | null,
): MemberAttackMetrics[] {
  if (audit === null) {
    return members.slice();
  }

  const rowsByMemberId = new Map<number, WarArmoryXanaxRow>();
  for (const row of audit.rows) {
    rowsByMemberId.set(row.memberId, row);
  }

  return members.map((member) => {
    const row = rowsByMemberId.get(member.attackerId);
    return {
      ...member,
      armoryXanaxUsed: row?.xanaxUsed ?? 0,
      armoryXanaxPulled: row?.xanaxRetrievedOrGiven ?? 0,
      armoryXanaxTotal: row?.armoryXanaxTotal ?? 0,
      attacksPerXanax: row?.attacksPerXanax ?? null,
    };
  });
}
