import type { RawAttack } from './warMetrics';

// ── Public Data Contracts ───────────────────────────────────────────────────

export type WarMovieSide = 'ours' | 'theirs';

export type WarMovieCardKind =
  | 'opening'
  | 'gap'
  | 'lead-change'
  | 'blitz'
  | 'climax'
  | 'finale';

export interface WarMovieHitEvent {
  id: number;
  index: number;
  timestamp: number;
  movieTimeSec: number;
  side: WarMovieSide;
  attackerName: string;
  defenderName: string;
  result: string;
  isWin: boolean;
  isStealth: boolean;
  isGroup: boolean;
  isRetaliation: boolean;
  isOverseas: boolean;
  chain: number;
  respectGain: number;
  ourScoreAfter: number;
  theirScoreAfter: number;
  leadAfter: number;
}

export interface WarMovieIntertitleCard {
  id: string;
  kind: WarMovieCardKind;
  startSec: number;
  endSec: number;
  kicker: string;
  headline: string;
  subtext?: string;
}

export interface WarMovieReel {
  ourFactionId: number;
  ourFactionName: string;
  opposingFactionId: number | null;
  opposingFactionName: string;
  warId: number | string | null;
  warStart: number;
  warEnd: number;
  warTarget: number | null;
  winnerSide: WarMovieSide | 'draw' | 'ongoing';
  winnerName: string | null;
  totalDurationSec: number;
  maxLeadMagnitude: number;
  finalOurScore: number;
  finalTheirScore: number;
  totalWarHits: number;
  ourWins: number;
  theirWins: number;
  mvpName: string | null;
  mvpHits: number;
  mvpRespect: number;
  hits: WarMovieHitEvent[];
  cards: WarMovieIntertitleCard[];
}

export interface WarMovieActiveHit {
  event: WarMovieHitEvent;
  /** Progress in [0, 1] across the hit's animation lifespan. */
  progress: number;
  /** Stable visual lane (0..5) to keep overlapping burst hits legible. */
  lane: number;
}

export interface WarMovieFrameState {
  timeSec: number;
  progressRatio: number;
  activeCard: (WarMovieIntertitleCard & { progress: number }) | null;
  ourScore: number;
  theirScore: number;
  lead: number;
  /** Normalized tug-of-war rope offset in [-1, 1]: negative = ours pulls left, positive = theirs pulls right. */
  ropePosition: number;
  currentTctTimestamp: number;
  landedHitCount: number;
  activeHits: WarMovieActiveHit[];
  recentHits: WarMovieHitEvent[];
  latestChain: number;
  latestChainSide: WarMovieSide | null;
}

export interface BuildWarMovieReelInput {
  attacks: readonly RawAttack[];
  ourFactionId: number;
  ourFactionName?: string;
  opposingFactionId?: number | null;
  opposingFactionName?: string;
  warId?: number | string | null;
  warStart?: number | null;
  warEnd?: number | null;
  warTarget?: number | null;
  warResult?: 'victory' | 'defeat' | 'unknown';
  isLive?: boolean;
  /** Deterministic PRNG seed for selecting silent-film intertitle phrases. */
  seed?: number;
}

// ── Constants & Silent-Cinema Phrase Banks ──────────────────────────────────

export const OPENING_CARD_SEC = 3.4;
export const INTERTITLE_CARD_SEC = 2.3;
export const FINALE_CARD_SEC = 4.8;
export const HIT_ANIM_DURATION_SEC = 0.72;
const GAP_THRESHOLD_REAL_SEC = 30 * 60; // 30 minutes of real war silence triggers an intertitle card
const MIN_GAP_BETWEEN_CARDS_SEC = 6.0;
const MIN_GAP_FOR_LEAD_CHANGE_SEC = 3.5;
const MAX_CONCURRENT_ACTIVE_HITS = 6;
const WAR_LOSS_RESULTS = new Set(['Lost', 'Interrupted', 'Stalemate', 'Escape', 'Timeout']);

const GAP_PHRASES = [
  'HOURS PASS IN EERIE SILENCE ACROSS TORN CITY...',
  'THE HOSPITAL WARDS FILL WHILE THE STREETS FALL QUIET...',
  'BOTH SIDES RELOAD BEHIND CLOSED SHUTTERS...',
  'A TENSE LULL SETTLES OVER THE ALLEYWAYS...',
  'ONLY THE HUM OF AMBULANCE SIRENS BREAKS THE NIGHT...',
  'TIME DRIFTS BY — NEITHER FACTION DARES TO BLINK...',
] as const;

const LEAD_CHANGE_PHRASES = [
  'THE TIDE TURNS! {FACTION} SEIZES THE UPPER HAND!',
  'A STUNNING REVERSAL IN THE STREETS — {FACTION} TAKES THE LEAD!',
  'THE ROPE SNAPS BACK! {FACTION} PULLS AHEAD!',
  'STOP THE PRESSES! {FACTION} STORMS INTO THE LEAD!',
  'MOMENTUM SHIFTS — {FACTION} CLAIMS THE ADVANTAGE!',
] as const;

const BLITZ_PHRASES = [
  'A FURIOUS BARRAGE ERUPTS ACROSS THE CITY!',
  'BEDLAM IN THE STREETS — HITS RAIN DOWN LIKE THUNDER!',
  'NO MERCY SHOWN AS THE CHAIN IGNITES!',
  'CHAOS UNLEASHED — HOSPITAL BEDS OVERFLOW!',
  'A RELENTLESS ONSLAUGHT SHAKES THE LEDGER!',
] as const;

const CLIMAX_PHRASES = [
  'THE FINAL STRETCH — EVERYTHING ON THE LINE!',
  'ONE LAST PUSH FOR TORN CITY GLORY!',
  'THE CLOCK WINDS DOWN — EVERY BLOW COUNTS!',
  'THE DECISIVE HOUR ARRIVES!',
] as const;

const STEALTH_ALIASES = [
  'A Shadowed Figure',
  'Masked Assailant',
  'Phantom in the Alley',
  'Unseen Striker',
] as const;

// ── Deterministic PRNG & Helpers ────────────────────────────────────────────

function createRng(seed: number): () => number {
  let state = (seed >>> 0) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickPhrase(list: readonly string[], rng: () => number, used: Set<string>): string {
  const unused = list.filter(p => !used.has(p));
  const pool = unused.length > 0 ? unused : list;
  const chosen = pool[Math.floor(rng() * pool.length)] ?? pool[0];
  used.add(chosen);
  return chosen;
}

function formatDurationGap(seconds: number): string {
  if (seconds < 3600) {
    const mins = Math.max(1, Math.round(seconds / 60));
    return `${mins} minute${mins === 1 ? '' : 's'} later`;
  }
  const hours = Math.round((seconds / 3600) * 10) / 10;
  return `${hours} hour${hours === 1 ? '' : 's'} later`;
}

function attackTime(a: RawAttack): number | null {
  if (typeof a.ended === 'number' && Number.isFinite(a.ended) && a.ended > 0) return a.ended;
  if (typeof a.started === 'number' && Number.isFinite(a.started) && a.started > 0) return a.started;
  return null;
}

function isWinningWarHit(a: RawAttack): boolean {
  if (a.is_interrupted === true) return false;
  const result = a.result ?? '';
  if (result === 'Assist') return false;
  return !WAR_LOSS_RESULTS.has(result);
}

function inferOpposingFaction(
  attacks: readonly RawAttack[],
  ourFactionId: number,
  explicitId?: number | null,
  explicitName?: string,
): { id: number | null; name: string } {
  let id = explicitId ?? null;
  let name = explicitName?.trim() || '';

  for (const a of attacks) {
    if (a.is_raid === true) continue;
    const isWarFlagged = a.is_ranked_war === true || a.mod_war === 2;
    if (!isWarFlagged) continue;

    if (a.attacker_faction_id === ourFactionId && a.defender_faction_id && a.defender_faction_id !== ourFactionId) {
      if (id === null) id = a.defender_faction_id;
      if (!name && a.defender_faction_name) name = a.defender_faction_name.trim();
    } else if (a.defender_faction_id === ourFactionId && a.attacker_faction_id && a.attacker_faction_id !== ourFactionId) {
      if (id === null) id = a.attacker_faction_id;
    }

    if (id !== null && name) break;
  }

  return {
    id,
    name: name || (id ? `Faction #${id}` : 'Opposing Faction'),
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

// ── Timeline Compiler ───────────────────────────────────────────────────────

/**
 * Compiles raw Ranked War attacks into a deterministic, smart-compressed silent-cinema
 * reel with chronological attacker/defender events, live tug-of-war scores, and
 * contextual intertitle cards.
 */
export function buildWarMovieReel(input: BuildWarMovieReelInput): WarMovieReel {
  const ourFactionName = input.ourFactionName?.trim() || `Faction #${input.ourFactionId}`;
  const opponent = inferOpposingFaction(
    input.attacks,
    input.ourFactionId,
    input.opposingFactionId,
    input.opposingFactionName,
  );

  // 1. Collect all Ranked War attacks from BOTH sides (including stealthed incoming enemy war hits)
  interface FilteredRaw {
    attack: RawAttack;
    side: WarMovieSide;
    timestamp: number;
  }

  const warAttacks: FilteredRaw[] = [];
  for (const attack of input.attacks) {
    if (attack.is_raid === true) continue;
    const ts = attackTime(attack);
    if (ts === null) continue;

    const isWarFlagged = attack.is_ranked_war === true || attack.mod_war === 2;
    const isOutgoingWar =
      attack.attacker_faction_id === input.ourFactionId &&
      (isWarFlagged || (opponent.id !== null && attack.defender_faction_id === opponent.id));

    const isIncomingWar =
      attack.defender_faction_id === input.ourFactionId &&
      attack.attacker_faction_id !== input.ourFactionId &&
      (
        (opponent.id !== null && attack.attacker_faction_id === opponent.id) ||
        (isWarFlagged && (attack.attacker_faction_id == null || attack.attacker_faction_id !== input.ourFactionId))
      );

    if (isOutgoingWar) {
      warAttacks.push({ attack, side: 'ours', timestamp: ts });
    } else if (isIncomingWar) {
      warAttacks.push({ attack, side: 'theirs', timestamp: ts });
    }
  }

  warAttacks.sort((a, b) => a.timestamp - b.timestamp || a.attack.id - b.attack.id);

  const warStart =
    input.warStart && input.warStart > 0
      ? input.warStart
      : warAttacks[0]?.timestamp ?? Math.floor(Date.now() / 1000);
  const warEnd =
    input.warEnd && input.warEnd > 0
      ? input.warEnd
      : warAttacks[warAttacks.length - 1]?.timestamp ?? warStart;

  const baseSeed =
    input.seed ??
    ((Number(input.warId) || 1924) ^ (warAttacks.length * 2654435761) ^ input.ourFactionId);
  const rng = createRng(baseSeed);
  const usedPhrases = new Set<string>();

  // 2. Build opening title card
  const cards: WarMovieIntertitleCard[] = [
    {
      id: 'card-opening',
      kind: 'opening',
      startSec: 0,
      endSec: OPENING_CARD_SEC,
      kicker: input.warId !== null && input.warId !== undefined
        ? `THE TORN PAGES NEWSREEL · RANKED WAR #${String(input.warId)}`
        : 'THE TORN PAGES NEWSREEL · SPECIAL EDITION',
      headline: `${ourFactionName.toUpperCase()} vs. ${opponent.name.toUpperCase()}`,
      subtext: warAttacks.length > 0
        ? `${warAttacks.length.toLocaleString('en-US')} war engagements captured on celluloid`
        : 'No war engagements recorded in this reel',
    },
  ];

  // Handle empty war cleanly
  if (warAttacks.length === 0) {
    const finaleStart = OPENING_CARD_SEC;
    cards.push({
      id: 'card-finale',
      kind: 'finale',
      startSec: finaleStart,
      endSec: finaleStart + FINALE_CARD_SEC,
      kicker: 'THE END',
      headline: 'THE STREETS REMAINED QUIET',
      subtext: 'No Ranked War hits were found in this window.',
    });
    return {
      ourFactionId: input.ourFactionId,
      ourFactionName,
      opposingFactionId: opponent.id,
      opposingFactionName: opponent.name,
      warId: input.warId ?? null,
      warStart,
      warEnd,
      warTarget: input.warTarget ?? null,
      winnerSide: input.isLive ? 'ongoing' : 'draw',
      winnerName: null,
      totalDurationSec: finaleStart + FINALE_CARD_SEC,
      maxLeadMagnitude: 1,
      finalOurScore: 0,
      finalTheirScore: 0,
      totalWarHits: 0,
      ourWins: 0,
      theirWins: 0,
      mvpName: null,
      mvpHits: 0,
      mvpRespect: 0,
      hits: [],
      cards,
    };
  }

  // 3. First pass: compute cumulative tug-of-war scores, MVP stats, and detect scene triggers
  let ourScore = 0;
  let theirScore = 0;
  let maxLeadMagnitude = 1;
  let ourWins = 0;
  let theirWins = 0;
  const mvpTracker = new Map<string, { hits: number; respect: number }>();

  interface PendingEvent extends Omit<WarMovieHitEvent, 'movieTimeSec'> {
    realGapBeforeSec: number;
    triggeredLeadChangeTo: WarMovieSide | null;
    triggeredBlitz: boolean;
  }

  const pending: PendingEvent[] = [];
  let prevLeader: WarMovieSide | null = null;
  let recentWindowStartIdx = 0;

  for (let i = 0; i < warAttacks.length; i++) {
    const { attack, side, timestamp } = warAttacks[i];
    const isWin = isWinningWarHit(attack);
    const respectGain =
      isWin && typeof attack.respect_gain === 'number' && Number.isFinite(attack.respect_gain) && attack.respect_gain > 0
        ? attack.respect_gain
        : 0;

    if (side === 'ours') {
      if (isWin) {
        ourWins++;
        ourScore += respectGain > 0 ? respectGain : 1;
      }
    } else {
      if (isWin) {
        theirWins++;
        theirScore += respectGain > 0 ? respectGain : 1;
      }
    }

    const leadAfter = ourScore - theirScore;
    if (Math.abs(leadAfter) > maxLeadMagnitude) {
      maxLeadMagnitude = Math.abs(leadAfter);
    }

    const currentLeader: WarMovieSide | null =
      leadAfter >= 5 ? 'ours' : leadAfter <= -5 ? 'theirs' : null;
    const triggeredLeadChangeTo =
      currentLeader !== null && prevLeader !== null && currentLeader !== prevLeader
        ? currentLeader
        : null;
    if (currentLeader !== null) {
      prevLeader = currentLeader;
    }

    // Track burst intensity: >= 8 hits within 60 real seconds OR chain milestone 25/50/100/250
    while (recentWindowStartIdx < i && timestamp - warAttacks[recentWindowStartIdx].timestamp > 60) {
      recentWindowStartIdx++;
    }
    const burstCount = i - recentWindowStartIdx + 1;
    const chain = typeof attack.chain === 'number' && Number.isFinite(attack.chain) ? attack.chain : 0;
    const isChainMilestone = chain === 25 || chain === 50 || chain === 100 || chain === 250 || chain === 500;
    const triggeredBlitz = isChainMilestone || (burstCount === 12 && i > 10);

    const isStealth = attack.attacker_id == null || !attack.attacker_name?.trim();
    const attackerName = isStealth
      ? STEALTH_ALIASES[attack.id % STEALTH_ALIASES.length]
      : attack.attacker_name!.trim();
    const defenderName = attack.defender_name?.trim() || (attack.defender_id ? `Player #${attack.defender_id}` : 'Defender');

    if (side === 'ours' && isWin && !isStealth) {
      const entry = mvpTracker.get(attackerName) ?? { hits: 0, respect: 0 };
      entry.hits += 1;
      entry.respect += respectGain;
      mvpTracker.set(attackerName, entry);
    }

    const realGapBeforeSec = i > 0 ? Math.max(0, timestamp - warAttacks[i - 1].timestamp) : 0;

    pending.push({
      id: attack.id,
      index: i + 1,
      timestamp,
      side,
      attackerName,
      defenderName,
      result: attack.result?.trim() || 'Attacked',
      isWin,
      isStealth,
      isGroup: (attack.mod_group ?? 1) > 1,
      isRetaliation: (attack.mod_retaliation ?? 1) > 1,
      isOverseas: (attack.mod_overseas ?? 1) > 1,
      chain,
      respectGain,
      ourScoreAfter: Math.round(ourScore * 100) / 100,
      theirScoreAfter: Math.round(theirScore * 100) / 100,
      leadAfter: Math.round(leadAfter * 100) / 100,
      realGapBeforeSec,
      triggeredLeadChangeTo,
      triggeredBlitz,
    });
  }

  // 4. Smart compressed timeline allocation:
  // Active combat target duration scales gracefully with war size (~32s for small wars up to ~90s for huge wars)
  const targetCombatSec = clamp(24 + Math.sqrt(pending.length) * 2.4, 28, 88);

  // Assign compressed weights to each step between consecutive hits (logarithmic compression of real delta)
  const stepWeights: number[] = pending.map((ev, idx) => {
    if (idx === 0) return 0;
    if (ev.realGapBeforeSec >= GAP_THRESHOLD_REAL_SEC) {
      // Quiet gap handled by an intertitle card; small breathing pad after the card
      return 0.35;
    }
    // Preserve burst rhythm: rapid hits stay tight, moderate pauses stretch slightly
    return 0.22 + Math.log1p(ev.realGapBeforeSec / 8) * 0.38;
  });

  const totalWeight = stepWeights.reduce((sum, w) => sum + w, 0) || 1;
  const secPerWeight = targetCombatSec / totalWeight;

  const hits: WarMovieHitEvent[] = [];
  let cursorSec = OPENING_CARD_SEC + 0.35;
  let lastCardEndSec = OPENING_CARD_SEC;
  let climaxInserted = false;
  let midCardCount = 0;
  const maxMidCards = Math.min(8, Math.max(2, Math.floor(targetCombatSec / 11)));

  for (let i = 0; i < pending.length; i++) {
    const ev = pending[i];
    if (i > 0) {
      cursorSec += stepWeights[i] * secPerWeight;
    }

    const elapsedSinceLastCard = cursorSec - lastCardEndSec;
    const canInsertMidCard =
      midCardCount < maxMidCards &&
      i > 2 &&
      i < pending.length - 3 &&
      (elapsedSinceLastCard >= MIN_GAP_BETWEEN_CARDS_SEC ||
        (ev.triggeredLeadChangeTo !== null && elapsedSinceLastCard >= MIN_GAP_FOR_LEAD_CHANGE_SEC));

    if (canInsertMidCard) {
      let newCard: Omit<WarMovieIntertitleCard, 'startSec' | 'endSec'> | null = null;

      if (ev.realGapBeforeSec >= GAP_THRESHOLD_REAL_SEC) {
        newCard = {
          id: `card-gap-${i}`,
          kind: 'gap',
          kicker: `INTERMISSION · ${formatDurationGap(ev.realGapBeforeSec).toUpperCase()}`,
          headline: pickPhrase(GAP_PHRASES, rng, usedPhrases),
        };
      } else if (ev.triggeredLeadChangeTo) {
        const leaderName =
          ev.triggeredLeadChangeTo === 'ours' ? ourFactionName : opponent.name;
        newCard = {
          id: `card-lead-${i}`,
          kind: 'lead-change',
          kicker: 'BREAKING WIRE · LEAD CHANGE',
          headline: pickPhrase(LEAD_CHANGE_PHRASES, rng, usedPhrases).replace(
            '{FACTION}',
            leaderName.toUpperCase(),
          ),
          subtext: `${ourFactionName}: ${Math.round(ev.ourScoreAfter).toLocaleString('en-US')} — ${opponent.name}: ${Math.round(ev.theirScoreAfter).toLocaleString('en-US')}`,
        };
      } else if (!climaxInserted && i >= Math.floor(pending.length * 0.8)) {
        climaxInserted = true;
        newCard = {
          id: `card-climax-${i}`,
          kind: 'climax',
          kicker: 'FINAL ACT',
          headline: pickPhrase(CLIMAX_PHRASES, rng, usedPhrases),
        };
      } else if (ev.triggeredBlitz) {
        newCard = {
          id: `card-blitz-${i}`,
          kind: 'blitz',
          kicker: ev.chain >= 25 ? `CHAIN MILESTONE · ${ev.chain} HITS` : 'FLASH DISPATCH',
          headline: pickPhrase(BLITZ_PHRASES, rng, usedPhrases),
        };
      }

      if (newCard) {
        const startSec = cursorSec + 0.2;
        const endSec = startSec + INTERTITLE_CARD_SEC;
        cards.push({ ...newCard, startSec, endSec });
        cursorSec = endSec + 0.35;
        lastCardEndSec = endSec;
        midCardCount++;
      }
    }

    hits.push({
      id: ev.id,
      index: ev.index,
      timestamp: ev.timestamp,
      movieTimeSec: Math.round(cursorSec * 1000) / 1000,
      side: ev.side,
      attackerName: ev.attackerName,
      defenderName: ev.defenderName,
      result: ev.result,
      isWin: ev.isWin,
      isStealth: ev.isStealth,
      isGroup: ev.isGroup,
      isRetaliation: ev.isRetaliation,
      isOverseas: ev.isOverseas,
      chain: ev.chain,
      respectGain: ev.respectGain,
      ourScoreAfter: ev.ourScoreAfter,
      theirScoreAfter: ev.theirScoreAfter,
      leadAfter: ev.leadAfter,
    });
  }

  // 5. Determine MVP & Winner Finale Card
  let mvpName: string | null = null;
  let mvpHits = 0;
  let mvpRespect = 0;
  for (const [name, stats] of mvpTracker.entries()) {
    if (stats.respect > mvpRespect || (stats.respect === mvpRespect && stats.hits > mvpHits)) {
      mvpName = name;
      mvpHits = stats.hits;
      mvpRespect = Math.round(stats.respect * 100) / 100;
    }
  }

  const finalOurScore = Math.round(ourScore * 100) / 100;
  const finalTheirScore = Math.round(theirScore * 100) / 100;

  let winnerSide: WarMovieReel['winnerSide'];
  let winnerName: string | null;
  if (input.isLive) {
    winnerSide = 'ongoing';
    winnerName = null;
  } else if (input.warResult === 'victory') {
    winnerSide = 'ours';
    winnerName = ourFactionName;
  } else if (input.warResult === 'defeat') {
    winnerSide = 'theirs';
    winnerName = opponent.name;
  } else if (finalOurScore > finalTheirScore) {
    winnerSide = 'ours';
    winnerName = ourFactionName;
  } else if (finalTheirScore > finalOurScore) {
    winnerSide = 'theirs';
    winnerName = opponent.name;
  } else {
    winnerSide = 'draw';
    winnerName = null;
  }

  const finaleStart = Math.round((cursorSec + HIT_ANIM_DURATION_SEC + 0.65) * 1000) / 1000;
  const finaleEnd = Math.round((finaleStart + FINALE_CARD_SEC) * 1000) / 1000;

  const finaleHeadline =
    winnerSide === 'ongoing'
      ? 'THE BATTLE RAGES ON...'
      : winnerSide === 'draw'
        ? 'HONORS EVEN — A DEAD HEAT!'
        : `VICTORY FOR ${(winnerName ?? '').toUpperCase()}!`;

  const finaleSubtextParts = [
    `${ourFactionName} ${Math.round(finalOurScore).toLocaleString('en-US')} — ${Math.round(finalTheirScore).toLocaleString('en-US')} ${opponent.name}`,
    `${hits.length.toLocaleString('en-US')} War Hits`,
  ];
  if (mvpName) {
    finaleSubtextParts.push(`Top Striker: ${mvpName} (${mvpHits} wins)`);
  }

  cards.push({
    id: 'card-finale',
    kind: 'finale',
    startSec: finaleStart,
    endSec: finaleEnd,
    kicker: winnerSide === 'ongoing' ? 'TO BE CONTINUED · LIVE WAR' : 'FINAL EDITION · THE END',
    headline: finaleHeadline,
    subtext: finaleSubtextParts.join(' · '),
  });

  const targetScale =
    input.warTarget && input.warTarget > 0
      ? Math.max(maxLeadMagnitude, input.warTarget)
      : Math.max(maxLeadMagnitude, 10);

  return {
    ourFactionId: input.ourFactionId,
    ourFactionName,
    opposingFactionId: opponent.id,
    opposingFactionName: opponent.name,
    warId: input.warId ?? null,
    warStart,
    warEnd,
    warTarget: input.warTarget ?? null,
    winnerSide,
    winnerName,
    totalDurationSec: Math.round(finaleEnd * 1000) / 1000,
    maxLeadMagnitude: targetScale,
    finalOurScore,
    finalTheirScore,
    totalWarHits: hits.length,
    ourWins,
    theirWins,
    mvpName,
    mvpHits,
    mvpRespect,
    hits,
    cards,
  };
}

// ── O(log N) Frame Sampler ──────────────────────────────────────────────────

/**
 * Samples the exact visual state of a WarMovieReel at any playback timestamp `timeSec`.
 * Deterministic and O(log N) in hit count for instant scrubbing and smooth 60fps rendering.
 */
export function sampleWarMovieFrame(reel: WarMovieReel, rawTimeSec: number): WarMovieFrameState {
  const timeSec = clamp(rawTimeSec, 0, reel.totalDurationSec);
  const progressRatio = reel.totalDurationSec > 0 ? timeSec / reel.totalDurationSec : 1;

  // Check if an intertitle / opening / finale card is currently displayed
  let activeCard: (WarMovieIntertitleCard & { progress: number }) | null = null;
  for (const card of reel.cards) {
    const inCard =
      card.kind === 'finale'
        ? timeSec >= card.startSec
        : timeSec >= card.startSec && timeSec <= card.endSec;
    if (inCard) {
      const span = Math.max(0.001, card.endSec - card.startSec);
      activeCard = {
        ...card,
        progress: clamp((timeSec - card.startSec) / span, 0, 1),
      };
      break;
    }
  }

  // Binary search for the last hit whose movieTimeSec <= timeSec
  const hits = reel.hits;
  let lo = 0;
  let hi = hits.length - 1;
  let lastIdx = -1;

  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (hits[mid].movieTimeSec <= timeSec) {
      lastIdx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  const lastHit = lastIdx >= 0 ? hits[lastIdx] : null;
  const ourScore = lastHit ? lastHit.ourScoreAfter : 0;
  const theirScore = lastHit ? lastHit.theirScoreAfter : 0;
  const lead = lastHit ? lastHit.leadAfter : 0;

  // Rope offset in [-1, 1]: negative pulls toward Our Faction (left), positive pulls toward Opponent (right)
  const ropePosition = lead === 0 ? 0 : clamp(-lead / Math.max(1, reel.maxLeadMagnitude), -1, 1);

  // Collect up to MAX_CONCURRENT_ACTIVE_HITS currently animating in flight
  const activeHits: WarMovieActiveHit[] = [];
  if (lastIdx >= 0) {
    for (let i = lastIdx; i >= 0 && activeHits.length < MAX_CONCURRENT_ACTIVE_HITS; i--) {
      const h = hits[i];
      const elapsed = timeSec - h.movieTimeSec;
      if (elapsed > HIT_ANIM_DURATION_SEC) break;
      if (elapsed >= 0) {
        activeHits.push({
          event: h,
          progress: clamp(elapsed / HIT_ANIM_DURATION_SEC, 0, 1),
          lane: h.index % MAX_CONCURRENT_ACTIVE_HITS,
        });
      }
    }
    activeHits.reverse();
  }

  const recentStart = Math.max(0, lastIdx - 3);
  const recentHits = lastIdx >= 0 ? hits.slice(recentStart, lastIdx + 1) : [];

  const currentTctTimestamp = lastHit ? lastHit.timestamp : reel.warStart;
  const latestChain = lastHit && lastHit.chain > 1 ? lastHit.chain : 0;
  const latestChainSide = latestChain > 0 && lastHit ? lastHit.side : null;

  return {
    timeSec,
    progressRatio,
    activeCard,
    ourScore,
    theirScore,
    lead,
    ropePosition,
    currentTctTimestamp,
    landedHitCount: lastIdx + 1,
    activeHits,
    recentHits,
    latestChain,
    latestChainSide,
  };
}

// ── Sample Demo Reel Generator (for Offline Preview / Testing) ──────────────

/**
 * Generates a dramatic 72-hit sample Ranked War dataset (with an enemy opening surge,
 * an overnight silence intermission, a stealthed ambush, a lead-changing counter-chain,
 * and a comeback victory) so users can preview the silent cinema theater anytime.
 */
export function createDemoWarMovieInput(): BuildWarMovieReelInput {
  const ourFactionId = 90001;
  const opposingFactionId = 90002;
  const ourFighters = [
    { id: 101, name: 'Corvo' },
    { id: 102, name: 'Vesper' },
    { id: 103, name: 'Marlowe' },
    { id: 104, name: 'Sable' },
    { id: 105, name: 'Hollis' },
  ];
  const enemyFighters = [
    { id: 201, name: 'Blackthorn' },
    { id: 202, name: 'Rook' },
    { id: 203, name: 'Kestrel' },
    { id: 204, name: 'Vane' },
    { id: 205, name: 'Marrow' },
  ];

  const baseTs = 1760400000; // 2025-10-14 00:00:00 UTC
  let ts = baseTs;
  const attacks: RawAttack[] = [];
  let idCounter = 700001;
  let ourChain = 0;

  const pushHit = (
    side: WarMovieSide,
    deltaSec: number,
    result: string,
    respect: number,
    opts?: { stealth?: boolean; group?: boolean; retaliation?: boolean },
  ) => {
    ts += deltaSec;
    const isOurs = side === 'ours';
    const att = isOurs
      ? ourFighters[idCounter % ourFighters.length]
      : enemyFighters[idCounter % enemyFighters.length];
    const def = isOurs
      ? enemyFighters[(idCounter * 3) % enemyFighters.length]
      : ourFighters[(idCounter * 3) % ourFighters.length];

    if (isOurs && !WAR_LOSS_RESULTS.has(result) && result !== 'Assist') {
      ourChain++;
    }

    attacks.push({
      id: idCounter++,
      started: ts - 6,
      ended: ts,
      attacker_id: opts?.stealth ? null : att.id,
      attacker_name: opts?.stealth ? null : att.name,
      attacker_faction_id: opts?.stealth ? null : isOurs ? ourFactionId : opposingFactionId,
      defender_id: def.id,
      defender_name: def.name,
      defender_faction_id: isOurs ? opposingFactionId : ourFactionId,
      defender_faction_name: isOurs ? 'The Iron Alibi' : 'Midnight Press',
      is_ranked_war: true,
      is_interrupted: false,
      is_raid: false,
      mod_war: 2,
      chain: isOurs ? ourChain : 0,
      result,
      respect_gain: respect,
      mod_fair_fight: 2.5,
      mod_group: opts?.group ? 1.25 : 1,
      mod_retaliation: opts?.retaliation ? 1.5 : 1,
      mod_overseas: 1,
      mod_chain: 1,
    });
  };

  // Act I: Opponent opens strong with ambushes and a stealth strike
  for (let i = 0; i < 16; i++) {
    const isEnemy = i % 3 !== 0;
    pushHit(
      isEnemy ? 'theirs' : 'ours',
      18 + (i % 4) * 7,
      i % 5 === 0 ? 'Mugged' : 'Hospitalized',
      isEnemy ? 6.4 : 4.8,
      { stealth: isEnemy && i % 4 === 1 },
    );
  }

  // Quiet overnight silence (2.5 hours) -> triggers Gap Intertitle
  pushHit('ours', 9000, 'Hospitalized', 7.2, { retaliation: true });

  // Act II: Midnight Press rallies and seizes the lead!
  for (let i = 0; i < 28; i++) {
    const isOurs = i % 4 !== 3;
    const isLoss = i === 9;
    pushHit(
      isOurs ? 'ours' : 'theirs',
      6 + (i % 3) * 4,
      isLoss ? 'Lost' : i % 6 === 0 ? 'Assist' : 'Hospitalized',
      isLoss ? 0 : isOurs ? 7.8 : 5.1,
      { group: i % 5 === 0, retaliation: i % 7 === 0 },
    );
  }

  // Brief tense lull (50 minutes) -> triggers second Intertitle
  pushHit('theirs', 3000, 'Hospitalized', 8.5, { stealth: true });

  // Act III: Final explosive back-and-forth climax & victory!
  for (let i = 0; i < 24; i++) {
    const isOurs = i % 3 !== 1;
    pushHit(
      isOurs ? 'ours' : 'theirs',
      5 + (i % 4) * 3,
      i % 7 === 0 ? 'Mugged' : 'Hospitalized',
      isOurs ? 8.4 : 5.9,
      { group: i % 4 === 0, retaliation: i === 22 },
    );
  }

  return {
    attacks,
    ourFactionId,
    ourFactionName: 'Midnight Press',
    opposingFactionId,
    opposingFactionName: 'The Iron Alibi',
    warId: 1927,
    warStart: baseTs,
    warEnd: ts,
    warTarget: 260,
    warResult: 'victory',
    isLive: false,
    seed: 1927,
  };
}
