import { useEffect, useState } from 'react';
import {
  buildShareSnapshotUrl,
  downloadShareSnapshotJson,
  shareSnapshotLink,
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

/**
 * Client-only Share Results modal (#28).
 * - Optional vault-payment reminder when unpaid members remain
 * - Generates self-contained compressed `#share=...` URL (zero backend, zero API keys)
 * - Uses Web Share API (`navigator.share`) with clipboard fallback + portable JSON download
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

  useEffect(() => {
    if (!open || !snapshot) return;
    let active = true;
    setGenerating(true);
    setStatusMessage(null);
    setAcknowledgedUnpaid(false);

    void buildShareSnapshotUrl(snapshot)
      .then(({ url }) => {
        if (!active) return;
        setShareUrl(url);
      })
      .catch(() => {
        if (!active) return;
        setStatusMessage('Could not encode share link. Use Download Portable JSON instead.');
      })
      .finally(() => {
        if (active) setGenerating(false);
      });

    return () => {
      active = false;
    };
  }, [open, snapshot]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !snapshot) return null;

  const hasUnpaidWarning = unpaidCount > 0;
  const shareTitle = snapshot.warSummary.opposingFactionName
    ? `War Payouts vs. ${snapshot.warSummary.opposingFactionName}`
    : 'Ranked War Payout Snapshot';
  const shareText = `Read-only payout breakdown (${snapshot.result.qualifiedMembers.length} qualified members · ${formatDollarAmount(snapshot.result.budget.totalAllocatedCash)} allocated).`;

  const handleWebShareOrCopy = async () => {
    if (!shareUrl) return;
    const res = await shareSnapshotLink({
      title: shareTitle,
      text: shareText,
      url: shareUrl,
    });
    setStatusMessage(res.message);
  };

  const handleCopyOnly = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setStatusMessage('Read-only share link copied to clipboard.');
    } catch {
      setStatusMessage('Clipboard access blocked. Select and copy the link manually.');
    }
  };

  const handleDownloadJson = () => {
    const { filename } = downloadShareSnapshotJson(snapshot);
    setStatusMessage(`Downloaded portable JSON snapshot (${filename}).`);
  };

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
              100% client-only snapshot encoded in the URL hash or JSON. Your Torn API key is never included.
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
            Self-contained Read-Only Link
          </label>
          <textarea
            id="payout-share-link-input"
            readOnly
            rows={3}
            className="textarea textarea-bordered w-full text-xs ledger-num"
            value={generating ? 'Encoding compressed snapshot…' : shareUrl}
          />
          {shareUrl && (
            <p className="text-xs theme-text-muted ledger-num">
              Link length: {shareUrl.length.toLocaleString('en-US')} characters · Client-only hash payload (zero server storage)
            </p>
          )}
        </div>

        {/* Primary & Secondary Share Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={`btn btn-primary btn-sm min-h-11 gap-1.5 ${tableControlFocus}`}
            disabled={generating || !shareUrl || (hasUnpaidWarning && !acknowledgedUnpaid)}
            onClick={() => void handleWebShareOrCopy()}
          >
            <Icon name="letters" />
            <span>Share / Copy Link</span>
          </button>

          <button
            type="button"
            className={`btn btn-outline btn-sm min-h-11 ${tableControlFocus}`}
            disabled={generating || !shareUrl || (hasUnpaidWarning && !acknowledgedUnpaid)}
            onClick={() => void handleCopyOnly()}
          >
            Copy Link
          </button>

          <button
            type="button"
            className={`btn btn-outline btn-sm min-h-11 gap-1.5 ${tableControlFocus}`}
            onClick={handleDownloadJson}
          >
            <Icon name="download" />
            <span>Download JSON</span>
          </button>

          {onPreviewSnapshot && (
            <button
              type="button"
              className={`btn btn-ghost btn-sm min-h-11 ${tableControlFocus}`}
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
