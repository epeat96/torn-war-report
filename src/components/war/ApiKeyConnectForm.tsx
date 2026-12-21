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
  description = 'Enter a scoped Torn API key with faction permissions to load ranked wars, chains, attacks, and armory data directly in your browser.',
  submitLabel = 'Connect',
  keyTitle,
  onApiKeyChange,
  onRememberChange,
  onConnect,
  onForget,
  className = '',
}: ApiKeyConnectFormProps) {
  const idPrefix = useId();
  const apiKeyInputId = `${idPrefix}-api-key`;
  const rememberKeyId = `${idPrefix}-remember-key`;

  const [uncontrolledKey, setUncontrolledKey] = useState(defaultApiKey);
  const [uncontrolledRemember, setUncontrolledRemember] = useState(apiKeyMode === 'device');
  const [showApiKey, setShowApiKey] = useState(false);

  const apiKeyValue = controlledApiKey !== undefined ? controlledApiKey : uncontrolledKey;
  const rememberValue = controlledRemember !== undefined ? controlledRemember : uncontrolledRemember;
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
      aria-label="Connect Torn API v2 key"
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
            Create minimal scoped key on Torn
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

      <p className="text-xs text-base-content/75">
        <strong>Client-only privacy:</strong> Your key stays in your browser (session-only by default,
        cleared when the tab closes) and connects directly to{' '}
        <code className="ledger-num text-[11px]">api.torn.com</code> via the{' '}
        <code className="ledger-num text-[11px]">Authorization</code> header — never sent to a server
        or placed in page URLs.
      </p>

      {rememberValue && hasEnteredKey && (
        <div role="note" className="news-clipping border-warning text-xs text-base-content">
          <strong>Shared-device warning:</strong> Remembering your key saves it in browser storage
          across restarts until you click <em>Forget Key</em>. Leave unchecked on shared or public
          devices.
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
