import type { RawAttack } from './warMetrics';

// ── Public Data Contracts ───────────────────────────────────────────────────

export type WarMovieSide = 'ours' | 'theirs';

export type WarMovieCardKind =
  | 'opening'
  | 'gap'
  | 'lead-change'
  | 'chain-break'
  | 'blitz'
  | 'climax'
  | 'finale'
  | 'tug-of-war-graph'
  | 'accolades-credits';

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
  /** Real Torn timestamp (Unix seconds) associated with this scene, for contextual chapter tooltips. */
  warTimestamp?: number;
}

export interface WarMovieRopeSample {
  /** Normalized progress across war hits in [0, 1]. */
  progress: number;
  /** Tug-of-war rope position in [-1, 1] (-1 = our win end, +1 = opponent win end). */
  rope: number;
  /** Raw score lead (ours - theirs) at this point. */
  lead: number;
  /** 1-based hit index. */
  hitIndex: number;
  timestamp: number;
}

export interface WarMovieAccoladeCredit {
  id: string;
  title: string;
  memberName: string;
  metricLabel: string;
  tagline: string;
}

export interface WarMovieOutsideHitEvent {
  id: number;
  index: number;
  side: WarMovieSide;
  timestamp: number;
  movieTimeSec: number;
  attackerName: string;
  defenderName: string;
  result: string;
  isWin: boolean;
  chain: number;
  respectGain: number;
}

export interface WarMovieSidewalkAttacker {
  event: WarMovieOutsideHitEvent;
  /** Progress in [0, 1] as the outside hitter flies in to bonk the sidewalk bystander. */
  progress: number;
  slot: number;
}

export interface WarMovieSidewalkState {
  /** Which faction is bonking the sidewalk outsider (`'ours'` = left sidewalk, `'theirs'` = right sidewalk). */
  side: WarMovieSide;
  /** Number of rapid consecutive outside hits piling onto this single sidewalk outsider. */
  comboCount: number;
  /** Fresh 0..1 bonk recoil / hat-pop intensity on each strike. */
  impactFlash: number;
  /** 0 while being hit; 0..1 comical tumble & dust puff once the burst ends. */
  exitProgress: number;
  latestEvent: WarMovieOutsideHitEvent;
  /** Active outside attackers piling onto the single sidewalk bystander icon. */
  attackers: WarMovieSidewalkAttacker[];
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
  totalOutsideHits: number;
  ourWins: number;
  theirWins: number;
  mvpName: string | null;
  mvpHits: number;
  mvpRespect: number;
  hits: WarMovieHitEvent[];
  /** Outgoing non-war outside hits synchronized to the same movie timeline for the sidewalk gag. */
  outsideHits: WarMovieOutsideHitEvent[];
  cards: WarMovieIntertitleCard[];
  /** Pre-sampled Tug-of-War curve from start to final blow for the ending graph scene. */
  tugOfWarSeries: WarMovieRopeSample[];
  /** Accolade winners shot out one by one in the closing credits scene. */
  accolades: WarMovieAccoladeCredit[];
}

export interface WarMovieActiveHit {
  event: WarMovieHitEvent;
  /** Progress in [0, 1] across the hit's animation lifespan. */
  progress: number;
  /** Stable visual lane (0..5) to keep overlapping burst hits legible. */
  lane: number;
  /** When dense barrages group multiple simultaneous hits into a lane slice, total hits represented. */
  volleyCount?: number;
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
  /** Active sidewalk outsider ambush & combo counter for our faction's outside hits. */
  sidewalkOutside: WarMovieSidewalkState | null;
  /** Active sidewalk outsider ambush & combo counter for the opposing faction's outside hits. */
  sidewalkOutsideTheirs: WarMovieSidewalkState | null;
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
  /** Optional target combat duration in seconds (omitted/null = smart auto-scaling by war size). */
  targetDurationSec?: number | null;
  /** Optional pre-computed war accolades (e.g. from the full war report); auto-derived from war hits if omitted. */
  accolades?: readonly WarMovieAccoladeCredit[] | null;
}

// ── Constants & Silent-Cinema Phrase Banks ──────────────────────────────────

export const OPENING_CARD_SEC = 3.4;
export const INTERTITLE_CARD_SEC = 2.3;
export const FINALE_CARD_SEC = 4.2;
export const TUG_OF_WAR_GRAPH_CARD_SEC = 5.6;
export const CREDITS_INTRO_SEC = 1.4;
export const CREDITS_PER_ACCOLADE_SEC = 2.3;
export const CREDITS_OUTRO_SEC = 2.2;
export const HIT_ANIM_DURATION_SEC = 0.72;

export interface WarMovieDurationPreset {
  readonly label: string;
  readonly targetSec: number;
  readonly anchorHits: number;
}

/**
 * Concrete movie-length presets anchored to real Torn war sizes (from 1 min small skirmishes
 * to 2 min for 500-hit wars, scaling smoothly up to 10 min for 24,000-hit Diamond slugfests).
 */
export const WAR_MOVIE_DURATION_PRESETS: readonly WarMovieDurationPreset[] = [
  { label: '1 min', targetSec: 60, anchorHits: 100 },
  { label: '2 min', targetSec: 120, anchorHits: 500 },
  { label: '4 min', targetSec: 240, anchorHits: 2_000 },
  { label: '6 min', targetSec: 360, anchorHits: 6_000 },
  { label: '8 min', targetSec: 480, anchorHits: 14_000 },
  { label: '10 min', targetSec: 600, anchorHits: 24_000 },
] as const;

/**
 * Picks the default combat duration by rounding `hitCount` to the nearest preset threshold.
 * Examples: 70 -> 1 min (60s), 500 -> 2 min (120s), 2,000 -> 4 min (240s), 24,000 -> 10 min (600s).
 */
export function pickDefaultDurationSecForHits(hitCount: number): number {
  const safeHits = Math.max(0, Math.round(Number.isFinite(hitCount) ? hitCount : 0));
  let best = WAR_MOVIE_DURATION_PRESETS[0];
  let bestDist = Math.abs(safeHits - best.anchorHits);
  for (let i = 1; i < WAR_MOVIE_DURATION_PRESETS.length; i++) {
    const preset = WAR_MOVIE_DURATION_PRESETS[i];
    const dist = Math.abs(safeHits - preset.anchorHits);
    if (dist < bestDist) {
      best = preset;
      bestDist = dist;
    }
  }
  return best.targetSec;
}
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

const CHAIN_BREAK_PHRASES = [
  'THE CHAIN SNAPS! CHAOS BREAKS OUT IN THE RANKS!',
  'HEARTBREAK ON THE WIRE — {FACTION} DROPS A MASSIVE CHAIN!',
  'SILENCE ON THE CHAIN CLOCK — {FACTION} MUST REBUILD FROM SCRATCH!',
  'A CRUSHING BLOW! {FACTION}\'S CHAIN SHATTERS AT {CHAIN}!',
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
  const outsideRaw: Array<{ attack: RawAttack; side: WarMovieSide; timestamp: number }> = [];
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
    } else if (
      attack.attacker_faction_id === input.ourFactionId &&
      attack.defender_faction_id !== input.ourFactionId
    ) {
      outsideRaw.push({ attack, side: 'ours', timestamp: ts });
    } else if (
      opponent.id !== null &&
      attack.attacker_faction_id === opponent.id &&
      attack.defender_faction_id !== input.ourFactionId &&
      attack.defender_faction_id !== opponent.id
    ) {
      outsideRaw.push({ attack, side: 'theirs', timestamp: ts });
    }
  }

  warAttacks.sort((a, b) => a.timestamp - b.timestamp || a.attack.id - b.attack.id);
  outsideRaw.sort((a, b) => a.timestamp - b.timestamp || a.attack.id - b.attack.id);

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
      warTimestamp: warStart,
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
      totalOutsideHits: 0,
      ourWins: 0,
      theirWins: 0,
      mvpName: null,
      mvpHits: 0,
      mvpRespect: 0,
      hits: [],
      outsideHits: [],
      cards,
      tugOfWarSeries: [],
      accolades: [],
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
    triggeredChainBreak: { side: WarMovieSide; brokenChain: number } | null;
    triggeredMilestone: number;
    triggeredBlitz: boolean;
  }

  const pending: PendingEvent[] = [];
  let prevLeader: WarMovieSide | null = null;
  let recentWindowStartIdx = 0;
  let lastOurChain = 0;
  let lastTheirChain = 0;
  let maxObservedChain = 0;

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

    // Hysteresis scales slightly on giant wars so tiny fluctuations don't spam lead-change cards
    const leadThreshold = warAttacks.length >= 2000 ? 75 : warAttacks.length >= 400 ? 20 : 5;
    const currentLeader: WarMovieSide | null =
      leadAfter >= leadThreshold ? 'ours' : leadAfter <= -leadThreshold ? 'theirs' : null;
    const triggeredLeadChangeTo =
      currentLeader !== null && prevLeader !== null && currentLeader !== prevLeader
        ? currentLeader
        : null;
    if (currentLeader !== null) {
      prevLeader = currentLeader;
    }

    // Track burst intensity, chain milestones, and broken chains
    while (recentWindowStartIdx < i && timestamp - warAttacks[recentWindowStartIdx].timestamp > 60) {
      recentWindowStartIdx++;
    }
    const burstCount = i - recentWindowStartIdx + 1;
    const chain = typeof attack.chain === 'number' && Number.isFinite(attack.chain) ? Math.round(attack.chain) : 0;
    if (chain > maxObservedChain) maxObservedChain = chain;

    let triggeredChainBreak: { side: WarMovieSide; brokenChain: number } | null = null;
    if (chain > 0) {
      if (side === 'ours') {
        if (lastOurChain >= 25 && chain <= 2) {
          triggeredChainBreak = { side: 'ours', brokenChain: lastOurChain };
        }
        lastOurChain = chain;
      } else {
        if (lastTheirChain >= 25 && chain <= 2) {
          triggeredChainBreak = { side: 'theirs', brokenChain: lastTheirChain };
        }
        lastTheirChain = chain;
      }
    }

    const isChainMilestone =
      chain === 25 ||
      chain === 50 ||
      chain === 100 ||
      chain === 250 ||
      chain === 500 ||
      chain === 1000 ||
      chain === 2500 ||
      chain === 5000 ||
      chain === 10000;
    const triggeredMilestone = isChainMilestone ? chain : 0;
    const triggeredBlitz = burstCount === 12 && i > 10;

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
      triggeredChainBreak,
      triggeredMilestone,
      triggeredBlitz,
    });
  }

  // 4. Threshold-based movie duration allocation:
  // Defaults to the nearest duration preset (1m for ~100 hits, 2m for 500 hits, up to 10m for 24k hits)
  // or honors the user's manually chosen movie length.
  const defaultCombatSec = pickDefaultDurationSecForHits(pending.length);
  const targetCombatSec =
    typeof input.targetDurationSec === 'number' && Number.isFinite(input.targetDurationSec) && input.targetDurationSec > 0
      ? clamp(input.targetDurationSec, 30, 600)
      : defaultCombatSec;

  // Assign compressed weights to each step between consecutive hits (logarithmic compression of real delta)
  const stepWeights: number[] = pending.map((ev, idx) => {
    if (idx === 0) return 0;
    if (ev.realGapBeforeSec >= GAP_THRESHOLD_REAL_SEC) {
      return 0.35;
    }
    return 0.22 + Math.log1p(ev.realGapBeforeSec / 8) * 0.38;
  });

  const totalWeight = stepWeights.reduce((sum, w) => sum + w, 0) || 1;
  const secPerWeight = targetCombatSec / totalWeight;

  // 4b. Pre-select balanced dramatic intertitles across the FULL war (prevents early blitz spam!)
  const rawCombatTimes = new Float64Array(pending.length);
  let rawCursor = 0;
  for (let i = 1; i < pending.length; i++) {
    rawCursor += stepWeights[i] * secPerWeight;
    rawCombatTimes[i] = rawCursor;
  }

  const maxMidCards = clamp(Math.floor(targetCombatSec / 11), 3, 12);
  const minSpacingSec = Math.max(MIN_GAP_BETWEEN_CARDS_SEC, targetCombatSec / (maxMidCards + 2.5));
  const minMilestoneToCelebrate =
    maxObservedChain >= 1000 ? 250 : maxObservedChain >= 250 ? 100 : 25;
  const minBreakToCelebrate =
    maxObservedChain >= 500 ? 100 : 25;

  interface CandidateCard {
    hitIdx: number;
    rawTime: number;
    priority: number;
    card: Omit<WarMovieIntertitleCard, 'startSec' | 'endSec'>;
  }

  const candidates: CandidateCard[] = [];
  let climaxCandidateIdx = -1;

  for (let i = 3; i < pending.length - 3; i++) {
    const ev = pending[i];
    const rt = rawCombatTimes[i];

    if (ev.realGapBeforeSec >= GAP_THRESHOLD_REAL_SEC) {
      candidates.push({
        hitIdx: i,
        rawTime: rt,
        priority: 100 + Math.min(20, ev.realGapBeforeSec / 1800),
        card: {
          id: `card-gap-${i}`,
          kind: 'gap',
          kicker: `INTERMISSION · ${formatDurationGap(ev.realGapBeforeSec).toUpperCase()}`,
          headline: pickPhrase(GAP_PHRASES, rng, usedPhrases),
          warTimestamp: ev.timestamp,
        },
      });
    } else if (ev.triggeredLeadChangeTo) {
      const leaderName = ev.triggeredLeadChangeTo === 'ours' ? ourFactionName : opponent.name;
      candidates.push({
        hitIdx: i,
        rawTime: rt,
        priority: 95,
        card: {
          id: `card-lead-${i}`,
          kind: 'lead-change',
          kicker: 'BREAKING WIRE · LEAD CHANGE',
          headline: pickPhrase(LEAD_CHANGE_PHRASES, rng, usedPhrases).replace(
            '{FACTION}',
            leaderName.toUpperCase(),
          ),
          subtext: `${ourFactionName}: ${Math.round(ev.ourScoreAfter).toLocaleString('en-US')} — ${opponent.name}: ${Math.round(ev.theirScoreAfter).toLocaleString('en-US')}`,
          warTimestamp: ev.timestamp,
        },
      });
    } else if (ev.triggeredChainBreak && ev.triggeredChainBreak.brokenChain >= minBreakToCelebrate) {
      const brokenFaction =
        ev.triggeredChainBreak.side === 'ours' ? ourFactionName : opponent.name;
      const brokenCount = ev.triggeredChainBreak.brokenChain;
      candidates.push({
        hitIdx: i,
        rawTime: rt,
        priority: 90 + Math.min(10, brokenCount / 250),
        card: {
          id: `card-break-${i}`,
          kind: 'chain-break',
          kicker: `CHAIN BROKEN AT ${brokenCount.toLocaleString('en-US')}`,
          headline: pickPhrase(CHAIN_BREAK_PHRASES, rng, usedPhrases)
            .replace('{FACTION}', brokenFaction.toUpperCase())
            .replace('{CHAIN}', brokenCount.toLocaleString('en-US')),
          warTimestamp: ev.timestamp,
        },
      });
    } else if (ev.triggeredMilestone >= minMilestoneToCelebrate) {
      candidates.push({
        hitIdx: i,
        rawTime: rt,
        priority: 70 + Math.log10(ev.triggeredMilestone) * 6,
        card: {
          id: `card-blitz-${i}`,
          kind: 'blitz',
          kicker: `CHAIN MILESTONE · ${ev.triggeredMilestone.toLocaleString('en-US')} HITS`,
          headline: pickPhrase(BLITZ_PHRASES, rng, usedPhrases),
          warTimestamp: ev.timestamp,
        },
      });
    } else if (ev.triggeredBlitz) {
      candidates.push({
        hitIdx: i,
        rawTime: rt,
        priority: 40,
        card: {
          id: `card-blitz-${i}`,
          kind: 'blitz',
          kicker: 'FLASH DISPATCH',
          headline: pickPhrase(BLITZ_PHRASES, rng, usedPhrases),
          warTimestamp: ev.timestamp,
        },
      });
    }

    if (climaxCandidateIdx < 0 && i >= Math.floor(pending.length * 0.82)) {
      climaxCandidateIdx = i;
    }
  }

  if (climaxCandidateIdx >= 0) {
    candidates.push({
      hitIdx: climaxCandidateIdx,
      rawTime: rawCombatTimes[climaxCandidateIdx],
      priority: 88,
      card: {
        id: `card-climax-${climaxCandidateIdx}`,
        kind: 'climax',
        kicker: 'FINAL ACT',
        headline: pickPhrase(CLIMAX_PHRASES, rng, usedPhrases),
        warTimestamp: pending[climaxCandidateIdx]?.timestamp,
      },
    });
  }

  // Pick highest-priority non-overlapping scenes evenly paced across the full movie
  // (cap gap intermissions to <= 2 so chapter bars stay varied and never flood with duplicates)
  candidates.sort((a, b) => b.priority - a.priority || a.hitIdx - b.hitIdx);
  const chosenCards = new Map<number, Omit<WarMovieIntertitleCard, 'startSec' | 'endSec'>>();
  const chosenTimes: number[] = [];
  let chosenGapCount = 0;
  const maxGapCards = targetCombatSec >= 240 ? 3 : 2;

  for (const cand of candidates) {
    if (chosenCards.size >= maxMidCards) break;
    if (cand.card.kind === 'gap' && chosenGapCount >= maxGapCards) continue;
    const minDist = cand.card.kind === 'lead-change' ? MIN_GAP_FOR_LEAD_CHANGE_SEC : minSpacingSec;
    const tooClose = chosenTimes.some(t => Math.abs(t - cand.rawTime) < minDist);
    if (tooClose) continue;
    chosenCards.set(cand.hitIdx, cand.card);
    chosenTimes.push(cand.rawTime);
    if (cand.card.kind === 'gap') chosenGapCount++;
  }

  // Build final chronological hit timeline with selected intertitle cards inserted
  const hits: WarMovieHitEvent[] = [];
  let cursorSec = OPENING_CARD_SEC + 0.35;

  for (let i = 0; i < pending.length; i++) {
    const ev = pending[i];
    if (i > 0) {
      cursorSec += stepWeights[i] * secPerWeight;
    }

    const newCard = chosenCards.get(i);
    if (newCard) {
      const startSec = cursorSec + 0.2;
      const endSec = startSec + INTERTITLE_CARD_SEC;
      cards.push({ ...newCard, startSec, endSec });
      cursorSec = endSec + 0.35;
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
    kicker: winnerSide === 'ongoing' ? 'TO BE CONTINUED · LIVE WAR' : 'FINAL EDITION · THE VERDICT',
    headline: finaleHeadline,
    subtext: finaleSubtextParts.join(' · '),
  });

  const peakLeadMagnitude = Math.max(maxLeadMagnitude, 1);

  // 6. Pre-sample the Tug-of-War graph curve (up to 140 points from 0 -> final blow)
  const tugOfWarSeries = buildTugOfWarSeries({
    hits,
    winnerSide,
    finalOurScore,
    finalTheirScore,
    maxLeadMagnitude: peakLeadMagnitude,
    warTarget: input.warTarget ?? null,
    warStart,
  });

  // 7. Build Accolades Cast Credits (use pre-computed report accolades when passed, else derive from hits)
  const accolades: WarMovieAccoladeCredit[] =
    input.accolades && input.accolades.length > 0
      ? [...input.accolades]
      : deriveMovieAccoladesFromHits(hits, winnerSide !== 'theirs');

  // Append Closing Scene 1: Animated Tug-of-War Graph Card
  const graphStart = finaleEnd;
  const graphEnd = Math.round((graphStart + TUG_OF_WAR_GRAPH_CARD_SEC) * 1000) / 1000;
  cards.push({
    id: 'card-tug-of-war-graph',
    kind: 'tug-of-war-graph',
    startSec: graphStart,
    endSec: graphEnd,
    kicker: 'THE WAR IN INK · TUG-OF-WAR GRAPH',
    headline: `${ourFactionName.toUpperCase()} vs. ${opponent.name.toUpperCase()}`,
    subtext: `Final Score ${Math.round(finalOurScore).toLocaleString('en-US')} — ${Math.round(finalTheirScore).toLocaleString('en-US')}`,
  });

  // Append Closing Scene 2: Animated Accolades Credits ("shot out" one by one)
  let totalEndSec = graphEnd;
  if (accolades.length > 0) {
    const creditsDuration =
      CREDITS_INTRO_SEC + accolades.length * CREDITS_PER_ACCOLADE_SEC + CREDITS_OUTRO_SEC;
    const creditsStart = graphEnd;
    const creditsEnd = Math.round((creditsStart + creditsDuration) * 1000) / 1000;
    cards.push({
      id: 'card-accolades-credits',
      kind: 'accolades-credits',
      startSec: creditsStart,
      endSec: creditsEnd,
      kicker: `STARRING · ${ourFactionName.toUpperCase()} HONORS`,
      headline: 'WAR ACCOLADES & CREDITS',
      subtext: `${accolades.length} ${accolades.length === 1 ? 'Honor' : 'Honors'} Awarded`,
    });
    totalEndSec = creditsEnd;
  }

  // 5b. Synchronize outgoing outside hits onto the exact same movie timeline for the sidewalk gag
  const outsideHits: WarMovieOutsideHitEvent[] = [];
  if (outsideRaw.length > 0 && hits.length > 0) {
    const firstWarHit = hits[0];
    const lastWarHit = hits[hits.length - 1];
    const mapTsToMovieSec = (ts: number): number => {
      if (ts <= firstWarHit.timestamp) return firstWarHit.movieTimeSec;
      if (ts >= lastWarHit.timestamp) return lastWarHit.movieTimeSec;
      let a = 0;
      let b = hits.length - 1;
      while (a < b) {
        const mid = (a + b) >>> 1;
        if (hits[mid].timestamp < ts) a = mid + 1;
        else b = mid;
      }
      const hiHit = hits[a];
      const loHit = hits[Math.max(0, a - 1)];
      if (hiHit.timestamp <= loHit.timestamp) return hiHit.movieTimeSec;
      const frac = clamp((ts - loHit.timestamp) / (hiHit.timestamp - loHit.timestamp), 0, 1);
      return loHit.movieTimeSec + (hiHit.movieTimeSec - loHit.movieTimeSec) * frac;
    };

    for (let i = 0; i < outsideRaw.length; i++) {
      const { attack, side, timestamp } = outsideRaw[i];
      const isWin = isWinningWarHit(attack);
      const isStealth = attack.attacker_id == null || !attack.attacker_name?.trim();
      const attackerName = isStealth
        ? STEALTH_ALIASES[attack.id % STEALTH_ALIASES.length]
        : attack.attacker_name!.trim();
      const defenderName =
        attack.defender_name?.trim() || (attack.defender_id ? `Citizen #${attack.defender_id}` : 'Random Passerby');
      const respectGain =
        isWin && typeof attack.respect_gain === 'number' && Number.isFinite(attack.respect_gain) && attack.respect_gain > 0
          ? attack.respect_gain
          : 0;
      const chain = typeof attack.chain === 'number' && Number.isFinite(attack.chain) ? Math.round(attack.chain) : 0;

      outsideHits.push({
        id: attack.id,
        index: i + 1,
        side,
        timestamp,
        movieTimeSec: Math.round(mapTsToMovieSec(timestamp) * 1000) / 1000,
        attackerName,
        defenderName,
        result: attack.result?.trim() || 'Attacked',
        isWin,
        chain,
        respectGain,
      });
    }
  }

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
    totalDurationSec: Math.round(totalEndSec * 1000) / 1000,
    maxLeadMagnitude: peakLeadMagnitude,
    finalOurScore,
    finalTheirScore,
    totalWarHits: hits.length,
    totalOutsideHits: outsideHits.length,
    ourWins,
    theirWins,
    mvpName,
    mvpHits,
    mvpRespect,
    hits,
    outsideHits,
    cards,
    tugOfWarSeries,
    accolades,
  };
}

// ── Tug-of-War Rope Calibration & Series Sampler ────────────────────────────

function computeRopePositionAtHit(params: {
  hitIdx: number;
  totalHits: number;
  lead: number;
  winnerSide: WarMovieReel['winnerSide'];
  finalOurScore: number;
  finalTheirScore: number;
  maxLeadMagnitude: number;
  warTarget: number | null;
}): number {
  const {
    hitIdx,
    totalHits,
    lead,
    winnerSide,
    finalOurScore,
    finalTheirScore,
    maxLeadMagnitude,
    warTarget,
  } = params;

  if (hitIdx < 0 || totalHits <= 0) return 0;

  if (winnerSide === 'ours' || winnerSide === 'theirs') {
    const targetEnd = winnerSide === 'ours' ? -1 : 1;
    const finalLead = finalOurScore - finalTheirScore;
    const hitProgress = clamp((hitIdx + 1) / totalHits, 0, 1);
    const matchesWinnerSign =
      (winnerSide === 'ours' && finalLead > 0) ||
      (winnerSide === 'theirs' && finalLead < 0);

    if (matchesWinnerSign) {
      const finalMag = Math.abs(finalLead);
      const earlyScale = Math.max(finalMag * 1.08, maxLeadMagnitude * 1.08, 1);
      const dynamicScale = earlyScale + (finalMag - earlyScale) * hitProgress * hitProgress;
      return hitIdx === totalHits - 1
        ? targetEnd
        : lead === 0
          ? 0
          : clamp(-lead / Math.max(1e-6, dynamicScale), -1, 1);
    }

    const naturalRope =
      lead === 0 ? 0 : clamp(-lead / Math.max(1, maxLeadMagnitude * 1.08), -0.92, 0.92);
    const pullBlend = hitProgress * hitProgress * hitProgress;
    return hitIdx === totalHits - 1
      ? targetEnd
      : clamp(naturalRope + (targetEnd - naturalRope) * pullBlend, -1, 1);
  }

  const ongoingScale =
    winnerSide === 'ongoing' && warTarget && warTarget > 0
      ? Math.max(maxLeadMagnitude, warTarget)
      : Math.max(1, maxLeadMagnitude);
  return lead === 0 ? 0 : clamp(-lead / ongoingScale, -1, 1);
}

function buildTugOfWarSeries(params: {
  hits: readonly WarMovieHitEvent[];
  winnerSide: WarMovieReel['winnerSide'];
  finalOurScore: number;
  finalTheirScore: number;
  maxLeadMagnitude: number;
  warTarget: number | null;
  warStart: number;
}): WarMovieRopeSample[] {
  const { hits, winnerSide, finalOurScore, finalTheirScore, maxLeadMagnitude, warTarget, warStart } = params;
  if (hits.length === 0) return [];

  const maxPoints = 140;
  const series: WarMovieRopeSample[] = [
    { progress: 0, rope: 0, lead: 0, hitIndex: 0, timestamp: warStart },
  ];

  const total = hits.length;
  const sampleCount = Math.min(total, maxPoints);
  let prevIdx = -1;
  for (let s = 0; s < sampleCount; s++) {
    const hitIdx =
      s === sampleCount - 1
        ? total - 1
        : Math.min(total - 1, Math.floor(((s + 1) / sampleCount) * total) - 1);
    if (hitIdx < 0 || hitIdx === prevIdx) continue;
    prevIdx = hitIdx;
    const h = hits[hitIdx];
    const rope = computeRopePositionAtHit({
      hitIdx,
      totalHits: total,
      lead: h.leadAfter,
      winnerSide,
      finalOurScore,
      finalTheirScore,
      maxLeadMagnitude,
      warTarget,
    });
    series.push({
      progress: (hitIdx + 1) / total,
      rope,
      lead: h.leadAfter,
      hitIndex: h.index,
      timestamp: h.timestamp,
    });
  }

  return series;
}

// ── War Movie Accolade Credit Derivation (Works for Live, Shared & Mock Wars) ─

function deriveMovieAccoladesFromHits(
  hits: readonly WarMovieHitEvent[],
  isVictory: boolean,
): WarMovieAccoladeCredit[] {
  interface FighterStats {
    name: string;
    wins: number;
    respect: number;
    losses: number;
    hitsTaken: number;
    hospitalizations: number;
    mugs: number;
    assists: number;
    retaliations: number;
    groupHits: number;
    stalemates: number;
    chainBonuses: number;
  }

  const statsMap = new Map<string, FighterStats>();
  const ensureFighter = (name: string): FighterStats => {
    let entry = statsMap.get(name);
    if (!entry) {
      entry = {
        name,
        wins: 0,
        respect: 0,
        losses: 0,
        hitsTaken: 0,
        hospitalizations: 0,
        mugs: 0,
        assists: 0,
        retaliations: 0,
        groupHits: 0,
        stalemates: 0,
        chainBonuses: 0,
      };
      statsMap.set(name, entry);
    }
    return entry;
  };

  for (const h of hits) {
    if (h.side === 'ours') {
      if (h.isStealth) continue;
      const f = ensureFighter(h.attackerName);
      if (h.isWin) {
        f.wins++;
        f.respect += h.respectGain;
        const lower = h.result.toLowerCase();
        if (lower.includes('hosp')) f.hospitalizations++;
        else if (lower.includes('mug')) f.mugs++;
        if (h.isRetaliation) f.retaliations++;
        if (h.isGroup) f.groupHits++;
        if (
          h.chain === 10 ||
          h.chain === 25 ||
          h.chain === 50 ||
          h.chain === 100 ||
          h.chain === 250 ||
          h.chain === 500 ||
          h.chain === 1000 ||
          h.chain === 2500 ||
          h.chain === 5000 ||
          h.chain === 10000
        ) {
          f.chainBonuses++;
        }
      } else if (h.result.toLowerCase() === 'assist') {
        f.assists++;
      } else if (h.result.toLowerCase().includes('stale')) {
        f.stalemates++;
      } else {
        f.losses++;
      }
    } else {
      // Enemy attacked our defender
      const f = ensureFighter(h.defenderName);
      if (h.isWin) f.hitsTaken++;
    }
  }

  const fighters = Array.from(statsMap.values());
  if (fighters.length === 0) return [];

  interface AccoladeRule {
    id: string;
    title: string;
    tagline: string;
    score: (f: FighterStats) => number;
    format: (f: FighterStats) => string;
    isMin?: boolean;
    minThreshold: number;
  }

  const rules: AccoladeRule[] = [
    {
      id: isVictory ? 'sweatlord' : 'violinist_on_titanic',
      title: isVictory ? 'Sweatlord' : 'Violinist on the Titanic',
      tagline: isVictory
        ? 'Topped the war charts and carried the frontline.'
        : 'Went down swinging until the very final bell.',
      score: f => f.respect,
      format: f => `${Math.round(f.respect).toLocaleString('en-US')} Respect · ${f.wins.toLocaleString('en-US')} Wins`,
      minThreshold: 1,
    },
    {
      id: 'the-warmonger',
      title: 'The Warmonger',
      tagline: 'Most winning war blows landed on the enemy.',
      score: f => f.wins,
      format: f => `${f.wins.toLocaleString('en-US')} War Wins`,
      minThreshold: 1,
    },
    {
      id: 'chain_smoking_hero',
      title: 'Chain-Smoking Hero',
      tagline: 'Struck right on the big chain bonus milestones.',
      score: f => f.chainBonuses,
      format: f => `${f.chainBonuses.toLocaleString('en-US')} Chain Bonus ${f.chainBonuses === 1 ? 'Hit' : 'Hits'}`,
      minThreshold: 1,
    },
    {
      id: isVictory ? 'petty_avenger' : 'spite_machine',
      title: isVictory ? 'Petty Avenger' : 'Spite Machine',
      tagline: 'Made sure every enemy hit paid an immediate price.',
      score: f => f.retaliations,
      format: f => `${f.retaliations.toLocaleString('en-US')} Retaliations`,
      minThreshold: 1,
    },
    {
      id: 'the-hospitalizer',
      title: 'The Hospitalizer',
      tagline: 'Filled the Torn City hospital beds all war long.',
      score: f => f.hospitalizations,
      format: f => `${f.hospitalizations.toLocaleString('en-US')} Hospitalizations`,
      minThreshold: 2,
    },
    {
      id: isVictory ? 'war_profiteer' : 'the_silver_lining',
      title: isVictory ? 'War Profiteer' : 'The Silver Lining',
      tagline: 'Turned a faction war into a personal payday.',
      score: f => f.mugs,
      format: f => `${f.mugs.toLocaleString('en-US')} Mugs`,
      minThreshold: 1,
    },
    {
      id: 'coward_in_numbers',
      title: 'Jump Squad Leader',
      tagline: 'Led the pack on coordinated group attacks.',
      score: f => f.groupHits,
      format: f => `${f.groupHits.toLocaleString('en-US')} Group Attacks`,
      minThreshold: 1,
    },
    {
      id: 'the-wingman',
      title: 'The Wingman',
      tagline: 'Always there to back up teammates in the thick of it.',
      score: f => f.assists,
      format: f => `${f.assists.toLocaleString('en-US')} Assists`,
      minThreshold: 1,
    },
    {
      id: isVictory ? 'free_respect_dispenser' : 'tactical_decoy',
      title: isVictory ? 'Free Respect Dispenser' : 'Tactical Decoy',
      tagline: 'Soaked up enemy attacks so the rest could keep hitting.',
      score: f => f.losses + f.hitsTaken,
      format: f => `${(f.losses + f.hitsTaken).toLocaleString('en-US')} Hits Absorbed`,
      minThreshold: 2,
    },
    {
      id: isVictory ? 'pillow_fighter' : 'the_brick_wall',
      title: isVictory ? 'Pillow Fighter' : 'The Brick Wall',
      tagline: 'Refused to go down in grueling 25-turn stalemates.',
      score: f => f.stalemates,
      format: f => `${f.stalemates.toLocaleString('en-US')} Stalemates`,
      minThreshold: 1,
    },
    {
      id: isVictory ? 'the_hitchhiker' : 'the_ghost',
      title: isVictory ? 'The Hitchhiker' : 'The Ghost',
      tagline: 'Did just enough to get their name on the cast list.',
      score: f => f.wins,
      format: f => `${f.wins} War ${f.wins === 1 ? 'Win' : 'Wins'}`,
      isMin: true,
      minThreshold: 1,
    },
  ];

  // Spread honors across distinct stars (max 2 accolades per member when possible so more teammates shine!)
  const memberWinCount = new Map<string, number>();
  const credits: WarMovieAccoladeCredit[] = [];

  for (const rule of rules) {
    const eligible = fighters
      .filter(f => rule.score(f) >= rule.minThreshold)
      .sort((a, b) => {
        const diff = rule.isMin ? rule.score(a) - rule.score(b) : rule.score(b) - rule.score(a);
        if (diff !== 0) return diff;
        if (b.respect !== a.respect) return b.respect - a.respect;
        return a.name.localeCompare(b.name);
      });

    if (eligible.length === 0) continue;
    // Prefer a winner with fewer than 2 accolades already so the credits spotlight many faction members
    const chosen =
      eligible.find(f => (memberWinCount.get(f.name) ?? 0) < 2) ?? eligible[0];

    memberWinCount.set(chosen.name, (memberWinCount.get(chosen.name) ?? 0) + 1);
    credits.push({
      id: rule.id,
      title: rule.title,
      memberName: chosen.name,
      metricLabel: rule.format(chosen),
      tagline: rule.tagline,
    });
  }

  return credits;
}

// ── O(log N) Frame Sampler ──────────────────────────────────────────────────

/**
 * Samples the exact visual state of a WarMovieReel at any playback timestamp `timeSec`.
 * Deterministic and O(log N) in hit count for instant scrubbing and smooth 60fps rendering.
 */
export function sampleWarMovieFrame(reel: WarMovieReel, rawTimeSec: number): WarMovieFrameState {
  const timeSec = clamp(rawTimeSec, 0, reel.totalDurationSec);
  const progressRatio = reel.totalDurationSec > 0 ? timeSec / reel.totalDurationSec : 1;

  // Check if an intertitle / opening / finale / graph / credits card is currently displayed
  let activeCard: (WarMovieIntertitleCard & { progress: number }) | null = null;
  const lastCardIdx = reel.cards.length - 1;
  for (let ci = 0; ci < reel.cards.length; ci++) {
    const card = reel.cards[ci];
    const isVeryLastCard = ci === lastCardIdx;
    const inCard = isVeryLastCard
      ? timeSec >= card.startSec
      : timeSec >= card.startSec && timeSec < card.endSec;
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

  const ropePosition = computeRopePositionAtHit({
    hitIdx: lastIdx,
    totalHits: reel.totalWarHits,
    lead,
    winnerSide: reel.winnerSide,
    finalOurScore: reel.finalOurScore,
    finalTheirScore: reel.finalTheirScore,
    maxLeadMagnitude: reel.maxLeadMagnitude,
    warTarget: reel.warTarget,
  });

  // Collect up to MAX_CONCURRENT_ACTIVE_HITS currently animating in flight.
  // Pick ONE consistent animation strategy per reel (based on average hit density) so mid-war bursts
  // never abruptly jump between sparse and staggered-lane modes.
  const activeHits: WarMovieActiveHit[] = [];
  if (lastIdx >= 0) {
    const firstHitTime = hits[0]?.movieTimeSec ?? OPENING_CARD_SEC;
    const lastHitTime = hits[hits.length - 1]?.movieTimeSec ?? firstHitTime;
    const combatSpanSec = Math.max(1, lastHitTime - firstHitTime);
    const useStaggeredLanes = hits.length / combatSpanSec > 7;

    if (!useStaggeredLanes) {
      const windowMinTime = timeSec - HIT_ANIM_DURATION_SEC;
      let wLo = 0;
      let wHi = lastIdx;
      let windowStartIdx = lastIdx + 1;
      while (wLo <= wHi) {
        const mid = (wLo + wHi) >>> 1;
        if (hits[mid].movieTimeSec >= windowMinTime) {
          windowStartIdx = mid;
          wHi = mid - 1;
        } else {
          wLo = mid + 1;
        }
      }

      // Keep at most 1 active hit per lane (the latest launched on that lane) so animations stay readable & smooth
      const byLane = new Map<number, WarMovieActiveHit>();
      for (let i = windowStartIdx; i <= lastIdx; i++) {
        const h = hits[i];
        const elapsed = timeSec - h.movieTimeSec;
        if (elapsed >= 0 && elapsed <= HIT_ANIM_DURATION_SEC) {
          const lane = h.index % MAX_CONCURRENT_ACTIVE_HITS;
          byLane.set(lane, {
            event: h,
            progress: clamp(elapsed / HIT_ANIM_DURATION_SEC, 0, 1),
            lane,
          });
        }
      }
      for (const item of byLane.values()) activeHits.push(item);
      activeHits.sort((a, b) => a.event.index - b.event.index);
    } else {
      const laneStep = HIT_ANIM_DURATION_SEC / MAX_CONCURRENT_ACTIVE_HITS;

      const findFirstAtOrAfter = (t: number): number => {
        let a = 0;
        let b = lastIdx;
        let res = lastIdx + 1;
        while (a <= b) {
          const mid = (a + b) >>> 1;
          if (hits[mid].movieTimeSec >= t) {
            res = mid;
            b = mid - 1;
          } else {
            a = mid + 1;
          }
        }
        return res;
      };

      const hitDramaScore = (h: WarMovieHitEvent): number =>
        (h.isWin ? 10 : 1) +
        h.respectGain +
        (h.isRetaliation ? 8 : 0) +
        (h.chain >= 25 && (h.chain % 25 === 0 || h.chain % 100 === 0) ? 12 : 0);

      for (let lane = 0; lane < MAX_CONCURRENT_ACTIVE_HITS; lane++) {
        const phase = lane * laneStep;
        const slotStart =
          Math.floor((timeSec - phase) / HIT_ANIM_DURATION_SEC) * HIT_ANIM_DURATION_SEC + phase;
        const progress = clamp((timeSec - slotStart) / HIT_ANIM_DURATION_SEC, 0, 1);
        if (slotStart < OPENING_CARD_SEC || progress < 0 || progress > 1) continue;

        // Pick the single most notable hit from the already-completed [slotStart - laneStep, slotStart] bucket
        // so the animated hit is 100% locked from progress 0.0 -> 1.0 with zero mid-flight flickering.
        const bucketStart = slotStart - laneStep;
        const startIdx = findFirstAtOrAfter(bucketStart);
        let bestHit: WarMovieHitEvent | null = null;
        let bestScore = -1;
        let volleyCount = 0;
        for (let i = startIdx; i <= lastIdx; i++) {
          const h = hits[i];
          if (h.movieTimeSec > slotStart) break;
          volleyCount++;
          const sc = hitDramaScore(h);
          if (sc > bestScore) {
            bestScore = sc;
            bestHit = h;
          }
        }
        if (bestHit) {
          activeHits.push({
            event: bestHit,
            progress,
            lane,
            volleyCount: volleyCount > 1 ? volleyCount : undefined,
          });
        }
      }
      activeHits.sort((a, b) => a.progress - b.progress);
    }
  }

  // Sample sidewalk outsider ambush & rapid-fire combo state for BOTH factions independently!
  const sampleSidewalkForSide = (
    targetSide: WarMovieSide,
  ): WarMovieSidewalkState | null => {
    const outHits = reel.outsideHits;
    if (outHits.length === 0 || activeCard) return null;

    const SIDEWALK_COMBO_WINDOW_SEC = 1.65;
    const SIDEWALK_EXIT_START_SEC = 1.15;
    const SIDEWALK_LINGER_SEC = 1.85;
    const SIDEWALK_ATTACKER_DUR_SEC = 0.95;

    let oLo = 0;
    let oHi = outHits.length - 1;
    let upperIdx = -1;
    while (oLo <= oHi) {
      const mid = (oLo + oHi) >>> 1;
      if (outHits[mid].movieTimeSec <= timeSec) {
        upperIdx = mid;
        oLo = mid + 1;
      } else {
        oHi = mid - 1;
      }
    }
    if (upperIdx < 0) return null;

    // Walk back within the linger window to find the newest outside hit belonging to `targetSide`
    let lastOutIdx = -1;
    for (let k = upperIdx; k >= 0; k--) {
      if (timeSec - outHits[k].movieTimeSec > SIDEWALK_LINGER_SEC) break;
      if (outHits[k].side === targetSide) {
        lastOutIdx = k;
        break;
      }
    }
    if (lastOutIdx < 0) return null;

    const latestOut = outHits[lastOutIdx];
    const sinceLatest = timeSec - latestOut.movieTimeSec;
    if (sinceLatest < 0 || sinceLatest > SIDEWALK_LINGER_SEC) return null;

    // Count consecutive rapid outside hits on this side (gaps <= SIDEWALK_COMBO_WINDOW_SEC)
    let comboCount = 1;
    let prevTime = latestOut.movieTimeSec;
    const attackers: WarMovieSidewalkAttacker[] = [];
    if (sinceLatest <= SIDEWALK_ATTACKER_DUR_SEC) {
      attackers.push({
        event: latestOut,
        progress: clamp(sinceLatest / SIDEWALK_ATTACKER_DUR_SEC, 0, 1),
        slot: latestOut.index % 4,
      });
    }

    for (let k = lastOutIdx - 1; k >= 0; k--) {
      const ev = outHits[k];
      if (ev.side !== targetSide) continue;
      if (prevTime - ev.movieTimeSec > SIDEWALK_COMBO_WINDOW_SEC) break;
      comboCount++;
      prevTime = ev.movieTimeSec;
      const dt = timeSec - ev.movieTimeSec;
      if (attackers.length < 4 && dt <= SIDEWALK_ATTACKER_DUR_SEC) {
        attackers.push({
          event: ev,
          progress: clamp(dt / SIDEWALK_ATTACKER_DUR_SEC, 0, 1),
          slot: ev.index % 4,
        });
      }
    }
    attackers.reverse();

    const impactFlash = sinceLatest < 0.36 ? 1 - sinceLatest / 0.36 : 0;
    const exitProgress =
      sinceLatest > SIDEWALK_EXIT_START_SEC
        ? clamp(
            (sinceLatest - SIDEWALK_EXIT_START_SEC) /
              (SIDEWALK_LINGER_SEC - SIDEWALK_EXIT_START_SEC),
            0,
            1,
          )
        : 0;

    return {
      side: targetSide,
      comboCount,
      impactFlash,
      exitProgress,
      latestEvent: latestOut,
      attackers,
    };
  };

  const sidewalkOutside = sampleSidewalkForSide('ours');
  const sidewalkOutsideTheirs = sampleSidewalkForSide('theirs');

  const recentStart = Math.max(0, lastIdx - 3);
  const recentHits = lastIdx >= 0 ? hits.slice(recentStart, lastIdx + 1) : [];

  const currentTctTimestamp = lastHit ? lastHit.timestamp : reel.warStart;
  const latestSidewalkEvent =
    sidewalkOutside && sidewalkOutsideTheirs
      ? sidewalkOutside.latestEvent.timestamp >= sidewalkOutsideTheirs.latestEvent.timestamp
        ? sidewalkOutside.latestEvent
        : sidewalkOutsideTheirs.latestEvent
      : sidewalkOutside?.latestEvent ?? sidewalkOutsideTheirs?.latestEvent ?? null;
  const latestOutForChain =
    latestSidewalkEvent &&
    latestSidewalkEvent.chain > 1 &&
    (!lastHit || latestSidewalkEvent.timestamp >= lastHit.timestamp)
      ? latestSidewalkEvent
      : null;
  const latestChain = latestOutForChain
    ? latestOutForChain.chain
    : lastHit && lastHit.chain > 1
      ? lastHit.chain
      : 0;
  const latestChainSide: WarMovieSide | null = latestOutForChain
    ? latestOutForChain.side
    : latestChain > 0 && lastHit
      ? lastHit.side
      : null;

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
    sidewalkOutside,
    sidewalkOutsideTheirs,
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

// ── 24,000-Hit 100v100 Diamond Slugfest Mock Generator ──────────────────────

const MOCK_PREFIXES_OURS = [
  'Corvo', 'Vesper', 'Marlowe', 'Sable', 'Hollis', 'Vance', 'Rowan', 'Dante', 'Kira', 'Milo',
  'Nolan', 'Tessa', 'Gideon', 'Freya', 'Bram', 'Cora', 'Jude', 'Iris', 'Orson', 'Vera',
] as const;

const MOCK_PREFIXES_THEIRS = [
  'Blackthorn', 'Rook', 'Kestrel', 'Vane', 'Marrow', 'Graves', 'Thorne', 'Vex', 'Slate', 'Cinder',
  'Draven', 'Nyx', 'Bane', 'Krag', 'Sloan', 'Riven', 'Frost', 'Talon', 'Cross', 'Wraith',
] as const;

const MOCK_SUFFIXES = ['Prime', 'IX', 'Red', 'Zero', 'Ace'] as const;

function buildMockRoster(
  prefixes: readonly string[],
  startId: number,
  count: number,
): Array<{ id: number; name: string }> {
  const roster: Array<{ id: number; name: string }> = [];
  for (let i = 0; i < count; i++) {
    const base = prefixes[i % prefixes.length];
    const tier = Math.floor(i / prefixes.length);
    const suffix = tier === 0 ? '' : `_${MOCK_SUFFIXES[tier - 1] ?? tier}`;
    roster.push({ id: startId + i, name: `${base}${suffix}` });
  }
  return roster;
}

/**
 * Generates a realistic 24,000-hit, 100-vs-100 Diamond Ranked War slugfest spanning ~48 hours
 * with power-law heavy hitters, waves, quiet overnight lulls, big chains (up to 2,500),
 * broken chains, lead changes, retaliations, and stealth strikes.
 */
export function createDiamond24kMockWarMovieInput(): BuildWarMovieReelInput {
  const TOTAL_HITS = 24_000;
  const ourFactionId = 90001;
  const opposingFactionId = 90002;
  const ourRoster = buildMockRoster(MOCK_PREFIXES_OURS, 100_001, 100);
  const enemyRoster = buildMockRoster(MOCK_PREFIXES_THEIRS, 200_001, 100);

  const baseTs = 1760400000; // 2025-10-14 00:00:00 TCT
  let ts = baseTs;
  let rng = 24_000_100;
  const nextRand = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return rng;
  };
  const pickZipf = (size: number) => {
    const u = (nextRand() % 10_000) / 10_000;
    return Math.min(size - 1, Math.floor(Math.pow(u, 2.0) * size));
  };

  const attacks: RawAttack[] = new Array(TOTAL_HITS);
  let ourChain = 0;
  let theirChain = 0;

  // Burst trackers so realistic Torn players land 2–6 hits in a row
  let burstAttOurs = 0;
  let burstLeftOurs = 0;
  let burstAttTheirs = 0;
  let burstLeftTheirs = 0;

  for (let i = 0; i < TOTAL_HITS; i++) {
    const r = nextRand();

    // Realistic 6-act Diamond war pacing across ~48 hours:
    // - Act 1 (0..4,000): Opponent surges ahead early
    // - Overnight lull at hit 4,000 (1.5 hours)
    // - Act 2 (4,000..9,000): Midnight Press rallies & steals lead (2,500 chain!)
    // - Chain break at hit 9,000
    // - Act 3 (9,000..14,500): Iron Syndicate storms back into the lead
    // - Overnight lull at hit 14,500 (2 hours)
    // - Act 4 (14,500..19,500): Midnight Press counter-wave retakes lead
    // - Act 5 (19,500..24,000): Explosive climax sealing Midnight Press victory
    let dt = 2 + (r % 11);
    if (i === 4_000) {
      dt = 5400; // 1.5h overnight lull
      ourChain = 0;
      theirChain = 0;
    } else if (i === 14_500) {
      dt = 7200; // 2.0h quiet intermission
      ourChain = 0;
      theirChain = 0;
    } else if (i === 9_000) {
      dt = 420; // Dramatic broken chain!
      ourChain = 0;
    } else if (i === 12_200) {
      dt = 380; // Enemy chain breaks!
      theirChain = 0;
    } else if (i === 19_500) {
      dt = 2400; // 40-min calm before final push
      theirChain = 0;
    } else if (r % 900 === 0) {
      dt = 35 + (r % 120);
    }
    ts += dt;

    let ourWinBiasPct = 52;
    if (i < 4_000) ourWinBiasPct = 42;
    else if (i < 9_000) ourWinBiasPct = 61;
    else if (i < 14_500) ourWinBiasPct = 41;
    else if (i < 19_500) ourWinBiasPct = 59;
    else ourWinBiasPct = 56;

    const isOurs = (r % 100) < ourWinBiasPct;

    let attIdx: number;
    if (isOurs) {
      if (burstLeftOurs <= 0) {
        burstAttOurs = pickZipf(100);
        burstLeftOurs = 1 + (nextRand() % 5);
      }
      burstLeftOurs--;
      attIdx = burstAttOurs;
    } else {
      if (burstLeftTheirs <= 0) {
        burstAttTheirs = pickZipf(100);
        burstLeftTheirs = 1 + (nextRand() % 5);
      }
      burstLeftTheirs--;
      attIdx = burstAttTheirs;
    }
    const defIdx = pickZipf(100);

    const att = isOurs ? ourRoster[attIdx] : enemyRoster[attIdx];
    const def = isOurs ? enemyRoster[defIdx] : ourRoster[defIdx];

    const roll = nextRand() % 100;
    let result = 'Hospitalized';
    if (roll < 78) result = 'Hospitalized';
    else if (roll < 86) result = 'Attacked';
    else if (roll < 90) result = 'Mugged';
    else if (roll < 96) result = 'Lost';
    else if (roll < 99) result = 'Assist';
    else result = 'Stalemate';

    const isWin = result === 'Hospitalized' || result === 'Attacked' || result === 'Mugged';
    const isStealth = !isOurs && (nextRand() % 14 === 0);
    const isGroup = isWin && (nextRand() % 12 === 0);
    const isRetaliation = isWin && (nextRand() % 25 === 0);

    let chainVal = 0;
    if (isWin) {
      if (isOurs) {
        ourChain++;
        chainVal = ourChain;
      } else {
        theirChain++;
        chainVal = theirChain;
      }
    }

    const baseRespect = isWin
      ? 3.2 + ((nextRand() % 380) / 100) + (isRetaliation ? 3.5 : 0) + (isGroup ? 0.8 : 0)
      : 0;
    const respectGain = Math.round(baseRespect * 100) / 100;

    attacks[i] = {
      id: 900_001 + i,
      started: ts - 4,
      ended: ts,
      attacker_id: isStealth ? null : att.id,
      attacker_name: isStealth ? null : att.name,
      attacker_faction_id: isStealth ? null : isOurs ? ourFactionId : opposingFactionId,
      defender_id: def.id,
      defender_name: def.name,
      defender_faction_id: isOurs ? opposingFactionId : ourFactionId,
      defender_faction_name: isOurs ? 'The Iron Syndicate' : 'Midnight Press',
      is_ranked_war: true,
      is_interrupted: false,
      is_raid: false,
      mod_war: 2,
      chain: chainVal,
      result,
      respect_gain: respectGain,
      mod_fair_fight: 2.5,
      mod_group: isGroup ? 1.25 : 1,
      mod_retaliation: isRetaliation ? 1.5 : 1,
      mod_overseas: 1,
      mod_chain: 1,
    };
  }

  // Sprinkle realistic outside-hit chain flurries for BOTH sides (including overlapping dual-side
  // sidewalk combos!) while keeping the exact 24,000 Ranked War hits untouched.
  const bystanderNames = [
    'UnluckyTourist', 'SidewalkSam', 'IdleShopper', 'BystanderBob',
    'AlleyCat99', 'LateCommuter', 'InnocentJoes', 'CoffeeWalker',
  ] as const;
  let outId = 980_001;
  const outsideBursts: Array<{ atWarHit: number; side: WarMovieSide; count: number }> = [
    { atWarHit: 400, side: 'ours', count: 1 },
    { atWarHit: 750, side: 'theirs', count: 6 },
    { atWarHit: 1_200, side: 'ours', count: 8 },
    { atWarHit: 1_205, side: 'theirs', count: 9 }, // Simultaneous dual sidewalk combo!
    { atWarHit: 3_100, side: 'ours', count: 14 },
    { atWarHit: 4_800, side: 'theirs', count: 11 },
    { atWarHit: 6_200, side: 'ours', count: 10 },
    { atWarHit: 8_800, side: 'ours', count: 16 },
    { atWarHit: 10_400, side: 'theirs', count: 13 },
    { atWarHit: 11_500, side: 'ours', count: 1 },
    { atWarHit: 15_200, side: 'ours', count: 12 },
    { atWarHit: 15_210, side: 'theirs', count: 12 }, // Simultaneous dual sidewalk combo!
    { atWarHit: 18_600, side: 'ours', count: 15 },
    { atWarHit: 20_100, side: 'theirs', count: 10 },
    { atWarHit: 21_400, side: 'ours', count: 9 },
  ];
  for (const burst of outsideBursts) {
    const anchor = attacks[burst.atWarHit];
    if (!anchor) continue;
    let outTs = anchor.ended ?? anchor.started ?? baseTs;
    const isOursSide = burst.side === 'ours';
    const roster = isOursSide ? ourRoster : enemyRoster;
    for (let k = 0; k < burst.count; k++) {
      outTs += 2;
      const att = roster[(burst.atWarHit + k * 7) % roster.length];
      const defName = bystanderNames[(burst.atWarHit + k) % bystanderNames.length];
      attacks.push({
        id: outId++,
        started: outTs - 3,
        ended: outTs,
        attacker_id: att.id,
        attacker_name: att.name,
        attacker_faction_id: isOursSide ? ourFactionId : opposingFactionId,
        defender_id: 880_000 + k,
        defender_name: defName,
        defender_faction_id: 99999,
        defender_faction_name: 'Unrelated Citizens',
        is_ranked_war: false,
        is_interrupted: false,
        is_raid: false,
        mod_war: 1,
        chain: (anchor.chain ?? 0) + k + 1,
        result: 'Attacked',
        respect_gain: 2.4,
        mod_fair_fight: 2.0,
        mod_group: 1,
        mod_retaliation: 1,
        mod_overseas: 1,
        mod_chain: 1,
      });
    }
  }

  return {
    attacks,
    ourFactionId,
    ourFactionName: 'Midnight Press',
    opposingFactionId,
    opposingFactionName: 'The Iron Syndicate',
    warId: 99420,
    warStart: baseTs,
    warEnd: ts,
    warTarget: 50_000,
    warResult: 'victory',
    isLive: false,
    seed: 99420,
  };
}
