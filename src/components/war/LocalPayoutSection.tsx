import { useEffect, useMemo, useRef, useState } from 'react';
import {
  calculateFinancialPayout,
  type FinancialRecipient,
  type FinancialRecipientInput,
  type PayoutFinancialBreakdown as FinancialBreakdown,
  type PayoutRosterMember,
  type PreferredFactionBase,
} from '../../lib/payout-calculation';
import {
  parseCashInput,
  parsePercentInput,
  PayoutCalculationError,
} from '../../lib/payout-financial-input';
import { tableControlFocus } from '../../lib/table-accessibility-controls';
import { PayoutFinancialBreakdown, payoutCashText, payoutRateText } from './PayoutFinancialBreakdown';
import {
  DEFAULT_FINANCIAL_FIELD_VALUES,
  PayoutBonusField,
  PayoutFinancialFields,
  type FinancialFieldValues,
} from './PayoutFinancialFields';
import { PayoutNumberInput } from './PayoutNumberInput';

export interface MemberBonusDraft {
  enabled: boolean;
  amount: string;
}

export interface LocalPayoutState {
  financial: FinancialFieldValues;
  overrides: Record<string, string>;
  bonuses: Record<string, MemberBonusDraft>;
  enabledByMemberId: Record<string, boolean>;
  paidByMemberId: Record<string, boolean>;
}

export interface LocalPayoutInitialState {
  financial?: Partial<{
    gross: string | number;
    expenses: string | number;
    factionPercent: string | number;
    customCutPercent: string | number;
    customCutLabel: string;
    preferredFactionBase: PreferredFactionBase;
  }>;
  overrides?: Record<string, string | number | null>;
  bonuses?: Record<string, unknown>;
  enabledByMemberId?: Record<string, boolean>;
  paidByMemberId?: Record<string, boolean>;
}

export interface LocalPayoutSectionProps {
  factionId: number;
  roster: PayoutRosterMember[];
  initialState?: LocalPayoutInitialState | Partial<LocalPayoutState> | null;
  onStateChange?: (state: LocalPayoutState) => void;
  storageOptedIn?: boolean;
}

export interface LocalPayoutEvaluation {
  breakdown: FinancialBreakdown | null;
  error: string | null;
  hasOverrides: boolean;
  paidCount: number;
  eligibleCount: number;
}

const TORN_PROFILE_BASE = 'https://www.torn.com/profiles.php?XID=';

export function buildTornProfileUrl(memberId: number): string {
  return `${TORN_PROFILE_BASE}${memberId}`;
}

function toDraftString(value: unknown, fallback: string): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return fallback;
}

function normalizeBonusEntry(raw: unknown): MemberBonusDraft | null {
  if (raw && typeof raw === 'object') {
    const record = raw as Record<string, unknown>;
    if (typeof record.enabled === 'boolean') {
      return {
        enabled: record.enabled,
        amount: toDraftString(record.amount, '0'),
      };
    }
    if (typeof record.receivesBonus === 'boolean') {
      return {
        enabled: record.receivesBonus,
        amount: toDraftString(record.bonusCash, '0'),
      };
    }
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return { enabled: true, amount: String(raw) };
  }
  return null;
}

export function normalizeLocalPayoutState(
  initial?: LocalPayoutInitialState | Partial<LocalPayoutState> | null,
): LocalPayoutState {
  const rawFinancial = initial?.financial;
  const financial: FinancialFieldValues = {
    gross: toDraftString(rawFinancial?.gross, DEFAULT_FINANCIAL_FIELD_VALUES.gross),
    expenses: toDraftString(rawFinancial?.expenses, DEFAULT_FINANCIAL_FIELD_VALUES.expenses),
    factionPercent: toDraftString(rawFinancial?.factionPercent, DEFAULT_FINANCIAL_FIELD_VALUES.factionPercent),
    customCutPercent: toDraftString(rawFinancial?.customCutPercent, DEFAULT_FINANCIAL_FIELD_VALUES.customCutPercent),
    customCutLabel: typeof rawFinancial?.customCutLabel === 'string' ? rawFinancial.customCutLabel : '',
    preferredFactionBase: rawFinancial?.preferredFactionBase === 'gross' ? 'gross' : 'after-expenses',
  };

  const overrides: Record<string, string> = {};
  if (initial?.overrides && typeof initial.overrides === 'object') {
    for (const [key, value] of Object.entries(initial.overrides)) {
      if (value === null || value === undefined || value === '') continue;
      if (typeof value === 'string') overrides[key] = value;
      else if (typeof value === 'number' && Number.isFinite(value)) overrides[key] = String(value);
    }
  }

  const bonuses: Record<string, MemberBonusDraft> = {};
  if (initial?.bonuses && typeof initial.bonuses === 'object') {
    for (const [key, value] of Object.entries(initial.bonuses)) {
      const normalized = normalizeBonusEntry(value);
      if (normalized) bonuses[key] = normalized;
    }
  }

  const enabledByMemberId: Record<string, boolean> = {};
  if (initial?.enabledByMemberId && typeof initial.enabledByMemberId === 'object') {
    for (const [key, value] of Object.entries(initial.enabledByMemberId)) {
      if (typeof value === 'boolean') enabledByMemberId[key] = value;
    }
  }

  const paidByMemberId: Record<string, boolean> = {};
  if (initial?.paidByMemberId && typeof initial.paidByMemberId === 'object') {
    for (const [key, value] of Object.entries(initial.paidByMemberId)) {
      if (typeof value === 'boolean') paidByMemberId[key] = value;
    }
  }

  return { financial, overrides, bonuses, enabledByMemberId, paidByMemberId };
}

function isInvalidCashDraft(value: string): boolean {
  try {
    parseCashInput(value);
    return false;
  } catch {
    return true;
  }
}

export function evaluateLocalPayout(
  factionId: number,
  roster: PayoutRosterMember[],
  state: LocalPayoutState,
): LocalPayoutEvaluation {
  const hasOverrides = Object.values(state.overrides).some(value => value !== '');
  const enabledRoster = roster.filter(member => state.enabledByMemberId[String(member.attackerId)] ?? true);

  const fallbackEligibleCount = enabledRoster.length;
  const fallbackPaidCount = enabledRoster.filter(
    member => Boolean(state.paidByMemberId[String(member.attackerId)]),
  ).length;

  try {
    const grossCash = parseCashInput(state.financial.gross);
    const expensesCash = parseCashInput(state.financial.expenses);
    const factionBasisPoints = parsePercentInput(state.financial.factionPercent);
    const customCutBasisPoints = parsePercentInput(state.financial.customCutPercent);

    const recipients: FinancialRecipientInput[] = roster.map(member => {
      const idKey = String(member.attackerId);
      const enabled = state.enabledByMemberId[idKey] ?? true;
      const bonusDraft = state.bonuses[idKey];
      const receivesBonus = enabled && Boolean(bonusDraft?.enabled);
      const bonusCash = receivesBonus ? parseCashInput(bonusDraft?.amount ?? '0') : 0;
      const overrideRaw = state.overrides[idKey];
      const hasOverride = enabled && overrideRaw !== undefined && overrideRaw !== '';
      const baseAmountOverrideCash = hasOverride ? parseCashInput(overrideRaw) : undefined;
      return {
        memberId: member.attackerId,
        shares: member.effectiveShares,
        enabled,
        receivesBonus,
        bonusCash,
        ...(baseAmountOverrideCash !== undefined ? { baseAmountOverrideCash } : {}),
      };
    });

    const breakdown = calculateFinancialPayout(
      factionId,
      roster,
      {
        version: 1,
        grossCash,
        expensesCash,
        customCutBasisPoints,
        customCutLabel: state.financial.customCutLabel,
        factionBasisPoints,
      },
      recipients,
      state.financial.preferredFactionBase,
    );

    const payableRows = breakdown.distribution.filter(row => row.enabled && row.amount > 0);
    const paidCount = payableRows.filter(row => Boolean(state.paidByMemberId[String(row.memberId)])).length;

    return {
      breakdown,
      error: null,
      hasOverrides,
      paidCount,
      eligibleCount: payableRows.length,
    };
  } catch (error) {
    const message =
      error instanceof PayoutCalculationError || error instanceof Error
        ? error.message
        : 'Could not calculate payouts. Check the entered numbers.';
    return {
      breakdown: null,
      error: message,
      hasOverrides,
      paidCount: fallbackPaidCount,
      eligibleCount: fallbackEligibleCount,
    };
  }
}

export async function copyPlainPayoutAmount(
  amount: number,
  clipboard: { writeText(text: string): Promise<void> } | undefined = typeof navigator !== 'undefined'
    ? navigator.clipboard
    : undefined,
): Promise<boolean> {
  if (!Number.isSafeInteger(amount) || amount < 0 || !clipboard?.writeText) return false;
  try {
    await clipboard.writeText(String(amount));
    return true;
  } catch {
    return false;
  }
}

export function LocalPayoutSection({
  factionId,
  roster,
  initialState = null,
  onStateChange,
  storageOptedIn = false,
}: LocalPayoutSectionProps) {
  const [state, setState] = useState<LocalPayoutState>(() => normalizeLocalPayoutState(initialState));
  const [copiedMemberId, setCopiedMemberId] = useState<number | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
  }, []);

  const updateState = (updater: (prev: LocalPayoutState) => LocalPayoutState) => {
    setState(prev => {
      const next = updater(prev);
      onStateChange?.(next);
      return next;
    });
  };

  const evaluation = useMemo(
    () => evaluateLocalPayout(factionId, roster, state),
    [factionId, roster, state],
  );

  const distributionByMemberId = useMemo(() => {
    const map = new Map<number, FinancialRecipient>();
    if (evaluation.breakdown) {
      for (const row of evaluation.breakdown.distribution) {
        map.set(row.memberId, row);
      }
    }
    return map;
  }, [evaluation.breakdown]);

  const handleCopyAmount = async (memberId: number, amount: number) => {
    const copied = await copyPlainPayoutAmount(amount);
    if (!copied) return;
    setCopiedMemberId(memberId);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      setCopiedMemberId(current => (current === memberId ? null : current));
    }, 1500);
  };

  const handleResetOverrides = () => {
    updateState(prev => ({ ...prev, overrides: {} }));
  };

  const errorId = evaluation.error ? 'local-payout-error' : undefined;

  return (
    <section className="archive-payout-panel theme-panel theme-panel-body" aria-label="Local payout calculator">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="theme-section-title">Local Payout Calculator</h3>
          <p className="text-xs theme-text-muted">
            Whole-dollar calculations run locally in your browser with live recalculation as shares or inputs change.
          </p>
        </div>
        <button
          type="button"
          className={`btn btn-outline btn-sm min-h-11 ${tableControlFocus}`}
          disabled={!evaluation.hasOverrides}
          onClick={handleResetOverrides}
        >
          Reset overrides
        </button>
      </div>

      {!storageOptedIn && (
        <p className="mb-4 text-xs theme-text-muted">
          Paid checkmarks and payout drafts stay in-memory only until browser storage opt-in is enabled.
        </p>
      )}

      <PayoutFinancialFields
        idPrefix="local-payout"
        values={state.financial}
        factionId={factionId}
        describedBy={errorId}
        onChange={financial => updateState(prev => ({ ...prev, financial }))}
      />

      {evaluation.error && (
        <div id={errorId} role="alert" className="alert alert-error mb-4 text-sm">
          <span>{evaluation.error}</span>
        </div>
      )}

      <dl className="stats theme-panel-raised mb-4 w-full">
        <div className="stat place-items-center sm:place-items-start">
          <dt className="stat-title text-xs uppercase tracking-wider">Budget</dt>
          <dd className="stat-value text-xl text-primary tabular-nums">
            {evaluation.breakdown ? payoutCashText(evaluation.breakdown.budgetCash) : '—'}
          </dd>
        </div>
        <div className="stat place-items-center sm:place-items-start">
          <dt className="stat-title text-xs uppercase tracking-wider">Per-Share</dt>
          <dd className="stat-value text-xl tabular-nums">
            {evaluation.breakdown ? payoutRateText(evaluation.breakdown.perShareCash) : '—'}
          </dd>
        </div>
        <div className="stat place-items-center sm:place-items-start">
          <dt className="stat-title text-xs uppercase tracking-wider">Remainder</dt>
          <dd className="stat-value text-xl tabular-nums">
            {evaluation.breakdown ? payoutCashText(evaluation.breakdown.remainderCash) : '—'}
          </dd>
        </div>
        <div className="stat place-items-center sm:place-items-start">
          <dt className="stat-title text-xs uppercase tracking-wider">Paid progress</dt>
          <dd className="stat-value text-xl tabular-nums">
            {evaluation.paidCount} / {evaluation.eligibleCount} paid
          </dd>
        </div>
      </dl>

      {evaluation.breakdown && <PayoutFinancialBreakdown breakdown={evaluation.breakdown} />}

      <div className="overflow-x-auto theme-panel-raised">
        <table className="table table-sm table-zebra payout-table w-full">
          <caption className="sr-only">Member payout breakdown and local payment checklist</caption>
          <thead>
            <tr>
              <th scope="col" className="payout-include-column text-center">Include</th>
              <th scope="col" className="payout-member-column text-left">Member</th>
              <th scope="col" className="payout-shares-column text-right">Shares</th>
              <th scope="col" className="text-right">Base override ($)</th>
              <th scope="col" className="text-left">Bonus</th>
              <th scope="col" className="payout-actions-column text-right">Final total</th>
              <th scope="col" className="payout-include-column text-center">Paid</th>
            </tr>
          </thead>
          <tbody>
            {roster.map(member => {
              const idKey = String(member.attackerId);
              const enabled = state.enabledByMemberId[idKey] ?? true;
              const paid = Boolean(state.paidByMemberId[idKey]);
              const bonusDraft = state.bonuses[idKey] ?? { enabled: false, amount: '0' };
              const overrideDraft = state.overrides[idKey];
              const row = distributionByMemberId.get(member.attackerId) ?? null;
              const overrideValue =
                overrideDraft !== undefined
                  ? overrideDraft
                  : row
                    ? String(row.calculatedBaseCash)
                    : '';
              const overrideInvalid =
                enabled && overrideDraft !== undefined && overrideDraft !== '' && isInvalidCashDraft(overrideDraft);
              const canCopy = Boolean(row && enabled && row.amount > 0);
              const paidDisabled = !enabled || (row !== null && row.amount === 0);

              return (
                <tr key={member.attackerId} className={enabled ? undefined : 'opacity-50'}>
                  <td className="text-center">
                    <label className="payout-include" htmlFor={`local-payout-include-${member.attackerId}`}>
                      <input
                        id={`local-payout-include-${member.attackerId}`}
                        type="checkbox"
                        className="checkbox checkbox-primary checkbox-sm"
                        aria-label={`Include ${member.member} in payout`}
                        checked={enabled}
                        onChange={event => {
                          const checked = event.target.checked;
                          updateState(prev => ({
                            ...prev,
                            enabledByMemberId: { ...prev.enabledByMemberId, [idKey]: checked },
                          }));
                        }}
                      />
                    </label>
                  </td>
                  <th scope="row" className="text-left font-medium">
                    <a
                      href={buildTornProfileUrl(member.attackerId)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`link link-hover font-medium ${tableControlFocus}`}
                    >
                      {member.member}
                    </a>
                  </th>
                  <td className="text-right tabular-nums">
                    {member.effectiveShares.toFixed(2)}
                  </td>
                  <td>
                    <div className="payout-base-field">
                      <label htmlFor={`local-payout-override-${member.attackerId}`} className="sr-only">
                        Base pay override for {member.member}
                      </label>
                      <PayoutNumberInput
                        id={`local-payout-override-${member.attackerId}`}
                        aria-label={`Base pay override for ${member.member}`}
                        aria-invalid={overrideInvalid || undefined}
                        placeholder="Auto"
                        className="input input-bordered input-sm w-full text-right"
                        disabled={!enabled}
                        value={overrideValue}
                        onChange={value => {
                          updateState(prev => {
                            const nextOverrides = { ...prev.overrides };
                            if (value === '') {
                              delete nextOverrides[idKey];
                            } else {
                              nextOverrides[idKey] = value;
                            }
                            return { ...prev, overrides: nextOverrides };
                          });
                        }}
                      />
                    </div>
                  </td>
                  <td>
                    <PayoutBonusField
                      idPrefix={`local-payout-member-${member.attackerId}`}
                      member={member.member}
                      receivesBonus={bonusDraft.enabled}
                      bonusInput={bonusDraft.amount}
                      disabled={!enabled}
                      reserveSpace={true}
                      onToggle={() => {
                        updateState(prev => {
                          const current = prev.bonuses[idKey] ?? { enabled: false, amount: '0' };
                          return {
                            ...prev,
                            bonuses: {
                              ...prev.bonuses,
                              [idKey]: { enabled: !current.enabled, amount: current.amount || '0' },
                            },
                          };
                        });
                      }}
                      onChange={amount => {
                        updateState(prev => {
                          const current = prev.bonuses[idKey] ?? { enabled: true, amount: '0' };
                          return {
                            ...prev,
                            bonuses: {
                              ...prev.bonuses,
                              [idKey]: { enabled: current.enabled, amount },
                            },
                          };
                        });
                      }}
                    />
                  </td>
                  <td className="text-right">
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <span className="font-semibold tabular-nums">
                        {row ? payoutCashText(row.amount) : '—'}
                      </span>
                      <button
                        type="button"
                        className={`btn btn-ghost btn-xs min-h-9 ${tableControlFocus}`}
                        aria-label={`Copy payout amount for ${member.member}`}
                        disabled={!canCopy}
                        onClick={() => {
                          if (row) void handleCopyAmount(member.attackerId, row.amount);
                        }}
                      >
                        {copiedMemberId === member.attackerId ? 'Copied' : 'Copy $'}
                      </button>
                    </div>
                  </td>
                  <td className="text-center">
                    <label className="payout-include" htmlFor={`local-payout-paid-${member.attackerId}`}>
                      <input
                        id={`local-payout-paid-${member.attackerId}`}
                        type="checkbox"
                        className="checkbox checkbox-success checkbox-sm"
                        aria-label={`Mark ${member.member} as paid`}
                        checked={paid}
                        disabled={paidDisabled}
                        onChange={event => {
                          const checked = event.target.checked;
                          updateState(prev => ({
                            ...prev,
                            paidByMemberId: { ...prev.paidByMemberId, [idKey]: checked },
                          }));
                        }}
                      />
                    </label>
                  </td>
                </tr>
              );
            })}
            {roster.length === 0 && (
              <tr>
                <td colSpan={7} className="py-4 text-center italic theme-text-muted">
                  No faction members available for payout calculation.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
