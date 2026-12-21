import { isCashInteger, PayoutCalculationError } from './payout-financial-input';

export interface PayoutRosterMember {
  attackerId: number;
  member: string;
  validScore: number;
}

export interface FinancialRecipientInput {
  memberId: number;
  /** Non-negative activity weight (e.g. war score, or 1 for equal splits). */
  weight: number;
  enabled: boolean;
  receivesBonus: boolean;
  bonusCash: number;
  /** Explicit leader adjustment to the calculated base pay, before bonus. */
  baseAmountOverrideCash?: number;
}

export interface FinancialRecipient extends FinancialRecipientInput {
  member: string;
  calculatedBaseCash: number;
  baseAmountCash: number;
  amount: number;
}

export interface PayoutAllocation {
  distribution: FinancialRecipient[];
  totalBonusCash: number;
  totalBaseCash: number;
  totalDistributedCash: number;
  totalWeight: string;
  /** Whole cents per unit weight, rounded down, for display only; allocation never uses this. */
  perUnitCash: string | null;
  remainderCash: number;
  roundingRemainderCash: number;
}

const invalid = (message: string): never => { throw new PayoutCalculationError(message); };
const cash = (value: unknown, label: string): number =>
  isCashInteger(value) ? value : invalid(`Enter a whole-dollar amount of 0 or more for ${label}.`);
const MAX_CASH = BigInt(Number.MAX_SAFE_INTEGER);
const safeCash = (value: bigint, label: string): number =>
  value >= 0n && value <= MAX_CASH ? Number(value) : invalid(`The amount for ${label} is too large.`);

// Convert the canonical decimal spelling of a finite weight into integer
// units. This also handles tiny exponent forms without cash float arithmetic.
function weightDecimal(value: number): { units: bigint; places: number } {
  const [coefficient, exponent = '0'] = value.toString().split('e');
  const [whole, fraction = ''] = coefficient.split('.');
  const places = fraction.length - Number(exponent);
  const units = BigInt(whole + fraction);
  return places < 0 ? { units: units * 10n ** BigInt(-places), places: 0 } : { units, places };
}

function decimalText(units: bigint, places: number): string {
  if (places === 0) return units.toString();
  const padded = units.toString().padStart(places + 1, '0');
  return `${padded.slice(0, -places)}.${padded.slice(-places)}`.replace(/\.?0+$/, '');
}

function validateRecipients(roster: PayoutRosterMember[], recipients: FinancialRecipientInput[]) {
  if (!Array.isArray(roster) || !Array.isArray(recipients)) {
    invalid('Could not read the member list. Reload the report.');
  }
  const known = new Map<number, PayoutRosterMember>();
  for (const member of roster) {
    if (!member || !isCashInteger(member.attackerId) || known.has(member.attackerId) || typeof member.member !== 'string') {
      invalid('The member list has an error. Reload the report.');
    }
    known.set(member.attackerId, member);
  }
  const seen = new Set<number>();
  let bonusSum = 0n;
  const validated = recipients.map(row => {
    if (!row || !isCashInteger(row.memberId) || !known.has(row.memberId) || seen.has(row.memberId)) {
      invalid('Choose each member from this report only once.');
    }
    seen.add(row.memberId);
    if (typeof row.enabled !== 'boolean' || typeof row.receivesBonus !== 'boolean') {
      invalid('Choose whether this member gets a payout or bonus.');
    }
    if (typeof row.weight !== 'number' || !Number.isFinite(row.weight) || row.weight < 0) {
      invalid('Weight must be a number of 0 or more.');
    }
    cash(row.bonusCash, 'Member bonus');
    if (!row.receivesBonus && row.bonusCash !== 0) {
      invalid('Turn on Add bonus before entering a bonus.');
    }
    if (
      !row.enabled &&
      (row.receivesBonus || row.bonusCash !== 0 || (row.baseAmountOverrideCash !== undefined && row.baseAmountOverrideCash !== 0))
    ) {
      invalid('A member left out of payouts cannot get pay or a bonus.');
    }
    if (row.baseAmountOverrideCash !== undefined) cash(row.baseAmountOverrideCash, 'Base pay');
    bonusSum += BigInt(row.bonusCash);
    return {
      memberId: row.memberId,
      member: known.get(row.memberId)!.member,
      weight: row.weight,
      enabled: row.enabled,
      receivesBonus: row.receivesBonus,
      bonusCash: row.bonusCash,
      ...(row.baseAmountOverrideCash !== undefined ? { baseAmountOverrideCash: row.baseAmountOverrideCash } : {}),
      decimal: weightDecimal(row.enabled ? row.weight : 0),
    };
  });
  return { validated, totalBonusCash: safeCash(bonusSum, 'Total bonuses') };
}

/** Allocate an already-reserved member payout pool by score/equal weights; bonuses are added, never deducted here. */
export function allocateMemberPool(
  memberPoolCash: number,
  roster: PayoutRosterMember[],
  recipients: FinancialRecipientInput[],
): PayoutAllocation {
  cash(memberPoolCash, 'Member payout pool');
  const { validated, totalBonusCash } = validateRecipients(roster, recipients);
  const bonusSum = BigInt(totalBonusCash);
  const places = Math.max(0, ...validated.map(row => row.decimal.places));
  const weights = validated.map(row => row.decimal.units * 10n ** BigInt(places - row.decimal.places));
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0n);
  let totalBase = 0n;
  let calculatedTotal = 0n;
  const distribution = validated.map(({ decimal: _decimal, ...row }, index) => {
    const calculated = totalWeight > 0n ? BigInt(memberPoolCash) * weights[index] / totalWeight : 0n;
    const base = row.enabled ? BigInt(row.baseAmountOverrideCash ?? Number(calculated)) : 0n;
    totalBase += base;
    calculatedTotal += calculated;
    return {
      ...row,
      calculatedBaseCash: Number(calculated),
      baseAmountCash: Number(base),
      amount: safeCash(base + BigInt(row.bonusCash), 'Member total'),
    };
  });
  if (totalBase > BigInt(memberPoolCash)) {
    invalid('Member pay is higher than the cash available for payouts. Lower the amounts or choose Reset amounts.');
  }
  const perUnitCents = totalWeight > 0n ? BigInt(memberPoolCash) * 10n ** BigInt(places) * 100n / totalWeight : null;
  return {
    distribution,
    totalBonusCash,
    totalBaseCash: Number(totalBase),
    totalDistributedCash: safeCash(totalBase + bonusSum, 'Total distribution'),
    totalWeight: totalWeight === 0n ? '0' : decimalText(totalWeight, places),
    perUnitCash: perUnitCents === null ? null : `${perUnitCents / 100n}.${(perUnitCents % 100n).toString().padStart(2, '0')}`,
    remainderCash: memberPoolCash - Number(totalBase),
    roundingRemainderCash: totalWeight > 0n ? memberPoolCash - Number(calculatedTotal) : 0,
  };
}

export type PreferredFactionBase = 'gross' | 'after-expenses';

export interface PayoutFinancialInput {
  version: 1;
  grossCash: number;
  expensesCash: number;
  factionBasisPoints: number;
}

export interface PayoutFinancialBreakdown extends PayoutFinancialInput, PayoutAllocation {
  semantics: 'expenses-faction-bonuses-pool';
  preferredFactionBase: PreferredFactionBase;
  factionBaseUsed: PreferredFactionBase;
  afterExpensesCash: number;
  factionBaseCash: number;
  factionCutCash: number;
  budgetCash: number;
  memberPoolCash: number;
}

const basisPoints = (value: unknown, label: string): number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 10000
    ? value
    : invalid(`The ${label} cut must be from 0% to 100%.`);
const cutCash = (base: number, bps: number): number => Number(BigInt(base) * BigInt(bps) / 10000n);

/** Calculate ordered single-faction whole-dollar payouts (Gross - Expenses = Net, minus optional faction cut & bonuses). */
export function calculateFinancialPayout(
  factionId: number,
  roster: PayoutRosterMember[],
  input: PayoutFinancialInput,
  recipients: FinancialRecipientInput[],
  preferredFactionBase: PreferredFactionBase = 'after-expenses',
): PayoutFinancialBreakdown {
  if (!input || input.version !== 1) invalid('These payouts could not be read. Reload the report.');
  if (!isCashInteger(factionId) || factionId === 0) invalid('Choose a war report first.');
  if (!['gross', 'after-expenses'].includes(preferredFactionBase)) {
    invalid('The faction cut base could not be checked. Reload the report.');
  }
  const grossCash = cash(input.grossCash, 'Gross cache-sale cash');
  const expensesCash = cash(input.expensesCash, 'Expenses');
  const factionBasisPoints = basisPoints(input.factionBasisPoints, 'Faction');
  if (expensesCash > grossCash) invalid('War costs are higher than cache sales.');
  const { totalBonusCash } = validateRecipients(roster, recipients);
  const afterExpensesCash = grossCash - expensesCash;
  let factionBaseUsed: PreferredFactionBase = preferredFactionBase;
  let factionBaseCash = preferredFactionBase === 'gross' ? grossCash : afterExpensesCash;
  let factionCutCash = cutCash(factionBaseCash, factionBasisPoints);
  // BigInt comparison avoids imprecise sums near MAX_SAFE_INTEGER.
  if (
    preferredFactionBase === 'gross' &&
    BigInt(afterExpensesCash) - BigInt(factionCutCash) - BigInt(totalBonusCash) <= 0n
  ) {
    factionBaseUsed = 'after-expenses';
    factionBaseCash = afterExpensesCash;
    factionCutCash = cutCash(factionBaseCash, factionBasisPoints);
  }
  const pool = BigInt(afterExpensesCash) - BigInt(factionCutCash) - BigInt(totalBonusCash);
  if (pool <= 0n) invalid('Not enough money is left to pay members. Lower the costs, cuts, or bonuses.');
  const memberPoolCash = safeCash(pool, 'Member payout pool');
  const allocation = allocateMemberPool(memberPoolCash, roster, recipients);
  const budgetCash = afterExpensesCash - factionCutCash;
  return {
    version: 1,
    semantics: 'expenses-faction-bonuses-pool',
    preferredFactionBase,
    grossCash,
    expensesCash,
    factionBasisPoints,
    afterExpensesCash,
    factionBaseUsed,
    factionBaseCash,
    factionCutCash,
    budgetCash,
    memberPoolCash,
    ...allocation,
  };
}
