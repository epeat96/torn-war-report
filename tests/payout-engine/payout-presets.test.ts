import test from 'node:test';
import assert from 'node:assert/strict';

import { createDefaultPayoutConfig } from '../../src/lib/payout-engine.ts';
import {
  applyPresetToConfig,
  createPreset,
  deletePreset,
  deserializeDraft,
  deserializePresets,
  findPresetByName,
  getPresetById,
  isPresetModified,
  PayoutPresetError,
  renamePreset,
  serializeDraft,
  serializePresets,
  updatePresetConfig,
  upsertPreset,
} from '../../src/lib/payout-presets.ts';

test('preset CRUD operations are immutable and preserve full strategy config', () => {
  const baseConfig = createDefaultPayoutConfig({
    mode: 'percentage',
    grossBudget: 500_000_000,
    expenses: 50_000_000,
    weights: { warHits: 70, respect: 30 },
    minAttacksRequired: 5,
    penaltyCap: { type: 'fixed', value: 2_000_000 },
    rules: [
      {
        id: 'ff-rule',
        name: 'FF Bonus',
        enabled: true,
        metric: 'avgFairFight',
        operator: '>=',
        threshold: 2.25,
        effect: 'bonus',
        amountType: 'fixed',
        amount: 1_000_000,
      },
    ],
    individualAdjustments: {
      101: { bonus: 500_000, note: 'War caller' },
    },
  });

  const p1 = createPreset('  Standard RW  ', baseConfig, {
    id: 'std-rw',
    now: '2026-12-20T00:00:00.000Z',
  });
  assert.equal(p1.name, 'Standard RW');
  assert.equal(p1.id, 'std-rw');

  // Mutating original config must not mutate saved preset
  baseConfig.weights.warHits = 10;
  baseConfig.rules![0].amount = 999;
  assert.equal(p1.config.weights.warHits, 70);
  assert.equal(p1.config.rules[0].amount, 1_000_000);

  let list = upsertPreset([], p1);
  assert.equal(list.length, 1);
  assert.equal(getPresetById(list, 'std-rw')?.name, 'Standard RW');
  assert.equal(findPresetByName(list, 'standard rw')?.id, 'std-rw');

  list = renamePreset(list, 'std-rw', 'Heavy Hitters', '2026-12-20T01:00:00.000Z');
  assert.equal(list[0].name, 'Heavy Hitters');
  assert.equal(list[0].updatedAt, '2026-12-20T01:00:00.000Z');

  list = updatePresetConfig(
    list,
    'std-rw',
    createDefaultPayoutConfig({ mode: 'flat-rate', flatRates: { warHits: 1_000_000 } }),
    '2026-12-20T02:00:00.000Z',
  );
  assert.equal(list[0].config.mode, 'flat-rate');
  assert.equal(list[0].config.flatRates.warHits, 1_000_000);

  // Applying preset preserves war-specific grossBudget and expenses
  const applied = applyPresetToConfig(
    { grossBudget: 999_000_000, expenses: 100_000_000 },
    list[0],
  );
  assert.equal(applied.grossBudget, 999_000_000);
  assert.equal(applied.expenses, 100_000_000);
  assert.equal(applied.mode, 'flat-rate');
  assert.equal(applied.flatRates.warHits, 1_000_000);

  const afterDelete = deletePreset(list, 'std-rw');
  assert.equal(afterDelete.length, 0);
  assert.equal(list.length, 1); // original array untouched

  assert.throws(() => createPreset('   ', baseConfig), PayoutPresetError);
  assert.throws(() => renamePreset(list, 'missing', 'New'), PayoutPresetError);
});

test('isPresetModified accurately detects changes across every preset-tracked field and ignores war budget or float noise', () => {
  const initialConfig = createDefaultPayoutConfig({
    mode: 'percentage',
    grossBudget: 100_000_000,
    expenses: 10_000_000,
    weights: { warHits: 60, respect: 40 },
    flatRates: { warHits: 500_000 },
    minAttacksRequired: 5,
    penaltyCap: 2_000_000,
    rules: [
      {
        id: 'r1',
        enabled: true,
        metric: 'avgFairFight',
        operator: '>=',
        threshold: 1.2,
        effect: 'bonus',
        amountType: 'fixed',
        amount: 1_000_000,
      },
    ],
    individualAdjustments: {
      10: { bonus: 500_000 },
    },
  });

  const preset = createPreset('RW Default', initialConfig, { id: 'rw-def' });

  // No active preset -> false
  assert.equal(isPresetModified(initialConfig, null), false);

  // Changing war-specific gross/expenses only -> NOT modified
  assert.equal(
    isPresetModified({ ...initialConfig, grossBudget: 250_000_000, expenses: 0 }, preset),
    false,
  );

  // Equivalent penaltyCap shorthand vs object and IEEE float noise -> NOT modified
  assert.equal(
    isPresetModified(
      {
        ...initialConfig,
        penaltyCap: { type: 'fixed', value: 2_000_000 },
        rules: [{ ...initialConfig.rules![0], threshold: 1.1 + 0.1 }],
        individualAdjustments: {
          10: { bonus: 500_000, penalty: 0 },
          99: { bonus: 0, penalty: 0 }, // no-op adjustment ignored
        },
      },
      preset,
    ),
    false,
  );

  // Each tracked change triggers dirty state === true
  assert.equal(isPresetModified({ ...initialConfig, mode: 'flat-rate' }, preset), true);
  assert.equal(
    isPresetModified({ ...initialConfig, weights: { ...initialConfig.weights, warHits: 55, respect: 45 } }, preset),
    true,
  );
  assert.equal(
    isPresetModified({ ...initialConfig, flatRates: { ...initialConfig.flatRates, warHits: 600_000 } }, preset),
    true,
  );
  assert.equal(isPresetModified({ ...initialConfig, minAttacksRequired: 6 }, preset), true);
  assert.equal(isPresetModified({ ...initialConfig, penaltyCap: null }, preset), true);
  assert.equal(
    isPresetModified(
      { ...initialConfig, rules: [{ ...initialConfig.rules![0], enabled: false }] },
      preset,
    ),
    true,
  );
  assert.equal(
    isPresetModified(
      { ...initialConfig, individualAdjustments: { 10: { bonus: 600_000 } } },
      preset,
    ),
    true,
  );
});

test('serializePresets / deserializePresets round-trip cleanly and recover from partial corruption', () => {
  const p1 = createPreset(
    'Alpha Preset',
    createDefaultPayoutConfig({ mode: 'percentage', weights: { warHits: 80, respect: 20 } }),
    { id: 'alpha', now: '2026-12-20T00:00:00.000Z' },
  );
  const p2 = createPreset(
    'Flat Preset',
    createDefaultPayoutConfig({ mode: 'flat-rate', flatRates: { warHits: 1_500_000 } }),
    { id: 'flat', now: '2026-12-20T00:01:00.000Z' },
  );

  const json = serializePresets([p1, p2]);
  const restored = deserializePresets(json);
  assert.deepEqual(restored.errors, []);
  assert.equal(restored.presets.length, 2);
  assert.equal(isPresetModified(p1.config, restored.presets[0]), false);
  assert.equal(isPresetModified(p2.config, restored.presets[1]), false);

  // Corrupt JSON does not throw
  const badJson = deserializePresets('{not-json');
  assert.equal(badJson.presets.length, 0);
  assert.equal(badJson.errors.length, 1);

  // Mixed valid and corrupt entries recovers valid ones
  const mixed = deserializePresets(
    JSON.stringify({
      version: 1,
      presets: [p1, { id: '', name: 'Bad' }, { id: 'alpha', name: 'Dup', config: p1.config }],
    }),
  );
  assert.equal(mixed.presets.length, 1);
  assert.equal(mixed.presets[0].id, 'alpha');
  assert.equal(mixed.errors.length, 2);
});

test('serializeDraft / deserializeDraft round-trip full draft config safely', () => {
  const draft = {
    version: 1 as const,
    savedAt: '2026-12-20T12:00:00.000Z',
    activePresetId: 'alpha',
    config: createDefaultPayoutConfig({
      mode: 'flat-rate',
      grossBudget: 75_000_000,
      expenses: 5_000_000,
      flatRates: { warHits: 750_000 },
      minAttacksRequired: 3,
    }),
  };

  const restored = deserializeDraft(serializeDraft(draft));
  assert.ok(restored);
  assert.equal(restored.activePresetId, 'alpha');
  assert.equal(restored.config.grossBudget, 75_000_000);
  assert.equal(restored.config.expenses, 5_000_000);
  assert.equal(restored.config.flatRates.warHits, 750_000);

  assert.equal(deserializeDraft('not-json'), null);
  assert.equal(deserializeDraft(null), null);
});
