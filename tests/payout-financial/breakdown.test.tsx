import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { calculateFinancialPayout } from '../../src/lib/payout-calculation';
const ui: any = await import('../../src/components/war/PayoutFinancialBreakdown.tsx').catch(() => ({}));
test('breakdown discloses actual fallback base, ordered cash deductions, bonuses and final remainder', () => {
  assert.equal(typeof ui.PayoutFinancialBreakdown, 'function');
  const breakdown = calculateFinancialPayout(53765, [{ attackerId: 1, member: 'Lift', effectiveShares: 1 }],
    { version: 1, grossCash: 1000, expensesCash: 100, raBasisPoints: 5000, factionBasisPoints: 5000 },
    [{ memberId: 1, shares: 1, enabled: true, receivesBonus: true, bonusCash: 10 }], 'after-expenses');
  const html = renderToStaticMarkup(createElement(ui.PayoutFinancialBreakdown, { breakdown }));
  for (const text of ['Cache sales', 'War costs', 'RA cut', 'Faction cut', 'after the RA cut', '$225', 'Bonuses', '$10', 'Cash for shares', '$215', 'Each share', 'Total payouts']) assert.ok(html.includes(text), text);
  assert.equal(html.includes('<input'), false);
});
