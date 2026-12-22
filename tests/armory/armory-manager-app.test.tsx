import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { ArmoryInventoryTable } from '../../src/components/armory/ArmoryInventoryTable';
import {
  ArmoryManagerApp,
  TORN_ARMORY_KEY_CREATE_URL,
  formatArmoryErrorMessage,
  shouldAutoFetchArmory,
} from '../../src/components/armory/ArmoryManagerApp';
import { MemberBalancesTable } from '../../src/components/armory/MemberBalancesTable';
import { normalizeArmoryData } from '../../src/lib/armory';
import { TornApiError } from '../../src/lib/torn-client';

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

function makeSingleItemSnapshot() {
  return normalizeArmoryData({
    armoryPayload: {
      weapons: [
        {
          ID: 399,
          name: 'Armalite M-15A4',
          quantity: 1,
          available: 1,
          loaned: 0,
        },
      ],
    },
    balancePayload: {
      balance: {
        faction: { money: 10_000_000, points: 50 },
        members: [
          { id: 101, username: 'Vesper', money: 5_000_000, points: 25 },
        ],
      },
    },
    marketValues: new Map([[399, 25_000_000]]),
    factionId: 91000,
    factionName: 'Noir Syndicate',
    fetchedAt: '2026-12-20T12:00:00.000Z',
    extraWarnings: ['Single advisory note'],
  });
}

test('ArmoryManagerApp disconnected SSR view uses plain-English copy, mobile-safe input layout, layout-agnostic privacy card, and GET-leak guards', () => {
  const html = renderToStaticMarkup(<ArmoryManagerApp />);

  assert.match(html, /Faction Armory Manager/);
  assert.match(html, /Browser-Only Privacy Guarantee/);
  assert.match(html, /Fetch Armory Data/);
  assert.match(html, /Create a ready-made Torn API key/);
  assert.match(html, /Uses the same Torn API key as War Report/);
  assert.match(html, /Use the ready-made key link to create one/);
  assert.equal(html.includes(TORN_ARMORY_KEY_CREATE_URL.replace(/&/g, '&amp;')), true);

  // No jargon, no directional copy, and no redundant folio nav link
  assert.doesNotMatch(html, /key store/i);
  assert.doesNotMatch(html, /\(AA\)/);
  assert.doesNotMatch(html, /on the left/i);
  assert.doesNotMatch(html, /Ranked War Dispatch/);

  // Privacy card should sit cleanly without justify-between vertical void
  const asideMatch = html.match(/<aside[^>]*aria-label="API key privacy notice"[^>]*>/i);
  assert.ok(asideMatch, 'Privacy notice aside should be rendered');
  assert.equal(/justify-between/.test(asideMatch[0]), false, 'Privacy card should not use justify-between');

  // Guard against native GET submit leakage: POST form + no name attribute on password input + mobile full-width input classes
  assert.match(html, /<form[^>]*method="post"/i);
  const passwordInputMatch = html.match(/<input[^>]*type="password"[^>]*>/i);
  assert.ok(passwordInputMatch, 'API key password input should be rendered');
  assert.equal(/\bname="/i.test(passwordInputMatch[0]), false, 'API key input must omit name attribute to prevent GET query leakage');
  assert.match(passwordInputMatch[0], /\bw-full\b/);
  assert.match(passwordInputMatch[0], /\bmin-w-0\b/);
  assert.match(passwordInputMatch[0], /\bflex-1\b/);

  // Remember API key checkbox must be disabled when input is empty
  const checkboxMatch = html.match(/<input[^>]*type="checkbox"[^>]*>/i);
  assert.ok(checkboxMatch, 'Remember API key checkbox should be rendered');
  assert.match(checkboxMatch[0], /\bdisabled=""|\bdisabled(?:\s|>)/i);
});

test('ArmoryManagerApp loaded snapshot collapses setup form into compact bar and renders KPI strip, tabs, filters, warnings, and Excel export CTA', () => {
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

  // Setup form collapses automatically once loaded, with a toggle button to expand anytime
  assert.match(html, /Change API Key/);
  assert.match(html, /aria-expanded="false"/);
  assert.doesNotMatch(html, /<form[^>]*aria-label="Fetch Torn faction armory data"/i);
  assert.doesNotMatch(html, /Browser-Only Privacy Guarantee/);
  assert.doesNotMatch(html, /Ranked War Dispatch/);

  // KPI strip labels & formatted figures
  assert.match(html, /Total Armory Worth/);
  assert.match(html, /\$266,000,000/);
  assert.match(html, /Faction Balance/);
  assert.match(html, /\$750,000,000/);
  assert.match(html, /Member Balances/);
  assert.match(html, /\$22,000,000/);
  assert.match(html, /Total Items/);
  assert.match(html, /Loaned Items/);

  // Plural counts
  assert.match(html, /2 Unique Items · 204 Total Units · 2 Currently Loaned/);
  assert.match(html, /Showing 2 unique items \(204 total units\)/);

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
  assert.match(html, /Data Note \(1\)/);
  assert.match(html, /Sample advisory note for verification/);
});

test('ArmoryManagerApp allows expanding setup form while loaded and uses singular grammar for single-item snapshots', () => {
  const singleSnapshot = makeSingleItemSnapshot();
  const html = renderToStaticMarkup(
    <ArmoryManagerApp
      initialSnapshot={singleSnapshot}
      initialSetupExpanded={true}
    />,
  );

  assert.match(html, /Hide API Key Form/);
  assert.match(html, /aria-expanded="true"/);
  assert.match(html, /<form[^>]*aria-label="Fetch Torn faction armory data"/i);
  assert.match(html, /1 Unique Item · 1 Total Unit · 0 Currently Loaned/);
  assert.match(html, /Showing 1 unique item \(1 total unit\)/);
});

test('ArmoryInventoryTable and MemberBalancesTable use singular/plural grammar and sticky first column with solid theme backgrounds', () => {
  const singleSnapshot = makeSingleItemSnapshot();
  const multiSnapshot = makeFixtureSnapshot();

  const inventoryHtml = renderToStaticMarkup(
    <ArmoryInventoryTable
      items={singleSnapshot.items}
      showCategoryColumn={true}
      sortKey="totalValue"
      sortDirection="desc"
      onSortChange={() => {}}
      hasActiveFilters={false}
      onClearFilters={() => {}}
    />,
  );

  assert.match(inventoryHtml, /sticky left-0 z-20[^"]*bg-\[var\(--theme-surface-panel\)\]/);
  assert.match(inventoryHtml, /<th scope="row" class="sticky left-0 z-10[^"]*bg-\[var\(--theme-surface-panel\)\] group-hover:bg-\[var\(--theme-surface-raised\)\]/);
  assert.doesNotMatch(inventoryHtml, /bg-base-300\/60/);

  const singleBalanceHtml = renderToStaticMarkup(
    <MemberBalancesTable
      members={singleSnapshot.memberBalances}
      balanceAvailable={true}
      sortKey="money"
      sortDirection="desc"
      onSortChange={() => {}}
      hasSearch={false}
      onClearSearch={() => {}}
    />,
  );

  assert.match(singleBalanceHtml, /Total \(1 member\)/);
  assert.doesNotMatch(singleBalanceHtml, /1 members/);
  assert.match(singleBalanceHtml, /sticky left-0 z-20[^"]*bg-\[var\(--theme-surface-panel\)\]/);
  assert.match(singleBalanceHtml, /<th scope="row" class="sticky left-0 z-10[^"]*bg-\[var\(--theme-surface-panel\)\] group-hover:bg-\[var\(--theme-surface-raised\)\]/);
  assert.match(singleBalanceHtml, /sticky left-0 z-10[^"]*bg-\[var\(--theme-surface-raised\)\]/);

  const multiBalanceHtml = renderToStaticMarkup(
    <MemberBalancesTable
      members={multiSnapshot.memberBalances}
      balanceAvailable={true}
      sortKey="money"
      sortDirection="desc"
      onSortChange={() => {}}
      hasSearch={false}
      onClearSearch={() => {}}
    />,
  );

  assert.match(multiBalanceHtml, /Total \(2 members\)/);
});

test('ArmoryManagerApp auto-fetch guard connects only when a key is stored and no initialSnapshot is present', () => {
  assert.equal(shouldAutoFetchArmory({ storedApiKey: null, hasInitialSnapshot: false }), false);
  assert.equal(shouldAutoFetchArmory({ storedApiKey: '   ', hasInitialSnapshot: false }), false);
  assert.equal(shouldAutoFetchArmory({ storedApiKey: 'SAVED_KEY_123456', hasInitialSnapshot: true }), false);
  assert.equal(shouldAutoFetchArmory({ storedApiKey: 'SAVED_KEY_123456', hasInitialSnapshot: false }), true);
  assert.equal(shouldAutoFetchArmory({ storedApiKey: 'SAVED_KEY_123456' }), true);
});

test('ArmoryManagerApp keeps connected faction identity consistent when session is hydrated before snapshot loads', () => {
  const html = renderToStaticMarkup(
    <ArmoryManagerApp
      initialSession={{
        userId: 101,
        userName: 'Vesper',
        factionId: 91000,
        factionName: 'Noir Syndicate',
      }}
    />,
  );

  assert.match(html, /Noir Syndicate/);
  assert.match(html, /Faction #91000/);
  assert.match(html, /Connected: Vesper/);
  assert.doesNotMatch(html, /Not connected/);
});

test('ArmoryManagerApp formats permission and invalid-key errors in plain English and explains that a saved War Report key is kept on permission errors', () => {
  const permErr = new TornApiError('Missing faction access', {
    kind: 'no_faction_access',
    code: 7,
  });
  const autoPermMessage = formatArmoryErrorMessage(permErr, { isAutoConnect: true });
  assert.match(autoPermMessage, /Armory or Vault access/i);
  assert.match(autoPermMessage, /kept/i);
  assert.doesNotMatch(autoPermMessage, /localStorage|sessionStorage|IndexedDB|hydration|payload/i);

  const invalidErr = new TornApiError('Invalid key', {
    kind: 'invalid_key',
    code: 2,
  });
  const autoInvalidMessage = formatArmoryErrorMessage(invalidErr, { isAutoConnect: true });
  assert.match(autoInvalidMessage, /no longer works/i);
  assert.match(autoInvalidMessage, /Forget Key/i);
  assert.doesNotMatch(autoInvalidMessage, /localStorage|sessionStorage|IndexedDB|hydration|payload/i);
});
