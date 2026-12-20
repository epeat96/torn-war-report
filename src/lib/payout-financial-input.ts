/** Strict boundary parsing: never strip signs, fractions, or exponent notation. */
export class PayoutCalculationError extends Error {}

export const isCashInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export function parseCashInput(input: string): number {
  if (/^\d+$/.test(input) && !Number.isSafeInteger(Number(input))) {
    throw new PayoutCalculationError('This amount is too large. Use fewer dollars.');
  }
  if (!/^\d+$/.test(input) || !isCashInteger(Number(input))) {
    throw new PayoutCalculationError('Enter a whole-dollar amount of 0 or more.');
  }
  return Number(input);
}

export function parsePercentInput(input: string): number {
  if (!/^\d+(?:\.\d{1,2})?$/.test(input)) {
    throw new PayoutCalculationError('Enter a percent from 0 to 100, with up to two digits after the decimal point.');
  }
  const [whole, decimals = ''] = input.split('.');
  const basisPoints = Number(whole) * 100 + Number(decimals.padEnd(2, '0'));
  if (!Number.isSafeInteger(basisPoints) || basisPoints < 0 || basisPoints > 10000) {
    throw new PayoutCalculationError('Enter a percent from 0 to 100.');
  }
  return basisPoints;
}

/** Extract canonical inputs for a finalized local payout plan snapshot. */
export function financialAcceptanceInput(calculation: import('./payout-calculation').PayoutFinancialBreakdown) {
  const {
    version,
    grossCash,
    expensesCash,
    customCutBasisPoints,
    customCutLabel,
    factionBasisPoints,
    preferredFactionBase,
  } = calculation;
  return {
    financial: {
      version,
      grossCash,
      expensesCash,
      customCutBasisPoints,
      customCutLabel,
      factionBasisPoints,
      preferredFactionBase,
    },
    budget: calculation.budgetCash,
    remainder: calculation.remainderCash,
    distribution: calculation.distribution.map(({ memberId, shares, enabled, receivesBonus, bonusCash, baseAmountOverrideCash }) => ({
      memberId, shares, enabled, receivesBonus, bonusCash,
      ...(baseAmountOverrideCash !== undefined ? { baseAmountOverrideCash } : {}),
    })),
  };
}
