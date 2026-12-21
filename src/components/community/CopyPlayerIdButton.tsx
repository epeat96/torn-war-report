import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../ui/Icon';
import { CREATOR_NAME, CREATOR_TORN_ID } from '../../lib/donators';

export interface CopyPlayerIdButtonProps {
  playerId?: string | number;
  playerName?: string;
  className?: string;
}

type CopyStatus = 'idle' | 'copied' | 'error';

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy execCommand copy fallback.
    }
  }

  if (typeof document === 'undefined' || !document.body) {
    return false;
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';

  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();

  let copied = false;
  try {
    const legacyDoc = document as unknown as { execCommand?: (commandId: string) => boolean };
    copied = typeof legacyDoc.execCommand === 'function' && legacyDoc.execCommand('copy');
  } catch {
    copied = false;
  } finally {
    document.body.removeChild(textarea);
  }

  return copied;
}

/**
 * Interactive one-click copy button for copying a Torn Player ID (default: Epeat [3633222])
 * with visual confirmation and an accessible aria-live="polite" announcement.
 */
export function CopyPlayerIdButton({
  playerId = CREATOR_TORN_ID,
  playerName = CREATOR_NAME,
  className = '',
}: CopyPlayerIdButtonProps) {
  const idText = String(playerId).trim();
  const [status, setStatus] = useState<CopyStatus>('idle');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = useCallback(async () => {
    const ok = await copyTextToClipboard(idText);
    setStatus(ok ? 'copied' : 'error');

    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(() => {
      setStatus('idle');
      timerRef.current = null;
    }, 2600);
  }, [idText]);

  const liveAnnouncement =
    status === 'copied'
      ? `Copied ${playerName}'s Player ID ${idText} to clipboard.`
      : status === 'error'
        ? `Could not copy automatically. ${playerName}'s Player ID is ${idText}.`
        : '';

  return (
    <div className={`inline-flex flex-col items-start gap-1.5 ${className}`.trim()}>
      <button
        type="button"
        onClick={handleCopy}
        className="btn btn-outline border-[var(--theme-border)] text-[var(--theme-text-body)] hover:bg-[var(--color-primary)] hover:text-[var(--color-primary-content)] hover:border-[var(--color-primary)] inline-flex items-center gap-2 font-medium"
        aria-label={`Copy ${playerName}'s Torn Player ID ${idText}`}
        data-copy-status={status}
      >
        {status === 'copied' ? (
          <>
            <Icon name="check" weight="bold" className="w-4 h-4 shrink-0" />
            <span>
              Copied! <span className="ledger-num font-semibold">{idText}</span>
            </span>
          </>
        ) : (
          <>
            <Icon name="letters" weight="light" className="w-4 h-4 shrink-0" />
            <span>
              Copy Player ID <span className="ledger-num font-semibold">{idText}</span>
            </span>
          </>
        )}
      </button>

      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </span>

      {status === 'error' ? (
        <p className="text-xs text-[var(--color-warning)] ledger-num">
          Clipboard blocked — copy manually: <strong>{idText}</strong>
        </p>
      ) : null}
    </div>
  );
}

export default CopyPlayerIdButton;
