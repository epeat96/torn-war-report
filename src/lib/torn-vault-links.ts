/**
 * Pure Torn Faction Vault payment link generator, strict validator, and bulk action helpers (#27).
 *
 * Zero React/DOM dependencies. Uses Torn's Faction Controls "Give to user" hash route
 * (`addMoneyTo` for Add to Vault balance, or `giveMoneyTo` for direct cash transfer).
 */

export const TORN_FACTION_VAULT_BASE_URL =
  'https://www.torn.com/factions.php?step=your#/tab=controls&option=give-to-user';

export type VaultPaymentAction = 'add-to-vault' | 'give-money';

export interface VaultPaymentTarget {
  memberId: number;
  memberName?: string;
  amount: number;
}

export interface VaultPaymentEntry extends VaultPaymentTarget {
  memberName: string;
  paid?: boolean;
  excluded?: boolean;
}

export interface VaultLinkOptions {
  /** Defaults to `'add-to-vault'` (`addMoneyTo`). Use `'give-money'` for `giveMoneyTo`. */
  action?: VaultPaymentAction;
}

export interface VaultValidationFieldErrors {
  memberId?: string;
  amount?: string;
}

export interface VaultValidationResult {
  valid: boolean;
  errors: string[];
  fieldErrors: VaultValidationFieldErrors;
}

export interface GeneratedVaultLink {
  memberId: number;
  memberName: string;
  amount: number;
  formattedAmount: string;
  url: string;
  action: VaultPaymentAction;
}

export type TryBuildVaultLinkResult =
  | {
      ok: true;
      url: string;
      memberId: number;
      amount: number;
      formattedAmount: string;
      action: VaultPaymentAction;
    }
  | {
      ok: false;
      errors: string[];
      fieldErrors: VaultValidationFieldErrors;
    };

export interface InvalidVaultPaymentEntry {
  memberId: unknown;
  memberName: string;
  amount: unknown;
  errors: string[];
  fieldErrors: VaultValidationFieldErrors;
}

export interface UnpaidVaultLinksResult {
  links: GeneratedVaultLink[];
  invalid: InvalidVaultPaymentEntry[];
  totalPayableCount: number;
  paidCount: number;
  unpaidCount: number;
  totalPayableCash: number;
  paidCash: number;
  unpaidCash: number;
}

export interface BulkVaultLinksTextOptions extends VaultLinkOptions {
  /** When true (default), omit already-paid members from the copied bulk text. */
  unpaidOnly?: boolean;
  /** Optional header line prepended to the output when at least one link exists. */
  header?: string;
}

export class VaultLinkValidationError extends Error {
  readonly errors: string[];
  readonly fieldErrors: VaultValidationFieldErrors;

  constructor(validation: VaultValidationResult) {
    super(validation.errors.join(' '));
    this.name = 'VaultLinkValidationError';
    this.errors = validation.errors;
    this.fieldErrors = validation.fieldErrors;
  }
}

/** Format an integer dollar amount with `$` and thousands separators. */
export function formatVaultCash(amount: number): string {
  const rounded = Math.trunc(amount);
  const negative = rounded < 0;
  const digits = Math.abs(rounded).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return negative ? `-$${digits}` : `$${digits}`;
}

/**
 * Strictly validate a Torn Faction Vault payment target.
 *
 * Rejects non-positive / non-integer / NaN / unsafe member IDs and
 * negative / zero / non-integer / NaN / unsafe dollar amounts with clear inline errors.
 */
export function validateVaultPaymentTarget(target: {
  memberId: unknown;
  amount: unknown;
}): VaultValidationResult {
  const errors: string[] = [];
  const fieldErrors: VaultValidationFieldErrors = {};

  if (!target || typeof target !== 'object') {
    const msg = 'Payment target is required.';
    return { valid: false, errors: [msg], fieldErrors: { memberId: msg, amount: msg } };
  }

  const { memberId, amount } = target;

  // Validate memberId: positive safe integer
  if (typeof memberId !== 'number' || Number.isNaN(memberId) || !Number.isFinite(memberId)) {
    const msg = 'Torn member ID must be a valid positive whole number.';
    fieldErrors.memberId = msg;
    errors.push(msg);
  } else if (!Number.isInteger(memberId)) {
    const msg = 'Torn member ID must be a whole number without decimals.';
    fieldErrors.memberId = msg;
    errors.push(msg);
  } else if (memberId <= 0) {
    const msg = 'Torn member ID must be greater than 0.';
    fieldErrors.memberId = msg;
    errors.push(msg);
  } else if (!Number.isSafeInteger(memberId)) {
    const msg = 'Torn member ID exceeds the maximum supported ID.';
    fieldErrors.memberId = msg;
    errors.push(msg);
  }

  // Validate amount: positive safe whole-dollar integer
  if (typeof amount !== 'number' || Number.isNaN(amount) || !Number.isFinite(amount)) {
    const msg = 'Payout amount must be a valid whole-dollar number.';
    fieldErrors.amount = msg;
    errors.push(msg);
  } else if (!Number.isInteger(amount)) {
    const msg = 'Payout amount must be a whole-dollar integer (no cents).';
    fieldErrors.amount = msg;
    errors.push(msg);
  } else if (amount <= 0) {
    const msg = 'Payout amount must be greater than $0.';
    fieldErrors.amount = msg;
    errors.push(msg);
  } else if (!Number.isSafeInteger(amount)) {
    const msg = 'Payout amount exceeds the maximum safe whole-dollar limit.';
    fieldErrors.amount = msg;
    errors.push(msg);
  }

  return {
    valid: errors.length === 0,
    errors,
    fieldErrors,
  };
}

/**
 * Build a validated Torn Faction Vault payment URL, returning a discriminated result
 * suitable for inline error rendering without throwing.
 */
export function tryBuildVaultPaymentLink(
  target: { memberId: unknown; amount: unknown },
  options?: VaultLinkOptions,
): TryBuildVaultLinkResult {
  const validation = validateVaultPaymentTarget(target);
  if (!validation.valid) {
    return {
      ok: false,
      errors: validation.errors,
      fieldErrors: validation.fieldErrors,
    };
  }

  const action: VaultPaymentAction = options?.action ?? 'add-to-vault';
  const paramName = action === 'give-money' ? 'giveMoneyTo' : 'addMoneyTo';
  const memberId = target.memberId as number;
  const amount = target.amount as number;

  const url = `${TORN_FACTION_VAULT_BASE_URL}&${paramName}=${memberId}&money=${amount}`;
  return {
    ok: true,
    url,
    memberId,
    amount,
    formattedAmount: formatVaultCash(amount),
    action,
  };
}

/**
 * Generate a pre-filled Torn Faction Vault payment URL.
 * Throws `VaultLinkValidationError` when memberId or amount is invalid.
 */
export function buildVaultPaymentLink(
  target: VaultPaymentTarget,
  options?: VaultLinkOptions,
): string {
  const result = tryBuildVaultPaymentLink(target, options);
  if (!result.ok) {
    throw new VaultLinkValidationError({
      valid: false,
      errors: result.errors,
      fieldErrors: result.fieldErrors,
    });
  }
  return result.url;
}

/**
 * Filter payable unpaid entries for "Open all in tabs" and live "Paid progress" tracking.
 *
 * Excludes:
 * - members with `excluded: true`
 * - members with `amount === 0` (non-payable)
 * - members already marked `paid: true` (tracked in `paidCount` / `paidCash`, omitted from `links`)
 *
 * Malformed non-zero entries (e.g. negative amounts, floats, NaN, invalid member IDs) are
 * surfaced in `invalid` with inline validation errors rather than silently dropped.
 */
export function getUnpaidVaultLinks(
  entries: readonly VaultPaymentEntry[],
  options?: VaultLinkOptions,
): UnpaidVaultLinksResult {
  const links: GeneratedVaultLink[] = [];
  const invalid: InvalidVaultPaymentEntry[] = [];
  let totalPayableCount = 0;
  let paidCount = 0;
  let totalPayableBig = 0n;
  let paidBig = 0n;
  let unpaidBig = 0n;

  for (const entry of entries) {
    if (!entry || entry.excluded === true) continue;
    // $0 payouts are simply non-payable (not errors)
    if (entry.amount === 0) continue;

    const built = tryBuildVaultPaymentLink(
      { memberId: entry.memberId, amount: entry.amount },
      options,
    );

    if (!built.ok) {
      invalid.push({
        memberId: entry.memberId,
        memberName: entry.memberName ?? '',
        amount: entry.amount,
        errors: built.errors,
        fieldErrors: built.fieldErrors,
      });
      continue;
    }

    totalPayableCount += 1;
    totalPayableBig += BigInt(built.amount);

    if (entry.paid === true) {
      paidCount += 1;
      paidBig += BigInt(built.amount);
      continue;
    }

    unpaidBig += BigInt(built.amount);
    links.push({
      memberId: built.memberId,
      memberName: entry.memberName,
      amount: built.amount,
      formattedAmount: built.formattedAmount,
      url: built.url,
      action: built.action,
    });
  }

  return {
    links,
    invalid,
    totalPayableCount,
    paidCount,
    unpaidCount: links.length,
    totalPayableCash: Number(totalPayableBig),
    paidCash: Number(paidBig),
    unpaidCash: Number(unpaidBig),
  };
}

/**
 * Format payable Torn Faction Vault payment links as a copyable plain-text list
 * for the "Copy all links" action.
 */
export function formatBulkVaultLinksText(
  entries: readonly VaultPaymentEntry[],
  options?: BulkVaultLinksTextOptions,
): string {
  const unpaidOnly = options?.unpaidOnly ?? true;
  const filteredEntries = unpaidOnly
    ? entries
    : entries.map((entry) => ({ ...entry, paid: false }));

  const { links } = getUnpaidVaultLinks(filteredEntries, { action: options?.action });
  if (links.length === 0) return '';

  const lines = links.map(
    (link) => `${link.memberName} [${link.memberId}] — ${link.formattedAmount}: ${link.url}`,
  );

  if (options?.header && options.header.trim().length > 0) {
    return `${options.header.trim()}\n${lines.join('\n')}`;
  }
  return lines.join('\n');
}
