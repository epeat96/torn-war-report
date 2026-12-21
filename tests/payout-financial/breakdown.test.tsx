import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { calculateFinancialPayout } from '../../src/lib/payout-calculation';
const ui: any = await import('../../src/components/war/PayoutFinancialBreakdown.tsx').catch(() => ({}));

test('breakdown discloses single-faction net cash, fallback base, ordered deductions, bonuses and final remainder', () => {
  assert.equal(typeof ui.PayoutFinancialBreakdown, 'function');
  const breakdown = calculateFinancialPayout(
    53765,
    [{ attackerId: 1, member: 'Lift', validScore: 10 }],
    { version: 1, grossCash: 1000, expensesCash: 600, factionBasisPoints: 5000 },
    [{ memberId: 1, weight: 10, enabled: true, receivesBonus: true, bonusCash: 10 }],
    'gross',
  );
  const html = renderToStaticMarkup(createElement(ui.PayoutFinancialBreakdown, { breakdown }));
  for (const text of [
    'Cache sales',
    'War costs',
    'Net after costs',
    'Faction cut (50%)',
    'after expenses',
    '$200',
    'Bonuses',
    '$10',
    'Member payout pool',
    '$190',
    'Per score point',
    'Total payouts',
  ]) assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /RA cut|alliance|Custom cut|Each share/i);
  assert.equal(html.includes('<input'), false);
});

test('breakdown omits war costs and net lines when expenses are zero', () => {
  const breakdown = calculateFinancialPayout(
    55523,
    [{ attackerId: 1, member: 'Lift', validScore: 10 }],
    { version: 1, grossCash: 1000, expensesCash: 0, factionBasisPoints: 1000 },
    [{ memberId: 1, weight: 10, enabled: true, receivesBonus: false, bonusCash: 0 }],
    'after-expenses',
  );
  const html = renderToStaticMarkup(createElement(ui.PayoutFinancialBreakdown, { breakdown }));
  assert.equal(html.includes('War costs'), false);
  assert.equal(html.includes('Net after costs'), false);
  assert.doesNotMatch(html, /alliance|Custom cut/i);
  assert.ok(html.includes('Faction cut (10%)'));
});
