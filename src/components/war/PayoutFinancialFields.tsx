import type { PreferredFactionBase } from '../../lib/payout-calculation';
import { parseCashInput, parsePercentInput } from '../../lib/payout-financial-input';
import { PayoutNumberInput } from './PayoutNumberInput';

export interface FinancialFieldValues {
  gross: string;
  expenses: string;
  factionPercent: string;
  customCutPercent: string;
  customCutLabel: string;
  preferredFactionBase: PreferredFactionBase;
}

export const DEFAULT_FINANCIAL_FIELD_VALUES: FinancialFieldValues = {
  gross: '0',
  expenses: '0',
  factionPercent: '0',
  customCutPercent: '0',
  customCutLabel: '',
  preferredFactionBase: 'after-expenses',
};

const invalidInput = (value: string, percent = false) => {
  try { (percent ? parsePercentInput : parseCashInput)(value); return false; } catch { return true; }
};

export function PayoutFinancialFields({
  idPrefix,
  values,
  onChange,
  disabled = false,
  describedBy,
}: {
  idPrefix: string;
  values: FinancialFieldValues;
  onChange: (values: FinancialFieldValues) => void;
  factionId?: number;
  disabled?: boolean;
  describedBy?: string;
}) {
  const numericField = (
    key: 'gross' | 'expenses' | 'factionPercent' | 'customCutPercent',
    label: string,
    percent = false,
  ) => (
    <label className="flex min-w-0 flex-col gap-1 text-sm" htmlFor={`${idPrefix}-${key}`}>
      <span>{label}</span>
      <PayoutNumberInput
        id={`${idPrefix}-${key}`}
        percent={percent}
        aria-invalid={invalidInput(values[key], percent) || undefined}
        aria-describedby={describedBy}
        placeholder="0"
        className="input input-bordered input-sm w-full text-right"
        disabled={disabled}
        value={values[key]}
        onChange={value => onChange({ ...values, [key]: value })}
      />
    </label>
  );

  const customLabel = values.customCutLabel.trim() || 'Custom / Alliance cut';

  return (
    <fieldset disabled={disabled} className="mb-4 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <legend className="mb-2 text-sm font-bold">War money</legend>
      {numericField('gross', 'Cache sales ($)')}
      {numericField('expenses', 'War costs ($)')}
      {numericField('factionPercent', 'Faction cut (%)', true)}
      <label className="flex min-w-0 flex-col gap-1 text-sm" htmlFor={`${idPrefix}-preferredFactionBase`}>
        <span>Faction cut base</span>
        <select
          id={`${idPrefix}-preferredFactionBase`}
          aria-describedby={describedBy}
          className="select select-bordered select-sm w-full"
          disabled={disabled}
          value={values.preferredFactionBase}
          onChange={event =>
            onChange({
              ...values,
              preferredFactionBase: event.target.value === 'gross' ? 'gross' : 'after-expenses',
            })
          }
        >
          <option value="after-expenses">After expenses</option>
          <option value="gross">Gross</option>
        </select>
      </label>
      <label className="flex min-w-0 flex-col gap-1 text-sm" htmlFor={`${idPrefix}-customCutLabel`}>
        <span>Custom cut label</span>
        <input
          id={`${idPrefix}-customCutLabel`}
          type="text"
          aria-describedby={describedBy}
          placeholder="Custom / Alliance cut"
          className="input input-bordered input-sm w-full"
          disabled={disabled}
          value={values.customCutLabel}
          onChange={event => onChange({ ...values, customCutLabel: event.target.value })}
        />
      </label>
      {numericField('customCutPercent', `${customLabel} (%)`, true)}
    </fieldset>
  );
}

export function PayoutBonusField({
  idPrefix,
  member,
  receivesBonus,
  bonusInput,
  onToggle,
  onChange,
  disabled = false,
  reserveSpace = false,
}: {
  idPrefix: string;
  member: string;
  receivesBonus: boolean;
  bonusInput: string;
  onToggle: () => void;
  onChange: (value: string) => void;
  disabled?: boolean;
  reserveSpace?: boolean;
}) {
  return (
    <div className="payout-bonus-control flex min-w-0 flex-col gap-2 text-xs">
      <label htmlFor={`${idPrefix}-bonus-enabled`} className="payout-bonus-toggle flex items-center gap-2">
        <input
          id={`${idPrefix}-bonus-enabled`}
          type="checkbox"
          className="checkbox checkbox-primary checkbox-sm"
          aria-label={`Add bonus for ${member}`}
          checked={receivesBonus}
          disabled={disabled}
          onChange={onToggle}
        />
        <span>Add bonus</span>
      </label>
      <div className={reserveSpace ? 'payout-bonus-slot' : undefined}>
        {receivesBonus && (
          <label htmlFor={`${idPrefix}-bonus-cash`} className="flex min-w-0 flex-col gap-1">
            <span className={reserveSpace ? 'sr-only' : undefined}>Bonus ($)</span>
            <PayoutNumberInput
              id={`${idPrefix}-bonus-cash`}
              aria-label={`Bonus for ${member}`}
              aria-invalid={invalidInput(bonusInput) || undefined}
              className="input input-bordered input-sm w-full text-right"
              value={bonusInput}
              disabled={disabled}
              onChange={onChange}
            />
          </label>
        )}
      </div>
    </div>
  );
}
