import { useState } from 'react';
import type { AllocationBarBreakdown, BudgetSummary } from '../../lib/payout-engine';
import { formatCleanDecimal, formatDollarAmount } from '../../lib/payout-rules';
import { tableControlFocus } from '../../lib/table-accessibility-controls';
import { Icon } from '../ui/Icon';

export interface PayoutAllocationBarProps {
  allocationBar: AllocationBarBreakdown;
  budget: BudgetSummary;
  paidCount?: number;
  payableCount?: number;
  readOnly?: boolean;
  isExportingExcel?: boolean;
  onExportExcel?: () => void;
  onShareResults?: () => void;
  discordChunksCount?: number;
  copiedDiscordChunkIndex?: number | null;
  onCopyDiscordSummary?: (chunkIndex: number) => void;
  onResetDefaults?: () => void;
  sticky?: boolean;
}

function clampBarPct(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(100, value);
}

/**
 * Color-coded Performance vs. Bonus vs. Penalty allocation bar +
 * payout quick actions (Export Excel, Share Results) (#26).
 * Flows inline by default (`sticky = false`) so it never collides with the sticky report tab bar.
 */
export function PayoutAllocationBar({
  allocationBar,
  budget,
  paidCount,
  payableCount,
  readOnly = false,
  isExportingExcel = false,
  onExportExcel,
  onShareResults,
  discordChunksCount = 1,
  copiedDiscordChunkIndex = null,
  onCopyDiscordSummary,
  onResetDefaults,
  sticky = false,
}: PayoutAllocationBarProps) {
  const [confirmingReset, setConfirmingReset] = useState(false);
  const denominator = Math.max(
    1,
    allocationBar.performanceCash +
      allocationBar.bonusCash +
      allocationBar.penaltyCash +
      (allocationBar.remainingCash > 0 ? allocationBar.remainingCash : 0),
  );

  const hasBudget = budget.distributableNetCash > 0 || allocationBar.allocatedCash > 0;
  const perfWidth = hasBudget ? clampBarPct((allocationBar.performanceCash / denominator) * 100) : 0;
  const bonusWidth = hasBudget ? clampBarPct((allocationBar.bonusCash / denominator) * 100) : 0;
  const penaltyWidth = hasBudget ? clampBarPct((allocationBar.penaltyCash / denominator) * 100) : 0;
  const remainingWidth =
    hasBudget && allocationBar.remainingCash > 0
      ? clampBarPct((allocationBar.remainingCash / denominator) * 100)
      : 0;

  const statusMeta =
    allocationBar.status === 'over-budget'
      ? {
          badgeClass: 'badge-error',
          label: `Over Budget by ${formatDollarAmount(allocationBar.overBudgetCash)}`,
        }
      : allocationBar.status === 'balanced'
        ? {
            badgeClass: 'badge-success',
            label: '100% Balanced',
          }
        : allocationBar.status === 'under-budget'
          ? {
              badgeClass: 'badge-info',
              label: `${formatDollarAmount(allocationBar.remainingCash)} Remaining`,
            }
          : {
              badgeClass: 'badge-ghost',
              label: 'No Budget Set',
            };

  return (
    <div
      className={`${
        sticky ? 'sticky top-0 z-20' : ''
      } theme-panel-raised p-3 sm:p-4 mb-5 shadow-sm border-2 border-[var(--theme-border)]`}
      role="region"
      aria-label="Payout allocation and quick actions"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="news-byline font-bold">Budget Allocation</span>
          <span className={`badge badge-sm font-semibold ${statusMeta.badgeClass}`}>
            <span className="whitespace-nowrap">{statusMeta.label}</span>
          </span>
          {typeof paidCount === 'number' && typeof payableCount === 'number' && (
            <span className="badge badge-outline badge-sm ledger-num tabular-nums">
              <span className="whitespace-nowrap">Paid: {paidCount} / {payableCount}</span>
            </span>
          )}
        </div>

        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Payout actions">
            {onExportExcel && (
              <button
                type="button"
                className={`btn btn-primary btn-xs sm:btn-sm min-h-9 gap-1.5 ${tableControlFocus}`}
                disabled={isExportingExcel}
                onClick={onExportExcel}
              >
                <Icon name="download" />
                <span>{isExportingExcel ? 'Exporting…' : 'Export Excel'}</span>
              </button>
            )}
            {onShareResults && (
              <button
                type="button"
                className={`btn btn-outline btn-xs sm:btn-sm min-h-9 gap-1.5 ${tableControlFocus}`}
                onClick={onShareResults}
              >
                <Icon name="letters" />
                <span>Share Results</span>
              </button>
            )}
            {onCopyDiscordSummary &&
              (discordChunksCount <= 1 ? (
                <button
                  type="button"
                  className={`btn btn-outline btn-xs sm:btn-sm min-h-9 gap-1.5 whitespace-nowrap ${tableControlFocus}`}
                  onClick={() => onCopyDiscordSummary(0)}
                >
                  <Icon name={copiedDiscordChunkIndex === 0 ? 'check' : 'letters'} />
                  <span>
                    {copiedDiscordChunkIndex === 0 ? 'Copied!' : 'Copy Discord Payout Summary'}
                  </span>
                </button>
              ) : (
                Array.from({ length: discordChunksCount }, (_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    className={`btn btn-outline btn-xs sm:btn-sm min-h-9 gap-1.5 whitespace-nowrap ${tableControlFocus}`}
                    onClick={() => onCopyDiscordSummary(idx)}
                  >
                    <Icon name={copiedDiscordChunkIndex === idx ? 'check' : 'letters'} />
                    <span>
                      {copiedDiscordChunkIndex === idx
                        ? `Copied Part ${idx + 1}/${discordChunksCount}!`
                        : idx === 0
                          ? `Copy Discord Payout Summary (1/${discordChunksCount})`
                          : `Copy Discord Part ${idx + 1}/${discordChunksCount}`}
                    </span>
                  </button>
                ))
              ))}
            {onResetDefaults && (
              <div className="flex items-center gap-2 pl-2 border-l border-[var(--theme-separator)]">
                {confirmingReset ? (
                  <div
                    className="inline-flex flex-wrap items-center gap-1.5 rounded border border-warning/60 bg-base-200 px-2 py-1 text-xs"
                    role="alert"
                  >
                    <span className="font-semibold text-base-content">Reset payout settings?</span>
                    <button
                      type="button"
                      className={`btn btn-error btn-xs min-h-8 ${tableControlFocus}`}
                      onClick={() => {
                        setConfirmingReset(false);
                        onResetDefaults();
                      }}
                    >
                      Yes, Reset
                    </button>
                    <button
                      type="button"
                      className={`btn btn-ghost btn-xs min-h-8 ${tableControlFocus}`}
                      onClick={() => setConfirmingReset(false)}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className={`btn btn-ghost btn-xs sm:btn-sm min-h-9 gap-1.5 ${tableControlFocus}`}
                    onClick={() => setConfirmingReset(true)}
                  >
                    <Icon name="reset" />
                    <span>Reset to defaults</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Color-coded segmented bar */}
      <div
        className="w-full h-3.5 rounded-sm overflow-hidden flex border border-[var(--theme-border)] bg-base-200"
        role="img"
        aria-label={`Allocation bar: Performance ${formatDollarAmount(allocationBar.performanceCash)}, Bonuses ${formatDollarAmount(allocationBar.bonusCash)}, Applied Penalties ${formatDollarAmount(allocationBar.penaltyCash)}, ${allocationBar.overBudgetCash > 0 ? `Over budget ${formatDollarAmount(allocationBar.overBudgetCash)}` : `Remaining ${formatDollarAmount(allocationBar.remainingCash)}`}`}
      >
        {perfWidth > 0 && (
          <div
            className="h-full bg-primary transition-all"
            style={{ width: `${perfWidth}%` }}
            title={`Performance: ${formatDollarAmount(allocationBar.performanceCash)} (${formatCleanDecimal(allocationBar.performancePct, 2)}%)`}
          />
        )}
        {bonusWidth > 0 && (
          <div
            className="h-full bg-success transition-all"
            style={{ width: `${bonusWidth}%` }}
            title={`Bonuses: ${formatDollarAmount(allocationBar.bonusCash)} (${formatCleanDecimal(allocationBar.bonusPct, 2)}%)`}
          />
        )}
        {penaltyWidth > 0 && (
          <div
            className="h-full bg-warning transition-all"
            style={{ width: `${penaltyWidth}%` }}
            title={`Applied Penalties: -${formatDollarAmount(allocationBar.penaltyCash)} (${formatCleanDecimal(allocationBar.penaltyPct, 2)}%)`}
          />
        )}
        {remainingWidth > 0 && (
          <div
            className="h-full bg-base-300 transition-all"
            style={{ width: `${remainingWidth}%` }}
            title={`Remaining: ${formatDollarAmount(allocationBar.remainingCash)} (${formatCleanDecimal(allocationBar.remainingPct, 2)}%)`}
          />
        )}
        {allocationBar.overBudgetCash > 0 && (
          <div
            className="h-full bg-error transition-all"
            style={{ width: '100%', maxWidth: '18%' }}
            title={`Over Budget: ${formatDollarAmount(allocationBar.overBudgetCash)}`}
          />
        )}
      </div>

      {/* Numeric Legend */}
      <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
        <div className="inline-flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="inline-block w-2.5 h-2.5 rounded-xs bg-primary shrink-0" aria-hidden="true" />
            <span className="theme-text-muted">Performance:</span>
          </span>
          <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
            <strong className="ledger-num tabular-nums whitespace-nowrap">
              {formatDollarAmount(allocationBar.performanceCash)}
            </strong>
            <span className="theme-text-muted ledger-num tabular-nums whitespace-nowrap">
              ({formatCleanDecimal(allocationBar.performancePct, 1)}%)
            </span>
          </span>
        </div>

        <div className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
          <span className="inline-block w-2.5 h-2.5 rounded-xs bg-success shrink-0 self-center" aria-hidden="true" />
          <span className="theme-text-muted">Bonuses:</span>
          <strong className="ledger-num tabular-nums whitespace-nowrap">
            +{formatDollarAmount(allocationBar.bonusCash)}
          </strong>
        </div>

        <div className="inline-flex flex-wrap items-baseline gap-x-1.5 gap-y-1">
          <span className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
            <span className="inline-block w-2.5 h-2.5 rounded-xs bg-warning shrink-0 self-center" aria-hidden="true" />
            <span className="theme-text-muted">Penalties:</span>
            <strong className="ledger-num tabular-nums whitespace-nowrap">
              -{formatDollarAmount(allocationBar.penaltyCash)}
            </strong>
          </span>
          {budget.totalPenaltyCappedCash > 0 && (
            <span
              className="badge badge-warning badge-xs ledger-num tabular-nums"
              title={`${formatDollarAmount(budget.totalPenaltyCappedCash)} waived by penalty cap or $0 floor`}
            >
              <span className="whitespace-nowrap">
                capped -{formatDollarAmount(budget.totalPenaltyCappedCash)}
              </span>
            </span>
          )}
        </div>

        <div className="inline-flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
          <span className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
            <span className="theme-text-muted">Allocated:</span>
            <strong className="ledger-num tabular-nums whitespace-nowrap">
              {formatDollarAmount(allocationBar.allocatedCash)}
            </strong>
          </span>
          <span className="theme-text-muted ledger-num tabular-nums whitespace-nowrap">
            / {formatDollarAmount(budget.netCash)}
          </span>
        </div>

        <div className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
          <span
            className={`inline-block w-2.5 h-2.5 rounded-xs shrink-0 self-center ${
              allocationBar.overBudgetCash > 0 ? 'bg-error' : 'bg-base-300 border border-[var(--theme-border)]'
            }`}
            aria-hidden="true"
          />
          <span className="theme-text-muted">
            {allocationBar.overBudgetCash > 0 ? 'Over:' : 'Remaining:'}
          </span>
          <strong
            className={`ledger-num tabular-nums whitespace-nowrap ${
              allocationBar.overBudgetCash > 0 ? 'text-error' : 'text-base-content'
            }`}
          >
            {allocationBar.overBudgetCash > 0
              ? `-${formatDollarAmount(allocationBar.overBudgetCash)}`
              : formatDollarAmount(allocationBar.remainingCash)}
          </strong>
        </div>
      </div>
    </div>
  );
}
