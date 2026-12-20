import { useId, useMemo, useState } from 'react';
import { Icon } from '../ui/Icon';
import {
  createDefaultScoringConfig,
  type ScoringConfig,
  type ScoringWeights,
  type ShareTierRule,
} from '../../lib/warConfig';
import { tableControlFocus } from '../../lib/table-accessibility-controls';

export interface ScoringRulesPanelProps {
  config: ScoringConfig;
  rosterPositions: string[];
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
  rosterPositions,
  onChange,
  onReset,
}: ScoringRulesPanelProps) {
  const idPrefix = useId();
  const [newRankName, setNewRankName] = useState('');

  const allRankPositions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const raw of [...rosterPositions, ...Object.keys(config.rankFloors)]) {
      const trimmed = raw.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        list.push(trimmed);
      }
    }
    return list;
  }, [rosterPositions, config.rankFloors]);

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

  const handleMaxMultiplierChange = (rawValue: string) => {
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    onChange({
      ...config,
      maxMultiplier: parsed,
    });
  };

  const handleTierUpdate = (index: number, patch: Partial<ShareTierRule>) => {
    const nextTiers = config.tiers.map((tier, i) => (i === index ? { ...tier, ...patch } : tier));
    onChange({
      ...config,
      tiers: nextTiers,
    });
  };

  const handleAddTier = () => {
    const zeroIndex = config.tiers.findIndex(t => !Number.isFinite(t.minDeviation));
    const newTier: ShareTierRule = { label: '1.25x', multiplier: 1.25, minDeviation: 0.1 };
    const nextTiers = [...config.tiers];
    if (zeroIndex >= 0) {
      nextTiers.splice(zeroIndex, 0, newTier);
    } else {
      nextTiers.push(newTier);
    }
    onChange({
      ...config,
      tiers: nextTiers,
    });
  };

  const handleRemoveTier = (index: number) => {
    if (config.tiers.length <= 2) return;
    if (!Number.isFinite(config.tiers[index]?.minDeviation)) return;
    onChange({
      ...config,
      tiers: config.tiers.filter((_, i) => i !== index),
    });
  };

  const handleRankFloorChange = (position: string, rawValue: string) => {
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    onChange({
      ...config,
      rankFloors: {
        ...config.rankFloors,
        [position]: parsed,
      },
    });
  };

  const handleAddRankFloor = () => {
    const trimmed = newRankName.trim();
    if (!trimmed) return;
    if (!(trimmed in config.rankFloors)) {
      onChange({
        ...config,
        rankFloors: {
          ...config.rankFloors,
          [trimmed]: 0,
        },
      });
    }
    setNewRankName('');
  };

  const handleReset = () => {
    if (onReset) {
      onReset();
    } else {
      onChange(createDefaultScoringConfig(rosterPositions));
    }
  };

  return (
    <section aria-labelledby={`${idPrefix}-heading`} className="space-y-6">
      <div className="news-entry-header">
        <div className="space-y-1">
          <h3 id={`${idPrefix}-heading`} className="theme-section-title flex items-center gap-2">
            <Icon name="settings" />
            <span>Scoring Rules</span>
          </h3>
          <p className="news-deck text-sm">
            Change point weights, share tiers, or rank minimums to update scores, charts, and payouts right away — no re-fetch needed.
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

      {/* Share Tiers */}
      <fieldset className="news-rate-card space-y-3">
        <legend className="font-[var(--theme-font-display)] text-base font-bold px-2">Share Tiers &amp; Multiplier Cap</legend>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor={`${idPrefix}-max-mult`} className="text-xs font-medium text-base-content">
              Max Share Multiplier
            </label>
            <input
              id={`${idPrefix}-max-mult`}
              type="number"
              step="0.25"
              min="0"
              value={config.maxMultiplier}
              onChange={e => handleMaxMultiplierChange(e.target.value)}
              className={`input input-bordered input-sm min-h-11 w-32 tabular-nums ${tableControlFocus}`}
            />
          </div>
          <button
            type="button"
            onClick={handleAddTier}
            className={`btn btn-outline btn-sm min-h-11 ${tableControlFocus}`}
          >
            Add Tier
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="table table-sm w-full">
            <thead>
              <tr>
                <th scope="col" className="text-xs">Tier Label</th>
                <th scope="col" className="text-xs">Multiplier</th>
                <th scope="col" className="text-xs">Min Deviation from Mean (%)</th>
                <th scope="col" className="text-xs text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {config.tiers.map((tier, index) => {
                const isZeroTier = !Number.isFinite(tier.minDeviation);
                const deviationPct = isZeroTier ? '' : String(Math.round(tier.minDeviation * 1000) / 10);
                return (
                  <tr key={`${tier.label}-${index}`}>
                    <td>
                      <input
                        type="text"
                        aria-label={`Tier ${index + 1} label`}
                        value={tier.label}
                        onChange={e => handleTierUpdate(index, { label: e.target.value })}
                        className={`input input-bordered input-xs min-h-11 w-24 ${tableControlFocus}`}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        aria-label={`Tier ${index + 1} multiplier`}
                        step="0.05"
                        min="0"
                        value={tier.multiplier}
                        onChange={e => {
                          const parsed = Number(e.target.value);
                          if (Number.isFinite(parsed) && parsed >= 0) {
                            handleTierUpdate(index, { multiplier: parsed });
                          }
                        }}
                        className={`input input-bordered input-xs min-h-11 w-24 tabular-nums ${tableControlFocus}`}
                      />
                    </td>
                    <td>
                      {isZeroTier ? (
                        <span className="text-xs text-base-content/70">Zero score (fallback)</span>
                      ) : (
                        <input
                          type="number"
                          aria-label={`Tier ${index + 1} minimum deviation percent`}
                          step="5"
                          value={deviationPct}
                          onChange={e => {
                            const parsed = Number(e.target.value);
                            if (Number.isFinite(parsed)) {
                              handleTierUpdate(index, { minDeviation: parsed / 100 });
                            }
                          }}
                          className={`input input-bordered input-xs min-h-11 w-28 tabular-nums ${tableControlFocus}`}
                        />
                      )}
                    </td>
                    <td className="text-right">
                      {!isZeroTier && config.tiers.length > 2 ? (
                        <button
                          type="button"
                          onClick={() => handleRemoveTier(index)}
                          aria-label={`Remove tier ${tier.label}`}
                          className={`btn btn-ghost btn-xs min-h-11 text-error ${tableControlFocus}`}
                        >
                          Remove
                        </button>
                      ) : (
                        <span className="text-xs text-base-content/50">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </fieldset>

      {/* Dynamic Faction Rank Floors */}
      <fieldset className="news-rate-card space-y-3">
        <legend className="font-[var(--theme-font-display)] text-base font-bold px-2">Faction Rank Minimum Share Floors</legend>
        <p className="text-xs text-base-content/75">
          Minimum guaranteed share multiplier by faction position (effective shares = max(score tier, rank floor)). Positions are populated dynamically from your faction roster.
        </p>

        {allRankPositions.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {allRankPositions.map(position => {
              const inputId = `${idPrefix}-rank-${position.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
              return (
                <div key={position} className="flex items-center justify-between gap-2 bg-base-100 border border-[var(--theme-separator)] px-3 py-2">
                  <label htmlFor={inputId} className="text-xs font-medium truncate" title={position}>
                    {position}
                  </label>
                  <input
                    id={inputId}
                    type="number"
                    step="0.25"
                    min="0"
                    value={config.rankFloors[position] ?? 0}
                    onChange={e => handleRankFloorChange(position, e.target.value)}
                    className={`input input-bordered input-xs min-h-11 w-24 text-right tabular-nums ${tableControlFocus}`}
                  />
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs italic text-base-content/65">
            No faction roster positions loaded yet. Connect an API key or load a war report to populate your faction’s positions, or add a rank below.
          </p>
        )}

        <div className="flex flex-wrap items-end gap-2 pt-2 border-t border-base-content/10">
          <div className="flex flex-col gap-1">
            <label htmlFor={`${idPrefix}-new-rank`} className="text-xs font-medium">
              Add Custom Rank Position
            </label>
            <input
              id={`${idPrefix}-new-rank`}
              type="text"
              placeholder="e.g. Recruit"
              value={newRankName}
              onChange={e => setNewRankName(e.target.value)}
              className={`input input-bordered input-sm min-h-11 w-48 ${tableControlFocus}`}
            />
          </div>
          <button
            type="button"
            onClick={handleAddRankFloor}
            disabled={!newRankName.trim()}
            className={`btn btn-outline btn-sm min-h-11 ${tableControlFocus}`}
          >
            Add Rank
          </button>
        </div>
      </fieldset>
    </section>
  );
}

export default ScoringRulesPanel;
