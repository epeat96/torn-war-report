import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const ui: any = await import('../../src/components/war/PayoutFinancialFields.tsx').catch(() => ({}));
const props = {
  idPrefix: 'fixture',
  values: {
    gross: '1000',
    expenses: '0',
    factionPercent: '0',
    customCutPercent: '0',
    customCutLabel: '',
    preferredFactionBase: 'after-expenses',
  },
  onChange() {},
  factionId: 53765,
};
const render = (changes = {}) => {
  assert.equal(typeof ui.PayoutFinancialFields, 'function');
  return renderToStaticMarkup(createElement(ui.PayoutFinancialFields, { ...props, ...changes }));
};

test('financial fields expose generic controls for every faction including former hardcoded id 55523', () => {
  for (const factionId of [53765, 55523, 12345]) {
    const html = render({ factionId });
    for (const label of [
      'Cache sales ($)',
      'War costs ($)',
      'Faction cut (%)',
      'Faction cut base',
      'After expenses',
      'Gross',
      'Custom / Alliance cut',
    ]) {
      assert.ok(html.includes(label), `Missing "${label}" for faction ${factionId}`);
    }
    assert.equal(html.includes('RA cut'), false);
  }
});

test('custom cut label input updates the percentage field label when provided', () => {
  const html = render({ values: { ...props.values, customCutLabel: 'Coalition tax', customCutPercent: '5' } });
  assert.ok(html.includes('value="Coalition tax"'));
  assert.ok(html.includes('Coalition tax (%)'));
});

test('invalid numeric drafts remain visible and all financial controls honor disabled state', () => {
  const invalid = render({ values: { ...props.values, gross: '-1', customCutPercent: '120' } });
  assert.ok(invalid.includes('value="-1"'));
  assert.ok(invalid.includes('value="120"'));
  assert.equal((invalid.match(/aria-invalid="true"/g) ?? []).length, 2);
  const disabledHtml = render({ disabled: true });
  assert.equal((disabledHtml.match(/<(?:input|select)[^>]*disabled=""/g) ?? []).length, 6);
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
