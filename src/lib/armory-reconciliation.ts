import type { ArmoryCategory, ArmorySnapshot } from './armory';
import {
  normalizeArmoryItemKey,
  upgradeParsedArmoryEvent,
  type ArmoryLedgerAction,
  type ArmoryLedgerEvent,
} from './armory-news-parser';
import type { ArmoryLedgerMeta } from './local-db';

export type ReconciliationStatus = 'reconciled' | 'partial-history' | 'needs-review';

export interface ArmoryReconciliationRow {
  itemKey: string;
  itemName: string;
  category: ArmoryCategory | 'other';
  deposited: number;
  used: number;
  retrieved: number;
  given: number;
  retrievedOrGiven: number;
  loaned: number;
  returned: number;
  consumedTemporary: number;
  netLoggedChange: number;
  currentAvailable: number | null;
  currentLoaned: number | null;
  currentStock: number | null;
  impliedStartingStock: number | null;
  status: ReconciliationStatus;
}

export interface ArmoryMemberMovementRow {
  memberId: number | null;
  memberName: string;
  used: number;
  retrievedOrGiven: number;
  deposited: number;
  loaned: number;
  returned: number;
  netTaken: number;
}

export interface ArmoryReconciliationSummary {
  trackedItems: number;
  totalDeposited: number;
  totalUsed: number;
  totalRetrievedOrGiven: number;
  totalLoanedActions: number;
  totalReturnedActions: number;
  unclassifiedCount: number;
  fullHistoryComplete: boolean;
  oldestSyncedTs: number | null;
  newestSyncedTs: number | null;
}

export interface ArmoryReconciliationReport {
  items: ArmoryReconciliationRow[];
  otherEvents: ArmoryLedgerEvent[];
  summary: ArmoryReconciliationSummary;
}

export interface MemberResourceSummaryOptions {
  itemKey?: string | null;
  fromTs?: number | null;
  toTs?: number | null;
}

interface LiveStockEntry {
  itemName: string;
  category: ArmoryCategory;
  available: number;
  loaned: number;
}

interface ItemMovementAccumulator {
  itemName: string;
  deposited: number;
  used: number;
  retrieved: number;
  given: number;
  loaned: number;
  returned: number;
}

interface MemberMovementAccumulator {
  memberId: number | null;
  memberName: string;
  latestNameTs: number;
  used: number;
  retrievedOrGiven: number;
  deposited: number;
  loaned: number;
  returned: number;
}

function toSafeNonNegative(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

function compareStringsAsc(a: string, b: string): number {
  const insensitive = a.localeCompare(b, undefined, { sensitivity: 'base' });
  if (insensitive !== 0) return insensitive;
  return a < b ? -1 : a > b ? 1 : 0;
}

function classifyReconciliationStatus(
  fullHistoryComplete: boolean,
  impliedStartingStock: number | null,
): ReconciliationStatus {
  if (!fullHistoryComplete) {
    return 'partial-history';
  }
  if (impliedStartingStock !== null && impliedStartingStock < 0) {
    return 'needs-review';
  }
  return 'reconciled';
}

export function buildArmoryReconciliation(
  events: readonly ArmoryLedgerEvent[],
  snapshot: ArmorySnapshot | null,
  meta: ArmoryLedgerMeta | null,
): ArmoryReconciliationReport {
  const fullHistoryComplete = Boolean(meta?.fullHistoryComplete);

  const liveByKey = new Map<string, LiveStockEntry>();
  if (snapshot) {
    for (const liveItem of snapshot.items) {
      const itemKey = normalizeArmoryItemKey(liveItem.name);
      if (!itemKey) continue;

      const available = toSafeNonNegative(liveItem.available);
      const loaned = toSafeNonNegative(liveItem.loaned);
      const existing = liveByKey.get(itemKey);
      if (!existing) {
        liveByKey.set(itemKey, {
          itemName: liveItem.name.trim(),
          category: liveItem.category,
          available,
          loaned,
        });
      } else {
        existing.available += available;
        existing.loaned += loaned;
      }
    }
  }

  const movementByKey = new Map<string, ItemMovementAccumulator>();
  const otherEvents: ArmoryLedgerEvent[] = [];

  const recordItemMovement = (
    action: Exclude<ArmoryLedgerAction, 'other'>,
    rawItemKey: string | null,
    rawItemName: string | null,
    rawQty: number,
  ) => {
    if (rawItemKey === null) return;
    const itemKey = normalizeArmoryItemKey(rawItemKey);
    if (!itemKey) return;
    const qty = toSafeNonNegative(rawQty);
    if (qty <= 0) return;

    let acc = movementByKey.get(itemKey);
    if (!acc) {
      const displayName = rawItemName?.trim() || rawItemKey.trim();
      acc = {
        itemName: displayName,
        deposited: 0,
        used: 0,
        retrieved: 0,
        given: 0,
        loaned: 0,
        returned: 0,
      };
      movementByKey.set(itemKey, acc);
    } else if (!acc.itemName && rawItemName?.trim()) {
      acc.itemName = rawItemName.trim();
    }

    switch (action) {
      case 'deposited':
        acc.deposited += qty;
        break;
      case 'used':
        acc.used += qty;
        break;
      case 'retrieved':
        acc.retrieved += qty;
        break;
      case 'given':
        acc.given += qty;
        break;
      case 'loaned':
        acc.loaned += qty;
        break;
      case 'returned':
        acc.returned += qty;
        break;
    }
  };

  for (const rawEvent of events) {
    const event = upgradeParsedArmoryEvent(rawEvent);
    if (event.action === 'other') {
      otherEvents.push(event);
      continue;
    }

    recordItemMovement(event.action, event.itemKey, event.itemName, event.quantity);

    if (event.secondaryMovements) {
      for (const secondary of event.secondaryMovements) {
        recordItemMovement(
          secondary.action,
          secondary.itemKey,
          secondary.itemName,
          secondary.quantity,
        );
      }
    }
  }

  const allItemKeys = new Set<string>([...movementByKey.keys(), ...liveByKey.keys()]);
  const items: ArmoryReconciliationRow[] = [];

  let totalDeposited = 0;
  let totalUsed = 0;
  let totalRetrievedOrGiven = 0;
  let totalLoanedActions = 0;
  let totalReturnedActions = 0;

  for (const itemKey of allItemKeys) {
    const live = liveByKey.get(itemKey);
    const acc = movementByKey.get(itemKey);

    const itemName = live?.itemName ?? acc?.itemName ?? itemKey;
    const category: ArmoryCategory | 'other' = live?.category ?? 'other';

    const deposited = acc?.deposited ?? 0;
    const used = acc?.used ?? 0;
    const retrieved = acc?.retrieved ?? 0;
    const given = acc?.given ?? 0;
    const retrievedOrGiven = retrieved + given;
    const loaned = acc?.loaned ?? 0;
    const returned = acc?.returned ?? 0;

    let currentAvailable: number | null = null;
    let currentLoaned: number | null = null;
    let currentStock: number | null = null;
    let impliedStartingStock: number | null = null;

    if (snapshot !== null) {
      currentAvailable = live?.available ?? 0;
      currentLoaned = live?.loaned ?? 0;
      currentStock = currentAvailable + currentLoaned;
    }

    // Weapons & armor stay faction-owned while loaned. Temporary items (grenades,
    // flashbangs, smoke, pepper spray, etc.) are loaned via Torn's loan log but
    // permanently consumed when thrown in combat with no "used" or "returned" log.
    const consumedTemporary =
      category === 'temporary' && currentLoaned !== null
        ? Math.max(0, loaned - returned - currentLoaned)
        : 0;

    const netLoggedChange = deposited - used - retrievedOrGiven - consumedTemporary;

    if (currentStock !== null) {
      impliedStartingStock = currentStock - netLoggedChange;
    }

    const status = classifyReconciliationStatus(fullHistoryComplete, impliedStartingStock);

    items.push({
      itemKey,
      itemName,
      category,
      deposited,
      used,
      retrieved,
      given,
      retrievedOrGiven,
      loaned,
      returned,
      consumedTemporary,
      netLoggedChange,
      currentAvailable,
      currentLoaned,
      currentStock,
      impliedStartingStock,
      status,
    });

    totalDeposited += deposited;
    totalUsed += used;
    totalRetrievedOrGiven += retrievedOrGiven;
    totalLoanedActions += loaned;
    totalReturnedActions += returned;
  }

  items.sort((a, b) => {
    const aVolume = a.deposited + a.used + a.retrievedOrGiven + a.loaned + a.returned;
    const bVolume = b.deposited + b.used + b.retrievedOrGiven + b.loaned + b.returned;
    if (bVolume !== aVolume) return bVolume - aVolume;

    const aStock = a.currentStock ?? 0;
    const bStock = b.currentStock ?? 0;
    if (bStock !== aStock) return bStock - aStock;

    const nameDiff = compareStringsAsc(a.itemName, b.itemName);
    if (nameDiff !== 0) return nameDiff;

    return compareStringsAsc(a.itemKey, b.itemKey);
  });

  otherEvents.sort((a, b) => {
    if (b.timestamp !== a.timestamp) return b.timestamp - a.timestamp;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  return {
    items,
    otherEvents,
    summary: {
      trackedItems: items.length,
      totalDeposited,
      totalUsed,
      totalRetrievedOrGiven,
      totalLoanedActions,
      totalReturnedActions,
      unclassifiedCount: otherEvents.length,
      fullHistoryComplete,
      oldestSyncedTs: meta?.oldestSyncedTs ?? null,
      newestSyncedTs: meta?.newestSyncedTs ?? null,
    },
  };
}

export function buildMemberResourceSummary(
  events: readonly ArmoryLedgerEvent[],
  options?: MemberResourceSummaryOptions,
): ArmoryMemberMovementRow[] {
  const normalizedFilter = options?.itemKey ? normalizeArmoryItemKey(options.itemKey) : '';
  const itemFilter = normalizedFilter && normalizedFilter !== 'all' ? normalizedFilter : null;

  const fromTs =
    typeof options?.fromTs === 'number' && Number.isFinite(options.fromTs)
      ? options.fromTs
      : null;
  const toTs =
    typeof options?.toTs === 'number' && Number.isFinite(options.toTs) ? options.toTs : null;

  const byMember = new Map<string, MemberMovementAccumulator>();

  const recordMemberMovement = (
    event: ArmoryLedgerEvent,
    action: Exclude<ArmoryLedgerAction, 'other'>,
    rawItemKey: string | null,
    rawQty: number,
  ) => {
    if (itemFilter !== null) {
      const eventItemKey =
        rawItemKey !== null ? normalizeArmoryItemKey(rawItemKey) : '';
      if (eventItemKey !== itemFilter) {
        return;
      }
    }

    const qty = toSafeNonNegative(rawQty);
    if (qty <= 0) {
      return;
    }

    const hasMemberId =
      typeof event.attributedMemberId === 'number' &&
      Number.isFinite(event.attributedMemberId);
    const trimmedName = (event.attributedMemberName ?? '').trim();
    const groupKey = hasMemberId
      ? `id:${event.attributedMemberId}`
      : `name:${trimmedName.toLowerCase()}`;

    let acc = byMember.get(groupKey);
    if (!acc) {
      acc = {
        memberId: hasMemberId ? (event.attributedMemberId as number) : null,
        memberName: trimmedName,
        latestNameTs: trimmedName ? event.timestamp : -1,
        used: 0,
        retrievedOrGiven: 0,
        deposited: 0,
        loaned: 0,
        returned: 0,
      };
      byMember.set(groupKey, acc);
    } else if (
      trimmedName &&
      (!acc.memberName || (hasMemberId && event.timestamp > acc.latestNameTs))
    ) {
      acc.memberName = trimmedName;
      acc.latestNameTs = event.timestamp;
    }

    switch (action) {
      case 'used':
        acc.used += qty;
        break;
      case 'retrieved':
      case 'given':
        acc.retrievedOrGiven += qty;
        break;
      case 'deposited':
        acc.deposited += qty;
        break;
      case 'loaned':
        acc.loaned += qty;
        break;
      case 'returned':
        acc.returned += qty;
        break;
    }
  };

  for (const rawEvent of events) {
    const event = upgradeParsedArmoryEvent(rawEvent);
    if (event.action === 'other') {
      continue;
    }

    if (fromTs !== null && event.timestamp < fromTs) {
      continue;
    }
    if (toTs !== null && event.timestamp > toTs) {
      continue;
    }

    recordMemberMovement(event, event.action, event.itemKey, event.quantity);

    if (event.secondaryMovements) {
      for (const secondary of event.secondaryMovements) {
        recordMemberMovement(
          event,
          secondary.action,
          secondary.itemKey,
          secondary.quantity,
        );
      }
    }
  }

  const rows: ArmoryMemberMovementRow[] = [];
  for (const acc of byMember.values()) {
    const memberName =
      acc.memberName ||
      (acc.memberId !== null ? `Player [${acc.memberId}]` : 'Unknown member');
    rows.push({
      memberId: acc.memberId,
      memberName,
      used: acc.used,
      retrievedOrGiven: acc.retrievedOrGiven,
      deposited: acc.deposited,
      loaned: acc.loaned,
      returned: acc.returned,
      netTaken: acc.used + acc.retrievedOrGiven - acc.deposited,
    });
  }

  rows.sort((a, b) => {
    const aTaken = a.used + a.retrievedOrGiven;
    const bTaken = b.used + b.retrievedOrGiven;
    if (bTaken !== aTaken) return bTaken - aTaken;

    if (b.deposited !== a.deposited) return b.deposited - a.deposited;

    const nameDiff = compareStringsAsc(a.memberName, b.memberName);
    if (nameDiff !== 0) return nameDiff;

    const aId = a.memberId ?? Number.MAX_SAFE_INTEGER;
    const bId = b.memberId ?? Number.MAX_SAFE_INTEGER;
    return aId - bId;
  });

  return rows;
}
