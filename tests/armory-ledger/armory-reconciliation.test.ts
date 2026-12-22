import test from 'node:test';
import assert from 'node:assert/strict';
import type { ArmoryItem, ArmorySnapshot } from '../../src/lib/armory';
import {
  parseArmoryNewsEntry,
  type ArmoryLedgerEvent,
} from '../../src/lib/armory-news-parser';
import type { ArmoryLedgerMeta } from '../../src/lib/local-db';
import {
  buildArmoryReconciliation,
  buildMemberResourceSummary,
} from '../../src/lib/armory-reconciliation';

function makeEvent(
  overrides: Partial<ArmoryLedgerEvent> & {
    id: string;
    timestamp: number;
    action: ArmoryLedgerEvent['action'];
  },
): ArmoryLedgerEvent {
  return {
    actorId: 100,
    actorName: 'Actor',
    targetId: null,
    targetName: null,
    attributedMemberId: 100,
    attributedMemberName: 'Actor',
    itemName: 'Xanax',
    itemKey: 'xanax',
    quantity: 1,
    rawText: '',
    ...overrides,
  };
}

function makeArmoryItem(
  overrides: Partial<ArmoryItem> & {
    id: number;
    name: string;
    category: ArmoryItem['category'];
  },
): ArmoryItem {
  const available = overrides.available ?? 0;
  const loaned = overrides.loaned ?? 0;
  return {
    itemType: null,
    quantity: available + loaned,
    available,
    loaned,
    loanedTo: [],
    unitValue: null,
    totalValue: null,
    ...overrides,
  };
}

function makeSnapshot(items: ArmoryItem[]): ArmorySnapshot {
  let totalItems = 0;
  let totalAvailable = 0;
  let totalLoaned = 0;
  for (const item of items) {
    totalItems += item.quantity;
    totalAvailable += item.available;
    totalLoaned += item.loaned;
  }
  return {
    factionId: 9999,
    factionName: 'Test Faction',
    fetchedAt: '2026-12-22T12:00:00.000Z',
    items,
    totalArmoryWorth: 0,
    factionBalance: 0,
    factionPoints: 0,
    totalMemberBalances: 0,
    totalMemberPoints: 0,
    memberBalances: [],
    totalItems,
    uniqueItems: items.length,
    totalAvailable,
    totalLoaned,
    unpricedItemCount: items.length,
    balanceAvailable: false,
    marketPricesAvailable: false,
    warnings: [],
  };
}

function makeMeta(overrides: Partial<ArmoryLedgerMeta> = {}): ArmoryLedgerMeta {
  return {
    factionId: 9999,
    oldestSyncedTs: 1_700_000_000,
    newestSyncedTs: 1_735_000_000,
    fullHistoryComplete: true,
    coveredRanges: [{ from: 1_700_000_000, to: 1_735_000_000 }],
    totalEvents: 0,
    updatedAt: 1_735_000_100,
    ...overrides,
  };
}

test('reconciles consumables with live stock, canonical name, category, and implied starting stock', () => {
  const events: ArmoryLedgerEvent[] = [
    makeEvent({
      id: 'e1',
      timestamp: 1_735_000_010,
      action: 'deposited',
      itemName: 'xanax',
      itemKey: 'xanax',
      quantity: 100,
    }),
    makeEvent({
      id: 'e2',
      timestamp: 1_735_000_020,
      action: 'used',
      itemName: 'XANAX',
      itemKey: 'xanax',
      quantity: 35,
    }),
    makeEvent({
      id: 'e3',
      timestamp: 1_735_000_030,
      action: 'retrieved',
      itemName: 'Xanax',
      itemKey: 'xanax',
      quantity: 5,
    }),
    makeEvent({
      id: 'e4',
      timestamp: 1_735_000_040,
      action: 'given',
      actorId: 200,
      actorName: 'Officer',
      targetId: 305,
      targetName: 'Recipient',
      attributedMemberId: 305,
      attributedMemberName: 'Recipient',
      itemName: 'Xanax',
      itemKey: 'xanax',
      quantity: 10,
    }),
  ];

  const snapshot = makeSnapshot([
    makeArmoryItem({
      id: 206,
      name: 'Xanax',
      category: 'drugs',
      available: 80,
      loaned: 0,
    }),
  ]);
  const meta = makeMeta({ fullHistoryComplete: true, totalEvents: events.length });

  const report = buildArmoryReconciliation(events, snapshot, meta);

  assert.equal(report.items.length, 1);
  assert.deepEqual(report.items[0], {
    itemKey: 'xanax',
    itemName: 'Xanax',
    category: 'drugs',
    deposited: 100,
    used: 35,
    retrieved: 5,
    given: 10,
    retrievedOrGiven: 15,
    loaned: 0,
    returned: 0,
    consumedTemporary: 0,
    netLoggedChange: 50,
    currentAvailable: 80,
    currentLoaned: 0,
    currentStock: 80,
    impliedStartingStock: 30,
    status: 'reconciled',
  });

  assert.deepEqual(report.summary, {
    trackedItems: 1,
    totalDeposited: 100,
    totalUsed: 35,
    totalRetrievedOrGiven: 15,
    totalLoanedActions: 0,
    totalReturnedActions: 0,
    unclassifiedCount: 0,
    fullHistoryComplete: true,
    oldestSyncedTs: 1_700_000_000,
    newestSyncedTs: 1_735_000_000,
  });
});

test('keeps gear loan and return actions neutral in netLoggedChange and reconciles owned stock', () => {
  const events: ArmoryLedgerEvent[] = [
    makeEvent({
      id: 'g1',
      timestamp: 1_735_000_010,
      action: 'deposited',
      itemName: 'Armalite M-15A4',
      itemKey: 'armalite m-15a4',
      quantity: 2,
    }),
    makeEvent({
      id: 'g2',
      timestamp: 1_735_000_020,
      action: 'loaned',
      itemName: 'Armalite M-15A4',
      itemKey: 'armalite m-15a4',
      quantity: 3,
    }),
    makeEvent({
      id: 'g3',
      timestamp: 1_735_000_030,
      action: 'returned',
      itemName: 'Armalite M-15A4',
      itemKey: 'armalite m-15a4',
      quantity: 2,
    }),
  ];

  const snapshot = makeSnapshot([
    makeArmoryItem({
      id: 399,
      name: 'Armalite M-15A4',
      category: 'weapons',
      available: 1,
      loaned: 1,
    }),
  ]);

  const report = buildArmoryReconciliation(
    events,
    snapshot,
    makeMeta({ fullHistoryComplete: true }),
  );

  assert.equal(report.items.length, 1);
  assert.deepEqual(report.items[0], {
    itemKey: 'armalite m-15a4',
    itemName: 'Armalite M-15A4',
    category: 'weapons',
    deposited: 2,
    used: 0,
    retrieved: 0,
    given: 0,
    retrievedOrGiven: 0,
    loaned: 3,
    returned: 2,
    consumedTemporary: 0,
    netLoggedChange: 2,
    currentAvailable: 1,
    currentLoaned: 1,
    currentStock: 2,
    impliedStartingStock: 0,
    status: 'reconciled',
  });
  assert.equal(report.summary.totalLoanedActions, 3);
  assert.equal(report.summary.totalReturnedActions, 2);
});

test('classifies partial-history, needs-review, reconciled, and null snapshot states accurately', () => {
  const events: ArmoryLedgerEvent[] = [
    makeEvent({
      id: 'd1',
      timestamp: 1_735_000_010,
      action: 'deposited',
      itemName: 'First Aid Kit',
      itemKey: 'first aid kit',
      quantity: 50,
    }),
    makeEvent({
      id: 'd2',
      timestamp: 1_735_000_020,
      action: 'used',
      itemName: 'First Aid Kit',
      itemKey: 'first aid kit',
      quantity: 10,
    }),
  ];

  // netLoggedChange = +40, live currentStock = 25 => impliedStartingStock = -15
  const snapshot = makeSnapshot([
    makeArmoryItem({
      id: 67,
      name: 'First Aid Kit',
      category: 'medical',
      available: 25,
      loaned: 0,
    }),
  ]);

  // 1. Incomplete history always reports 'partial-history' even if impliedStartingStock < 0
  const partialReport = buildArmoryReconciliation(
    events,
    snapshot,
    makeMeta({ fullHistoryComplete: false }),
  );
  assert.equal(partialReport.items[0].impliedStartingStock, -15);
  assert.equal(partialReport.items[0].status, 'partial-history');
  assert.equal(partialReport.summary.fullHistoryComplete, false);

  // 2. Null meta also reports 'partial-history' with null sync timestamps
  const nullMetaReport = buildArmoryReconciliation(events, snapshot, null);
  assert.equal(nullMetaReport.items[0].status, 'partial-history');
  assert.equal(nullMetaReport.summary.fullHistoryComplete, false);
  assert.equal(nullMetaReport.summary.oldestSyncedTs, null);
  assert.equal(nullMetaReport.summary.newestSyncedTs, null);

  // 3. Complete history with negative impliedStartingStock reports 'needs-review'
  const needsReviewReport = buildArmoryReconciliation(
    events,
    snapshot,
    makeMeta({ fullHistoryComplete: true }),
  );
  assert.equal(needsReviewReport.items[0].impliedStartingStock, -15);
  assert.equal(needsReviewReport.items[0].status, 'needs-review');

  // 4. Null snapshot leaves live/implied fields null and uses 'other' category
  const noSnapshotComplete = buildArmoryReconciliation(
    events,
    null,
    makeMeta({ fullHistoryComplete: true }),
  );
  assert.equal(noSnapshotComplete.items[0].category, 'other');
  assert.equal(noSnapshotComplete.items[0].currentAvailable, null);
  assert.equal(noSnapshotComplete.items[0].currentLoaned, null);
  assert.equal(noSnapshotComplete.items[0].currentStock, null);
  assert.equal(noSnapshotComplete.items[0].impliedStartingStock, null);
  assert.equal(noSnapshotComplete.items[0].status, 'reconciled');
});

test('includes live-only items with zero logged events and sorts by volume, stock, then itemName', () => {
  const events: ArmoryLedgerEvent[] = [
    makeEvent({
      id: 'm1',
      timestamp: 1_735_000_010,
      action: 'used',
      itemName: 'Morphine',
      itemKey: 'morphine',
      quantity: 4,
    }),
    // Event-only item not present in live snapshot (depleted / sold)
    makeEvent({
      id: 'm2',
      timestamp: 1_735_000_020,
      action: 'retrieved',
      itemName: 'Smoke Grenade',
      itemKey: 'smoke grenade',
      quantity: 4,
    }),
  ];

  const snapshot = makeSnapshot([
    makeArmoryItem({ id: 66, name: 'Morphine', category: 'medical', available: 10, loaned: 0 }),
    makeArmoryItem({ id: 330, name: 'Boxing Gloves', category: 'boosters', available: 5, loaned: 0 }),
    makeArmoryItem({ id: 258, name: 'Flash Grenade', category: 'temporary', available: 12, loaned: 0 }),
    makeArmoryItem({ id: 226, name: 'Armor Vest', category: 'armor', available: 5, loaned: 0 }),
  ]);

  const report = buildArmoryReconciliation(
    events,
    snapshot,
    makeMeta({ fullHistoryComplete: true }),
  );

  // Morphine (vol 4, stock 10) > Smoke Grenade (vol 4, stock 0) > Flash Grenade (vol 0, stock 12)
  // > Armor Vest (vol 0, stock 5, 'A') > Boxing Gloves (vol 0, stock 5, 'B')
  assert.deepEqual(
    report.items.map((row) => row.itemName),
    ['Morphine', 'Smoke Grenade', 'Flash Grenade', 'Armor Vest', 'Boxing Gloves'],
  );

  const flash = report.items.find((row) => row.itemName === 'Flash Grenade')!;
  assert.equal(flash.netLoggedChange, 0);
  assert.equal(flash.currentStock, 12);
  assert.equal(flash.impliedStartingStock, 12);
  assert.equal(flash.status, 'reconciled');

  const smoke = report.items.find((row) => row.itemName === 'Smoke Grenade')!;
  assert.equal(smoke.category, 'other');
  assert.equal(smoke.currentAvailable, 0);
  assert.equal(smoke.currentLoaned, 0);
  assert.equal(smoke.currentStock, 0);
  assert.equal(smoke.netLoggedChange, -4);
  assert.equal(smoke.impliedStartingStock, 4);
  assert.equal(smoke.status, 'reconciled');
});

test('collects otherEvents newest-first with id tiebreak without inflating item totals or mutating input', () => {
  const otherOld = makeEvent({
    id: 'o3',
    timestamp: 1_735_000_010,
    action: 'other',
    itemName: null,
    itemKey: null,
    quantity: 0,
    rawText: 'Alpha filled one of the faction Empty Blood Bag items',
  });
  const otherTieB = makeEvent({
    id: 'o2',
    timestamp: 1_735_000_050,
    action: 'other',
    itemName: null,
    itemKey: null,
    quantity: 0,
    rawText: 'Bravo upgraded armory',
  });
  const otherTieA = makeEvent({
    id: 'o1',
    timestamp: 1_735_000_050,
    action: 'other',
    itemName: null,
    itemKey: null,
    quantity: 0,
    rawText: 'Charlie filled a blood bag',
  });
  const validUse = makeEvent({
    id: 'u1',
    timestamp: 1_735_000_030,
    action: 'used',
    itemName: 'Xanax',
    itemKey: 'xanax',
    quantity: 2,
  });
  const nullKeyEvent = makeEvent({
    id: 'bad1',
    timestamp: 1_735_000_040,
    action: 'used',
    itemName: null,
    itemKey: null,
    quantity: 5,
  });

  const input = [otherOld, otherTieB, validUse, otherTieA, nullKeyEvent];
  const originalOrder = input.map((e) => e.id);

  const report = buildArmoryReconciliation(
    input,
    null,
    makeMeta({ fullHistoryComplete: true }),
  );

  // Input array must not be mutated
  assert.deepEqual(
    input.map((e) => e.id),
    originalOrder,
  );

  // Only Xanax tracked; other and null-key events excluded from items
  assert.equal(report.items.length, 1);
  assert.equal(report.items[0].itemKey, 'xanax');
  assert.equal(report.items[0].used, 2);
  assert.equal(report.summary.trackedItems, 1);
  assert.equal(report.summary.totalUsed, 2);
  assert.equal(report.summary.unclassifiedCount, 3);

  // otherEvents sorted timestamp desc, then id asc
  assert.deepEqual(
    report.otherEvents.map((e) => e.id),
    ['o1', 'o2', 'o3'],
  );
});

test('buildMemberResourceSummary filters by itemKey and date bounds, attributes given to recipient, and groups null IDs by lowercase name', () => {
  const givenParsed = parseArmoryNewsEntry({
    id: 'p1',
    timestamp: 1_735_000_200,
    text: `<a href="https://www.torn.com/profiles.php?XID=200">Officer</a> gave 4x Xanax to <a href="https://www.torn.com/profiles.php?XID=305">Recipient</a> from the faction armory`,
  });

  const events: ArmoryLedgerEvent[] = [
    // Before window
    makeEvent({
      id: 'early',
      timestamp: 1_735_000_050,
      action: 'used',
      attributedMemberId: 101,
      attributedMemberName: 'Alpha',
      itemName: 'Xanax',
      itemKey: 'xanax',
      quantity: 10,
    }),
    // Inside window
    makeEvent({
      id: 'a1',
      timestamp: 1_735_000_100,
      action: 'used',
      attributedMemberId: 101,
      attributedMemberName: 'Alpha',
      itemName: 'Xanax',
      itemKey: 'xanax',
      quantity: 3,
    }),
    makeEvent({
      id: 'a2',
      timestamp: 1_735_000_150,
      action: 'deposited',
      attributedMemberId: 101,
      attributedMemberName: 'Alpha',
      itemName: 'Xanax',
      itemKey: 'xanax',
      quantity: 1,
    }),
    givenParsed, // timestamp 1_735_000_200 -> attributed to Recipient (305), NOT Officer (200)
    makeEvent({
      id: 'b1',
      timestamp: 1_735_000_250,
      action: 'deposited',
      attributedMemberId: 200,
      attributedMemberName: 'Officer',
      itemName: 'Xanax',
      itemKey: 'xanax',
      quantity: 20,
    }),
    // Different item
    makeEvent({
      id: 'med1',
      timestamp: 1_735_000_260,
      action: 'loaned',
      attributedMemberId: 200,
      attributedMemberName: 'Officer',
      itemName: 'Armalite M-15A4',
      itemKey: 'armalite m-15a4',
      quantity: 1,
    }),
    // Null attributedMemberId entries with different casing -> grouped together
    makeEvent({
      id: 'anon1',
      timestamp: 1_735_000_270,
      action: 'used',
      actorId: null,
      actorName: 'Shadow',
      attributedMemberId: null,
      attributedMemberName: 'Shadow',
      itemName: 'Xanax',
      itemKey: 'xanax',
      quantity: 2,
    }),
    makeEvent({
      id: 'anon2',
      timestamp: 1_735_000_280,
      action: 'retrieved',
      actorId: null,
      actorName: 'shadow',
      attributedMemberId: null,
      attributedMemberName: 'shadow',
      itemName: 'Xanax',
      itemKey: 'xanax',
      quantity: 1,
    }),
    // Unclassified event (must be excluded)
    makeEvent({
      id: 'oth1',
      timestamp: 1_735_000_290,
      action: 'other',
      attributedMemberId: 101,
      attributedMemberName: 'Alpha',
      itemName: null,
      itemKey: null,
      quantity: 0,
      rawText: 'Alpha filled one of the faction Empty Blood Bag items',
    }),
    // After window
    makeEvent({
      id: 'late',
      timestamp: 1_735_000_500,
      action: 'used',
      attributedMemberId: 305,
      attributedMemberName: 'Recipient',
      itemName: 'Xanax',
      itemKey: 'xanax',
      quantity: 7,
    }),
  ];

  // Filtered to Xanax within [1_735_000_100, 1_735_000_300]
  const xanaxRows = buildMemberResourceSummary(events, {
    itemKey: '  Xanax  ',
    fromTs: 1_735_000_100,
    toTs: 1_735_000_300,
  });

  // Sort order: (used + retrievedOrGiven) desc -> deposited desc -> memberName asc
  // Recipient: 4 (0 used + 4 given), deposited 0
  // Alpha: 3 (3 used + 0), deposited 1
  // Shadow: 3 (2 used + 1 retrieved), deposited 0
  // Officer: 0 (0 used + 0), deposited 20 (netTaken = -20)
  assert.deepEqual(xanaxRows, [
    {
      memberId: 305,
      memberName: 'Recipient',
      used: 0,
      retrievedOrGiven: 4,
      deposited: 0,
      loaned: 0,
      returned: 0,
      netTaken: 4,
    },
    {
      memberId: 101,
      memberName: 'Alpha',
      used: 3,
      retrievedOrGiven: 0,
      deposited: 1,
      loaned: 0,
      returned: 0,
      netTaken: 2,
    },
    {
      memberId: null,
      memberName: 'Shadow',
      used: 2,
      retrievedOrGiven: 1,
      deposited: 0,
      loaned: 0,
      returned: 0,
      netTaken: 3,
    },
    {
      memberId: 200,
      memberName: 'Officer',
      used: 0,
      retrievedOrGiven: 0,
      deposited: 20,
      loaned: 0,
      returned: 0,
      netTaken: -20,
    },
  ]);

  // 'all' itemKey includes gear loan for Officer as well
  const allRows = buildMemberResourceSummary(events, {
    itemKey: 'all',
    fromTs: 1_735_000_100,
    toTs: 1_735_000_300,
  });
  const officerAll = allRows.find((row) => row.memberId === 200)!;
  assert.equal(officerAll.loaned, 1);
  assert.equal(officerAll.deposited, 20);
  assert.equal(officerAll.netTaken, -20);
});

test('handles empty inputs, returned member counts, and member name tie-breaking cleanly', () => {
  const emptyReport = buildArmoryReconciliation([], null, null);
  assert.deepEqual(emptyReport, {
    items: [],
    otherEvents: [],
    summary: {
      trackedItems: 0,
      totalDeposited: 0,
      totalUsed: 0,
      totalRetrievedOrGiven: 0,
      totalLoanedActions: 0,
      totalReturnedActions: 0,
      unclassifiedCount: 0,
      fullHistoryComplete: false,
      oldestSyncedTs: null,
      newestSyncedTs: null,
    },
  });
  assert.deepEqual(buildMemberResourceSummary([]), []);

  const rows = buildMemberResourceSummary([
    makeEvent({
      id: 'r1',
      timestamp: 100,
      action: 'returned',
      attributedMemberId: 502,
      attributedMemberName: 'Zed',
      itemName: 'Armalite M-15A4',
      itemKey: 'armalite m-15a4',
      quantity: 2,
    }),
    makeEvent({
      id: 'r2',
      timestamp: 110,
      action: 'loaned',
      attributedMemberId: 501,
      attributedMemberName: 'Amy',
      itemName: 'Armalite M-15A4',
      itemKey: 'armalite m-15a4',
      quantity: 1,
    }),
    makeEvent({
      id: 'r3',
      timestamp: 120,
      action: 'used',
      attributedMemberId: 503,
      attributedMemberName: '',
      itemName: 'Xanax',
      itemKey: 'xanax',
      quantity: 1,
    }),
  ]);

  assert.deepEqual(rows, [
    {
      memberId: 503,
      memberName: 'Player [503]',
      used: 1,
      retrievedOrGiven: 0,
      deposited: 0,
      loaned: 0,
      returned: 0,
      netTaken: 1,
    },
    {
      memberId: 501,
      memberName: 'Amy',
      used: 0,
      retrievedOrGiven: 0,
      deposited: 0,
      loaned: 1,
      returned: 0,
      netTaken: 0,
    },
    {
      memberId: 502,
      memberName: 'Zed',
      used: 0,
      retrievedOrGiven: 0,
      deposited: 0,
      loaned: 0,
      returned: 2,
      netTaken: 0,
    },
  ]);
});

test('reconciles two-item conversions (filled blood bags & opened boxes) and upgrades previously saved other events', () => {
  const events: ArmoryLedgerEvent[] = [
    // Stored as legacy 'other' before parser upgrade — should auto-upgrade via rawText
    makeEvent({
      id: 'legacy-fill-1',
      timestamp: 1000,
      action: 'other',
      actorId: 101,
      actorName: 'Gazmonkey',
      attributedMemberId: 101,
      attributedMemberName: 'Gazmonkey',
      itemName: null,
      itemKey: null,
      quantity: 0,
      rawText: "Gazmonkey filled one of the faction's Empty Blood Bags to create a Blood Bag : A+",
    }),
    makeEvent({
      id: 'legacy-box-1',
      timestamp: 1001,
      action: 'other',
      actorId: 102,
      actorName: 'Kazzak',
      attributedMemberId: 102,
      attributedMemberName: 'Kazzak',
      itemName: null,
      itemKey: null,
      quantity: 0,
      rawText: 'Kazzak opened a Box of Medical Supplies and gained 50x Small First Aid Kit which has been placed in the armory',
    }),
    makeEvent({
      id: 'legacy-oc-1',
      timestamp: 1002,
      action: 'other',
      actorId: 103,
      actorName: 'That_bitch',
      targetId: 104,
      targetName: 'Troybird420',
      attributedMemberId: 103,
      attributedMemberName: 'That_bitch',
      itemName: null,
      itemKey: null,
      quantity: 0,
      rawText: "That_bitch gave Troybird420 nothing as their 18.75% cut for their role as Car Thief in the faction's Best of the Lot scenario [view]",
    }),
  ];

  const report = buildArmoryReconciliation(events, null, makeMeta({ fullHistoryComplete: true }));
  assert.equal(report.otherEvents.length, 0);
  assert.equal(report.summary.unclassifiedCount, 0);

  const byKey = new Map(report.items.map((r) => [r.itemKey, r]));
  assert.equal(byKey.get('empty blood bag')?.used, 1);
  assert.equal(byKey.get('empty blood bag')?.netLoggedChange, -1);
  assert.equal(byKey.get('blood bag : a+')?.deposited, 1);
  assert.equal(byKey.get('blood bag : a+')?.netLoggedChange, 1);
  assert.equal(byKey.get('box of medical supplies')?.used, 1);
  assert.equal(byKey.get('box of medical supplies')?.netLoggedChange, -1);
  assert.equal(byKey.get('small first aid kit')?.deposited, 50);
  assert.equal(byKey.get('small first aid kit')?.netLoggedChange, 50);

  const sfakMembers = buildMemberResourceSummary(events, { itemKey: 'Small First Aid Kit' });
  assert.equal(sfakMembers.length, 1);
  assert.equal(sfakMembers[0].memberName, 'Kazzak');
  assert.equal(sfakMembers[0].deposited, 50);

  const bloodBagMembers = buildMemberResourceSummary(events, { itemKey: 'Blood Bag : A+' });
  assert.equal(bloodBagMembers.length, 1);
  assert.equal(bloodBagMembers[0].memberName, 'Gazmonkey');
  assert.equal(bloodBagMembers[0].deposited, 1);
});

test('repairs legacy "themselves" self-given events and uses latest username for renamed members', () => {
  const rows = buildMemberResourceSummary([
    makeEvent({
      id: 'self-1',
      timestamp: 1000,
      action: 'given',
      actorId: 2166829,
      actorName: 'CrazyPanda2502',
      targetId: null,
      targetName: 'themselves',
      attributedMemberId: null,
      attributedMemberName: 'themselves',
      itemName: 'Melee Cache',
      itemKey: 'melee cache',
      quantity: 1,
      rawText: 'CrazyPanda2502 gave 1x Melee Cache to themselves from the faction armory',
    }),
    makeEvent({
      id: 'self-2',
      timestamp: 2000,
      action: 'given',
      actorId: 2166829,
      actorName: 'CrazyPanda',
      targetId: null,
      targetName: 'themselves',
      attributedMemberId: null,
      attributedMemberName: 'themselves',
      itemName: 'Melee Cache',
      itemKey: 'melee cache',
      quantity: 2,
      rawText: 'CrazyPanda gave 2x Melee Cache to themselves from the faction armory',
    }),
  ]);

  assert.equal(rows.length, 1);
  assert.equal(rows[0].memberId, 2166829);
  assert.equal(rows[0].memberName, 'CrazyPanda');
  assert.equal(rows[0].retrievedOrGiven, 3);
});

test('reconciles loaned temporary items consumed in combat without a used or returned log', () => {
  const events: ArmoryLedgerEvent[] = [
    makeEvent({
      id: 'fg-dep',
      timestamp: 1000,
      action: 'deposited',
      itemName: 'Flash Grenade',
      itemKey: 'flash grenade',
      quantity: 27,
    }),
    makeEvent({
      id: 'fg-loan-1',
      timestamp: 1100,
      action: 'loaned',
      itemName: 'Flash Grenade',
      itemKey: 'flash grenade',
      quantity: 1,
    }),
    makeEvent({
      id: 'fg-loan-2',
      timestamp: 1200,
      action: 'loaned',
      itemName: 'Flash Grenade',
      itemKey: 'flash grenade',
      quantity: 5,
    }),
  ];

  // Case 1: All 6 loaned Flash Grenades thrown in combat (21 avail / 0 loaned)
  const snapshotAllThrown = makeSnapshot([
    makeArmoryItem({
      id: 222,
      name: 'Flash Grenade',
      category: 'temporary',
      available: 21,
      loaned: 0,
    }),
  ]);
  const report1 = buildArmoryReconciliation(
    events,
    snapshotAllThrown,
    makeMeta({ fullHistoryComplete: true }),
  );
  const fg1 = report1.items.find((r) => r.itemKey === 'flash grenade')!;
  assert.equal(fg1.deposited, 27);
  assert.equal(fg1.loaned, 6);
  assert.equal(fg1.returned, 0);
  assert.equal(fg1.consumedTemporary, 6);
  assert.equal(fg1.netLoggedChange, 21);
  assert.equal(fg1.impliedStartingStock, 0);
  assert.equal(fg1.status, 'reconciled');

  // Case 2: 4 thrown and 2 still currently loaned (21 avail / 2 loaned = 23 stock)
  const snapshotPartialLoaned = makeSnapshot([
    makeArmoryItem({
      id: 222,
      name: 'Flash Grenade',
      category: 'temporary',
      available: 21,
      loaned: 2,
    }),
  ]);
  const report2 = buildArmoryReconciliation(
    events,
    snapshotPartialLoaned,
    makeMeta({ fullHistoryComplete: true }),
  );
  const fg2 = report2.items.find((r) => r.itemKey === 'flash grenade')!;
  assert.equal(fg2.consumedTemporary, 4);
  assert.equal(fg2.netLoggedChange, 23);
  assert.equal(fg2.impliedStartingStock, 0);
  assert.equal(fg2.status, 'reconciled');
});
