import http from 'node:http';
import { pathToFileURL } from 'node:url';

export const MOCK_FACTION_ID = 99500;
export const MOCK_FACTION_NAME = 'The Ink Syndicate';
export const MOCK_FACTION_TAG = 'INK';
export const MOCK_LEADER_ID = 990001;
export const MOCK_LEADER_NAME = 'PressEditor';

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 4399;

const BONUS_CHAIN_MILESTONES = new Set([10, 25, 50, 100, 250, 500, 1000]);

/**
 * 18-member faction roster:
 * - 5 top hitters (990001..990005)
 * - 6 active supporters (990006..990011)
 * - 3 non-chain outside hitters (990012..990014)
 * - 4 zero-hit slackers (990015..990018)
 */
const OUR_ROSTER = [
  { id: 990001, name: 'PressEditor', position: 'Leader', level: 84, tier: 'top' },
  { id: 990002, name: 'LeadType', position: 'Co-leader', level: 79, tier: 'top' },
  { id: 990003, name: 'Broadsheet', position: 'War Captain', level: 75, tier: 'top' },
  { id: 990004, name: 'CopyDesk', position: 'Officer', level: 71, tier: 'top' },
  { id: 990005, name: 'WireService', position: 'Officer', level: 68, tier: 'top' },
  { id: 990006, name: 'InkRunner', position: 'Member', level: 62, tier: 'support' },
  { id: 990007, name: 'Headline', position: 'Member', level: 58, tier: 'support' },
  { id: 990008, name: 'Typesetter', position: 'Member', level: 55, tier: 'support' },
  { id: 990009, name: 'ProofReader', position: 'Member', level: 52, tier: 'support' },
  { id: 990010, name: 'NightDesk', position: 'Member', level: 49, tier: 'support' },
  { id: 990011, name: 'Columnist', position: 'Member', level: 46, tier: 'support' },
  { id: 990012, name: 'Freelancer', position: 'Member', level: 44, tier: 'outside' },
  { id: 990013, name: 'Stringer', position: 'Member', level: 41, tier: 'outside' },
  { id: 990014, name: 'Bylines', position: 'Member', level: 39, tier: 'outside' },
  { id: 990015, name: 'Deadline', position: 'Recruit', level: 34, tier: 'slacker' },
  { id: 990016, name: 'Footnote', position: 'Recruit', level: 31, tier: 'slacker' },
  { id: 990017, name: 'Errata', position: 'Recruit', level: 28, tier: 'slacker' },
  { id: 990018, name: 'BackIssue', position: 'Recruit', level: 25, tier: 'slacker' },
];

const OPP_WAR1_FACTION = { id: 88210, name: 'Velvet Revolver' };
const OPP_WAR1_ROSTER = Array.from({ length: 12 }, (_, idx) => ({
  id: 882101 + idx,
  name: [
    'VelvetViper',
    'BrassKnuckle',
    'SilverBarrel',
    'CrimsonTrigger',
    'Nocturne',
    'HollowPoint',
    'IronSight',
    'SmokeTrail',
    'BlackPowder',
    'Recoil',
    'ChamberSix',
    'ColdSteel',
  ][idx],
  level: 78 - idx * 3,
}));

const OPP_WAR2_FACTION = { id: 88340, name: 'Iron Foundry' };
const OPP_WAR2_ROSTER = Array.from({ length: 12 }, (_, idx) => ({
  id: 883401 + idx,
  name: [
    'AnvilStrike',
    'SlagHeap',
    'MoltenCore',
    'ForgedBlade',
    'Crucible',
    'HammerFall',
    'SmeltMaster',
    'CinderBlock',
    'QuenchTank',
    'BlastFurnace',
    'Tongs',
    'Ingot',
  ][idx],
  level: 80 - idx * 3,
}));

const OUTSIDE_TARGETS_FACTION = { id: 77200, name: 'Stray Cats' };
const OUTSIDE_TARGETS = [
  { id: 772001, name: 'AlleyCat', level: 38 },
  { id: 772002, name: 'Marmalade', level: 42 },
  { id: 772003, name: 'Tabby', level: 35 },
  { id: 772004, name: 'Whiskers', level: 47 },
  { id: 772005, name: 'Tomcat', level: 51 },
  { id: 772006, name: 'Calico', level: 33 },
];

const OUTSIDE_REVIVE_FACTION = { id: 77100, name: 'Neutral Clinic' };
const OUTSIDE_REVIVE_TARGETS = [
  { id: 771001, name: 'DrVance', level: 54 },
  { id: 771002, name: 'NurseKaye', level: 48 },
];

const ITEM_CATALOG = [
  { id: 206, name: 'Xanax', type: 'Drug', category: 'drugs', marketPrice: 835_000 },
  { id: 197, name: 'Ecstasy', type: 'Drug', category: 'drugs', marketPrice: 46_500 },
  { id: 67, name: 'First Aid Kit', type: 'Medical', category: 'medical', marketPrice: 22_500 },
  { id: 68, name: 'Small First Aid Kit', type: 'Medical', category: 'medical', marketPrice: 11_200 },
  { id: 731, name: 'Empty Blood Bag', type: 'Medical', category: 'medical', marketPrice: 14_000 },
  { id: 737, name: 'Blood Bag : O+', type: 'Medical', category: 'medical', marketPrice: 28_000 },
  { id: 222, name: 'Flash Grenade', type: 'Temporary', category: 'temporary', marketPrice: 16_500 },
  { id: 226, name: 'Smoke Grenade', type: 'Temporary', category: 'temporary', marketPrice: 64_000 },
  { id: 399, name: 'ArmaLite M-15A4', type: 'Primary', category: 'weapons', marketPrice: 16_500_000 },
  { id: 232, name: 'Enfield SA-80', type: 'Primary', category: 'weapons', marketPrice: 8_200_000 },
  { id: 538, name: 'Macana', type: 'Melee', category: 'weapons', marketPrice: 4_400_000 },
  { id: 651, name: 'Combat Vest', type: 'Defensive', category: 'armor', marketPrice: 5_600_000 },
  { id: 652, name: 'Combat Helmet', type: 'Defensive', category: 'armor', marketPrice: 4_900_000 },
  { id: 530, name: 'Can of Goose Juice', type: 'Energy Drink', category: 'boosters', marketPrice: 620_000 },
  { id: 180, name: 'Bottle of Beer', type: 'Alcohol', category: 'boosters', marketPrice: 750 },
  { id: 1118, name: 'Armor Cache', type: 'Supply Pack', category: 'caches', marketPrice: 145_000_000 },
  { id: 1119, name: 'Melee Cache', type: 'Supply Pack', category: 'caches', marketPrice: 118_000_000 },
  { id: 1120, name: 'Small Arms Cache', type: 'Supply Pack', category: 'caches', marketPrice: 96_000_000 },
  { id: 1121, name: 'Medium Arms Cache', type: 'Supply Pack', category: 'caches', marketPrice: 182_000_000 },
  { id: 1122, name: 'Heavy Arms Cache', type: 'Supply Pack', category: 'caches', marketPrice: 245_000_000 },
  { id: 817, name: 'Cesium-137', type: 'Special', category: 'cesium', marketPrice: 185_000_000 },
];

const ITEM_BY_ID = new Map(ITEM_CATALOG.map((item) => [item.id, item]));

function round2(n) {
  return Math.round(n * 100) / 100;
}

function profileLink(member) {
  return `<a href="http://www.torn.com/profiles.php?XID=${member.id}">${member.name}</a>`;
}

function stripTags(html) {
  return html.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
}

function chainBonusRespectFor(milestone) {
  switch (milestone) {
    case 10:
      return 10;
    case 25:
      return 20;
    case 50:
      return 40;
    case 100:
      return 80;
    case 250:
      return 160;
    default:
      return 0;
  }
}

function buildChainReport(chainSummary, chainAttacks) {
  const attackerMap = new Map();
  const targetSet = new Set();
  const bonuses = [];
  const details = {
    chain: chainSummary.chain,
    respect: 0,
    members: 0,
    targets: 0,
    war: 0,
    best: 0,
    leave: 0,
    mug: 0,
    hospitalize: 0,
    assists: 0,
    retaliations: 0,
    overseas: 0,
    draws: 0,
    escapes: 0,
    losses: 0,
  };

  for (const atk of chainAttacks) {
    const attackerId = atk.attacker?.id;
    const defenderId = atk.defender?.id;
    if (defenderId) targetSet.add(defenderId);
    const respect = atk.respect_gain ?? 0;
    details.respect = round2(details.respect + respect);
    if (respect > details.best) details.best = respect;
    if (atk.is_ranked_war) details.war += 1;
    if ((atk.modifiers?.retaliation ?? 1) > 1) details.retaliations += 1;
    if ((atk.modifiers?.overseas ?? 1) > 1) details.overseas += 1;

    switch (atk.result) {
      case 'Attacked':
        details.leave += 1;
        break;
      case 'Mugged':
        details.mug += 1;
        break;
      case 'Hospitalized':
        details.hospitalize += 1;
        break;
      case 'Assist':
        details.assists += 1;
        break;
      case 'Stalemate':
        details.draws += 1;
        break;
      case 'Escape':
        details.escapes += 1;
        break;
      case 'Lost':
      case 'Interrupted':
      case 'Timeout':
        details.losses += 1;
        break;
    }

    if (BONUS_CHAIN_MILESTONES.has(atk.chain) && attackerId) {
      bonuses.push({
        attacker_id: attackerId,
        defender_id: defenderId ?? 0,
        chain: atk.chain,
        respect,
      });
    }

    if (!attackerId) continue;
    let entry = attackerMap.get(attackerId);
    if (!entry) {
      entry = {
        id: attackerId,
        attacks: {
          total: 0,
          leave: 0,
          mug: 0,
          hospitalize: 0,
          assists: 0,
          retaliations: 0,
          overseas: 0,
          draws: 0,
          escape: 0,
          losses: 0,
        },
        respect: {
          total: 0,
          average: 0,
          best: 0,
        },
      };
      attackerMap.set(attackerId, entry);
    }
    entry.attacks.total += 1;
    if (atk.result === 'Attacked') entry.attacks.leave += 1;
    else if (atk.result === 'Mugged') entry.attacks.mug += 1;
    else if (atk.result === 'Hospitalized') entry.attacks.hospitalize += 1;
    else if (atk.result === 'Assist') entry.attacks.assists += 1;
    else if (atk.result === 'Stalemate') entry.attacks.draws += 1;
    else if (atk.result === 'Escape') entry.attacks.escape += 1;
    else if (atk.result === 'Lost' || atk.result === 'Interrupted' || atk.result === 'Timeout') {
      entry.attacks.losses += 1;
    }
    if ((atk.modifiers?.retaliation ?? 1) > 1) entry.attacks.retaliations += 1;
    if ((atk.modifiers?.overseas ?? 1) > 1) entry.attacks.overseas += 1;

    entry.respect.total = round2(entry.respect.total + respect);
    if (respect > entry.respect.best) entry.respect.best = respect;
  }

  const attackers = Array.from(attackerMap.values()).map((entry) => ({
    ...entry,
    respect: {
      ...entry.respect,
      average: entry.attacks.total > 0 ? round2(entry.respect.total / entry.attacks.total) : 0,
    },
  }));

  details.members = attackers.length;
  details.targets = targetSet.size;

  return {
    id: chainSummary.id,
    faction_id: MOCK_FACTION_ID,
    start: chainSummary.start,
    end: chainSummary.end,
    details,
    bonuses,
    attackers,
  };
}

function buildWarMemberStats(warAttacks, factionId, roster) {
  const byMember = new Map();
  for (const m of roster) {
    byMember.set(m.id, { id: m.id, name: m.name, level: m.level, attacks: 0, score: 0 });
  }
  for (const atk of warAttacks) {
    if (atk.attacker?.faction?.id !== factionId) continue;
    if (!atk.is_ranked_war) continue;
    if (['Lost', 'Stalemate', 'Escape', 'Interrupted', 'Timeout', 'Assist'].includes(atk.result)) {
      continue;
    }
    const row = byMember.get(atk.attacker.id);
    if (!row) continue;
    row.attacks += 1;
    row.score = round2(row.score + (atk.respect_gain ?? 0));
  }
  return Array.from(byMember.values())
    .filter((row) => row.attacks > 0)
    .sort((a, b) => b.score - a.score);
}

export function createMockDataset(options = {}) {
  // Anchor timestamps to a recent round hour so wars & armory history feel current
  const nowTs =
    typeof options.nowTs === 'number' && Number.isFinite(options.nowTs)
      ? Math.floor(options.nowTs)
      : Math.floor(Date.now() / 1000);
  const anchorTs = nowTs - (nowTs % 60);

  const war1Start = anchorTs - 4 * 86400;
  const war1End = anchorTs - 2 * 86400;
  const war2Start = anchorTs - 18 * 86400;
  const war2End = anchorTs - 16 * 86400;

  const topHitters = OUR_ROSTER.filter((m) => m.tier === 'top');
  const supporters = OUR_ROSTER.filter((m) => m.tier === 'support');
  const activeWarMembers = [...topHitters, ...supporters];
  const outsideHitters = OUR_ROSTER.filter((m) => m.tier === 'outside');

  let nextAttackId = 9000001;
  const attacks = [];

  function makeAttack({
    started,
    duration = 14,
    attacker,
    attackerFaction,
    defender,
    defenderFaction,
    result = 'Hospitalized',
    respectGain = 0,
    respectLoss = 0,
    chain = 0,
    isRankedWar = false,
    isInterrupted = false,
    fairFight = 2.6,
    warMod = 1,
    retaliation = 1,
    group = 1,
    overseas = 1,
    chainMod = 1,
    warlord = 1,
  }) {
    const id = nextAttackId++;
    const atk = {
      id,
      code: `mock-atk-${id}`,
      started,
      ended: started + duration,
      attacker: {
        id: attacker.id,
        name: attacker.name,
        level: attacker.level,
        faction: attackerFaction,
      },
      defender: {
        id: defender.id,
        name: defender.name,
        level: defender.level,
        faction: defenderFaction,
      },
      result,
      respect_gain: round2(respectGain),
      respect_loss: round2(respectLoss),
      chain,
      is_interrupted: isInterrupted,
      is_stealthed: false,
      is_raid: false,
      is_ranked_war: isRankedWar,
      modifiers: {
        fair_fight: round2(fairFight),
        war: warMod,
        retaliation,
        group,
        overseas,
        chain: chainMod,
        warlord,
      },
      finishing_hit_effects: [],
    };
    attacks.push(atk);
    return atk;
  }

  const ourFactionRef = { id: MOCK_FACTION_ID, name: MOCK_FACTION_NAME };

  // ── War 1 (Completed Victory vs Velvet Revolver) ──────────────────────────
  const war1Attacks = [];
  const pushWar1Attack = (spec) => {
    const atk = makeAttack(spec);
    war1Attacks.push(atk);
    return atk;
  };

  // Chain 60101: 100-hit chain inside War 1 (78 war hits + 22 valid chain outside hits)
  const chain1Start = war1Start + 3600;
  const chain1Attacks = [];
  for (let c = 1; c <= 100; c++) {
    const ts = chain1Start + (c - 1) * 105;
    const isMilestone = BONUS_CHAIN_MILESTONES.has(c);
    // Keep milestone hits as war hits so legacy bonus-group detection AND chain picker both validate
    const isOutsideChainHit = !isMilestone && c % 5 === 3;
    const attacker = isOutsideChainHit
      ? supporters[(c + 1) % supporters.length]
      : activeWarMembers[c % 3 === 0 ? c % topHitters.length : c % activeWarMembers.length];

    if (isOutsideChainHit) {
      const defender = OUTSIDE_TARGETS[c % OUTSIDE_TARGETS.length];
      const result = c % 10 === 3 ? 'Mugged' : 'Attacked';
      const fairFight = 2.1 + (c % 5) * 0.2;
      const chainMod = round2(1 + Math.min(0.65, c * 0.005));
      const respectGain = round2(2.4 * fairFight * chainMod * 0.55);
      chain1Attacks.push(
        pushWar1Attack({
          started: ts,
          attacker,
          attackerFaction: ourFactionRef,
          defender,
          defenderFaction: OUTSIDE_TARGETS_FACTION,
          result,
          respectGain,
          chain: c,
          isRankedWar: false,
          fairFight,
          warMod: 1,
          chainMod,
        }),
      );
    } else {
      const defender = OPP_WAR1_ROSTER[c % OPP_WAR1_ROSTER.length];
      const isRetal = !isMilestone && c % 17 === 0;
      const isOverseas = !isMilestone && c % 19 === 0;
      const isGroupWin = !isMilestone && (c === 14 || c === 36 || c === 62 || c === 84);
      const result = c % 9 === 0 ? 'Mugged' : c % 3 === 0 ? 'Attacked' : 'Hospitalized';
      const fairFight = attacker.tier === 'top' ? 2.85 + (c % 3) * 0.07 : 2.35 + (c % 4) * 0.15;
      const chainMod = isMilestone ? 2.0 : round2(1 + Math.min(0.85, c * 0.006));
      const retalMod = isRetal ? 1.5 : 1;
      const overseasMod = isOverseas ? 1.25 : 1;
      const groupMod = isGroupWin ? 1.25 : 1;
      const warlordMod = attacker.id === 990002 && c % 8 === 0 ? 1.15 : 1;
      const respectGain = isMilestone
        ? chainBonusRespectFor(c)
        : round2(3.1 * fairFight * 2 * retalMod * overseasMod * groupMod * chainMod * warlordMod * 0.35);

      const mainHit = pushWar1Attack({
        started: ts,
        attacker,
        attackerFaction: ourFactionRef,
        defender,
        defenderFaction: OPP_WAR1_FACTION,
        result,
        respectGain,
        chain: c,
        isRankedWar: true,
        fairFight,
        warMod: 2,
        retaliation: retalMod,
        group: groupMod,
        overseas: overseasMod,
        chainMod,
        warlord: warlordMod,
      });
      chain1Attacks.push(mainHit);

      // Pair verified war assists within 5 seconds of a teammate's winning group war hit
      if (isGroupWin) {
        const helper = supporters[(c + 2) % supporters.length];
        if (helper.id !== attacker.id) {
          pushWar1Attack({
            started: ts - 4,
            duration: 15,
            attacker: helper,
            attackerFaction: ourFactionRef,
            defender,
            defenderFaction: OPP_WAR1_FACTION,
            result: 'Assist',
            respectGain: 0,
            chain: 0,
            isRankedWar: true,
            fairFight: 1.0,
            warMod: 1,
            group: 1.25,
          });
        }
      }
    }
  }
  const chain1End = chain1Attacks[chain1Attacks.length - 1].ended;

  // Chain 60102: 25-hit chain inside War 1 (20 war hits + 5 valid chain outside hits)
  const chain2Start = war1Start + 22 * 3600;
  const chain2Attacks = [];
  for (let c = 1; c <= 25; c++) {
    const ts = chain2Start + (c - 1) * 115;
    const isMilestone = BONUS_CHAIN_MILESTONES.has(c);
    const isOutsideChainHit = !isMilestone && c % 5 === 4;
    const attacker = isOutsideChainHit
      ? supporters[c % supporters.length]
      : activeWarMembers[(c + 2) % activeWarMembers.length];

    if (isOutsideChainHit) {
      const defender = OUTSIDE_TARGETS[c % OUTSIDE_TARGETS.length];
      chain2Attacks.push(
        pushWar1Attack({
          started: ts,
          attacker,
          attackerFaction: ourFactionRef,
          defender,
          defenderFaction: OUTSIDE_TARGETS_FACTION,
          result: 'Attacked',
          respectGain: round2(2.6 + (c % 3) * 0.4),
          chain: c,
          isRankedWar: false,
          fairFight: 2.4,
          warMod: 1,
          chainMod: round2(1 + c * 0.01),
        }),
      );
    } else {
      const defender = OPP_WAR1_ROSTER[(c + 4) % OPP_WAR1_ROSTER.length];
      const isRetal = !isMilestone && c === 16;
      const isOverseas = !isMilestone && c === 21;
      const fairFight = attacker.tier === 'top' ? 2.9 : 2.5;
      const respectGain = isMilestone ? chainBonusRespectFor(c) : round2(5.4 * (isRetal ? 1.5 : 1) * (isOverseas ? 1.25 : 1));
      chain2Attacks.push(
        pushWar1Attack({
          started: ts,
          attacker,
          attackerFaction: ourFactionRef,
          defender,
          defenderFaction: OPP_WAR1_FACTION,
          result: c % 4 === 0 ? 'Attacked' : 'Hospitalized',
          respectGain,
          chain: c,
          isRankedWar: true,
          fairFight,
          warMod: 2,
          retaliation: isRetal ? 1.5 : 1,
          overseas: isOverseas ? 1.25 : 1,
          chainMod: isMilestone ? 2.0 : round2(1 + c * 0.01),
        }),
      );
    }
  }
  const chain2End = chain2Attacks[chain2Attacks.length - 1].ended;

  // Additional non-chain War 1 events (losses, unverified assist, friendly hosps, incoming hits, outside non-chain hits)
  const midWar1Ts = war1Start + 14 * 3600;

  // Unverified war assist (no matching teammate group win)
  pushWar1Attack({
    started: midWar1Ts + 120,
    attacker: supporters[2], // Typesetter
    attackerFaction: ourFactionRef,
    defender: OPP_WAR1_ROSTER[1],
    defenderFaction: OPP_WAR1_FACTION,
    result: 'Assist',
    respectGain: 0,
    chain: 0,
    isRankedWar: true,
    fairFight: 1.0,
    warMod: 1,
  });

  // Outgoing war losses (Lost, Stalemate, Escape, Interrupted)
  const warLossSpecs = [
    { attacker: supporters[2], defender: OPP_WAR1_ROSTER[0], result: 'Lost', offset: 300 },
    { attacker: supporters[5], defender: OPP_WAR1_ROSTER[1], result: 'Lost', offset: 480 },
    { attacker: supporters[3], defender: OPP_WAR1_ROSTER[2], result: 'Stalemate', offset: 660 },
    { attacker: supporters[4], defender: OPP_WAR1_ROSTER[3], result: 'Escape', offset: 840 },
    { attacker: topHitters[3], defender: OPP_WAR1_ROSTER[0], result: 'Interrupted', isInterrupted: true, offset: 1020 },
    { attacker: supporters[5], defender: OPP_WAR1_ROSTER[4], result: 'Lost', offset: 1200 },
  ];
  for (const spec of warLossSpecs) {
    pushWar1Attack({
      started: midWar1Ts + spec.offset,
      attacker: spec.attacker,
      attackerFaction: ourFactionRef,
      defender: spec.defender,
      defenderFaction: OPP_WAR1_FACTION,
      result: spec.result,
      respectGain: 0,
      respectLoss: spec.result === 'Lost' ? 1.5 : 0,
      chain: 0,
      isRankedWar: true,
      isInterrupted: Boolean(spec.isInterrupted),
      fairFight: 2.75,
      warMod: 1,
    });
  }

  // Friendly / defensive hospitalizations (our member hospitalizes a teammate to turtle them)
  const friendlyHospSpecs = [
    { attacker: supporters[3], defender: topHitters[0], offset: 1600 }, // ProofReader -> PressEditor
    { attacker: supporters[3], defender: topHitters[1], offset: 2200 }, // ProofReader -> LeadType
    { attacker: supporters[0], defender: topHitters[2], offset: 2800 }, // InkRunner -> Broadsheet
  ];
  for (const spec of friendlyHospSpecs) {
    pushWar1Attack({
      started: midWar1Ts + spec.offset,
      attacker: spec.attacker,
      attackerFaction: ourFactionRef,
      defender: spec.defender,
      defenderFaction: ourFactionRef,
      result: 'Hospitalized',
      respectGain: 0,
      chain: 0,
      isRankedWar: false,
      fairFight: 1.0,
      warMod: 1,
    });
  }

  // Incoming war hits from Velvet Revolver against our members (populates defensive losses)
  for (let i = 0; i < 24; i++) {
    const oppAttacker = OPP_WAR1_ROSTER[i % OPP_WAR1_ROSTER.length];
    const ourDefender = OUR_ROSTER[i % 14];
    pushWar1Attack({
      started: war1Start + 5 * 3600 + i * 3200,
      attacker: oppAttacker,
      attackerFaction: OPP_WAR1_FACTION,
      defender: ourDefender,
      defenderFaction: ourFactionRef,
      result: i % 3 === 0 ? 'Attacked' : 'Hospitalized',
      respectGain: round2(4.2 + (i % 5) * 0.65),
      respectLoss: round2(1.4 + (i % 4) * 0.25),
      chain: (i % 15) + 1,
      isRankedWar: true,
      fairFight: 2.5 + (i % 4) * 0.12,
      warMod: 2,
    });
  }

  // Non-chain outside hits + outside losses by the 3 outside hitters (Freelancer, Stringer, Bylines)
  const outsideSpecs = [
    { member: outsideHitters[0], result: 'Mugged', offset: 3600 },
    { member: outsideHitters[0], result: 'Attacked', offset: 4100 },
    { member: outsideHitters[0], result: 'Mugged', offset: 4700 },
    { member: outsideHitters[0], result: 'Lost', offset: 5300 },
    { member: outsideHitters[1], result: 'Mugged', offset: 5900 },
    { member: outsideHitters[1], result: 'Hospitalized', offset: 6500 },
    { member: outsideHitters[1], result: 'Mugged', offset: 7100 },
    { member: outsideHitters[1], result: 'Lost', offset: 7700 },
    { member: outsideHitters[1], result: 'Stalemate', offset: 8300 },
    { member: outsideHitters[2], result: 'Attacked', offset: 8900 },
    { member: outsideHitters[2], result: 'Mugged', offset: 9500 },
    { member: outsideHitters[2], result: 'Lost', offset: 10100 },
  ];
  for (let i = 0; i < outsideSpecs.length; i++) {
    const spec = outsideSpecs[i];
    const defender = OUTSIDE_TARGETS[i % OUTSIDE_TARGETS.length];
    const isLoss = spec.result === 'Lost' || spec.result === 'Stalemate';
    pushWar1Attack({
      started: midWar1Ts + spec.offset,
      attacker: spec.member,
      attackerFaction: ourFactionRef,
      defender,
      defenderFaction: OUTSIDE_TARGETS_FACTION,
      result: spec.result,
      respectGain: isLoss ? 0 : round2(1.8 + (i % 3) * 0.35),
      chain: 0,
      isRankedWar: false,
      fairFight: 1.65 + (i % 3) * 0.25,
      warMod: 1,
    });
  }

  // Freelancer also gets 2 actual war hits so devs can see mixed war + outside-waste behavior
  for (let i = 0; i < 2; i++) {
    pushWar1Attack({
      started: midWar1Ts + 11500 + i * 400,
      attacker: outsideHitters[0],
      attackerFaction: ourFactionRef,
      defender: OPP_WAR1_ROSTER[8 + i],
      defenderFaction: OPP_WAR1_FACTION,
      result: 'Hospitalized',
      respectGain: 4.8,
      chain: 0,
      isRankedWar: true,
      fairFight: 2.2,
      warMod: 2,
    });
  }

  // ── War 2 (Completed Close Loss vs Iron Foundry) ──────────────────────────
  const war2Attacks = [];
  const pushWar2Attack = (spec) => {
    const atk = makeAttack(spec);
    war2Attacks.push(atk);
    return atk;
  };

  // Chain 60201: 50-hit chain inside War 2
  const chain3Start = war2Start + 5400;
  const chain3Attacks = [];
  for (let c = 1; c <= 50; c++) {
    const ts = chain3Start + (c - 1) * 110;
    const isMilestone = BONUS_CHAIN_MILESTONES.has(c);
    const isOutsideChainHit = !isMilestone && c % 6 === 5;
    const attacker = activeWarMembers[c % activeWarMembers.length];

    if (isOutsideChainHit) {
      const defender = OUTSIDE_TARGETS[c % OUTSIDE_TARGETS.length];
      chain3Attacks.push(
        pushWar2Attack({
          started: ts,
          attacker,
          attackerFaction: ourFactionRef,
          defender,
          defenderFaction: OUTSIDE_TARGETS_FACTION,
          result: 'Attacked',
          respectGain: round2(2.3 + (c % 3) * 0.3),
          chain: c,
          isRankedWar: false,
          fairFight: 2.3,
          warMod: 1,
          chainMod: round2(1 + c * 0.008),
        }),
      );
    } else {
      const defender = OPP_WAR2_ROSTER[c % OPP_WAR2_ROSTER.length];
      const respectGain = isMilestone ? chainBonusRespectFor(c) : round2(5.1 + (c % 4) * 0.45);
      chain3Attacks.push(
        pushWar2Attack({
          started: ts,
          attacker,
          attackerFaction: ourFactionRef,
          defender,
          defenderFaction: OPP_WAR2_FACTION,
          result: c % 4 === 0 ? 'Mugged' : 'Hospitalized',
          respectGain,
          chain: c,
          isRankedWar: true,
          fairFight: 2.65,
          warMod: 2,
          chainMod: isMilestone ? 2.0 : round2(1 + c * 0.008),
        }),
      );
    }
  }
  const chain3End = chain3Attacks[chain3Attacks.length - 1].ended;

  // Incoming hits & losses in War 2
  for (let i = 0; i < 18; i++) {
    pushWar2Attack({
      started: war2Start + 8 * 3600 + i * 3600,
      attacker: OPP_WAR2_ROSTER[i % OPP_WAR2_ROSTER.length],
      attackerFaction: OPP_WAR2_FACTION,
      defender: OUR_ROSTER[i % 12],
      defenderFaction: ourFactionRef,
      result: 'Hospitalized',
      respectGain: round2(5.2 + (i % 4) * 0.5),
      respectLoss: 1.6,
      chain: (i % 10) + 1,
      isRankedWar: true,
      fairFight: 2.7,
      warMod: 2,
    });
  }

  for (let i = 0; i < 4; i++) {
    pushWar2Attack({
      started: war2Start + 20 * 3600 + i * 900,
      attacker: supporters[i],
      attackerFaction: ourFactionRef,
      defender: OPP_WAR2_ROSTER[i],
      defenderFaction: OPP_WAR2_FACTION,
      result: i % 2 === 0 ? 'Lost' : 'Stalemate',
      respectGain: 0,
      chain: 0,
      isRankedWar: true,
      fairFight: 2.6,
      warMod: 1,
    });
  }

  attacks.sort((a, b) => a.started - b.started || a.id - b.id);

  // ── Revives (Defensive, Offensive, Outside, + Failed) ─────────────────────
  let nextReviveId = 7000001;
  const revives = [];
  function pushRevive({ timestamp, reviver, target, targetFaction, successChance, result = 'success', hospitalReason }) {
    revives.push({
      id: nextReviveId++,
      timestamp,
      reviver: {
        id: reviver.id,
        name: reviver.name,
        skill: 94.5,
        faction_id: MOCK_FACTION_ID,
        faction: ourFactionRef,
      },
      target: {
        id: target.id,
        name: target.name,
        hospital_reason: hospitalReason,
        early_discharge: false,
        last_action: timestamp - 120,
        online_status: 'Online',
        faction_id: targetFaction.id,
        faction: targetFaction,
      },
      success_chance: successChance,
      result,
    });
  }

  // War 1 revives
  const war1RevivePlan = [
    // Defensive revives (reviver & target in our faction)
    { reviver: supporters[0], target: topHitters[0], faction: ourFactionRef, chance: 96.4, result: 'success', offset: 7200 },
    { reviver: supporters[0], target: topHitters[1], faction: ourFactionRef, chance: 95.2, result: 'success', offset: 14400 },
    { reviver: supporters[0], target: topHitters[2], faction: ourFactionRef, chance: 93.8, result: 'success', offset: 21600 },
    { reviver: supporters[1], target: topHitters[3], faction: ourFactionRef, chance: 91.5, result: 'success', offset: 28800 },
    { reviver: supporters[1], target: topHitters[4], faction: ourFactionRef, chance: 89.0, result: 'success', offset: 36000 },
    { reviver: supporters[3], target: supporters[2], faction: ourFactionRef, chance: 82.0, result: 'failure', offset: 43200 },
    { reviver: supporters[4], target: topHitters[0], faction: ourFactionRef, chance: 94.1, result: 'success', offset: 50400 },
    // Offensive revives (reviving opposing faction targets to farm hits)
    { reviver: supporters[0], target: OPP_WAR1_ROSTER[2], faction: OPP_WAR1_FACTION, chance: 92.0, result: 'success', offset: 57600 },
    { reviver: supporters[1], target: OPP_WAR1_ROSTER[4], faction: OPP_WAR1_FACTION, chance: 90.4, result: 'success', offset: 64800 },
    { reviver: supporters[3], target: OPP_WAR1_ROSTER[5], faction: OPP_WAR1_FACTION, chance: 88.6, result: 'success', offset: 72000 },
    { reviver: supporters[4], target: OPP_WAR1_ROSTER[6], faction: OPP_WAR1_FACTION, chance: 79.5, result: 'failure', offset: 79200 },
    // Outside revives (3rd-party faction)
    { reviver: supporters[1], target: OUTSIDE_REVIVE_TARGETS[0], faction: OUTSIDE_REVIVE_FACTION, chance: 95.0, result: 'success', offset: 86400 },
    { reviver: supporters[4], target: OUTSIDE_REVIVE_TARGETS[1], faction: OUTSIDE_REVIVE_FACTION, chance: 93.2, result: 'success', offset: 93600 },
  ];
  for (const r of war1RevivePlan) {
    pushRevive({
      timestamp: war1Start + r.offset,
      reviver: r.reviver,
      target: r.target,
      targetFaction: r.faction,
      successChance: r.chance,
      result: r.result,
      hospitalReason:
        r.faction.id === MOCK_FACTION_ID
          ? 'Hospitalized by Velvet Revolver'
          : 'Hospitalized in ranked war',
    });
  }

  // War 2 revives
  for (let i = 0; i < 6; i++) {
    const isDefensive = i < 4;
    pushRevive({
      timestamp: war2Start + 10800 + i * 14400,
      reviver: supporters[i % 3],
      target: isDefensive ? topHitters[i % topHitters.length] : OPP_WAR2_ROSTER[i],
      targetFaction: isDefensive ? ourFactionRef : OPP_WAR2_FACTION,
      successChance: 92.5,
      result: 'success',
      hospitalReason: 'Hospitalized by Iron Foundry',
    });
  }
  revives.sort((a, b) => a.timestamp - b.timestamp || a.id - b.id);

  // ── Chains & Chain Reports ────────────────────────────────────────────────
  const chain1Summary = {
    id: 60101,
    chain: chain1Attacks.length,
    respect: round2(chain1Attacks.reduce((sum, a) => sum + (a.respect_gain ?? 0), 0)),
    start: chain1Start,
    end: chain1End,
  };
  const chain2Summary = {
    id: 60102,
    chain: chain2Attacks.length,
    respect: round2(chain2Attacks.reduce((sum, a) => sum + (a.respect_gain ?? 0), 0)),
    start: chain2Start,
    end: chain2End,
  };
  const chain3Summary = {
    id: 60201,
    chain: chain3Attacks.length,
    respect: round2(chain3Attacks.reduce((sum, a) => sum + (a.respect_gain ?? 0), 0)),
    start: chain3Start,
    end: chain3End,
  };

  const chains = [chain3Summary, chain1Summary, chain2Summary].sort((a, b) => a.start - b.start);
  const chainReportsById = new Map([
    [chain1Summary.id, buildChainReport(chain1Summary, chain1Attacks)],
    [chain2Summary.id, buildChainReport(chain2Summary, chain2Attacks)],
    [chain3Summary.id, buildChainReport(chain3Summary, chain3Attacks)],
  ]);

  // ── Ranked Wars & Ranked War Reports ──────────────────────────────────────
  const war1OurMembers = buildWarMemberStats(war1Attacks, MOCK_FACTION_ID, OUR_ROSTER);
  const war1OppMembers = buildWarMemberStats(war1Attacks, OPP_WAR1_FACTION.id, OPP_WAR1_ROSTER);
  const war2OurMembers = buildWarMemberStats(war2Attacks, MOCK_FACTION_ID, OUR_ROSTER);
  const war2OppMembers = buildWarMemberStats(war2Attacks, OPP_WAR2_FACTION.id, OPP_WAR2_ROSTER);

  const rankedWarReportsById = new Map([
    [
      50101,
      {
        id: 50101,
        start: war1Start,
        end: war1End,
        winner: MOCK_FACTION_ID,
        forfeit: false,
        target: 2500,
        factions: [
          {
            id: MOCK_FACTION_ID,
            name: MOCK_FACTION_NAME,
            score: 2514,
            attacks: war1OurMembers.reduce((s, m) => s + m.attacks, 0),
            rank: { before: 'Gold I', after: 'Gold II' },
            rewards: {
              respect: 1480,
              points: 165,
              items: [
                { id: 1118, name: 'Armor Cache', quantity: 2 },
                { id: 1119, name: 'Melee Cache', quantity: 2 },
                { id: 1120, name: 'Small Arms Cache', quantity: 3 },
                { id: 1121, name: 'Medium Arms Cache', quantity: 1 },
                { id: 1122, name: 'Heavy Arms Cache', quantity: 1 },
              ],
            },
            members: war1OurMembers,
          },
          {
            id: OPP_WAR1_FACTION.id,
            name: OPP_WAR1_FACTION.name,
            score: 1940,
            attacks: war1OppMembers.reduce((s, m) => s + m.attacks, 0),
            rank: { before: 'Gold I', after: 'Silver III' },
            rewards: {
              respect: 520,
              points: 55,
              items: [
                { id: 1119, name: 'Melee Cache', quantity: 1 },
                { id: 1120, name: 'Small Arms Cache', quantity: 1 },
              ],
            },
            members: war1OppMembers,
          },
        ],
      },
    ],
    [
      50102,
      {
        id: 50102,
        start: war2Start,
        end: war2End,
        winner: OPP_WAR2_FACTION.id,
        forfeit: false,
        target: 2200,
        factions: [
          {
            id: MOCK_FACTION_ID,
            name: MOCK_FACTION_NAME,
            score: 2085,
            attacks: war2OurMembers.reduce((s, m) => s + m.attacks, 0),
            rank: { before: 'Gold I', after: 'Gold I' },
            rewards: {
              respect: 610,
              points: 60,
              items: [
                { id: 1119, name: 'Melee Cache', quantity: 1 },
                { id: 1120, name: 'Small Arms Cache', quantity: 1 },
              ],
            },
            members: war2OurMembers,
          },
          {
            id: OPP_WAR2_FACTION.id,
            name: OPP_WAR2_FACTION.name,
            score: 2210,
            attacks: war2OppMembers.reduce((s, m) => s + m.attacks, 0),
            rank: { before: 'Gold I', after: 'Gold II' },
            rewards: {
              respect: 1320,
              points: 145,
              items: [
                { id: 1118, name: 'Armor Cache', quantity: 2 },
                { id: 1120, name: 'Small Arms Cache', quantity: 2 },
                { id: 1121, name: 'Medium Arms Cache', quantity: 1 },
              ],
            },
            members: war2OppMembers,
          },
        ],
      },
    ],
  ]);

  const rankedWars = Array.from(rankedWarReportsById.values()).map((report) => ({
    id: report.id,
    start: report.start,
    end: report.end,
    target: report.target,
    winner: report.winner,
    factions: report.factions.map((f) => ({
      id: f.id,
      name: f.name,
      score: f.score,
      chain: f.id === MOCK_FACTION_ID ? (report.id === 50101 ? 100 : 50) : 25,
    })),
  }));

  // ── Armory Stock (mathematically synced with Armory News below) ───────────
  const armoryByCategory = {
    weapons: [
      {
        ID: 399,
        name: 'ArmaLite M-15A4',
        type: 'Primary',
        quantity: 8,
        available: 5,
        loaned: 3,
        loaned_to: [990001, 990002, 990003],
      },
      {
        ID: 232,
        name: 'Enfield SA-80',
        type: 'Primary',
        quantity: 6,
        available: 4,
        loaned: 2,
        loaned_to: [990004, 990005],
      },
      {
        ID: 538,
        name: 'Macana',
        type: 'Melee',
        quantity: 5,
        available: 4,
        loaned: 1,
        loaned_to: [990006],
      },
    ],
    armor: [
      {
        ID: 651,
        name: 'Combat Vest',
        type: 'Defensive',
        quantity: 10,
        available: 7,
        loaned: 3,
        loaned_to: [990001, 990002, 990007],
      },
      {
        ID: 652,
        name: 'Combat Helmet',
        type: 'Defensive',
        quantity: 8,
        available: 6,
        loaned: 2,
        loaned_to: [990003, 990004],
      },
    ],
    drugs: [
      { ID: 206, name: 'Xanax', type: 'Drug', quantity: 246, available: 246, loaned: 0 },
      { ID: 197, name: 'Ecstasy', type: 'Drug', quantity: 24, available: 24, loaned: 0 },
    ],
    boosters: [
      { ID: 530, name: 'Can of Goose Juice', type: 'Energy Drink', quantity: 30, available: 30, loaned: 0 },
      { ID: 180, name: 'Bottle of Beer', type: 'Alcohol', quantity: 80, available: 80, loaned: 0 },
    ],
    medical: [
      { ID: 67, name: 'First Aid Kit', type: 'Medical', quantity: 112, available: 112, loaned: 0 },
      { ID: 68, name: 'Small First Aid Kit', type: 'Medical', quantity: 58, available: 58, loaned: 0 },
      { ID: 731, name: 'Empty Blood Bag', type: 'Medical', quantity: 30, available: 30, loaned: 0 },
      { ID: 737, name: 'Blood Bag : O+', type: 'Medical', quantity: 6, available: 6, loaned: 0 },
    ],
    temporary: [
      {
        ID: 222,
        name: 'Flash Grenade',
        type: 'Temporary',
        quantity: 96,
        available: 84,
        loaned: 12,
        loaned_to: [990001, 990002, 990003, 990004],
      },
      {
        ID: 226,
        name: 'Smoke Grenade',
        type: 'Temporary',
        quantity: 34,
        available: 30,
        loaned: 4,
        loaned_to: [990005, 990006],
      },
    ],
    caches: [
      { ID: 1118, name: 'Armor Cache', type: 'Supply Pack', quantity: 2, available: 2, loaned: 0 },
      { ID: 1119, name: 'Melee Cache', type: 'Supply Pack', quantity: 3, available: 3, loaned: 0 },
      { ID: 1120, name: 'Small Arms Cache', type: 'Supply Pack', quantity: 3, available: 3, loaned: 0 },
      { ID: 1121, name: 'Medium Arms Cache', type: 'Supply Pack', quantity: 1, available: 1, loaned: 0 },
      { ID: 1122, name: 'Heavy Arms Cache', type: 'Supply Pack', quantity: 1, available: 1, loaned: 0 },
    ],
    cesium: [
      { ID: 817, name: 'Cesium-137', type: 'Special', quantity: 2, available: 2, loaned: 0 },
    ],
  };

  // ── Armory News Ledger (reconciles 100% cleanly: impliedStartingStock === 0) ─
  // Every entry gets a deterministic unique nanostamp for nanostamp pagination.
  const newsEntries = [];
  let newsSeq = 1;
  function addNews(cats, timestamp, text) {
    const seq = newsSeq++;
    const subNano = BigInt((seq % 900) + 100) * 1_000_000n;
    newsEntries.push({
      id: `mock-news-${String(seq).padStart(5, '0')}`,
      cats,
      timestamp,
      nanostamp: BigInt(timestamp) * 1_000_000_000n + subNano,
      text,
    });
  }

  const historyStart = anchorTs - 28 * 86400;

  // Initial armory deposits (tagged both armoryDeposit & armoryAction so either filter reconciles)
  const depositCats = ['armoryDeposit', 'armoryAction'];
  const actionCats = ['armoryAction'];

  // Drugs deposits (Xanax: 120+80+50+40 = 290, +24 from OC crime = 314 total)
  addNews(depositCats, historyStart + 100, `${profileLink(OUR_ROSTER[0])} deposited 120x Xanax into the faction's armory.`);
  addNews(depositCats, historyStart + 200, `${profileLink(OUR_ROSTER[1])} deposited 80x Xanax into the faction's armory.`);
  addNews(depositCats, historyStart + 300, `${profileLink(OUR_ROSTER[2])} deposited 50x Xanax into the faction's armory.`);
  addNews(depositCats, historyStart + 400, `${profileLink(OUR_ROSTER[3])} deposited 40x Xanax into the faction's armory.`);
  // Ecstasy: 18 member deposit + 12 OC crime = 30 total
  addNews(depositCats, historyStart + 500, `${profileLink(OUR_ROSTER[1])} deposited 18x Ecstasy into the faction's armory.`);

  // Medical deposits
  addNews(depositCats, historyStart + 600, `${profileLink(OUR_ROSTER[3])} deposited 100x First Aid Kit into the faction's armory.`);
  addNews(depositCats, historyStart + 700, `${profileLink(OUR_ROSTER[4])} deposited 50x First Aid Kit into the faction's armory.`);
  addNews(depositCats, historyStart + 800, `${profileLink(OUR_ROSTER[4])} deposited 80x Small First Aid Kit into the faction's armory.`);
  addNews(depositCats, historyStart + 900, `${profileLink(OUR_ROSTER[5])} deposited 40x Empty Blood Bag into the faction's armory.`);

  // Temporary deposits (Flash Grenade: 120, Smoke Grenade: 40)
  addNews(depositCats, historyStart + 1000, `${profileLink(OUR_ROSTER[1])} deposited 70x Flash Grenade into the faction's armory.`);
  addNews(depositCats, historyStart + 1100, `${profileLink(OUR_ROSTER[2])} deposited 50x Flash Grenade into the faction's armory.`);
  addNews(depositCats, historyStart + 1200, `${profileLink(OUR_ROSTER[2])} deposited 40x Smoke Grenade into the faction's armory.`);

  // Weapons & Armor deposits
  addNews(depositCats, historyStart + 1300, `${profileLink(OUR_ROSTER[0])} deposited 8x ArmaLite M-15A4 into the faction's armory.`);
  addNews(depositCats, historyStart + 1400, `${profileLink(OUR_ROSTER[0])} deposited 6x Enfield SA-80 into the faction's armory.`);
  addNews(depositCats, historyStart + 1500, `${profileLink(OUR_ROSTER[1])} deposited 5x Macana into the faction's armory.`);
  addNews(depositCats, historyStart + 1600, `${profileLink(OUR_ROSTER[0])} deposited 10x Combat Vest into the faction's armory.`);
  addNews(depositCats, historyStart + 1700, `${profileLink(OUR_ROSTER[1])} deposited 8x Combat Helmet into the faction's armory.`);

  // Boosters & Cesium deposits
  addNews(depositCats, historyStart + 1800, `${profileLink(OUR_ROSTER[3])} deposited 45x Can of Goose Juice into the faction's armory.`);
  addNews(depositCats, historyStart + 1900, `${profileLink(OUR_ROSTER[4])} deposited 120x Bottle of Beer into the faction's armory.`);
  addNews(depositCats, historyStart + 2000, `${profileLink(OUR_ROSTER[0])} deposited 2x Cesium-137 into the faction's armory.`);

  // OC 2.0 armory reward (cat=crime): +24x Xanax, +12x Ecstasy
  addNews(
    ['crime'],
    anchorTs - 12 * 86400,
    `${MOCK_FACTION_NAME} successfully completed Stage Fright receiving 24x Xanax and 12x Ecstasy which have been deposited into the faction armory [view]`,
  );

  // Ranked War cache rewards (cat=rankedWar)
  addNews(
    ['rankedWar'],
    war2End + 60,
    `${MOCK_FACTION_NAME} remained at Gold I and received 610 bonus respect, 60 points, 1x Melee Cache and 1x Small Arms Cache [view]`,
  );
  addNews(
    ['rankedWar'],
    war1End + 60,
    `${MOCK_FACTION_NAME} ranked up from Gold I to Gold II and received 1,480 bonus respect, 165 points, 2x Armor Cache, 2x Melee Cache, 3x Small Arms Cache, 1x Medium Arms Cache and 1x Heavy Arms Cache [view]`,
  );
  // Leader retrieved 1x Small Arms Cache after War 1 to liquidate for payouts
  addNews(
    actionCats,
    war1End + 3600,
    `${profileLink(OUR_ROSTER[0])} retrieved 1x Small Arms Cache from the faction's armory.`,
  );

  // Xanax uses: 64 total (40 inside War 1 window so War Armory Audit has rich per-member Xanax data,
  // including outside hitters Freelancer & Stringer, plus 24 during War 2 / prep)
  const war1XanaxUsers = [
    ...Array(6).fill(OUR_ROSTER[0]),
    ...Array(5).fill(OUR_ROSTER[1]),
    ...Array(5).fill(OUR_ROSTER[2]),
    ...Array(4).fill(OUR_ROSTER[3]),
    ...Array(4).fill(OUR_ROSTER[4]),
    ...Array(3).fill(OUR_ROSTER[5]),
    ...Array(3).fill(OUR_ROSTER[6]),
    ...Array(2).fill(OUR_ROSTER[7]),
    ...Array(2).fill(OUR_ROSTER[8]),
    ...Array(2).fill(OUR_ROSTER[9]),
    ...Array(1).fill(OUR_ROSTER[10]),
    ...Array(2).fill(OUR_ROSTER[11]), // Freelancer (outside hitter)
    ...Array(1).fill(OUR_ROSTER[12]), // Stringer (outside hitter)
  ];
  for (let i = 0; i < war1XanaxUsers.length; i++) {
    const member = war1XanaxUsers[i];
    addNews(
      actionCats,
      war1Start + 1800 + i * 3800,
      `${profileLink(member)} used one of the faction's Xanax items.`,
    );
  }
  for (let i = 0; i < 24; i++) {
    const member = activeWarMembers[i % activeWarMembers.length];
    addNews(
      actionCats,
      war2Start + 2400 + i * 5400,
      `${profileLink(member)} used one of the faction's Xanax items.`,
    );
  }
  // 2x Xanax given + 2x Xanax retrieved = 4 total (net Xanax = 314 - 64 - 4 = 246)
  addNews(
    actionCats,
    war1Start - 3600,
    `${profileLink(OUR_ROSTER[0])} gave 2x Xanax from the faction's armory to ${profileLink(OUR_ROSTER[1])}.`,
  );
  addNews(
    actionCats,
    war1Start - 3000,
    `${profileLink(OUR_ROSTER[2])} retrieved 2x Xanax from the faction's armory.`,
  );

  // Ecstasy uses: 6 total (net Ecstasy = 30 - 6 = 24)
  for (let i = 0; i < 6; i++) {
    const member = OUR_ROSTER[11 + (i % 3)];
    addNews(
      actionCats,
      anchorTs - 10 * 86400 + i * 21600,
      `${profileLink(member)} used one of the faction's Ecstasy items.`,
    );
  }

  // First Aid Kit uses: 38 total (26 during War 1, 12 during War 2 -> net = 150 - 38 = 112)
  for (let i = 0; i < 26; i++) {
    const member = activeWarMembers[i % activeWarMembers.length];
    addNews(
      actionCats,
      war1Start + 4200 + i * 5200,
      `${profileLink(member)} used one of the faction's First Aid Kit items.`,
    );
  }
  for (let i = 0; i < 12; i++) {
    const member = activeWarMembers[i % activeWarMembers.length];
    addNews(
      actionCats,
      war2Start + 4200 + i * 7200,
      `${profileLink(member)} used one of the faction's First Aid Kit items.`,
    );
  }

  // Small First Aid Kit uses: 22 total (net = 80 - 22 = 58)
  for (let i = 0; i < 22; i++) {
    const member = activeWarMembers[(i + 3) % activeWarMembers.length];
    addNews(
      actionCats,
      war1Start + 7200 + i * 6400,
      `${profileLink(member)} used one of the faction's Small First Aid Kit items.`,
    );
  }

  // Blood bags: 10 filled (uses 10 Empty Blood Bag, deposits 10 Blood Bag : O+), then 4 O+ used
  // Net Empty Blood Bag = 40 - 10 = 30; Net Blood Bag : O+ = 10 - 4 = 6
  for (let i = 0; i < 10; i++) {
    const member = supporters[i % supporters.length];
    addNews(
      actionCats,
      anchorTs - 15 * 86400 + i * 1800,
      `${profileLink(member)} filled one of the faction's Empty Blood Bag items to create a Blood Bag : O+.`,
    );
  }
  for (let i = 0; i < 4; i++) {
    const member = topHitters[i % topHitters.length];
    addNews(
      actionCats,
      war1Start + 18000 + i * 18000,
      `${profileLink(member)} used one of the faction's Blood Bag : O+ items.`,
    );
  }

  // Flash Grenades: loaned 45 (9 loans of 5x), returned 9 (3 returns of 3x), currently loaned 12
  // -> combat-consumed = 45 - 9 - 12 = 24; net stock = 120 - 24 = 96 (84 available + 12 loaned)
  for (let i = 0; i < 9; i++) {
    const borrower = activeWarMembers[i % 9];
    addNews(
      actionCats,
      war1Start - 7200 + i * 900,
      `${profileLink(OUR_ROSTER[0])} loaned 5x Flash Grenade from the faction's armory to ${profileLink(borrower)}.`,
    );
  }
  for (let i = 0; i < 3; i++) {
    const returner = activeWarMembers[4 + i];
    addNews(
      actionCats,
      war1End + 1200 + i * 300,
      `${profileLink(returner)} returned 3x Flash Grenade to the faction's armory.`,
    );
  }

  // Smoke Grenades: loaned 14 (7 loans of 2x), returned 4 (2 returns of 2x), currently loaned 4
  // -> combat-consumed = 14 - 4 - 4 = 6; net stock = 40 - 6 = 34 (30 available + 4 loaned)
  for (let i = 0; i < 7; i++) {
    const borrower = activeWarMembers[i % 7];
    addNews(
      actionCats,
      war1Start - 5400 + i * 600,
      `${profileLink(OUR_ROSTER[1])} loaned 2x Smoke Grenade from the faction's armory to ${profileLink(borrower)}.`,
    );
  }
  for (let i = 0; i < 2; i++) {
    const returner = activeWarMembers[2 + i];
    addNews(
      actionCats,
      war1End + 2400 + i * 300,
      `${profileLink(returner)} returned 2x Smoke Grenade to the faction's armory.`,
    );
  }

  // Weapons & Armor loans/returns (stay faction-owned while loaned; net stock = deposited)
  const equipLoanTs = anchorTs - 20 * 86400;
  for (let i = 0; i < 5; i++) {
    addNews(
      actionCats,
      equipLoanTs + i * 300,
      `${profileLink(OUR_ROSTER[0])} loaned 1x ArmaLite M-15A4 from the faction's armory to ${profileLink(OUR_ROSTER[i])}.`,
    );
  }
  addNews(actionCats, equipLoanTs + 5000, `${profileLink(OUR_ROSTER[3])} returned 1x ArmaLite M-15A4 to the faction's armory.`);
  addNews(actionCats, equipLoanTs + 5400, `${profileLink(OUR_ROSTER[4])} returned 1x ArmaLite M-15A4 to the faction's armory.`);

  addNews(actionCats, equipLoanTs + 6000, `${profileLink(OUR_ROSTER[0])} loaned 1x Enfield SA-80 from the faction's armory to ${profileLink(OUR_ROSTER[3])}.`);
  addNews(actionCats, equipLoanTs + 6300, `${profileLink(OUR_ROSTER[0])} loaned 1x Enfield SA-80 from the faction's armory to ${profileLink(OUR_ROSTER[4])}.`);

  addNews(actionCats, equipLoanTs + 7000, `${profileLink(OUR_ROSTER[1])} loaned 1x Macana from the faction's armory to ${profileLink(OUR_ROSTER[5])}.`);
  addNews(actionCats, equipLoanTs + 7300, `${profileLink(OUR_ROSTER[1])} loaned 1x Macana from the faction's armory to ${profileLink(OUR_ROSTER[6])}.`);
  addNews(actionCats, equipLoanTs + 8000, `${profileLink(OUR_ROSTER[6])} returned 1x Macana to the faction's armory.`);

  for (let i = 0; i < 4; i++) {
    addNews(
      actionCats,
      equipLoanTs + 9000 + i * 300,
      `${profileLink(OUR_ROSTER[0])} loaned 1x Combat Vest from the faction's armory to ${profileLink(OUR_ROSTER[i === 2 ? 6 : i])}.`,
    );
  }
  addNews(actionCats, equipLoanTs + 11000, `${profileLink(OUR_ROSTER[3])} returned 1x Combat Vest to the faction's armory.`);

  addNews(actionCats, equipLoanTs + 12000, `${profileLink(OUR_ROSTER[1])} loaned 1x Combat Helmet from the faction's armory to ${profileLink(OUR_ROSTER[2])}.`);
  addNews(actionCats, equipLoanTs + 12300, `${profileLink(OUR_ROSTER[1])} loaned 1x Combat Helmet from the faction's armory to ${profileLink(OUR_ROSTER[3])}.`);

  // Boosters uses: 15x Can of Goose Juice (net = 45 - 15 = 30), 40x Bottle of Beer (8x 5x, net = 120 - 40 = 80)
  for (let i = 0; i < 15; i++) {
    const member = topHitters[i % topHitters.length];
    addNews(
      actionCats,
      war1Start + 10800 + i * 7200,
      `${profileLink(member)} used one of the faction's Can of Goose Juice items.`,
    );
  }
  for (let i = 0; i < 8; i++) {
    const member = supporters[i % supporters.length];
    addNews(
      actionCats,
      anchorTs - 7 * 86400 + i * 14400,
      `${profileLink(member)} used 5x Bottle of Beer from the faction's armory.`,
    );
  }

  // Sort news chronologically by nanostamp
  newsEntries.sort((a, b) => (a.nanostamp < b.nanostamp ? -1 : a.nanostamp > b.nanostamp ? 1 : 0));

  // ── Faction Vault & Member Balances ───────────────────────────────────────
  const balance = {
    faction: {
      money: 2_850_000_000,
      points: 4_200,
    },
    members: OUR_ROSTER.slice(0, 12).map((member, idx) => ({
      id: member.id,
      username: member.name,
      money: Math.max(5_000_000, (12 - idx) * 28_500_000),
      points: idx < 5 ? (5 - idx) * 120 : 0,
    })),
  };

  return {
    nowTs: anchorTs,
    user: {
      profile: {
        id: MOCK_LEADER_ID,
        name: MOCK_LEADER_NAME,
        level: 84,
        gender: 'Male',
        status: { description: 'Okay', state: 'Okay' },
      },
      faction: {
        id: MOCK_FACTION_ID,
        name: MOCK_FACTION_NAME,
        tag: MOCK_FACTION_TAG,
        position: 'Leader',
        days_in_faction: 412,
      },
    },
    factionBasic: {
      id: MOCK_FACTION_ID,
      name: MOCK_FACTION_NAME,
      tag: MOCK_FACTION_TAG,
      leader_id: MOCK_LEADER_ID,
      'co-leader_id': 990002,
      respect: 485_210,
      days_old: 1420,
      capacity: 50,
      members: OUR_ROSTER.length,
      rank: { level: 4, name: 'Gold', division: 2, position: 14, wins: 11 },
    },
    members: OUR_ROSTER.map((m, idx) => ({
      id: m.id,
      name: m.name,
      position: m.position,
      level: m.level,
      days_in_faction: 420 - idx * 18,
      status: { description: 'Okay', state: 'Okay' },
      last_action: { status: idx < 11 ? 'Online' : 'Idle', timestamp: anchorTs - idx * 600 },
    })),
    rankedWars,
    rankedWarReportsById,
    attacks,
    revives,
    chains,
    chainReportsById,
    armoryByCategory,
    balance,
    newsEntries,
    itemsCatalog: ITEM_CATALOG,
    pointsAverageCost: 42_500,
  };
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, X-Http-Status-Codes, Accept, Content-Type',
  });
  res.end(body);
}

function extractApiKey(req, parsedUrl) {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string') {
    const match = /^ApiKey\s+(.+)$/i.exec(authHeader.trim());
    if (match && match[1].trim()) {
      return match[1].trim();
    }
  }
  const queryKey = parsedUrl.searchParams.get('key');
  if (typeof queryKey === 'string' && queryKey.trim()) {
    return queryKey.trim();
  }
  return null;
}

function buildPublicBaseUrl(req) {
  const protoHeader = req.headers['x-forwarded-proto'];
  const proto = typeof protoHeader === 'string' && protoHeader.trim() ? protoHeader.split(',')[0].trim() : 'http';
  const host = typeof req.headers.host === 'string' && req.headers.host.trim() ? req.headers.host.trim() : `${DEFAULT_HOST}:${DEFAULT_PORT}`;
  const rawPrefix = req.headers['x-mock-api-prefix'];
  let prefix = '';
  if (typeof rawPrefix === 'string' && rawPrefix.trim()) {
    const trimmed = rawPrefix.trim().replace(/\/+$/, '');
    prefix = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  }
  return `${proto}://${host}${prefix}`;
}

function parseOptionalInt(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (!/^\d+$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function paginateTimeSeries(items, getTs, req, parsedUrl, apiPath, defaultLimit) {
  const from = parseOptionalInt(parsedUrl.searchParams.get('from'));
  const to = parseOptionalInt(parsedUrl.searchParams.get('to'));
  const sort = (parsedUrl.searchParams.get('sort') || 'ASC').toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
  const requestedLimit = parseOptionalInt(parsedUrl.searchParams.get('limit'));
  const limit = Math.max(1, Math.min(1000, requestedLimit ?? defaultLimit));

  const filtered = items.filter((item) => {
    const ts = getTs(item);
    if (from !== null && ts < from) return false;
    if (to !== null && ts > to) return false;
    return true;
  });

  filtered.sort((a, b) => {
    const diff = getTs(a) - getTs(b);
    if (diff !== 0) return sort === 'DESC' ? -diff : diff;
    return sort === 'DESC' ? b.id - a.id : a.id - b.id;
  });

  const page = filtered.slice(0, limit);
  const hasMore = filtered.length > limit;
  const baseUrl = buildPublicBaseUrl(req);

  let next = null;
  if (hasMore && page.length > 0) {
    const nextItem = filtered[limit];
    const lastTs = getTs(page[page.length - 1]);
    let nextFrom = getTs(nextItem);
    if (sort === 'ASC') {
      if (from !== null && nextFrom <= from) {
        nextFrom = Math.max(lastTs + 1, from + 1);
      }
      if (to === null || nextFrom < to) {
        const nextParams = new URLSearchParams({
          from: String(nextFrom),
          sort,
          limit: String(limit),
        });
        if (to !== null) nextParams.set('to', String(to));
        next = `${baseUrl}${apiPath}?${nextParams.toString()}`;
      }
    }
  }

  return {
    page,
    metadata: { links: { prev: null, next } },
  };
}

function handleNewsRequest(dataset, req, parsedUrl) {
  const rawCat = (parsedUrl.searchParams.get('cat') || 'armoryAction,armoryDeposit').trim();
  const requestedCats = new Set(
    rawCat
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean),
  );
  const sort = (parsedUrl.searchParams.get('sort') || 'DESC').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
  const striptags = (parsedUrl.searchParams.get('striptags') || 'false').toLowerCase() === 'true';
  const requestedLimit = parseOptionalInt(parsedUrl.searchParams.get('limit'));
  const limit = Math.max(1, Math.min(100, requestedLimit ?? 100));

  const from = parseOptionalInt(parsedUrl.searchParams.get('from'));
  const to = parseOptionalInt(parsedUrl.searchParams.get('to'));
  const rawNanostamp = parsedUrl.searchParams.get('nanostamp');
  const nanostampCursor = rawNanostamp && /^\d+$/.test(rawNanostamp.trim()) ? BigInt(rawNanostamp.trim()) : null;

  const filtered = dataset.newsEntries.filter((entry) => {
    if (requestedCats.size > 0 && !entry.cats.some((c) => requestedCats.has(c))) {
      return false;
    }
    if (nanostampCursor !== null) {
      if (sort === 'DESC' && entry.nanostamp >= nanostampCursor) return false;
      if (sort === 'ASC' && entry.nanostamp <= nanostampCursor) return false;
    } else {
      if (from !== null && entry.timestamp < from) return false;
      if (to !== null && entry.timestamp > to) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (a.nanostamp === b.nanostamp) return 0;
    if (sort === 'DESC') return a.nanostamp > b.nanostamp ? -1 : 1;
    return a.nanostamp < b.nanostamp ? -1 : 1;
  });

  const page = filtered.slice(0, limit);
  const hasMore = filtered.length > limit;
  const baseUrl = buildPublicBaseUrl(req);

  let prev = null;
  let next = null;

  if (hasMore && page.length > 0) {
    const lastEntry = page[page.length - 1];
    if (sort === 'DESC') {
      const prevParams = new URLSearchParams({
        limit: String(limit),
        cat: rawCat,
        nanostamp: lastEntry.nanostamp.toString(),
        sort: 'desc',
      });
      prev = `${baseUrl}/v2/faction/news?${prevParams.toString()}`;
    } else {
      const nextEntry = filtered[limit];
      let nextFrom = nextEntry.timestamp;
      if (from !== null && nextFrom <= from) {
        nextFrom = Math.max(lastEntry.timestamp + 1, from + 1);
      }
      if (to === null || nextFrom <= to) {
        const nextParams = new URLSearchParams({
          limit: String(limit),
          cat: rawCat,
          from: String(nextFrom),
          sort: 'ASC',
        });
        if (to !== null) nextParams.set('to', String(to));
        next = `${baseUrl}/v2/faction/news?${nextParams.toString()}`;
      }
    }
  }

  return {
    news: page.map((entry) => ({
      id: entry.id,
      timestamp: entry.timestamp,
      text: striptags ? stripTags(entry.text) : entry.text,
    })),
    _metadata: {
      links: {
        prev,
        next,
      },
    },
  };
}

function handleV1FactionRequest(dataset, parsedUrl) {
  const rawSelections = (parsedUrl.searchParams.get('selections') || 'basic').trim();
  const selections = rawSelections
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const payload = {};
  for (const sel of selections) {
    if (sel in dataset.armoryByCategory) {
      payload[sel] = dataset.armoryByCategory[sel];
    } else if (sel === 'currency') {
      payload.money = dataset.balance.faction.money;
      payload.points = dataset.balance.faction.points;
    } else if (sel === 'donations') {
      const donations = {};
      for (const m of dataset.balance.members) {
        donations[String(m.id)] = {
          name: m.username,
          money_balance: m.money,
          points_balance: m.points,
        };
      }
      payload.donations = donations;
    } else if (sel === 'basic') {
      Object.assign(payload, dataset.factionBasic);
    }
  }
  return payload;
}

function handleRequest(dataset, req, res) {
  if (req.method === 'OPTIONS') {
    sendJson(res, 204, {});
    return;
  }

  const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
  const pathname = parsedUrl.pathname.replace(/\/+$/, '') || '/';

  if (pathname === '/health') {
    sendJson(res, 200, {
      ok: true,
      service: 'mock-torn-api',
      factionId: MOCK_FACTION_ID,
      factionName: MOCK_FACTION_NAME,
    });
    return;
  }

  const apiKey = extractApiKey(req, parsedUrl);
  if (!apiKey || apiKey === 'INVALID_KEY') {
    sendJson(res, 401, { error: { code: 2, error: 'Incorrect key' } });
    return;
  }
  if (apiKey === 'NO_ACCESS_KEY') {
    sendJson(res, 403, { error: { code: 7, error: 'Incorrect ID-entity relation' } });
    return;
  }

  // ── User endpoints ────────────────────────────────────────────────────────
  if (pathname === '/v2/user' || pathname === '/v2/user/basic' || pathname === '/v2/user/faction') {
    sendJson(res, 200, dataset.user);
    return;
  }

  // ── Faction basic & members ───────────────────────────────────────────────
  if (pathname === '/v2/faction/basic' || /^\/v2\/faction\/\d+\/basic$/.test(pathname)) {
    sendJson(res, 200, { basic: dataset.factionBasic });
    return;
  }
  if (pathname === '/v2/faction/members' || /^\/v2\/faction\/\d+\/members$/.test(pathname)) {
    sendJson(res, 200, { members: dataset.members });
    return;
  }

  // ── Ranked wars & war reports ─────────────────────────────────────────────
  if (pathname === '/v2/faction/rankedwars') {
    sendJson(res, 200, {
      rankedwars: dataset.rankedWars,
      _metadata: { links: { prev: null, next: null } },
    });
    return;
  }
  if (pathname === '/v2/faction/wars') {
    sendJson(res, 200, {
      rankedwars: dataset.rankedWars,
      wars: {
        ranked: dataset.rankedWars[0] ?? null,
        raids: [],
        territory: [],
      },
      _metadata: { links: { prev: null, next: null } },
    });
    return;
  }
  const warReportMatch = /^\/v2\/faction\/(\d+)\/rankedwarreport$/.exec(pathname);
  if (warReportMatch) {
    const warId = Number(warReportMatch[1]);
    const report = dataset.rankedWarReportsById.get(warId);
    if (!report) {
      sendJson(res, 404, { error: { code: 6, error: `Ranked war #${warId} not found` } });
      return;
    }
    sendJson(res, 200, { rankedwarreport: report });
    return;
  }

  // ── Attacks, revives, chains ──────────────────────────────────────────────
  if (pathname === '/v2/faction/attacks') {
    const { page, metadata } = paginateTimeSeries(
      dataset.attacks,
      (a) => a.started,
      req,
      parsedUrl,
      '/v2/faction/attacks',
      100,
    );
    sendJson(res, 200, { attacks: page, _metadata: metadata });
    return;
  }

  if (pathname === '/v2/faction/revives' || pathname === '/v2/faction/revivesFull') {
    const { page, metadata } = paginateTimeSeries(
      dataset.revives,
      (r) => r.timestamp,
      req,
      parsedUrl,
      pathname,
      1000,
    );
    sendJson(res, 200, { revives: page, _metadata: metadata });
    return;
  }

  if (pathname === '/v2/faction/chains') {
    const { page, metadata } = paginateTimeSeries(
      dataset.chains,
      (c) => c.start,
      req,
      parsedUrl,
      '/v2/faction/chains',
      100,
    );
    sendJson(res, 200, { chains: page, _metadata: metadata });
    return;
  }

  const chainReportMatch = /^\/v2\/faction\/(\d+)\/chainreport$/.exec(pathname);
  if (chainReportMatch) {
    const chainId = Number(chainReportMatch[1]);
    const report = dataset.chainReportsById.get(chainId);
    if (!report) {
      sendJson(res, 404, { error: { code: 6, error: `Chain #${chainId} not found` } });
      return;
    }
    sendJson(res, 200, { chainreport: report });
    return;
  }

  // ── Armory v2 category endpoints, unified inventory, and balance ──────────
  const armoryCatMatch = /^\/v2\/faction\/(weapons|armor|drugs|boosters|medical|temporary|caches|cesium)$/.exec(
    pathname,
  );
  if (armoryCatMatch) {
    const cat = armoryCatMatch[1];
    sendJson(res, 200, { [cat]: dataset.armoryByCategory[cat] });
    return;
  }

  if (pathname === '/v2/faction/inventory') {
    const inventory = [];
    for (const [category, items] of Object.entries(dataset.armoryByCategory)) {
      for (const item of items) {
        inventory.push({
          id: item.ID,
          name: item.name,
          category,
          type: item.type,
          quantity: item.quantity,
          available: item.available,
          loaned: item.loaned,
          loaned_to: item.loaned_to ?? [],
        });
      }
    }
    sendJson(res, 200, { inventory });
    return;
  }

  if (pathname === '/v2/faction/balance') {
    sendJson(res, 200, { balance: dataset.balance });
    return;
  }

  // ── Faction news ──────────────────────────────────────────────────────────
  if (pathname === '/v2/faction/news') {
    sendJson(res, 200, handleNewsRequest(dataset, req, parsedUrl));
    return;
  }

  // ── API v1 faction & torn endpoints used by armory client ─────────────────
  if (pathname === '/faction') {
    sendJson(res, 200, handleV1FactionRequest(dataset, parsedUrl));
    return;
  }

  if (pathname === '/torn') {
    const itemsMap = {};
    for (const item of dataset.itemsCatalog) {
      itemsMap[String(item.id)] = {
        name: item.name,
        type: item.type,
        market_value: item.marketPrice,
      };
    }
    sendJson(res, 200, { items: itemsMap });
    return;
  }

  // ── Torn global items, stats, and item market ─────────────────────────────
  if (pathname === '/v2/torn/items') {
    sendJson(res, 200, {
      items: dataset.itemsCatalog.map((item) => ({
        id: item.id,
        name: item.name,
        type: item.type,
        value: { market_price: item.marketPrice },
      })),
    });
    return;
  }

  if (pathname === '/v2/torn/stats') {
    sendJson(res, 200, {
      stats: {
        timestamp: dataset.nowTs,
        points_averagecost: dataset.pointsAverageCost,
      },
    });
    return;
  }

  const marketMatch = /^\/v2\/market\/(\d+)\/itemmarket$/.exec(pathname);
  if (marketMatch) {
    const itemId = Number(marketMatch[1]);
    const catalogItem = ITEM_BY_ID.get(itemId);
    const name = catalogItem?.name ?? `Torn Item #${itemId}`;
    const type = catalogItem?.type ?? 'Other';
    const avgPrice = catalogItem?.marketPrice ?? 100_000;
    sendJson(res, 200, {
      itemmarket: {
        item: {
          id: itemId,
          name,
          type,
          average_price: avgPrice,
        },
        listings: [
          { price: Math.round(avgPrice * 0.99), amount: 3 },
          { price: avgPrice, amount: 8 },
          { price: Math.round(avgPrice * 1.02), amount: 15 },
        ],
      },
    });
    return;
  }

  sendJson(res, 404, { error: { code: 4, error: `Unknown mock Torn endpoint: ${pathname}` } });
}

export function createMockTornServer(options = {}) {
  const dataset = createMockDataset(options);
  const server = http.createServer((req, res) => {
    handleRequest(dataset, req, res);
  });
  return { server, dataset };
}

export function startMockTornServer(options = {}) {
  const host = options.host ?? DEFAULT_HOST;
  const port = options.port ?? Number.parseInt(process.env.MOCK_TORN_PORT ?? String(DEFAULT_PORT), 10);
  const { server, dataset } = createMockTornServer(options);

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.removeListener('error', reject);
      const addr = server.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : port;
      const baseUrl = `http://${host}:${boundPort}`;
      resolve({
        server,
        host,
        port: boundPort,
        baseUrl,
        dataset,
        close: () =>
          new Promise((closeResolve, closeReject) => {
            server.close((err) => (err ? closeReject(err) : closeResolve()));
            server.closeAllConnections?.();
          }),
      });
    });
  });
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  const parsedPort = Number.parseInt(process.env.MOCK_TORN_PORT ?? String(DEFAULT_PORT), 10);
  const port = Number.isSafeInteger(parsedPort) && parsedPort >= 0 ? parsedPort : DEFAULT_PORT;

  startMockTornServer({ host: DEFAULT_HOST, port })
    .then(({ baseUrl, close }) => {
      console.log(`[mock-torn-api] Listening at ${baseUrl}`);
      console.log(
        `[mock-torn-api] Faction: ${MOCK_FACTION_NAME} [${MOCK_FACTION_ID}] | Leader: ${MOCK_LEADER_NAME} [${MOCK_LEADER_ID}]`,
      );
      console.log('[mock-torn-api] Accepts any API key (e.g. MOCK_DEV_KEY_1234)');

      const shutdown = async () => {
        try {
          await close();
        } finally {
          process.exit(0);
        }
      };
      process.once('SIGINT', shutdown);
      process.once('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('[mock-torn-api] Failed to start:', err);
      process.exit(1);
    });
}
