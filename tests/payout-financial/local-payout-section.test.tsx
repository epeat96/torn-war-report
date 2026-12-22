import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createDefaultPayoutConfig, calculatePayouts } from '../../src/lib/payout-engine';
import { createShareableSnapshot } from '../../src/lib/share-snapshot';
import { evaluateWarAchievementsFromPayout } from '../../src/lib/war-achievements';

const ui: any = await import('../../src/components/war/LocalPayoutSection.tsx').catch(() => ({}));

const roster = [
  { attackerId: 101, member: 'Adolin', validScore: 30 },
  { attackerId: 202, member: 'Shallan', validScore: 10 },
  { attackerId: 303, member: 'Lift', validScore: 0 },
];

const richMemberMetrics = [
  {
    memberId: 101,
    memberName: 'Adolin',
    warHits: 20,
    respect: 84.5,
    outsideHits: 2,
    verifiedAssists: 3,
    unverifiedAssists: 1,
    warLosses: 1,
    mugs: 2,
    hospitalizations: 15,
    friendlyRevives: 0,
    enemyRevives: 0,
    defensiveHosps: 1,
    avgFairFight: 2.75,
    lossesTaken: 1,
  },
  {
    memberId: 202,
    memberName: 'Shallan',
    warHits: 10,
    respect: 35.5,
    outsideHits: 5,
    verifiedAssists: 4,
    unverifiedAssists: 0,
    warLosses: 2,
    mugs: 0,
    hospitalizations: 7,
    friendlyRevives: 2,
    enemyRevives: 0,
    defensiveHosps: 0,
    avgFairFight: 2.1,
    lossesTaken: 2,
  },
  {
    memberId: 303,
    memberName: 'Lift',
    warHits: 1,
    respect: 2.0,
    outsideHits: 0,
    verifiedAssists: 0,
    unverifiedAssists: 0,
    warLosses: 0,
    mugs: 0,
    hospitalizations: 0,
    friendlyRevives: 0,
    enemyRevives: 0,
    defensiveHosps: 0,
    avgFairFight: 1.0,
    lossesTaken: 0,
  },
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

test('openBulkVaultLinksInTabs opens unpaid links and accurately detects popup blocking', () => {
  const sampleLinks = [
    {
      memberId: 101,
      memberName: 'Adolin',
      amount: 500000,
      formattedAmount: '$500,000',
      url: 'https://www.torn.com/factions.php?step=your#/tab=controls&option=give-to-user&addMoneyTo=101&money=500000',
      action: 'add-to-vault' as const,
    },
    {
      memberId: 202,
      memberName: 'Shallan',
      amount: 250000,
      formattedAmount: '$250,000',
      url: 'https://www.torn.com/factions.php?step=your#/tab=controls&option=give-to-user&addMoneyTo=202&money=250000',
      action: 'add-to-vault' as const,
    },
  ];

  // All tabs allowed
  const openedUrls: string[] = [];
  const allowedResult = ui.openBulkVaultLinksInTabs(sampleLinks, (url: string) => {
    openedUrls.push(url);
    return {} as Window;
  });
  assert.equal(allowedResult.attempted, 2);
  assert.equal(allowedResult.opened, 2);
  assert.equal(allowedResult.blocked, 0);
  assert.equal(allowedResult.popupBlocked, false);
  assert.equal(openedUrls.length, 2);

  // Second tab blocked by browser popup blocker (returns null)
  let callIndex = 0;
  const blockedResult = ui.openBulkVaultLinksInTabs(sampleLinks, () => {
    callIndex += 1;
    return callIndex === 1 ? ({} as Window) : null;
  });
  assert.equal(blockedResult.attempted, 2);
  assert.equal(blockedResult.opened, 1);
  assert.equal(blockedResult.blocked, 1);
  assert.equal(blockedResult.popupBlocked, true);
});

test('derivePayoutMembers maps legacy roster, MemberAttackMetrics, and PayoutMemberMetrics cleanly', () => {
  const fromRoster = ui.derivePayoutMembers(roster, undefined, { '202': false });
  assert.equal(fromRoster.length, 3);
  assert.equal(fromRoster[0].memberId, 101);
  assert.equal(fromRoster[0].warHits, 30);
  assert.equal(fromRoster[1].excluded, true);

  const fromAttackMetrics = ui.derivePayoutMembers(
    roster,
    [
      {
        attackerId: 101,
        member: 'Adolin',
        rank: 'Captain',
        total: 12,
        totalValid: 10,
        totalInvalid: 2,
        inside: 8,
        warWins: 7,
        verifiedAssists: 2,
        unverifiedAssists: 1,
        warLosses: 1,
        validOutside: 2,
        invalidOutside: 0,
        defensiveHosps: 1,
        defensiveRevives: 3,
        offensiveRevives: 1,
        validScore: 15,
        deviationPct: 10,
        losses: 2,
      },
    ],
    {},
  );
  assert.equal(fromAttackMetrics[0].warHits, 7);
  assert.equal(fromAttackMetrics[0].outsideHits, 2);
  assert.equal(fromAttackMetrics[0].verifiedAssists, 2);
  assert.equal(fromAttackMetrics[0].friendlyRevives, 3);
  assert.equal(fromAttackMetrics[0].enemyRevives, 1);
  // Legacy snapshot with NO respect fields falls back to validScore
  assert.equal(fromAttackMetrics[0].respect, 15);
});

test('derivePayoutMembers uses real totalRespect instead of validScore for Respect payouts and The Respected', () => {
  const attackMembersWithRespect = [
    {
      attackerId: 101,
      member: 'RespectLeader',
      rank: 'Captain',
      total: 20,
      totalValid: 20,
      totalInvalid: 0,
      inside: 20,
      warWins: 20,
      warLosses: 0,
      validOutside: 0,
      invalidOutside: 0,
      defensiveHosps: 0,
      defensiveRevives: 0,
      offensiveRevives: 0,
      validScore: 40, // Lower score than Member B, but HIGHER real respect
      totalRespect: 196.93,
      warRespect: 180.43,
      chainBonusRespect: 16.5,
      outsideRespect: 0,
      deviationPct: 0,
      losses: 2,
    },
    {
      attackerId: 202,
      member: 'ScoreLeader',
      rank: 'Member',
      total: 20,
      totalValid: 20,
      totalInvalid: 0,
      inside: 20,
      warWins: 20,
      warLosses: 0,
      validOutside: 0,
      invalidOutside: 0,
      defensiveHosps: 0,
      defensiveRevives: 0,
      offensiveRevives: 0,
      validScore: 95, // Higher score than Member A, but LOWER real respect
      totalRespect: 133.96,
      warRespect: 133.96,
      chainBonusRespect: 0,
      outsideRespect: 0,
      deviationPct: 0,
      losses: 1,
    },
    {
      attackerId: 303,
      member: 'ZeroRespectHelper',
      rank: 'Member',
      total: 0,
      totalValid: 0,
      totalInvalid: 0,
      inside: 0,
      warWins: 0,
      warLosses: 0,
      validOutside: 0,
      invalidOutside: 0,
      defensiveHosps: 0,
      defensiveRevives: 2,
      offensiveRevives: 0,
      validScore: 15, // Non-zero score, but 0 real respect — must stay 0!
      totalRespect: 0,
      warRespect: 0,
      chainBonusRespect: 0,
      outsideRespect: 0,
      deviationPct: 0,
      losses: 0,
    },
  ];

  const derived = ui.derivePayoutMembers(roster, attackMembersWithRespect, {});
  assert.equal(derived[0].respect, 196.93);
  assert.equal(derived[1].respect, 133.96);
  assert.equal(derived[2].respect, 0);

  // Default 60% War Hits / 40% Respect split over $10,000,000
  const cfg = createDefaultPayoutConfig({ grossBudget: 10_000_000, expenses: 0 });
  const payout = calculatePayouts(derived, cfg);
  const memberA = payout.members.find(m => m.memberId === 101)!;
  const memberB = payout.members.find(m => m.memberId === 202)!;
  const memberC = payout.members.find(m => m.memberId === 303)!;

  // Equal War Hits (20 vs 20 -> $3,000,000 each), Respect split strictly by 196.93 vs 133.96
  const expectedRespectA = Math.round((4_000_000 * 196.93) / (196.93 + 133.96));
  assert.ok(memberA.finalPayout > memberB.finalPayout);
  assert.ok(Math.abs(memberA.finalPayout - (3_000_000 + expectedRespectA)) <= 1);
  assert.equal(memberC.finalPayout, 0);

  // The Respected must be awarded to RespectLeader with 196.93 respect (NOT ScoreLeader with 95 validScore)
  const achievements = evaluateWarAchievementsFromPayout(payout);
  const respected = achievements.find(a => a.id === 'the-respected')!;
  assert.equal(respected.awarded, true);
  assert.equal(respected.winner?.memberName, 'RespectLeader');
  assert.equal(respected.formattedValue, '196.93 respect');

  // Also supports summing warRespect + chainBonusRespect + outsideRespect when totalRespect is omitted
  const componentRespect = ui.derivePayoutMembers(
    roster,
    [
      {
        ...attackMembersWithRespect[0],
        totalRespect: undefined,
        warRespect: 100.25,
        chainBonusRespect: 25.5,
        outsideRespect: 4.25,
      },
    ],
    {},
  );
  assert.equal(componentRespect[0].respect, 130);
});

test('buildPayoutWarScopeKey and resolveInitialStateForWar isolate payout drafts across different wars', () => {
  assert.equal(
    ui.buildPayoutWarScopeKey(55523, { warId: 54830 }),
    '55523:war:54830',
  );
  assert.equal(
    ui.buildPayoutWarScopeKey(55523, { warId: 44445 }),
    '55523:war:44445',
  );
  assert.notEqual(
    ui.buildPayoutWarScopeKey(55523, { from: 1700000000, to: 1700100000 }),
    ui.buildPayoutWarScopeKey(55523, { from: 1700200000, to: 1700300000 }),
  );

  const warADraft = {
    factionId: 55523,
    warId: 54830,
    financial: { gross: '50000000', expenses: '0', factionPercent: '0', preferredFactionBase: 'after-expenses' as const },
    engineConfig: { mode: 'flat-rate' as const, minAttacksRequired: 5 },
  };

  // Same war accepts draft
  assert.equal(ui.resolveInitialStateForWar(55523, { warId: 54830 }, warADraft), warADraft);
  // Different war rejects stale War A draft so Flat Rate / Min Attacks never leak into War B
  assert.equal(ui.resolveInitialStateForWar(55523, { warId: 44445 }, warADraft), null);
  // Different faction rejects stale draft
  assert.equal(ui.resolveInitialStateForWar(99999, { warId: 54830 }, warADraft), null);
});

test('LocalPayoutSection renders dual-mode Percentage UI, Gross-Expenses=Net, Vault links, Presets, Achievements, and storage notice', () => {
  assert.equal(typeof ui.LocalPayoutSection, 'function');
  const html = renderToStaticMarkup(createElement(ui.LocalPayoutSection, {
    factionId: 55523,
    roster,
    memberMetrics: richMemberMetrics,
    storageOptedIn: false,
    initialState: {
      financial: {
        gross: '1000000',
        expenses: '100000',
      },
      bonuses: { '303': { enabled: true, amount: '15000' } },
      paidByMemberId: { '101': true },
      engineConfig: {
        minAttacksRequired: 5,
      },
    },
  }));

  for (const snippet of [
    'War Payouts',
    'Gross Budget ($)',
    'Expenses ($)',
    'Net Distributable Budget',
    '$900,000',
    'War Reward Valuation Helper',
    'Percentage Mode (%)',
    'Flat Rate Mode ($)',
    'Total Weight: 100% (100% Balanced)',
    'Named Payout Presets',
    'Budget Allocation',
    'Export Excel',
    'Share Results',
    'Reset to defaults',
    'Torn Faction Vault Payments',
    '1 / 2 paid',
    'Copy all links (1)',
    'Open all in tabs (1)',
    'Add to Vault',
    'https://www.torn.com/factions.php?step=your#/tab=controls&amp;option=give-to-user&amp;addMoneyTo=101&amp;money=',
    'https://www.torn.com/profiles.php?XID=101',
    'target="_blank"',
    'rel="noopener noreferrer"',
    'Copy $',
    'Mark Adolin as paid',
    'Slackers',
    'Hide Slackers',
    'The Respected',
    'The Warmonger',
    'The Treasurer',
    'clear when you leave',
    'whitespace-nowrap',
    'tabular-nums',
    'min-w-[6.5rem]',
  ]) {
    assert.ok(html.includes(snippet), `Missing expected markup: ${snippet}`);
  }
  assert.doesNotMatch(html, /RA cut|alliance|Per-Share|>Shares</i);
  // Only ONE Reset to defaults control on the Payouts screen (no duplicates in AllocationBar or RulesEditor)
  assert.equal((html.match(/Reset to defaults/g) ?? []).length, 1);
  // Allocation bar must not be sticky by default so it never collides with sticky War Report tabs
  assert.equal(html.includes('sticky top-0 z-20'), false);

  const optedInHtml = renderToStaticMarkup(createElement(ui.LocalPayoutSection, {
    factionId: 55523,
    roster,
    storageOptedIn: true,
    initialState: { financial: { gross: '1000' } },
  }));
  assert.equal(optedInHtml.includes('in-memory'), false);
});

test('LocalPayoutSection renders Flat Rate mode with editable 0-hit metrics and over-budget validation alerts', () => {
  const flatRateHtml = renderToStaticMarkup(createElement(ui.LocalPayoutSection, {
    factionId: 55523,
    roster,
    memberMetrics: richMemberMetrics,
    initialState: {
      financial: { gross: '500000', expenses: '600000' },
      engineConfig: {
        mode: 'flat-rate',
        grossBudget: 500000,
        expenses: 600000,
        flatRates: { warHits: 50000, enemyRevives: 100000 },
      },
    },
  }));

  // Expenses exceed gross + over-budget alerts rendered with role="alert"
  assert.ok(flatRateHtml.includes('role="alert"'));
  assert.ok(flatRateHtml.includes('exceed gross budget'));
  assert.ok(flatRateHtml.includes('Over Budget'));

  // Enemy Revives has 0 hits in richMemberMetrics yet its flat-rate input is still rendered & editable (not disabled)
  assert.match(flatRateHtml, /id="local-payout-metric-enemyRevives"[^>]*value="100000"/);
  assert.doesNotMatch(flatRateHtml, /id="local-payout-metric-enemyRevives"[^>]*disabled/);
});

test('LocalPayoutSection renders SharedSnapshotView when initialSharedSnapshot is provided', () => {
  const cfg = createDefaultPayoutConfig({ grossBudget: 10_000_000, expenses: 1_000_000 });
  const res = calculatePayouts(richMemberMetrics, cfg);
  const snapshot = createShareableSnapshot({
    warSummary: {
      factionId: 55523,
      factionName: 'Bridge Four',
      opposingFactionName: 'Voidbringers',
      warId: 9001,
    },
    config: cfg,
    result: res,
  });

  const html = renderToStaticMarkup(createElement(ui.LocalPayoutSection, {
    factionId: 55523,
    roster,
    initialSharedSnapshot: snapshot,
  }));

  assert.ok(html.includes('READ-ONLY SNAPSHOT'));
  assert.ok(html.includes('Bridge Four vs. Voidbringers'));
  assert.ok(html.includes('Back to Payout Editor'));
  assert.ok(html.includes('Hide Slackers'));
});
