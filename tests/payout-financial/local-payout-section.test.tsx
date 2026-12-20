import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const ui: any = await import('../../src/components/war/LocalPayoutSection.tsx').catch(() => ({}));

const roster = [
  { attackerId: 101, member: 'Adolin', effectiveShares: 1.5 },
  { attackerId: 202, member: 'Shallan', effectiveShares: 0.5 },
  { attackerId: 303, member: 'Lift', effectiveShares: 0 },
];

test('normalizeLocalPayoutState hydrates SavedPayoutState-compatible drafts cleanly', () => {
  assert.equal(typeof ui.normalizeLocalPayoutState, 'function');
  const empty = ui.normalizeLocalPayoutState(null);
  assert.deepEqual(empty, {
    financial: {
      gross: '0',
      expenses: '0',
      factionPercent: '0',
      customCutPercent: '0',
      customCutLabel: '',
      preferredFactionBase: 'after-expenses',
    },
    overrides: {},
    bonuses: {},
    enabledByMemberId: {},
    paidByMemberId: {},
  });

  const hydrated = ui.normalizeLocalPayoutState({
    financial: {
      gross: 1000000,
      expenses: 100000,
      factionPercent: 10,
      customCutPercent: 5,
      customCutLabel: 'Alliance cut',
      preferredFactionBase: 'gross',
    },
    overrides: { '101': 500000, '202': null },
    bonuses: {
      '303': { enabled: true, amount: 25000 },
      '202': { receivesBonus: true, bonusCash: 5000 },
    },
    enabledByMemberId: { '101': true, '202': false },
    paidByMemberId: { '101': true },
  });
  assert.deepEqual(hydrated.financial, {
    gross: '1000000',
    expenses: '100000',
    factionPercent: '10',
    customCutPercent: '5',
    customCutLabel: 'Alliance cut',
    preferredFactionBase: 'gross',
  });
  assert.deepEqual(hydrated.overrides, { '101': '500000' });
  assert.deepEqual(hydrated.bonuses, {
    '303': { enabled: true, amount: '25000' },
    '202': { enabled: true, amount: '5000' },
  });
  assert.deepEqual(hydrated.enabledByMemberId, { '101': true, '202': false });
  assert.deepEqual(hydrated.paidByMemberId, { '101': true });
});

test('evaluateLocalPayout recalculates live when financial inputs, overrides, bonuses, toggles, or roster shares change', () => {
  assert.equal(typeof ui.evaluateLocalPayout, 'function');
  const state = ui.normalizeLocalPayoutState({
    financial: {
      gross: '1000000',
      expenses: '100000',
      factionPercent: '20',
      customCutPercent: '10',
      customCutLabel: 'Alliance fee',
      preferredFactionBase: 'after-expenses',
    },
    bonuses: { '303': { enabled: true, amount: '30000' } },
    paidByMemberId: { '101': true },
  });

  const initial = ui.evaluateLocalPayout(55523, roster, state);
  assert.equal(initial.error, null);
  assert.ok(initial.breakdown);
  assert.equal(initial.breakdown.customCutLabel, 'Alliance fee');
  assert.equal(initial.breakdown.customCutCash, 90000);
  assert.equal(initial.breakdown.factionCutCash, 180000);
  assert.equal(initial.breakdown.budgetCash, 630000);
  assert.equal(initial.breakdown.sharePoolCash, 600000);
  assert.deepEqual(
    initial.breakdown.distribution.map((r: any) => [r.memberId, r.amount]),
    [[101, 450000], [202, 150000], [303, 30000]],
  );
  assert.equal(initial.paidCount, 1);
  assert.equal(initial.eligibleCount, 3);

  // Live recalculation when scoring rules change effectiveShares
  const updatedRoster = [
    { attackerId: 101, member: 'Adolin', effectiveShares: 1 },
    { attackerId: 202, member: 'Shallan', effectiveShares: 1 },
    { attackerId: 303, member: 'Lift', effectiveShares: 0 },
  ];
  const rescored = ui.evaluateLocalPayout(55523, updatedRoster, state);
  assert.deepEqual(
    rescored.breakdown.distribution.map((r: any) => [r.memberId, r.amount]),
    [[101, 300000], [202, 300000], [303, 30000]],
  );

  // Disabling a member excludes their shares and bonuses cleanly without validation errors
  const disabledState = {
    ...state,
    overrides: { '202': '9999999' },
    bonuses: { ...state.bonuses, '202': { enabled: true, amount: '50000' } },
    enabledByMemberId: { '202': false },
  };
  const withDisabled = ui.evaluateLocalPayout(55523, updatedRoster, disabledState);
  assert.equal(withDisabled.error, null);
  assert.deepEqual(
    withDisabled.breakdown.distribution.map((r: any) => [r.memberId, r.enabled, r.amount]),
    [[101, true, 600000], [202, false, 0], [303, true, 30000]],
  );
  assert.equal(withDisabled.eligibleCount, 2);

  // Overrides exceeding share pool surface an inline validation error and flag hasOverrides
  const excessiveOverride = ui.evaluateLocalPayout(55523, roster, {
    ...state,
    overrides: { '101': '700000' },
  });
  assert.equal(excessiveOverride.breakdown, null);
  assert.equal(excessiveOverride.hasOverrides, true);
  assert.match(excessiveOverride.error, /cash for shares/i);
});

test('copyPlainPayoutAmount copies exact integer string without formatting', async () => {
  assert.equal(typeof ui.copyPlainPayoutAmount, 'function');
  const copied: string[] = [];
  const ok = await ui.copyPlainPayoutAmount(1250000, {
    async writeText(text: string) { copied.push(text); },
  });
  assert.equal(ok, true);
  assert.deepEqual(copied, ['1250000']);
  assert.equal(await ui.copyPlainPayoutAmount(1250000, undefined), false);
});

test('LocalPayoutSection renders KPIs, breakdown, Torn quick links, Copy $, Paid checkboxes, and storage notice', () => {
  assert.equal(typeof ui.LocalPayoutSection, 'function');
  const html = renderToStaticMarkup(createElement(ui.LocalPayoutSection, {
    factionId: 55523,
    roster,
    storageOptedIn: false,
    initialState: {
      financial: {
        gross: '1000000',
        expenses: '100000',
        factionPercent: '10',
        customCutPercent: '5',
        customCutLabel: 'Alliance cut',
        preferredFactionBase: 'after-expenses',
      },
      bonuses: { '303': { enabled: true, amount: '15000' } },
      paidByMemberId: { '101': true },
    },
  }));

  for (const snippet of [
    'Cache sales ($)',
    'Faction cut base',
    'Alliance cut (5%)',
    'Budget',
    'Per-Share',
    'Remainder',
    '1 / 3 paid',
    'Reset overrides',
    'https://www.torn.com/profiles.php?XID=101',
    'https://www.torn.com/profiles.php?XID=202',
    'https://www.torn.com/profiles.php?XID=303',
    'target="_blank"',
    'rel="noopener noreferrer"',
    'Copy $',
    'Mark Adolin as paid',
    'in-memory',
  ]) {
    assert.ok(html.includes(snippet), `Missing expected markup: ${snippet}`);
  }
  assert.equal(html.includes('RA cut'), false);

  const optedInHtml = renderToStaticMarkup(createElement(ui.LocalPayoutSection, {
    factionId: 55523,
    roster,
    storageOptedIn: true,
    initialState: { financial: { gross: '1000' } },
  }));
  assert.equal(optedInHtml.includes('in-memory'), false);
});

test('LocalPayoutSection renders inline validation error when pool is empty or overrides exceed pool', () => {
  const emptyPoolHtml = renderToStaticMarkup(createElement(ui.LocalPayoutSection, {
    factionId: 12345,
    roster,
  }));
  assert.ok(emptyPoolHtml.includes('role="alert"'));
  assert.ok(emptyPoolHtml.includes('Not enough money is left to pay members'));

  const overrideErrorHtml = renderToStaticMarkup(createElement(ui.LocalPayoutSection, {
    factionId: 12345,
    roster,
    initialState: {
      financial: { gross: '1000' },
      overrides: { '101': '2000' },
    },
  }));
  assert.ok(overrideErrorHtml.includes('role="alert"'));
  assert.ok(overrideErrorHtml.includes('cash for shares'));
  assert.ok(overrideErrorHtml.includes('Reset overrides'));
});
