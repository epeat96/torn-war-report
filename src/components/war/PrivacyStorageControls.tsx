import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import type { ApiKeyPersistenceMode } from '../../lib/api-key-storage';
import { parseReportSnapshot, type WarReportSnapshot } from '../../lib/report-snapshot';
import { tableControlFocus } from '../../lib/table-accessibility-controls';

export interface PrivacyStorageControlsProps {
  storageOptedIn: boolean;
  storagePersisted?: boolean | null;
  onToggleStorageOptIn: (enabled: boolean) => void | Promise<void>;

  rememberApiKey: boolean;
  apiKeyMode?: ApiKeyPersistenceMode | null;
  hasApiKey?: boolean;
  onToggleRememberApiKey: (remember: boolean) => void;
  onForgetApiKey: () => void;

  onClearAllLocalData: () => void | Promise<void>;

  canExportSnapshot?: boolean;
  onExportSnapshot?: () => void;
  onImportSnapshot?: (snapshot: WarReportSnapshot) => void;
  onClose?: () => void;

  idPrefix?: string;
  className?: string;
}

export function PrivacyStorageControls({
  storageOptedIn,
  storagePersisted = null,
  onToggleStorageOptIn,
  rememberApiKey,
  apiKeyMode = null,
  hasApiKey = false,
  onToggleRememberApiKey,
  onForgetApiKey,
  onClearAllLocalData,
  canExportSnapshot = false,
  onExportSnapshot,
  onImportSnapshot,
  onClose,
  idPrefix = 'privacy-storage',
  className = '',
}: PrivacyStorageControlsProps) {
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [busyAction, setBusyAction] = useState<'storage' | 'clear' | 'import' | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!onClose || typeof window === 'undefined') return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const headingId = `${idPrefix}-heading`;
  const storageToggleId = `${idPrefix}-opt-in`;
  const storageHelpId = `${idPrefix}-opt-in-help`;
  const rememberKeyToggleId = `${idPrefix}-remember-key`;
  const rememberKeyWarningId = `${idPrefix}-remember-key-warning`;
  const importInputId = `${idPrefix}-import-snapshot`;

  const storageStatusLabel = !storageOptedIn
    ? 'Temporary'
    : storagePersisted === true
      ? 'Saved in browser'
      : 'Browser managed';

  const storageBadgeClass = !storageOptedIn
    ? 'badge-ghost'
    : storagePersisted === true
      ? 'badge-success'
      : 'badge-info';

  const canRememberApiKey = Boolean(hasApiKey);

  const apiKeyStatusLabel =
    apiKeyMode === 'device'
      ? 'Remembered on device'
      : apiKeyMode === 'session'
        ? 'Session only'
        : hasApiKey
          ? 'Memory only'
          : 'No key stored';

  async function handleStorageToggle(nextEnabled: boolean) {
    setErrorMessage(null);
    setStatusMessage(null);
    setBusyAction('storage');
    try {
      await onToggleStorageOptIn(nextEnabled);
      setStatusMessage(
        nextEnabled
          ? 'Browser saving turned on for war reports, scoring rules, paid checkmarks, and saved armory history.'
          : 'Browser saving turned off. New data clears when you leave.',
      );
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Unable to update browser storage preference.',
      );
    } finally {
      setBusyAction(null);
    }
  }

  function handleForgetKeyClick() {
    setErrorMessage(null);
    onForgetApiKey();
    setStatusMessage('Your Torn API key has been cleared from this browser.');
  }

  async function handleConfirmClearAll() {
    setErrorMessage(null);
    setStatusMessage(null);
    setBusyAction('clear');
    try {
      await onClearAllLocalData();
      setConfirmingClear(false);
      setStatusMessage(
        'All saved wars, reports, saved armory history, armory tracking settings, and stored API keys were cleared from this browser.',
      );
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Unable to clear all saved browser data.',
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleImportFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    setErrorMessage(null);
    setStatusMessage(null);
    setBusyAction('import');
    try {
      const text = await file.text();
      const snapshot = parseReportSnapshot(text);
      onImportSnapshot?.(snapshot);
      setStatusMessage(
        `Opened saved war file vs ${snapshot.report.meta.opposingFactionName} (offline mode ready).`,
      );
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Could not open this saved war file.',
      );
    } finally {
      setBusyAction(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }

  return (
    <section
      aria-labelledby={headingId}
      className={`space-y-5 ${className}`.trim()}
    >
      <div className="space-y-5">
        <div className="news-entry-header">
          <div className="space-y-1">
            <h2 id={headingId} className="theme-section-title">
              Privacy &amp; Saved Browser Data
            </h2>
            <p className="news-byline">
              Runs Only in Your Browser · Nothing Is Saved Unless You Turn It On Below
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span className={`badge badge-sm ${storageBadgeClass}`} data-testid="storage-status-badge">
              {storageStatusLabel}
            </span>
            {onClose && (
              <button
                type="button"
                className={`btn btn-sm btn-outline min-h-11 ${tableControlFocus}`}
                onClick={onClose}
                aria-label="Close Privacy & Saved Browser Data"
              >
                Close
              </button>
            )}
          </div>
        </div>

        {/* 1. Opt-in IndexedDB browser storage */}
        <div className="flex flex-col gap-2">
          <label
            htmlFor={storageToggleId}
            className="flex cursor-pointer items-start justify-between gap-4"
          >
            <span className="flex flex-col gap-1">
              <span className="text-sm font-semibold text-base-content">
                Save wars, reports, and scoring rules in this browser
              </span>
              <span id={storageHelpId} className="text-xs text-base-content/75">
                Saves loaded wars, reports, scoring rules, paid checkmarks, and saved armory
                history right inside this browser (required to load full armory history). Never
                saves your Torn API key.
              </span>
            </span>
            <input
              id={storageToggleId}
              type="checkbox"
              className="toggle toggle-primary mt-0.5 shrink-0"
              checked={storageOptedIn}
              disabled={busyAction !== null}
              aria-describedby={storageHelpId}
              onChange={event => void handleStorageToggle(event.target.checked)}
            />
          </label>
        </div>

        {/* 2. Split API key privacy controls */}
        <div className="flex flex-col gap-3 border-t border-base-300 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-base-content/75">
              API Key Privacy
            </span>
            <span className="badge badge-outline badge-sm" data-testid="api-key-mode-badge">
              {apiKeyStatusLabel}
            </span>
          </div>

          <label
            htmlFor={rememberKeyToggleId}
            className={`flex items-start justify-between gap-4 ${
              canRememberApiKey ? 'cursor-pointer' : 'cursor-not-allowed opacity-70'
            }`}
          >
            <span className="flex flex-col gap-1">
              <span className="text-sm font-semibold text-base-content">
                Remember API key on this device
              </span>
              <span id={rememberKeyWarningId} className="text-xs text-warning">
                Warning: Do not turn this on if you are using a shared or public computer. When
                off, your API key clears automatically as soon as you close this tab.
              </span>
              {!canRememberApiKey && (
                <span className="text-xs text-base-content/75">
                  Enter or connect an API key first to remember it on this device.
                </span>
              )}
            </span>
            <input
              id={rememberKeyToggleId}
              type="checkbox"
              className="toggle toggle-warning mt-0.5 shrink-0"
              checked={rememberApiKey && canRememberApiKey}
              disabled={busyAction !== null || !canRememberApiKey}
              aria-describedby={rememberKeyWarningId}
              onChange={event => {
                if (!canRememberApiKey) return;
                setErrorMessage(null);
                setStatusMessage(null);
                onToggleRememberApiKey(event.target.checked);
              }}
            />
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={busyAction !== null || (!hasApiKey && apiKeyMode === null)}
              onClick={handleForgetKeyClick}
            >
              Forget API Key
            </button>
          </div>
        </div>

        {/* 3. Portable JSON Snapshot Backup / Restore */}
        <div className="flex flex-col gap-3 border-t border-base-300 pt-4">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-base-content/75">
              Saved War Backup Files
            </span>
            <p className="mt-1 text-xs text-base-content/75">
              Save a backup file of this report (never includes your API key) or open a saved file
              offline with no API key needed.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!canExportSnapshot || !onExportSnapshot || busyAction !== null}
              onClick={() => {
                setErrorMessage(null);
                onExportSnapshot?.();
                setStatusMessage('Saved war backup file.');
              }}
            >
              Save War Backup File
            </button>

            <label
              htmlFor={importInputId}
              className="btn btn-outline btn-sm cursor-pointer"
            >
              <span>Open Saved War File</span>
              <input
                ref={fileInputRef}
                id={importInputId}
                type="file"
                accept="application/json,.json"
                className="sr-only"
                disabled={busyAction !== null}
                onChange={event => void handleImportFileChange(event)}
              />
            </label>
          </div>
        </div>

        {/* 4. Transparent Privacy-Respecting Analytics Disclosure */}
        <div className="flex flex-col gap-2 border-t border-base-300 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-base-content/75">
              Anonymous Site Analytics
            </span>
            <span className="badge badge-outline badge-sm">No cookies</span>
          </div>
          <p className="text-xs text-base-content/75 leading-relaxed">
            We use{' '}
            <a
              href="https://www.cloudflare.com/web-analytics/"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-medium text-base-content hover:text-primary"
            >
              Cloudflare Web Analytics
            </a>{' '}
            to count simple anonymous page visits and page load speed. It sets{' '}
            <strong>no cookies</strong>, does <strong>not</strong> track you across other websites,
            and <strong>never</strong> sees your Torn API key, faction info, or war reports. You
            can block it anytime with your browser or ad blocker and every tool here will keep
            working normally.
          </p>
        </div>

        {/* 5. One-click Clear All Local Data with inline confirmation */}
        <div className="flex flex-col gap-2 border-t border-base-300 pt-4">
          {!confirmingClear ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-base-content/75">
                Delete all saved wars, reports, saved armory history, armory tracking settings, and
                any saved API key from this browser.
              </p>
              <button
                type="button"
                className="btn btn-error btn-outline btn-sm"
                disabled={busyAction !== null}
                onClick={() => {
                  setErrorMessage(null);
                  setStatusMessage(null);
                  setConfirmingClear(true);
                }}
              >
                Clear all local data
              </button>
            </div>
          ) : (
            <div
              role="region"
              aria-label="Confirm clearing all local data"
              className="alert alert-error alert-soft flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between"
            >
              <span className="text-xs font-medium">
                Delete all saved wars, reports, scoring rules, payout progress, saved armory
                history, armory tracking settings, and stored API keys from this browser?
              </span>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  className="btn btn-error btn-sm"
                  disabled={busyAction === 'clear'}
                  onClick={() => void handleConfirmClearAll()}
                >
                  {busyAction === 'clear' ? 'Clearing…' : 'Confirm clear'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={busyAction === 'clear'}
                  onClick={() => setConfirmingClear(false)}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        {statusMessage && (
          <p role="status" aria-live="polite" className="text-xs font-medium text-success">
            {statusMessage}
          </p>
        )}

        {errorMessage && (
          <p role="alert" className="text-xs font-medium text-error">
            {errorMessage}
          </p>
        )}
      </div>
    </section>
  );
}
