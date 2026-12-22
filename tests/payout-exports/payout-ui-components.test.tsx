import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  calculatePayouts,
  createDefaultPayoutConfig,
  type PayoutMemberMetrics,
} from '../../src/lib/payout-engine';
import { createPreset } from '../../src/lib/payout-presets';
import { createShareableSnapshot } from '../../src/lib/share-snapshot';
import { evaluateWarAchievementsFromPayout } from '../../src/lib/war-achievements';
import { PayoutAllocationBar } from '../../src/components/war/PayoutAllocationBar';
import { PayoutRulesEditor } from '../../src/components/war/PayoutRulesEditor';
import { PayoutShareModal } from '../../src/components/war/PayoutShareModal';
import {
  SharedSnapshotView,
  sortSharedMembers,
} from '../../src/components/war/SharedSnapshotView';
import { WarAchievementsGrid } from '../../src/components/war/WarAchievementsGrid';

const sampleMembers: PayoutMemberMetrics[] = [
  {
    memberId: 101,
    memberName: 'Adolin',
    warHits: 20,
    respect: 95.4,
    outsideHits: 1,
    verifiedAssists: 2,
    unverifiedAssists: 1,
    warLosses: 1,
    mugs: 3,
    hospitalizations: 12,
    friendlyRevives: 0,
    enemyRevives: 0,
    defensiveHosps: 1,
    avgFairFight: 2.6,
    lossesTaken: 1,
  },
  {
    memberId: 202,
    memberName: 'Shallan',
    warHits: 10,
    respect: 40.0,
    outsideHits: 8,
    verifiedAssists: 6,
    unverifiedAssists: 2,
    warLosses: 3,
    mugs: 0,
    hospitalizations: 4,
    friendlyRevives: 3,
    enemyRevives: 0,
    defensiveHosps: 0,
    avgFairFight: 2.1,
    lossesTaken: 2,
  },
  {
    memberId: 303,
    memberName: 'Lift',
    warHits: 1,
    respect: 2.5,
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

test('PayoutAllocationBar renders Performance, Bonuses, Penalties, capped penalty indicator, and non-sticky default layout', () => {
  const config = createDefaultPayoutConfig({
    grossBudget: 20_000_000,
    expenses: 2_000_000,
    penaltyCap: { type: 'fixed', value: 500_000 },
    rules: [
      {
        id: 'pen-1',
        enabled: true,
        metric: 'warLosses',
        operator: '>=',
        threshold: 3,
        effect: 'penalty',
        amountType: 'fixed',
        amount: 1_500_000,
      },
    ],
    individualAdjustments: {
      101: { bonus: 1_000_000 },
    },
  });
  const result = calculatePayouts(sampleMembers, config);

  const html = renderToStaticMarkup(
    createElement(PayoutAllocationBar, {
      allocationBar: result.allocationBar,
      budget: result.budget,
      paidCount: 1,
      payableCount: 2,
      onExportExcel: () => {},
      onShareResults: () => {},
    }),
  );

  assert.ok(html.includes('Budget Allocation'));
  assert.ok(html.includes('Paid: 1 / 2'));
  assert.ok(html.includes('Export Excel'));
  assert.ok(html.includes('Share Results'));
  assert.equal(html.includes('Reset to defaults'), false);
  assert.equal(html.includes('sticky top-0 z-20'), false);
  assert.ok(html.includes('Performance:'));
  assert.ok(html.includes('Bonuses:'));
  assert.ok(html.includes('Penalties:'));
  assert.ok(html.includes('capped -$1,000,000'));

  // Backwards-compatible opt-in sticky prop & optional reset button
  const stickyHtml = renderToStaticMarkup(
    createElement(PayoutAllocationBar, {
      allocationBar: result.allocationBar,
      budget: result.budget,
      sticky: true,
      onResetDefaults: () => {},
    }),
  );
  assert.ok(stickyHtml.includes('sticky top-0 z-20'));
  assert.ok(stickyHtml.includes('Reset to defaults'));
});

test('PayoutAllocationBar keeps 10-figure legend amounts and labels non-breaking and untruncated', () => {
  const config = createDefaultPayoutConfig({
    grossBudget: 1_000_000_000,
    expenses: 200_000_000,
    individualAdjustments: {
      101: { bonus: 1_000_000 },
    },
  });
  const result = calculatePayouts(sampleMembers, config);

  const html = renderToStaticMarkup(
    createElement(PayoutAllocationBar, {
      allocationBar: result.allocationBar,
      budget: result.budget,
      paidCount: 0,
      payableCount: 3,
    }),
  );

  // Uses responsive flex-wrap legend rather than cramped 5-column grid or truncated labels
  assert.ok(html.includes('flex flex-wrap items-center'));
  assert.equal(html.includes('sm:grid-cols-5'), false);
  assert.equal(html.includes('theme-text-muted truncate'), false);

  // Dollar amounts and percentages stay non-breaking with tabular numerals
  assert.match(html, /class="[^"]*ledger-num tabular-nums whitespace-nowrap[^"]*">\$799,000,000<\/strong>/);
  assert.match(html, /class="[^"]*ledger-num tabular-nums whitespace-nowrap[^"]*">\(99\.9%\)<\/span>/);
  assert.match(html, /class="[^"]*ledger-num tabular-nums whitespace-nowrap[^"]*">\+\$1,000,000<\/strong>/);
  assert.match(html, /class="[^"]*ledger-num tabular-nums whitespace-nowrap[^"]*">\$800,000,000<\/strong>/);
  assert.match(html, /class="[^"]*ledger-num tabular-nums whitespace-nowrap[^"]*">\/ \$800,000,000<\/span>/);
});

test('PayoutRulesEditor renders decimal rule summary without floating-point noise and shows preset dirty badge', () => {
  const preset = createPreset('RW Standard', createDefaultPayoutConfig({ grossBudget: 10_000_000 }), {
    id: 'preset-std',
    now: '2026-12-20T12:00:00.000Z',
  });

  const html = renderToStaticMarkup(
    createElement(PayoutRulesEditor, {
      minAttacksRequired: 5,
      minAttacksMetric: 'warHits',
      penaltyCap: { type: 'percent', value: 25 },
      rules: [
        {
          id: 'r1',
          name: 'Respect Rate Bonus',
          enabled: true,
          metric: 'respectPerHit',
          operator: '>=',
          threshold: 0.1 + 0.2 + 0.9, // 1.2000000000000002 in IEEE 754
          effect: 'bonus',
          amountType: 'fixed',
          amount: 1_500_000,
        },
      ],
      presets: [preset],
      activePresetId: 'preset-std',
      isPresetDirty: true,
      draftStatusText: 'Draft auto-saved at 12:05:00 TCT',
      onMinAttacksChange: () => {},
      onPenaltyCapChange: () => {},
      onRulesChange: () => {},
      onSelectPreset: () => {},
      onSavePreset: () => {},
      onDeletePreset: () => {},
      onResetDefaults: () => {},
    }),
  );

  assert.match(html, /Modified from [“"]RW Standard[”"]/);
  assert.ok(html.includes('Update Preset'));
  assert.ok(html.includes('Draft auto-saved at 12:05:00 TCT'));
  assert.ok(html.includes('+$1,500,000 bonus when Respect per Hit is at least 1.2'));
  assert.equal(html.includes('1.2000000000000002'), false);
  // Fixed-dollar rule amount input formats with commas
  assert.ok(html.includes('value="1,500,000"'));
});

test('WarAchievementsGrid renders all 8 achievement cards, clean empty states, and Slackers card with Hide Slackers toggle', () => {
  const config = createDefaultPayoutConfig({
    grossBudget: 10_000_000,
    minAttacksRequired: 5,
  });
  const result = calculatePayouts(sampleMembers, config);
  const achievements = evaluateWarAchievementsFromPayout(result);

  const html = renderToStaticMarkup(
    createElement(WarAchievementsGrid, {
      achievements,
      slackers: result.slackers,
      minAttacksRequired: 5,
      hideSlackers: false,
      onToggleHideSlackers: () => {},
    }),
  );

  for (const title of [
    'The Respected',
    'The Warmonger',
    'The Vigilante',
    'The Wingman',
    'The Hospitalizer',
    'The Mugger',
    'The Glass Cannon',
    'The Treasurer',
  ]) {
    assert.ok(html.includes(title), `Missing achievement card: ${title}`);
  }
  assert.ok(html.includes('Slackers'));
  assert.ok(html.includes('1 non-qualifying'));
  assert.ok(html.includes('Lift'));
  assert.ok(html.includes('Hide Slackers'));

  // Empty roster renders clean empty-state text for all 8 cards
  const emptyResult = calculatePayouts([], config);
  const emptyAchievements = evaluateWarAchievementsFromPayout(emptyResult);
  const emptyHtml = renderToStaticMarkup(
    createElement(WarAchievementsGrid, {
      achievements: emptyAchievements,
      slackers: [],
      minAttacksRequired: 5,
      hideSlackers: false,
    }),
  );
  assert.ok(emptyHtml.includes('0 of 8 awarded'));
  assert.ok(emptyHtml.includes('No member earned respect this war.'));
  assert.ok(emptyHtml.includes('No member received a positive payout.'));
});

test('PayoutShareModal renders vault-payment reminder when unpaid members exist and enforces client-only privacy copy', () => {
  const config = createDefaultPayoutConfig({ grossBudget: 10_000_000 });
  const result = calculatePayouts(sampleMembers, config);
  const snapshot = createShareableSnapshot({
    warSummary: { factionId: 55523, factionName: 'Bridge Four', opposingFactionName: 'Voidbringers' },
    config,
    result,
  });

  const html = renderToStaticMarkup(
    createElement(PayoutShareModal, {
      open: true,
      snapshot,
      unpaidCount: 2,
      totalPayableCount: 3,
      unpaidCash: 6_500_000,
      onClose: () => {},
      onPreviewSnapshot: () => {},
    }),
  );

  assert.ok(html.includes('Share Read-Only Payout Results'));
  assert.ok(html.includes('Your Torn API key is never included'));
  assert.ok(html.includes('Vault Payment Reminder: 2 of 3 payable members still unpaid ($6,500,000 remaining)'));
  // Unpaid reminder unchecked: shows plain-English prompt instead of stuck loading spinner text
  assert.equal(html.includes('Creating your share link…'), false);
  assert.ok(html.includes('Check the box above'));
  // Single crisp copy button (no duplicate Share/Copy + Copy Link pair)
  assert.ok(html.includes('Copy Share Link'));
  assert.equal(html.includes('Share / Copy Link'), false);
  // Plain-English backup download & bordered Preview button
  assert.ok(html.includes('Download Backup File'));
  assert.equal(html.includes('Download JSON'), false);
  assert.ok(html.includes('Preview Read-Only View'));
  assert.match(html, /class="btn btn-outline btn-sm min-h-11[^"]*"[^>]*>Preview Read-Only View/);
});

test('SharedSnapshotView renders collapsible breakdown, allocation visual, Hide Slackers filter, and sortSharedMembers sorts deterministically', () => {
  const config = createDefaultPayoutConfig({
    grossBudget: 10_000_000,
    expenses: 1_000_000,
    minAttacksRequired: 5,
  });
  const result = calculatePayouts(sampleMembers, config);
  const snapshot = createShareableSnapshot({
    warSummary: {
      factionId: 55523,
      factionName: 'Bridge Four',
      opposingFactionName: 'Voidbringers',
      warId: 7788,
    },
    payoutCutoffTct: '2026-12-20 15:00:00 TCT',
    selectedChains: [{ chainId: 404, label: 'Chain A', countedHits: 31, fullChainHits: 40 }],
    config,
    result,
  });

  // Sorting checks
  const byNameAsc = sortSharedMembers(result.members, 'memberName', 'asc');
  assert.deepEqual(
    byNameAsc.map(m => m.memberName),
    ['Adolin', 'Lift', 'Shallan'],
  );
  const byPayoutDesc = sortSharedMembers(result.members, 'finalPayout', 'desc');
  assert.equal(byPayoutDesc[0].memberName, 'Adolin');
  assert.equal(byPayoutDesc[2].memberName, 'Lift');

  // With defaultHideSlackers=true, Lift (slacker) is hidden from the main table
  const hiddenHtml = renderToStaticMarkup(
    createElement(SharedSnapshotView, {
      snapshot,
      defaultBreakdownOpen: true,
      defaultHideSlackers: true,
    }),
  );
  assert.ok(hiddenHtml.includes('READ-ONLY SNAPSHOT'));
  assert.ok(hiddenHtml.includes('Bridge Four vs. Voidbringers'));
  assert.ok(hiddenHtml.includes('2026-12-20 15:00:00 TCT'));
  assert.ok(hiddenHtml.includes('Chain A'));
  assert.ok(hiddenHtml.includes('Showing <strong>2</strong> of 3 members'));
  assert.ok(hiddenHtml.includes('Payout Breakdown &amp; Rules'));
});
