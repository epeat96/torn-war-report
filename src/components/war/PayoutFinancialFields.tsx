import { parseCashInput, parsePercentInput } from '../../lib/payout-financial-input';
import { PayoutNumberInput } from './PayoutNumberInput';

export interface FinancialFieldValues { gross: string; raPercent: string; factionPercent: string; expenses: string }
const invalidInput = (value: string, percent = false) => {
  try { (percent ? parsePercentInput : parseCashInput)(value); return false; } catch { return true; }
};

export function PayoutFinancialFields({ idPrefix, values, onChange, factionId, disabled = false, describedBy }: {
  idPrefix: string;
  values: FinancialFieldValues;
  onChange: (values: FinancialFieldValues) => void;
  factionId: number;
  disabled?: boolean;
  describedBy?: string;
}) {
  const field = (key: keyof FinancialFieldValues, label: string, percent = false) => (
    <label className="flex min-w-0 flex-col gap-1 text-sm" htmlFor={`${idPrefix}-${key}`}>
      <span>{label}</span>
      <PayoutNumberInput id={`${idPrefix}-${key}`} percent={percent}
        aria-invalid={invalidInput(values[key], percent) || undefined} aria-describedby={describedBy} placeholder={key === 'gross' ? '0' : undefined}
        className="input input-bordered input-sm w-full text-right" disabled={disabled}
        value={values[key]} onChange={value => onChange({ ...values, [key]: value })} />
    </label>
  );
  return <fieldset disabled={disabled} className="mb-4 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
    <legend className="mb-2 text-sm font-bold">War money</legend>
    {field('gross', 'Cache sales ($)')}
    {factionId !== 55523 && field('raPercent', 'RA cut (%)', true)}
    {field('factionPercent', 'Faction cut (%)', true)}
    {field('expenses', 'War costs ($)')}
  </fieldset>;
}

export function PayoutBonusField({ idPrefix, member, receivesBonus, bonusInput, onToggle, onChange, disabled = false, reserveSpace = false }: {
  idPrefix: string;
  member: string;
  receivesBonus: boolean;
  bonusInput: string;
  onToggle: () => void;
  onChange: (value: string) => void;
  disabled?: boolean;
  reserveSpace?: boolean;
}) {
  return <div className="payout-bonus-control flex min-w-0 flex-col gap-2 text-xs">
    <label htmlFor={`${idPrefix}-bonus-enabled`} className="payout-bonus-toggle flex items-center gap-2">
      <input id={`${idPrefix}-bonus-enabled`} type="checkbox" className="checkbox checkbox-primary checkbox-sm"
        aria-label={`Add bonus for ${member}`} checked={receivesBonus} disabled={disabled} onChange={onToggle} />
      <span>Add bonus</span>
    </label>
    <div className={reserveSpace ? 'payout-bonus-slot' : undefined}>
    {receivesBonus && <label htmlFor={`${idPrefix}-bonus-cash`} className="flex min-w-0 flex-col gap-1">
      <span className={reserveSpace ? 'sr-only' : undefined}>Bonus ($)</span>
      <PayoutNumberInput id={`${idPrefix}-bonus-cash`} aria-label={`Bonus for ${member}`}
        aria-invalid={invalidInput(bonusInput) || undefined} className="input input-bordered input-sm w-full text-right"
        value={bonusInput} disabled={disabled} onChange={onChange} />
    </label>}
    </div>
  </div>;
}
