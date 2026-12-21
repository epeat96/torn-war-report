import { useId } from 'react';
import { Icon } from '../ui/Icon';
import {
  createDefaultScoringConfig,
  type ScoringConfig,
  type ScoringWeights,
} from '../../lib/warConfig';
import { tableControlFocus } from '../../lib/table-accessibility-controls';

export interface ScoringRulesPanelProps {
  config: ScoringConfig;
  onChange: (nextConfig: ScoringConfig) => void;
  onReset?: () => void;
}

const WEIGHT_FIELDS: readonly {
  key: keyof ScoringWeights;
  label: string;
  hint: string;
}[] = [
  { key: 'warWin', label: 'War Wins', hint: 'Winning outgoing war attacks' },
  { key: 'verifiedAssist', label: 'Verified Assists', hint: 'Matched teammate group-hit assists (±10s)' },
  { key: 'unverifiedAssist', label: 'Unverified Assists', hint: 'Interrupted or unmatched war assists' },
  { key: 'warLoss', label: 'War Losses', hint: 'Lost, stalemate, escape, timeout, or interrupted war attempts' },
  { key: 'validOutside', label: 'Valid Outside Hits', hint: 'Outside hits in a chain with a war bonus hit' },
  { key: 'defensiveRevive', label: 'Friendly Revives', hint: 'Successful revives on our own faction' },
  { key: 'offensiveRevive', label: 'Enemy Revives', hint: 'Successful revives on outside/enemy targets' },
  { key: 'defensiveHosp', label: 'Defensive Hosps', hint: 'Friendly hospitalizations on teammates' },
];

export function ScoringRulesPanel({
  config,
  onChange,
  onReset,
}: ScoringRulesPanelProps) {
  const idPrefix = useId();

  const handleWeightChange = (key: keyof ScoringWeights, rawValue: string) => {
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    onChange({
      ...config,
      weights: {
        ...config.weights,
        [key]: parsed,
      },
    });
  };

  const handleReset = () => {
    if (onReset) {
      onReset();
    } else {
      onChange(createDefaultScoringConfig());
    }
  };

  return (
    <section aria-labelledby={`${idPrefix}-heading`} className="space-y-6">
      <div className="news-entry-header">
        <div className="space-y-1">
          <h3 id={`${idPrefix}-heading`} className="theme-section-title">Scoring Rules</h3>
          <p className="news-deck text-sm">
            Change point weights to update scores, charts, and payouts right away — no re-fetch needed.
          </p>
        </div>
        <button
          type="button"
          onClick={handleReset}
          className={`btn btn-outline btn-sm min-h-11 shrink-0 flex items-center gap-2 self-start sm:self-auto ${tableControlFocus}`}
        >
          <Icon name="reset" />
          <span>Reset to Defaults</span>
        </button>
      </div>

      {/* Score Weights */}
      <fieldset className="news-rate-card">
        <legend className="font-[var(--theme-font-display)] text-base font-bold px-2">Score Weights</legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-2">
          {WEIGHT_FIELDS.map(field => {
            const inputId = `${idPrefix}-weight-${field.key}`;
            return (
              <div key={field.key} className="flex flex-col gap-1">
                <label htmlFor={inputId} className="text-xs font-medium text-base-content">
                  {field.label}
                </label>
                <input
                  id={inputId}
                  type="number"
                  step="0.25"
                  min="0"
                  value={config.weights[field.key]}
                  onChange={e => handleWeightChange(field.key, e.target.value)}
                  className={`input input-bordered input-sm min-h-11 tabular-nums ${tableControlFocus}`}
                />
                <span className="text-[11px] text-base-content/65">{field.hint}</span>
              </div>
            );
          })}
        </div>
      </fieldset>
    </section>
  );
}

export default ScoringRulesPanel;
