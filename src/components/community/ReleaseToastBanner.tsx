import { useCallback, useEffect, useState, type KeyboardEvent } from 'react';
import {
  getLatestRelease,
  markReleaseNoticeDismissed,
  shouldShowReleaseNotice,
  type ChangelogRelease,
  type StorageLike,
} from '../../lib/changelog';

export interface ReleaseToastBannerProps {
  /** Link destination for the full changelog page (defaults to "/whats-new"). */
  whatsNewHref?: string;
  /** Optional release override (defaults to the latest release in CHANGELOG_RELEASES). */
  release?: ChangelogRelease | null;
  /** Optional storage override for testing; defaults to window.localStorage in browsers. */
  storage?: StorageLike | null;
  /**
   * Optional initial visibility override (useful for SSR tests/previews).
   * Defaults to false so SSR never flashes before localStorage is checked on mount.
   */
  initialVisible?: boolean;
}

/**
 * Accessible, dismissible bottom-right press slip notifying returning visitors once per version
 * when a new edition of The Torn Pages has shipped.
 */
export function ReleaseToastBanner({
  whatsNewHref = '/whats-new',
  release = getLatestRelease(),
  storage,
  initialVisible = false,
}: ReleaseToastBannerProps) {
  const [visible, setVisible] = useState<boolean>(initialVisible);

  useEffect(() => {
    if (!release) {
      setVisible(false);
      return;
    }
    if (initialVisible) {
      setVisible(true);
      return;
    }
    setVisible(shouldShowReleaseNotice(release.version, storage));
  }, [release, storage, initialVisible]);

  const handleDismiss = useCallback(() => {
    if (release) {
      markReleaseNoticeDismissed(release.version, storage);
    }
    setVisible(false);
  }, [release, storage]);

  const handleReadChangelog = useCallback(() => {
    if (release) {
      markReleaseNoticeDismissed(release.version, storage);
    }
    setVisible(false);
  }, [release, storage]);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        handleDismiss();
      }
    },
    [handleDismiss],
  );

  if (!visible || !release) {
    return null;
  }

  return (
    <aside
      role="region"
      aria-label={`What's new in version ${release.version}`}
      aria-live="polite"
      onKeyDown={handleKeyDown}
      data-release-toast-version={release.version}
      className="fixed bottom-4 right-4 z-50 w-[min(24rem,calc(100vw-2rem))] border-2 border-[var(--theme-border)] bg-[var(--theme-surface-panel)] text-[var(--theme-text-body)] p-4"
      style={{ boxShadow: 'var(--theme-shadow-raised)' }}
    >
      <div className="flex items-start justify-between gap-3 pb-2.5 border-b border-[var(--theme-separator)]">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="dispatch-stamp">v{release.version}</span>
          <span className="news-byline">Fresh Off the Press</span>
        </div>

        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss release notice"
          className="inline-flex items-center justify-center min-w-11 min-h-11 -mt-2 -mr-2 border border-transparent hover:border-[var(--theme-border)] hover:bg-[var(--theme-surface-raised)] text-[var(--theme-text-body)] transition-colors cursor-pointer shrink-0"
        >
          <svg
            aria-hidden="true"
            focusable="false"
            className="w-4 h-4"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M18 6 6 18" />
            <path d="m6 6 12 12" />
          </svg>
        </button>
      </div>

      <div className="mt-3 space-y-1.5">
        <p className="font-[var(--theme-font-display)] font-bold text-base leading-snug text-[var(--theme-text-body)]">
          {release.headline}
        </p>
        <p className="text-xs leading-relaxed theme-text-muted">{release.summary}</p>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <a
          href={whatsNewHref}
          onClick={handleReadChangelog}
          className="btn btn-primary btn-sm flex-1 min-w-[9rem]"
        >
          Read What&apos;s New
        </a>
        <button
          type="button"
          onClick={handleDismiss}
          className="btn btn-outline btn-sm border-[var(--theme-border)] text-[var(--theme-text-body)] hover:bg-[var(--theme-surface-raised)]"
        >
          Dismiss
        </button>
      </div>
    </aside>
  );
}

export default ReleaseToastBanner;
