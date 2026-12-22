import { useCallback, useEffect, useId, useState, type SyntheticEvent } from 'react';
import {
  forgetApiKey,
  getApiKeyStatusLabel,
  loadStoredApiKey,
  saveApiKey,
  subscribeApiKeyChange,
  type ApiKeyPersistenceMode,
  type ApiKeyStatusLabel,
  type StoredApiKeyResult,
} from '../../lib/api-key-storage';
import { tableControlFocus } from '../../lib/table-accessibility-controls';
import {
  buildTornScopedApiKeyUrl,
  getPermissionErrorGuidance,
} from '../../lib/torn-api-helper';

export interface SharedApiKeyHookResult {
  apiKey: string | null;
  mode: ApiKeyPersistenceMode | null;
  statusLabel: ApiKeyStatusLabel;
  rememberOnDevice: boolean;
  save: (key: string, remember: boolean) => StoredApiKeyResult;
  forget: () => void;
}

/**
 * Shared client-side Torn API key state hook synchronized across routes (`/` and `/armory`)
 * via `torn-pages:api-key-change` and cross-tab `storage` events.
 */
export function useSharedApiKey(): SharedApiKeyHookResult {
  const [stored, setStored] = useState<StoredApiKeyResult>(() => loadStoredApiKey());

  useEffect(() => {
    setStored(loadStoredApiKey());
    return subscribeApiKeyChange((next) => {
      setStored(next);
    });
  }, []);

  const save = useCallback((key: string, remember: boolean) => {
    const next = saveApiKey(key, remember);
    setStored(next);
    return next;
  }, []);

  const forget = useCallback(() => {
    forgetApiKey();
    setStored({ apiKey: null, mode: null });
  }, []);

  return {
    apiKey: stored.apiKey,
    mode: stored.mode,
    statusLabel: getApiKeyStatusLabel(stored),
    rememberOnDevice: stored.mode === 'device',
    save,
    forget,
  };
}

export interface ApiKeyConnectFormProps {
  /** Controlled API key input value. When omitted, the form manages its own draft state. */
  apiKey?: string;
  /** Initial value when used uncontrolled. */
  defaultApiKey?: string;
  /** Controlled remember-on-device flag. */
  rememberApiKey?: boolean;
  /** Current storage persistence mode for the unambiguous status badge. */
  apiKeyMode?: ApiKeyPersistenceMode | null;
  isConnecting?: boolean;
  /** Connection or API error (string or TornApiError). Missing-permission errors render an inline scoped-key CTA. */
  error?: unknown;
  heading?: string;
  description?: string;
  submitLabel?: string;
  keyTitle?: string;
  onApiKeyChange?: (value: string) => void;
  onRememberChange?: (remember: boolean) => void;
  onConnect: (apiKey: string, rememberOnDevice: boolean) => void | Promise<void>;
  onForget?: () => void;
  /** Whether to show the optional pre-login Armory Status & History Tracking checkbox. Defaults to true. */
  showArmoryTrackingOption?: boolean;
  /** Controlled pre-login Armory Status & History Tracking toggle. Defaults to false when uncontrolled. */
  armoryTrackingEnabled?: boolean;
  onArmoryTrackingChange?: (enabled: boolean) => void;
  /** Whether browser saving is currently turned on. */
  storageOptedIn?: boolean;
  /** Called when the user toggles the inline browser-saving companion option. */
  onToggleStorageOptIn?: (enabled: boolean) => void | Promise<void>;
  className?: string;
}

function formatErrorMessage(error: unknown): string | null {
  if (!error) return null;
  if (typeof error === 'string') return error.trim() || null;
  if (error instanceof Error) return error.message.trim() || null;
  if (typeof error === 'object' && 'message' in error && typeof (error as { message: unknown }).message === 'string') {
    return ((error as { message: string }).message).trim() || null;
  }
  return 'Unable to connect with that Torn API key.';
}

/**
 * Reusable Torn API key onboarding & connect form shared across War Report (`/`)
 * and Armory (`/armory`) routes.
 *
 * Security guard: Uses `method="post"`, `onSubmit={e => e.preventDefault()}`, and
 * intentionally omits the `name` attribute on the API key `<input>` so even a
 * pre-hydration native form submission can never leak the API key into URL query params.
 */
export function ApiKeyConnectForm({
  apiKey: controlledApiKey,
  defaultApiKey = '',
  rememberApiKey: controlledRemember,
  apiKeyMode = null,
  isConnecting = false,
  error = null,
  heading = 'Connect with Your Torn API Key',
  description = 'Enter a Torn API key with faction access to load ranked wars, chains, attacks, and armory items right in your browser.',
  submitLabel = 'Connect',
  keyTitle,
  onApiKeyChange,
  onRememberChange,
  onConnect,
  onForget,
  showArmoryTrackingOption = true,
  armoryTrackingEnabled: controlledArmoryTracking,
  onArmoryTrackingChange,
  storageOptedIn,
  onToggleStorageOptIn,
  className = '',
}: ApiKeyConnectFormProps) {
  const idPrefix = useId();
  const apiKeyInputId = `${idPrefix}-api-key`;
  const rememberKeyId = `${idPrefix}-remember-key`;
  const armoryTrackingId = `${idPrefix}-armory-tracking`;
  const armoryTrackingHelpId = `${idPrefix}-armory-tracking-help`;
  const browserSavingCompanionId = `${idPrefix}-browser-saving-companion`;
  const browserSavingCompanionHelpId = `${idPrefix}-browser-saving-companion-help`;

  const [uncontrolledKey, setUncontrolledKey] = useState(defaultApiKey);
  const [uncontrolledRemember, setUncontrolledRemember] = useState(apiKeyMode === 'device');
  const [uncontrolledArmoryTracking, setUncontrolledArmoryTracking] = useState(false);
  const [storageToggleBusy, setStorageToggleBusy] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);

  const apiKeyValue = controlledApiKey !== undefined ? controlledApiKey : uncontrolledKey;
  const rememberValue = controlledRemember !== undefined ? controlledRemember : uncontrolledRemember;
  const armoryTrackingValue =
    controlledArmoryTracking !== undefined ? controlledArmoryTracking : uncontrolledArmoryTracking;
  const showBrowserSavingCompanion =
    showArmoryTrackingOption &&
    armoryTrackingValue &&
    storageOptedIn === false &&
    Boolean(onToggleStorageOptIn);
  const trimmedKey = apiKeyValue.trim();
  const hasEnteredKey = trimmedKey.length > 0;

  const statusLabel = getApiKeyStatusLabel({
    apiKey: apiKeyMode ? (trimmedKey || 'saved') : null,
    mode: apiKeyMode,
  });

  const scopedKeyUrl = buildTornScopedApiKeyUrl(keyTitle ? { title: keyTitle } : undefined);
  const permissionGuidance = getPermissionErrorGuidance(error, keyTitle ? { title: keyTitle } : undefined);
  const errorText = formatErrorMessage(error);

  const handleKeyInputChange = (nextValue: string) => {
    if (controlledApiKey === undefined) {
      setUncontrolledKey(nextValue);
    }
    onApiKeyChange?.(nextValue);
  };

  const handleRememberToggle = (nextChecked: boolean) => {
    if (!hasEnteredKey) return;
    if (controlledRemember === undefined) {
      setUncontrolledRemember(nextChecked);
    }
    onRememberChange?.(nextChecked);
  };

  const handleArmoryTrackingToggle = (nextChecked: boolean) => {
    if (controlledArmoryTracking === undefined) {
      setUncontrolledArmoryTracking(nextChecked);
    }
    onArmoryTrackingChange?.(nextChecked);
  };

  const handleBrowserSavingCompanionToggle = async (nextChecked: boolean) => {
    if (!onToggleStorageOptIn || storageToggleBusy) return;
    setStorageToggleBusy(true);
    try {
      await onToggleStorageOptIn(nextChecked);
    } catch {
      // Parent handles any storage preference errors.
    } finally {
      setStorageToggleBusy(false);
    }
  };

  const handleSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!hasEnteredKey || isConnecting) return;
    void onConnect(trimmedKey, rememberValue);
  };

  const handleForgetClick = () => {
    if (controlledApiKey === undefined) {
      setUncontrolledKey('');
    }
    if (controlledRemember === undefined) {
      setUncontrolledRemember(false);
    }
    onForget?.();
  };

  return (
    <form
      method="post"
      onSubmit={handleSubmit}
      className={`space-y-4 ${className}`.trim()}
      aria-label="Connect Torn API key"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <label
            htmlFor={apiKeyInputId}
            className="block font-[var(--theme-font-display)] text-lg font-bold text-base-content"
          >
            {heading}
          </label>
          <p className="news-deck">{description}</p>
        </div>

        <span className="badge badge-outline badge-sm shrink-0" data-testid="api-key-status-badge">
          {statusLabel}
        </span>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          id={apiKeyInputId}
          type={showApiKey ? 'text' : 'password'}
          value={apiKeyValue}
          onChange={(event) => handleKeyInputChange(event.target.value)}
          placeholder="Paste your 16-character Torn API key"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          disabled={isConnecting}
          className={`input input-bordered flex-1 min-w-0 ledger-num ${tableControlFocus}`}
        />
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            className={`btn btn-outline min-h-11 ${tableControlFocus}`}
            onClick={() => setShowApiKey((prev) => !prev)}
            aria-pressed={showApiKey}
            disabled={isConnecting}
          >
            {showApiKey ? 'Hide' : 'Show'}
          </button>
          <button
            type="submit"
            className={`btn btn-primary min-h-11 flex-1 sm:flex-initial ${tableControlFocus}`}
            disabled={isConnecting || !hasEnteredKey}
          >
            {isConnecting ? 'Connecting…' : submitLabel}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <label
          htmlFor={rememberKeyId}
          className={`inline-flex items-center gap-2 text-sm ${
            hasEnteredKey ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'
          }`}
        >
          <input
            id={rememberKeyId}
            type="checkbox"
            className="checkbox checkbox-sm checkbox-warning"
            checked={rememberValue && hasEnteredKey}
            onChange={(event) => handleRememberToggle(event.target.checked)}
            disabled={isConnecting || !hasEnteredKey}
          />
          <span>Remember API key on this device</span>
        </label>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={scopedKeyUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`link link-primary text-xs font-medium ${tableControlFocus}`}
          >
            Create a safe Torn API key
          </a>

          {(hasEnteredKey || apiKeyMode !== null) && onForget && (
            <button
              type="button"
              className={`btn btn-xs btn-ghost text-error min-h-11 ${tableControlFocus}`}
              onClick={handleForgetClick}
              disabled={isConnecting}
            >
              Forget Key
            </button>
          )}
        </div>
      </div>

      {showArmoryTrackingOption && (
        <div className="rounded-lg border border-base-300 bg-base-200/40 p-3 space-y-2.5">
          <label
            htmlFor={armoryTrackingId}
            className={`flex min-h-11 items-start gap-3 ${
              isConnecting ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
            }`}
          >
            <input
              id={armoryTrackingId}
              type="checkbox"
              className={`checkbox checkbox-sm checkbox-primary mt-0.5 shrink-0 ${tableControlFocus}`}
              checked={armoryTrackingValue}
              onChange={(event) => handleArmoryTrackingToggle(event.target.checked)}
              disabled={isConnecting}
              aria-describedby={armoryTrackingHelpId}
            />
            <span className="flex flex-col gap-0.5">
              <span className="text-sm font-semibold text-base-content">
                Enable Armory Status &amp; History Tracking
              </span>
              <span id={armoryTrackingHelpId} className="text-xs text-base-content/75">
                Optional. Lets you check current armory stock, compare armory Xanax against war
                attacks, and save faction item history. Uses extra Torn requests—leave off for the
                fastest War Report.
              </span>
            </span>
          </label>

          {showBrowserSavingCompanion && (
            <label
              htmlFor={browserSavingCompanionId}
              className={`flex min-h-11 items-start gap-3 border-t border-base-300 pt-2.5 pl-1 ${
                isConnecting || storageToggleBusy
                  ? 'cursor-not-allowed opacity-60'
                  : 'cursor-pointer'
              }`}
            >
              <input
                id={browserSavingCompanionId}
                type="checkbox"
                className={`checkbox checkbox-sm checkbox-secondary mt-0.5 shrink-0 ${tableControlFocus}`}
                checked={Boolean(storageOptedIn)}
                onChange={(event) => void handleBrowserSavingCompanionToggle(event.target.checked)}
                disabled={isConnecting || storageToggleBusy}
                aria-describedby={browserSavingCompanionHelpId}
              />
              <span className="flex flex-col gap-0.5">
                <span className="text-sm font-medium text-base-content">
                  Also turn on browser saving (required to load full armory history)
                </span>
                <span id={browserSavingCompanionHelpId} className="text-xs text-base-content/75">
                  Saves armory history in this browser so you only do the full load once.
                </span>
              </span>
            </label>
          )}
        </div>
      )}

      <p className="text-xs text-base-content/75">
        <strong>Your key stays private:</strong> It stays in your browser (cleared automatically
        when you close this tab by default) and connects straight to Torn — never sent to any other
        server or put in the page address.
      </p>

      {rememberValue && hasEnteredKey && (
        <div role="note" className="news-clipping border-warning text-xs text-base-content">
          <strong>Shared computer warning:</strong> Remembering your key keeps it saved in this
          browser even after you close the window until you click <em>Forget Key</em>. Leave this
          unchecked on shared or public computers.
        </div>
      )}

      {permissionGuidance ? (
        <div role="alert" className="news-clipping border-error space-y-2 text-sm text-error">
          <p className="font-semibold">{permissionGuidance.title}</p>
          <p className="text-xs text-base-content">{permissionGuidance.message}</p>
          <div>
            <a
              href={permissionGuidance.createKeyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`btn btn-error btn-outline btn-xs ${tableControlFocus}`}
            >
              {permissionGuidance.ctaLabel}
            </a>
          </div>
        </div>
      ) : (
        errorText && (
          <div role="alert" className="news-clipping border-error text-sm text-error">
            {errorText}
          </div>
        )
      )}
    </form>
  );
}

export default ApiKeyConnectForm;
