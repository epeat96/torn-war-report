import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  TORN_MINIMAL_API_SELECTIONS,
  TORN_SCOPED_API_KEY_URL,
  buildTornScopedApiKeyUrl,
  getPermissionErrorGuidance,
  isMissingPermissionError,
} from '../../src/lib/torn-api-helper';
import { TornApiError } from '../../src/lib/torn-client';
import { ApiKeyConnectForm } from '../../src/components/war/ApiKeyConnectForm';
import { TORN_ARMORY_KEY_CREATE_URL } from '../../src/components/armory/ArmoryManagerApp';

test('buildTornScopedApiKeyUrl builds unified Torn pre-filled creation link with every required War Report and Armory selection', () => {
  const url = buildTornScopedApiKeyUrl();
  assert.equal(url, TORN_SCOPED_API_KEY_URL);
  assert.equal(TORN_ARMORY_KEY_CREATE_URL, TORN_SCOPED_API_KEY_URL);
  assert.ok(url.startsWith('https://www.torn.com/preferences.php#tab=api?step=addNewKey&'));

  const queryPart = url.split('?')[1] ?? '';
  const params = new URLSearchParams(queryPart);

  assert.equal(params.get('step'), 'addNewKey');
  assert.equal(params.get('title'), 'Torn War Report');
  assert.equal(params.get('user'), 'basic,faction');
  assert.equal(
    params.get('faction'),
    'basic,attacks,revives,rankedwarreport,chains,chainreport,members,balance,armor,boosters,caches,cesium,drugs,medical,temporary,weapons,armorynews',
  );
  assert.equal(params.get('torn'), 'stats,items');
  assert.equal(params.get('market'), 'itemmarket');
  // Ensure no extra unintended selection groups (like company/type) are requested
  assert.equal(params.get('company'), null);
  assert.equal(params.get('type'), null);

  assert.deepEqual(TORN_MINIMAL_API_SELECTIONS.user, ['basic', 'faction']);
  assert.deepEqual(TORN_MINIMAL_API_SELECTIONS.faction, [
    'basic',
    'attacks',
    'revives',
    'rankedwarreport',
    'chains',
    'chainreport',
    'members',
    'balance',
    'armor',
    'boosters',
    'caches',
    'cesium',
    'drugs',
    'medical',
    'temporary',
    'weapons',
    'armorynews',
  ]);
  assert.deepEqual(TORN_MINIMAL_API_SELECTIONS.torn, ['stats', 'items']);
  assert.deepEqual(TORN_MINIMAL_API_SELECTIONS.market, ['itemmarket']);

  const customTitled = buildTornScopedApiKeyUrl({ title: 'My Faction Ledger' });
  assert.ok(customTitled.includes('title=My%20Faction%20Ledger'));
});

test('isMissingPermissionError and getPermissionErrorGuidance classify code 7 and no_faction_access errors cleanly', () => {
  const code7Error = new TornApiError('Missing faction access', {
    kind: 'no_faction_access',
    code: 7,
    status: 403,
  });
  const plainCode7 = { code: 7, message: 'Incorrect ID-entity relation' };
  const kindOnly = { kind: 'no_faction_access', message: 'No faction access' };
  const invalidKeyError = new TornApiError('Bad key', { kind: 'invalid_key', code: 2 });
  const rateLimitError = new TornApiError('Rate limited', { kind: 'rate_limited', code: 5 });

  assert.equal(isMissingPermissionError(code7Error), true);
  assert.equal(isMissingPermissionError(plainCode7), true);
  assert.equal(isMissingPermissionError(kindOnly), true);
  assert.equal(isMissingPermissionError(invalidKeyError), false);
  assert.equal(isMissingPermissionError(rateLimitError), false);
  assert.equal(isMissingPermissionError(null), false);
  assert.equal(isMissingPermissionError('random error'), false);

  const guidance = getPermissionErrorGuidance(code7Error);
  assert.ok(guidance);
  assert.equal(guidance.isMissingPermission, true);
  assert.equal(guidance.code, 7);
  assert.equal(guidance.createKeyUrl, TORN_SCOPED_API_KEY_URL);
  assert.match(guidance.ctaLabel, /Create scoped API key on Torn/i);

  assert.equal(getPermissionErrorGuidance(invalidKeyError), null);
});

test('ApiKeyConnectForm guards against pre-hydration GET leaks, disables Remember until a key is entered, and renders status + privacy notice', () => {
  const emptyHtml = renderToStaticMarkup(
    React.createElement(ApiKeyConnectForm, {
      apiKey: '',
      apiKeyMode: null,
      onConnect() {},
    }),
  );

  // Strict pre-hydration GET leak prevention: method="post" and NO name attribute on any input
  assert.match(emptyHtml, /<form[^>]*method="post"/i);
  assert.doesNotMatch(emptyHtml, /<input[^>]*\bname=/i);

  // Status badge shows unambiguous "No key saved" (never "Local Only")
  assert.ok(emptyHtml.includes('No key saved'));
  assert.equal(emptyHtml.includes('Local Only'), false);

  // Remember checkbox is disabled when no key is entered
  assert.match(emptyHtml, /<input[^>]*type="checkbox"[^>]*disabled=""/i);

  // Key creation helper link and plain-English privacy notice
  assert.ok(emptyHtml.includes('preferences.php#tab=api?step=addNewKey'));
  assert.match(emptyHtml, /Your key stays private/i);
  assert.match(emptyHtml, /never sent to any other server/i);

  // When a key is entered and saved to sessionStorage, checkbox is enabled and status is "Session only"
  const enteredHtml = renderToStaticMarkup(
    React.createElement(ApiKeyConnectForm, {
      apiKey: 'VALID_TEST_KEY16',
      apiKeyMode: 'session',
      onConnect() {},
      onForget() {},
    }),
  );

  assert.ok(enteredHtml.includes('Session only'));
  assert.match(enteredHtml, /Forget Key/);
  const checkboxMatch = enteredHtml.match(/<input[^>]*type="checkbox"[^>]*>/i);
  assert.ok(checkboxMatch, 'expected remember checkbox');
  assert.doesNotMatch(checkboxMatch[0], /\bdisabled=/i);
  assert.doesNotMatch(enteredHtml, /<input[^>]*\bname=/i);

  // Remembered on device badge + shared-device warning
  const deviceHtml = renderToStaticMarkup(
    React.createElement(ApiKeyConnectForm, {
      apiKey: 'VALID_TEST_KEY16',
      rememberApiKey: true,
      apiKeyMode: 'device',
      onConnect() {},
    }),
  );
  assert.ok(deviceHtml.includes('Remembered on device'));
  assert.match(deviceHtml, /Shared computer warning/i);
});

test('ApiKeyConnectForm renders an actionable inline Torn scoped-key CTA on missing permission error (code 7)', () => {
  const err = new TornApiError('Missing faction API access (error 7).', {
    kind: 'no_faction_access',
    code: 7,
    status: 403,
  });

  const html = renderToStaticMarkup(
    React.createElement(ApiKeyConnectForm, {
      apiKey: 'LIMITED_KEY_NOFAC',
      apiKeyMode: 'session',
      error: err,
      onConnect() {},
    }),
  );

  assert.match(html, /role="alert"/);
  assert.match(html, /Missing faction API permissions/i);
  assert.ok(html.includes('Create scoped API key on Torn'));
  assert.ok(html.includes('preferences.php#tab=api?step=addNewKey'));
});
