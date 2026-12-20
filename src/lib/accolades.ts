import type { MemberAttackMetrics, MemberReviveMetrics, WarMetricsResult } from './warMetrics';

export type AccoladeCategory = 'Victory' | 'Defeat' | 'Support' | 'Tactician';

export interface AccoladeDefinition {
  id: string;
  titles: string[];
  category: AccoladeCategory;
  icons: string[];
  descriptions: string[];
  evaluateAttack?: (m: MemberAttackMetrics) => number;
  evaluateRevive?: (m: MemberReviveMetrics) => number;
  isMin?: boolean;
  threshold?: number;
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
    icons: ['game-icons:broadsword', 'game-icons:muscle-up', 'game-icons:mouse'], descriptions: [
      'Requires a shower and an immediate break from Torn.',
      'You topped the charts for valid hits. We\'re all very proud; now please step outside and touch some grass.'
    ],
    evaluateAttack: m => m.validScore, threshold: 1
  },
  {
    id: 'free_respect_dispenser', titles: ['Free Respect Dispenser', 'The Floor Inspector', 'Punching Bag Pro'], category: 'Victory', prestige: 90, metric: 'Most Combat Losses',
    icons: ['game-icons:vending-machine', 'game-icons:broken-bone', 'game-icons:punch'], descriptions: [
      'You spent more time inspecting the hospital ceiling than fighting the enemy.',
      'You absorbed so many hits the opposing team probably considered putting you on their payroll. Thanks for tanking for the team.'
    ],
    evaluateAttack: m => m.losses, threshold: 1
  },
  {
    id: 'collateral_damage', titles: ['Collateral Damage', 'Friendly Fire Fanatic', 'Spray and Pray'], category: 'Victory', prestige: 80, metric: 'Most Invalid Outside Attacks',
    icons: ['game-icons:crosshair', 'game-icons:archery-target', 'game-icons:bullet-impacts'], descriptions: [
      'You were hitting the wrong targets, but nobody can question your raw enthusiasm.',
      'You racked up the most invalid hits. Next war, double-check that their faction tag actually matches before pulling the trigger.'
    ],
    evaluateAttack: m => m.invalidOutside, threshold: 1
  },
  {
    id: 'the_hitchhiker', titles: ['The Hitchhiker', 'Barely Conscious', 'Participation Trophy'], category: 'Victory', prestige: 70, metric: 'Lowest Valid Score (>0)', isMin: true,
    icons: ['game-icons:sleeping-bag', 'game-icons:coma', 'game-icons:trophy'], descriptions: [
      'Thanks for riding the faction\'s coattails across the finish line.',
      'You achieved the absolute mathematical minimum required to stay on the roster. We admire your efficiency in doing nothing.'
    ],
    evaluateAttack: m => m.validScore, threshold: 0.1
  },
  {
    id: 'teachers_pet', titles: ["Teacher's Pet", 'Curve Wrecker', 'The Overachiever'], category: 'Victory', prestige: 95, metric: 'Highest Target Share Deviation',
    icons: ['game-icons:graduate-cap', 'game-icons:chart', 'game-icons:stars-stack'], descriptions: [
      'Stop making the rest of us look lazy.',
      'You blasted past your assigned target tier by a mile. We get it, you\'re better than us.'
    ],
    evaluateAttack: m => m.deviationPct, threshold: 1
  },

  // The Medical Ward & Support
  {
    id: 'tough_love', titles: ['Tough Love', 'Blue-on-Blue "Savior"', 'The Euthanizer'], category: 'Victory', prestige: 85, metric: 'Most Defensive Hospitalizations',
    icons: ['game-icons:cracked-mask', 'game-icons:backstab', 'game-icons:death-skull'], descriptions: [
      'You beat your own teammates into hospital beds to deny the enemy easy respect. With friends like you, who needs enemies?',
      'You hospitalized more faction mates than the opposition did. A brilliant tactical denial, even if everyone hates you for it right now.'
    ],
    evaluateAttack: m => m.defensiveHosps, threshold: 1
  },
  {
    id: 'i_didnt_hear_no_bell', titles: ["I Didn't Hear No Bell", 'The Harvester', 'Necromancer of Pain'], category: 'Victory', prestige: 85, metric: 'Most Offensive Revives',
    icons: ['game-icons:boxing-glove', 'game-icons:scythe', 'game-icons:raise-zombie'], descriptions: [
      'You dragged enemies back from the brink of death purely so the faction could beat them unconscious all over again.',
      'Nothing says warm hospitality quite like reviving an enemy player solely to farm them for easy respect points.'
    ],
    evaluateRevive: m => m.offensive, threshold: 1
  },
  {
    id: 'malpractice_suit', titles: ['Malpractice Suit', 'Corpse Poker', 'The Quack'], category: 'Victory', prestige: 80, metric: 'Most Failed Revives',
    icons: ['game-icons:syringe', 'game-icons:stick-splitting', 'game-icons:plague-doctor-profile'], descriptions: [
      'You tried your best, but you ultimately just ended up aggressively poking a body.',
      'We appreciate the medical initiative, but you should probably surrender your medical license before someone gets hurt.'
    ],
    evaluateRevive: m => m.failed, threshold: 1
  },
  {
    id: 'the_defibrillator', titles: ['The Defibrillator', 'Miracle Worker', 'Actual Doctor'], category: 'Victory', prestige: 95, metric: 'Most Successful Revives',
    icons: ['game-icons:defibrilate', 'game-icons:heart-beats', 'game-icons:health-potion'], descriptions: [
      'The only person on the entire battlefield who actually knows basic triage.',
      'You single-handedly kept the faction alive and off life support.'
    ],
    evaluateRevive: m => m.successful, threshold: 1
  },

  // The Opportunists & Tacticians
  {
    id: 'lunch_money_thief', titles: ['Lunch Money Thief', 'Toddler Kicker', 'Shameless Bully'], category: 'Victory', prestige: 70, metric: 'Lowest Average Fair Fight', isMin: true,
    icons: ['game-icons:robber', 'game-icons:boot-kick', 'game-icons:bully-minion'], descriptions: [
      'You strictly hunted down the weak, the un-trained, and the blissfully AFK.',
      'You clearly prefer zero resistance. Thank you for bravely neutralizing enemies who forgot to train their stats.'
    ],
    evaluateAttack: m => m.avgFairFight, threshold: 1
  },
  {
    id: 'ankle_biter', titles: ['Ankle Biter', 'David vs. Goliath', 'Suicidally Brave'], category: 'Victory', prestige: 85, metric: 'Highest Average Fair Fight',
    icons: ['game-icons:achilles-heel', 'game-icons:slingshot', 'game-icons:shield-reflect'], descriptions: [
      'You consistently swung way above your weight class and somehow lived to tell the tale.',
      'You tackled stat giants all war long. We have no idea how your character is still in one piece, but it worked.'
    ],
    evaluateAttack: m => m.avgFairFight, threshold: 1
  },
  {
    id: 'petty_avenger', titles: ['Petty Avenger', 'Grudge Holder', 'The Boomerang'], category: 'Victory', prestige: 80, metric: 'Most Retaliation Hits',
    icons: ['game-icons:boomerang', 'game-icons:enrage', 'game-icons:angry-eyes'], descriptions: [
      'You made sure anyone hitting our wall immediately regretted that life choice.',
      'Proof that you simply do not know how to let a grudge go.'
    ],
    evaluateAttack: m => m.retaliationHits, threshold: 1
  },
  {
    id: 'coward_in_numbers', titles: ['Coward in Numbers', 'Jump Squad Leader', 'Bring Your Friends to Work Day'], category: 'Victory', prestige: 75, metric: 'Most Group Attacks',
    icons: ['game-icons:three-friends', 'game-icons:jumping-dog', 'game-icons:briefcase'], descriptions: [
      'You only fight when four teammates are holding the enemy down.',
      'You fundamentally reject the concept of a fair 1v1 duel, and we fully endorse that tactical cowardice.'
    ],
    evaluateAttack: m => m.groupAttacks, threshold: 1
  },
  {
    id: 'vacation_ruiner', titles: ['Vacation Ruiner', 'International Menace', 'Mile High Mugger'], category: 'Victory', prestige: 85, metric: 'Most Overseas Attacks',
    icons: ['game-icons:palm-tree', 'game-icons:airplane-departure', 'game-icons:passport'], descriptions: [
      'You booked a commercial flight just to hospitalize someone while they were relaxing on a beach.',
      'You tracked down targets in foreign countries just to leave them stranded in an international ER. Elite dedication.'
    ],
    evaluateAttack: m => m.overseasAttacks, threshold: 1
  },
  {
    id: 'chain_smoking_hero', titles: ['Chain-Smoking Hero', 'The Glory Hound', 'Clutch Hitter'], category: 'Victory', prestige: 90, metric: 'Most Chain Bonus Hits',
    icons: ['game-icons:cigar', 'game-icons:podium-winner', 'game-icons:trophy-cup'], descriptions: [
      'Most hits landed on major chain bonus milestones right before the timer expired.',
      'You lurked in the shadows until the multiplier peaked, then struck to steal all the chain glory. Respect the hustle.'
    ],
    evaluateAttack: m => m.chainBonusHits, threshold: 1
  },
  {
    id: 'war_profiteer', titles: ['War Profiteer', 'Sticky Fingers', 'The Tax Collector'], category: 'Victory', prestige: 85, metric: 'Most Successful Mugs',
    icons: ['game-icons:money-stack', 'game-icons:evil-hand', 'game-icons:gold-bar'], descriptions: [
      'You completely sidelined faction respect goals just to shake down targets for spare change.',
      'You treated an organized faction war as a prime opportunity to line your own pockets.'
    ],
    evaluateAttack: m => m.mugs, threshold: 1
  },
  {
    id: 'pillow_fighter', titles: ['Pillow Fighter', 'The Staring Contest', 'Noodle Arms'], category: 'Victory', prestige: 75, metric: 'Most Stalemates',
    icons: ['game-icons:pillow', 'game-icons:look-at', 'game-icons:tentacle-strike'], descriptions: [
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
    icons: ['game-icons:violin', 'game-icons:rally-the-troops', 'game-icons:atlas'], descriptions: [
      'You carried the faction as far as humanly possible before your spine gave out. Rest well, hero.',
      'You went down swinging until the very final second. We lost the match, but you won our hearts (and probably need a giant ice pack for your back).'
    ],
    evaluateAttack: m => m.validScore, threshold: 1
  },
  {
    id: 'tactical_decoy', titles: ['Tactical Decoy', 'The Meat Shield', 'MVP (Most Vulnerable Player)'], category: 'Defeat', prestige: 90, metric: 'Most Combat Losses',
    icons: ['game-icons:floor-hatch', 'game-icons:meat', 'game-icons:target-dummy'], descriptions: [
      'You bravely intercepted enemy attacks with your face so the rest of us could catch our breath.',
      'You spent 95% of the war staring at hospital tiles, but your selfless sacrifice burned through enemy energy reserves.'
    ],
    evaluateAttack: m => m.losses, threshold: 1
  },
  {
    id: 'the_brick_wall', titles: ['The Brick Wall', 'Tis But a Scratch', 'Staring Contest Champion'], category: 'Defeat', prestige: 85, metric: 'Most Stalemates',
    icons: ['game-icons:brick-wall', 'game-icons:black-knight-helm', 'game-icons:meditation'], descriptions: [
      'You stubbornly refused to give them the satisfaction of a win, wasting their turns out of pure spite.',
      'Neither fighter hit the floor, but you dragged them through 25 turns of agony. A moral victory in its purest form.'
    ],
    evaluateAttack: m => m.stalemates, threshold: 1
  },
  {
    id: 'the_ghost', titles: ['The Ghost', 'Master of Invisibility', 'Nap Time Enthusiast'], category: 'Defeat', prestige: 70, metric: 'Lowest Valid Score (>0)', isMin: true,
    icons: ['game-icons:ghost', 'game-icons:invisible', 'game-icons:slumbering-sanctuary'], descriptions: [
      'You sensed disaster early and decided a nice, peaceful nap was preferable to war.',
      'You contributed the absolute bare minimum, wisely saving your medical supplies while the ship went down.'
    ],
    evaluateAttack: m => m.validScore, threshold: 0.1
  },

  // The Medical Ward (Under Siege)
  {
    id: 'sisyphus', titles: ['Sisyphus', 'The Exhausted EMT', 'Duct Tape Medic'], category: 'Defeat', prestige: 95, metric: 'Most Successful Revives',
    icons: ['game-icons:boulder-dash', 'game-icons:healing', 'game-icons:bandage-roll'], descriptions: [
      'You kept gluing teammates back together just to watch them get knocked right back down. We see that hustle.',
      'You worked overtime with the defibrillator against impossible odds. Go take a long break—you did everything humanly possible.'
    ],
    evaluateRevive: m => m.successful, threshold: 1
  },
  {
    id: 'the_mercy_killer', titles: ['The Mercy Killer', 'Scorched Earth', '"Look at the Flowers"'], category: 'Defeat', prestige: 85, metric: 'Most Defensive Hospitalizations',
    icons: ['game-icons:cracked-mask', 'game-icons:fire', 'game-icons:rose'], descriptions: [
      'You ensured the opposing faction starved for easy points by beating your friends into hospital beds first.',
      'You took "if anyone is going to take us down, it\'s me" entirely too literally. Top-tier points denial.'
    ],
    evaluateAttack: m => m.defensiveHosps, threshold: 1
  },
  {
    id: 'grave_robber', titles: ['Grave Robber', 'Deflated Defibrillator', 'The Bystander'], category: 'Defeat', prestige: 80, metric: 'Most Failed Revives',
    icons: ['game-icons:graveyard', 'game-icons:unplugged', 'game-icons:spectacles'], descriptions: [
      'You tried to resurrect fallen teammates during a collapse, but the universe simply refused.',
      'The revive kit just wasn\'t cooperating today. We appreciate the frantic CPR attempts all the same.'
    ],
    evaluateRevive: m => m.failed, threshold: 1
  },

  // Silver Linings & Spite
  {
    id: 'the_giant_slayer', titles: ['The Giant Slayer', 'David vs. Goliath', 'The Anomaly'], category: 'Defeat', prestige: 90, metric: 'Highest Average Fair Fight',
    icons: ['game-icons:achilles-heel', 'game-icons:slingshot', 'game-icons:anatomy'], descriptions: [
      'You picked fights with their biggest roster giants and won, single-handedly defending our faction\'s pride.',
      'You took down players who statistically should have wiped the floor with you. If only we could have cloned you across the rest of the war.'
    ],
    evaluateAttack: m => m.avgFairFight, threshold: 1
  },
  {
    id: 'the_morale_booster', titles: ['The Morale Booster', 'Small Victories', 'At Least We Beat That Guy'], category: 'Defeat', prestige: 70, metric: 'Lowest Average Fair Fight', isMin: true,
    icons: ['game-icons:robber', 'game-icons:party-popper', 'game-icons:pointing'], descriptions: [
      'Even while the team was going down, you made sure their weakest members still suffered.',
      'You relentlessly beat up their easiest targets just so our score screen had a little bit of green. We appreciate the ego boost.'
    ],
    evaluateAttack: m => m.avgFairFight, threshold: 1
  },
  {
    id: 'the_silver_lining', titles: ['The Silver Lining', 'War Profiteer', 'Priorities'], category: 'Defeat', prestige: 85, metric: 'Most Successful Mugs',
    icons: ['game-icons:money-stack', 'game-icons:cash', 'game-icons:banknote'], descriptions: [
      'We might have dropped the war, but your personal vault is looking exceptionally healthy. Drinks are on you.',
      'You recognized early that the war was slipping away and pivoted directly to extracting personal cash compensation.'
    ],
    evaluateAttack: m => m.mugs, threshold: 1
  },
  {
    id: 'spite_machine', titles: ['Spite Machine', 'Bitter to the End', 'The Payback'], category: 'Defeat', prestige: 80, metric: 'Most Retaliation Hits',
    icons: ['game-icons:vintage-robot', 'game-icons:spiked-mace', 'game-icons:bloody-sword'], descriptions: [
      'We lost, but you made sure whoever hit us paid an immediate tax for doing so.',
      'You made it your personal mission to drag your attackers down into the hospital alongside you out of pure, concentrated stubbornness.'
    ],
    evaluateAttack: m => m.retaliationHits, threshold: 1
  },
  {
    id: 'the_escapist', titles: ['The Escapist', 'Wrong Flight', 'Foreign Fugitive'], category: 'Defeat', prestige: 85, metric: 'Most Overseas Attacks',
    icons: ['game-icons:palm-tree', 'game-icons:airplane-departure', 'game-icons:beach-bag'], descriptions: [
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

  for (const accolade of applicableAccolades) {
    let candidates: Array<{ id: number; score: number }> = [];

    if (accolade.evaluateAttack) {
      for (const m of attacks) {
        const val = accolade.evaluateAttack(m);
        if (accolade.isMin) {
          // For Min, val must be > 0 (or threshold) to count. So smaller is better.
          if (val >= (accolade.threshold ?? 0)) {
            candidates.push({ id: m.attackerId, score: val });
          }
        } else {
          // For Max, val must be >= threshold
          if (val >= (accolade.threshold ?? 1)) {
            candidates.push({ id: m.attackerId, score: val });
          }
        }
      }
    } else if (accolade.evaluateRevive) {
      for (const m of revives) {
        const val = accolade.evaluateRevive(m);
        if (val >= (accolade.threshold ?? 1)) {
          candidates.push({ id: m.reviverId, score: val });
        }
      }
    }

    // Sort candidates
    candidates.sort((a, b) => {
      if (accolade.isMin) return a.score - b.score; // smaller is first
      return b.score - a.score; // larger is first
    });

    // Handle Ties: If multiple people have the exact same best score, we'll keep them as runners up,
    // but we can optionally add a secondary sort by validScore.
    // Let's just use validScore from attacks map.
    const attackMap = new Map(attacks.map(a => [a.attackerId, a]));
    candidates.sort((a, b) => {
      if (a.score !== b.score) {
        return accolade.isMin ? a.score - b.score : b.score - a.score;
      }
      const vA = attackMap.get(a.id)?.validScore ?? 0;
      const vB = attackMap.get(b.id)?.validScore ?? 0;
      return vB - vA;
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
          return {
            ...acc,
            title: acc.titles[titleIdx],
            icon: acc.icons[titleIdx],
            description: acc.descriptions[Math.floor(Math.random() * acc.descriptions.length)]
          };
        }),
        applicable: app.sort((x, y) => y.prestige - x.prestige).map(acc => {
          const titleIdx = Math.floor(Math.random() * acc.titles.length);
          return {
            ...acc,
            title: acc.titles[titleIdx],
            icon: acc.icons[titleIdx],
            description: acc.descriptions[Math.floor(Math.random() * acc.descriptions.length)]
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
