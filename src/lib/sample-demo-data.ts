import type { PayoutPlan, ReportData } from '../components/war/types';
import { normalizeArmoryData, type ArmorySnapshot } from './armory';
import { normalizeArmoryItemKey, type ArmoryLedgerAction, type ArmoryLedgerEvent } from './armory-news-parser';
import {
  buildOutsideHitFilter,
  createDefaultOutsideHitSelection,
} from './chain-selection';
import type { ArmoryLedgerMeta } from './local-db';
import { calculateFinancialPayout } from './payout-calculation';
import type { SnapshotPayoutState } from './report-snapshot';
import type { FactionChainSummary } from './torn-client';
import {
  attachArmoryXanaxToMembers,
  buildWarArmoryXanaxAudit,
  type WarArmoryXanaxAudit,
} from './war-armory-audit';
import { DEFAULT_SCORING_CONFIG } from './warConfig';
import { buildWarMetrics, type RawAttack, type RawRevive } from './warMetrics';

// ── Public Types ────────────────────────────────────────────────────────────

export type ArmorySyncMeta = ArmoryLedgerMeta;

export interface SampleRawWarDataset {
  attacks: RawAttack[];
  revives: RawRevive[];
  ourFactionId: number;
  ourFactionName: string;
  opposingFactionId: number;
  opposingFactionName: string;
  memberRoles: Map<number, string>;
  memberNames: Map<number, string>;
  warId: number;
  from: number;
  to: number;
  isLive: boolean;
  warResult: 'victory';
}

export interface SampleWarReportData {
  report: ReportData;
  rawDataset: SampleRawWarDataset;
  chains: FactionChainSummary[];
  payoutState: SnapshotPayoutState;
  armoryEvents: ArmoryLedgerEvent[];
  armoryXanaxAudit: WarArmoryXanaxAudit;
  warTarget: number;
}

export interface SampleArmoryDemoData {
  snapshot: ArmorySnapshot;
  ledgerEvents: ArmoryLedgerEvent[];
  ledgerMeta: ArmorySyncMeta;
}

// ── Shared Fictional Faction Constants ──────────────────────────────────────

export const SAMPLE_OUR_FACTION_ID = 94210;
export const SAMPLE_OUR_FACTION_NAME = 'Inkwell Syndicate';
export const SAMPLE_OPPONENT_FACTION_ID = 94877;
export const SAMPLE_OPPONENT_FACTION_NAME = 'Brass Monocle';
export const SAMPLE_WAR_ID = 74219;
export const SAMPLE_WAR_TARGET = 1600;

// Deterministic 28-hour war window: 2026-12-19 14:00:00 TCT -> 2026-12-20 18:00:00 TCT
export const SAMPLE_WAR_START = 1797688800;
export const SAMPLE_WAR_END = 1797789600;
export const SAMPLE_SNAPSHOT_FETCHED_AT = '2026-12-20T18:15:00.000Z';

interface SampleMemberProfile {
  id: number;
  name: string;
  rank: string;
  warWins: number;
  verifiedAssists: number;
  unverifiedAssists: number;
  warLosses: number;
  chainOutsideWins: number;
  nonChainOutsideWins: number;
  outsideLosses: number;
  retaliationHits: number;
  overseasHits: number;
  mugs: number;
  stalemates: number;
  defensiveHosps: number;
  enemyHitsTaken: number;
  avgFairFight: number;
  xanaxUsed: number;
  xanaxPulled: number;
  vaultMoney: number;
  vaultPoints: number;
}

const SAMPLE_ROSTER: readonly SampleMemberProfile[] = [
  {
    id: 291001,
    name: 'Vesper',
    rank: 'Leader',
    warWins: 32,
    verifiedAssists: 5,
    unverifiedAssists: 1,
    warLosses: 2,
    chainOutsideWins: 6,
    nonChainOutsideWins: 0,
    outsideLosses: 0,
    retaliationHits: 4,
    overseasHits: 3,
    mugs: 2,
    stalemates: 0,
    defensiveHosps: 1,
    enemyHitsTaken: 8,
    avgFairFight: 2.94,
    xanaxUsed: 4,
    xanaxPulled: 0,
    vaultMoney: 145_000_000,
    vaultPoints: 420,
  },
  {
    id: 291002,
    name: 'Kestrel',
    rank: 'Co-Leader',
    warWins: 28,
    verifiedAssists: 6,
    unverifiedAssists: 1,
    warLosses: 2,
    chainOutsideWins: 5,
    nonChainOutsideWins: 0,
    outsideLosses: 0,
    retaliationHits: 3,
    overseasHits: 4,
    mugs: 1,
    stalemates: 0,
    defensiveHosps: 1,
    enemyHitsTaken: 9,
    avgFairFight: 2.86,
    xanaxUsed: 4,
    xanaxPulled: 0,
    vaultMoney: 98_500_000,
    vaultPoints: 310,
  },
  {
    id: 291003,
    name: 'Marrow',
    rank: 'Warlord',
    warWins: 25,
    verifiedAssists: 4,
    unverifiedAssists: 0,
    warLosses: 1,
    chainOutsideWins: 4,
    nonChainOutsideWins: 0,
    outsideLosses: 0,
    retaliationHits: 5,
    overseasHits: 2,
    mugs: 0,
    stalemates: 0,
    defensiveHosps: 0,
    enemyHitsTaken: 6,
    avgFairFight: 2.98,
    xanaxUsed: 3,
    xanaxPulled: 0,
    vaultMoney: 64_200_000,
    vaultPoints: 185,
  },
  {
    id: 291004,
    name: 'Calico',
    rank: 'Enforcer',
    warWins: 22,
    verifiedAssists: 5,
    unverifiedAssists: 1,
    warLosses: 2,
    chainOutsideWins: 4,
    nonChainOutsideWins: 0,
    outsideLosses: 0,
    retaliationHits: 2,
    overseasHits: 2,
    mugs: 1,
    stalemates: 1,
    defensiveHosps: 1,
    enemyHitsTaken: 7,
    avgFairFight: 2.75,
    xanaxUsed: 3,
    xanaxPulled: 0,
    vaultMoney: 42_000_000,
    vaultPoints: 140,
  },
  {
    id: 291005,
    name: 'Rook',
    rank: 'Enforcer',
    warWins: 20,
    verifiedAssists: 4,
    unverifiedAssists: 0,
    warLosses: 3,
    chainOutsideWins: 4,
    nonChainOutsideWins: 0,
    outsideLosses: 0,
    retaliationHits: 2,
    overseasHits: 1,
    mugs: 2,
    stalemates: 0,
    defensiveHosps: 0,
    enemyHitsTaken: 10,
    avgFairFight: 2.68,
    xanaxUsed: 3,
    xanaxPulled: 0,
    vaultMoney: 31_750_000,
    vaultPoints: 95,
  },
  {
    id: 291006,
    name: 'Sable',
    rank: 'Striker',
    warWins: 18,
    verifiedAssists: 3,
    unverifiedAssists: 1,
    warLosses: 2,
    chainOutsideWins: 3,
    nonChainOutsideWins: 0,
    outsideLosses: 0,
    retaliationHits: 1,
    overseasHits: 1,
    mugs: 1,
    stalemates: 0,
    defensiveHosps: 0,
    enemyHitsTaken: 6,
    avgFairFight: 2.54,
    xanaxUsed: 2,
    xanaxPulled: 1,
    vaultMoney: 19_400_000,
    vaultPoints: 60,
  },
  {
    id: 291007,
    name: 'Tamsin',
    rank: 'Striker',
    warWins: 15,
    verifiedAssists: 3,
    unverifiedAssists: 0,
    warLosses: 3,
    chainOutsideWins: 3,
    nonChainOutsideWins: 0,
    outsideLosses: 0,
    retaliationHits: 1,
    overseasHits: 0,
    mugs: 0,
    stalemates: 1,
    defensiveHosps: 1,
    enemyHitsTaken: 11,
    avgFairFight: 2.42,
    xanaxUsed: 2,
    xanaxPulled: 0,
    vaultMoney: 14_800_000,
    vaultPoints: 40,
  },
  {
    id: 291008,
    name: 'Bramwell',
    rank: 'Medic',
    warWins: 10,
    verifiedAssists: 2,
    unverifiedAssists: 0,
    warLosses: 1,
    chainOutsideWins: 2,
    nonChainOutsideWins: 0,
    outsideLosses: 0,
    retaliationHits: 0,
    overseasHits: 0,
    mugs: 0,
    stalemates: 0,
    defensiveHosps: 1,
    enemyHitsTaken: 5,
    avgFairFight: 2.25,
    xanaxUsed: 2,
    xanaxPulled: 0,
    vaultMoney: 27_600_000,
    vaultPoints: 115,
  },
  {
    id: 291009,
    name: 'Nyx',
    rank: 'Medic',
    warWins: 8,
    verifiedAssists: 2,
    unverifiedAssists: 0,
    warLosses: 1,
    chainOutsideWins: 2,
    nonChainOutsideWins: 0,
    outsideLosses: 0,
    retaliationHits: 0,
    overseasHits: 0,
    mugs: 0,
    stalemates: 0,
    defensiveHosps: 0,
    enemyHitsTaken: 4,
    avgFairFight: 2.18,
    xanaxUsed: 1,
    xanaxPulled: 0,
    vaultMoney: 21_300_000,
    vaultPoints: 80,
  },
  {
    id: 291010,
    name: 'Gideon',
    rank: 'Striker',
    warWins: 12,
    verifiedAssists: 2,
    unverifiedAssists: 1,
    warLosses: 2,
    chainOutsideWins: 2,
    nonChainOutsideWins: 0,
    outsideLosses: 0,
    retaliationHits: 1,
    overseasHits: 1,
    mugs: 3,
    stalemates: 1,
    defensiveHosps: 0,
    enemyHitsTaken: 6,
    avgFairFight: 2.35,
    xanaxUsed: 2,
    xanaxPulled: 0,
    vaultMoney: 11_900_000,
    vaultPoints: 25,
  },
  {
    id: 291011,
    name: 'Opal',
    rank: 'Member',
    warWins: 9,
    verifiedAssists: 1,
    unverifiedAssists: 0,
    warLosses: 1,
    chainOutsideWins: 5,
    nonChainOutsideWins: 0,
    outsideLosses: 0,
    retaliationHits: 0,
    overseasHits: 0,
    mugs: 0,
    stalemates: 0,
    defensiveHosps: 0,
    enemyHitsTaken: 4,
    avgFairFight: 2.15,
    xanaxUsed: 2,
    xanaxPulled: 0,
    vaultMoney: 8_250_000,
    vaultPoints: 15,
  },
  {
    // Non-chain outside hitter + low output per armory Xanax (flagged below-expected)
    id: 291012,
    name: 'Dante',
    rank: 'Member',
    warWins: 4,
    verifiedAssists: 0,
    unverifiedAssists: 1,
    warLosses: 1,
    chainOutsideWins: 0,
    nonChainOutsideWins: 7,
    outsideLosses: 1,
    retaliationHits: 0,
    overseasHits: 0,
    mugs: 1,
    stalemates: 0,
    defensiveHosps: 0,
    enemyHitsTaken: 5,
    avgFairFight: 1.72,
    xanaxUsed: 1,
    xanaxPulled: 2,
    vaultMoney: -2_450_000,
    vaultPoints: 0,
  },
  {
    // Non-chain outside hitter + below-expected Xanax efficiency
    id: 291013,
    name: 'Fletcher',
    rank: 'Member',
    warWins: 2,
    verifiedAssists: 0,
    unverifiedAssists: 0,
    warLosses: 1,
    chainOutsideWins: 0,
    nonChainOutsideWins: 5,
    outsideLosses: 2,
    retaliationHits: 0,
    overseasHits: 0,
    mugs: 0,
    stalemates: 0,
    defensiveHosps: 0,
    enemyHitsTaken: 4,
    avgFairFight: 1.48,
    xanaxUsed: 1,
    xanaxPulled: 1,
    vaultMoney: 4_100_000,
    vaultPoints: 10,
  },
  {
    // Zero-hit slacker who still pulled armory Xanax (flagged below-expected!)
    id: 291014,
    name: 'Harlow',
    rank: 'Recruit',
    warWins: 0,
    verifiedAssists: 0,
    unverifiedAssists: 0,
    warLosses: 0,
    chainOutsideWins: 0,
    nonChainOutsideWins: 0,
    outsideLosses: 0,
    retaliationHits: 0,
    overseasHits: 0,
    mugs: 0,
    stalemates: 0,
    defensiveHosps: 0,
    enemyHitsTaken: 2,
    avgFairFight: 0,
    xanaxUsed: 0,
    xanaxPulled: 2,
    vaultMoney: -1_660_000,
    vaultPoints: 0,
  },
  {
    // Zero-hit slacker, no Xanax taken
    id: 291015,
    name: 'Perrin',
    rank: 'Recruit',
    warWins: 0,
    verifiedAssists: 0,
    unverifiedAssists: 0,
    warLosses: 0,
    chainOutsideWins: 0,
    nonChainOutsideWins: 0,
    outsideLosses: 0,
    retaliationHits: 0,
    overseasHits: 0,
    mugs: 0,
    stalemates: 0,
    defensiveHosps: 0,
    enemyHitsTaken: 1,
    avgFairFight: 0,
    xanaxUsed: 0,
    xanaxPulled: 0,
    vaultMoney: 1_500_000,
    vaultPoints: 0,
  },
  {
    // Zero-hit slacker, no Xanax taken
    id: 291016,
    name: 'Wren',
    rank: 'Member',
    warWins: 0,
    verifiedAssists: 0,
    unverifiedAssists: 0,
    warLosses: 0,
    chainOutsideWins: 0,
    nonChainOutsideWins: 0,
    outsideLosses: 0,
    retaliationHits: 0,
    overseasHits: 0,
    mugs: 0,
    stalemates: 0,
    defensiveHosps: 0,
    enemyHitsTaken: 1,
    avgFairFight: 0,
    xanaxUsed: 0,
    xanaxPulled: 0,
    vaultMoney: 3_200_000,
    vaultPoints: 5,
  },
];

const SAMPLE_ENEMIES: readonly { id: number; name: string }[] = [
  { id: 391001, name: 'Alder' },
  { id: 391002, name: 'Bramble' },
  { id: 391003, name: 'Corbin' },
  { id: 391004, name: 'Dahlia' },
  { id: 391005, name: 'Eamon' },
  { id: 391006, name: 'Fenwick' },
  { id: 391007, name: 'Greta' },
  { id: 391008, name: 'Hollis' },
  { id: 391009, name: 'Ivor' },
  { id: 391010, name: 'Juno' },
  { id: 391011, name: 'Kip' },
  { id: 391012, name: 'Larkin' },
];

const SAMPLE_OUTSIDERS: readonly { id: number; name: string; factionId: number; factionName: string }[] = [
  { id: 491001, name: 'BystanderOne', factionId: 51001, factionName: 'Dockside Runners' },
  { id: 491002, name: 'BystanderTwo', factionId: 51002, factionName: 'Clocktower Guild' },
  { id: 491003, name: 'BystanderThree', factionId: 51003, factionName: 'Quiet Cobblers' },
  { id: 491004, name: 'BystanderFour', factionId: 51004, factionName: 'Midtown Brokers' },
];

function buildSampleChains(): FactionChainSummary[] {
  // Two completed chains cleanly inside the 28-hour war window
  return [
    {
      id: 88101,
      chain: 100,
      respect: 428.5,
      start: SAMPLE_WAR_START + 7_200, // +2h
      end: SAMPLE_WAR_START + 25_200, // +7h
    },
    {
      id: 88102,
      chain: 50,
      respect: 212.4,
      start: SAMPLE_WAR_START + 54_000, // +15h
      end: SAMPLE_WAR_START + 68_400, // +19h
    },
  ];
}

function buildSampleAttacks(chains: readonly FactionChainSummary[]): RawAttack[] {
  const attacks: RawAttack[] = [];
  let nextAttackId = 980_000_001;
  const warDuration = SAMPLE_WAR_END - SAMPLE_WAR_START;

  const chain1 = chains[0];
  const chain2 = chains[1];

  // Track chain step numbers inside each completed chain so both legacy and chain-picker modes align cleanly.
  let chain1Step = 1;
  let chain2Step = 1;

  // 1. Generate outgoing war wins, verified assists, unverified assists, war losses,
  //    chain-window outside hits, non-chain outside hits, outside losses, and defensive hosps.
  for (let mIdx = 0; mIdx < SAMPLE_ROSTER.length; mIdx++) {
    const member = SAMPLE_ROSTER[mIdx];

    // War wins spread across the war (with a strong surge in the back half so the War Movie has drama)
    for (let i = 0; i < member.warWins; i++) {
      const enemy = SAMPLE_ENEMIES[(mIdx * 5 + i) % SAMPLE_ENEMIES.length];
      // Place early hits in chain 1, middle hits in chain 2, and remaining across the war
      let started: number;
      let chainVal = 0;
      let modChain = 1.0;

      if (i === 0 && mIdx < 10) {
        // Inside chain 1 (ensuring chain 1 includes bonus hit #10!)
        started = chain1.start + 120 + chain1Step * 155;
        chainVal = chain1Step++;
        modChain = chainVal === 10 ? 2.0 : 1.15;
      } else if (i === 1 && mIdx < 10) {
        // Inside chain 2 (ensuring chain 2 also includes bonus hit #10!)
        started = chain2.start + 120 + chain2Step * 140;
        chainVal = chain2Step++;
        modChain = chainVal === 10 ? 2.0 : 1.1;
      } else {
        // Spread across the rest of the war with an active opening and decisive late push
        const frac = (i + 0.5) / Math.max(1, member.warWins);
        const skewed = frac < 0.35 ? frac * 0.65 : 0.45 + (frac - 0.35) * 0.82;
        started = Math.floor(SAMPLE_WAR_START + 600 + skewed * (warDuration - 1_800) + ((mIdx * 37) % 240));
        chainVal = ((i + mIdx) % 7) + 1;
        modChain = 1.05;
      }

      const isRetal = i < member.retaliationHits;
      const isOverseas = !isRetal && i < member.retaliationHits + member.overseasHits;
      const isMug = i >= member.warWins - member.mugs;
      const isGroupHost = i < member.verifiedAssists; // Pair each verified assist with a teammate's winning group hit
      const ffJitter = ((i % 5) - 2) * 0.08;
      const fairFight = Math.max(1.0, Math.min(3.0, Math.round((member.avgFairFight + ffJitter) * 100) / 100));
      const baseRespect = chainVal === 10 ? 10.0 : 2.1 * fairFight * (isRetal ? 1.5 : 1.0) * (isOverseas ? 1.25 : 1.0);
      const respectGain = Math.round(baseRespect * 100) / 100;

      const result = isMug ? 'Mugged' : i % 3 === 0 ? 'Attacked' : 'Hospitalized';

      attacks.push({
        id: nextAttackId++,
        started,
        ended: started + 8,
        attacker_id: member.id,
        attacker_name: member.name,
        attacker_faction_id: SAMPLE_OUR_FACTION_ID,
        defender_id: enemy.id,
        defender_name: enemy.name,
        defender_faction_id: SAMPLE_OPPONENT_FACTION_ID,
        defender_faction_name: SAMPLE_OPPONENT_FACTION_NAME,
        is_ranked_war: true,
        is_interrupted: false,
        is_raid: false,
        mod_war: 2,
        chain: chainVal,
        result,
        respect_gain: respectGain,
        mod_fair_fight: fairFight,
        mod_group: isGroupHost ? 1.25 : 1.0,
        mod_retaliation: isRetal ? 1.5 : 1.0,
        mod_overseas: isOverseas ? 1.25 : 1.0,
        mod_chain: modChain,
      });

      // Pair a verified assist from the next teammate in the roster on the same defender within 3 seconds
      if (isGroupHost) {
        const helper = SAMPLE_ROSTER[(mIdx + 1) % 11];
        attacks.push({
          id: nextAttackId++,
          started: started + 2,
          ended: started + 5,
          attacker_id: helper.id,
          attacker_name: helper.name,
          attacker_faction_id: SAMPLE_OUR_FACTION_ID,
          defender_id: enemy.id,
          defender_name: enemy.name,
          defender_faction_id: SAMPLE_OPPONENT_FACTION_ID,
          defender_faction_name: SAMPLE_OPPONENT_FACTION_NAME,
          is_ranked_war: true,
          is_interrupted: false,
          is_raid: false,
          mod_war: 2,
          chain: 0,
          result: 'Assist',
          respect_gain: 0,
          mod_fair_fight: 1.0,
          mod_group: 1.25,
          mod_retaliation: 1.0,
          mod_overseas: 1.0,
          mod_chain: 1.0,
        });
      }
    }

    // Unverified assists (no matching teammate winning group hit within 10s)
    for (let i = 0; i < member.unverifiedAssists; i++) {
      const enemy = SAMPLE_ENEMIES[(mIdx + i + 3) % SAMPLE_ENEMIES.length];
      const started = SAMPLE_WAR_START + 31_000 + mIdx * 410 + i * 95;
      attacks.push({
        id: nextAttackId++,
        started,
        ended: started + 6,
        attacker_id: member.id,
        attacker_name: member.name,
        attacker_faction_id: SAMPLE_OUR_FACTION_ID,
        defender_id: enemy.id,
        defender_name: enemy.name,
        defender_faction_id: SAMPLE_OPPONENT_FACTION_ID,
        defender_faction_name: SAMPLE_OPPONENT_FACTION_NAME,
        is_ranked_war: true,
        is_interrupted: false,
        is_raid: false,
        mod_war: 2,
        chain: 0,
        result: 'Assist',
        respect_gain: 0,
        mod_fair_fight: 1.0,
        mod_group: 1.0,
        mod_retaliation: 1.0,
        mod_overseas: 1.0,
        mod_chain: 1.0,
      });
    }

    // Outgoing war losses (Lost / Stalemate)
    for (let i = 0; i < member.warLosses; i++) {
      const enemy = SAMPLE_ENEMIES[(mIdx + i + 5) % SAMPLE_ENEMIES.length];
      const started = SAMPLE_WAR_START + 26_500 + mIdx * 520 + i * 1_100;
      const isStalemate = i < member.stalemates;
      attacks.push({
        id: nextAttackId++,
        started,
        ended: started + 12,
        attacker_id: member.id,
        attacker_name: member.name,
        attacker_faction_id: SAMPLE_OUR_FACTION_ID,
        defender_id: enemy.id,
        defender_name: enemy.name,
        defender_faction_id: SAMPLE_OPPONENT_FACTION_ID,
        defender_faction_name: SAMPLE_OPPONENT_FACTION_NAME,
        is_ranked_war: true,
        is_interrupted: false,
        is_raid: false,
        mod_war: 2,
        chain: 0,
        result: isStalemate ? 'Stalemate' : 'Lost',
        respect_gain: 0,
        mod_fair_fight: 2.1,
        mod_group: 1.0,
        mod_retaliation: 1.0,
        mod_overseas: 1.0,
        mod_chain: 1.0,
      });
    }

    // Valid chain outside hits (inside completed chain 1 or chain 2 windows!)
    for (let i = 0; i < member.chainOutsideWins; i++) {
      const outsider = SAMPLE_OUTSIDERS[(mIdx + i) % SAMPLE_OUTSIDERS.length];
      const useChain1 = i % 2 === 0;
      const chainObj = useChain1 ? chain1 : chain2;
      const step = useChain1 ? chain1Step++ : chain2Step++;
      const started = chainObj.start + 3_000 + step * 180;
      attacks.push({
        id: nextAttackId++,
        started,
        ended: started + 7,
        attacker_id: member.id,
        attacker_name: member.name,
        attacker_faction_id: SAMPLE_OUR_FACTION_ID,
        defender_id: outsider.id,
        defender_name: outsider.name,
        defender_faction_id: outsider.factionId,
        defender_faction_name: outsider.factionName,
        is_ranked_war: false,
        is_interrupted: false,
        is_raid: false,
        mod_war: 1,
        chain: step,
        result: 'Attacked',
        respect_gain: 2.35,
        mod_fair_fight: 2.2,
        mod_group: 1.0,
        mod_retaliation: 1.0,
        mod_overseas: 1.0,
        mod_chain: 1.15,
      });
    }

    // Non-chain outside hits (outside BOTH completed chain windows, chain: 0 -> invalid_outside)
    for (let i = 0; i < member.nonChainOutsideWins; i++) {
      const outsider = SAMPLE_OUTSIDERS[(mIdx + i + 1) % SAMPLE_OUTSIDERS.length];
      const started = SAMPLE_WAR_START + 36_000 + mIdx * 280 + i * 420; // Between +10h and +13h (outside chains)
      attacks.push({
        id: nextAttackId++,
        started,
        ended: started + 6,
        attacker_id: member.id,
        attacker_name: member.name,
        attacker_faction_id: SAMPLE_OUR_FACTION_ID,
        defender_id: outsider.id,
        defender_name: outsider.name,
        defender_faction_id: outsider.factionId,
        defender_faction_name: outsider.factionName,
        is_ranked_war: false,
        is_interrupted: false,
        is_raid: false,
        mod_war: 1,
        chain: 0,
        result: 'Mugged',
        respect_gain: 1.45,
        mod_fair_fight: 1.4,
        mod_group: 1.0,
        mod_retaliation: 1.0,
        mod_overseas: 1.0,
        mod_chain: 1.0,
      });
    }

    // Outside losses
    for (let i = 0; i < member.outsideLosses; i++) {
      const outsider = SAMPLE_OUTSIDERS[(mIdx + i + 2) % SAMPLE_OUTSIDERS.length];
      const started = SAMPLE_WAR_START + 42_000 + mIdx * 200 + i * 310;
      attacks.push({
        id: nextAttackId++,
        started,
        ended: started + 9,
        attacker_id: member.id,
        attacker_name: member.name,
        attacker_faction_id: SAMPLE_OUR_FACTION_ID,
        defender_id: outsider.id,
        defender_name: outsider.name,
        defender_faction_id: outsider.factionId,
        defender_faction_name: outsider.factionName,
        is_ranked_war: false,
        is_interrupted: false,
        is_raid: false,
        mod_war: 1,
        chain: 0,
        result: 'Lost',
        respect_gain: 0,
        mod_fair_fight: 1.2,
        mod_group: 1.0,
        mod_retaliation: 1.0,
        mod_overseas: 1.0,
        mod_chain: 1.0,
      });
    }

    // Defensive friendly hospitalizations (our member hosp-ing a teammate to deny enemy war hits)
    for (let i = 0; i < member.defensiveHosps; i++) {
      const teammate = SAMPLE_ROSTER[(mIdx + 3) % SAMPLE_ROSTER.length];
      const started = SAMPLE_WAR_START + 46_000 + mIdx * 350 + i * 240;
      attacks.push({
        id: nextAttackId++,
        started,
        ended: started + 5,
        attacker_id: member.id,
        attacker_name: member.name,
        attacker_faction_id: SAMPLE_OUR_FACTION_ID,
        defender_id: teammate.id,
        defender_name: teammate.name,
        defender_faction_id: SAMPLE_OUR_FACTION_ID,
        defender_faction_name: SAMPLE_OUR_FACTION_NAME,
        is_ranked_war: false,
        is_interrupted: false,
        is_raid: false,
        mod_war: 1,
        chain: 0,
        result: 'Hospitalized',
        respect_gain: 0,
        mod_fair_fight: 1.0,
        mod_group: 1.0,
        mod_retaliation: 1.0,
        mod_overseas: 1.0,
        mod_chain: 1.0,
      });
    }

    // Incoming enemy ranked war hits against our member (for Losses + War Movie tug-of-war drama)
    for (let i = 0; i < member.enemyHitsTaken; i++) {
      const enemy = SAMPLE_ENEMIES[(mIdx * 3 + i) % SAMPLE_ENEMIES.length];
      // Cluster enemy counter-surge in the middle of the war (+6h to +16h) so the movie shows a real lead swing!
      const frac = (i + 0.5) / Math.max(1, member.enemyHitsTaken);
      const started = Math.floor(
        SAMPLE_WAR_START + 12_000 + frac * (warDuration * 0.68) + ((mIdx * 53) % 300),
      );
      attacks.push({
        id: nextAttackId++,
        started,
        ended: started + 8,
        attacker_id: enemy.id,
        attacker_name: enemy.name,
        attacker_faction_id: SAMPLE_OPPONENT_FACTION_ID,
        defender_id: member.id,
        defender_name: member.name,
        defender_faction_id: SAMPLE_OUR_FACTION_ID,
        defender_faction_name: SAMPLE_OUR_FACTION_NAME,
        is_ranked_war: true,
        is_interrupted: false,
        is_raid: false,
        mod_war: 2,
        chain: ((i + mIdx) % 8) + 1,
        result: i % 2 === 0 ? 'Hospitalized' : 'Attacked',
        respect_gain: 4.1,
        mod_fair_fight: 2.55,
        mod_group: 1.0,
        mod_retaliation: i % 5 === 0 ? 1.5 : 1.0,
        mod_overseas: 1.0,
        mod_chain: 1.1,
      });
    }
  }

  attacks.sort((a, b) => (a.started ?? 0) - (b.started ?? 0) || a.id - b.id);
  return attacks;
}

function buildSampleRevives(): RawRevive[] {
  const revives: RawRevive[] = [];
  let nextId = 870_000_001;

  const pushRevive = (
    reviver: SampleMemberProfile,
    targetId: number,
    targetName: string,
    targetFactionId: number,
    targetFactionName: string,
    offsetSec: number,
    result: 'success' | 'failure',
    chance: number,
  ) => {
    revives.push({
      id: nextId++,
      timestamp: SAMPLE_WAR_START + offsetSec,
      reviver_id: reviver.id,
      reviver_name: reviver.name,
      reviver_faction_id: SAMPLE_OUR_FACTION_ID,
      target_id: targetId,
      target_name: targetName,
      target_faction_id: targetFactionId,
      target_faction_name: targetFactionName,
      success_chance: chance,
      result,
    });
  };

  const bramwell = SAMPLE_ROSTER[7]; // Primary medic
  const nyx = SAMPLE_ROSTER[8]; // Secondary medic
  const vesper = SAMPLE_ROSTER[0];
  const calico = SAMPLE_ROSTER[3];

  // Bramwell: 6 friendly (5 success, 1 fail), 3 enemy (3 success)
  for (let i = 0; i < 6; i++) {
    const ally = SAMPLE_ROSTER[i];
    pushRevive(
      bramwell,
      ally.id,
      ally.name,
      SAMPLE_OUR_FACTION_ID,
      SAMPLE_OUR_FACTION_NAME,
      14_400 + i * 6_200,
      i === 4 ? 'failure' : 'success',
      i === 4 ? 62 : 91,
    );
  }
  for (let i = 0; i < 3; i++) {
    const enemy = SAMPLE_ENEMIES[i];
    pushRevive(
      bramwell,
      enemy.id,
      enemy.name,
      SAMPLE_OPPONENT_FACTION_ID,
      SAMPLE_OPPONENT_FACTION_NAME,
      32_000 + i * 7_500,
      'success',
      84,
    );
  }

  // Nyx: 5 friendly (4 success, 1 fail), 2 enemy (2 success), 1 outside
  for (let i = 0; i < 5; i++) {
    const ally = SAMPLE_ROSTER[i + 2];
    pushRevive(
      nyx,
      ally.id,
      ally.name,
      SAMPLE_OUR_FACTION_ID,
      SAMPLE_OUR_FACTION_NAME,
      18_000 + i * 7_100,
      i === 3 ? 'failure' : 'success',
      i === 3 ? 58 : 88,
    );
  }
  for (let i = 0; i < 2; i++) {
    const enemy = SAMPLE_ENEMIES[i + 4];
    pushRevive(
      nyx,
      enemy.id,
      enemy.name,
      SAMPLE_OPPONENT_FACTION_ID,
      SAMPLE_OPPONENT_FACTION_NAME,
      44_000 + i * 6_400,
      'success',
      79,
    );
  }
  pushRevive(
    nyx,
    SAMPLE_OUTSIDERS[0].id,
    SAMPLE_OUTSIDERS[0].name,
    SAMPLE_OUTSIDERS[0].factionId,
    SAMPLE_OUTSIDERS[0].factionName,
    51_000,
    'success',
    95,
  );

  // Vesper & Calico: 2 friendly revives each
  pushRevive(vesper, SAMPLE_ROSTER[1].id, SAMPLE_ROSTER[1].name, SAMPLE_OUR_FACTION_ID, SAMPLE_OUR_FACTION_NAME, 22_000, 'success', 82);
  pushRevive(vesper, SAMPLE_ROSTER[4].id, SAMPLE_ROSTER[4].name, SAMPLE_OUR_FACTION_ID, SAMPLE_OUR_FACTION_NAME, 61_000, 'success', 86);
  pushRevive(calico, SAMPLE_ROSTER[5].id, SAMPLE_ROSTER[5].name, SAMPLE_OUR_FACTION_ID, SAMPLE_OUR_FACTION_NAME, 38_000, 'success', 80);
  pushRevive(calico, SAMPLE_ROSTER[6].id, SAMPLE_ROSTER[6].name, SAMPLE_OUR_FACTION_ID, SAMPLE_OUR_FACTION_NAME, 69_000, 'success', 83);

  revives.sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0) || a.id - b.id);
  return revives;
}

function makeLedgerEvent(params: {
  id: string;
  timestamp: number;
  action: Exclude<ArmoryLedgerAction, 'other'>;
  actor: { id: number; name: string };
  target?: { id: number; name: string } | null;
  itemName: string;
  quantity: number;
  rawText: string;
}): ArmoryLedgerEvent {
  const attributed =
    (params.action === 'given' || params.action === 'loaned') && params.target
      ? params.target
      : params.actor;

  return {
    id: params.id,
    timestamp: params.timestamp,
    action: params.action,
    actorId: params.actor.id,
    actorName: params.actor.name,
    targetId: params.target?.id ?? null,
    targetName: params.target?.name ?? null,
    attributedMemberId: attributed.id,
    attributedMemberName: attributed.name,
    itemName: params.itemName,
    itemKey: normalizeArmoryItemKey(params.itemName),
    quantity: params.quantity,
    rawText: params.rawText,
  };
}

function buildSampleArmoryLedgerEvents(): ArmoryLedgerEvent[] {
  const events: ArmoryLedgerEvent[] = [];
  let seq = 1;
  const nextId = () => `sample-armory-${String(seq++).padStart(4, '0')}`;

  const vesper = SAMPLE_ROSTER[0];
  const kestrel = SAMPLE_ROSTER[1];
  const marrow = SAMPLE_ROSTER[2];
  const calico = SAMPLE_ROSTER[3];
  const rook = SAMPLE_ROSTER[4];
  const sable = SAMPLE_ROSTER[5];
  const tamsin = SAMPLE_ROSTER[6];
  const bramwell = SAMPLE_ROSTER[7];
  const gideon = SAMPLE_ROSTER[9];

  // Restock deposits ~4 days before the war
  const restockBase = SAMPLE_WAR_START - 4 * 86_400;
  events.push(
    makeLedgerEvent({
      id: nextId(),
      timestamp: restockBase,
      action: 'deposited',
      actor: vesper,
      itemName: 'Xanax',
      quantity: 200,
      rawText: `${vesper.name} deposited 200x Xanax into the faction's armory.`,
    }),
    makeLedgerEvent({
      id: nextId(),
      timestamp: restockBase + 1_800,
      action: 'deposited',
      actor: kestrel,
      itemName: 'First Aid Kit',
      quantity: 100,
      rawText: `${kestrel.name} deposited 100x First Aid Kit into the faction's armory.`,
    }),
    makeLedgerEvent({
      id: nextId(),
      timestamp: restockBase + 2_400,
      action: 'deposited',
      actor: kestrel,
      itemName: 'Morphine',
      quantity: 60,
      rawText: `${kestrel.name} deposited 60x Morphine into the faction's armory.`,
    }),
    makeLedgerEvent({
      id: nextId(),
      timestamp: restockBase + 3_000,
      action: 'deposited',
      actor: bramwell,
      itemName: 'Blood Bag : O+',
      quantity: 30,
      rawText: `${bramwell.name} deposited 30x Blood Bag : O+ into the faction's armory.`,
    }),
    makeLedgerEvent({
      id: nextId(),
      timestamp: restockBase + 3_600,
      action: 'deposited',
      actor: vesper,
      itemName: 'Flash Grenade',
      quantity: 50,
      rawText: `${vesper.name} deposited 50x Flash Grenade into the faction's armory.`,
    }),
    makeLedgerEvent({
      id: nextId(),
      timestamp: restockBase + 4_200,
      action: 'deposited',
      actor: marrow,
      itemName: 'Can of Taurine Elite',
      quantity: 25,
      rawText: `${marrow.name} deposited 25x Can of Taurine Elite into the faction's armory.`,
    }),
    makeLedgerEvent({
      id: nextId(),
      timestamp: restockBase + 5_000,
      action: 'deposited',
      actor: vesper,
      itemName: 'Armalite M-15A4',
      quantity: 2,
      rawText: `${vesper.name} deposited 2x Armalite M-15A4 into the faction's armory.`,
    }),
    makeLedgerEvent({
      id: nextId(),
      timestamp: restockBase + 5_400,
      action: 'deposited',
      actor: vesper,
      itemName: 'Assault Helmet',
      quantity: 2,
      rawText: `${vesper.name} deposited 2x Assault Helmet into the faction's armory.`,
    }),
  );

  // Xanax usage & pulls during the 48h pre-war stacking window and during the war
  // Matches SAMPLE_ROSTER xanaxUsed / xanaxPulled so the War Xanax Audit and Armory History align!
  let xanOffset = -36 * 3_600;
  for (const member of SAMPLE_ROSTER) {
    for (let u = 0; u < member.xanaxUsed; u++) {
      const ts = SAMPLE_WAR_START + xanOffset + u * 28_800;
      events.push(
        makeLedgerEvent({
          id: nextId(),
          timestamp: ts,
          action: 'used',
          actor: member,
          itemName: 'Xanax',
          quantity: 1,
          rawText: `${member.name} used one of the faction's Xanax.`,
        }),
      );
    }
    if (member.xanaxPulled > 0) {
      const ts = SAMPLE_WAR_START - 12 * 3_600 + (member.id % 100) * 600;
      const isGiven = member.id === 291013; // Fletcher was given Xanax by leadership
      events.push(
        makeLedgerEvent({
          id: nextId(),
          timestamp: ts,
          action: isGiven ? 'given' : 'retrieved',
          actor: isGiven ? vesper : member,
          target: isGiven ? member : null,
          itemName: 'Xanax',
          quantity: member.xanaxPulled,
          rawText: isGiven
            ? `${vesper.name} gave ${member.xanaxPulled}x Xanax from the faction's armory to ${member.name}.`
            : `${member.name} retrieved ${member.xanaxPulled}x Xanax from the faction's armory.`,
        }),
      );
    }
    xanOffset += 1_200;
  }

  // Medical usage during the war (First Aid Kits, Morphine, Blood Bag : O+)
  const medConsumers = [vesper, kestrel, marrow, calico, rook, sable, tamsin, bramwell, gideon];
  for (let i = 0; i < medConsumers.length; i++) {
    const member = medConsumers[i];
    events.push(
      makeLedgerEvent({
        id: nextId(),
        timestamp: SAMPLE_WAR_START + 8_400 + i * 4_500,
        action: 'used',
        actor: member,
        itemName: 'First Aid Kit',
        quantity: 4,
        rawText: `${member.name} used 4x First Aid Kit from the faction's armory.`,
      }),
      makeLedgerEvent({
        id: nextId(),
        timestamp: SAMPLE_WAR_START + 22_000 + i * 4_200,
        action: 'used',
        actor: member,
        itemName: 'Morphine',
        quantity: i < 5 ? 3 : 2,
        rawText: `${member.name} used ${i < 5 ? 3 : 2}x Morphine from the faction's armory.`,
      }),
    );
  }
  events.push(
    makeLedgerEvent({
      id: nextId(),
      timestamp: SAMPLE_WAR_START + 30_000,
      action: 'used',
      actor: vesper,
      itemName: 'Blood Bag : O+',
      quantity: 6,
      rawText: `${vesper.name} used 6x Blood Bag : O+ from the faction's armory.`,
    }),
    makeLedgerEvent({
      id: nextId(),
      timestamp: SAMPLE_WAR_START + 41_000,
      action: 'used',
      actor: kestrel,
      itemName: 'Blood Bag : O+',
      quantity: 5,
      rawText: `${kestrel.name} used 5x Blood Bag : O+ from the faction's armory.`,
    }),
    makeLedgerEvent({
      id: nextId(),
      timestamp: SAMPLE_WAR_START + 52_000,
      action: 'used',
      actor: rook,
      itemName: 'Blood Bag : O+',
      quantity: 3,
      rawText: `${rook.name} used 3x Blood Bag : O+ from the faction's armory.`,
    }),
  );

  // Boosters used/retrieved during the war
  events.push(
    makeLedgerEvent({
      id: nextId(),
      timestamp: SAMPLE_WAR_START + 19_000,
      action: 'used',
      actor: vesper,
      itemName: 'Can of Taurine Elite',
      quantity: 5,
      rawText: `${vesper.name} used 5x Can of Taurine Elite from the faction's armory.`,
    }),
    makeLedgerEvent({
      id: nextId(),
      timestamp: SAMPLE_WAR_START + 24_500,
      action: 'used',
      actor: kestrel,
      itemName: 'Can of Taurine Elite',
      quantity: 5,
      rawText: `${kestrel.name} used 5x Can of Taurine Elite from the faction's armory.`,
    }),
    makeLedgerEvent({
      id: nextId(),
      timestamp: SAMPLE_WAR_START + 29_000,
      action: 'retrieved',
      actor: marrow,
      itemName: 'Can of Taurine Elite',
      quantity: 5,
      rawText: `${marrow.name} retrieved 5x Can of Taurine Elite from the faction's armory.`,
    }),
  );

  // Weapons & Armor loans + returns (matching current snapshot loans cleanly)
  const armaliteBorrowers = [vesper, kestrel, marrow, calico, rook, sable];
  for (let i = 0; i < armaliteBorrowers.length; i++) {
    const member = armaliteBorrowers[i];
    events.push(
      makeLedgerEvent({
        id: nextId(),
        timestamp: SAMPLE_WAR_START - 6 * 3_600 + i * 900,
        action: 'loaned',
        actor: vesper,
        target: member,
        itemName: 'Armalite M-15A4',
        quantity: 1,
        rawText: `${vesper.name} loaned 1x Armalite M-15A4 to ${member.name} from the faction's armory.`,
      }),
    );
  }
  // 2 returned after the war -> 4 still loaned in snapshot
  for (const member of [rook, sable]) {
    events.push(
      makeLedgerEvent({
        id: nextId(),
        timestamp: SAMPLE_WAR_END - 1_200,
        action: 'returned',
        actor: member,
        itemName: 'Armalite M-15A4',
        quantity: 1,
        rawText: `${member.name} returned 1x Armalite M-15A4 to the faction's armory.`,
      }),
    );
  }

  // Assault Helmet: 5 loaned, 2 returned -> 3 still loaned
  for (let i = 0; i < 5; i++) {
    const member = [vesper, kestrel, marrow, calico, rook][i];
    events.push(
      makeLedgerEvent({
        id: nextId(),
        timestamp: SAMPLE_WAR_START - 5 * 3_600 + i * 700,
        action: 'loaned',
        actor: kestrel,
        target: member,
        itemName: 'Assault Helmet',
        quantity: 1,
        rawText: `${kestrel.name} loaned 1x Assault Helmet to ${member.name} from the faction's armory.`,
      }),
    );
  }
  for (const member of [calico, rook]) {
    events.push(
      makeLedgerEvent({
        id: nextId(),
        timestamp: SAMPLE_WAR_END - 900,
        action: 'returned',
        actor: member,
        itemName: 'Assault Helmet',
        quantity: 1,
        rawText: `${member.name} returned 1x Assault Helmet to the faction's armory.`,
      }),
    );
  }

  // Vanguard Body: 4 loaned, 1 returned -> 3 still loaned
  for (let i = 0; i < 4; i++) {
    const member = [calico, rook, sable, tamsin][i];
    events.push(
      makeLedgerEvent({
        id: nextId(),
        timestamp: SAMPLE_WAR_START - 4 * 3_600 + i * 700,
        action: 'loaned',
        actor: vesper,
        target: member,
        itemName: 'Vanguard Body',
        quantity: 1,
        rawText: `${vesper.name} loaned 1x Vanguard Body to ${member.name} from the faction's armory.`,
      }),
    );
  }
  events.push(
    makeLedgerEvent({
      id: nextId(),
      timestamp: SAMPLE_WAR_END - 600,
      action: 'returned',
      actor: tamsin,
      itemName: 'Vanguard Body',
      quantity: 1,
      rawText: `${tamsin.name} returned 1x Vanguard Body to the faction's armory.`,
    }),
  );

  // Temporary item: Flash Grenades — 24 loaned, 4 returned, 8 still loaned in snapshot => 12 combat-consumed!
  const flashBorrowers = [vesper, kestrel, marrow, calico, rook, sable, tamsin, gideon];
  for (let i = 0; i < flashBorrowers.length; i++) {
    const member = flashBorrowers[i];
    events.push(
      makeLedgerEvent({
        id: nextId(),
        timestamp: SAMPLE_WAR_START - 2 * 3_600 + i * 500,
        action: 'loaned',
        actor: vesper,
        target: member,
        itemName: 'Flash Grenade',
        quantity: 3,
        rawText: `${vesper.name} loaned 3x Flash Grenade to ${member.name} from the faction's armory.`,
      }),
    );
  }
  for (const member of [tamsin, gideon]) {
    events.push(
      makeLedgerEvent({
        id: nextId(),
        timestamp: SAMPLE_WAR_END - 400,
        action: 'returned',
        actor: member,
        itemName: 'Flash Grenade',
        quantity: 2,
        rawText: `${member.name} returned 2x Flash Grenade to the faction's armory.`,
      }),
    );
  }

  events.sort((a, b) => a.timestamp - b.timestamp || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return events;
}

// ── Public Sample Builders ──────────────────────────────────────────────────

export function createSampleWarReportData(): SampleWarReportData {
  const chains = buildSampleChains();
  const attacks = buildSampleAttacks(chains);
  const revives = buildSampleRevives();

  const memberRoles = new Map<number, string>();
  const memberNames = new Map<number, string>();
  for (const member of SAMPLE_ROSTER) {
    memberRoles.set(member.id, member.rank);
    memberNames.set(member.id, member.name);
  }

  const rawDataset: SampleRawWarDataset = {
    attacks,
    revives,
    ourFactionId: SAMPLE_OUR_FACTION_ID,
    ourFactionName: SAMPLE_OUR_FACTION_NAME,
    opposingFactionId: SAMPLE_OPPONENT_FACTION_ID,
    opposingFactionName: SAMPLE_OPPONENT_FACTION_NAME,
    memberRoles,
    memberNames,
    warId: SAMPLE_WAR_ID,
    from: SAMPLE_WAR_START,
    to: SAMPLE_WAR_END,
    isLive: false,
    warResult: 'victory',
  };

  const outsideHitFilter = buildOutsideHitFilter(
    createDefaultOutsideHitSelection(),
    chains,
    { start: SAMPLE_WAR_START, end: SAMPLE_WAR_END },
  );

  const metrics = buildWarMetrics(
    attacks,
    revives,
    SAMPLE_OUR_FACTION_ID,
    memberRoles,
    memberNames,
    {
      opposingFactionId: SAMPLE_OPPONENT_FACTION_ID,
      opposingFactionName: SAMPLE_OPPONENT_FACTION_NAME,
      ourFactionName: SAMPLE_OUR_FACTION_NAME,
      scoringConfig: DEFAULT_SCORING_CONFIG,
      outsideHitFilter,
    },
  );

  const armoryEvents = buildSampleArmoryLedgerEvents();
  const armoryXanaxAudit = buildWarArmoryXanaxAudit(armoryEvents, metrics.attacks.members, {
    warStart: SAMPLE_WAR_START,
    warEnd: SAMPLE_WAR_END,
    lookbackHours: 72,
  });

  const membersWithXanax = attachArmoryXanaxToMembers(metrics.attacks.members, armoryXanaxAudit);

  // Realistic Ranked War cache reward pool: $1,250,000,000 gross, $85,000,000 expenses, 10% faction cut
  const grossCash = 1_250_000_000;
  const expensesCash = 85_000_000;
  const factionPercent = 10;
  const payoutRoster = membersWithXanax.map(m => ({
    attackerId: m.attackerId,
    member: m.member,
    validScore: m.validScore,
  }));
  const recipients = payoutRoster.map(m => ({
    memberId: m.attackerId,
    weight: m.validScore,
    enabled: m.validScore > 0,
    receivesBonus: false,
    bonusCash: 0,
  }));

  const financial = calculateFinancialPayout(
    SAMPLE_OUR_FACTION_ID,
    payoutRoster,
    {
      version: 1,
      grossCash,
      expensesCash,
      factionBasisPoints: factionPercent * 100,
    },
    recipients,
    'after-expenses',
  );

  const payoutPlan: PayoutPlan = {
    financial,
    budget: financial.budgetCash,
    remainder: financial.remainderCash,
    distribution: financial.distribution.map(row => ({
      memberId: row.memberId,
      member: row.member,
      weight: row.weight,
      amount: row.amount,
      calculatedBaseCash: row.calculatedBaseCash,
      baseAmountCash: row.baseAmountCash,
      receivesBonus: row.receivesBonus,
      bonusCash: row.bonusCash,
      enabled: row.enabled,
      paid: false,
    })),
  };

  const enabledByMemberId: Record<string, boolean> = {};
  for (const m of membersWithXanax) {
    enabledByMemberId[String(m.attackerId)] = m.validScore > 0;
  }

  const payoutState: SnapshotPayoutState = {
    factionId: SAMPLE_OUR_FACTION_ID,
    warId: SAMPLE_WAR_ID,
    financial: {
      gross: String(grossCash),
      expenses: String(expensesCash),
      factionPercent: String(factionPercent),
      preferredFactionBase: 'after-expenses',
    },
    overrides: {},
    bonuses: {},
    enabledByMemberId,
    paidByMemberId: {},
    updatedAt: SAMPLE_WAR_END * 1000,
  };

  const report: ReportData = {
    ...metrics,
    warResult: 'victory',
    provenance: {
      version: 1,
      from: SAMPLE_WAR_START,
      to: SAMPLE_WAR_END,
      factionId: SAMPLE_OUR_FACTION_ID,
      factionName: SAMPLE_OUR_FACTION_NAME,
      warId: SAMPLE_WAR_ID,
      outcome: 'victory',
    },
    attacks: {
      ...metrics.attacks,
      members: membersWithXanax,
    },
    payout: payoutPlan,
  };

  return {
    report,
    rawDataset,
    chains,
    payoutState,
    armoryEvents,
    armoryXanaxAudit,
    warTarget: SAMPLE_WAR_TARGET,
  };
}

export function createSampleArmoryDemo(): SampleArmoryDemoData {
  const memberNames = new Map<number, string>();
  for (const member of SAMPLE_ROSTER) {
    memberNames.set(member.id, member.name);
  }

  const snapshot = normalizeArmoryData({
    armoryPayload: {
      weapons: [
        {
          ID: 399,
          name: 'Armalite M-15A4',
          type: 'Primary',
          quantity: 6,
          available: 2,
          loaned: 4,
          loaned_to: '291001,291002,291003,291004',
        },
        {
          ID: 247,
          name: 'Macana',
          type: 'Melee',
          quantity: 5,
          available: 3,
          loaned: 2,
          loaned_to: '291005,291006',
        },
        {
          ID: 243,
          name: 'Jackhammer',
          type: 'Primary',
          quantity: 2,
          available: 1,
          loaned: 1,
          loaned_to: '291007',
        },
      ],
      armor: [
        {
          ID: 649,
          name: 'Assault Helmet',
          type: 'Defensive',
          quantity: 6,
          available: 3,
          loaned: 3,
          loaned_to: '291001,291002,291003',
        },
        {
          ID: 650,
          name: 'Vanguard Body',
          type: 'Defensive',
          quantity: 5,
          available: 2,
          loaned: 3,
          loaned_to: '291004,291005,291006',
        },
        {
          ID: 651,
          name: 'Delta Pants',
          type: 'Defensive',
          quantity: 4,
          available: 2,
          loaned: 2,
          loaned_to: '291007,291010',
        },
      ],
      drugs: [
        { ID: 206, name: 'Xanax', type: 'Drug', quantity: 240, available: 240, loaned: 0 },
        { ID: 205, name: 'Vicodin', type: 'Drug', quantity: 120, available: 120, loaned: 0 },
      ],
      boosters: [
        { ID: 533, name: 'Can of Taurine Elite', type: 'Energy Drink', quantity: 45, available: 45, loaned: 0 },
        { ID: 367, name: 'Feathery Hotel Coupon', type: 'Booster', quantity: 6, available: 6, loaned: 0 },
      ],
      medical: [
        { ID: 67, name: 'First Aid Kit', type: 'Medical', quantity: 180, available: 180, loaned: 0 },
        { ID: 66, name: 'Morphine', type: 'Medical', quantity: 95, available: 95, loaned: 0 },
        { ID: 732, name: 'Blood Bag : O+', type: 'Medical', quantity: 60, available: 60, loaned: 0 },
      ],
      temporary: [
        {
          ID: 222,
          name: 'Flash Grenade',
          type: 'Temporary',
          quantity: 48,
          available: 40,
          loaned: 8,
          loaned_to: '291001,291002,291003,291004,291005,291006,291007,291010',
        },
        {
          ID: 226,
          name: 'Smoke Grenade',
          type: 'Temporary',
          quantity: 32,
          available: 28,
          loaned: 4,
          loaned_to: '291001,291002,291003,291004',
        },
      ],
      caches: [
        { ID: 1118, name: 'Medium Arms Cache', type: 'Supply Pack', quantity: 2, available: 2, loaned: 0 },
        { ID: 1122, name: 'Armor Cache', type: 'Supply Pack', quantity: 1, available: 1, loaned: 0 },
      ],
      cesium: [
        { ID: 817, name: 'Cesium-137', type: 'Special', quantity: 2, available: 2, loaned: 0 },
      ],
    },
    balancePayload: {
      balance: {
        faction: {
          money: 1_840_000_000,
          points: 4_250,
        },
        members: SAMPLE_ROSTER.map(m => ({
          id: m.id,
          username: m.name,
          money: m.vaultMoney,
          points: m.vaultPoints,
        })),
      },
    },
    marketValues: new Map<number, number>([
      [399, 24_500_000],
      [247, 13_200_000],
      [243, 18_000_000],
      [649, 15_500_000],
      [650, 29_000_000],
      [651, 14_000_000],
      [206, 835_000],
      [205, 5_500],
      [533, 3_650_000],
      [367, 13_900_000],
      [67, 23_500],
      [66, 39_000],
      [732, 22_000],
      [222, 16_500],
      [226, 26_000],
      [1118, 225_000_000],
      [1122, 195_000_000],
      [817, 450_000_000],
    ]),
    memberNames,
    factionId: SAMPLE_OUR_FACTION_ID,
    factionName: SAMPLE_OUR_FACTION_NAME,
    fetchedAt: SAMPLE_SNAPSHOT_FETCHED_AT,
  });

  const ledgerEvents = buildSampleArmoryLedgerEvents();
  const oldestSyncedTs = ledgerEvents.length > 0 ? ledgerEvents[0].timestamp : null;
  const newestSyncedTs =
    ledgerEvents.length > 0 ? ledgerEvents[ledgerEvents.length - 1].timestamp : null;

  const ledgerMeta: ArmorySyncMeta = {
    factionId: SAMPLE_OUR_FACTION_ID,
    oldestSyncedTs,
    newestSyncedTs,
    fullHistoryComplete: true,
    coveredRanges:
      oldestSyncedTs !== null && newestSyncedTs !== null
        ? [{ from: oldestSyncedTs, to: newestSyncedTs }]
        : [],
    totalEvents: ledgerEvents.length,
    updatedAt: Date.parse(SAMPLE_SNAPSHOT_FETCHED_AT),
  };

  return {
    snapshot,
    ledgerEvents,
    ledgerMeta,
  };
}
