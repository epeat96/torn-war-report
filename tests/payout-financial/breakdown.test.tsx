import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { calculateFinancialPayout } from '../../src/lib/payout-calculation';
const ui: any = await import('../../src/components/war/PayoutFinancialBreakdown.tsx').catch(() => ({}));

test('breakdown discloses custom cut label, fallback base, ordered cash deductions, bonuses and final remainder', () => {
  assert.equal(typeof ui.PayoutFinancialBreakdown, 'function');
  const breakdown = calculateFinancialPayout(
    53765,
    [{ attackerId: 1, member: 'Lift', effectiveShares: 1 }],
    { version: 1, grossCash: 1000, expensesCash: 100, customCutBasisPoints: 5000, customCutLabel: 'Alliance cut', factionBasisPoints: 5000 },
    [{ memberId: 1, shares: 1, enabled: true, receivesBonus: true, bonusCash: 10 }],
    'after-expenses',
  );
  const html = renderToStaticMarkup(createElement(ui.PayoutFinancialBreakdown, { breakdown }));
  for (const text of [
    'Cache sales',
    'War costs',
    'Alliance cut (50%)',
    'Faction cut',
    'after Alliance cut',
    '$225',
    'Bonuses',
    '$10',
    'Cash for shares',
    '$215',
    'Each share',
    'Total payouts',
  ]) assert.ok(html.includes(text), text);
  assert.equal(html.includes('RA cut'), false);
  assert.equal(html.includes('<input'), false);
});

test('breakdown omits custom cut line when customCutCash is zero', () => {
  const breakdown = calculateFinancialPayout(
    55523,
    [{ attackerId: 1, member: 'Lift', effectiveShares: 1 }],
    { version: 1, grossCash: 1000, expensesCash: 0, customCutBasisPoints: 0, customCutLabel: 'Alliance cut', factionBasisPoints: 1000 },
    [{ memberId: 1, shares: 1, enabled: true, receivesBonus: false, bonusCash: 0 }],
    'after-expenses',
  );
  const html = renderToStaticMarkup(createElement(ui.PayoutFinancialBreakdown, { breakdown }));
  assert.equal(html.includes('Alliance cut'), false);
  assert.equal(html.includes('Custom cut'), false);
  assert.ok(html.includes('Faction cut (10%)'));
});
