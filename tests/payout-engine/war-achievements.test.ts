import test from 'node:test';
import assert from 'node:assert/strict';

import {
  calculatePayouts,
  createDefaultPayoutConfig,
  type PayoutMemberMetrics,
} from '../../src/lib/payout-engine.ts';
import {
  evaluateWarAchievements,
  evaluateWarAchievementsFromPayout,
  WAR_ACHIEVEMENT_ORDER,
  type AchievementMemberInput,
} from '../../src/lib/war-achievements.ts';

function makeAchiever(
  overrides: Partial<AchievementMemberInput> & Pick<AchievementMemberInput, 'memberId' | 'memberName'>,
): AchievementMemberInput {
  return {
    warHits: 0,
    respect: 0,
    outsideHits: 0,
    verifiedAssists: 0,
    unverifiedAssists: 0,
    warLosses: 0,
    mugs: 0,
    hospitalizations: 0,
    lossesTaken: 0,
    finalPayout: 0,
    excluded: false,
    ...overrides,
  };
}

test('evaluates all 8 per-war achievement cards accurately in canonical order', () => {
  const members: AchievementMemberInput[] = [
    makeAchiever({ memberId: 1, memberName: 'RespectKing', respect: 420.75, warHits: 15, warLosses: 3, finalPayout: 10_000_000 }),
    makeAchiever({ memberId: 2, memberName: 'WarmongerPro', warHits: 55, respect: 300, warLosses: 5, lossesTaken: 5, finalPayout: 18_000_000 }),
    makeAchiever({ memberId: 3, memberName: 'VigilanteX', outsideHits: 24, warHits: 10, warLosses: 2, finalPayout: 6_000_000 }),
    makeAchiever({ memberId: 4, memberName: 'WingmanAce', verifiedAssists: 9, unverifiedAssists: 4, warHits: 8, warLosses: 4, finalPayout: 7_000_000 }),
    makeAchiever({ memberId: 5, memberName: 'DocHosp', hospitalizations: 31, warHits: 31, warLosses: 4, finalPayout: 12_000_000 }),
    makeAchiever({ memberId: 6, memberName: 'MugBandit', mugs: 14, warHits: 14, warLosses: 2, finalPayout: 9_000_000 }),
    makeAchiever({ memberId: 7, memberName: 'GlassSniper', warHits: 40, warLosses: 1, lossesTaken: 1, finalPayout: 15_000_000 }), // ratio 20:1
    makeAchiever({ memberId: 8, memberName: 'RichBoss', warHits: 25, respect: 250, warLosses: 5, finalPayout: 25_000_000 }),
  ];

  const cards = evaluateWarAchievements(members);
  assert.deepEqual(
    cards.map((c) => c.id),
    [...WAR_ACHIEVEMENT_ORDER],
  );

  const byId = new Map(cards.map((c) => [c.id, c]));

  assert.equal(byId.get('the-respected')?.winner?.memberName, 'RespectKing');
  assert.equal(byId.get('the-respected')?.formattedValue, '420.75 respect');

  assert.equal(byId.get('the-warmonger')?.winner?.memberName, 'WarmongerPro');
  assert.equal(byId.get('the-warmonger')?.formattedValue, '55 war hits');

  assert.equal(byId.get('the-vigilante')?.winner?.memberName, 'VigilanteX');
  assert.equal(byId.get('the-vigilante')?.formattedValue, '24 outside hits');

  assert.equal(byId.get('the-wingman')?.winner?.memberName, 'WingmanAce');
  assert.equal(byId.get('the-wingman')?.value, 13);
  assert.equal(byId.get('the-wingman')?.formattedValue, '13 assists');
  assert.equal(byId.get('the-wingman')?.detail, '9 verified, 4 unverified');

  assert.equal(byId.get('the-hospitalizer')?.winner?.memberName, 'DocHosp');
  assert.equal(byId.get('the-hospitalizer')?.formattedValue, '31 hospitalizations');

  assert.equal(byId.get('the-mugger')?.winner?.memberName, 'MugBandit');
  assert.equal(byId.get('the-mugger')?.formattedValue, '14 mugs');

  assert.equal(byId.get('the-glass-cannon')?.winner?.memberName, 'GlassSniper');
  assert.equal(byId.get('the-glass-cannon')?.value, 40);
  assert.equal(byId.get('the-glass-cannon')?.formattedValue, '40:1');
  assert.equal(byId.get('the-glass-cannon')?.detail, '40 war hits / 1 attack loss');

  assert.equal(byId.get('the-treasurer')?.winner?.memberName, 'RichBoss');
  assert.equal(byId.get('the-treasurer')?.formattedValue, '$25,000,000');
});

test('returns clean empty states for all 8 cards when no member qualifies', () => {
  const emptyCards = evaluateWarAchievements([]);
  assert.equal(emptyCards.length, 8);
  for (const card of emptyCards) {
    assert.equal(card.awarded, false);
    assert.equal(card.winner, null);
    assert.deepEqual(card.tiedWinners, []);
    assert.equal(card.value, null);
    assert.equal(card.formattedValue, null);
    assert.ok(card.emptyStateText.length > 0);
  }

  // Zero-activity members also yield empty states (no division by 0 or $0 treasurer)
  const zeroCards = evaluateWarAchievements([
    makeAchiever({ memberId: 1, memberName: 'Idle' }),
  ]);
  assert.ok(zeroCards.every((c) => !c.awarded && c.winner === null));
});

test('The Glass Cannon handles 0 losses sensibly without Infinity/NaN and favors undefeated on ties', () => {
  // 1-hit undefeated member should NOT beat a 30-hit / 1-loss monster (ratio 30 vs 1)
  const cardsA = evaluateWarAchievements([
    makeAchiever({ memberId: 1, memberName: 'OneHitWonder', warHits: 1, warLosses: 0, lossesTaken: 0 }),
    makeAchiever({ memberId: 2, memberName: 'HeavyHitter', warHits: 30, warLosses: 1, lossesTaken: 0 }),
  ]);
  const gcA = cardsA.find((c) => c.id === 'the-glass-cannon')!;
  assert.equal(gcA.winner?.memberName, 'HeavyHitter');
  assert.equal(gcA.value, 30);
  assert.equal(gcA.formattedValue, '30:1');

  // Equal effective ratio (20 hits / 0 losses vs 20 hits / 1 loss): undefeated wins cleanly!
  const cardsB = evaluateWarAchievements([
    makeAchiever({ memberId: 1, memberName: 'OneLoss', warHits: 20, warLosses: 1, lossesTaken: 0 }),
    makeAchiever({ memberId: 2, memberName: 'Undefeated', warHits: 20, warLosses: 0, lossesTaken: 0 }),
  ]);
  const gcB = cardsB.find((c) => c.id === 'the-glass-cannon')!;
  assert.equal(gcB.winner?.memberName, 'Undefeated');
  assert.equal(gcB.value, 20);
  assert.equal(gcB.formattedValue, '20:0');
  assert.equal(gcB.detail, '20 war hits / 0 attack losses');
  assert.equal(gcB.tiedWinners.length, 1);
});

test('The Glass Cannon uses outgoing warLosses only and never adds incoming lossesTaken', () => {
  // 95% win-rate attacker (38 war hits, 2 outgoing war losses) who also got hit 38 times defensively
  const cards = evaluateWarAchievements([
    makeAchiever({
      memberId: 1,
      memberName: 'FrontlineAce',
      warHits: 38,
      warLosses: 2,
      lossesTaken: 38,
    }),
    makeAchiever({
      memberId: 2,
      memberName: 'CautiousHitter',
      warHits: 20,
      warLosses: 4,
      lossesTaken: 0,
    }),
  ]);

  const gc = cards.find((c) => c.id === 'the-glass-cannon')!;
  assert.equal(gc.awarded, true);
  assert.equal(gc.subtitle, 'Highest war hits to attack losses ratio');
  assert.equal(gc.winner?.memberName, 'FrontlineAce');
  assert.equal(gc.value, 19);
  assert.equal(gc.formattedValue, '19:1');
  assert.equal(gc.detail, '38 war hits / 2 attack losses');
  assert.equal(gc.detail?.includes('40'), false);
});

test('handles exact ties deterministically and skips excluded members by default', () => {
  const members: AchievementMemberInput[] = [
    makeAchiever({ memberId: 20, memberName: 'Bravo', mugs: 5 }),
    makeAchiever({ memberId: 10, memberName: 'Alpha', mugs: 5 }),
    makeAchiever({ memberId: 5, memberName: 'ExcludedTop', mugs: 99, excluded: true }),
  ];

  const cards = evaluateWarAchievements(members);
  const mugger = cards.find((c) => c.id === 'the-mugger')!;
  assert.equal(mugger.winner?.memberName, 'Alpha'); // lower memberId tie-break
  assert.deepEqual(
    mugger.tiedWinners.map((w) => w.memberName),
    ['Alpha', 'Bravo'],
  );

  // When includeExcluded is explicitly enabled
  const withExcluded = evaluateWarAchievements(members, { includeExcluded: true });
  assert.equal(
    withExcluded.find((c) => c.id === 'the-mugger')?.winner?.memberName,
    'ExcludedTop',
  );
});

test('evaluateWarAchievementsFromPayout wires directly into PayoutCalculationResult', () => {
  const roster: PayoutMemberMetrics[] = [
    {
      memberId: 101,
      memberName: 'Frontliner',
      warHits: 40,
      respect: 320.5,
      outsideHits: 2,
      verifiedAssists: 5,
      unverifiedAssists: 1,
      warLosses: 2,
      mugs: 1,
      hospitalizations: 20,
      friendlyRevives: 0,
      enemyRevives: 0,
      defensiveHosps: 0,
      avgFairFight: 2.5,
      lossesTaken: 2,
    },
    {
      memberId: 102,
      memberName: 'Support',
      warHits: 10,
      respect: 80,
      outsideHits: 12,
      verifiedAssists: 8,
      unverifiedAssists: 2,
      warLosses: 1,
      mugs: 4,
      hospitalizations: 5,
      friendlyRevives: 4,
      enemyRevives: 0,
      defensiveHosps: 0,
      avgFairFight: 2.1,
      lossesTaken: 1,
    },
  ];

  const payout = calculatePayouts(
    roster,
    createDefaultPayoutConfig({
      mode: 'percentage',
      grossBudget: 50_000_000,
      expenses: 0,
      weights: { warHits: 50, respect: 50 },
    }),
  );

  const cards = evaluateWarAchievementsFromPayout(payout);
  const treasurer = cards.find((c) => c.id === 'the-treasurer')!;
  assert.equal(treasurer.awarded, true);
  assert.equal(treasurer.winner?.memberName, 'Frontliner');
  assert.equal(treasurer.value, payout.members[0].finalPayout);
});
