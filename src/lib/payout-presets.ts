/**
 * Pure named payout presets CRUD, JSON serialization/deserialization,
 * draft state helpers, and deep dirty-state comparison (#26).
 *
 * Zero React/DOM/storage dependencies — callers persist serialized strings
 * in localStorage or IndexedDB as needed.
 */

import {
  DEFAULT_FLAT_RATES,
  DEFAULT_PERCENTAGE_WEIGHTS,
  PERFORMANCE_METRIC_KEYS,
  type FlatRateSchedule,
  type IndividualAdjustment,
  type MinAttacksMetric,
  type PayoutEngineConfig,
  type PayoutMode,
  type PercentageWeights,
  type PerformanceMetricKey,
} from './payout-engine';
import {
  RULE_METRIC_KEYS,
  RULE_OPERATORS,
  formatCleanDecimal,
  normalizePenaltyCap,
  type NormalizedPenaltyCap,
  type PayoutRule,
  type PenaltyCap,
  type RuleMetricKey,
  type RuleOperator,
} from './payout-rules';

export const PAYOUT_PRESET_SCHEMA_VERSION = 1 as const;

/** Strategy configuration captured inside a named preset (independent of war-specific Gross/Expenses). */
export interface PresetPayoutSnapshot {
  mode: PayoutMode;
  weights: Record<PerformanceMetricKey, number>;
  flatRates: Record<PerformanceMetricKey, number>;
  minAttacksRequired: number;
  minAttacksMetric: MinAttacksMetric;
  rules: PayoutRule[];
  penaltyCap: NormalizedPenaltyCap | null;
  individualAdjustments: Record<number, IndividualAdjustment>;
  redistributeZeroMetrics: boolean;
}

export interface PayoutPreset {
  id: string;
  name: string;
  version: typeof PAYOUT_PRESET_SCHEMA_VERSION;
  createdAt: string;
  updatedAt: string;
  config: PresetPayoutSnapshot;
}

export interface PayoutDraftState {
  version: typeof PAYOUT_PRESET_SCHEMA_VERSION;
  savedAt: string;
  activePresetId: string | null;
  config: PayoutEngineConfig;
}

export interface DeserializePresetsResult {
  presets: PayoutPreset[];
  errors: string[];
}

export class PayoutPresetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PayoutPresetError';
  }
}

const VALID_RULE_METRICS = new Set<string>(RULE_METRIC_KEYS);
const VALID_RULE_OPERATORS = new Set<string>(RULE_OPERATORS);

// ── Snapshot Normalization & Deep Cloning ───────────────────────────────────

function normalizeMetricMap(
  input: PercentageWeights | FlatRateSchedule | undefined,
  defaults: Record<PerformanceMetricKey, number>,
): Record<PerformanceMetricKey, number> {
  const out = { ...defaults };
  for (const key of PERFORMANCE_METRIC_KEYS) {
    const val = input?.[key];
    out[key] = typeof val === 'number' && Number.isFinite(val) && val >= 0 ? Number(formatCleanDecimal(val)) : 0;
  }
  return out;
}

function cloneRules(rules: readonly PayoutRule[] | undefined): PayoutRule[] {
  if (!Array.isArray(rules)) return [];
  return rules.map((r) => ({
    id: r.id,
    ...(r.name !== undefined && r.name.trim().length > 0 ? { name: r.name.trim() } : {}),
    enabled: Boolean(r.enabled),
    metric: r.metric,
    operator: r.operator,
    threshold: Number(formatCleanDecimal(r.threshold)),
    effect: r.effect,
    amountType: r.amountType,
    amount: Number(formatCleanDecimal(r.amount)),
  }));
}

function normalizeAdjustments(
  adjustments: Record<number, IndividualAdjustment> | undefined,
): Record<number, IndividualAdjustment> {
  const out: Record<number, IndividualAdjustment> = {};
  if (!adjustments || typeof adjustments !== 'object') return out;

  const sortedIds = Object.keys(adjustments)
    .map((k) => Number(k))
    .filter((id) => Number.isSafeInteger(id) && id > 0)
    .sort((a, b) => a - b);

  for (const id of sortedIds) {
    const raw = adjustments[id];
    if (!raw || typeof raw !== 'object') continue;
    const bonus =
      typeof raw.bonus === 'number' && Number.isSafeInteger(raw.bonus) && raw.bonus > 0
        ? raw.bonus
        : 0;
    const penalty =
      typeof raw.penalty === 'number' && Number.isSafeInteger(raw.penalty) && raw.penalty > 0
        ? raw.penalty
        : 0;
    const note = typeof raw.note === 'string' && raw.note.trim().length > 0 ? raw.note.trim() : undefined;

    if (bonus === 0 && penalty === 0 && note === undefined) continue;
    out[id] = {
      ...(bonus > 0 ? { bonus } : {}),
      ...(penalty > 0 ? { penalty } : {}),
      ...(note !== undefined ? { note } : {}),
    };
  }
  return out;
}

function safeNormalizePenaltyCap(cap: PenaltyCap): NormalizedPenaltyCap | null {
  if (cap === null || cap === undefined) return null;
  const normalized = normalizePenaltyCap(cap);
  if (!normalized) return null;
  return {
    type: normalized.type,
    value: Number(formatCleanDecimal(normalized.value)),
  };
}

/**
 * Extract a normalized, deeply cloned `PresetPayoutSnapshot` from a full
 * `PayoutEngineConfig` or existing snapshot.
 */
export function extractPresetSnapshot(
  config: PayoutEngineConfig | PresetPayoutSnapshot,
): PresetPayoutSnapshot {
  const mode: PayoutMode = config.mode === 'flat-rate' ? 'flat-rate' : 'percentage';
  const minAttacksRequired =
    typeof config.minAttacksRequired === 'number' &&
    Number.isSafeInteger(config.minAttacksRequired) &&
    config.minAttacksRequired >= 0
      ? config.minAttacksRequired
      : 0;
  const minAttacksMetric: MinAttacksMetric =
    config.minAttacksMetric === 'totalHits' ? 'totalHits' : 'warHits';

  return {
    mode,
    weights: normalizeMetricMap(config.weights, DEFAULT_PERCENTAGE_WEIGHTS),
    flatRates: normalizeMetricMap(config.flatRates, DEFAULT_FLAT_RATES),
    minAttacksRequired,
    minAttacksMetric,
    rules: cloneRules(config.rules),
    penaltyCap: safeNormalizePenaltyCap(config.penaltyCap),
    individualAdjustments: normalizeAdjustments(config.individualAdjustments),
    redistributeZeroMetrics: config.redistributeZeroMetrics === true,
  };
}

function normalizeSlackerOverrideIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const unique = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string' || typeof item === 'number') {
      const cleaned = String(item).trim();
      if (cleaned.length > 0) unique.add(cleaned);
    }
  }
  return Array.from(unique).sort((a, b) => Number(a) - Number(b));
}

/**
 * Apply a saved `PayoutPreset` onto a war's current `PayoutEngineConfig`,
 * preserving war-specific `grossBudget`, `expenses`, and `slackerOverrideIds` while loading all preset settings.
 */
export function applyPresetToConfig(
  currentConfig: Pick<PayoutEngineConfig, 'grossBudget' | 'expenses' | 'slackerOverrideIds'>,
  preset: PayoutPreset,
): PayoutEngineConfig {
  const snapshot = extractPresetSnapshot(preset.config);
  return {
    grossBudget: currentConfig.grossBudget,
    expenses: currentConfig.expenses,
    slackerOverrideIds: normalizeSlackerOverrideIds(currentConfig.slackerOverrideIds),
    ...snapshot,
  };
}

// ── Pure Preset CRUD ────────────────────────────────────────────────────────

function validatePresetName(name: string): string {
  if (typeof name !== 'string' || name.trim().length === 0) {
    throw new PayoutPresetError('Preset name must be a non-empty string.');
  }
  return name.trim();
}

function generatePresetId(name: string, nowIso: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  const stamp = Date.parse(nowIso);
  const suffix = Number.isFinite(stamp) ? stamp.toString(36) : '0';
  return `preset-${slug || 'custom'}-${suffix}`;
}

export function createPreset(
  name: string,
  config: PayoutEngineConfig | PresetPayoutSnapshot,
  options?: { id?: string; now?: string },
): PayoutPreset {
  const cleanName = validatePresetName(name);
  const now = options?.now ?? new Date().toISOString();
  const id =
    options?.id && options.id.trim().length > 0
      ? options.id.trim()
      : generatePresetId(cleanName, now);

  return {
    id,
    name: cleanName,
    version: PAYOUT_PRESET_SCHEMA_VERSION,
    createdAt: now,
    updatedAt: now,
    config: extractPresetSnapshot(config),
  };
}

export function getPresetById(
  presets: readonly PayoutPreset[],
  id: string | null | undefined,
): PayoutPreset | undefined {
  if (!id) return undefined;
  return presets.find((p) => p.id === id);
}

export function findPresetByName(
  presets: readonly PayoutPreset[],
  name: string,
): PayoutPreset | undefined {
  const needle = name.trim().toLowerCase();
  if (!needle) return undefined;
  return presets.find((p) => p.name.trim().toLowerCase() === needle);
}

/** Insert a new preset or replace an existing preset with the same `id` (immutable). */
export function upsertPreset(
  presets: readonly PayoutPreset[],
  preset: PayoutPreset,
): PayoutPreset[] {
  const cleanName = validatePresetName(preset.name);
  const normalized: PayoutPreset = {
    ...preset,
    name: cleanName,
    version: PAYOUT_PRESET_SCHEMA_VERSION,
    config: extractPresetSnapshot(preset.config),
  };

  const index = presets.findIndex((p) => p.id === normalized.id);
  if (index === -1) {
    return [...presets, normalized];
  }
  const next = [...presets];
  next[index] = normalized;
  return next;
}

export function renamePreset(
  presets: readonly PayoutPreset[],
  id: string,
  newName: string,
  now = new Date().toISOString(),
): PayoutPreset[] {
  const cleanName = validatePresetName(newName);
  const index = presets.findIndex((p) => p.id === id);
  if (index === -1) {
    throw new PayoutPresetError(`Preset "${id}" was not found.`);
  }
  const next = [...presets];
  next[index] = {
    ...next[index],
    name: cleanName,
    updatedAt: now,
  };
  return next;
}

export function updatePresetConfig(
  presets: readonly PayoutPreset[],
  id: string,
  config: PayoutEngineConfig | PresetPayoutSnapshot,
  now = new Date().toISOString(),
): PayoutPreset[] {
  const index = presets.findIndex((p) => p.id === id);
  if (index === -1) {
    throw new PayoutPresetError(`Preset "${id}" was not found.`);
  }
  const next = [...presets];
  next[index] = {
    ...next[index],
    updatedAt: now,
    config: extractPresetSnapshot(config),
  };
  return next;
}

export function deletePreset(
  presets: readonly PayoutPreset[],
  id: string,
): PayoutPreset[] {
  return presets.filter((p) => p.id !== id);
}

// ── Deep Dirty-State Comparison ─────────────────────────────────────────────

function canonicalSnapshotKey(snapshot: PresetPayoutSnapshot): string {
  const canonicalWeights: Record<string, number> = {};
  const canonicalFlatRates: Record<string, number> = {};
  for (const key of PERFORMANCE_METRIC_KEYS) {
    canonicalWeights[key] = snapshot.weights[key] ?? 0;
    canonicalFlatRates[key] = snapshot.flatRates[key] ?? 0;
  }

  const canonicalRules = snapshot.rules.map((r) => ({
    id: r.id,
    name: r.name ?? '',
    enabled: Boolean(r.enabled),
    metric: r.metric,
    operator: r.operator,
    threshold: formatCleanDecimal(r.threshold),
    effect: r.effect,
    amountType: r.amountType,
    amount: formatCleanDecimal(r.amount),
  }));

  const adjustmentIds = Object.keys(snapshot.individualAdjustments)
    .map(Number)
    .sort((a, b) => a - b);
  const canonicalAdjustments = adjustmentIds.map((id) => {
    const adj = snapshot.individualAdjustments[id];
    return {
      memberId: id,
      bonus: adj.bonus ?? 0,
      penalty: adj.penalty ?? 0,
      note: adj.note ?? '',
    };
  });

  return JSON.stringify({
    mode: snapshot.mode,
    weights: canonicalWeights,
    flatRates: canonicalFlatRates,
    minAttacksRequired: snapshot.minAttacksRequired,
    minAttacksMetric: snapshot.minAttacksMetric,
    rules: canonicalRules,
    penaltyCap: snapshot.penaltyCap
      ? {
          type: snapshot.penaltyCap.type,
          value: formatCleanDecimal(snapshot.penaltyCap.value),
        }
      : null,
    individualAdjustments: canonicalAdjustments,
    redistributeZeroMetrics: snapshot.redistributeZeroMetrics,
  });
}

/**
 * Deeply compare `currentConfig` against `activePreset` across mode, weights,
 * flat rates, rules, minimum attacks, penalty cap, and individual adjustments.
 *
 * Returns `false` when `activePreset` is `null`/`undefined` or when normalized
 * settings match identically; returns `true` when any preset-tracked setting diverges.
 */
export function isPresetModified(
  currentConfig: PayoutEngineConfig | PresetPayoutSnapshot,
  activePreset: PayoutPreset | null | undefined,
): boolean {
  if (!activePreset) return false;
  const currentSnap = extractPresetSnapshot(currentConfig);
  const presetSnap = extractPresetSnapshot(activePreset.config);
  return canonicalSnapshotKey(currentSnap) !== canonicalSnapshotKey(presetSnap);
}

// ── Serialization & Deserialization ─────────────────────────────────────────

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseSerializedRule(raw: unknown): PayoutRule | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || raw.id.trim().length === 0) return null;
  if (typeof raw.metric !== 'string' || !VALID_RULE_METRICS.has(raw.metric)) return null;
  if (typeof raw.operator !== 'string' || !VALID_RULE_OPERATORS.has(raw.operator)) return null;
  if (typeof raw.threshold !== 'number' || !Number.isFinite(raw.threshold)) return null;
  if (raw.effect !== 'bonus' && raw.effect !== 'penalty') return null;
  if (raw.amountType !== 'fixed' && raw.amountType !== 'percent') return null;
  if (typeof raw.amount !== 'number' || !Number.isFinite(raw.amount) || raw.amount < 0) return null;
  if (raw.amountType === 'fixed' && !Number.isSafeInteger(raw.amount)) return null;

  return {
    id: raw.id.trim(),
    ...(typeof raw.name === 'string' && raw.name.trim().length > 0 ? { name: raw.name.trim() } : {}),
    enabled: raw.enabled !== false,
    metric: raw.metric as RuleMetricKey,
    operator: raw.operator as RuleOperator,
    threshold: Number(formatCleanDecimal(raw.threshold)),
    effect: raw.effect,
    amountType: raw.amountType,
    amount: Number(formatCleanDecimal(raw.amount)),
  };
}

function parseSerializedSnapshot(raw: unknown): PresetPayoutSnapshot | null {
  if (!isRecord(raw)) return null;
  if (raw.mode !== 'percentage' && raw.mode !== 'flat-rate') return null;

  const weights = normalizeMetricMap(
    isRecord(raw.weights) ? (raw.weights as PercentageWeights) : undefined,
    DEFAULT_PERCENTAGE_WEIGHTS,
  );
  const flatRates = normalizeMetricMap(
    isRecord(raw.flatRates) ? (raw.flatRates as FlatRateSchedule) : undefined,
    DEFAULT_FLAT_RATES,
  );

  const minAttacksRequired =
    typeof raw.minAttacksRequired === 'number' &&
    Number.isSafeInteger(raw.minAttacksRequired) &&
    raw.minAttacksRequired >= 0
      ? raw.minAttacksRequired
      : 0;
  const minAttacksMetric: MinAttacksMetric =
    raw.minAttacksMetric === 'totalHits' ? 'totalHits' : 'warHits';

  const rules: PayoutRule[] = [];
  if (Array.isArray(raw.rules)) {
    for (const item of raw.rules) {
      const parsed = parseSerializedRule(item);
      if (parsed) rules.push(parsed);
    }
  }

  let penaltyCap: NormalizedPenaltyCap | null = null;
  if (raw.penaltyCap !== null && raw.penaltyCap !== undefined) {
    try {
      penaltyCap = safeNormalizePenaltyCap(raw.penaltyCap as PenaltyCap);
    } catch {
      penaltyCap = null;
    }
  }

  const individualAdjustments = normalizeAdjustments(
    isRecord(raw.individualAdjustments)
      ? (raw.individualAdjustments as Record<number, IndividualAdjustment>)
      : undefined,
  );

  return {
    mode: raw.mode,
    weights,
    flatRates,
    minAttacksRequired,
    minAttacksMetric,
    rules,
    penaltyCap,
    individualAdjustments,
    redistributeZeroMetrics: raw.redistributeZeroMetrics === true,
  };
}

/** Serialize an array of presets to canonical JSON string for client storage. */
export function serializePresets(presets: readonly PayoutPreset[]): string {
  const normalized = presets.map((p) => ({
    id: p.id,
    name: p.name.trim(),
    version: PAYOUT_PRESET_SCHEMA_VERSION,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    config: extractPresetSnapshot(p.config),
  }));
  return JSON.stringify({
    version: PAYOUT_PRESET_SCHEMA_VERSION,
    presets: normalized,
  });
}

/**
 * Safely deserialize stored presets JSON. Never throws on malformed or partial
 * payloads; valid presets are recovered while invalid entries are reported in `errors`.
 */
export function deserializePresets(
  raw: string | null | undefined,
): DeserializePresetsResult {
  if (!raw || typeof raw !== 'string' || raw.trim().length === 0) {
    return { presets: [], errors: [] };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { presets: [], errors: ['Stored presets JSON could not be parsed.'] };
  }

  const rawList: unknown[] | null = Array.isArray(parsed)
    ? parsed
    : isRecord(parsed) && Array.isArray(parsed.presets)
      ? parsed.presets
      : null;

  if (!rawList) {
    return { presets: [], errors: ['Stored presets payload does not contain a presets list.'] };
  }

  const presets: PayoutPreset[] = [];
  const errors: string[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i];
    if (!isRecord(item)) {
      errors.push(`Preset at index ${i} is not an object.`);
      continue;
    }
    if (typeof item.id !== 'string' || item.id.trim().length === 0) {
      errors.push(`Preset at index ${i} is missing a valid id.`);
      continue;
    }
    const id = item.id.trim();
    if (seenIds.has(id)) {
      errors.push(`Duplicate preset id "${id}" skipped.`);
      continue;
    }
    if (typeof item.name !== 'string' || item.name.trim().length === 0) {
      errors.push(`Preset "${id}" is missing a valid name.`);
      continue;
    }
    const config = parseSerializedSnapshot(item.config);
    if (!config) {
      errors.push(`Preset "${id}" has an invalid configuration.`);
      continue;
    }

    seenIds.add(id);
    const createdAt = typeof item.createdAt === 'string' ? item.createdAt : new Date(0).toISOString();
    const updatedAt = typeof item.updatedAt === 'string' ? item.updatedAt : createdAt;

    presets.push({
      id,
      name: item.name.trim(),
      version: PAYOUT_PRESET_SCHEMA_VERSION,
      createdAt,
      updatedAt,
      config,
    });
  }

  return { presets, errors };
}

/** Serialize an auto-saved draft state to JSON string. */
export function serializeDraft(draft: PayoutDraftState): string {
  const snapshot = extractPresetSnapshot(draft.config);
  const grossBudget =
    Number.isSafeInteger(draft.config.grossBudget) && draft.config.grossBudget >= 0
      ? draft.config.grossBudget
      : 0;
  const expenses =
    Number.isSafeInteger(draft.config.expenses) && draft.config.expenses >= 0
      ? draft.config.expenses
      : 0;

  const slackerOverrideIds = normalizeSlackerOverrideIds(draft.config.slackerOverrideIds);

  return JSON.stringify({
    version: PAYOUT_PRESET_SCHEMA_VERSION,
    savedAt: draft.savedAt,
    activePresetId: draft.activePresetId ?? null,
    config: {
      grossBudget,
      expenses,
      ...(slackerOverrideIds.length > 0 ? { slackerOverrideIds } : {}),
      ...snapshot,
    },
  });
}

/** Safely deserialize an auto-saved draft state from JSON string, returning `null` if invalid. */
export function deserializeDraft(raw: string | null | undefined): PayoutDraftState | null {
  if (!raw || typeof raw !== 'string' || raw.trim().length === 0) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!isRecord(parsed) || !isRecord(parsed.config)) return null;
  const snapshot = parseSerializedSnapshot(parsed.config);
  if (!snapshot) return null;

  const grossBudget =
    typeof parsed.config.grossBudget === 'number' &&
    Number.isSafeInteger(parsed.config.grossBudget) &&
    parsed.config.grossBudget >= 0
      ? parsed.config.grossBudget
      : 0;
  const expenses =
    typeof parsed.config.expenses === 'number' &&
    Number.isSafeInteger(parsed.config.expenses) &&
    parsed.config.expenses >= 0
      ? parsed.config.expenses
      : 0;
  const slackerOverrideIds = normalizeSlackerOverrideIds(parsed.config.slackerOverrideIds);

  return {
    version: PAYOUT_PRESET_SCHEMA_VERSION,
    savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date(0).toISOString(),
    activePresetId: typeof parsed.activePresetId === 'string' ? parsed.activePresetId : null,
    config: {
      grossBudget,
      expenses,
      slackerOverrideIds,
      ...snapshot,
    },
  };
}
