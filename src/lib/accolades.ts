import type { MemberAttackMetrics, MemberReviveMetrics, WarMetricsResult } from './warMetrics';
import { ACCOLADE_ICONS } from '../components/ui/phosphor-icons';

/** Phosphor glyph name for an accolade; unknown ids fall back to a plain medal. */
export function accoladeGlyph(accoladeId: string): string {
  return (ACCOLADE_ICONS as Record<string, string>)[accoladeId] ?? ACCOLADE_ICONS.fallback;
}

export type AccoladeCategory = 'Victory' | 'Defeat' | 'Support' | 'Tactician';

export interface AccoladeDefinition {
  id: string;
  titles: string[];
  category: AccoladeCategory;
  descriptions: string[];
  evaluateAttack?: (m: MemberAttackMetrics) => number;
  evaluateRevive?: (m: MemberReviveMetrics) => number;
  isMin?: boolean;
  threshold?: number;
  /** Minimum winning war hits required to qualify (e.g., avoids 1-hit Fair Fight flukes). */
  minWarWins?: number;
  /** Optional fallback minimum war wins if no member meets `minWarWins`. */
  minWarWinsFallback?: number;
  prestige: number;
  metric: string;
}

export const ACCOLADES: AccoladeDefinition[] = [
  // ==========================================
  // VICTORY ACCOLADES
  // ==========================================
  
  // The Frontline
  {
    id: 'sweatlord', titles: ['Sweatlord', 'Tryhard Supreme', 'The Carpal Tunnel Candidate'], category: 'Victory', prestige: 100, metric: 'Highest Valid Score',
    descriptions: [
      'Requires a shower and an immediate break from Torn.',
      'You topped the charts for valid hits. We\'re all very proud; now please step outside and touch some grass.'
    ],
    evaluateAttack: m => m.validScore, threshold: 1
  },
  {
    id: 'free_respect_dispenser', titles: ['Free Respect Dispenser', 'The Floor Inspector', 'Punching Bag Pro'], category: 'Victory', prestige: 90, metric: 'Most Combat Losses',
    descriptions: [
      'You spent more time inspecting the hospital ceiling than fighting the enemy.',
      'You absorbed so many hits the opposing team probably considered putting you on their payroll. Thanks for tanking for the team.'
    ],
    evaluateAttack: m => m.losses, threshold: 1
  },
  {
    id: 'collateral_damage', titles: ['Collateral Damage', 'Friendly Fire Fanatic', 'Spray and Pray'], category: 'Victory', prestige: 80, metric: 'Most Invalid Outside Attacks',
    descriptions: [
      'You were hitting the wrong targets, but nobody can question your raw enthusiasm.',
      'You racked up the most invalid hits. Next war, double-check that their faction tag actually matches before pulling the trigger.'
    ],
    evaluateAttack: m => m.invalidOutside, threshold: 1
  },
  {
    id: 'the_hitchhiker', titles: ['The Hitchhiker', 'Barely Conscious', 'Participation Trophy'], category: 'Victory', prestige: 70, metric: 'Lowest Valid Score (>0)', isMin: true,
    descriptions: [
      'Thanks for riding the faction\'s coattails across the finish line.',
      'You achieved the absolute mathematical minimum required to stay on the roster. We admire your efficiency in doing nothing.'
    ],
    evaluateAttack: m => m.validScore, threshold: 0.1
  },
  {
    id: 'teachers_pet', titles: ["Teacher's Pet", 'Curve Wrecker', 'The Overachiever'], category: 'Victory', prestige: 95, metric: 'Highest Score Above Faction Average',
    descriptions: [
      'Stop making the rest of us look lazy.',
      'You blew past the faction average by a mile. We get it, you\'re better than us.'
    ],
    evaluateAttack: m => m.deviationPct, threshold: 1
  },

  // The Medical Ward & Support
  {
    id: 'tough_love', titles: ['Tough Love', 'Blue-on-Blue "Savior"', 'The Euthanizer'], category: 'Victory', prestige: 85, metric: 'Most Defensive Hospitalizations',
    descriptions: [
      'You beat your own teammates into hospital beds to deny the enemy easy respect. With friends like you, who needs enemies?',
      'You hospitalized more faction mates than the opposition did. A brilliant tactical denial, even if everyone hates you for it right now.'
    ],
    evaluateAttack: m => m.defensiveHosps, threshold: 1
  },
  {
    id: 'i_didnt_hear_no_bell', titles: ["I Didn't Hear No Bell", 'The Harvester', 'Necromancer of Pain'], category: 'Victory', prestige: 85, metric: 'Most Offensive Revives',
    descriptions: [
      'You dragged enemies back from the brink of death purely so the faction could beat them unconscious all over again.',
      'Nothing says warm hospitality quite like reviving an enemy player solely to farm them for easy respect points.'
    ],
    evaluateRevive: m => m.offensive, threshold: 1
  },
  {
    id: 'malpractice_suit', titles: ['Malpractice Suit', 'Corpse Poker', 'The Quack'], category: 'Victory', prestige: 80, metric: 'Most Failed Revives',
    descriptions: [
      'You tried your best, but you ultimately just ended up aggressively poking a body.',
      'We appreciate the medical initiative, but you should probably surrender your medical license before someone gets hurt.'
    ],
    evaluateRevive: m => m.failed, threshold: 1
  },
  {
    id: 'the_defibrillator', titles: ['The Defibrillator', 'Miracle Worker', 'Actual Doctor'], category: 'Victory', prestige: 95, metric: 'Most Successful War Revives',
    descriptions: [
      'The only person on the entire battlefield who actually knows basic triage.',
      'You single-handedly kept the faction alive and off life support.'
    ],
    evaluateRevive: m => m.defensive + m.offensive, threshold: 1
  },

  // The Opportunists & Tacticians
  {
    id: 'lunch_money_thief', titles: ['Lunch Money Thief', 'Toddler Kicker', 'Shameless Bully'], category: 'Victory', prestige: 70, metric: 'Lowest Average Fair Fight', isMin: true,
    descriptions: [
      'You strictly hunted down the weak, the un-trained, and the blissfully AFK.',
      'You clearly prefer zero resistance. Thank you for bravely neutralizing enemies who forgot to train their stats.'
    ],
    evaluateAttack: m => m.avgFairFight, threshold: 1, minWarWins: 3, minWarWinsFallback: 2
  },
  {
    id: 'ankle_biter', titles: ['Ankle Biter', 'David vs. Goliath', 'Suicidally Brave'], category: 'Victory', prestige: 85, metric: 'Highest Average Fair Fight',
    descriptions: [
      'You consistently swung way above your weight class and somehow lived to tell the tale.',
      'You tackled stat giants all war long. We have no idea how your character is still in one piece, but it worked.'
    ],
    evaluateAttack: m => m.avgFairFight, threshold: 1, minWarWins: 3, minWarWinsFallback: 2
  },
  {
    id: 'petty_avenger', titles: ['Petty Avenger', 'Grudge Holder', 'The Boomerang'], category: 'Victory', prestige: 80, metric: 'Most Retaliation Hits',
    descriptions: [
      'You made sure anyone hitting our wall immediately regretted that life choice.',
      'Proof that you simply do not know how to let a grudge go.'
    ],
    evaluateAttack: m => m.retaliationHits, threshold: 1
  },
  {
    id: 'coward_in_numbers', titles: ['Coward in Numbers', 'Jump Squad Leader', 'Bring Your Friends to Work Day'], category: 'Victory', prestige: 75, metric: 'Most Group Attacks',
    descriptions: [
      'You only fight when four teammates are holding the enemy down.',
      'You fundamentally reject the concept of a fair 1v1 duel, and we fully endorse that tactical cowardice.'
    ],
    evaluateAttack: m => m.groupAttacks, threshold: 1
  },
  {
    id: 'vacation_ruiner', titles: ['Vacation Ruiner', 'International Menace', 'Mile High Mugger'], category: 'Victory', prestige: 85, metric: 'Most Overseas Attacks',
    descriptions: [
      'You booked a commercial flight just to hospitalize someone while they were relaxing on a beach.',
      'You tracked down targets in foreign countries just to leave them stranded in an international ER. Elite dedication.'
    ],
    evaluateAttack: m => m.overseasAttacks, threshold: 1
  },
  {
    id: 'chain_smoking_hero', titles: ['Chain-Smoking Hero', 'The Glory Hound', 'Clutch Hitter'], category: 'Victory', prestige: 90, metric: 'Most Chain Bonus Hits',
    descriptions: [
      'Most hits landed on major chain bonus milestones right before the timer expired.',
      'You lurked in the shadows until the multiplier peaked, then struck to steal all the chain glory. Respect the hustle.'
    ],
    evaluateAttack: m => m.chainBonusHits, threshold: 1
  },
  {
    id: 'war_profiteer', titles: ['War Profiteer', 'Sticky Fingers', 'The Tax Collector'], category: 'Victory', prestige: 85, metric: 'Most Successful Mugs',
    descriptions: [
      'You completely sidelined faction respect goals just to shake down targets for spare change.',
      'You treated an organized faction war as a prime opportunity to line your own pockets.'
    ],
    evaluateAttack: m => m.mugs, threshold: 1
  },
  {
    id: 'pillow_fighter', titles: ['Pillow Fighter', 'The Staring Contest', 'Noodle Arms'], category: 'Victory', prestige: 75, metric: 'Most Stalemates',
    descriptions: [
      'Neither of you could land a finisher, so you settled for glaring aggressively at each other for 25 turns.',
      'You burned an entire combat encounter throwing soft hits against an unyielding wall. At least you didn\'t give them respect points.'
    ],
    evaluateAttack: m => m.stalemates, threshold: 1
  },

  // ==========================================
  // DEFEAT ACCOLADES
  // ==========================================

  // The Frontline Resistance
  {
    id: 'violinist_on_titanic', titles: ['Violinist on the Titanic', 'Last Stand', 'Atlas'], category: 'Defeat', prestige: 100, metric: 'Highest Valid Score',
    descriptions: [
      'You carried the faction as far as humanly possible before your spine gave out. Rest well, hero.',
      'You went down swinging until the very final second. We lost the match, but you won our hearts (and probably need a giant ice pack for your back).'
    ],
    evaluateAttack: m => m.validScore, threshold: 1
  },
  {
    id: 'tactical_decoy', titles: ['Tactical Decoy', 'The Meat Shield', 'MVP (Most Vulnerable Player)'], category: 'Defeat', prestige: 90, metric: 'Most Combat Losses',
    descriptions: [
      'You bravely intercepted enemy attacks with your face so the rest of us could catch our breath.',
      'You spent 95% of the war staring at hospital tiles, but your selfless sacrifice burned through enemy energy reserves.'
    ],
    evaluateAttack: m => m.losses, threshold: 1
  },
  {
    id: 'the_brick_wall', titles: ['The Brick Wall', 'Tis But a Scratch', 'Staring Contest Champion'], category: 'Defeat', prestige: 85, metric: 'Most Stalemates',
    descriptions: [
      'You stubbornly refused to give them the satisfaction of a win, wasting their turns out of pure spite.',
      'Neither fighter hit the floor, but you dragged them through 25 turns of agony. A moral victory in its purest form.'
    ],
    evaluateAttack: m => m.stalemates, threshold: 1
  },
  {
    id: 'the_ghost', titles: ['The Ghost', 'Master of Invisibility', 'Nap Time Enthusiast'], category: 'Defeat', prestige: 70, metric: 'Lowest Valid Score (>0)', isMin: true,
    descriptions: [
      'You sensed disaster early and decided a nice, peaceful nap was preferable to war.',
      'You contributed the absolute bare minimum, wisely saving your medical supplies while the ship went down.'
    ],
    evaluateAttack: m => m.validScore, threshold: 0.1
  },

  // The Medical Ward (Under Siege)
  {
    id: 'sisyphus', titles: ['Sisyphus', 'The Exhausted EMT', 'Duct Tape Medic'], category: 'Defeat', prestige: 95, metric: 'Most Successful War Revives',
    descriptions: [
      'You kept gluing teammates back together just to watch them get knocked right back down. We see that hustle.',
      'You worked overtime with the defibrillator against impossible odds. Go take a long break—you did everything humanly possible.'
    ],
    evaluateRevive: m => m.defensive + m.offensive, threshold: 1
  },
  {
    id: 'the_mercy_killer', titles: ['The Mercy Killer', 'Scorched Earth', '"Look at the Flowers"'], category: 'Defeat', prestige: 85, metric: 'Most Defensive Hospitalizations',
    descriptions: [
      'You ensured the opposing faction starved for easy points by beating your friends into hospital beds first.',
      'You took "if anyone is going to take us down, it\'s me" entirely too literally. Top-tier points denial.'
    ],
    evaluateAttack: m => m.defensiveHosps, threshold: 1
  },
  {
    id: 'grave_robber', titles: ['Grave Robber', 'Deflated Defibrillator', 'The Bystander'], category: 'Defeat', prestige: 80, metric: 'Most Failed Revives',
    descriptions: [
      'You tried to resurrect fallen teammates during a collapse, but the universe simply refused.',
      'The revive kit just wasn\'t cooperating today. We appreciate the frantic CPR attempts all the same.'
    ],
    evaluateRevive: m => m.failed, threshold: 1
  },

  // Silver Linings & Spite
  {
    id: 'the_giant_slayer', titles: ['The Giant Slayer', 'David vs. Goliath', 'The Anomaly'], category: 'Defeat', prestige: 90, metric: 'Highest Average Fair Fight',
    descriptions: [
      'You picked fights with their biggest roster giants and won, single-handedly defending our faction\'s pride.',
      'You took down players who statistically should have wiped the floor with you. If only we could have cloned you across the rest of the war.'
    ],
    evaluateAttack: m => m.avgFairFight, threshold: 1, minWarWins: 3, minWarWinsFallback: 2
  },
  {
    id: 'the_morale_booster', titles: ['The Morale Booster', 'Small Victories', 'At Least We Beat That Guy'], category: 'Defeat', prestige: 70, metric: 'Lowest Average Fair Fight', isMin: true,
    descriptions: [
      'Even while the team was going down, you made sure their weakest members still suffered.',
      'You relentlessly beat up their easiest targets just so our score screen had a little bit of green. We appreciate the ego boost.'
    ],
    evaluateAttack: m => m.avgFairFight, threshold: 1, minWarWins: 3, minWarWinsFallback: 2
  },
  {
    id: 'the_silver_lining', titles: ['The Silver Lining', 'War Profiteer', 'Priorities'], category: 'Defeat', prestige: 85, metric: 'Most Successful Mugs',
    descriptions: [
      'We might have dropped the war, but your personal vault is looking exceptionally healthy. Drinks are on you.',
      'You recognized early that the war was slipping away and pivoted directly to extracting personal cash compensation.'
    ],
    evaluateAttack: m => m.mugs, threshold: 1
  },
  {
    id: 'spite_machine', titles: ['Spite Machine', 'Bitter to the End', 'The Payback'], category: 'Defeat', prestige: 80, metric: 'Most Retaliation Hits',
    descriptions: [
      'We lost, but you made sure whoever hit us paid an immediate tax for doing so.',
      'You made it your personal mission to drag your attackers down into the hospital alongside you out of pure, concentrated stubbornness.'
    ],
    evaluateAttack: m => m.retaliationHits, threshold: 1
  },
  {
    id: 'the_escapist', titles: ['The Escapist', 'Wrong Flight', 'Foreign Fugitive'], category: 'Defeat', prestige: 85, metric: 'Most Overseas Attacks',
    descriptions: [
      'While our home base was burning down, you were across the globe starting secondary fires on international beaches.',
      'You spent the entire defeat causing chaos abroad. At least you avoided the wreckage back home.'
    ],
    evaluateAttack: m => m.overseasAttacks, threshold: 1
  }
];

export interface AssignedAccolade extends AccoladeDefinition {
  title: string;
  description: string;
  metric: string;
  icon: string;
  statValue: number;
  statLabel: string;
}

function pluralize(count: number, singular: string, plural: string): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? singular : plural}`;
}

function formatScorePoints(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  const formatted = Number.isInteger(rounded)
    ? rounded.toLocaleString('en-US')
    : rounded.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${formatted} ${rounded === 1 ? 'pt' : 'pts'}`;
}

/**
 * Formats an accolade's winning numeric stat into concise, plain-English text
 * for Overview award cards and badge tooltips.
 */
export function formatAccoladeStat(accoladeId: string, value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const intVal = Math.round(safe);

  switch (accoladeId) {
    case 'sweatlord':
    case 'violinist_on_titanic':
    case 'the_hitchhiker':
    case 'the_ghost':
      return formatScorePoints(safe);
    case 'free_respect_dispenser':
    case 'tactical_decoy':
      return pluralize(intVal, 'hit taken', 'hits taken');
    case 'collateral_damage':
      return pluralize(intVal, 'other outside hit', 'other outside hits');
    case 'teachers_pet': {
      const pct = Math.round(safe);
      return `${pct >= 0 ? '+' : ''}${pct}% vs avg`;
    }
    case 'tough_love':
    case 'the_mercy_killer':
      return pluralize(intVal, 'friendly hosp', 'friendly hosps');
    case 'i_didnt_hear_no_bell':
      return pluralize(intVal, 'offensive revive', 'offensive revives');
    case 'malpractice_suit':
    case 'grave_robber':
      return pluralize(intVal, 'failed revive', 'failed revives');
    case 'the_defibrillator':
    case 'sisyphus':
      return pluralize(intVal, 'war revive', 'war revives');
    case 'lunch_money_thief':
    case 'ankle_biter':
    case 'the_giant_slayer':
    case 'the_morale_booster':
      return `${safe.toFixed(2)}x avg FF`;
    case 'petty_avenger':
    case 'spite_machine':
      return pluralize(intVal, 'retaliation', 'retaliations');
    case 'coward_in_numbers':
      return pluralize(intVal, 'group attack', 'group attacks');
    case 'vacation_ruiner':
    case 'the_escapist':
      return pluralize(intVal, 'overseas hit', 'overseas hits');
    case 'chain_smoking_hero':
      return pluralize(intVal, 'chain bonus hit', 'chain bonus hits');
    case 'war_profiteer':
    case 'the_silver_lining':
      return pluralize(intVal, 'mug', 'mugs');
    case 'pillow_fighter':
    case 'the_brick_wall':
      return pluralize(intVal, 'stalemate', 'stalemates');
    default:
      return safe.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
}

export interface MemberAccoladeData {
  memberId: number;
  memberName: string;
  assigned: AssignedAccolade[];
  applicable: AssignedAccolade[];
}

export function assignAccolades(report: WarMetricsResult, isVictory: boolean = true): MemberAccoladeData[] {
  const attacks = report.attacks.members;
  const revives = report.revives.members;
  const members = new Map<number, string>();

  attacks.forEach(m => members.set(m.attackerId, m.member));
  revives.forEach(m => members.set(m.reviverId, m.member));

  // 1. Calculate ranked candidates for each accolade
  const accoladeCandidates = new Map<string, Array<{ id: number; score: number }>>();
  
  const applicableAccolades = ACCOLADES.filter(a => 
    (isVictory && a.category === 'Victory') || 
    (!isVictory && a.category === 'Defeat')
  );

  const attackMap = new Map(attacks.map(a => [a.attackerId, a]));
  const reviveMap = new Map(revives.map(r => [r.reviverId, r]));
  const memberWarWins = (m: MemberAttackMetrics): number =>
    typeof m.warWins === 'number' && Number.isFinite(m.warWins) ? m.warWins : m.inside;

  const evaluateAccoladeValue = (acc: AccoladeDefinition, memberId: number): number => {
    if (acc.evaluateAttack) {
      const m = attackMap.get(memberId);
      return m ? acc.evaluateAttack(m) : 0;
    }
    if (acc.evaluateRevive) {
      const r = reviveMap.get(memberId);
      return r ? acc.evaluateRevive(r) : 0;
    }
    return 0;
  };

  for (const accolade of applicableAccolades) {
    let candidates: Array<{ id: number; score: number }> = [];

    if (accolade.evaluateAttack) {
      const collectAttackCandidates = (requiredWarWins: number): Array<{ id: number; score: number }> => {
        const list: Array<{ id: number; score: number }> = [];
        for (const m of attacks) {
          if (requiredWarWins > 0 && memberWarWins(m) < requiredWarWins) continue;
          const val = accolade.evaluateAttack!(m);
          if (accolade.isMin) {
            // For Min, val must be >= threshold (and > 0) to count. Smaller is better.
            if (val > 0 && val >= (accolade.threshold ?? 0)) {
              list.push({ id: m.attackerId, score: val });
            }
          } else if (val >= (accolade.threshold ?? 1)) {
            list.push({ id: m.attackerId, score: val });
          }
        }
        return list;
      };

      const primaryMinWins = accolade.minWarWins ?? 0;
      candidates = collectAttackCandidates(primaryMinWins);
      if (
        candidates.length === 0 &&
        accolade.minWarWinsFallback != null &&
        accolade.minWarWinsFallback < primaryMinWins
      ) {
        candidates = collectAttackCandidates(accolade.minWarWinsFallback);
      }
    } else if (accolade.evaluateRevive) {
      for (const m of revives) {
        const val = accolade.evaluateRevive(m);
        if (val >= (accolade.threshold ?? 1)) {
          candidates.push({ id: m.reviverId, score: val });
        }
      }
    }

    // Deterministic candidate ranking:
    // 1. Primary accolade metric (ascending for isMin, descending otherwise)
    // 2. Higher war-win sample size (for Fair Fight awards)
    // 3. Higher validScore
    // 4. Alphabetical member name, then memberId
    candidates.sort((a, b) => {
      if (a.score !== b.score) {
        return accolade.isMin ? a.score - b.score : b.score - a.score;
      }
      if (accolade.minWarWins != null) {
        const wA = attackMap.get(a.id) ? memberWarWins(attackMap.get(a.id)!) : 0;
        const wB = attackMap.get(b.id) ? memberWarWins(attackMap.get(b.id)!) : 0;
        if (wA !== wB) return wB - wA;
      }
      const vA = attackMap.get(a.id)?.validScore ?? 0;
      const vB = attackMap.get(b.id)?.validScore ?? 0;
      if (vA !== vB) return vB - vA;
      const nameA = members.get(a.id) ?? '';
      const nameB = members.get(b.id) ?? '';
      const nameCmp = nameA.localeCompare(nameB);
      if (nameCmp !== 0) return nameCmp;
      return a.id - b.id;
    });

    accoladeCandidates.set(accolade.id, candidates);
  }

  // 2. State for Assignment
  const assigned = new Map<number, AccoladeDefinition[]>();
  const applicable = new Map<number, AccoladeDefinition[]>();
  members.forEach((_, id) => {
    assigned.set(id, []);
    applicable.set(id, []);
  });

  // Track which accolades have been permanently given out
  const awardedAccolades = new Set<string>();

  // 3. Process every member's #1 wins to find their "qualifications"
  // Sort accolades by prestige descending so members get their best accolades first
  const sortedAccolades = [...applicableAccolades].sort((a, b) => b.prestige - a.prestige);

  let resolved = false;

  while (!resolved) {
    resolved = true; // assume we will finish

    // Check all accolades that haven't been awarded yet, in order of prestige
    for (const accolade of sortedAccolades) {
      if (awardedAccolades.has(accolade.id)) continue;

      const candidates = accoladeCandidates.get(accolade.id) || [];
      if (candidates.length === 0) continue; // nobody qualifies

      const winnerId = candidates[0].id;
      const winnerAssigned = assigned.get(winnerId)!;

      // If winner hasn't hit the cap of 3
      if (winnerAssigned.length < 3) {
        winnerAssigned.push(accolade);
        awardedAccolades.add(accolade.id);
        resolved = false; // We changed state, might need another loop? Actually this doesn't strictly need a loop unless we resolve them all at once.
      } else {
        // Winner is capped. They get it as an "applicable" (Honorable Mention)
        const winnerApplicable = applicable.get(winnerId)!;
        if (!winnerApplicable.find(a => a.id === accolade.id)) {
           winnerApplicable.push(accolade);
        }
        
        // Remove this candidate so the runner-up becomes candidates[0]
        candidates.shift();
        resolved = false; // keep resolving since there's a new candidate[0]
      }
    }
  }

  // 4. Formatting output
  const result: MemberAccoladeData[] = [];
  members.forEach((name, id) => {
    const a = assigned.get(id) || [];
    const app = applicable.get(id) || [];
    if (a.length > 0 || app.length > 0) {
      result.push({
        memberId: id,
        memberName: name,
        assigned: a.sort((x, y) => y.prestige - x.prestige).map(acc => {
          const titleIdx = Math.floor(Math.random() * acc.titles.length);
          const statValue = evaluateAccoladeValue(acc, id);
          return {
            ...acc,
            title: acc.titles[titleIdx],
            icon: accoladeGlyph(acc.id),
            description: acc.descriptions[Math.floor(Math.random() * acc.descriptions.length)],
            statValue,
            statLabel: formatAccoladeStat(acc.id, statValue),
          };
        }),
        applicable: app.sort((x, y) => y.prestige - x.prestige).map(acc => {
          const titleIdx = Math.floor(Math.random() * acc.titles.length);
          const statValue = evaluateAccoladeValue(acc, id);
          return {
            ...acc,
            title: acc.titles[titleIdx],
            icon: accoladeGlyph(acc.id),
            description: acc.descriptions[Math.floor(Math.random() * acc.descriptions.length)],
            statValue,
            statLabel: formatAccoladeStat(acc.id, statValue),
          };
        })
      });
    }
  });

  // sort result by assigned length, then name
  return result.sort((a, b) => {
    if (b.assigned.length !== a.assigned.length) return b.assigned.length - a.assigned.length;
    return a.memberName.localeCompare(b.memberName);
  });
}
