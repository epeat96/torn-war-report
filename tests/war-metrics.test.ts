import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SCORING_CONFIG,
  createDefaultScoringConfig,
  normalizeScoringConfig,
  type ScoringConfig,
} from '../src/lib/warConfig';
import {
  buildWarMetrics,
  classifyOutgoingAttacks,
  computeValidScore,
  type RawAttack,
} from '../src/lib/warMetrics';
import { ACCOLADES, accoladeGlyph, assignAccolades } from '../src/lib/accolades';
import { accoladeIconMarkup } from '../src/components/ui/icon-registry';
import {
  buildOutsideHitFilter,
  type WarTimeWindow,
} from '../src/lib/chain-selection';
import type { FactionChainSummary } from '../src/lib/torn-client';
import { flattenAttackToDrizzle, flattenReviveToDrizzle } from '../src/lib/import-mappers';

const attack = (
  id: number,
  chain: number | null,
  mod_war: number | null = 1,
  result = 'Hospitalized',
  attacker_id = 1,
  overrides: Partial<RawAttack> = {},
): RawAttack => ({
  id,
  chain,
  mod_war,
  result,
  started: id * 100,
  ended: id * 100 + 5,
  attacker_id,
  attacker_name: `Member ${attacker_id}`,
  attacker_faction_id: 42,
  defender_id: 99,
  defender_name: 'Opponent',
  defender_faction_id: mod_war === 2 ? 43 : 999,
  defender_faction_name: mod_war === 2 ? 'War Opponent' : 'Outside Faction',
  respect_gain: 1,
  mod_fair_fight: 2,
  mod_group: 1,
  mod_retaliation: 1,
  mod_overseas: 1,
  mod_chain: 1,
  is_interrupted: false,
  is_raid: false,
  is_ranked_war: mod_war === 2,
  ...overrides,
});

test('DEFAULT_SCORING_CONFIG has universal weight defaults and ignores legacy share/rank fields on normalize', () => {
  assert.equal(DEFAULT_SCORING_CONFIG.version, 1);
  assert.deepEqual(DEFAULT_SCORING_CONFIG.weights, {
    warWin: 1,
    verifiedAssist: 1,
    unverifiedAssist: 0,
    warLoss: 0,
    validOutside: 1,
    defensiveRevive: 1,
    offensiveRevive: 3,
    defensiveHosp: 1,
  });
  assert.equal('tiers' in DEFAULT_SCORING_CONFIG, false);
  assert.equal('maxMultiplier' in DEFAULT_SCORING_CONFIG, false);
  assert.equal('rankFloors' in DEFAULT_SCORING_CONFIG, false);

  const fresh = createDefaultScoringConfig();
  assert.notEqual(fresh.weights, DEFAULT_SCORING_CONFIG.weights);
  assert.deepEqual(fresh, DEFAULT_SCORING_CONFIG);

  // Backwards-compatible parsing safely ignores deprecated tier/rank fields from older saved records
  const legacyJson = JSON.stringify({
    version: 1,
    weights: { warWin: 2 },
    tiers: [{ label: '2.0x', multiplier: 2, minDeviation: 0.75 }],
    maxMultiplier: 2,
    rankFloors: { Leader: 1 },
  });
  const roundTripped = normalizeScoringConfig(JSON.parse(legacyJson));
  assert.deepEqual(roundTripped, {
    version: 1,
    weights: {
      ...DEFAULT_SCORING_CONFIG.weights,
      warWin: 2,
    },
  });
});

test('outgoing war attempts partition into wins, verified assists, unverified assists, and losses', () => {
  const results = ['Attacked', 'Mugged', 'Hospitalized', 'Assist', 'Lost', 'Stalemate', 'Escape', 'Timeout', 'Interrupted'];
  const rows = results.map((result, index) => flattenAttackToDrizzle({
    id: index + 1,
    started: (index + 1) * 100,
    ended: (index + 1) * 100 + 5,
    attacker: { id: 1, name: 'Helper', faction: { id: 42 } },
    defender: { id: 99, name: 'Target', faction: { id: 43, name: 'War opponent' } },
    result,
    is_ranked_war: true,
    is_interrupted: result === 'Interrupted',
    chain: 0,
    respect_gain: 0,
    modifiers: { war: result === 'Attacked' || result === 'Mugged' || result === 'Hospitalized' ? 2 : 1 },
  }));
  const report = buildWarMetrics(rows, [], 42, new Map([[1, 'Leader']]));
  assert.deepEqual(classifyOutgoingAttacks(rows, 42).map(a => a.category), Array(9).fill('inside'));
  assert.equal(report.attacks.inside, 9);
  assert.equal(report.attacks.totalValid, 9);
  assert.equal(report.attacks.totalInvalid, 0);

  const m = report.attacks.members[0];
  assert.equal(m.warWins, 3);
  assert.equal(m.verifiedAssists, 0);
  assert.equal(m.unverifiedAssists, 1);
  assert.equal(m.warLosses, 5);
  assert.equal((m.warWins ?? 0) + (m.verifiedAssists ?? 0) + (m.unverifiedAssists ?? 0) + (m.warLosses ?? 0), m.inside);
  assert.equal(m.validScore, 3, 'default weights award 1 for wins and 0 for unverified assists and losses');
  assert.equal(m.lostWarAttacks, 1);
  assert.equal(m.lostWarScore, 0);
  assert.equal(m.total, 9);
  assert.equal(report.meta.opposingFactionName, 'War opponent');
});

test('live-war non-winning attacks with is_ranked_war:false and mod_war:1 classify as inside for opposingFactionId and exclude raids', () => {
  const rows: RawAttack[] = [
    // Live-war winning hit (used to infer opposingFactionId = 43 when not passed explicitly)
    attack(1, 0, 2, 'Hospitalized', 1, { defender_faction_id: 43, is_ranked_war: true }),
    // Live-war non-winning hits: Torn sets is_ranked_war: false, mod_war: 1 during active war
    attack(2, 0, 1, 'Lost', 1, { defender_faction_id: 43, is_ranked_war: false }),
    attack(3, 0, 1, 'Assist', 1, { defender_faction_id: 43, is_ranked_war: false }),
    attack(4, 0, 1, 'Stalemate', 1, { defender_faction_id: 43, is_ranked_war: false }),
    attack(5, 0, 1, 'Escape', 1, { defender_faction_id: 43, is_ranked_war: false }),
    attack(6, 0, 1, 'Interrupted', 1, { defender_faction_id: 43, is_ranked_war: false, is_interrupted: true }),
    // Raid attack against the same faction must NOT classify as ranked war inside
    attack(7, 0, 1, 'Hospitalized', 1, { defender_faction_id: 43, is_ranked_war: false, is_raid: true }),
    // Outside attack against another faction
    attack(8, 0, 1, 'Lost', 1, { defender_faction_id: 999, is_ranked_war: false }),
  ];

  // Auto-inferred opposingFactionId = 43
  assert.deepEqual(
    classifyOutgoingAttacks(rows, 42).map(a => a.category),
    ['inside', 'inside', 'inside', 'inside', 'inside', 'inside', 'invalid_outside', 'invalid_outside'],
  );

  // Explicit opposingFactionId works even with zero winning hits so far
  const onlyLosses = rows.slice(1);
  assert.deepEqual(
    classifyOutgoingAttacks(onlyLosses, 42, { opposingFactionId: 43 }).map(a => a.category),
    ['inside', 'inside', 'inside', 'inside', 'inside', 'invalid_outside', 'invalid_outside'],
  );

  const report = buildWarMetrics(onlyLosses, [], 42, new Map([[1, 'Leader']]), new Map(), {
    opposingFactionId: 43,
    opposingFactionName: 'Live Foe',
    ourFactionName: 'Our Faction',
  });
  assert.equal(report.meta.opposingFactionName, 'Live Foe');
  assert.equal(report.meta.ourFactionName, 'Our Faction');
  assert.equal(report.attacks.inside, 5);
  assert.equal(report.attacks.members[0].unverifiedAssists, 1);
  assert.equal(report.attacks.members[0].warLosses, 4);
  assert.equal(report.attacks.members[0].warWins, 0);
});

test('ranked-war credit excludes outside attempts and incoming assists while preserving enemy hits taken', () => {
  const rows = [
    attack(1, 0, 1, 'Lost', 1, { defender_faction_id: 43, is_ranked_war: true }),
    attack(2, 0, 1, 'Assist', 1, { defender_faction_id: 999, is_ranked_war: false }),
    attack(3, 0, 1, 'Lost', 1, { defender_faction_id: 999, is_ranked_war: false }),
    attack(4, 0, 1, 'Assist', 2, { attacker_faction_id: 43, defender_faction_id: 42, defender_id: 1, is_ranked_war: true }),
    attack(5, 0, 2, 'Hospitalized', 2, { attacker_faction_id: 43, defender_faction_id: 42, defender_id: 1, is_ranked_war: true }),
  ];
  const report = buildWarMetrics(rows, [], 42, new Map([[1, 'Leader']]));
  assert.equal(report.attacks.total, 3);
  assert.equal(report.attacks.inside, 1);
  assert.equal(report.attacks.totalValid, 1);
  assert.equal(report.attacks.totalInvalid, 2);
  assert.equal(report.attacks.members[0].validScore, 0);
  assert.equal(report.attacks.members[0].lostWarAttacks, 1, 'outside losses and incoming hits are separate');
  assert.equal(report.attacks.members[0].losses, 1, 'incoming assists are not extra defeats');
});

test('legacy war multipliers still count and ranked-war losses cannot unlock outside chain credit', () => {
  const rows = [
    attack(1, 1, 1, 'Hospitalized', 1, { defender_faction_id: 999, is_ranked_war: false }),
    attack(2, 10, 1, 'Lost', 1, { defender_faction_id: 43, is_ranked_war: true }),
    attack(3, 11, 1, 'Hospitalized', 1, { defender_faction_id: 999, is_ranked_war: false }),
    attack(4, 0, 2, 'Hospitalized', 1, { defender_faction_id: 43, is_ranked_war: true }),
    attack(5, 0, 2, 'Hospitalized', 1, { defender_faction_id: 43, is_ranked_war: false }),
  ];
  assert.deepEqual(
    classifyOutgoingAttacks(rows, 42).map(a => a.category),
    ['invalid_outside', 'inside', 'invalid_outside', 'inside', 'inside'],
  );
});

test('ranked-war credit works with missing multipliers and null flags do not invent war credit for non-war factions', () => {
  const rows = [
    attack(1, 0, null, 'Assist', 1, { defender_faction_id: 43, is_ranked_war: true }),
    attack(2, 0, 1, 'Lost', 1, { defender_faction_id: 999, is_ranked_war: null }),
    attack(3, 0, 2, 'Hospitalized', 1, { defender_faction_id: 43, is_ranked_war: null }),
  ];
  assert.deepEqual(classifyOutgoingAttacks(rows, 42).map(a => a.category), ['inside', 'invalid_outside', 'inside']);
  const report = buildWarMetrics(rows, [], 42, new Map([[1, 'Leader']]));
  assert.equal(report.attacks.members[0].warWins, 1);
  assert.equal(report.attacks.members[0].unverifiedAssists, 1);
  assert.equal(report.attacks.members[0].validScore, 1);
  assert.equal(report.attacks.members[0].lostWarAttacks, 0);
});

test('pre-window chains start a chain group on first positive hit and reset when chain drops', () => {
  // Chain started before window: first observed hit is chain 7, reaches war bonus at 10, continues at 11.
  // Then chain resets and restarts (observed at chain 3 without seeing 1) and does NOT reach a war bonus.
  const rows = [
    attack(1, 7, 1, 'Hospitalized', 1, { defender_faction_id: 999 }),
    attack(2, 0, 1, 'Lost', 1, { defender_faction_id: 999 }), // chain 0 in middle does not split group
    attack(3, 9, 1, 'Hospitalized', 1, { defender_faction_id: 999 }),
    attack(4, 10, 2, 'Hospitalized', 1, { defender_faction_id: 43 }), // war bonus hit
    attack(5, 11, 1, 'Hospitalized', 1, { defender_faction_id: 999 }),
    attack(6, 3, 1, 'Hospitalized', 1, { defender_faction_id: 999 }), // chain <= 11 starts new group
    attack(7, 9, 1, 'Hospitalized', 1, { defender_faction_id: 999 }),
    attack(8, 10, 2, 'Lost', 1, { defender_faction_id: 43 }), // lost hit cannot unlock bonus
  ];

  assert.deepEqual(
    classifyOutgoingAttacks([...rows].reverse(), 42).map(a => [a.id, a.category]),
    [
      [1, 'valid_outside'],
      [2, 'invalid_outside'],
      [3, 'valid_outside'],
      [4, 'inside'],
      [5, 'valid_outside'],
      [6, 'invalid_outside'],
      [7, 'invalid_outside'],
      [8, 'inside'],
    ],
  );
});

test('chain: null or undefined is handled safely without throwing or awarding false chain credit', () => {
  const rows = [
    attack(1, null, 1, 'Hospitalized', 1, { defender_faction_id: 999 }),
    attack(2, null, 2, 'Hospitalized', 1, { defender_faction_id: 43 }),
    { ...attack(3, null, 1, 'Hospitalized', 1, { defender_faction_id: 999 }), chain: undefined as unknown as null },
  ];
  assert.deepEqual(
    classifyOutgoingAttacks(rows, 42).map(a => a.category),
    ['invalid_outside', 'inside', 'invalid_outside'],
  );
});

test('assist verification distinguishes verified group assists, interrupted assists, unmatched assists, and outside assists', () => {
  const rows: RawAttack[] = [
    // Teammate (id 2) lands a winning group war hit on defender 500 at ended=1000
    attack(1, 0, 2, 'Hospitalized', 2, {
      started: 990, ended: 1000, defender_id: 500, defender_faction_id: 43, mod_group: 1.5, is_ranked_war: true,
    }),
    // Member 1: valid assist on defender 500 within +10s (ended=1010) -> VERIFIED
    attack(2, 0, 1, 'Assist', 1, {
      started: 995, ended: 1010, defender_id: 500, defender_faction_id: 43, is_ranked_war: false, is_interrupted: false,
    }),
    // Member 3: valid assist on defender 500 within -10s (ended=990) -> VERIFIED (multiple teammates can assist same hit)
    attack(3, 0, 1, 'Assist', 3, {
      started: 985, ended: 990, defender_id: 500, defender_faction_id: 43, is_ranked_war: false, is_interrupted: false,
    }),
    // Member 4: interrupted assist on defender 500 at exact same time -> UNVERIFIED
    attack(4, 0, 1, 'Assist', 4, {
      started: 995, ended: 1000, defender_id: 500, defender_faction_id: 43, is_ranked_war: false, is_interrupted: true,
    }),
    // Member 5: assist on defender 500 outside ±10s window (ended=1011) -> UNVERIFIED
    attack(5, 0, 1, 'Assist', 5, {
      started: 1000, ended: 1011, defender_id: 500, defender_faction_id: 43, is_ranked_war: false, is_interrupted: false,
    }),
    // Member 2: self-assist on own hit (attacker_id === hit.attacker_id) -> UNVERIFIED
    attack(6, 0, 1, 'Assist', 2, {
      started: 995, ended: 1000, defender_id: 500, defender_faction_id: 43, is_ranked_war: false, is_interrupted: false,
    }),
    // Teammate (id 2) lands a SOLO winning war hit (mod_group = 1) on defender 600 at ended=2000
    attack(7, 0, 2, 'Attacked', 2, {
      started: 1990, ended: 2000, defender_id: 600, defender_faction_id: 43, mod_group: 1, is_ranked_war: true,
    }),
    // Member 6: assist on defender 600 where teammate hit had mod_group === 1 -> UNVERIFIED
    attack(8, 0, 1, 'Assist', 6, {
      started: 1995, ended: 2000, defender_id: 600, defender_faction_id: 43, is_ranked_war: false, is_interrupted: false,
    }),
    // Member 7: outside assist (non-war faction 999) -> invalid_outside, NOT verified/unverified war assist
    attack(9, 0, 1, 'Assist', 7, {
      started: 995, ended: 1000, defender_id: 500, defender_faction_id: 999, is_ranked_war: false, is_interrupted: false,
    }),
  ];

  const roles = new Map([[1, 'Member'], [2, 'Member'], [3, 'Member'], [4, 'Member'], [5, 'Member'], [6, 'Member'], [7, 'Member']]);
  const report = buildWarMetrics(rows, [], 42, roles);
  const byId = new Map(report.attacks.members.map(m => [m.attackerId, m]));

  assert.equal(byId.get(1)!.verifiedAssists, 1);
  assert.equal(byId.get(1)!.unverifiedAssists, 0);
  assert.equal(byId.get(1)!.validScore, 1);

  assert.equal(byId.get(3)!.verifiedAssists, 1);
  assert.equal(byId.get(3)!.validScore, 1);

  assert.equal(byId.get(4)!.verifiedAssists, 0);
  assert.equal(byId.get(4)!.unverifiedAssists, 1);
  assert.equal(byId.get(4)!.validScore, 0);

  assert.equal(byId.get(5)!.verifiedAssists, 0);
  assert.equal(byId.get(5)!.unverifiedAssists, 1);
  assert.equal(byId.get(5)!.validScore, 0);

  assert.equal(byId.get(2)!.warWins, 2);
  assert.equal(byId.get(2)!.verifiedAssists, 0);
  assert.equal(byId.get(2)!.unverifiedAssists, 1);
  assert.equal(byId.get(2)!.validScore, 2);

  assert.equal(byId.get(6)!.verifiedAssists, 0);
  assert.equal(byId.get(6)!.unverifiedAssists, 1);

  assert.equal(byId.get(7)!.inside, 0);
  assert.equal(byId.get(7)!.verifiedAssists, 0);
  assert.equal(byId.get(7)!.unverifiedAssists, 0);
  assert.equal(byId.get(7)!.invalidOutside, 1);
});

test('custom ScoringConfig parameterizes activity weights cleanly without share fields', () => {
  const customConfig: ScoringConfig = {
    version: 1,
    weights: {
      warWin: 2,
      verifiedAssist: 1.5,
      unverifiedAssist: 0.5,
      warLoss: 0.25,
      validOutside: 1,
      defensiveRevive: 2,
      offensiveRevive: 4,
      defensiveHosp: 0.5,
    },
  };

  assert.equal(
    computeValidScore(
      {
        warWins: 2,
        verifiedAssists: 2,
        unverifiedAssists: 2,
        warLosses: 4,
        validOutside: 1,
        defensiveRevives: 1,
        offensiveRevives: 1,
        defensiveHosps: 2,
      },
      customConfig,
    ),
    2 * 2 + 2 * 1.5 + 2 * 0.5 + 4 * 0.25 + 1 * 1 + 1 * 2 + 1 * 4 + 2 * 0.5,
  );

  // Legacy partial metric without warWins falls back to inside * warWin
  assert.equal(computeValidScore({ inside: 3, validOutside: 1 }, customConfig), 7);

  const rows = [
    attack(1, 0, 2, 'Hospitalized', 1, { defender_faction_id: 43 }),
    attack(2, 0, 1, 'Lost', 1, { defender_faction_id: 43, is_ranked_war: false }),
  ];
  const report = buildWarMetrics(
    rows,
    [],
    42,
    new Map([[1, 'Boss'], [2, 'New Recruit']]),
    new Map(),
    { scoringConfig: customConfig },
  );
  const boss = report.attacks.members.find(m => m.attackerId === 1)!;
  const recruit = report.attacks.members.find(m => m.attackerId === 2)!;
  assert.equal(boss.validScore, 2.25);
  assert.equal(boss.lostWarScore, 0.25);
  assert.equal(recruit.validScore, 0);
  assert.equal('shareTier' in boss, false);
  assert.equal('effectiveShares' in boss, false);
});

test('full-report mean includes zero scorers and computes deviationPct accurately', () => {
  const scores = [0, 50, 100, 150, 200];
  let nextAttack = 0;
  const rows = scores.flatMap((score, index) =>
    Array.from({ length: score }, () => attack(++nextAttack, 0, 2, 'Hospitalized', index + 1)),
  );
  const report = buildWarMetrics(rows, [], 42, new Map(scores.map((_, i) => [i + 1, 'Member'])));
  assert.equal(report.meta.factionMeanValidScore, 100);
  const expectedDeviations = [-100, -50, 0, 50, 100];
  for (const [index, expectedDev] of expectedDeviations.entries()) {
    const member = report.attacks.members.find(m => m.attackerId === index + 1)!;
    assert.equal(member.validScore, scores[index]);
    assert.equal(member.deviationPct, expectedDev);
  }
});

test('an all-zero war records zero valid scores and zero deviation for every roster member', () => {
  const ranks = ['Rookie', 'Veteran', 'Officer', 'Leader', 'Unlisted'];
  const report = buildWarMetrics([], [], 42, new Map(ranks.map((rank, i) => [i + 1, rank])));
  assert.equal(report.meta.factionMeanValidScore, 0);
  assert.equal(report.attacks.members.length, 5);
  for (const member of report.attacks.members) {
    assert.equal(member.validScore, 0);
    assert.equal(member.deviationPct, 0);
  }
});

test('teachers_pet accolade references faction average rather than share tier', () => {
  const teachersPet = ACCOLADES.find(a => a.id === 'teachers_pet');
  assert.ok(teachersPet);
  assert.doesNotMatch(teachersPet.metric, /share|tier/i);
  assert.match(teachersPet.metric, /average/i);
  for (const desc of teachersPet.descriptions) {
    assert.doesNotMatch(desc, /tier|share/i);
  }
});

test('empty metrics are finite zeroes and award no accolades', () => {
  const report = buildWarMetrics([], [], 42, new Map());
  assert.equal(report.meta.factionMeanValidScore, 0);
  assert.equal(report.attacks.total, 0);
  assert.equal(report.revives.total, 0);
  assert.deepEqual(report.attacks.members, []);
  assert.deepEqual(assignAccolades(report, true), []);
  assert.deepEqual(assignAccolades(report, false), []);
  assert.ok(!JSON.stringify(report).includes('null'), 'no NaN/Infinity serialized as null');
});

test('accolades respect outcome, thresholds, unique award identity and three-award cap', () => {
  const rows = [attack(1, 1, 2, 'Mugged'), attack(2, 2, 2, 'Mugged'), attack(3, 3, 2, 'Hospitalized', 2)];
  rows[0].mod_chain = 2;
  rows[0].mod_retaliation = 2;
  rows[0].mod_overseas = 2;
  rows[0].mod_group = 2;
  const report = buildWarMetrics(rows, [], 42, new Map([[1, 'Member'], [2, 'Officer']]));
  for (const victory of [true, false]) {
    const awards = assignAccolades(report, victory);
    const all = awards.flatMap(m => m.assigned);
    assert.ok(all.length > 0);
    assert.equal(new Set(all.map(a => a.id)).size, all.length);
    assert.ok(awards.every(m => m.assigned.length <= 3));
    assert.ok(all.every(a => a.category === (victory ? 'Victory' : 'Defeat')));
    assert.ok(all.every(a => a.title && a.description && a.icon));
  }
});

test('stealthed incoming war hits (attacker: null) still count toward hits received (losses)', () => {
  const stealthedIncoming = flattenAttackToDrizzle({
    id: 901,
    started: 1_700_000_500,
    ended: 1_700_000_505,
    attacker: undefined,
    defender: { id: 10, name: 'DefenderTen', faction: { id: 42, name: 'Our Faction' } },
    result: 'Hospitalized',
    is_stealthed: true,
    is_ranked_war: true,
    modifiers: { war: 2 },
  });

  const report = buildWarMetrics([stealthedIncoming], [], 42, new Map([[10, 'Member']]), new Map([[10, 'DefenderTen']]));
  const member = report.attacks.members.find(m => m.attackerId === 10)!;
  assert.equal(member.losses, 1);
  assert.equal(member.inside, 0);
});

test('revivesFull compact shape (faction_id without names) classifies revives and resolves names from roster', () => {
  const friendlyRevive = flattenReviveToDrizzle({
    id: 501,
    timestamp: 1_700_000_600,
    reviver: { id: 77, faction_id: 42 },
    target: { id: 88, faction_id: 42 },
    success_chance: 0.92,
    result: 'success',
  });
  const enemyRevive = flattenReviveToDrizzle({
    id: 502,
    timestamp: 1_700_000_610,
    reviver: { id: 77, faction_id: 42 },
    target: { id: 99, faction_id: 999 },
    success_chance: 0.85,
    result: 'success',
  });

  const report = buildWarMetrics(
    [],
    [friendlyRevive, enemyRevive],
    42,
    new Map([[77, 'Medic']]),
    new Map([[77, 'DrNoir']]),
  );
  assert.equal(report.revives.total, 2);
  assert.equal(report.revives.members[0].member, 'DrNoir');
  assert.equal(report.revives.members[0].defensive, 1);
  assert.equal(report.revives.members[0].offensive, 1);
  assert.equal(report.attacks.members[0].defensiveRevives, 1);
  assert.equal(report.attacks.members[0].offensiveRevives, 1);
});

test('boundary-crossing chains exclude hits outside war bounds and solo/<10 chains stay excluded in completed-chain mode', () => {
  const warWindow: WarTimeWindow = { start: 1000, end: 2000 };
  const chains: FactionChainSummary[] = [
    // Chain crosses war start (900..1200), 25 hits
    { id: 1, chain: 25, respect: 120, start: 900, end: 1200 },
    // Failed chain attempt (<10 hits) inside war (1300..1400)
    { id: 2, chain: 5, respect: 12, start: 1300, end: 1400 },
    // Chain crosses war end (1900..2200), 50 hits
    { id: 3, chain: 50, respect: 250, start: 1900, end: 2200 },
  ];

  const rows: RawAttack[] = [
    // Pre-war hit in boundary-crossing chain #1 -> MUST be excluded from official war totals
    attack(1, 5, 1, 'Hospitalized', 1, { started: 940, ended: 950, defender_faction_id: 999, respect_gain: 3 }),
    // In-war hit in boundary-crossing chain #1 -> valid outside
    attack(2, 12, 1, 'Hospitalized', 1, { started: 1090, ended: 1100, defender_faction_id: 999, respect_gain: 3.5 }),
    // In-war hit in failed <10 chain #2 -> invalid_outside in chains-10-plus mode
    attack(3, 4, 1, 'Hospitalized', 1, { started: 1340, ended: 1350, defender_faction_id: 999, respect_gain: 2.0 }),
    // Solo non-chain outside hit inside war -> invalid_outside in chains-10-plus mode
    attack(4, 0, 1, 'Mugged', 1, { started: 1500, ended: 1505, defender_faction_id: 999, respect_gain: 1.5 }),
    // Official war hit inside war
    attack(5, 15, 2, 'Hospitalized', 1, { started: 1600, ended: 1605, defender_faction_id: 43, respect_gain: 5.5 }),
    // In-war hit in boundary-crossing chain #3 -> valid outside
    attack(6, 20, 1, 'Attacked', 1, { started: 1940, ended: 1950, defender_faction_id: 999, respect_gain: 4.0 }),
    // Post-war hit in boundary-crossing chain #3 -> MUST be excluded from official war totals
    attack(7, 25, 1, 'Hospitalized', 1, { started: 2050, ended: 2060, defender_faction_id: 999, respect_gain: 20 }),
  ];

  const chains10PlusFilter = buildOutsideHitFilter(
    { viewMode: 'simple', simpleMode: 'chains-10-plus', selectedChainIds: {} },
    chains,
    warWindow,
  );
  const report10Plus = buildWarMetrics(rows, [], 42, new Map([[1, 'Member']]), new Map(), {
    outsideHitFilter: chains10PlusFilter,
  });

  // Only attacks 2, 3, 4, 5, 6 are inside [1000, 2000]; attacks 1 & 7 outside war bounds are excluded completely
  assert.equal(report10Plus.attacks.total, 5);
  assert.equal(report10Plus.attacks.inside, 1);
  assert.equal(report10Plus.attacks.validOutside, 2, 'only hits in completed 10+ chains within war bounds count');
  assert.equal(report10Plus.attacks.invalidOutside, 2, 'failed <10 chain and solo hit excluded');
  const m = report10Plus.attacks.members[0];
  assert.equal(m.warHits, 1);
  assert.equal(m.outsideHits, 2);
  assert.equal(m.warRespect, 5.5);
  assert.equal(m.outsideRespect, 7.5);
  assert.equal(m.totalRespect, 13);

  // Fine-tune mode excluding chain #3 keeps only chain #1 outside hit
  const fineTuneFilter = buildOutsideHitFilter(
    { viewMode: 'fine-tune', simpleMode: 'chains-10-plus', selectedChainIds: { 1: true, 3: false } },
    chains,
    warWindow,
  );
  const fineTuneReport = buildWarMetrics(rows, [], 42, new Map([[1, 'Member']]), new Map(), {
    outsideHitFilter: fineTuneFilter,
  });
  assert.equal(fineTuneReport.attacks.validOutside, 1);
  assert.equal(fineTuneReport.attacks.members[0].outsideRespect, 3.5);

  // All-outside mode includes solo and <10 hits unless excludeNonChainOutsideHits is toggled
  const allOutsideFilter = buildOutsideHitFilter(
    { viewMode: 'simple', simpleMode: 'all-outside', selectedChainIds: {} },
    chains,
    warWindow,
  );
  const allOutsideReport = buildWarMetrics(rows, [], 42, new Map([[1, 'Member']]), new Map(), {
    outsideHitFilter: allOutsideFilter,
  });
  assert.equal(allOutsideReport.attacks.validOutside, 4);

  const excludeNonChainReport = buildWarMetrics(rows, [], 42, new Map([[1, 'Member']]), new Map(), {
    outsideHitFilter: allOutsideFilter,
    contributions: { excludeNonChainOutsideHits: true },
  });
  assert.equal(excludeNonChainReport.attacks.validOutside, 3, 'solo chain=0 outside hit excluded');
});

test('payout cutoff excludes post-cutoff attacks and revives while preserving full-war reference counts', () => {
  const rows: RawAttack[] = [
    attack(1, 1, 2, 'Hospitalized', 1, { started: 1000, ended: 1010, defender_faction_id: 43, respect_gain: 4.0 }),
    attack(2, 2, 2, 'Mugged', 1, { started: 1500, ended: 1510, defender_faction_id: 43, respect_gain: 3.5 }),
    attack(3, 3, 2, 'Hospitalized', 1, { started: 2500, ended: 2510, defender_faction_id: 43, respect_gain: 6.0 }),
  ];
  const revives = [
    flattenReviveToDrizzle({
      id: 10,
      timestamp: 1200,
      reviver: { id: 1, name: 'Member 1', faction: { id: 42 } },
      target: { id: 2, name: 'Mate', faction: { id: 42 } },
      success_chance: 90,
      result: 'success',
    }),
    flattenReviveToDrizzle({
      id: 11,
      timestamp: 2600,
      reviver: { id: 1, name: 'Member 1', faction: { id: 42 } },
      target: { id: 2, name: 'Mate', faction: { id: 42 } },
      success_chance: 90,
      result: 'success',
    }),
  ];

  const report = buildWarMetrics(rows, revives, 42, new Map([[1, 'Member']]), new Map(), {
    payoutCutoffTs: 2000,
  });

  // Filtered payout metrics reflect only <= 2000
  assert.equal(report.attacks.inside, 2);
  assert.equal(report.revives.total, 1);
  assert.equal(report.attacks.members[0].hospitalizations, 1);
  assert.equal(report.attacks.members[0].mugs, 1);
  assert.equal(report.attacks.members[0].warRespect, 7.5);

  // Full-war reference preserves pre-cutoff totals
  assert.ok(report.meta.fullWarReference);
  assert.equal(report.meta.fullWarReference.totalAttacks, 3);
  assert.equal(report.meta.fullWarReference.insideAttacks, 3);
  assert.equal(report.meta.fullWarReference.totalRevives, 2);
  assert.equal(report.meta.fullWarReference.totalRespect, 13.5);
  assert.equal(report.meta.fullWarReference.excludedAfterCutoffAttacks, 1);
  assert.equal(report.meta.fullWarReference.excludedAfterCutoffRevives, 1);
  assert.equal(report.meta.fullWarReference.payoutCutoffTs, 2000);
});

test('respect attribution, contribution exclusion toggles, and member exclusions adjust metrics and faction mean accurately', () => {
  const rows: RawAttack[] = [
    // Member 1: regular war hosp (5.25 respect), war chain-bonus hit at chain=10 (10 respect), valid outside mug (2.5 respect)
    attack(1, 9, 2, 'Hospitalized', 1, { started: 100, ended: 105, defender_faction_id: 43, respect_gain: 5.25 }),
    attack(2, 10, 2, 'Hospitalized', 1, { started: 110, ended: 115, defender_faction_id: 43, respect_gain: 10.0 }),
    attack(3, 11, 1, 'Mugged', 1, { started: 120, ended: 125, defender_faction_id: 999, respect_gain: 2.5 }),
    // Non-war assist & non-war loss by Member 1
    attack(4, 0, 1, 'Assist', 1, { started: 130, ended: 135, defender_faction_id: 999, respect_gain: 0 }),
    attack(5, 0, 1, 'Lost', 1, { started: 140, ended: 145, defender_faction_id: 999, respect_gain: 0 }),
    // Member 2 (alt to be excluded): 1 war hit
    attack(6, 12, 2, 'Hospitalized', 2, { started: 150, ended: 155, defender_faction_id: 43, respect_gain: 4.0 }),
  ];

  const roles = new Map([[1, 'Officer'], [2, 'Alt']]);

  // Baseline with all respect included
  const baseline = buildWarMetrics(rows, [], 42, roles);
  const m1Base = baseline.attacks.members.find((m) => m.attackerId === 1)!;
  assert.equal(m1Base.warRespect, 5.25);
  assert.equal(m1Base.chainBonusRespect, 10);
  assert.equal(m1Base.outsideRespect, 2.5);
  assert.equal(m1Base.totalRespect, 17.75);
  assert.equal(m1Base.hospitalizations, 2);
  assert.equal(m1Base.mugs, 1);
  assert.equal(m1Base.invalidOutside, 2);
  assert.equal(baseline.attacks.members.length, 2);

  // Exclude chain bonus respect, outside respect, non-war assists/losses, and alt member #2
  const filtered = buildWarMetrics(rows, [], 42, roles, new Map(), {
    contributions: {
      excludeChainBonusRespect: true,
      excludeOutsideRespect: true,
      excludeNonWarAssists: true,
      excludeNonWarLosses: true,
      excludedMemberIds: [2],
    },
  });

  assert.equal(filtered.attacks.members.length, 1);
  assert.equal(filtered.meta.fullWarReference?.excludedMemberCount, 1);
  const m1Filtered = filtered.attacks.members[0];
  assert.equal(m1Filtered.attackerId, 1);
  assert.equal(m1Filtered.warRespect, 5.25);
  assert.equal(m1Filtered.chainBonusRespect, 0);
  assert.equal(m1Filtered.outsideRespect, 0);
  assert.equal(m1Filtered.totalRespect, 5.25);
  assert.equal(m1Filtered.invalidOutside, 0, 'non-war assist and non-war loss excluded');
  assert.equal(m1Filtered.outsideLosses, 1, 'outsideLosses audit count stays tracked for Xanax tracking');
  assert.equal(filtered.meta.factionMeanValidScore, m1Filtered.validScore, 'excluded member removed from mean denominator');
});

test('buildWarMetrics splits defensive, offensive (opposing war faction), and outside (3rd-party) revives and tracks outside losses', () => {
  const rows: RawAttack[] = [
    attack(1, 1, 2, 'Hospitalized', 1, { started: 100, ended: 105, defender_faction_id: 43 }),
    attack(2, 0, 1, 'Lost', 1, { started: 110, ended: 115, defender_faction_id: 999 }),
    attack(3, 0, 1, 'Escape', 1, { started: 120, ended: 125, defender_faction_id: 999 }),
    attack(4, 0, 1, 'Mugged', 1, { started: 130, ended: 135, defender_faction_id: 999 }),
  ];

  const revives = [
    // Defensive revive (our faction 42)
    flattenReviveToDrizzle({
      id: 701,
      timestamp: 140,
      reviver: { id: 1, faction_id: 42 },
      target: { id: 2, faction_id: 42 },
      success_chance: 0.9,
      result: 'success',
    }),
    // Offensive revive (opposing war faction 43)
    flattenReviveToDrizzle({
      id: 702,
      timestamp: 150,
      reviver: { id: 1, faction_id: 42 },
      target: { id: 99, faction_id: 43 },
      success_chance: 0.8,
      result: 'success',
    }),
    // Outside revive (3rd-party faction 888)
    flattenReviveToDrizzle({
      id: 703,
      timestamp: 160,
      reviver: { id: 1, faction_id: 42 },
      target: { id: 555, faction_id: 888 },
      success_chance: 0.75,
      result: 'success',
    }),
    // Failed revive
    flattenReviveToDrizzle({
      id: 704,
      timestamp: 170,
      reviver: { id: 1, faction_id: 42 },
      target: { id: 2, faction_id: 42 },
      success_chance: 0.5,
      result: 'failure',
    }),
  ];

  const report = buildWarMetrics(rows, revives, 42, new Map([[1, 'Leader']]), new Map([[1, 'Alice']]));
  const m = report.attacks.members[0];
  const r = report.revives.members[0];

  assert.equal(m.outsideLosses, 2);
  assert.equal(m.outsideNonChainWins, 1);
  assert.equal(report.attacks.outsideLosses, 2);

  assert.equal(m.defensiveRevives, 1);
  assert.equal(m.offensiveRevives, 1);
  assert.equal(m.outsideRevives, 1);
  assert.equal(m.failedRevives, 1);
  assert.equal(r.defensive, 1);
  assert.equal(r.offensive, 1);
  assert.equal(r.outside, 1);
  assert.equal(r.failed, 1);
  assert.equal(report.meta.totalDefensiveRevives, 1);
  assert.equal(report.meta.totalOffensiveRevives, 1);
  assert.equal(report.meta.totalOutsideRevives, 1);
});

test('avgFairFight averages strictly winning war hits and excludes outside hits, war losses, and assists', () => {
  const rows: RawAttack[] = [
    // Member 1: 2 winning war hits (2.40x and 1.00x) -> avg = 1.70x
    attack(1, 1, 2, 'Hospitalized', 1, { defender_faction_id: 43, mod_fair_fight: 2.4 }),
    attack(2, 2, 2, 'Attacked', 1, { defender_faction_id: 43, mod_fair_fight: 1.0 }),
    // Non-winning war attempts and outside hits must NOT affect avgFairFight
    attack(3, 0, 1, 'Lost', 1, { defender_faction_id: 43, is_ranked_war: false, mod_fair_fight: 3.0 }),
    attack(4, 0, 1, 'Escape', 1, { defender_faction_id: 43, is_ranked_war: false, mod_fair_fight: 3.0 }),
    attack(5, 0, 1, 'Assist', 1, { defender_faction_id: 43, is_ranked_war: false, mod_fair_fight: 3.0 }),
    attack(6, 3, 1, 'Mugged', 1, { defender_faction_id: 999, is_ranked_war: false, mod_fair_fight: 3.0 }),
    // Member 2: only outside mug (3.00x) and war loss -> avgFairFight must be 0
    attack(7, 4, 1, 'Mugged', 2, { defender_faction_id: 999, is_ranked_war: false, mod_fair_fight: 3.0 }),
    attack(8, 0, 1, 'Lost', 2, { defender_faction_id: 43, is_ranked_war: false, mod_fair_fight: 2.5 }),
  ];

  const report = buildWarMetrics(rows, [], 42, new Map([[1, 'Member'], [2, 'Member']]));
  const m1 = report.attacks.members.find(m => m.attackerId === 1)!;
  const m2 = report.attacks.members.find(m => m.attackerId === 2)!;

  assert.equal(Number(m1.avgFairFight.toFixed(2)), 1.7);
  assert.equal(m2.avgFairFight, 0);
});

test('EMT/Doctor revive accolades count only war revives (defensive + offensive) and ignore outside-only revives', () => {
  const rows: RawAttack[] = [
    attack(1, 1, 2, 'Hospitalized', 1, { defender_faction_id: 43 }),
  ];
  const outsideOnlyRevive = [
    flattenReviveToDrizzle({
      id: 801,
      timestamp: 200,
      reviver: { id: 2, name: 'OutsideMedic', faction_id: 42 },
      target: { id: 555, faction_id: 888 }, // 3rd-party outside faction
      success_chance: 0.9,
      result: 'success',
    }),
  ];

  const report = buildWarMetrics(
    rows,
    outsideOnlyRevive,
    42,
    new Map([[1, 'Member'], [2, 'Member']]),
    new Map([[1, 'Fighter'], [2, 'OutsideMedic']]),
  );

  assert.equal(report.meta.totalDefensiveRevives, 0);
  assert.equal(report.meta.totalOffensiveRevives, 0);
  assert.equal(report.meta.totalOutsideRevives, 1);

  for (const isVictory of [true, false]) {
    const awards = assignAccolades(report, isVictory);
    const awardedIds = awards.flatMap(m => [...m.assigned, ...m.applicable]).map(a => a.id);
    assert.equal(awardedIds.includes('the_defibrillator'), false);
    assert.equal(awardedIds.includes('sisyphus'), false);
  }
});

test('Highest Average Fair Fight requires minimum war wins (>= 3, fallback >= 2) and rejects 1-hit flukes', () => {
  // Member 1: 1-hit 3.00x fluke; Member 2: 3 war wins at 2.40x
  const rows: RawAttack[] = [
    attack(1, 1, 2, 'Hospitalized', 1, { defender_faction_id: 43, mod_fair_fight: 3.0 }),
    attack(2, 2, 2, 'Hospitalized', 2, { defender_faction_id: 43, mod_fair_fight: 2.4 }),
    attack(3, 3, 2, 'Hospitalized', 2, { defender_faction_id: 43, mod_fair_fight: 2.4 }),
    attack(4, 4, 2, 'Hospitalized', 2, { defender_faction_id: 43, mod_fair_fight: 2.4 }),
  ];
  const roles = new Map([[1, 'Member'], [2, 'Member']]);
  const names = new Map([[1, 'OneHitFluke'], [2, 'SteadyFighter']]);
  const report = buildWarMetrics(rows, [], 42, roles, names);

  for (const [isVictory, awardId] of [[true, 'ankle_biter'], [false, 'the_giant_slayer']] as const) {
    const awards = assignAccolades(report, isVictory);
    const winner = awards.find(m => [...m.assigned, ...m.applicable].some(a => a.id === awardId));
    assert.ok(winner, `Expected ${awardId} to be awarded`);
    assert.equal(winner.memberId, 2, '3-win fighter must beat 1-hit 3.0x fluke');
  }

  // Fallback to >= 2 war wins when nobody has 3, still excluding 1-hit fluke
  const twoWinRows: RawAttack[] = [
    attack(1, 1, 2, 'Hospitalized', 1, { defender_faction_id: 43, mod_fair_fight: 3.0 }),
    attack(2, 2, 2, 'Hospitalized', 2, { defender_faction_id: 43, mod_fair_fight: 2.2 }),
    attack(3, 3, 2, 'Hospitalized', 2, { defender_faction_id: 43, mod_fair_fight: 2.2 }),
  ];
  const twoWinReport = buildWarMetrics(twoWinRows, [], 42, roles, names);
  const twoWinAwards = assignAccolades(twoWinReport, false);
  const twoWinWinner = twoWinAwards.find(m => [...m.assigned, ...m.applicable].some(a => a.id === 'the_giant_slayer'));
  assert.equal(twoWinWinner?.memberId, 2);

  // Nobody has >= 2 war wins -> do not award Giant Slayer / Ankle Biter to a 1-hit fluke
  const oneWinOnlyRows: RawAttack[] = [
    attack(1, 1, 2, 'Hospitalized', 1, { defender_faction_id: 43, mod_fair_fight: 3.0 }),
    attack(2, 2, 2, 'Hospitalized', 2, { defender_faction_id: 43, mod_fair_fight: 2.5 }),
  ];
  const oneWinReport = buildWarMetrics(oneWinOnlyRows, [], 42, roles, names);
  for (const [isVictory, awardId] of [[true, 'ankle_biter'], [false, 'the_giant_slayer']] as const) {
    const awards = assignAccolades(oneWinReport, isVictory);
    const awardedIds = awards.flatMap(m => [...m.assigned, ...m.applicable]).map(a => a.id);
    assert.equal(awardedIds.includes(awardId), false, `${awardId} must not be awarded off 1 hit`);
  }
});

test('accolade icons match award themes and every accolade resolves to bundled Phosphor SVG markup', () => {
  assert.equal(accoladeGlyph('violinist_on_titanic'), 'trophy');
  assert.equal(accoladeGlyph('sisyphus'), 'first-aid-kit');
  assert.equal(accoladeGlyph('the_escapist'), 'airplane-tilt');

  for (const acc of ACCOLADES) {
    const markup = accoladeIconMarkup(acc.id, 'bold');
    assert.ok(markup.body.includes('<path'), `Expected bundled SVG markup for accolade ${acc.id}`);
  }
});
