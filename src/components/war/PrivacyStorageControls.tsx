import { useRef, useState, type ChangeEvent } from 'react';
import type { ApiKeyPersistenceMode } from '../../lib/api-key-storage';
import { parseReportSnapshot, type WarReportSnapshot } from '../../lib/report-snapshot';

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
  idPrefix = 'privacy-storage',
  className = '',
}: PrivacyStorageControlsProps) {
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [busyAction, setBusyAction] = useState<'storage' | 'clear' | 'import' | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const headingId = `${idPrefix}-heading`;
  const storageToggleId = `${idPrefix}-opt-in`;
  const storageHelpId = `${idPrefix}-opt-in-help`;
  const rememberKeyToggleId = `${idPrefix}-remember-key`;
  const rememberKeyWarningId = `${idPrefix}-remember-key-warning`;
  const importInputId = `${idPrefix}-import-snapshot`;

  const storageStatusLabel = !storageOptedIn
    ? 'In-memory only'
    : storagePersisted === true
      ? 'Persisted'
      : 'Browser managed';

  const storageBadgeClass = !storageOptedIn
    ? 'badge-ghost'
    : storagePersisted === true
      ? 'badge-success'
      : 'badge-info';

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
          ? 'Browser storage enabled for war caches, reports, scoring presets, and payout progress.'
          : 'Browser storage disabled. New data stays in memory only.',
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
    setStatusMessage('API key cleared from memory, session storage, and device storage.');
  }

  async function handleConfirmClearAll() {
    setErrorMessage(null);
    setStatusMessage(null);
    setBusyAction('clear');
    try {
      await onClearAllLocalData();
      setConfirmingClear(false);
      setStatusMessage('All local war caches, reports, preferences, and stored API keys were cleared.');
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Unable to clear all local browser data.',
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
        `Loaded snapshot vs ${snapshot.report.meta.opposingFactionName} (offline mode ready).`,
      );
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Could not import JSON snapshot file.',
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
      className={`card border border-base-300 bg-base-100 shadow-sm ${className}`.trim()}
    >
      <div className="card-body gap-5 p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-base-300 pb-3">
          <div>
            <h2 id={headingId} className="text-base font-bold tracking-tight text-base-content">
              Privacy &amp; Browser Storage
            </h2>
            <p className="mt-0.5 text-xs text-base-content/75">
              100% client-only. Nothing is written to IndexedDB unless you explicitly opt in below.
            </p>
          </div>
          <span className={`badge badge-sm ${storageBadgeClass}`} data-testid="storage-status-badge">
            {storageStatusLabel}
          </span>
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
                Stores cached war rows, saved reports, scoring presets, and payout checkboxes locally in
                IndexedDB. Never stores your Torn API key.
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
            className="flex cursor-pointer items-start justify-between gap-4"
          >
            <span className="flex flex-col gap-1">
              <span className="text-sm font-semibold text-base-content">
                Remember API key on this device
              </span>
              <span id={rememberKeyWarningId} className="text-xs text-warning">
                Warning: Do not enable on shared or public computers. When off, your API key stays in
                this tab&apos;s session storage and clears automatically when you close the tab.
              </span>
            </span>
            <input
              id={rememberKeyToggleId}
              type="checkbox"
              className="toggle toggle-warning mt-0.5 shrink-0"
              checked={rememberApiKey}
              disabled={busyAction !== null}
              aria-describedby={rememberKeyWarningId}
              onChange={event => {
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
              Portable JSON Snapshots
            </span>
            <p className="mt-1 text-xs text-base-content/75">
              Export a sanitized report snapshot (never includes API keys) or import a saved JSON file
              offline with no API key required.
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
                setStatusMessage('Exported sanitized JSON snapshot.');
              }}
            >
              Export JSON Snapshot
            </button>

            <label
              htmlFor={importInputId}
              className="btn btn-outline btn-sm cursor-pointer"
            >
              <span>Import JSON Snapshot</span>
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

        {/* 4. One-click Clear All Local Data with inline confirmation */}
        <div className="flex flex-col gap-2 border-t border-base-300 pt-4">
          {!confirmingClear ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-base-content/75">
                Delete IndexedDB caches, saved reports, preferences, and any stored API key.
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
                Delete all cached wars, saved reports, scoring presets, payout progress, and stored API
                keys from this browser?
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
