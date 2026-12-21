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
    preferredFactionBase: 'after-expenses',
  },
  onChange() {},
  factionId: 53765,
};
const render = (changes = {}) => {
  assert.equal(typeof ui.PayoutFinancialFields, 'function');
  return renderToStaticMarkup(createElement(ui.PayoutFinancialFields, { ...props, ...changes }));
};

test('financial fields expose single-faction Gross/Expenses/Faction controls with no alliance or RA cuts', () => {
  for (const factionId of [53765, 55523, 12345]) {
    const html = render({ factionId });
    for (const label of [
      'Cache sales ($)',
      'War costs ($)',
      'Faction cut (%)',
      'Faction cut base',
      'After expenses',
      'Gross',
    ]) {
      assert.ok(html.includes(label), `Missing "${label}" for faction ${factionId}`);
    }
    assert.doesNotMatch(html, /RA cut|alliance|Custom cut/i);
  }
});

test('invalid numeric drafts remain visible and all financial controls honor disabled state', () => {
  const invalid = render({ values: { ...props.values, gross: '-1', factionPercent: '120' } });
  assert.ok(invalid.includes('value="-1"'));
  assert.ok(invalid.includes('value="120"'));
  assert.equal((invalid.match(/aria-invalid="true"/g) ?? []).length, 2);
  const disabledHtml = render({ disabled: true });
  assert.equal((disabledHtml.match(/<(?:input|select)[^>]*disabled=""/g) ?? []).length, 4);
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
