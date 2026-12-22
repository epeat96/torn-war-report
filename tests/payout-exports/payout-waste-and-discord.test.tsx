import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  calculatePayouts,
  createDefaultPayoutConfig,
  PERFORMANCE_METRIC_LABELS,
  type PayoutMemberMetrics,
} from '../../src/lib/payout-engine';
import { RULE_METRIC_LABELS, type PayoutRule } from '../../src/lib/payout-rules';
import { deserializeDraft, serializeDraft } from '../../src/lib/payout-presets';
import { buildDiscordPayoutSummary } from '../../src/lib/discord-dispatch';
import {
  derivePayoutMembers,
  LocalPayoutSection,
} from '../../src/components/war/LocalPayoutSection';
import type { MemberAttackMetrics } from '../../src/components/war/types';

function makeMembers(): PayoutMemberMetrics[] {
  return [
    {
      memberId: 101,
      memberName: 'Kaladin',
      warHits: 38,
      respect: 196.93,
      outsideHits: 2,
      otherOutsideHits: 0,
      verifiedAssists: 4,
      unverifiedAssists: 1,
      warLosses: 1,
      mugs: 1,
      hospitalizations: 25,
      friendlyRevives: 2,
      enemyRevives: 0,
      outsideRevives: 1,
      defensiveHosps: 3,
      avgFairFight: 2.75,
      lossesTaken: 2,
      armoryXanaxTaken: 4,
    },
    {
      memberId: 202,
      memberName: 'Adolin',
      warHits: 20,
      respect: 98.5,
      outsideHits: 1,
      otherOutsideHits: 7,
      verifiedAssists: 2,
      unverifiedAssists: 0,
      warLosses: 2,
      mugs: 0,
      hospitalizations: 12,
      friendlyRevives: 0,
      enemyRevives: 1,
      outsideRevives: 0,
      defensiveHosps: 0,
      avgFairFight: 2.1,
      lossesTaken: 3,
      armoryXanaxTaken: 9,
    },
    {
      memberId: 303,
      memberName: 'Lift',
      warHits: 2,
      respect: 8.2,
      outsideHits: 0,
      otherOutsideHits: 0,
      verifiedAssists: 5,
      unverifiedAssists: 0,
      warLosses: 0,
      mugs: 0,
      hospitalizations: 0,
      friendlyRevives: 6,
      enemyRevives: 0,
      outsideRevives: 0,
      defensiveHosps: 4,
      avgFairFight: 1.5,
      lossesTaken: 1,
      armoryXanaxTaken: 2,
    },
    {
      memberId: 404,
      memberName: 'Moash',
      warHits: 1,
      respect: 3.0,
      outsideHits: 0,
      otherOutsideHits: 4,
      verifiedAssists: 0,
      unverifiedAssists: 0,
      warLosses: 2,
      mugs: 0,
      hospitalizations: 0,
      friendlyRevives: 0,
      enemyRevives: 0,
      outsideRevives: 0,
      defensiveHosps: 0,
      avgFairFight: 1.1,
      lossesTaken: 4,
      armoryXanaxTaken: 6,
    },
  ];
}

// ── 1. Individual Slacker Overrides ─────────────────────────────────────────

test('slackerOverrideIds unlocks a below-minimum member for payout and manual adjustments while keeping other slackers excluded', () => {
  const members = makeMembers();

  // Without overrides: both Lift (2 hits) and Moash (1 hit) are slackers below minAttacksRequired=5
  const baseConfig = createDefaultPayoutConfig({
    mode: 'flat-rate',
    grossBudget: 100_000_000,
    expenses: 0,
    flatRates: { warHits: 1_000_000 },
    minAttacksRequired: 5,
    individualAdjustments: {
      303: { bonus: 2_500_000, note: 'Excused support reviver' },
      404: { bonus: 500_000 },
    },
  });

  const withoutOverride = calculatePayouts(members, baseConfig);
  assert.deepEqual(
    withoutOverride.slackers.map(m => m.memberName),
    ['Lift', 'Moash'],
  );
  const liftLocked = withoutOverride.members.find(m => m.memberId === 303)!;
  assert.equal(liftLocked.qualified, false);
  assert.equal(liftLocked.isSlacker, true);
  assert.equal(liftLocked.belowMinAttacks, true);
  assert.equal(liftLocked.slackerOverridden, false);
  assert.equal(liftLocked.finalPayout, 0);

  // With slackerOverrideIds: ['303'], Lift is unlocked while Moash remains excluded as a slacker
  const withOverride = calculatePayouts(members, {
    ...baseConfig,
    slackerOverrideIds: ['303'],
  });

  assert.deepEqual(
    withOverride.slackers.map(m => m.memberName),
    ['Moash'],
  );
  const liftUnlocked = withOverride.members.find(m => m.memberId === 303)!;
  const moashLocked = withOverride.members.find(m => m.memberId === 404)!;

  assert.equal(liftUnlocked.belowMinAttacks, true);
  assert.equal(liftUnlocked.slackerOverridden, true);
  assert.equal(liftUnlocked.isSlacker, false);
  assert.equal(liftUnlocked.qualified, true);
  assert.equal(liftUnlocked.performancePay, 2_000_000); // 2 war hits * $1M
  assert.equal(liftUnlocked.individualBonus, 2_500_000);
  assert.equal(liftUnlocked.finalPayout, 4_500_000);

  assert.equal(moashLocked.belowMinAttacks, true);
  assert.equal(moashLocked.slackerOverridden, false);
  assert.equal(moashLocked.isSlacker, true);
  assert.equal(moashLocked.qualified, false);
  assert.equal(moashLocked.finalPayout, 0);

  // Draft serialization preserves slackerOverrideIds and stays backwards-compatible
  const draftJson = serializeDraft({
    version: 1,
    savedAt: '2026-12-22T18:00:00.000Z',
    activePresetId: null,
    config: { ...baseConfig, slackerOverrideIds: ['303'] },
  });
  const restored = deserializeDraft(draftJson);
  assert.ok(restored);
  assert.deepEqual(restored.config.slackerOverrideIds, ['303']);
});

// ── 2. Resource-Waste Rule Metrics & Triggered Rule Breakdown ───────────────

test('otherOutsideHits and armoryXanaxTaken rules compute exact deltas and populate triggeredRules', () => {
  const members = makeMembers();
  const rules: PayoutRule[] = [
    {
      id: 'ff-bonus',
      name: 'Avg Fair Fight Bonus',
      enabled: true,
      metric: 'avgFairFight',
      operator: '>=',
      threshold: 2.5,
      effect: 'bonus',
      amountType: 'fixed',
      amount: 1_000_000,
    },
    {
      id: 'outside-waste-pen',
      name: 'Outside Waste Penalty',
      enabled: true,
      metric: 'otherOutsideHits',
      operator: '>=',
      threshold: 5,
      effect: 'penalty',
      amountType: 'fixed',
      amount: 1_500_000,
    },
    {
      id: 'xanax-waste-pen',
      enabled: true,
      metric: 'armoryXanaxTaken',
      operator: '>=',
      threshold: 8,
      effect: 'penalty',
      amountType: 'fixed',
      amount: 2_000_000,
    },
  ];

  const config = createDefaultPayoutConfig({
    mode: 'flat-rate',
    grossBudget: 100_000_000,
    expenses: 0,
    flatRates: { warHits: 1_000_000 },
    minAttacksRequired: 5,
    rules,
  });

  const result = calculatePayouts(members, config);
  const kaladin = result.members.find(m => m.memberId === 101)!;
  const adolin = result.members.find(m => m.memberId === 202)!;

  // Kaladin: 38M base + 1M Avg Fair Fight Bonus = 39M; 0 otherOutsideHits, 4 xanax -> no penalties
  assert.equal(kaladin.ruleBonus, 1_000_000);
  assert.equal(kaladin.rawRulePenalty, 0);
  assert.equal(kaladin.finalPayout, 39_000_000);
  assert.equal(kaladin.triggeredRules.length, 1);
  assert.deepEqual(
    {
      ruleId: kaladin.triggeredRules[0].ruleId,
      label: kaladin.triggeredRules[0].label,
      delta: kaladin.triggeredRules[0].delta,
    },
    {
      ruleId: 'ff-bonus',
      label: 'Avg Fair Fight Bonus',
      delta: 1_000_000,
    },
  );

  // Adolin: 20M base - 1.5M (otherOutsideHits=7 >= 5) - 2M (armoryXanaxTaken=9 >= 8) = 16.5M
  assert.equal(adolin.ruleBonus, 0);
  assert.equal(adolin.rawRulePenalty, 3_500_000);
  assert.equal(adolin.finalPayout, 16_500_000);
  assert.equal(adolin.triggeredRules.length, 2);
  assert.deepEqual(
    adolin.triggeredRules.map(tr => ({ ruleId: tr.ruleId, label: tr.label, delta: tr.delta })),
    [
      { ruleId: 'outside-waste-pen', label: 'Outside Waste Penalty', delta: -1_500_000 },
      { ruleId: 'xanax-waste-pen', label: 'Armory Xanax Taken Penalty', delta: -2_000_000 },
    ],
  );

  // When Armory Xanax data is omitted (undefined), armoryXanaxTaken safely evaluates as 0
  const noArmoryMembers = members.map(m => ({ ...m, armoryXanaxTaken: undefined }));
  const noArmoryResult = calculatePayouts(noArmoryMembers, config);
  const adolinNoArmory = noArmoryResult.members.find(m => m.memberId === 202)!;
  assert.equal(adolinNoArmory.rawRulePenalty, 1_500_000);
  assert.deepEqual(
    adolinNoArmory.triggeredRules.map(tr => tr.ruleId),
    ['outside-waste-pen'],
  );
});

test('derivePayoutMembers forwards otherOutsideHits, outsideRevives, and armoryXanaxTaken from MemberAttackMetrics', () => {
  const attackMetrics: MemberAttackMetrics[] = [
    {
      attackerId: 101,
      member: 'Kaladin',
      rank: 'Captain',
      total: 30,
      totalValid: 22,
      totalInvalid: 8,
      inside: 20,
      warWins: 20,
      warLosses: 0,
      validOutside: 2,
      invalidOutside: 8,
      outsideNonChainWins: 5,
      outsideLosses: 2,
      outsideAssists: 1,
      totalRespect: 120.5,
      defensiveHosps: 2,
      defensiveRevives: 3,
      offensiveRevives: 1,
      outsideRevives: 4,
      validScore: 40,
      deviationPct: 0,
      losses: 2,
      avgFairFight: 2.6,
      armoryXanaxTotal: 7,
    },
  ];

  const derived = derivePayoutMembers([], attackMetrics, {});
  assert.equal(derived[0].otherOutsideHits, 5);
  assert.equal(derived[0].armoryXanaxTaken, 7);
  assert.equal(derived[0].outsideRevives, 4);
  assert.equal(derived[0].friendlyRevives, 3);
  assert.equal(derived[0].enemyRevives, 1);
  assert.equal(derived[0].defensiveHosps, 2);
});

// ── 3. Cross-Tab Standardized Labels ────────────────────────────────────────

test('payout metric labels match Overview and Charts terminology', () => {
  assert.equal(PERFORMANCE_METRIC_LABELS.defensiveHosps, 'Friendly Hosps');
  assert.equal(PERFORMANCE_METRIC_LABELS.friendlyRevives, 'Defensive Revives');
  assert.equal(PERFORMANCE_METRIC_LABELS.enemyRevives, 'Offensive Revives');

  assert.equal(RULE_METRIC_LABELS.defensiveHosps, 'Friendly Hosps');
  assert.equal(RULE_METRIC_LABELS.friendlyRevives, 'Defensive Revives');
  assert.equal(RULE_METRIC_LABELS.enemyRevives, 'Offensive Revives');
  assert.equal(RULE_METRIC_LABELS.outsideRevives, 'Outside Revives');
  assert.equal(RULE_METRIC_LABELS.otherOutsideHits, 'Other Outside Hits (non-chain)');
  assert.equal(RULE_METRIC_LABELS.armoryXanaxTaken, 'Armory Xanax Taken');
});

// ── 4. Discord Payout Summary Formatter ─────────────────────────────────────

test('buildDiscordPayoutSummary formats TCT war payout summary with budget, mode, rules, and override notes', () => {
  const members = makeMembers();
  const config = createDefaultPayoutConfig({
    mode: 'percentage',
    grossBudget: 250_000_000,
    expenses: 25_000_000,
    weights: { warHits: 60, respect: 40 },
    minAttacksRequired: 5,
    slackerOverrideIds: ['303'],
    rules: [
      {
        id: 'ff-bonus',
        name: 'Avg Fair Fight Bonus',
        enabled: true,
        metric: 'avgFairFight',
        operator: '>=',
        threshold: 2.5,
        effect: 'bonus',
        amountType: 'fixed',
        amount: 1_000_000,
      },
    ],
  });
  const result = calculatePayouts(members, config);

  const summary = buildDiscordPayoutSummary(result, config, {
    factionName: 'Bridge Four',
    opposingFactionName: 'Voidbringers',
    warId: 54830,
    payoutCutoffTct: '2026-12-22 14:00 TCT',
    generatedAt: '2026-12-22T18:15:00.000Z',
  });

  assert.equal(summary.chunks.length, 1);
  assert.equal(summary.chunks[0], summary.fullText);
  assert.ok(summary.fullText.length <= 2000);

  // Header, TCT timestamp, budget, mode
  assert.ok(summary.fullText.includes('WAR PAYOUT SUMMARY'));
  assert.ok(summary.fullText.includes('**Bridge Four** vs. **Voidbringers** · War #54830'));
  assert.ok(summary.fullText.includes('2026-12-22 18:15 TCT'));
  assert.ok(summary.fullText.includes('Payout Cutoff: 2026-12-22 14:00 TCT'));
  assert.equal(summary.fullText.includes('UTC'), false);
  assert.ok(summary.fullText.includes('Gross $250,000,000'));
  assert.ok(summary.fullText.includes('Expenses $25,000,000'));
  assert.ok(summary.fullText.includes('Net Distributable $225,000,000'));
  assert.ok(summary.fullText.includes('Total Paid $225,000,000'));
  assert.ok(summary.fullText.includes('Percentage (War Hits 60% · Respect 40%)'));

  // Ranked member lines with hits, respect, and triggered rule delta
  assert.ok(summary.fullText.includes('1. Kaladin — $'));
  assert.ok(summary.fullText.includes('38 hits · 196.93 respect · Rules: +$1M (Avg Fair Fight Bonus)'));
  assert.ok(summary.fullText.includes('Included via override'));
  assert.ok(summary.fullText.includes('**Included via override (1):** Lift (2/5)'));
  assert.ok(summary.fullText.includes('**Below minimum hits — not paid (1):** Moash (1/5)'));
});

test('buildDiscordPayoutSummary chunks large rosters safely under 2,000 characters with Part indicators', () => {
  const manyMembers: PayoutMemberMetrics[] = Array.from({ length: 75 }, (_, i) => ({
    memberId: 1000 + i,
    memberName: `BridgeSoldier_${String(i + 1).padStart(2, '0')}`,
    warHits: 40 - (i % 20),
    respect: 150.25 - i * 0.75,
    outsideHits: 1,
    otherOutsideHits: i % 3 === 0 ? 5 : 0,
    verifiedAssists: 2,
    unverifiedAssists: 0,
    warLosses: 1,
    mugs: 0,
    hospitalizations: 10,
    friendlyRevives: 0,
    enemyRevives: 0,
    defensiveHosps: 0,
    avgFairFight: 2.6,
    lossesTaken: 1,
    armoryXanaxTaken: 4,
  }));

  const config = createDefaultPayoutConfig({
    mode: 'percentage',
    grossBudget: 1_500_000_000,
    expenses: 100_000_000,
    rules: [
      {
        id: 'ff-bonus',
        name: 'High Fair Fight',
        enabled: true,
        metric: 'avgFairFight',
        operator: '>=',
        threshold: 2.5,
        effect: 'bonus',
        amountType: 'fixed',
        amount: 1_000_000,
      },
    ],
  });
  const result = calculatePayouts(manyMembers, config);

  const summary = buildDiscordPayoutSummary(result, config, {
    factionName: 'Bridge Four',
    opposingFactionName: 'Fused Vanguard',
    warId: 99112,
    generatedAt: '2026-12-22T18:30:00.000Z',
  });

  assert.ok(summary.chunks.length > 1, '75-member summary should split into multiple Discord chunks');
  const total = summary.chunks.length;
  const seen = new Set<string>();

  summary.chunks.forEach((chunk, idx) => {
    assert.ok(
      chunk.length <= 2000,
      `chunk ${idx + 1}/${total} exceeded 2000 chars (${chunk.length})`,
    );
    assert.ok(chunk.includes(`Part ${idx + 1}/${total}`), `chunk ${idx + 1} missing Part indicator`);
    for (const match of chunk.matchAll(/BridgeSoldier_\d{2}/g)) {
      seen.add(match[0]);
    }
  });

  assert.equal(seen.size, 75, 'every member must appear across the chunks');
});

// ── 5. LocalPayoutSection SSR Verification ──────────────────────────────────

test('LocalPayoutSection SSR renders Copy Discord Payout Summary, Respect & Avg Fair Fight columns, Totals footer, triggered rules, Include anyway override, waste hints, and Bonus-Eligible War Awards', () => {
  const members = makeMembers();
  const roster = members.map(m => ({
    attackerId: m.memberId,
    member: m.memberName,
    validScore: m.warHits,
  }));

  const html = renderToStaticMarkup(
    createElement(LocalPayoutSection, {
      factionId: 55523,
      roster,
      memberMetrics: members,
      warSummary: {
        warId: 54830,
        factionId: 55523,
        factionName: 'Bridge Four',
        opposingFactionName: 'Voidbringers',
      },
      initialState: {
        financial: { gross: '100000000', expenses: '10000000' },
        engineConfig: {
          mode: 'flat-rate',
          grossBudget: 100_000_000,
          expenses: 10_000_000,
          flatRates: { warHits: 1_000_000 },
          minAttacksRequired: 5,
          slackerOverrideIds: ['303'],
          rules: [
            {
              id: 'ff-bonus',
              name: 'Avg Fair Fight Bonus',
              enabled: true,
              metric: 'avgFairFight',
              operator: '>=',
              threshold: 2.5,
              effect: 'bonus',
              amountType: 'fixed',
              amount: 1_000_000,
            },
            {
              id: 'waste-outside',
              name: 'Outside Waste',
              enabled: true,
              metric: 'otherOutsideHits',
              operator: '>=',
              threshold: 5,
              effect: 'penalty',
              amountType: 'fixed',
              amount: 500_000,
            },
          ],
        },
      },
    }),
  );

  // Discord payout copy button right in the Payouts action bar
  assert.ok(html.includes('Copy Discord Payout Summary'));

  // Transparent Payout Table columns: Respect and Avg Fair Fight
  assert.ok(html.includes('>Respect</th>'));
  assert.ok(html.includes('>Avg Fair Fight</th>'));
  assert.ok(html.includes('196.93'));
  assert.ok(html.includes('2.75'));

  // Triggered rule breakdown pills rendered inline under Rules (±)
  assert.ok(html.includes('Avg Fair Fight Bonus'));
  assert.ok(html.includes('(+$1,000,000)'));
  assert.ok(html.includes('Outside Waste'));
  assert.ok(html.includes('(-$500,000)'));

  // Totals footer row (<tfoot>) summing across paid/included members (Kaladin 38 + Adolin 20 + Lift 2 = 60 hits)
  assert.ok(html.includes('<tfoot>'));
  assert.ok(html.includes('Totals (3 paid)'));
  assert.ok(html.includes('303.63')); // 196.93 + 98.5 + 8.2

  // Slacker override controls: Lift has Override badge & unlocked manual bonus, Moash stays Slacker & locked
  assert.ok(html.includes('Include anyway'));
  assert.ok(html.includes('Override minimum hits for an excused absence or support role'));
  assert.ok(html.includes('>Override</span>'));
  assert.ok(html.includes('>Slacker</span>'));
  assert.match(html, /id="local-payout-bonus-303"(?![^>]*disabled)/);
  assert.match(html, /id="local-payout-bonus-404"[^>]*disabled/);

  // Standardized cross-tab labels & waste metrics in rule selector
  assert.ok(html.includes('Friendly Hosps'));
  assert.ok(html.includes('Defensive Revives'));
  assert.ok(html.includes('Offensive Revives'));
  assert.ok(html.includes('Outside Revives'));
  assert.ok(html.includes('Other Outside Hits (non-chain)'));
  assert.ok(html.includes('Armory Xanax Taken'));

  // Achievements reframed as Bonus-Eligible War Awards
  assert.ok(html.includes('Bonus-Eligible War Awards'));
  assert.ok(html.includes('Front-Page Awards'));

  // When Armory Xanax data is NOT loaded, show subtle plain-English hint
  const noXanaxMembers = members.map(m => ({ ...m, armoryXanaxTaken: undefined }));
  const noXanaxHtml = renderToStaticMarkup(
    createElement(LocalPayoutSection, {
      factionId: 55523,
      roster,
      memberMetrics: noXanaxMembers,
      initialState: {
        engineConfig: {
          rules: [
            {
              id: 'xan-pen',
              enabled: true,
              metric: 'armoryXanaxTaken',
              operator: '>=',
              threshold: 6,
              effect: 'penalty',
              amountType: 'fixed',
              amount: 1_000_000,
            },
          ],
        },
      },
    }),
  );
  assert.ok(noXanaxHtml.includes('load Armory Xanax from the Charts or Armory tab'));
});
