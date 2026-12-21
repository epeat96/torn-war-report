import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARMORY_CATEGORIES,
  ArmorySchemaError,
  computeCategorySummaries,
  extractItemMarketValues,
  filterAndSortArmoryItems,
  filterAndSortMemberBalances,
  formatLoanedToList,
  formatTornCurrency,
  getItemLoanStatus,
  normalizeArmoryData,
  normalizeFactionBalance,
} from '../../src/lib/armory';

test('normalizeArmoryData normalizes all 8 armory categories, resolves borrowers, and computes worth & balances', () => {
  const armoryPayload = {
    weapons: [
      {
        ID: 399,
        name: 'Armalite M-15A4',
        type: 'Primary',
        quantity: 4,
        available: 2,
        loaned: 2,
        loaned_to: '101, 102',
      },
      {
        ID: 108,
        name: 'Macana',
        type: 'Melee',
        quantity: 3,
        available: 3,
        loaned: 0,
        loaned_to: null,
      },
    ],
    armor: [
      {
        id: 650,
        name: 'Riot Helmet',
        type: 'Defensive',
        quantity: 2,
        available: 0,
        loaned: 2,
        loaned_to: [101, 101],
      },
    ],
    drugs: [
      { ID: 206, name: 'Xanax', quantity: 250 },
    ],
    boosters: [
      { ID: 533, name: 'Can of Goose Juice', quantity: 100, available: 100, loaned: 0 },
    ],
    medical: [
      { ID: 67, name: 'First Aid Kit', quantity: 500 },
    ],
    temporary: [
      { ID: 229, name: 'Smoke Grenade', quantity: 40, available: 38, loaned: 2, loaned_to: [{ id: 103, name: 'Cipher' }] },
    ],
    caches: [
      { ID: 1118, name: 'Armor Cache', quantity: 2 },
    ],
    cesium: 3,
  };

  const balancePayload = {
    balance: {
      faction: { money: 1_250_000_000, points: 4_500 },
      members: [
        { id: 101, username: 'Vesper', money: 50_000_000, points: 200 },
        { id: 102, username: 'Marlowe', money: -5_000_000, points: 0 },
      ],
    },
  };

  const marketValues = new Map<number, number>([
    [399, 25_000_000],
    [108, 1_500_000],
    [650, 8_000_000],
    [206, 830_000],
    [533, 500_000],
    [67, 15_000],
    [229, 45_000],
    [1118, 120_000_000],
    // Intentionally leave Cesium (817) unpriced to verify unpriced handling
  ]);

  const snapshot = normalizeArmoryData({
    armoryPayload,
    balancePayload,
    marketValues,
    factionId: 91000,
    factionName: 'Noir Syndicate',
    fetchedAt: '2026-12-20T12:00:00.000Z',
  });

  assert.equal(snapshot.factionId, 91000);
  assert.equal(snapshot.factionName, 'Noir Syndicate');
  assert.equal(snapshot.uniqueItems, 9);
  assert.equal(snapshot.totalItems, 4 + 3 + 2 + 250 + 100 + 500 + 40 + 2 + 3);
  assert.equal(snapshot.totalLoaned, 2 + 2 + 2);
  assert.equal(snapshot.totalAvailable, snapshot.totalItems - snapshot.totalLoaned);
  assert.equal(snapshot.unpricedItemCount, 1);

  const expectedWorth =
    4 * 25_000_000 +
    3 * 1_500_000 +
    2 * 8_000_000 +
    250 * 830_000 +
    100 * 500_000 +
    500 * 15_000 +
    40 * 45_000 +
    2 * 120_000_000;
  assert.equal(snapshot.totalArmoryWorth, expectedWorth);

  assert.equal(snapshot.balanceAvailable, true);
  assert.equal(snapshot.factionBalance, 1_250_000_000);
  assert.equal(snapshot.factionPoints, 4_500);
  assert.equal(snapshot.totalMemberBalances, 45_000_000);
  assert.equal(snapshot.totalMemberPoints, 200);
  assert.equal(snapshot.memberBalances.length, 2);
  assert.equal(snapshot.memberBalances[0].playerName, 'Vesper');
  assert.equal(snapshot.memberBalances[1].money, -5_000_000);

  // Verify borrower name resolution from balancePayload
  const armalite = snapshot.items.find(i => i.id === 399);
  assert.ok(armalite);
  assert.equal(armalite.category, 'weapons');
  assert.deepEqual(armalite.loanedTo, [
    { playerId: 101, playerName: 'Vesper' },
    { playerId: 102, playerName: 'Marlowe' },
  ]);
  assert.equal(formatLoanedToList(armalite.loanedTo), 'Vesper [101], Marlowe [102]');
  assert.equal(getItemLoanStatus(armalite), 'Partially Loaned');

  // Verify repeated borrower collapsing
  const helmet = snapshot.items.find(i => i.id === 650);
  assert.ok(helmet);
  assert.equal(formatLoanedToList(helmet.loanedTo), 'Vesper [101] (×2)');
  assert.equal(getItemLoanStatus(helmet), 'Loaned');

  // Verify inline borrower object
  const smoke = snapshot.items.find(i => i.id === 229);
  assert.ok(smoke);
  assert.equal(formatLoanedToList(smoke.loanedTo), 'Cipher [103]');

  // Verify numeric cesium conversion
  const cesium = snapshot.items.find(i => i.category === 'cesium');
  assert.ok(cesium);
  assert.equal(cesium.quantity, 3);
  assert.equal(cesium.unitValue, null);
  assert.equal(cesium.totalValue, null);

  // Verify category summaries cover all 8 canonical categories
  const summaries = computeCategorySummaries(snapshot.items);
  assert.equal(summaries.length, ARMORY_CATEGORIES.length);
  const weaponsSummary = summaries.find(s => s.category === 'weapons');
  assert.equal(weaponsSummary?.uniqueItems, 2);
  assert.equal(weaponsSummary?.totalQuantity, 7);
  assert.equal(weaponsSummary?.loaned, 2);
});

test('normalizeArmoryData handles unified v2 inventory array and aggregates duplicate item instances', () => {
  const unifiedPayload = {
    inventory: [
      { id: 399, name: 'Armalite M-15A4', type: 'Primary', is_loaned: true, loaned_to: { id: 501, name: 'Rook' } },
      { id: 399, name: 'Armalite M-15A4', type: 'Primary', is_loaned: false },
      { id: 206, name: 'Xanax', type: 'Drug', quantity: 10 },
      { id: 650, name: 'Riot Helmet', type: 'Defensive', quantity: 1, available: 1, loaned: 0 },
    ],
  };

  const snapshot = normalizeArmoryData({
    armoryPayload: unifiedPayload,
    marketValues: new Map([[399, 20_000_000], [206, 800_000]]),
  });

  const armalite = snapshot.items.find(i => i.id === 399);
  assert.ok(armalite);
  assert.equal(armalite.category, 'weapons');
  assert.equal(armalite.quantity, 2);
  assert.equal(armalite.available, 1);
  assert.equal(armalite.loaned, 1);
  assert.equal(armalite.totalValue, 40_000_000);
  assert.equal(formatLoanedToList(armalite.loanedTo), 'Rook [501]');

  const xanax = snapshot.items.find(i => i.id === 206);
  assert.equal(xanax?.category, 'drugs');
  assert.equal(xanax?.totalValue, 8_000_000);

  const helmet = snapshot.items.find(i => i.id === 650);
  assert.equal(helmet?.category, 'armor');
});

test('extractItemMarketValues parses v2 torn/items array, legacy map, and itemmarket responses', () => {
  const v2Catalog = extractItemMarketValues({
    items: [
      { id: 206, name: 'Xanax', value: { market_price: 835_000 } },
      { id: 399, name: 'Armalite', market_price: 25_000_000 },
    ],
  });
  assert.equal(v2Catalog.get(206), 835_000);
  assert.equal(v2Catalog.get(399), 25_000_000);

  const v1Map = extractItemMarketValues({
    items: {
      '67': { name: 'First Aid Kit', market_value: 14_500 },
    },
  });
  assert.equal(v1Map.get(67), 14_500);

  const itemMarketAvg = extractItemMarketValues({
    itemmarket: {
      item: { id: 1118, name: 'Armor Cache', average_price: 118_000_000 },
      listings: [{ price: 115_000_000, amount: 1 }],
    },
  });
  assert.equal(itemMarketAvg.get(1118), 118_000_000);

  const itemMarketFallback = extractItemMarketValues({
    itemmarket: {
      item: { id: 1119, name: 'Melee Cache' },
      listings: [
        { price: 130_000_000, amount: 1 },
        { price: 125_000_000, amount: 2 },
      ],
    },
  });
  assert.equal(itemMarketFallback.get(1119), 125_000_000);
});

test('normalizeFactionBalance supports legacy donations map and warns on missing cash field', () => {
  const legacy = normalizeFactionBalance({
    money: 500_000,
    points: 25,
    donations: {
      '777': { name: 'Sable', money_balance: 100_000, points_balance: 5 },
      '888': { name: 'Corvo', money_balance: -25_000, points_balance: 0 },
    },
  });

  assert.equal(legacy.factionBalance, 500_000);
  assert.equal(legacy.factionPoints, 25);
  assert.equal(legacy.totalMemberBalances, 75_000);
  assert.equal(legacy.totalMemberPoints, 5);
  assert.equal(legacy.memberBalances.length, 2);
});

test('schema validation rejects malformed payloads with actionable ArmorySchemaError and handles partial bad categories gracefully', () => {
  assert.throws(
    () => normalizeArmoryData({ armoryPayload: null }),
    ArmorySchemaError,
  );

  assert.throws(
    () => normalizeArmoryData({ armoryPayload: { unexpected_key: 123 } }),
    (err: unknown) => {
      assert.ok(err instanceof ArmorySchemaError);
      assert.match(err.message, /Unexpected Torn armory schema/i);
      return true;
    },
  );

  assert.throws(
    () => normalizeArmoryData({ armoryPayload: { error: { code: 7, error: 'Incorrect ID-entity relation' } } }),
    (err: unknown) => {
      assert.ok(err instanceof ArmorySchemaError);
      assert.match(err.message, /error 7/i);
      return true;
    },
  );

  // Partial malformed category + invalid entry produces warnings without crashing
  const partial = normalizeArmoryData({
    armoryPayload: {
      weapons: [
        { ID: 399, name: 'Armalite', quantity: 2, available: 2, loaned: 0 },
        { name: 'Broken Without ID', quantity: 5 },
      ],
      drugs: 'corrupted-string-schema',
    },
  });

  assert.equal(partial.items.length, 1);
  assert.equal(partial.items[0].id, 399);
  assert.ok(partial.warnings.some(w => /Drugs/i.test(w)));
  assert.ok(partial.warnings.some(w => /malformed armory entry/i.test(w)));
});

test('filterAndSortArmoryItems and filterAndSortMemberBalances filter by tab, loan status, borrower search, and sort deterministically', () => {
  const snapshot = normalizeArmoryData({
    armoryPayload: {
      weapons: [
        { ID: 1, name: 'Beta Rifle', quantity: 5, available: 5, loaned: 0 },
        { ID: 2, name: 'Alpha Pistol', quantity: 3, available: 1, loaned: 2, loaned_to: '101,102' },
        { ID: 3, name: 'Gamma Blade', quantity: 1, available: 0, loaned: 1, loaned_to: '102' },
      ],
      drugs: [
        { ID: 206, name: 'Xanax', quantity: 100 },
      ],
    },
    balancePayload: {
      balance: {
        faction: { money: 10_000_000, points: 50 },
        members: [
          { id: 101, username: 'Zara', money: 2_000_000, points: 10 },
          { id: 102, username: 'Arthur', money: 9_000_000, points: 50 },
        ],
      },
    },
    marketValues: new Map([
      [1, 1_000_000],
      [2, 5_000_000],
      // ID 3 intentionally unpriced
      [206, 800_000],
    ]),
  });

  // Category filter
  const onlyDrugs = filterAndSortArmoryItems(snapshot.items, { category: 'drugs' });
  assert.equal(onlyDrugs.length, 1);
  assert.equal(onlyDrugs[0].name, 'Xanax');

  // Loan status filters
  const loanedOnly = filterAndSortArmoryItems(snapshot.items, { loanStatus: 'loaned' });
  assert.deepEqual(loanedOnly.map(i => i.id).sort((a, b) => a - b), [2, 3]);

  const availOnly = filterAndSortArmoryItems(snapshot.items, { loanStatus: 'available' });
  assert.equal(availOnly.some(i => i.id === 3), false);

  // Search by borrower name
  const borrowedByZara = filterAndSortArmoryItems(snapshot.items, { search: 'zara' });
  assert.deepEqual(borrowedByZara.map(i => i.id), [2]);

  // Sort by totalValue asc pushes null (unpriced ID 3) to the bottom
  const byValueAsc = filterAndSortArmoryItems(snapshot.items, {
    category: 'weapons',
    sortKey: 'totalValue',
    sortDirection: 'asc',
  });
  assert.deepEqual(byValueAsc.map(i => i.id), [1, 2, 3]);

  // Sort by totalValue desc also pushes null (unpriced ID 3) to the bottom
  const byValueDesc = filterAndSortArmoryItems(snapshot.items, {
    category: 'weapons',
    sortKey: 'totalValue',
    sortDirection: 'desc',
  });
  assert.deepEqual(byValueDesc.map(i => i.id), [2, 1, 3]);

  // Sort by name asc
  const byNameAsc = filterAndSortArmoryItems(snapshot.items, {
    category: 'weapons',
    sortKey: 'name',
    sortDirection: 'asc',
  });
  assert.deepEqual(byNameAsc.map(i => i.name), ['Alpha Pistol', 'Beta Rifle', 'Gamma Blade']);

  // Member balances filtering & sorting
  const sortedByName = filterAndSortMemberBalances(snapshot.memberBalances, {
    sortKey: 'playerName',
    sortDirection: 'asc',
  });
  assert.deepEqual(sortedByName.map(m => m.playerName), ['Arthur', 'Zara']);

  const searchedMember = filterAndSortMemberBalances(snapshot.memberBalances, { search: '101' });
  assert.deepEqual(searchedMember.map(m => m.playerName), ['Zara']);

  // Currency formatter checks
  assert.equal(formatTornCurrency(1_250_000), '$1,250,000');
  assert.equal(formatTornCurrency(-50_000), '-$50,000');
  assert.equal(formatTornCurrency(null), '—');
  assert.equal(formatTornCurrency(2_500_000_000, { compact: true }), '$2.50B');
});
