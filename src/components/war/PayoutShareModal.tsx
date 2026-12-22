import { useEffect, useState } from 'react';
import {
  buildShareSnapshotUrl,
  downloadShareSnapshotJson,
  encodeShareSnapshotPayloadSync,
  SHARE_HASH_PREFIX,
  type ShareablePayoutSnapshot,
} from '../../lib/share-snapshot';
import { formatDollarAmount } from '../../lib/payout-rules';
import { tableControlFocus } from '../../lib/table-accessibility-controls';
import { Icon } from '../ui/Icon';

export interface PayoutShareModalProps {
  open: boolean;
  snapshot: ShareablePayoutSnapshot | null;
  unpaidCount: number;
  totalPayableCount: number;
  unpaidCash: number;
  onClose: () => void;
  onPreviewSnapshot?: (snapshot: ShareablePayoutSnapshot) => void;
}

function buildSyncShareFallbackUrl(snapshot: ShareablePayoutSnapshot): string {
  const payload = encodeShareSnapshotPayloadSync(snapshot);
  let cleanBase = '';
  if (typeof window !== 'undefined' && window.location) {
    cleanBase = `${window.location.origin}${window.location.pathname}${window.location.search}`;
  }
  const hashPos = cleanBase.indexOf('#');
  if (hashPos !== -1) {
    cleanBase = cleanBase.slice(0, hashPos);
  }
  return `${cleanBase}${SHARE_HASH_PREFIX}${payload}`;
}

/**
 * Client-only Share Results modal (#28).
 * - Optional vault-payment reminder when unpaid members remain
 * - Generates self-contained read-only share link (zero backend, zero API keys)
 * - Single clipboard copy action + portable backup file download + read-only preview
 */
export function PayoutShareModal({
  open,
  snapshot,
  unpaidCount,
  totalPayableCount,
  unpaidCash,
  onClose,
  onPreviewSnapshot,
}: PayoutShareModalProps) {
  const [shareUrl, setShareUrl] = useState<string>('');
  const [generating, setGenerating] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [acknowledgedUnpaid, setAcknowledgedUnpaid] = useState(false);

  const hasUnpaidWarning = unpaidCount > 0;
  const waitingForUnpaidAck = hasUnpaidWarning && !acknowledgedUnpaid;

  // Reset acknowledgment and feedback whenever the modal opens fresh
  useEffect(() => {
    if (!open) return;
    setAcknowledgedUnpaid(false);
    setStatusMessage(null);
    setShareUrl('');
    setGenerating(false);
  }, [open]);

  // Generate the share link only when the modal is open and ready (not blocked by unpaid reminder)
  useEffect(() => {
    if (!open || !snapshot || waitingForUnpaidAck) {
      setGenerating(false);
      if (waitingForUnpaidAck) setShareUrl('');
      return;
    }

    let active = true;
    setGenerating(true);
    setStatusMessage(null);

    const fallbackTimer = setTimeout(() => {
      if (!active) return;
      try {
        setShareUrl(buildSyncShareFallbackUrl(snapshot));
      } catch {
        setStatusMessage('Could not create a share link. Use Download Backup File instead.');
      } finally {
        setGenerating(false);
      }
    }, 600);

    void buildShareSnapshotUrl(snapshot)
      .then(({ url }) => {
        if (!active) return;
        clearTimeout(fallbackTimer);
        setShareUrl(url);
        setGenerating(false);
      })
      .catch(() => {
        if (!active) return;
        clearTimeout(fallbackTimer);
        try {
          setShareUrl(buildSyncShareFallbackUrl(snapshot));
        } catch {
          setStatusMessage('Could not create a share link. Use Download Backup File instead.');
        } finally {
          setGenerating(false);
        }
      });

    return () => {
      active = false;
      clearTimeout(fallbackTimer);
    };
  }, [open, snapshot, waitingForUnpaidAck]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !snapshot) return null;

  const handleCopyShareLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setStatusMessage('Read-only share link copied to clipboard.');
    } catch {
      setStatusMessage('Clipboard access blocked. Select and copy the link manually.');
    }
  };

  const handleDownloadBackup = () => {
    const { filename } = downloadShareSnapshotJson(snapshot);
    setStatusMessage(`Saved payout backup file (${filename}).`);
  };

  const textareaValue = waitingForUnpaidAck
    ? ''
    : generating
      ? 'Creating your share link…'
      : shareUrl;
  const textareaPlaceholder = waitingForUnpaidAck
    ? 'Check the box above to create a share link before all vault payments are complete.'
    : 'Your read-only share link will appear here.';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="payout-share-modal-title"
    >
      <div className="theme-panel-raised w-full max-w-xl p-5 space-y-4 shadow-xl border-2 border-[var(--theme-border)] max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h3 id="payout-share-modal-title" className="theme-section-title text-lg">
              Share Read-Only Payout Results
            </h3>
            <p className="text-xs theme-text-muted">
              Read-only link that opens right in any browser with no outside server. Your Torn API key is never included.
            </p>
          </div>
          <button
            type="button"
            className={`btn btn-ghost btn-sm min-h-9 ${tableControlFocus}`}
            aria-label="Close share dialog"
            onClick={onClose}
          >
            Close
          </button>
        </div>

        {/* Optional Vault Payment Reminder */}
        {hasUnpaidWarning && (
          <div
            className="news-clipping border-warning p-3 space-y-2 text-sm"
            role="status"
          >
            <p className="font-bold text-warning">
              Vault Payment Reminder: {unpaidCount} of {totalPayableCount} payable member
              {totalPayableCount === 1 ? '' : 's'} still unpaid ({formatDollarAmount(unpaidCash)} remaining).
            </p>
            <p className="text-xs theme-text-muted">
              You may want to finish paying members via Torn Faction Vault links before sharing final results with your faction.
            </p>
            <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                className="checkbox checkbox-warning checkbox-sm"
                checked={acknowledgedUnpaid}
                onChange={e => setAcknowledgedUnpaid(e.target.checked)}
              />
              <span>Share preview anyway before all vault payments are complete</span>
            </label>
          </div>
        )}

        {/* Share URL Preview */}
        <div className="space-y-1.5">
          <label htmlFor="payout-share-link-input" className="text-xs font-semibold block">
            Read-Only Share Link
          </label>
          <textarea
            id="payout-share-link-input"
            readOnly
            rows={3}
            className="textarea textarea-bordered w-full text-xs ledger-num"
            placeholder={textareaPlaceholder}
            value={textareaValue}
          />
          {waitingForUnpaidAck ? (
            <p className="text-xs theme-text-muted">
              Check the box above when you are ready to create a read-only share link.
            </p>
          ) : shareUrl ? (
            <p className="text-xs theme-text-muted">
              Anyone with this link can view the payout summary — no API key or server needed.
            </p>
          ) : null}
        </div>

        {/* Primary & Secondary Share Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={`btn btn-primary btn-sm min-h-11 gap-1.5 ${tableControlFocus}`}
            disabled={generating || !shareUrl || waitingForUnpaidAck}
            onClick={() => void handleCopyShareLink()}
          >
            <Icon name="letters" />
            <span>Copy Share Link</span>
          </button>

          <button
            type="button"
            className={`btn btn-outline btn-sm min-h-11 gap-1.5 ${tableControlFocus}`}
            onClick={handleDownloadBackup}
          >
            <Icon name="download" />
            <span>Download Backup File</span>
          </button>

          {onPreviewSnapshot && (
            <button
              type="button"
              className={`btn btn-outline btn-sm min-h-11 ${tableControlFocus}`}
              onClick={() => {
                onPreviewSnapshot(snapshot);
                onClose();
              }}
            >
              Preview Read-Only View
            </button>
          )}
        </div>

        {statusMessage && (
          <p className="text-xs font-medium text-success" role="status" aria-live="polite">
            {statusMessage}
          </p>
        )}
      </div>
    </div>
  );
}
