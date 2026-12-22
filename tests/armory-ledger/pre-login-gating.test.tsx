import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { ApiKeyConnectForm } from '../../src/components/war/ApiKeyConnectForm';
import { PrivacyStorageControls } from '../../src/components/war/PrivacyStorageControls';
import {
  ARMORY_LEDGER_CONFIG_STORAGE_KEY,
  DEFAULT_ARMORY_LEDGER_CONFIG,
  type ArmoryLedgerConfig,
} from '../../src/lib/armory-ledger-config';
import {
  useArmoryLedgerConfig,
  type UseArmoryLedgerConfigResult,
} from '../../src/lib/use-armory-ledger-config';

const FORBIDDEN_JARGON_REGEX =
  /\b(IndexedDB|localStorage|sessionStorage|Local DB|Persisted|payload|hydration)\b/i;

function HookProbe({
  onResult,
}: {
  onResult: (result: UseArmoryLedgerConfigResult) => void;
}) {
  const result = useArmoryLedgerConfig();
  onResult(result);
  return (
    <div
      data-enabled={String(result.armoryTrackingEnabled)}
      data-lookback={String(result.xanaxLookbackHours)}
    />
  );
}

test('useArmoryLedgerConfig uses SSR-safe default state and exposes config setters and reset', () => {
  let captured: UseArmoryLedgerConfigResult | null = null;

  // Even if globalThis.localStorage had a pre-existing value, SSR render must stay deterministic
  // with DEFAULT_ARMORY_LEDGER_CONFIG and hydrate from storage inside useEffect.
  const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) =>
        key === ARMORY_LEDGER_CONFIG_STORAGE_KEY
          ? JSON.stringify({ armoryTrackingEnabled: true, xanaxLookbackHours: 24 })
          : null,
      setItem: () => {},
      removeItem: () => {},
    },
  });

  try {
    const html = renderToStaticMarkup(
      <HookProbe
        onResult={(result) => {
          captured = result;
        }}
      />,
    );

    assert.match(html, /data-enabled="false"/);
    assert.match(html, /data-lookback="72"/);
  } finally {
    if (originalDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', originalDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
  }

  assert.ok(captured, 'Expected hook probe to capture result');
  const hookResult = captured as UseArmoryLedgerConfigResult;
  assert.deepEqual(hookResult.config, DEFAULT_ARMORY_LEDGER_CONFIG);
  assert.equal(hookResult.armoryTrackingEnabled, false);
  assert.equal(hookResult.xanaxLookbackHours, 72);
  assert.equal(typeof hookResult.setArmoryTrackingEnabled, 'function');
  assert.equal(typeof hookResult.setXanaxLookbackHours, 'function');
  assert.equal(typeof hookResult.resetArmoryConfig, 'function');
});

test('ApiKeyConnectForm renders unchecked pre-login Armory Status & History Tracking toggle by default with plain-English copy and no jargon', () => {
  const html = renderToStaticMarkup(
    <ApiKeyConnectForm onConnect={() => {}} />,
  );

  assert.match(html, /Enable Armory Status &amp; History Tracking/);
  assert.match(
    html,
    /Optional\. Lets you check current armory stock, compare armory Xanax against war attacks, and save faction item history\. Uses extra Torn requests—leave off for the fastest War Report\./,
  );
  assert.doesNotMatch(
    html,
    /Also turn on browser saving \(required to load full armory history\)/,
  );
  assert.doesNotMatch(html, FORBIDDEN_JARGON_REGEX);

  // Locate the armory tracking checkbox and confirm it is unchecked and interactive pre-login
  const armoryLabelMatch = html.match(
    /<label[^>]*class="[^"]*min-h-11[^"]*"[^>]*>(?:(?!<\/label>)[\s\S])*?Enable Armory Status &amp; History Tracking(?:(?!<\/label>)[\s\S])*?<\/label>/,
  );
  assert.ok(armoryLabelMatch, 'Expected 44px-friendly label wrapping Armory Status & History Tracking');

  const armoryInputMatch = armoryLabelMatch[0].match(/<input[^>]*type="checkbox"[^>]*>/);
  assert.ok(armoryInputMatch, 'Expected checkbox input for Armory Status & History Tracking');
  assert.doesNotMatch(armoryInputMatch[0], /\bchecked(?:=""|\s|>)/);
  assert.doesNotMatch(armoryInputMatch[0], /\bdisabled(?:=""|\s|>)/);
});

test('ApiKeyConnectForm renders inline companion browser-saving prompt only when armoryTrackingEnabled is true, storageOptedIn is false, and onToggleStorageOptIn is provided', () => {
  const withCompanionHtml = renderToStaticMarkup(
    <ApiKeyConnectForm
      armoryTrackingEnabled={true}
      onArmoryTrackingChange={() => {}}
      storageOptedIn={false}
      onToggleStorageOptIn={() => {}}
      onConnect={() => {}}
    />,
  );

  assert.match(withCompanionHtml, /Enable Armory Status &amp; History Tracking/);
  assert.match(
    withCompanionHtml,
    /Also turn on browser saving \(required to load full armory history\)/,
  );
  assert.match(
    withCompanionHtml,
    /Saves armory history in this browser so you only do the full load once\./,
  );
  assert.doesNotMatch(withCompanionHtml, FORBIDDEN_JARGON_REGEX);

  // Armory checkbox should be checked
  const armoryLabelMatch = withCompanionHtml.match(
    /<label[^>]*>(?:(?!<\/label>)[\s\S])*?Enable Armory Status &amp; History Tracking(?:(?!<\/label>)[\s\S])*?<\/label>/,
  );
  assert.ok(armoryLabelMatch);
  assert.match(armoryLabelMatch[0], /<input[^>]*type="checkbox"[^>]*checked=""/);

  // Companion checkbox should be unchecked and 44px-friendly
  const companionLabelMatch = withCompanionHtml.match(
    /<label[^>]*class="[^"]*min-h-11[^"]*"[^>]*>(?:(?!<\/label>)[\s\S])*?Also turn on browser saving \(required to load full armory history\)(?:(?!<\/label>)[\s\S])*?<\/label>/,
  );
  assert.ok(companionLabelMatch, 'Expected 44px-friendly companion browser-saving checkbox label');
  assert.doesNotMatch(companionLabelMatch[0], /<input[^>]*checked=""/);

  // Omitted when storageOptedIn is already true
  const optedInHtml = renderToStaticMarkup(
    <ApiKeyConnectForm
      armoryTrackingEnabled={true}
      storageOptedIn={true}
      onToggleStorageOptIn={() => {}}
      onConnect={() => {}}
    />,
  );
  assert.doesNotMatch(
    optedInHtml,
    /Also turn on browser saving \(required to load full armory history\)/,
  );

  // Omitted when onToggleStorageOptIn is not provided
  const withoutCallbackHtml = renderToStaticMarkup(
    <ApiKeyConnectForm
      armoryTrackingEnabled={true}
      storageOptedIn={false}
      onConnect={() => {}}
    />,
  );
  assert.doesNotMatch(
    withoutCallbackHtml,
    /Also turn on browser saving \(required to load full armory history\)/,
  );
});

test('ApiKeyConnectForm omits armory tracking option cleanly when showArmoryTrackingOption is false', () => {
  const html = renderToStaticMarkup(
    <ApiKeyConnectForm
      showArmoryTrackingOption={false}
      armoryTrackingEnabled={true}
      storageOptedIn={false}
      onToggleStorageOptIn={() => {}}
      onConnect={() => {}}
    />,
  );

  assert.doesNotMatch(html, /Enable Armory Status &amp; History Tracking/);
  assert.doesNotMatch(
    html,
    /Also turn on browser saving \(required to load full armory history\)/,
  );
  assert.doesNotMatch(html, FORBIDDEN_JARGON_REGEX);
});

test('PrivacyStorageControls mentions saved armory history and armory tracking settings in plain English without technical jargon', () => {
  const html = renderToStaticMarkup(
    <PrivacyStorageControls
      storageOptedIn={false}
      storagePersisted={null}
      onToggleStorageOptIn={() => {}}
      rememberApiKey={false}
      apiKeyMode={null}
      hasApiKey={false}
      onToggleRememberApiKey={() => {}}
      onForgetApiKey={() => {}}
      onClearAllLocalData={() => {}}
    />,
  );

  assert.match(html, /Save wars, reports, and scoring rules in this browser/);
  assert.match(html, /saved armory history/i);
  assert.match(html, /armory tracking settings/i);
  assert.doesNotMatch(html, FORBIDDEN_JARGON_REGEX);

  // Ensure the return type of config remains aligned with ArmoryLedgerConfig
  const sampleConfig: ArmoryLedgerConfig = { ...DEFAULT_ARMORY_LEDGER_CONFIG };
  assert.equal(sampleConfig.armoryTrackingEnabled, false);
});
