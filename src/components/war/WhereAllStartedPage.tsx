import { useEffect, useState } from 'react';
import { loadWhereItAllStartedMovie } from '../../lib/easter-egg-where-it-all-started';
import type { DecodedSharedWarMovie } from '../../lib/war-movie-share';
import { WarMoviePlayer } from './WarMoviePlayer';

export interface WhereAllStartedPageProps {
  baseUrl?: string;
}

export function WhereAllStartedPage({ baseUrl = '' }: WhereAllStartedPageProps) {
  const [movie, setMovie] = useState<DecodedSharedWarMovie | null>(null);
  const [error, setError] = useState<string | null>(null);
  const homeHref = `${baseUrl.replace(/\/$/, '')}/`;

  useEffect(() => {
    let cancelled = false;
    void loadWhereItAllStartedMovie()
      .then(decoded => {
        if (!cancelled) setMovie(decoded);
      })
      .catch(err => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not open this archive reel.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="news-entry space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--theme-separator)]">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="dispatch-stamp">Archive Vault · Secret Reel</span>
          <span className="news-byline">Where It All Started</span>
        </div>
        <a href={homeHref} className="btn btn-outline btn-xs min-h-9">
          &larr; Back to War Report
        </a>
      </div>

      {error && (
        <div role="alert" className="news-clipping border-error text-sm text-error">
          {error}
        </div>
      )}

      {!movie && !error && (
        <p className="text-sm theme-text-muted ledger-num py-6">
          Threading the archive reel onto the projector…
        </p>
      )}

      {movie && (
        <WarMoviePlayer
          movieInput={movie.movieInput}
          baseUrl={baseUrl}
          sharedNotice="You found the hidden archive screening: Where It All Started — Rosharan Alliance vs. Unsupervised Adults (551 war hits)."
        />
      )}
    </div>
  );
}

export default WhereAllStartedPage;
