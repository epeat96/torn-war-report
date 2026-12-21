import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  ArmoryManagerApp,
  TORN_ARMORY_KEY_CREATE_URL,
} from '../../src/components/armory/ArmoryManagerApp';
import { normalizeArmoryData } from '../../src/lib/armory';

function makeFixtureSnapshot() {
  return normalizeArmoryData({
    armoryPayload: {
      weapons: [
        {
          ID: 399,
          name: 'Armalite M-15A4',
          quantity: 4,
          available: 2,
          loaned: 2,
          loaned_to: '101,102',
        },
      ],
      drugs: [
        { ID: 206, name: 'Xanax', quantity: 200 },
      ],
    },
    balancePayload: {
      balance: {
        faction: { money: 750_000_000, points: 2_500 },
        members: [
          { id: 101, username: 'Vesper', money: 25_000_000, points: 100 },
          { id: 102, username: 'Marlowe', money: -3_000_000, points: 0 },
        ],
      },
    },
    marketValues: new Map([
      [399, 25_000_000],
      [206, 830_000],
    ]),
    factionId: 91000,
    factionName: 'Noir Syndicate',
    fetchedAt: '2026-12-20T12:00:00.000Z',
    extraWarnings: ['Sample advisory note for verification'],
  });
}

test('ArmoryManagerApp disconnected SSR view guards form against GET leakage, disables remember checkbox until key entered, and renders privacy notice & Torn key helper link', () => {
  const html = renderToStaticMarkup(<ArmoryManagerApp />);

  assert.match(html, /Faction Armory Manager/);
  assert.match(html, /Browser-Only Privacy Guarantee/);
  assert.match(html, /Fetch Armory Data/);
  assert.match(html, /Create pre-filled Torn API key/);
  assert.equal(html.includes(TORN_ARMORY_KEY_CREATE_URL.replace(/&/g, '&amp;')), true);

  // Guard against native GET submit leakage: POST form + no name attribute on password input
  assert.match(html, /<form[^>]*method="post"/i);
  const passwordInputMatch = html.match(/<input[^>]*type="password"[^>]*>/i);
  assert.ok(passwordInputMatch, 'API key password input should be rendered');
  assert.equal(/\bname="/i.test(passwordInputMatch[0]), false, 'API key input must omit name attribute to prevent GET query leakage');

  // Remember API key checkbox must be disabled when input is empty
  const checkboxMatch = html.match(/<input[^>]*type="checkbox"[^>]*>/i);
  assert.ok(checkboxMatch, 'Remember API key checkbox should be rendered');
  assert.match(checkboxMatch[0], /\bdisabled=""|\bdisabled(?:\s|>)/i);
});

test('ArmoryManagerApp loaded snapshot renders KPI strip, all categorized tabs, loan filters, borrower names, warnings, and Excel export CTA', () => {
  const snapshot = makeFixtureSnapshot();
  const html = renderToStaticMarkup(
    <ArmoryManagerApp
      initialSnapshot={snapshot}
      initialSession={{
        userId: 101,
        userName: 'Vesper',
        factionId: 91000,
        factionName: 'Noir Syndicate',
      }}
    />,
  );

  // KPI strip labels & formatted figures
  assert.match(html, /Total Armory Worth/);
  assert.match(html, /\$266,000,000/);
  assert.match(html, /Faction Balance/);
  assert.match(html, /\$750,000,000/);
  assert.match(html, /Member Balances/);
  assert.match(html, /\$22,000,000/);
  assert.match(html, /Total Items/);
  assert.match(html, /Loaned Items/);

  // Categorized tabs
  for (const label of [
    'All',
    'Weapons',
    'Armor',
    'Drugs',
    'Boosters',
    'Medical',
    'Temporary',
    'Caches',
    'Cesium',
    'Member Balances',
  ]) {
    assert.ok(html.includes(`>${label}<`), `Expected tab label "${label}" to be rendered`);
  }

  // Filters, items, borrowers, warnings, and Excel export button
  assert.match(html, /Loan Status Filter/);
  assert.match(html, /Export Armory Excel \(\.xlsx\)/);
  assert.match(html, /Armalite M-15A4/);
  assert.match(html, /Vesper \[101\], Marlowe \[102\]/);
  assert.match(html, /Xanax/);
  assert.match(html, /Sample advisory note for verification/);
});
