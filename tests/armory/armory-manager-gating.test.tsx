import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  ArmoryManagerApp,
  shouldAutoFetchArmory,
} from '../../src/components/armory/ArmoryManagerApp';
import { normalizeArmoryData } from '../../src/lib/armory';

const FORBIDDEN_JARGON_REGEX =
  /\b(IndexedDB|localStorage|sessionStorage|Local DB|Persisted|payload|hydration|API v1|API v2)\b|\(AA\)/i;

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
      drugs: [{ ID: 206, name: 'Xanax', quantity: 200 }],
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
    fetchedAt: '2026-12-22T12:00:00.000Z',
  });
}

test('shouldAutoFetchArmory blocks auto-fetch when armoryTrackingEnabled is false and allows it when true with a stored key', () => {
  assert.equal(
    shouldAutoFetchArmory({
      storedApiKey: 'SAVED_KEY_123456',
      hasInitialSnapshot: false,
      armoryTrackingEnabled: false,
    }),
    false,
  );
  assert.equal(
    shouldAutoFetchArmory({
      storedApiKey: 'SAVED_KEY_123456',
      armoryTrackingEnabled: false,
    }),
    false,
  );
  assert.equal(
    shouldAutoFetchArmory({
      storedApiKey: 'SAVED_KEY_123456',
      hasInitialSnapshot: false,
      armoryTrackingEnabled: true,
    }),
    true,
  );
  assert.equal(
    shouldAutoFetchArmory({
      storedApiKey: 'SAVED_KEY_123456',
      hasInitialSnapshot: true,
      armoryTrackingEnabled: true,
    }),
    false,
  );
  assert.equal(
    shouldAutoFetchArmory({
      storedApiKey: '   ',
      hasInitialSnapshot: false,
      armoryTrackingEnabled: true,
    }),
    false,
  );
  assert.equal(
    shouldAutoFetchArmory({
      storedApiKey: null,
      hasInitialSnapshot: false,
      armoryTrackingEnabled: true,
    }),
    false,
  );
});

test('ArmoryManagerApp renders calm disabled card, hides connect form, and uses zero technical jargon when tracking is OFF', () => {
  const html = renderToStaticMarkup(<ArmoryManagerApp />);

  // Calm disabled card with plain-English explanation and 44px-tall primary CTA
  assert.match(html, /Armory Status &amp; History Tracking Is Turned Off/);
  assert.match(html, /keep War Reports light and fast/i);
  assert.match(html, /No armory requests are sent to Torn until you turn it on/i);

  const enableBtnMatch = html.match(
    /<button[^>]*class="[^"]*btn-primary[^"]*min-h-11[^"]*"[^>]*>(?:(?!<\/button>)[\s\S])*?Turn On Armory Tracking(?:(?!<\/button>)[\s\S])*?<\/button>/,
  );
  assert.ok(
    enableBtnMatch,
    'Expected primary Turn On Armory Tracking button with min-h-11 touch target',
  );

  // Browser saving note is surfaced when browser saving is off
  assert.match(html, /browser saving/i);

  // API key form and duplicate tracking controls are hidden while tracking is OFF
  assert.doesNotMatch(html, /<form[^>]*aria-label="Fetch Torn faction armory data"/i);
  assert.doesNotMatch(html, /Enable Armory Status &amp; History Tracking/);
  assert.doesNotMatch(
    html,
    /Also turn on browser saving \(required to load full armory history\)/,
  );

  // Post-login disable button should not render while tracking is already off
  assert.doesNotMatch(html, /Turn Off Armory Tracking/);

  // Plain-English copy policy
  assert.doesNotMatch(html, FORBIDDEN_JARGON_REGEX);
});

test('ArmoryManagerApp renders inline browser-saving companion prompt, accurate ON-state copy, and single folio off toggle when tracking is ON before connecting', () => {
  const html = renderToStaticMarkup(
    <ArmoryManagerApp
      initialArmoryTrackingEnabled={true}
      initialStorageOptedIn={false}
    />,
  );

  // Disabled card is gone once tracking is enabled
  assert.doesNotMatch(html, /Armory Status &amp; History Tracking Is Turned Off/);

  // Folio bar offers a 44px-friendly Turn Off Armory Tracking control, with no duplicate checkbox in the form
  const offBtnMatch = html.match(
    /<button[^>]*class="[^"]*min-h-11[^"]*"[^>]*>(?:(?!<\/button>)[\s\S])*?Turn Off Armory Tracking(?:(?!<\/button>)[\s\S])*?<\/button>/,
  );
  assert.ok(offBtnMatch, 'Expected Turn Off Armory Tracking button with min-h-11 touch target');
  assert.doesNotMatch(html, /Enable Armory Status &amp; History Tracking/);
  assert.match(
    html,
    /Armory status and history tracking is on\. Turn it off anytime to skip armory calls\./,
  );

  // Inline browser-saving companion prompt is shown in setup panel
  assert.match(
    html,
    /Also turn on browser saving \(required to load full armory history\)/,
  );
  assert.match(
    html,
    /Saves armory history in this browser so you only do the full load once\./,
  );

  assert.doesNotMatch(html, FORBIDDEN_JARGON_REGEX);
});

test('ArmoryManagerApp renders History & Reconciliation tab and persistence gate when snapshot is loaded with tracking enabled', () => {
  const snapshot = makeFixtureSnapshot();

  const defaultTabHtml = renderToStaticMarkup(
    <ArmoryManagerApp
      initialSnapshot={snapshot}
      initialSession={{
        userId: 101,
        userName: 'Vesper',
        factionId: 91000,
        factionName: 'Noir Syndicate',
      }}
      initialArmoryTrackingEnabled={true}
      initialStorageOptedIn={false}
    />,
  );

  assert.ok(
    defaultTabHtml.includes('>History &amp; Reconciliation<'),
    'Expected History & Reconciliation tab to render when snapshot is loaded and tracking is enabled',
  );
  assert.match(defaultTabHtml, /Turn Off Armory Tracking/);
  assert.doesNotMatch(defaultTabHtml, FORBIDDEN_JARGON_REGEX);

  // History tab with browser saving OFF renders persistence gate inside tab panel
  const historyGateHtml = renderToStaticMarkup(
    <ArmoryManagerApp
      initialSnapshot={snapshot}
      initialSession={{
        userId: 101,
        userName: 'Vesper',
        factionId: 91000,
        factionName: 'Noir Syndicate',
      }}
      initialArmoryTrackingEnabled={true}
      initialStorageOptedIn={false}
      initialTab="history"
    />,
  );

  assert.match(historyGateHtml, /Armory History &amp; Reconciliation/);
  assert.match(historyGateHtml, /Turn On Browser Saving/);
  assert.match(historyGateHtml, /Load All Historical Data/);
  // Inventory loan-status filter bar should be hidden when viewing History tab
  assert.doesNotMatch(historyGateHtml, /Loan Status Filter/);
  assert.doesNotMatch(historyGateHtml, FORBIDDEN_JARGON_REGEX);

  // History tab with browser saving ON renders sync controls & reconciliation table
  const historyReadyHtml = renderToStaticMarkup(
    <ArmoryManagerApp
      initialSnapshot={snapshot}
      initialSession={{
        userId: 101,
        userName: 'Vesper',
        factionId: 91000,
        factionName: 'Noir Syndicate',
      }}
      initialArmoryTrackingEnabled={true}
      initialStorageOptedIn={true}
      initialTab="history"
    />,
  );

  assert.match(historyReadyHtml, /Load All Historical Data/);
  assert.match(historyReadyHtml, /Per-Item Reconciliation/);
  assert.match(historyReadyHtml, /Armalite M-15A4/);
  assert.match(historyReadyHtml, /Xanax/);
  assert.doesNotMatch(historyReadyHtml, /Turn on browser saving to load full armory history/);
  assert.doesNotMatch(historyReadyHtml, FORBIDDEN_JARGON_REGEX);
});
