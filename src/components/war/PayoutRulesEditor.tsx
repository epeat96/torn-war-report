import { useState } from 'react';
import type { MinAttacksMetric } from '../../lib/payout-engine';
import type { PayoutPreset } from '../../lib/payout-presets';
import {
  formatCleanDecimal,
  formatRuleSummary,
  normalizePenaltyCap,
  RULE_METRIC_KEYS,
  RULE_METRIC_LABELS,
  RULE_OPERATORS,
  type PayoutRule,
  type PenaltyCap,
  type RuleAmountType,
  type RuleEffectType,
  type RuleMetricKey,
  type RuleOperator,
} from '../../lib/payout-rules';
import { tableControlFocus } from '../../lib/table-accessibility-controls';
import { Icon } from '../ui/Icon';
import { PayoutNumberInput } from './PayoutNumberInput';

export interface PayoutRulesEditorProps {
  idPrefix?: string;
  minAttacksRequired: number;
  minAttacksMetric: MinAttacksMetric;
  penaltyCap: PenaltyCap;
  rules: PayoutRule[];
  presets: PayoutPreset[];
  activePresetId: string | null;
  isPresetDirty: boolean;
  draftStatusText?: string | null;
  /** Whether Armory Xanax data has been loaded for this war. */
  hasArmoryXanaxData?: boolean;
  onMinAttacksChange: (minAttacks: number, metric: MinAttacksMetric) => void;
  onPenaltyCapChange: (cap: PenaltyCap) => void;
  onRulesChange: (rules: PayoutRule[]) => void;
  onSelectPreset: (presetId: string | null) => void;
  onSavePreset: (name: string, overwriteExistingId?: string) => void;
  onDeletePreset: (presetId: string) => void;
  onResetDefaults?: () => void;
}

const OPERATOR_LABELS: Record<RuleOperator, string> = {
  '>=': '≥ (at least)',
  '>': '> (above)',
  '<=': '≤ (at most)',
  '<': '< (below)',
  '==': '= (equals)',
};

function parseNonNegativeNumber(raw: string, integerOnly = false): number | null {
  const trimmed = raw.replace(/,/g, '').trim();
  if (trimmed === '') return 0;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0) return null;
  if (integerOnly && !Number.isSafeInteger(num)) return Math.max(0, Math.round(num));
  return Number(formatCleanDecimal(num));
}

/**
 * Rules, Qualification, Penalty Cap & Named Presets Editor (#26).
 * Supports decimal thresholds with clean formatting (zero float noise),
 * human-readable summaries, and named presets with dirty-state indicator.
 */
export function PayoutRulesEditor({
  idPrefix = 'payout-rules',
  minAttacksRequired,
  minAttacksMetric,
  penaltyCap,
  rules,
  presets,
  activePresetId,
  isPresetDirty,
  draftStatusText,
  hasArmoryXanaxData = true,
  onMinAttacksChange,
  onPenaltyCapChange,
  onRulesChange,
  onSelectPreset,
  onSavePreset,
  onDeletePreset,
  onResetDefaults,
}: PayoutRulesEditorProps) {
  const [presetNameInput, setPresetNameInput] = useState('');
  const [presetError, setPresetError] = useState<string | null>(null);
  const [thresholdDrafts, setThresholdDrafts] = useState<Record<string, string>>({});
  const [amountDrafts, setAmountDrafts] = useState<Record<string, string>>({});
  const [confirmingReset, setConfirmingReset] = useState(false);

  const normalizedCap = normalizePenaltyCap(penaltyCap);
  const capMode: 'none' | 'fixed' | 'percent' = normalizedCap ? normalizedCap.type : 'none';
  const activePreset = presets.find(p => p.id === activePresetId) ?? null;

  const handleAddRule = () => {
    const newId = `rule-${Date.now().toString(36)}-${rules.length + 1}`;
    const nextRule: PayoutRule = {
      id: newId,
      name: '',
      enabled: true,
      metric: 'avgFairFight',
      operator: '>=',
      threshold: 2.5,
      effect: 'bonus',
      amountType: 'fixed',
      amount: 1000000,
    };
    onRulesChange([...rules, nextRule]);
  };

  const handleUpdateRule = (ruleId: string, patch: Partial<PayoutRule>) => {
    onRulesChange(
      rules.map(rule => {
        if (rule.id !== ruleId) return rule;
        const merged: PayoutRule = { ...rule, ...patch };
        if (merged.amountType === 'fixed' && !Number.isSafeInteger(merged.amount)) {
          merged.amount = Math.max(0, Math.round(merged.amount));
        }
        return merged;
      }),
    );
  };

  const handleDeleteRule = (ruleId: string) => {
    onRulesChange(rules.filter(r => r.id !== ruleId));
  };

  const handleSaveNewPreset = () => {
    const trimmed = presetNameInput.trim();
    if (!trimmed) {
      setPresetError('Enter a name for this payout preset.');
      return;
    }
    setPresetError(null);
    onSavePreset(trimmed);
    setPresetNameInput('');
  };

  return (
    <div className="space-y-4">
      {/* Named Presets & Draft Auto-Save Bar */}
      <div className="theme-panel p-4 space-y-3" aria-label="Payout presets and drafts">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="font-bold text-sm text-base-content flex items-center gap-1.5">
              <Icon name="settings" />
              <span>Named Payout Presets</span>
            </h4>
            {activePreset && !isPresetDirty && (
              <span className="badge badge-success badge-sm">Active: {activePreset.name}</span>
            )}
            {activePreset && isPresetDirty && (
              <span
                className="badge badge-warning badge-sm font-semibold"
                data-testid="preset-dirty-indicator"
              >
                Modified from &ldquo;{activePreset.name}&rdquo;
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {draftStatusText && (
              <span className="text-xs theme-text-muted" role="status" aria-live="polite">
                {draftStatusText}
              </span>
            )}
            {onResetDefaults &&
              (confirmingReset ? (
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
                  className={`btn btn-ghost btn-xs min-h-9 gap-1 ${tableControlFocus}`}
                  onClick={() => setConfirmingReset(true)}
                >
                  <Icon name="reset" />
                  <span>Reset to defaults</span>
                </button>
              ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
          <div className="flex flex-wrap items-end gap-2">
            <label className="theme-field flex-1 min-w-[12rem]" htmlFor={`${idPrefix}-preset-select`}>
              <span className="text-xs font-semibold">Load saved preset</span>
              <select
                id={`${idPrefix}-preset-select`}
                className="select select-bordered select-sm w-full"
                value={activePresetId ?? ''}
                onChange={e => onSelectPreset(e.target.value || null)}
              >
                <option value="">Custom (no preset selected)</option>
                {presets.map(preset => (
                  <option key={preset.id} value={preset.id}>
                    {preset.name} ({preset.config.mode === 'percentage' ? '%' : 'Flat'})
                  </option>
                ))}
              </select>
            </label>

            {activePreset && isPresetDirty && (
              <button
                type="button"
                className={`btn btn-warning btn-sm min-h-11 ${tableControlFocus}`}
                onClick={() => onSavePreset(activePreset.name, activePreset.id)}
              >
                Update Preset
              </button>
            )}

            {activePreset && (
              <button
                type="button"
                className={`btn btn-outline btn-error btn-sm min-h-11 ${tableControlFocus}`}
                onClick={() => onDeletePreset(activePreset.id)}
              >
                Delete
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <label className="theme-field flex-1 min-w-[11rem]" htmlFor={`${idPrefix}-preset-name`}>
              <span className="text-xs font-semibold">Save current setup as preset</span>
              <input
                id={`${idPrefix}-preset-name`}
                type="text"
                className="input input-bordered input-sm w-full"
                placeholder="e.g. RW Standard 60/40"
                value={presetNameInput}
                onChange={e => {
                  setPresetNameInput(e.target.value);
                  if (presetError) setPresetError(null);
                }}
              />
            </label>
            <button
              type="button"
              className={`btn btn-outline btn-sm min-h-11 ${tableControlFocus}`}
              onClick={handleSaveNewPreset}
            >
              Save Preset
            </button>
          </div>
        </div>

        {presetError && (
          <p className="text-xs text-error" role="alert">
            {presetError}
          </p>
        )}
      </div>

      {/* Qualification & Penalty Cap */}
      <div className="theme-panel p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
        <fieldset className="space-y-2 min-w-0">
          <legend className="text-xs font-bold uppercase tracking-wide theme-text-muted">
            Qualification Threshold (Slackers Filter)
          </legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="theme-field" htmlFor={`${idPrefix}-min-attacks`}>
              <span className="text-xs font-semibold">Min attacks required</span>
              <input
                id={`${idPrefix}-min-attacks`}
                type="number"
                min={0}
                step={1}
                className="input input-bordered input-sm text-right"
                value={minAttacksRequired}
                onChange={e => {
                  const next = parseNonNegativeNumber(e.target.value, true);
                  if (next !== null) onMinAttacksChange(next, minAttacksMetric);
                }}
              />
            </label>
            <label className="theme-field" htmlFor={`${idPrefix}-min-attacks-metric`}>
              <span className="text-xs font-semibold">Counted toward minimum</span>
              <select
                id={`${idPrefix}-min-attacks-metric`}
                className="select select-bordered select-sm"
                value={minAttacksMetric}
                onChange={e =>
                  onMinAttacksChange(
                    minAttacksRequired,
                    e.target.value === 'totalHits' ? 'totalHits' : 'warHits',
                  )
                }
              >
                <option value="warHits">War Hits only</option>
                <option value="totalHits">Total Hits (War + Outside)</option>
              </select>
            </label>
          </div>
        </fieldset>

        <fieldset className="space-y-2 min-w-0">
          <legend className="text-xs font-bold uppercase tracking-wide theme-text-muted">
            Optional Penalty Cap
          </legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="theme-field" htmlFor={`${idPrefix}-penalty-cap-mode`}>
              <span className="text-xs font-semibold">Cap mode</span>
              <select
                id={`${idPrefix}-penalty-cap-mode`}
                className="select select-bordered select-sm"
                value={capMode}
                onChange={e => {
                  const mode = e.target.value;
                  if (mode === 'none') onPenaltyCapChange(null);
                  else if (mode === 'fixed') onPenaltyCapChange({ type: 'fixed', value: normalizedCap?.type === 'fixed' ? normalizedCap.value : 5000000 });
                  else onPenaltyCapChange({ type: 'percent', value: normalizedCap?.type === 'percent' ? normalizedCap.value : 25 });
                }}
              >
                <option value="none">No explicit cap ($0 floor)</option>
                <option value="fixed">Fixed dollar cap ($)</option>
                <option value="percent">% of base performance pay</option>
              </select>
            </label>

            {capMode !== 'none' && normalizedCap && (
              <label className="theme-field" htmlFor={`${idPrefix}-penalty-cap-value`}>
                <span className="text-xs font-semibold">
                  {capMode === 'fixed' ? 'Max deduction ($)' : 'Max deduction (%)'}
                </span>
                {capMode === 'fixed' ? (
                  <PayoutNumberInput
                    id={`${idPrefix}-penalty-cap-value`}
                    className="input input-bordered input-sm text-right ledger-num tabular-nums"
                    placeholder="0"
                    value={String(Math.round(normalizedCap.value))}
                    onChange={raw => {
                      const parsed = parseNonNegativeNumber(raw, true);
                      if (parsed === null) return;
                      onPenaltyCapChange({ type: 'fixed', value: parsed });
                    }}
                  />
                ) : (
                  <input
                    id={`${idPrefix}-penalty-cap-value`}
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    className="input input-bordered input-sm text-right ledger-num tabular-nums"
                    value={formatCleanDecimal(normalizedCap.value)}
                    onChange={e => {
                      const parsed = parseNonNegativeNumber(e.target.value, false);
                      if (parsed === null) return;
                      onPenaltyCapChange({ type: 'percent', value: Math.min(100, parsed) });
                    }}
                  />
                )}
              </label>
            )}
          </div>
        </fieldset>
      </div>

      {/* Rule-Based Bonuses & Penalties */}
      <div className="theme-panel p-4 space-y-3" aria-label="Rule-based bonuses and penalties">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="font-bold text-sm text-base-content">
              Bonus &amp; Penalty Rules ({rules.length})
            </h4>
            <p className="text-xs theme-text-muted">
              Reward top fighters or deduct for wasted outside hits and armory Xanax (supports decimals like Avg Fair Fight ≥ 2.25).
            </p>
            {!hasArmoryXanaxData && (
              <p className="text-xs theme-text-muted mt-0.5">
                Note: &ldquo;Armory Xanax Taken&rdquo; counts as 0 until Armory Xanax is loaded from the Charts or Armory tab.
              </p>
            )}
          </div>
          <button
            type="button"
            className={`btn btn-outline btn-sm min-h-10 ${tableControlFocus}`}
            onClick={handleAddRule}
          >
            + Add Rule
          </button>
        </div>

        {rules.length === 0 ? (
          <p className="text-xs theme-text-muted italic py-2">
            No bonus or penalty rules configured. Click &ldquo;+ Add Rule&rdquo; to reward high fair fight, top hit counts, or penalize excessive losses.
          </p>
        ) : (
          <div className="space-y-3">
            {rules.map((rule, index) => {
              const thresholdDisplay =
                thresholdDrafts[rule.id] !== undefined
                  ? thresholdDrafts[rule.id]
                  : formatCleanDecimal(rule.threshold);
              const amountDisplay =
                amountDrafts[rule.id] !== undefined
                  ? amountDrafts[rule.id]
                  : formatCleanDecimal(rule.amount);

              return (
                <div
                  key={rule.id}
                  className={`theme-panel-raised p-3 space-y-2.5 ${rule.enabled ? '' : 'opacity-65'}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-1 min-w-[12rem]">
                      <input
                        id={`${idPrefix}-rule-enabled-${index}`}
                        type="checkbox"
                        className="checkbox checkbox-primary checkbox-sm"
                        aria-label={`Enable rule ${rule.name || index + 1}`}
                        checked={rule.enabled}
                        onChange={e => handleUpdateRule(rule.id, { enabled: e.target.checked })}
                      />
                      <input
                        type="text"
                        className="input input-bordered input-xs sm:input-sm flex-1 min-w-0"
                        aria-label={`Rule ${index + 1} label`}
                        placeholder={`Rule #${index + 1} label (optional)`}
                        value={rule.name ?? ''}
                        onChange={e => handleUpdateRule(rule.id, { name: e.target.value })}
                      />
                    </div>
                    <button
                      type="button"
                      className={`btn btn-ghost btn-xs text-error min-h-9 ${tableControlFocus}`}
                      aria-label={`Remove rule ${rule.name || index + 1}`}
                      onClick={() => handleDeleteRule(rule.id)}
                    >
                      Remove
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                    <label className="theme-field">
                      <span className="text-xs theme-text-muted">Metric</span>
                      <select
                        className="select select-bordered select-sm"
                        aria-label={`Rule ${index + 1} metric`}
                        value={rule.metric}
                        onChange={e =>
                          handleUpdateRule(rule.id, { metric: e.target.value as RuleMetricKey })
                        }
                      >
                        {RULE_METRIC_KEYS.map(key => (
                          <option key={key} value={key}>
                            {key === 'armoryXanaxTaken' && !hasArmoryXanaxData
                              ? `${RULE_METRIC_LABELS[key]} (load Armory Xanax first)`
                              : RULE_METRIC_LABELS[key]}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="theme-field">
                      <span className="text-xs theme-text-muted">Condition</span>
                      <select
                        className="select select-bordered select-sm"
                        aria-label={`Rule ${index + 1} operator`}
                        value={rule.operator}
                        onChange={e =>
                          handleUpdateRule(rule.id, { operator: e.target.value as RuleOperator })
                        }
                      >
                        {RULE_OPERATORS.map(op => (
                          <option key={op} value={op}>
                            {OPERATOR_LABELS[op]}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="theme-field">
                      <span className="text-xs theme-text-muted">Threshold</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        className="input input-bordered input-sm text-right"
                        aria-label={`Rule ${index + 1} threshold`}
                        value={thresholdDisplay}
                        onChange={e => {
                          const raw = e.target.value;
                          setThresholdDrafts(prev => ({ ...prev, [rule.id]: raw }));
                          const num = Number(raw);
                          if (raw.trim() !== '' && Number.isFinite(num)) {
                            handleUpdateRule(rule.id, {
                              threshold: Number(formatCleanDecimal(num)),
                            });
                          }
                        }}
                        onBlur={() => {
                          setThresholdDrafts(prev => {
                            const next = { ...prev };
                            delete next[rule.id];
                            return next;
                          });
                        }}
                      />
                    </label>

                    <label className="theme-field">
                      <span className="text-xs theme-text-muted">Effect</span>
                      <select
                        className="select select-bordered select-sm"
                        aria-label={`Rule ${index + 1} effect`}
                        value={`${rule.effect}:${rule.amountType}`}
                        onChange={e => {
                          const [effect, amountType] = e.target.value.split(':') as [
                            RuleEffectType,
                            RuleAmountType,
                          ];
                          handleUpdateRule(rule.id, { effect, amountType });
                        }}
                      >
                        <option value="bonus:fixed">Bonus (+$)</option>
                        <option value="bonus:percent">Bonus (+%)</option>
                        <option value="penalty:fixed">Penalty (-$)</option>
                        <option value="penalty:percent">Penalty (-%)</option>
                      </select>
                    </label>

                    <label className="theme-field">
                      <span className="text-xs theme-text-muted">
                        {rule.amountType === 'fixed' ? 'Amount ($)' : 'Percent (%)'}
                      </span>
                      {rule.amountType === 'fixed' ? (
                        <PayoutNumberInput
                          className="input input-bordered input-sm text-right ledger-num tabular-nums"
                          aria-label={`Rule ${index + 1} amount`}
                          placeholder="0"
                          value={
                            amountDrafts[rule.id] !== undefined
                              ? amountDrafts[rule.id]
                              : String(Math.round(rule.amount))
                          }
                          onChange={raw => {
                            setAmountDrafts(prev => ({ ...prev, [rule.id]: raw }));
                            const parsed = parseNonNegativeNumber(raw, true);
                            if (parsed !== null) {
                              handleUpdateRule(rule.id, { amount: parsed });
                            }
                          }}
                          onBlur={() => {
                            setAmountDrafts(prev => {
                              const next = { ...prev };
                              delete next[rule.id];
                              return next;
                            });
                          }}
                        />
                      ) : (
                        <input
                          type="text"
                          inputMode="decimal"
                          className="input input-bordered input-sm text-right ledger-num tabular-nums"
                          aria-label={`Rule ${index + 1} amount`}
                          value={amountDisplay}
                          onChange={e => {
                            const raw = e.target.value;
                            setAmountDrafts(prev => ({ ...prev, [rule.id]: raw }));
                            const parsed = parseNonNegativeNumber(raw, false);
                            if (parsed !== null) {
                              handleUpdateRule(rule.id, { amount: parsed });
                            }
                          }}
                          onBlur={() => {
                            setAmountDrafts(prev => {
                              const next = { ...prev };
                              delete next[rule.id];
                              return next;
                            });
                          }}
                        />
                      )}
                    </label>
                  </div>

                  {/* Clean Human-Readable Rule Summary */}
                  <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                    <span
                      className={`badge badge-xs ${
                        rule.effect === 'bonus' ? 'badge-success' : 'badge-warning'
                      }`}
                    >
                      {rule.effect === 'bonus' ? 'Bonus' : 'Penalty'}
                    </span>
                    <span className="font-medium text-base-content">
                      {formatRuleSummary(rule)}
                    </span>
                  </div>
                  {rule.metric === 'armoryXanaxTaken' && !hasArmoryXanaxData && (
                    <p className="text-xs text-warning">
                      Armory Xanax is not loaded yet — load Armory Xanax from the Charts or Armory tab so this rule can count each member&rsquo;s Xanax taken.
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
