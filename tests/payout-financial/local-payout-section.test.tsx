import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const ui: any = await import('../../src/components/war/LocalPayoutSection.tsx').catch(() => ({}));

const roster = [
  { attackerId: 101, member: 'Adolin', validScore: 30 },
  { attackerId: 202, member: 'Shallan', validScore: 10 },
  { attackerId: 303, member: 'Lift', validScore: 0 },
];

test('normalizeLocalPayoutState hydrates SavedPayoutState-compatible drafts cleanly and ignores deprecated fields', () => {
  assert.equal(typeof ui.normalizeLocalPayoutState, 'function');
  const empty = ui.normalizeLocalPayoutState(null);
  assert.deepEqual(empty, {
    financial: {
      gross: '0',
      expenses: '0',
      factionPercent: '0',
      preferredFactionBase: 'after-expenses',
    },
    overrides: {},
    bonuses: {},
    enabledByMemberId: {},
    paidByMemberId: {},
  });

  // Includes legacy deprecated fields to verify backwards-compatible loading without crashing
  const hydrated = ui.normalizeLocalPayoutState({
    financial: {
      gross: 1000000,
      expenses: 100000,
      factionPercent: 10,
      preferredFactionBase: 'gross',
      legacyCut: 5,
      legacyLabel: 'Old cut',
    } as any,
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

test('evaluateLocalPayout recalculates live when financial inputs, overrides, bonuses, toggles, or roster scores change', () => {
  assert.equal(typeof ui.evaluateLocalPayout, 'function');
  const state = ui.normalizeLocalPayoutState({
    financial: {
      gross: '1000000',
      expenses: '100000',
      factionPercent: '20',
      preferredFactionBase: 'after-expenses',
    },
    bonuses: { '303': { enabled: true, amount: '20000' } },
    paidByMemberId: { '101': true },
  });

  // Gross 1,000,000 - Expenses 100,000 = 900,000 Net; 20% faction cut = 180,000 -> Budget 720,000; Bonus 20,000 -> Pool 700,000
  // Adolin 30/40 = 525,000; Shallan 10/40 = 175,000; Lift = 20,000 bonus
  const initial = ui.evaluateLocalPayout(55523, roster, state);
  assert.equal(initial.error, null);
  assert.ok(initial.breakdown);
  assert.equal(initial.breakdown.factionCutCash, 180000);
  assert.equal(initial.breakdown.budgetCash, 720000);
  assert.equal(initial.breakdown.memberPoolCash, 700000);
  assert.deepEqual(
    initial.breakdown.distribution.map((r: any) => [r.memberId, r.amount]),
    [[101, 525000], [202, 175000], [303, 20000]],
  );
  assert.equal(initial.paidCount, 1);
  assert.equal(initial.eligibleCount, 3);

  // Live recalculation when scoring rules change validScore
  const updatedRoster = [
    { attackerId: 101, member: 'Adolin', validScore: 20 },
    { attackerId: 202, member: 'Shallan', validScore: 20 },
    { attackerId: 303, member: 'Lift', validScore: 0 },
  ];
  const rescored = ui.evaluateLocalPayout(55523, updatedRoster, state);
  assert.deepEqual(
    rescored.breakdown.distribution.map((r: any) => [r.memberId, r.amount]),
    [[101, 350000], [202, 350000], [303, 20000]],
  );

  // Disabling a member excludes their score weight and bonuses cleanly without validation errors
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
    [[101, true, 700000], [202, false, 0], [303, true, 20000]],
  );
  assert.equal(withDisabled.eligibleCount, 2);

  // Overrides exceeding member payout pool surface an inline validation error and flag hasOverrides
  const excessiveOverride = ui.evaluateLocalPayout(55523, roster, {
    ...state,
    overrides: { '101': '800000' },
  });
  assert.equal(excessiveOverride.breakdown, null);
  assert.equal(excessiveOverride.hasOverrides, true);
  assert.match(excessiveOverride.error, /cash available for payouts/i);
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
        preferredFactionBase: 'after-expenses',
      },
      bonuses: { '303': { enabled: true, amount: '15000' } },
      paidByMemberId: { '101': true },
    },
  }));

  for (const snippet of [
    'Cache sales ($)',
    'Faction cut base',
    'Budget',
    'Per Score Pt',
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
  assert.doesNotMatch(html, /RA cut|alliance|Per-Share|>Shares</i);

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
  assert.ok(overrideErrorHtml.includes('cash available for payouts'));
  assert.ok(overrideErrorHtml.includes('Reset overrides'));
});
