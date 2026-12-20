import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const ui: any = await import('../../src/components/war/PayoutFinancialFields.tsx').catch(() => ({}));
const props = { idPrefix: 'fixture', values: { gross: '1000', raPercent: '0', factionPercent: '0', expenses: '0' }, onChange() {}, factionId: 53765 };
const render = (changes = {}) => {
  assert.equal(typeof ui.PayoutFinancialFields, 'function');
  return renderToStaticMarkup(createElement(ui.PayoutFinancialFields, { ...props, ...changes }));
};

test('financial fields expose labeled cash and percentages and hide RA only for authoritative RA identity', () => {
  const other = render();
  for (const label of ['Cache sales', 'RA cut (%)', 'Faction cut (%)', 'War costs']) assert.ok(other.includes(label));
  const own = render({ factionId: 55523 });
  assert.equal(own.includes('RA cut (%)'), false);
  assert.ok(own.includes('Faction cut (%)'));
});

test('invalid numeric drafts remain visible and all financial controls honor frozen state', () => {
  const invalid = render({ values: { ...props.values, gross: '-1' } });
  assert.ok(invalid.includes('value="-1"'));
  assert.ok(invalid.includes('aria-invalid="true"'));
  assert.equal((render({ disabled: true }).match(/<input[^>]*disabled=""/g) ?? []).length, 4);
});

test('cash fields group thousands in drafts and frozen values without rounding large dollars', () => {
  for (const disabled of [false, true]) {
    const html = render({ disabled, values: { ...props.values, gross: '1250000', expenses: '9007199254740991' } });
    assert.ok(html.includes('value="1,250,000"'));
    assert.ok(html.includes('value="9,007,199,254,740,991"'));
  }
  const html = renderToStaticMarkup(createElement(ui.PayoutBonusField, {
    idPrefix: 'member', member: 'Lift', receivesBonus: true, bonusInput: '15000', onToggle() {}, onChange() {},
  }));
  assert.ok(html.includes('value="15,000"'));
});

test('bonus checkbox exposes cash only when enabled, with member-specific accessible label', () => {
  assert.equal(typeof ui.PayoutBonusField, 'function');
  const bonus = (changes = {}) => renderToStaticMarkup(createElement(ui.PayoutBonusField, {
    idPrefix: 'member', member: 'Lift', receivesBonus: false, bonusInput: '0', onToggle() {}, onChange() {}, ...changes,
  }));
  assert.ok(bonus().includes('Add bonus'));
  assert.equal(bonus().includes('Bonus for Lift'), false);
  assert.ok(bonus({ receivesBonus: true }).includes('Bonus for Lift'));
  assert.equal((bonus({ receivesBonus: true, disabled: true }).match(/disabled=""/g) ?? []).length, 2);
});
