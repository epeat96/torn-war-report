import type { PayoutFinancialBreakdown } from '../../lib/payout-calculation';
import type { ReportFactionIdentity } from '../../lib/report-faction';

export interface MemberAttackMetrics {
  attackerId: number;
  member: string;
  rank: string;
  total: number;
  totalValid: number;
  totalInvalid: number;
  inside: number;
  warWins?: number;
  verifiedAssists?: number;
  unverifiedAssists?: number;
  warLosses?: number;
  lostWarAttacks?: number;
  lostWarScore?: number;
  validOutside: number;
  invalidOutside: number;
  outsideLosses?: number;
  outsideNonChainWins?: number;
  outsideAssists?: number;
  warRespect?: number;
  chainBonusRespect?: number;
  outsideRespect?: number;
  totalRespect?: number;
  hospitalizations?: number;
  defensiveHosps: number;
  defensiveRevives: number;
  offensiveRevives: number;
  outsideRevives?: number;
  failedRevives?: number;
  validScore: number;
  deviationPct: number;
  losses: number;
  avgFairFight?: number;
  avgFairFightLosses?: number;
  retaliationHits?: number;
  groupAttacks?: number;
  overseasAttacks?: number;
  chainBonusHits?: number;
  mugs?: number;
  stalemates?: number;
  armoryXanaxUsed?: number;
  armoryXanaxPulled?: number;
  armoryXanaxTotal?: number;
  attacksPerXanax?: number | null;
}

export interface MemberReviveMetrics {
  reviverId: number;
  member: string;
  total: number;
  successful: number;
  failed: number;
  offensive: number;
  defensive: number;
  outside?: number;
  avgChancePct: number;
}

export interface ReportMeta {
  ourFactionId: number;
  ourFactionName?: string;
  opposingFactionName: string;
  factionMeanValidScore: number;
  totalDefensiveHosps: number;
  totalDefensiveRevives: number;
  totalOffensiveRevives: number;
  totalOutsideRevives?: number;
}

export interface ReportData {
  snapshotToken?: string;
  snapshotId?: string;
  warResult?: "unknown" | "victory" | "defeat";
  report?: ReportFactionIdentity & {
    trust?: 'server-generated' | 'legacy-unverified';
    id: string;
    name: string;
    revision: number;
    created_at: number | null;
    updated_at: number | null;
    archived_at: number | null;
  };
  provenance?: {
    version: number;
    from: number;
    to: number;
    factionId: number;
    factionName?: string;
    warId: string | number | null;
    outcome: "unknown" | "victory" | "defeat";
    trust?: string;
    coverage?: unknown;
  };

  meta: ReportMeta;
  attacks: {
    total: number;
    totalValid: number;
    totalInvalid: number;
    inside: number;
    validOutside: number;
    invalidOutside: number;
    outsideLosses?: number;
    warRespect?: number;
    chainBonusRespect?: number;
    outsideRespect?: number;
    totalRespect?: number;
    uniqueAttackers: number;
    members: MemberAttackMetrics[];
    raw?: any[];
  };
  revives: {
    total: number;
    successful: number;
    failed: number;
    uniqueRevivers: number;
    members: MemberReviveMetrics[];
    raw?: any[];
  };
  payout?: PayoutPlan;
}

export interface PayoutRow {
  receivesBonus?: boolean;
  bonusCash?: number;
  calculatedBaseCash?: number;
  baseAmountCash?: number;
  baseAmountOverrideCash?: number;
  memberId: number;
  member: string;
  weight: number;
  amount: number;
  enabled: boolean;
  paid: boolean;
  paidBy?: string;
  paidById?: number;
  paidAt?: string;
  paymentRevision?: number;
  paymentHistory?: PayoutPaymentEvent[];
}

export interface PayoutPlan {
  financial?: PayoutFinancialBreakdown;
  budget: number;
  distribution: PayoutRow[];
  remainder?: number;
  acceptedBy?: string;
  acceptedById?: number;
  acceptedAt?: string;
}

export interface PayoutPaymentEvent {
  action: "confirm" | "correct";
  actorId: number;
  actor: string;
  at: string;
  reason?: string;
}
