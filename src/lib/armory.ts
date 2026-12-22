export const ARMORY_CATEGORIES = [
  'weapons',
  'armor',
  'drugs',
  'boosters',
  'medical',
  'temporary',
  'caches',
  'cesium',
] as const;

export type ArmoryCategory = (typeof ARMORY_CATEGORIES)[number];

export const ARMORY_CATEGORY_LABELS: Record<ArmoryCategory, string> = {
  weapons: 'Weapons',
  armor: 'Armor',
  drugs: 'Drugs',
  boosters: 'Boosters',
  medical: 'Medical',
  temporary: 'Temporary',
  caches: 'Caches',
  cesium: 'Cesium',
};

export type ArmoryTabId = 'all' | ArmoryCategory | 'balances' | 'history';
export type LoanStatusFilter = 'all' | 'available' | 'loaned';
export type ArmorySortKey =
  | 'name'
  | 'category'
  | 'quantity'
  | 'available'
  | 'loaned'
  | 'loanedTo'
  | 'unitValue'
  | 'totalValue';
export type MemberBalanceSortKey = 'playerName' | 'money' | 'points';
export type SortDirection = 'asc' | 'desc';

export interface ArmoryBorrower {
  playerId: number;
  playerName: string | null;
}

export interface ArmoryItem {
  id: number;
  name: string;
  category: ArmoryCategory;
  itemType: string | null;
  quantity: number;
  available: number;
  loaned: number;
  loanedTo: ArmoryBorrower[];
  unitValue: number | null;
  totalValue: number | null;
}

export interface ArmoryMemberBalance {
  playerId: number;
  playerName: string;
  money: number;
  points: number;
}

export interface NormalizedFactionBalance {
  factionBalance: number;
  factionPoints: number;
  totalMemberBalances: number;
  totalMemberPoints: number;
  memberBalances: ArmoryMemberBalance[];
  warnings: string[];
}

export interface ArmoryCategorySummary {
  category: ArmoryCategory;
  label: string;
  uniqueItems: number;
  totalQuantity: number;
  available: number;
  loaned: number;
  totalValue: number;
  unpricedItems: number;
}

export interface ArmorySnapshot {
  factionId: number | null;
  factionName: string | null;
  fetchedAt: string;
  items: ArmoryItem[];
  totalArmoryWorth: number;
  factionBalance: number;
  factionPoints: number;
  totalMemberBalances: number;
  totalMemberPoints: number;
  memberBalances: ArmoryMemberBalance[];
  totalItems: number;
  uniqueItems: number;
  totalAvailable: number;
  totalLoaned: number;
  unpricedItemCount: number;
  balanceAvailable: boolean;
  marketPricesAvailable: boolean;
  warnings: string[];
}

export interface NormalizeArmoryInput {
  armoryPayload: unknown;
  balancePayload?: unknown;
  marketValues?: ReadonlyMap<number, number>;
  memberNames?: ReadonlyMap<number, string>;
  factionId?: number | null;
  factionName?: string | null;
  fetchedAt?: string;
  extraWarnings?: readonly string[];
}

export interface ArmoryFilterSortOptions {
  category?: ArmoryTabId;
  search?: string;
  loanStatus?: LoanStatusFilter;
  sortKey?: ArmorySortKey;
  sortDirection?: SortDirection;
}

export interface MemberBalanceFilterSortOptions {
  search?: string;
  sortKey?: MemberBalanceSortKey;
  sortDirection?: SortDirection;
}

export class ArmorySchemaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ArmorySchemaError';
  }
}

const CESIUM_FALLBACK_ITEM_ID = 817;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function toNonNegativeInt(value: unknown): number | null {
  const num = toFiniteNumber(value);
  if (num === null) return null;
  return Math.max(0, Math.floor(num));
}

function toNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function assertNoEmbeddedTornError(root: Record<string, unknown>, context: string): void {
  if (!('error' in root) || root.error == null) return;
  const errObj = asRecord(root.error);
  const code = errObj ? toFiniteNumber(errObj.code) : null;
  const message =
    (errObj ? toNonEmptyString(errObj.error) ?? toNonEmptyString(errObj.message) : null) ??
    toNonEmptyString(root.error) ??
    'Unknown Torn API error';
  if (code === 7) {
    throw new ArmorySchemaError(
      `Missing faction API permission while reading ${context} (Torn error 7: ${message}). Ask faction leadership to enable Faction API access for your role.`,
    );
  }
  throw new ArmorySchemaError(
    `Torn API returned an error for ${context}${code !== null ? ` (error ${code})` : ''}: ${message}.`,
  );
}

/**
 * Maps Torn item type/category labels (e.g. from unified `/v2/faction/inventory`)
 * onto one of our canonical armory categories.
 */
export function resolveArmoryCategoryFromType(rawType: unknown): ArmoryCategory | null {
  const text = toNonEmptyString(rawType)?.toLowerCase();
  if (!text) return null;

  if (text === 'weapons' || text === 'weapon' || text === 'primary' || text === 'secondary' || text === 'melee') {
    return 'weapons';
  }
  if (text === 'armor' || text === 'armour' || text === 'defensive' || text === 'defensive armor') {
    return 'armor';
  }
  if (text === 'drugs' || text === 'drug') {
    return 'drugs';
  }
  if (text === 'boosters' || text === 'booster' || text === 'energy drink' || text === 'alcohol' || text === 'candy') {
    return 'boosters';
  }
  if (text === 'medical' || text === 'medicine') {
    return 'medical';
  }
  if (text === 'temporary' || text === 'temp') {
    return 'temporary';
  }
  if (text === 'caches' || text === 'cache' || text === 'supply pack' || text === 'supply packs') {
    return 'caches';
  }
  if (text === 'cesium' || text.includes('cesium')) {
    return 'cesium';
  }
  return null;
}

function parseBorrowers(
  raw: unknown,
  memberNames?: ReadonlyMap<number, string>,
): ArmoryBorrower[] {
  if (raw == null || raw === false || raw === '' || raw === 0) return [];

  const borrowers: ArmoryBorrower[] = [];

  const pushBorrower = (playerId: number | null, explicitName?: string | null) => {
    if (playerId === null || !Number.isSafeInteger(playerId) || playerId <= 0) return;
    const resolvedName =
      toNonEmptyString(explicitName) ?? memberNames?.get(playerId) ?? null;
    borrowers.push({ playerId, playerName: resolvedName });
  };

  if (typeof raw === 'number') {
    pushBorrower(Math.floor(raw));
    return borrowers;
  }

  if (typeof raw === 'string') {
    for (const part of raw.split(',')) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const numericId = toFiniteNumber(trimmed);
      if (numericId !== null) {
        pushBorrower(Math.floor(numericId));
      }
    }
    return borrowers;
  }

  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (typeof entry === 'number' || typeof entry === 'string') {
        const parsed = toFiniteNumber(entry);
        if (parsed !== null) pushBorrower(Math.floor(parsed));
        continue;
      }
      const rec = asRecord(entry);
      if (!rec) continue;
      const id = toFiniteNumber(rec.id ?? rec.player_id ?? rec.playerId ?? rec.user_id ?? rec.userId);
      const name = toNonEmptyString(rec.name ?? rec.username ?? rec.player_name ?? rec.playerName);
      if (id !== null) pushBorrower(Math.floor(id), name);
    }
    return borrowers;
  }

  const rec = asRecord(raw);
  if (rec) {
    // Single borrower object `{ id, name }` vs map `{ "12345": "Alice" }`
    const directId = toFiniteNumber(rec.id ?? rec.player_id ?? rec.playerId ?? rec.user_id ?? rec.userId);
    if (directId !== null) {
      const directName = toNonEmptyString(rec.name ?? rec.username ?? rec.player_name ?? rec.playerName);
      pushBorrower(Math.floor(directId), directName);
      return borrowers;
    }

    for (const [key, val] of Object.entries(rec)) {
      const keyId = toFiniteNumber(key);
      if (keyId === null) continue;
      if (typeof val === 'string') {
        pushBorrower(Math.floor(keyId), val);
      } else {
        const nested = asRecord(val);
        const nestedName = nested
          ? toNonEmptyString(nested.name ?? nested.username ?? nested.player_name)
          : null;
        pushBorrower(Math.floor(keyId), nestedName);
      }
    }
  }

  return borrowers;
}

function extractEntries(rawCollection: unknown): Array<{ fallbackId: number | null; record: Record<string, unknown> }> | null {
  if (rawCollection == null) return [];

  if (Array.isArray(rawCollection)) {
    const entries: Array<{ fallbackId: number | null; record: Record<string, unknown> }> = [];
    for (const item of rawCollection) {
      const rec = asRecord(item);
      if (rec) entries.push({ fallbackId: null, record: rec });
    }
    return entries;
  }

  const map = asRecord(rawCollection);
  if (!map) return null;

  // Handle single item object (e.g. `{ ID: 817, name: "Cesium-137", quantity: 2 }`)
  if ('ID' in map || 'id' in map || 'item_id' in map || 'name' in map) {
    return [{ fallbackId: null, record: map }];
  }

  const entries: Array<{ fallbackId: number | null; record: Record<string, unknown> }> = [];
  for (const [key, val] of Object.entries(map)) {
    const rec = asRecord(val);
    if (rec) {
      entries.push({ fallbackId: toFiniteNumber(key), record: rec });
    }
  }
  return entries;
}

function normalizeRawArmoryEntry(
  record: Record<string, unknown>,
  fallbackId: number | null,
  category: ArmoryCategory,
  marketValues: ReadonlyMap<number, number> | undefined,
  memberNames: ReadonlyMap<number, string> | undefined,
): ArmoryItem | null {
  const rawId = toFiniteNumber(
    record.ID ?? record.id ?? record.item_id ?? record.itemId ?? fallbackId,
  );
  if (rawId === null || rawId <= 0) return null;
  const id = Math.floor(rawId);

  const name =
    toNonEmptyString(record.name ?? record.item_name ?? record.itemName) ?? `Item #${id}`;
  const itemType = toNonEmptyString(record.type ?? record.sub_type ?? record.category);

  const rawLoanedTo =
    record.loaned_to ??
    record.loanedTo ??
    record.borrower ??
    record.borrowers ??
    (asRecord(record.loan)?.user_id ?? asRecord(record.loan)?.player_id ?? record.loan);
  const loanedTo = parseBorrowers(rawLoanedTo, memberNames);

  const rawQuantity = toNonNegativeInt(record.quantity ?? record.amount ?? record.qty);
  const rawAvailable = toNonNegativeInt(record.available);
  const rawLoaned = toNonNegativeInt(record.loaned);

  let quantity: number;
  let loaned: number;
  let available: number;

  if (rawQuantity !== null) {
    quantity = rawQuantity;
    if (rawLoaned !== null) {
      loaned = Math.min(quantity, rawLoaned);
    } else if (loanedTo.length > 0) {
      loaned = Math.min(quantity, loanedTo.length);
    } else if (rawAvailable !== null) {
      loaned = Math.max(0, quantity - rawAvailable);
    } else {
      loaned = 0;
    }

    if (rawAvailable !== null) {
      available = Math.min(quantity, rawAvailable);
    } else {
      available = Math.max(0, quantity - loaned);
    }
  } else if (rawAvailable !== null || rawLoaned !== null) {
    available = rawAvailable ?? 0;
    loaned = rawLoaned ?? loanedTo.length;
    quantity = available + loaned;
  } else {
    // Unified inventory single-instance record without explicit quantity field
    quantity = 1;
    const isLoanedFlag = record.is_loaned === true || loanedTo.length > 0;
    loaned = isLoanedFlag ? 1 : 0;
    available = isLoanedFlag ? 0 : 1;
  }

  const inlinePrice = toFiniteNumber(
    record.market_price ??
      record.market_value ??
      record.unit_value ??
      record.unitValue ??
      asRecord(record.value)?.market_price,
  );
  const mapPrice = marketValues?.get(id);
  const unitValue =
    mapPrice !== undefined && Number.isFinite(mapPrice) && mapPrice >= 0
      ? mapPrice
      : inlinePrice !== null && inlinePrice >= 0
        ? inlinePrice
        : null;
  const totalValue = unitValue !== null ? unitValue * quantity : null;

  return {
    id,
    name,
    category,
    itemType,
    quantity,
    available,
    loaned,
    loanedTo,
    unitValue,
    totalValue,
  };
}

/**
 * Extracts a map of `itemId -> unitMarketPrice` from Torn `/v2/torn/items`,
 * legacy `/torn/?selections=items`, or `/v2/market/{id}/itemmarket` responses.
 */
export function extractItemMarketValues(payload: unknown): Map<number, number> {
  const prices = new Map<number, number>();
  const root = asRecord(payload);
  if (!root) return prices;

  // Single-item `/v2/market/{id}/itemmarket` shape
  const itemMarket = asRecord(root.itemmarket);
  if (itemMarket) {
    const item = asRecord(itemMarket.item);
    const itemId = item ? toFiniteNumber(item.id) : null;
    if (itemId !== null && itemId > 0) {
      const avgPrice = toFiniteNumber(
        item?.average_price ?? item?.market_price ?? item?.market_value,
      );
      if (avgPrice !== null && avgPrice >= 0) {
        prices.set(Math.floor(itemId), avgPrice);
        return prices;
      }
      if (Array.isArray(itemMarket.listings)) {
        let lowest: number | null = null;
        for (const listing of itemMarket.listings) {
          const rec = asRecord(listing);
          const price = rec ? toFiniteNumber(rec.price) : null;
          if (price !== null && price >= 0 && (lowest === null || price < lowest)) {
            lowest = price;
          }
        }
        if (lowest !== null) {
          prices.set(Math.floor(itemId), lowest);
          return prices;
        }
      }
    }
  }

  // Catalog `/v2/torn/items` (array or map) or legacy `/torn/?selections=items`
  const itemsSource = 'items' in root ? root.items : root;

  const consumeItem = (record: Record<string, unknown>, fallbackId: number | null) => {
    const rawId = toFiniteNumber(record.id ?? record.ID ?? fallbackId);
    if (rawId === null || rawId <= 0) return;
    const valueObj = asRecord(record.value);
    const price = toFiniteNumber(
      valueObj?.market_price ??
        valueObj?.market_value ??
        record.market_price ??
        record.market_value,
    );
    if (price !== null && price >= 0) {
      prices.set(Math.floor(rawId), price);
    }
  };

  if (Array.isArray(itemsSource)) {
    for (const item of itemsSource) {
      const rec = asRecord(item);
      if (rec) consumeItem(rec, null);
    }
  } else {
    const itemsMap = asRecord(itemsSource);
    if (itemsMap) {
      for (const [key, val] of Object.entries(itemsMap)) {
        const rec = asRecord(val);
        if (rec) consumeItem(rec, toFiniteNumber(key));
      }
    }
  }

  return prices;
}

/**
 * Normalizes Torn `/v2/faction/balance` (or legacy `balance`/`donations`) payloads.
 */
export function normalizeFactionBalance(
  payload: unknown,
  memberNames?: ReadonlyMap<number, string>,
): NormalizedFactionBalance {
  const root = asRecord(payload);
  if (!root) {
    throw new ArmorySchemaError(
      'Unexpected Torn faction balance schema: response was not a JSON object.',
    );
  }
  assertNoEmbeddedTornError(root, 'faction balance');

  const warnings: string[] = [];
  const balanceNode = asRecord(root.balance) ?? root;
  const factionNode = asRecord(balanceNode.faction) ?? asRecord(balanceNode.vault);

  const hasRecognizedBalanceField =
    'balance' in root ||
    'donations' in root ||
    'money' in balanceNode ||
    'points' in balanceNode ||
    factionNode !== null ||
    'members' in balanceNode;

  if (!hasRecognizedBalanceField) {
    throw new ArmorySchemaError(
      'Unexpected Torn faction balance schema: missing balance fields. Verify your API key has faction balance permissions.',
    );
  }

  const rawFactionMoney = toFiniteNumber(
    factionNode?.money ?? balanceNode.money ?? root.money,
  );
  const rawFactionPoints = toFiniteNumber(
    factionNode?.points ?? balanceNode.points ?? root.points,
  );

  if (rawFactionMoney === null) {
    warnings.push('Faction vault cash balance was not included in the Torn API response; defaulting to $0.');
  }

  const memberBalances: ArmoryMemberBalance[] = [];
  const seenMemberIds = new Set<number>();

  const rawMembers = balanceNode.members ?? root.donations ?? root.members;
  if (rawMembers !== undefined && rawMembers !== null) {
    const entries = extractEntries(rawMembers);
    if (entries === null) {
      warnings.push('Member balances field had an unexpected format and was skipped.');
    } else {
      for (const { fallbackId, record } of entries) {
        const rawId = toFiniteNumber(record.id ?? record.player_id ?? record.user_id ?? fallbackId);
        if (rawId === null || rawId <= 0) continue;
        const playerId = Math.floor(rawId);
        if (seenMemberIds.has(playerId)) continue;
        seenMemberIds.add(playerId);

        const playerName =
          toNonEmptyString(record.username ?? record.name ?? record.player_name) ??
          memberNames?.get(playerId) ??
          `Player #${playerId}`;
        const money = toFiniteNumber(record.money ?? record.money_balance ?? record.cash) ?? 0;
        const points = toFiniteNumber(record.points ?? record.points_balance) ?? 0;

        memberBalances.push({
          playerId,
          playerName,
          money,
          points,
        });
      }
    }
  }

  memberBalances.sort((a, b) => {
    if (b.money !== a.money) return b.money - a.money;
    return a.playerName.localeCompare(b.playerName);
  });

  let totalMemberBalances = 0;
  let totalMemberPoints = 0;
  for (const m of memberBalances) {
    totalMemberBalances += m.money;
    totalMemberPoints += m.points;
  }

  return {
    factionBalance: rawFactionMoney ?? 0,
    factionPoints: rawFactionPoints ?? 0,
    totalMemberBalances,
    totalMemberPoints,
    memberBalances,
    warnings,
  };
}

/**
 * Pure normalization of Torn armory selections, faction/member balances, and market valuations.
 */
export function normalizeArmoryData(input: NormalizeArmoryInput): ArmorySnapshot {
  const root = asRecord(input.armoryPayload);
  if (!root) {
    throw new ArmorySchemaError(
      'Unexpected Torn armory schema: response was not a JSON object.',
    );
  }
  assertNoEmbeddedTornError(root, 'faction armory');

  const warnings: string[] = [...(input.extraWarnings ?? [])];

  // Combine caller-provided memberNames with any names parsed from balancePayload.
  const combinedMemberNames = new Map<number, string>();
  if (input.memberNames) {
    for (const [id, name] of input.memberNames.entries()) {
      combinedMemberNames.set(id, name);
    }
  }

  let balanceAvailable = false;
  let factionBalance = 0;
  let factionPoints = 0;
  let totalMemberBalances = 0;
  let totalMemberPoints = 0;
  let memberBalances: ArmoryMemberBalance[] = [];

  if (input.balancePayload !== undefined && input.balancePayload !== null) {
    const normalizedBalance = normalizeFactionBalance(input.balancePayload, combinedMemberNames);
    balanceAvailable = true;
    factionBalance = normalizedBalance.factionBalance;
    factionPoints = normalizedBalance.factionPoints;
    totalMemberBalances = normalizedBalance.totalMemberBalances;
    totalMemberPoints = normalizedBalance.totalMemberPoints;
    memberBalances = normalizedBalance.memberBalances;
    warnings.push(...normalizedBalance.warnings);

    for (const member of memberBalances) {
      if (!combinedMemberNames.has(member.playerId)) {
        combinedMemberNames.set(member.playerId, member.playerName);
      }
    }
  }

  // Check whether the armory payload contains either per-category selections or unified `inventory`.
  const hasCategorySelection = ARMORY_CATEGORIES.some(category => category in root);
  const hasUnifiedInventory = 'inventory' in root;

  if (!hasCategorySelection && !hasUnifiedInventory) {
    throw new ArmorySchemaError(
      'Unexpected Torn armory schema: none of the expected armory category fields (weapons, armor, drugs, boosters, medical, temporary, caches, cesium, or inventory) were present.',
    );
  }

  const aggregated = new Map<string, ArmoryItem>();
  let skippedMalformedCount = 0;

  const mergeNormalizedItem = (item: ArmoryItem) => {
    const key = `${item.category}:${item.id}`;
    const existing = aggregated.get(key);
    if (!existing) {
      aggregated.set(key, item);
      return;
    }

    const quantity = existing.quantity + item.quantity;
    const available = existing.available + item.available;
    const loaned = existing.loaned + item.loaned;
    const unitValue = existing.unitValue ?? item.unitValue;
    aggregated.set(key, {
      ...existing,
      quantity,
      available,
      loaned,
      loanedTo: [...existing.loanedTo, ...item.loanedTo],
      unitValue,
      totalValue: unitValue !== null ? unitValue * quantity : null,
    });
  };

  // 1. Per-category armory selections (`weapons`, `armor`, ..., `cesium`)
  for (const category of ARMORY_CATEGORIES) {
    if (!(category in root)) continue;
    const rawValue = root[category];
    if (rawValue === null || rawValue === undefined) continue;

    // Special case: Torn occasionally returns `cesium` as a raw numeric count
    if (category === 'cesium' && (typeof rawValue === 'number' || typeof rawValue === 'string')) {
      const count = toNonNegativeInt(rawValue);
      if (count !== null) {
        if (count > 0) {
          const unitValue = input.marketValues?.get(CESIUM_FALLBACK_ITEM_ID) ?? null;
          mergeNormalizedItem({
            id: CESIUM_FALLBACK_ITEM_ID,
            name: 'Cesium-137',
            category: 'cesium',
            itemType: 'Special',
            quantity: count,
            available: count,
            loaned: 0,
            loanedTo: [],
            unitValue,
            totalValue: unitValue !== null ? unitValue * count : null,
          });
        }
        continue;
      }
    }

    const entries = extractEntries(rawValue);
    if (entries === null) {
      warnings.push(
        `Skipped "${ARMORY_CATEGORY_LABELS[category]}" because Torn returned an unexpected non-list schema.`,
      );
      continue;
    }

    for (const { fallbackId, record } of entries) {
      const normalized = normalizeRawArmoryEntry(
        record,
        fallbackId,
        category,
        input.marketValues,
        combinedMemberNames,
      );
      if (!normalized) {
        skippedMalformedCount++;
        continue;
      }
      mergeNormalizedItem(normalized);
    }
  }

  // 2. Unified v2 `inventory` array fallback (if present and per-category wasn't already populated)
  if (hasUnifiedInventory && !hasCategorySelection) {
    const entries = extractEntries(root.inventory);
    if (entries === null) {
      throw new ArmorySchemaError(
        'Unexpected Torn armory schema: "inventory" field was not a list or object map.',
      );
    }
    for (const { fallbackId, record } of entries) {
      const resolvedCategory =
        resolveArmoryCategoryFromType(record.category ?? record.type ?? record.sub_type) ?? 'temporary';
      const normalized = normalizeRawArmoryEntry(
        record,
        fallbackId,
        resolvedCategory,
        input.marketValues,
        combinedMemberNames,
      );
      if (!normalized) {
        skippedMalformedCount++;
        continue;
      }
      mergeNormalizedItem(normalized);
    }
  }

  if (skippedMalformedCount > 0) {
    warnings.push(
      `Skipped ${skippedMalformedCount} malformed armory ${skippedMalformedCount === 1 ? 'entry' : 'entries'} with missing item IDs.`,
    );
  }

  const categoryOrder = new Map<ArmoryCategory, number>(
    ARMORY_CATEGORIES.map((cat, idx) => [cat, idx]),
  );

  const items = Array.from(aggregated.values()).sort((a, b) => {
    const catDiff = (categoryOrder.get(a.category) ?? 99) - (categoryOrder.get(b.category) ?? 99);
    if (catDiff !== 0) return catDiff;
    const valDiff = (b.totalValue ?? -1) - (a.totalValue ?? -1);
    if (valDiff !== 0) return valDiff;
    return a.name.localeCompare(b.name);
  });

  let totalArmoryWorth = 0;
  let totalItems = 0;
  let totalAvailable = 0;
  let totalLoaned = 0;
  let unpricedItemCount = 0;

  for (const item of items) {
    totalItems += item.quantity;
    totalAvailable += item.available;
    totalLoaned += item.loaned;
    if (item.totalValue !== null) {
      totalArmoryWorth += item.totalValue;
    } else {
      unpricedItemCount++;
    }
  }

  const marketPricesAvailable = Boolean(input.marketValues && input.marketValues.size > 0);
  if (!marketPricesAvailable && items.length > 0 && unpricedItemCount === items.length) {
    warnings.push(
      'Item market prices were unavailable; armory item valuations are shown as unavailable.',
    );
  }

  return {
    factionId: input.factionId ?? null,
    factionName: input.factionName ?? null,
    fetchedAt: input.fetchedAt ?? new Date().toISOString(),
    items,
    totalArmoryWorth,
    factionBalance,
    factionPoints,
    totalMemberBalances,
    totalMemberPoints,
    memberBalances,
    totalItems,
    uniqueItems: items.length,
    totalAvailable,
    totalLoaned,
    unpricedItemCount,
    balanceAvailable,
    marketPricesAvailable,
    warnings,
  };
}

/**
 * Formats borrower references cleanly, collapsing repeat loans to the same member
 * (e.g. `Alice [101] (×2), Bob [202]`).
 */
export function formatLoanedToList(loanedTo: readonly ArmoryBorrower[]): string {
  if (loanedTo.length === 0) return '—';

  const grouped = new Map<number, { playerId: number; playerName: string | null; count: number }>();
  for (const borrower of loanedTo) {
    const existing = grouped.get(borrower.playerId);
    if (existing) {
      existing.count++;
      if (!existing.playerName && borrower.playerName) {
        existing.playerName = borrower.playerName;
      }
    } else {
      grouped.set(borrower.playerId, {
        playerId: borrower.playerId,
        playerName: borrower.playerName,
        count: 1,
      });
    }
  }

  return Array.from(grouped.values())
    .map(entry => {
      const label = entry.playerName
        ? `${entry.playerName} [${entry.playerId}]`
        : `[${entry.playerId}]`;
      return entry.count > 1 ? `${label} (×${entry.count})` : label;
    })
    .join(', ');
}

export function getItemLoanStatus(item: ArmoryItem): 'Loaned' | 'Partially Loaned' | 'Available' | 'Empty' {
  if (item.quantity <= 0) return 'Empty';
  if (item.loaned <= 0) return 'Available';
  if (item.available <= 0) return 'Loaned';
  return 'Partially Loaned';
}

export function formatTornCurrency(
  value: number | null | undefined,
  options: { compact?: boolean } = {},
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);

  if (options.compact) {
    if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`;
    if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
    if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  }

  return `${sign}$${Math.round(abs).toLocaleString('en-US')}`;
}

export function groupArmoryItemsByCategory(
  items: readonly ArmoryItem[],
): Map<ArmoryCategory, ArmoryItem[]> {
  const map = new Map<ArmoryCategory, ArmoryItem[]>();
  for (const cat of ARMORY_CATEGORIES) {
    map.set(cat, []);
  }
  for (const item of items) {
    map.get(item.category)?.push(item);
  }
  return map;
}

export function computeCategorySummaries(
  items: readonly ArmoryItem[],
): ArmoryCategorySummary[] {
  const grouped = groupArmoryItemsByCategory(items);
  return ARMORY_CATEGORIES.map(category => {
    const catItems = grouped.get(category) ?? [];
    let totalQuantity = 0;
    let available = 0;
    let loaned = 0;
    let totalValue = 0;
    let unpricedItems = 0;

    for (const item of catItems) {
      totalQuantity += item.quantity;
      available += item.available;
      loaned += item.loaned;
      if (item.totalValue !== null) {
        totalValue += item.totalValue;
      } else {
        unpricedItems++;
      }
    }

    return {
      category,
      label: ARMORY_CATEGORY_LABELS[category],
      uniqueItems: catItems.length,
      totalQuantity,
      available,
      loaned,
      totalValue,
      unpricedItems,
    };
  });
}

function compareNullableNumbers(
  a: number | null,
  b: number | null,
  direction: SortDirection,
): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1; // Always push unpriced/null values to the bottom
  if (b === null) return -1;
  return direction === 'asc' ? a - b : b - a;
}

export function filterAndSortArmoryItems(
  items: readonly ArmoryItem[],
  options: ArmoryFilterSortOptions = {},
): ArmoryItem[] {
  const category = options.category ?? 'all';
  if (category === 'balances' || category === 'history') return [];
  const loanStatus = options.loanStatus ?? 'all';
  const query = (options.search ?? '').trim().toLowerCase();
  const sortKey = options.sortKey ?? 'totalValue';
  const sortDirection = options.sortDirection ?? 'desc';

  const filtered = items.filter(item => {
    if (category !== 'all' && item.category !== category) return false;
    if (loanStatus === 'available' && item.available <= 0) return false;
    if (loanStatus === 'loaned' && item.loaned <= 0) return false;

    if (query) {
      const matchesName = item.name.toLowerCase().includes(query);
      const matchesId = String(item.id).includes(query);
      const matchesCategory = ARMORY_CATEGORY_LABELS[item.category].toLowerCase().includes(query);
      const matchesType = item.itemType ? item.itemType.toLowerCase().includes(query) : false;
      const matchesBorrower = item.loanedTo.some(
        b =>
          String(b.playerId).includes(query) ||
          (b.playerName !== null && b.playerName.toLowerCase().includes(query)),
      );
      if (!matchesName && !matchesId && !matchesCategory && !matchesType && !matchesBorrower) {
        return false;
      }
    }

    return true;
  });

  const dir = sortDirection === 'asc' ? 1 : -1;

  return [...filtered].sort((a, b) => {
    let cmp = 0;
    switch (sortKey) {
      case 'name':
        cmp = a.name.localeCompare(b.name) * dir;
        break;
      case 'category':
        cmp = ARMORY_CATEGORY_LABELS[a.category].localeCompare(ARMORY_CATEGORY_LABELS[b.category]) * dir;
        break;
      case 'quantity':
        cmp = (a.quantity - b.quantity) * dir;
        break;
      case 'available':
        cmp = (a.available - b.available) * dir;
        break;
      case 'loaned':
        cmp = (a.loaned - b.loaned) * dir;
        break;
      case 'loanedTo': {
        const aText = a.loanedTo.length > 0 ? formatLoanedToList(a.loanedTo) : '';
        const bText = b.loanedTo.length > 0 ? formatLoanedToList(b.loanedTo) : '';
        if (!aText && !bText) cmp = 0;
        else if (!aText) cmp = 1;
        else if (!bText) cmp = -1;
        else cmp = aText.localeCompare(bText) * dir;
        break;
      }
      case 'unitValue':
        cmp = compareNullableNumbers(a.unitValue, b.unitValue, sortDirection);
        break;
      case 'totalValue':
        cmp = compareNullableNumbers(a.totalValue, b.totalValue, sortDirection);
        break;
    }
    if (cmp !== 0) return cmp;
    return a.name.localeCompare(b.name);
  });
}

export function filterAndSortMemberBalances(
  members: readonly ArmoryMemberBalance[],
  options: MemberBalanceFilterSortOptions = {},
): ArmoryMemberBalance[] {
  const query = (options.search ?? '').trim().toLowerCase();
  const sortKey = options.sortKey ?? 'money';
  const sortDirection = options.sortDirection ?? 'desc';
  const dir = sortDirection === 'asc' ? 1 : -1;

  const filtered = query
    ? members.filter(
        member =>
          member.playerName.toLowerCase().includes(query) ||
          String(member.playerId).includes(query),
      )
    : members;

  return [...filtered].sort((a, b) => {
    let cmp = 0;
    switch (sortKey) {
      case 'playerName':
        cmp = a.playerName.localeCompare(b.playerName) * dir;
        break;
      case 'money':
        cmp = (a.money - b.money) * dir;
        break;
      case 'points':
        cmp = (a.points - b.points) * dir;
        break;
    }
    if (cmp !== 0) return cmp;
    return a.playerName.localeCompare(b.playerName);
  });
}
