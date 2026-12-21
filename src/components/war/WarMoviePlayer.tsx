import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { tableControlFocus } from '../../lib/table-accessibility-controls';
import { WarMovieAudioEngine } from '../../lib/war-movie-audio';
import {
  getPreferredMovieExtension,
  isWarMovieRecordingSupported,
  sanitizeMovieFilename,
  startCanvasMovieRecording,
  triggerWebmDownload,
  WAR_MOVIE_QUALITY_PRESETS,
  type WarMovieRecorderHandle,
  type WarMovieRecordingQuality,
} from '../../lib/war-movie-recorder';
import { renderWarMovieFrame } from '../../lib/war-movie-renderer';
import {
  buildShareableWarMovieLinks,
  generateMovieQrDataUrl,
  type MovieShareEditionMode,
  type ShareableWarMovieResult,
} from '../../lib/war-movie-share';
import {
  generateCinemaTicketPdfBlob,
  generateCinemaTicketPngDataUrl,
} from '../../lib/war-movie-ticket';
import {
  buildWarMovieReel,
  createDemoWarMovieInput,
  sampleWarMovieFrame,
  type BuildWarMovieReelInput,
  type WarMovieFrameState,
  type WarMovieReel,
} from '../../lib/war-movie-timeline';

export interface WarMoviePlayerProps {
  /** Live or cached raw war attack input; when null, offers a one-click sample newsreel preview. */
  movieInput: BuildWarMovieReelInput | null;
  /** Optional base URL prefix for static audio assets (e.g. `import.meta.env.BASE_URL`). */
  baseUrl?: string;
  /** Optional note shown when viewing a standalone shared `#data=` movie link. */
  sharedNotice?: string | null;
}

const SPEED_OPTIONS = [0.5, 1, 2, 5, 10] as const;

function formatClockMmSs(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mm = String(Math.floor(safe / 60)).padStart(2, '0');
  const ss = String(safe % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function formatTctCompact(tsSec: number): string {
  if (!Number.isFinite(tsSec) || tsSec <= 0) return '—';
  const d = new Date(tsSec * 1000);
  if (Number.isNaN(d.getTime())) return '—';
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss} TCT`;
}

function formatTicketDateline(tsSec: number): string {
  if (!Number.isFinite(tsSec) || tsSec <= 0) return 'SPECIAL EDITION';
  const d = new Date(tsSec * 1000);
  if (Number.isNaN(d.getTime())) return 'SPECIAL EDITION';
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  return `${String(d.getUTCDate()).padStart(2, '0')} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()} TCT`;
}

function formatTicketSerial(warId: number | string | null, hits: number): string {
  const raw = warId !== null ? String(warId).replace(/[^0-9A-Za-z]/g, '') : String(hits);
  return `NO. ${raw.padStart(6, '0')}`;
}

export function WarMoviePlayer({
  movieInput,
  baseUrl = '',
  sharedNotice = null,
}: WarMoviePlayerProps) {
  const idPrefix = useId();
  const [useDemoReel, setUseDemoReel] = useState(false);
  const [phraseSeedOffset, setPhraseSeedOffset] = useState(0);

  const effectiveInput = useMemo<BuildWarMovieReelInput | null>(() => {
    const base = movieInput ?? (useDemoReel ? createDemoWarMovieInput() : null);
    if (!base) return null;
    if (phraseSeedOffset === 0) return base;
    return {
      ...base,
      seed: ((base.seed ?? 1924) + phraseSeedOffset * 7919) >>> 0,
    };
  }, [movieInput, useDemoReel, phraseSeedOffset]);

  const reel = useMemo<WarMovieReel | null>(
    () => (effectiveInput ? buildWarMovieReel(effectiveInput) : null),
    [effectiveInput],
  );

  // Playback state
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [hasStartedOnce, setHasStartedOnce] = useState(false);

  // Audio controls state
  const [projectorEnabled, setProjectorEnabled] = useState(true);
  const [musicEnabled, setMusicEnabled] = useState(true);
  const [muted, setMuted] = useState(false);

  // Recording state
  const [recordingQuality, setRecordingQuality] = useState<WarMovieRecordingQuality>('high');
  const [recordingSupported, setRecordingSupported] = useState(false);
  const [preferredFormat, setPreferredFormat] = useState<'mp4' | 'webm'>('mp4');
  const [isRecording, setIsRecording] = useState(false);
  const [recordingStatus, setRecordingStatus] = useState<string | null>(null);
  const [recordingError, setRecordingError] = useState<string | null>(null);
  const qualityPreset = WAR_MOVIE_QUALITY_PRESETS[recordingQuality];

  // Shareable #data URL & Cinema Ticket QR state
  const [shareOpen, setShareOpen] = useState(false);
  const [shareMode, setShareMode] = useState<MovieShareEditionMode>('auto');
  const [shareLoading, setShareLoading] = useState(false);
  const [shareResult, setShareResult] = useState<ShareableWarMovieResult | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [ticketExporting, setTicketExporting] = useState<'pdf' | 'png' | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const [copiedLinkKind, setCopiedLinkKind] = useState<'full' | 'qr' | null>(null);

  // Accessibility & refs
  const [reducedMotion, setReducedMotion] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullscreenSupported, setFullscreenSupported] = useState(true);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<WarMovieAudioEngine | null>(null);
  const recorderRef = useRef<WarMovieRecorderHandle | null>(null);
  const timeRef = useRef(0);
  const smoothedRopeRef = useRef(0);
  const speedRef = useRef(1);
  const isPlayingRef = useRef(false);
  const isRecordingRef = useRef(false);

  speedRef.current = playbackSpeed;
  isPlayingRef.current = isPlaying;
  isRecordingRef.current = isRecording;

  // Detect browser recording capability, fullscreen support, and reduced motion preference on mount
  useEffect(() => {
    setRecordingSupported(isWarMovieRecordingSupported());
    setPreferredFormat(getPreferredMovieExtension(true));
    if (typeof document !== 'undefined') {
      const docEl = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
      };
      setFullscreenSupported(
        Boolean(docEl.requestFullscreen || docEl.webkitRequestFullscreen),
      );
      const syncFullscreen = () => {
        const doc = document as Document & { webkitFullscreenElement?: Element | null };
        const activeEl = doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
        setIsFullscreen(Boolean(activeEl && activeEl === stageRef.current));
      };
      document.addEventListener('fullscreenchange', syncFullscreen);
      document.addEventListener('webkitfullscreenchange', syncFullscreen as EventListener);
      syncFullscreen();
      if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
        setReducedMotion(mq.matches);
        const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
        mq.addEventListener?.('change', onChange);
        return () => {
          document.removeEventListener('fullscreenchange', syncFullscreen);
          document.removeEventListener('webkitfullscreenchange', syncFullscreen as EventListener);
          mq.removeEventListener?.('change', onChange);
        };
      }
      return () => {
        document.removeEventListener('fullscreenchange', syncFullscreen);
        document.removeEventListener('webkitfullscreenchange', syncFullscreen as EventListener);
      };
    }
    return undefined;
  }, []);

  // Audio engine lifecycle
  useEffect(() => {
    const engine = new WarMovieAudioEngine({ baseUrl });
    audioRef.current = engine;
    return () => {
      recorderRef.current?.cancel();
      recorderRef.current = null;
      engine.dispose();
      audioRef.current = null;
    };
  }, [baseUrl]);

  // Sync audio toggles into engine
  useEffect(() => {
    audioRef.current?.setProjectorEnabled(projectorEnabled);
  }, [projectorEnabled]);

  useEffect(() => {
    audioRef.current?.setMusicEnabled(musicEnabled);
  }, [musicEnabled]);

  useEffect(() => {
    audioRef.current?.setMuted(muted);
  }, [muted]);

  // Reset playback cleanly when the underlying reel changes
  useEffect(() => {
    recorderRef.current?.cancel();
    recorderRef.current = null;
    setIsRecording(false);
    setIsPlaying(false);
    setHasStartedOnce(false);
    setCurrentTimeSec(0);
    setShareResult(null);
    setQrDataUrl(null);
    setShareError(null);
    timeRef.current = 0;
    smoothedRopeRef.current = 0;
    audioRef.current?.stop();
  }, [reel]);

  // Generate compressed #data URL & scannable QR code when the Share panel opens
  useEffect(() => {
    if (!shareOpen || !reel) return;
    let cancelled = false;
    setShareLoading(true);
    setShareError(null);

    const basePageUrl =
      typeof window !== 'undefined' && window.location
        ? `${window.location.origin}${window.location.pathname}`
        : baseUrl || '/';

    void (async () => {
      try {
        const result = await buildShareableWarMovieLinks(reel, basePageUrl, {
          seed: effectiveInput?.seed,
          mode: shareMode,
        });
        const qrPng = await generateMovieQrDataUrl(result.qrUrl, 560);
        if (!cancelled) {
          setShareResult(result);
          setQrDataUrl(qrPng);
        }
      } catch (err) {
        if (!cancelled) {
          setShareError(
            err instanceof Error ? err.message : 'Could not encode shareable movie QR code.',
          );
        }
      } finally {
        if (!cancelled) {
          setShareLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [shareOpen, shareMode, reel, effectiveInput?.seed, baseUrl]);

  const drawAtTime = useCallback(
    (targetReel: WarMovieReel, tSec: number, snapRope = false) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const frame = sampleWarMovieFrame(targetReel, tSec);
      if (snapRope) {
        smoothedRopeRef.current = frame.ropePosition;
      } else {
        smoothedRopeRef.current += (frame.ropePosition - smoothedRopeRef.current) * 0.16;
      }

      renderWarMovieFrame(ctx, targetReel, frame, {
        reducedMotion,
        smoothedRopePosition: smoothedRopeRef.current,
        recordingMode: isRecordingRef.current,
      });
    },
    [reducedMotion],
  );

  // Paint current frame whenever idle / scrubbed / reel loads / resolution changes
  useEffect(() => {
    if (!reel) return;
    drawAtTime(reel, timeRef.current, true);
  }, [reel, drawAtTime, recordingQuality]);

  const finishRecordingIfActive = useCallback(async (targetReel: WarMovieReel) => {
    const handle = recorderRef.current;
    if (!handle) return;
    recorderRef.current = null;
    setIsRecording(false);
    try {
      const blob = await handle.stop();
      const filename = sanitizeMovieFilename(
        targetReel.ourFactionName,
        targetReel.opposingFactionName,
        targetReel.warId,
        handle.fileExtension,
      );
      triggerWebmDownload(blob, filename);
      setRecordingStatus(`Saved ${filename} (${(blob.size / (1024 * 1024)).toFixed(1)} MB).`);
    } catch (err) {
      setRecordingError(
        err instanceof Error ? err.message : 'Unable to finalize WebM video download.',
      );
    }
  }, []);

  // Main requestAnimationFrame loop while playing
  useEffect(() => {
    if (!isPlaying || !reel) return;

    let rafId = 0;
    let lastNow = performance.now();
    let lastUiSync = lastNow;

    const tick = (now: number) => {
      const dtSec = Math.min(0.1, Math.max(0, (now - lastNow) / 1000));
      lastNow = now;

      const nextTime = timeRef.current + dtSec * speedRef.current;
      if (nextTime >= reel.totalDurationSec) {
        timeRef.current = reel.totalDurationSec;
        drawAtTime(reel, reel.totalDurationSec, false);
        setCurrentTimeSec(reel.totalDurationSec);
        setIsPlaying(false);
        audioRef.current?.stop();
        if (isRecordingRef.current) {
          void finishRecordingIfActive(reel);
        }
        return;
      }

      timeRef.current = nextTime;
      drawAtTime(reel, nextTime, false);

      // Update React scrubber ~15 times/sec to avoid unnecessary React renders
      if (now - lastUiSync >= 66) {
        lastUiSync = now;
        setCurrentTimeSec(nextTime);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [isPlaying, reel, drawAtTime, finishRecordingIfActive]);

  const handleTogglePlay = async () => {
    if (!reel) return;
    if (isPlaying) {
      setIsPlaying(false);
      audioRef.current?.pause();
      return;
    }

    if (timeRef.current >= reel.totalDurationSec - 0.05) {
      timeRef.current = 0;
      smoothedRopeRef.current = 0;
      setCurrentTimeSec(0);
    }

    setHasStartedOnce(true);
    setIsPlaying(true);
    await audioRef.current?.start();
  };

  const handleRestart = async () => {
    if (!reel) return;
    timeRef.current = 0;
    smoothedRopeRef.current = 0;
    setCurrentTimeSec(0);
    setHasStartedOnce(true);
    drawAtTime(reel, 0, true);
    setIsPlaying(true);
    await audioRef.current?.start();
  };

  const handleScrub = (nextSec: number) => {
    if (!reel) return;
    timeRef.current = nextSec;
    setCurrentTimeSec(nextSec);
    drawAtTime(reel, nextSec, true);
  };

  const handleStartRecording = async () => {
    if (!reel || !canvasRef.current) return;
    setRecordingError(null);
    setRecordingStatus(null);

    try {
      // Reset to 0:00 and start audio so the WebM captures the full movie + soundtrack
      timeRef.current = 0;
      smoothedRopeRef.current = 0;
      setCurrentTimeSec(0);
      setHasStartedOnce(true);
      drawAtTime(reel, 0, true);

      await audioRef.current?.start();
      const audioStream = !muted ? audioRef.current?.getCaptureAudioStream() : null;
      const handle = startCanvasMovieRecording(canvasRef.current, audioStream, {
        quality: recordingQuality,
      });
      recorderRef.current = handle;
      isRecordingRef.current = true;
      setIsRecording(true);
      drawAtTime(reel, 0, true);
      setRecordingStatus(
        `Recording ${qualityPreset.label} (.${handle.fileExtension}) at ${playbackSpeed}× speed… leave this tab open until the finale card completes.`,
      );
      setIsPlaying(true);
    } catch (err) {
      setRecordingError(
        err instanceof Error ? err.message : 'Unable to start WebM recording in this browser.',
      );
      setIsRecording(false);
    }
  };

  const handleCancelRecording = () => {
    recorderRef.current?.cancel();
    recorderRef.current = null;
    setIsRecording(false);
    setIsPlaying(false);
    audioRef.current?.stop();
    setRecordingStatus('Recording cancelled.');
  };

  const handleCopyShareLink = async (kind: 'full' | 'qr') => {
    if (!shareResult) return;
    const url = kind === 'full' ? shareResult.fullUrl : shareResult.qrUrl;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLinkKind(kind);
      window.setTimeout(() => {
        setCopiedLinkKind(curr => (curr === kind ? null : curr));
      }, 2200);
    } catch {
      setShareError('Clipboard access was blocked; select and copy the #data link directly.');
    }
  };

  const makeTicketFilenameSlug = () =>
    `${reel?.ourFactionName ?? 'war'}-vs-${reel?.opposingFactionName ?? 'reel'}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'reel';

  const handleDownloadTicketPdf = async () => {
    if (!shareResult || !reel) return;
    setTicketExporting('pdf');
    setShareError(null);
    try {
      const pdfBlob = await generateCinemaTicketPdfBlob({
        reel,
        fullUrl: shareResult.fullUrl,
        qrUrl: shareResult.qrUrl,
        qrIsSampled: shareResult.qrIsSampled,
        qrHitCount: shareResult.qrHitCount,
        qrVersion: shareResult.qrVersion,
        fullLinkIsHighlights: shareResult.fullLinkIsHighlights,
      });
      const url = URL.createObjectURL(pdfBlob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `war-movie-ticket-${makeTicketFilenameSlug()}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) {
      setShareError(
        err instanceof Error ? err.message : 'Could not render downloadable Cinema Ticket PDF.',
      );
    } finally {
      setTicketExporting(null);
    }
  };

  const handleDownloadTicketPng = async () => {
    if (!shareResult || !reel) return;
    setTicketExporting('png');
    setShareError(null);
    try {
      const ticketPng = await generateCinemaTicketPngDataUrl({
        reel,
        fullUrl: shareResult.fullUrl,
        qrUrl: shareResult.qrUrl,
        qrIsSampled: shareResult.qrIsSampled,
        qrHitCount: shareResult.qrHitCount,
        qrVersion: shareResult.qrVersion,
        fullLinkIsHighlights: shareResult.fullLinkIsHighlights,
      });
      const link = document.createElement('a');
      link.href = ticketPng;
      link.download = `war-movie-ticket-${makeTicketFilenameSlug()}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (err) {
      setShareError(
        err instanceof Error ? err.message : 'Could not render downloadable Cinema Ticket PNG.',
      );
    } finally {
      setTicketExporting(null);
    }
  };

  const handleNativeShare = async () => {
    if (!shareResult || !reel || typeof navigator === 'undefined' || !navigator.share) return;
    try {
      await navigator.share({
        title: `War Movie: ${reel.ourFactionName} vs. ${reel.opposingFactionName}`,
        text: `Watch the silent sepia war movie for ${reel.ourFactionName} vs. ${reel.opposingFactionName}!`,
        url: shareResult.fullUrl,
      });
    } catch {
      // User dismissed share sheet; ignore.
    }
  };

  const handleToggleFullscreen = async () => {
    if (typeof document === 'undefined' || !stageRef.current) return;
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const stageEl = stageRef.current as HTMLDivElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };

    try {
      const activeEl = doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
      if (activeEl) {
        if (doc.exitFullscreen) {
          await doc.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
      } else if (stageEl.requestFullscreen) {
        await stageEl.requestFullscreen();
      } else if (stageEl.webkitRequestFullscreen) {
        await stageEl.webkitRequestFullscreen();
      }
    } catch {
      // Browser declined fullscreen request (e.g., restricted iframe); fail silently.
    }
  };

  const currentFrame: WarMovieFrameState | null = useMemo(
    () => (reel ? sampleWarMovieFrame(reel, currentTimeSec) : null),
    [reel, currentTimeSec],
  );

  // Offline summary-only snapshot state (no raw attack timestamps loaded)
  if (!reel) {
    return (
      <section aria-labelledby={`${idPrefix}-heading`} className="space-y-5">
        <div className="news-entry-header">
          <div className="space-y-1">
            <h2 id={`${idPrefix}-heading`} className="theme-section-title">
              War Movie — Silent Sepia Newsreel
            </h2>
            <p className="news-deck text-sm">
              Watch every Ranked War hit unfold chronologically on vintage sepia celluloid with a
              live Tug-of-War score meter, silent-cinema intertitles, and open-license projector
              &amp; ragtime audio.
            </p>
          </div>
        </div>

        <div className="news-tearout space-y-4">
          <p className="theme-prose text-base text-base-content">
            This offline JSON snapshot stores per-member summary totals rather than individual
            attack timestamps. Connect your Torn API key and load a live or cached Ranked War to
            project the full hit-by-hit movie — or preview the silent cinema right now with a
            sample war reel.
          </p>
          <div>
            <button
              type="button"
              className={`btn btn-primary min-h-11 ${tableControlFocus}`}
              onClick={() => setUseDemoReel(true)}
            >
              Play Sample Demo Reel
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby={`${idPrefix}-heading`} className="space-y-5">
      <div className="news-entry-header">
        <div className="space-y-1">
          <h2 id={`${idPrefix}-heading`} className="theme-section-title">
            War Movie — Silent Sepia Newsreel
          </h2>
          <p className="news-byline">
            {reel.ourFactionName} vs. {reel.opposingFactionName} · {reel.totalWarHits.toLocaleString('en-US')} War Hits ·{' '}
            {reel.cards.length} Title Cards
            {useDemoReel && !movieInput ? ' · Sample Demo Reel' : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-expanded={shareOpen}
            className={`btn btn-outline btn-sm min-h-11 ${tableControlFocus}`}
            disabled={isRecording}
            onClick={() => setShareOpen(prev => !prev)}
          >
            {shareOpen ? 'Hide Share / QR' : 'Share / QR Code'}
          </button>

          <button
            type="button"
            className={`btn btn-outline btn-sm min-h-11 ${tableControlFocus}`}
            disabled={isRecording}
            onClick={() => setPhraseSeedOffset(n => n + 1)}
            title="Pick a fresh set of random silent-cinema intertitle phrases"
          >
            Shuffle Intertitles
          </button>

          {recordingSupported && !isRecording && (
            <>
              <label htmlFor={`${idPrefix}-quality`} className="sr-only">
                Recording quality
              </label>
              <select
                id={`${idPrefix}-quality`}
                value={recordingQuality}
                onChange={e => setRecordingQuality(e.target.value as WarMovieRecordingQuality)}
                aria-label="Recording video quality"
                className={`select select-bordered select-sm min-h-11 ledger-num text-xs ${tableControlFocus}`}
              >
                <option value="high">{WAR_MOVIE_QUALITY_PRESETS.high.label}</option>
                <option value="discord">{WAR_MOVIE_QUALITY_PRESETS.discord.label}</option>
              </select>
              <button
                type="button"
                className={`btn btn-primary btn-sm min-h-11 ${tableControlFocus}`}
                onClick={() => void handleStartRecording()}
              >
                Record &amp; Download .{preferredFormat}
              </button>
            </>
          )}

          {isRecording && (
            <button
              type="button"
              className={`btn btn-error btn-sm min-h-11 ${tableControlFocus}`}
              onClick={handleCancelRecording}
            >
              Cancel Recording
            </button>
          )}
        </div>
      </div>

      {sharedNotice && (
        <div role="note" className="news-clipping text-xs text-base-content">
          {sharedNotice}
        </div>
      )}

      {/* Vintage 1920s Cinema Admission Ticket & Compressed #data Share Panel */}
      {shareOpen && (
        <section
          aria-label="Share war movie cinema ticket and QR code"
          className="news-rate-card space-y-5"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2.5 border-b border-[var(--theme-border)]">
            <div>
              <h3 className="text-lg font-bold text-base-content">
                Cinema Admission Ticket — Shareable #data Link &amp; QR Code
              </h3>
              <p className="text-xs theme-text-muted">
                Deduplicated binary-compressed movie encoded directly into the #data URL &amp; ticket QR — no Torn API key required to watch.
              </p>
            </div>
            {shareResult && (
              <div className="flex flex-wrap items-center gap-2">
                {reel.totalWarHits > 24 && (
                  <div className="inline-flex items-center gap-1" role="group" aria-label="Share edition mode">
                    <button
                      type="button"
                      aria-pressed={shareMode === 'auto'}
                      onClick={() => setShareMode('auto')}
                      className={`btn btn-xs min-h-8 ledger-num ${
                        shareMode === 'auto' ? 'btn-primary' : 'btn-outline'
                      } ${tableControlFocus}`}
                    >
                      Full Reel
                    </button>
                    <button
                      type="button"
                      aria-pressed={shareMode === 'highlights'}
                      onClick={() => setShareMode('highlights')}
                      className={`btn btn-xs min-h-8 ledger-num ${
                        shareMode === 'highlights' ? 'btn-primary' : 'btn-outline'
                      } ${tableControlFocus}`}
                      title="Curate key milestones, broken chains, lead changes & haymakers for a faster-scanning QR"
                    >
                      Highlights Only
                    </button>
                  </div>
                )}
                <span className="badge badge-outline badge-sm ledger-num">
                  {shareResult.fullLinkIsHighlights
                    ? `Highlights: ${shareResult.qrHitCount} / ${shareResult.totalHitCount} hits · QR v${shareResult.qrVersion}-L`
                    : shareResult.qrIsSampled
                      ? `QR v${shareResult.qrVersion}-L: ${shareResult.qrHitCount} / ${shareResult.totalHitCount} hits · PDF has 100%`
                      : `Full Reel: all ${shareResult.totalHitCount} hits in QR v${shareResult.qrVersion}-L`}
                </span>
              </div>
            )}
          </div>

          {shareLoading && (
            <p className="text-sm theme-text-muted ledger-num">
              Deduplicating fighters, packing binary columns &amp; printing your cinema ticket…
            </p>
          )}

          {shareError && (
            <p role="alert" className="text-xs font-medium text-error">
              {shareError}
            </p>
          )}

          {shareResult && !shareLoading && (
            <div className="space-y-5">
              {/* Styled 1920s Vintage Cinema Ticket (high-contrast sepia parchment on dark mat) */}
              <div className="bg-[#120d08] p-3 sm:p-4 border border-[var(--theme-border)]">
                <div
                  className="relative bg-gradient-to-br from-[#f3e5c3] to-[#e9d6ad] text-[#1a130b] border-2 border-[#1a130b] grid grid-cols-1 md:grid-cols-[1fr_auto] overflow-hidden"
                  role="region"
                  aria-label={`Cinema admission ticket for ${reel.ourFactionName} versus ${reel.opposingFactionName}`}
                >
                  {/* Decorative concave cinema-ticket side cutouts */}
                  <span
                    aria-hidden="true"
                    className="hidden sm:block absolute -left-3.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-[#120d08] border-2 border-[#1a130b]"
                  />
                  <span
                    aria-hidden="true"
                    className="hidden sm:block absolute -right-3.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-[#120d08] border-2 border-[#1a130b]"
                  />

                  {/* Main Admission Ticket Body */}
                  <div className="p-4 sm:p-5 sm:pl-7 flex flex-col justify-between">
                    <div className="border-2 border-[#1a130b] p-1">
                      <div className="border border-[#8f6c3d] p-3 sm:p-4 flex flex-col items-center text-center gap-2.5">
                        {/* Solid Ink Marquee Header */}
                        <div className="w-full bg-[#1a130b] text-[#f3e5c3] px-3 py-1.5 text-[11px] sm:text-xs font-bold tracking-[0.14em] uppercase ledger-num">
                          ★ The Torn Pages Bijou Cinema · Admit One ★
                        </div>

                        {/* War ID, Dateline & Serial */}
                        <p className="text-[11px] sm:text-xs font-semibold tracking-wider uppercase text-[#5c462c] ledger-num">
                          {reel.warId !== null
                            ? `Ranked War #${String(reel.warId)}`
                            : 'Silent Sepia Newsreel'}{' '}
                          · {formatTicketDateline(reel.warStart)} ·{' '}
                          {formatTicketSerial(reel.warId, reel.totalWarHits)}
                        </p>

                        <hr className="w-4/5 border-t border-[#8f6c3d]/70" />

                        {/* War Title / Feature Film Headline */}
                        <h4
                          className="text-xl sm:text-2xl font-extrabold leading-tight text-[#1a130b] break-words max-w-full"
                          style={{ fontFamily: '"Newsreader", Georgia, serif' }}
                        >
                          {reel.ourFactionName} <span className="italic font-semibold">vs.</span>{' '}
                          {reel.opposingFactionName}
                        </h4>

                        {/* Score & Hit Count */}
                        <p className="text-xs sm:text-sm font-bold tracking-wide text-[#1a130b] ledger-num">
                          SCORE {Math.round(reel.finalOurScore).toLocaleString('en-US')} —{' '}
                          {Math.round(reel.finalTheirScore).toLocaleString('en-US')} ·{' '}
                          {reel.totalWarHits.toLocaleString('en-US')} WAR HITS
                        </p>

                        {/* Pressed Crimson Stamp */}
                        <div className="inline-block border-2 border-[#8f2d21] text-[#8f2d21] px-3 py-1 text-xs font-bold tracking-wider uppercase ledger-num">
                          {reel.winnerSide === 'ongoing'
                            ? 'Live War In Progress'
                            : reel.winnerSide === 'draw'
                              ? 'Dead Heat — Draw'
                              : `Victory: ${reel.winnerName ?? 'Winner'}`}
                        </div>

                        {/* Admission Fine Print */}
                        <p className="text-[10px] sm:text-[11px] font-semibold tracking-wider uppercase text-[#5c462c] ledger-num pt-1">
                          Silent Sepia Picture · Projector &amp; 1916 Ragtime Audio · No API Key Needed
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Perforated Tear-Off QR Admission Stub */}
                  <div className="border-t-2 md:border-t-0 md:border-l-2 border-dashed border-[#5c462c] p-4 sm:p-5 sm:pr-7 flex flex-col items-center justify-center gap-2 bg-[#efe0bc]/70 md:min-w-[272px]">
                    <p className="text-[11px] font-bold tracking-[0.16em] uppercase text-[#1a130b] ledger-num">
                      Scan To Watch
                    </p>
                    {qrDataUrl && (
                      <div className="p-1.5 bg-[#f8eed6] border-2 border-[#1a130b] inline-block">
                        <img
                          src={qrDataUrl}
                          alt={`Cinema ticket QR code for ${reel.ourFactionName} vs ${reel.opposingFactionName} war movie`}
                          width={220}
                          height={220}
                          style={{ imageRendering: 'pixelated' }}
                          className="w-52 h-52 sm:w-56 sm:h-56 block"
                        />
                      </div>
                    )}
                    <p className="text-[10px] font-bold tracking-wider uppercase text-[#5c462c] ledger-num text-center">
                      {shareResult.qrIsSampled
                        ? `QR v${shareResult.qrVersion} (${shareResult.qrHitCount}/${shareResult.totalHitCount} hits)`
                        : `Full Reel (${shareResult.totalHitCount} hits) · QR v${shareResult.qrVersion}`}
                    </p>
                  </div>
                </div>
              </div>

              {/* Ticket Download & Compressed #data Link Controls */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs ledger-num theme-text-muted">
                  <label
                    htmlFor={`${idPrefix}-share-url`}
                    className="font-semibold uppercase tracking-wider text-base-content"
                  >
                    Compressed #data Movie Link ({shareResult.fullUrl.length.toLocaleString('en-US')} chars)
                  </label>
                  <span>
                    M3 Binary: {shareResult.rawBinaryBytes.toLocaleString('en-US')} B → Deflate:{' '}
                    {shareResult.compressedBytes.toLocaleString('en-US')} B · Base41 Alphanumeric (QR v{shareResult.qrVersion}-L)
                  </span>
                </div>

                <input
                  id={`${idPrefix}-share-url`}
                  type="text"
                  readOnly
                  value={shareResult.fullUrl}
                  onFocus={e => e.currentTarget.select()}
                  className={`input input-bordered input-sm w-full ledger-num text-xs ${tableControlFocus}`}
                />

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={ticketExporting !== null}
                    onClick={() => void handleDownloadTicketPdf()}
                    className={`btn btn-primary btn-sm min-h-11 ${tableControlFocus}`}
                  >
                    {ticketExporting === 'pdf'
                      ? 'Pressing Clickable PDF…'
                      : 'Download Clickable Ticket PDF'}
                  </button>

                  <button
                    type="button"
                    disabled={ticketExporting !== null}
                    onClick={() => void handleDownloadTicketPng()}
                    className={`btn btn-outline btn-sm min-h-11 ${tableControlFocus}`}
                  >
                    {ticketExporting === 'png' ? 'Printing Ticket PNG…' : 'Download Ticket PNG'}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCopyShareLink('full')}
                    className={`btn btn-outline btn-sm min-h-11 ${tableControlFocus}`}
                  >
                    {copiedLinkKind === 'full'
                      ? shareResult.fullLinkIsHighlights
                        ? 'Copied Highlights Link!'
                        : 'Copied Full #data Link!'
                      : shareResult.fullLinkIsHighlights
                        ? 'Copy Highlights #data Link'
                        : 'Copy Full #data Link'}
                  </button>

                  {shareResult.qrIsSampled && !shareResult.fullLinkIsHighlights && (
                    <button
                      type="button"
                      onClick={() => void handleCopyShareLink('qr')}
                      className={`btn btn-outline btn-sm min-h-11 ${tableControlFocus}`}
                    >
                      {copiedLinkKind === 'qr'
                        ? 'Copied QR Highlights Link!'
                        : `Copy Compact QR Link (${shareResult.qrUrl.length.toLocaleString('en-US')} chars)`}
                    </button>
                  )}

                  {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
                    <button
                      type="button"
                      onClick={() => void handleNativeShare()}
                      className={`btn btn-outline btn-sm min-h-11 ${tableControlFocus}`}
                    >
                      Share…
                    </button>
                  )}
                </div>

                {shareResult.qrIsSampled && (
                  <p className="text-xs theme-text-muted leading-relaxed">
                    {shareMode === 'highlights' ? (
                      <>
                        <strong>Highlights Edition</strong> curates {shareResult.qrHitCount.toLocaleString('en-US')}{' '}
                        key moments from this {shareResult.totalHitCount.toLocaleString('en-US')}-hit war — preserving
                        chain milestones, broken chains, lead swings, retaliations, quiet gaps, and the exact final
                        score inside a faster-scanning QR v{shareResult.qrVersion}-L. Switch back to{' '}
                        <strong>Full Reel</strong> or <strong>Record &amp; Download .{preferredFormat}</strong> to
                        share every hit.
                      </>
                    ) : shareResult.fullLinkIsHighlights ? (
                      <>
                        This colossal {shareResult.totalHitCount.toLocaleString('en-US')}-hit Diamond slugfest exceeds
                        safe browser URL limits, so both the ticket link ({shareResult.fullHitCount.toLocaleString('en-US')}{' '}
                        highlights) and QR stub ({shareResult.qrHitCount.toLocaleString('en-US')} highlights) showcase
                        the key chain milestones, broken chains, lead swings, and exact final score. To share the
                        complete 100% hit-by-hit film, use <strong>Record &amp; Download .{preferredFormat}</strong>.
                      </>
                    ) : (
                      <>
                        This {shareResult.totalHitCount.toLocaleString('en-US')}-hit war exceeds the physical
                        23,648-bit limit of QR Version 40-L, so the QR stub packs{' '}
                        {shareResult.qrHitCount.toLocaleString('en-US')} curated highlights (chain milestones, broken
                        chains, lead swings, and exact final score). <strong>Download Clickable Ticket PDF</strong> or{' '}
                        <strong>Copy Full #data Link</strong> embeds <strong>100% of all hits</strong> — or use{' '}
                        <strong>Record &amp; Download .{preferredFormat}</strong> to share the full video directly.
                      </>
                    )}
                  </p>
                )}

                <p className="text-xs theme-text-muted">
                  Privacy: Both the clickable PDF ticket and QR code encode only public war movie events — never your Torn API key.
                </p>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Screen-reader live announcement for intertitles and finale */}
      <div className="sr-only" role="status" aria-live="polite">
        {currentFrame?.activeCard
          ? `${currentFrame.activeCard.kicker}: ${currentFrame.activeCard.headline}`
          : currentFrame
            ? `Hit ${currentFrame.landedHitCount} of ${reel.totalWarHits}. ${reel.ourFactionName} ${Math.round(currentFrame.ourScore)}, ${reel.opposingFactionName} ${Math.round(currentFrame.theirScore)}.`
            : ''}
      </div>

      {/* 16:9 Sepia Silent-Cinema Stage */}
      <div
        ref={stageRef}
        className={`relative bg-[#120d08] border-2 border-[var(--theme-border)] overflow-hidden ${
          isFullscreen ? 'flex items-center justify-center w-screen h-screen border-0' : ''
        }`}
      >
        <canvas
          ref={canvasRef}
          width={qualityPreset.width}
          height={qualityPreset.height}
          aria-label={`Silent sepia war movie for ${reel.ourFactionName} versus ${reel.opposingFactionName}`}
          className={
            isFullscreen
              ? 'max-w-full max-h-full w-auto h-auto aspect-video block'
              : 'w-full h-auto block aspect-video'
          }
        />

        {isRecording && (
          <div className="absolute top-3 right-3 inline-flex items-center gap-2 px-2.5 py-1 bg-[#120d08]/90 border border-error text-error text-xs ledger-num font-semibold">
            <span className="inline-block w-2 h-2 rounded-full bg-error animate-pulse" aria-hidden="true" />
            <span>REC {Math.round((currentTimeSec / Math.max(0.1, reel.totalDurationSec)) * 100)}%</span>
          </div>
        )}

        {isFullscreen && (
          <div className="absolute bottom-4 right-4 flex items-center gap-2 bg-[#120d08]/85 border border-[#c8a66e]/60 p-1.5">
            <button
              type="button"
              disabled={isRecording}
              onClick={() => void handleTogglePlay()}
              className={`btn btn-xs btn-primary min-h-9 ${tableControlFocus}`}
            >
              {isPlaying ? '❚❚ Pause' : '▶ Play'}
            </button>
            <button
              type="button"
              onClick={() => setMuted(prev => !prev)}
              className={`btn btn-xs ${muted ? 'btn-warning' : 'btn-outline'} min-h-9 ${tableControlFocus}`}
            >
              {muted ? 'Unmute' : 'Mute'}
            </button>
            <button
              type="button"
              onClick={() => void handleToggleFullscreen()}
              className={`btn btn-xs btn-outline min-h-9 ${tableControlFocus}`}
            >
              Exit Fullscreen
            </button>
          </div>
        )}

        {!isPlaying && !hasStartedOnce && (
          <div className="absolute inset-0 flex items-end justify-center pb-8 bg-gradient-to-t from-[#120d08]/80 via-transparent to-transparent">
            <button
              type="button"
              onClick={() => void handleTogglePlay()}
              className={`btn btn-primary btn-lg min-h-12 px-8 shadow-lg font-bold tracking-wide ${tableControlFocus}`}
            >
              ▶ Start Projector
            </button>
          </div>
        )}
      </div>

      {/* Projection Booth Control Deck */}
      <div className="news-rate-card space-y-4">
        {/* Timeline Scrubber */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs ledger-num theme-text-muted">
            <label htmlFor={`${idPrefix}-scrubber`} className="font-semibold text-base-content">
              Reel Timeline
            </label>
            <span>
              {formatClockMmSs(currentTimeSec)} / {formatClockMmSs(reel.totalDurationSec)}
              {currentFrame ? ` · Hit ${currentFrame.landedHitCount.toLocaleString('en-US')} / ${reel.totalWarHits.toLocaleString('en-US')}` : ''}
            </span>
          </div>

          <input
            id={`${idPrefix}-scrubber`}
            type="range"
            min={0}
            max={reel.totalDurationSec}
            step={0.05}
            value={Math.min(currentTimeSec, reel.totalDurationSec)}
            disabled={isRecording}
            onChange={e => handleScrub(Number(e.target.value))}
            aria-label="Scrub war movie timeline"
            className={`w-full accent-[var(--color-primary)] cursor-pointer min-h-7 ${tableControlFocus}`}
          />

          {/* Quick Scene Chapter Markers */}
          {reel.cards.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1" aria-label="Movie scene chapters">
              {reel.cards.map(card => (
                <button
                  key={card.id}
                  type="button"
                  disabled={isRecording}
                  onClick={() => handleScrub(card.startSec + 0.15)}
                  className={`btn btn-xs btn-outline min-h-8 ledger-num ${tableControlFocus}`}
                >
                  {card.kind === 'opening'
                    ? 'Opening'
                    : card.kind === 'finale'
                      ? 'Finale'
                      : card.kind === 'lead-change'
                        ? 'Lead Change'
                        : card.kind === 'gap'
                          ? 'Intermission'
                          : card.kind === 'blitz'
                            ? 'Blitz'
                            : 'Final Act'}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Transport, Speed & Audio Booth Controls */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-[var(--theme-separator)]">
          {/* Play / Pause / Restart */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isRecording}
              onClick={() => void handleTogglePlay()}
              className={`btn btn-primary btn-sm min-h-11 px-4 ${tableControlFocus}`}
            >
              {isPlaying ? '❚❚ Pause' : currentTimeSec >= reel.totalDurationSec - 0.1 ? '↻ Replay' : '▶ Play'}
            </button>
            <button
              type="button"
              disabled={isRecording}
              onClick={() => void handleRestart()}
              className={`btn btn-outline btn-sm min-h-11 ${tableControlFocus}`}
            >
              Restart
            </button>
          </div>

          {/* Playback Speed Selector */}
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Playback speed">
            <span className="news-byline mr-1">Speed</span>
            {SPEED_OPTIONS.map(speed => (
              <button
                key={speed}
                type="button"
                disabled={isRecording}
                aria-pressed={playbackSpeed === speed}
                onClick={() => setPlaybackSpeed(speed)}
                className={`btn btn-xs min-h-9 ledger-num ${
                  playbackSpeed === speed ? 'btn-primary' : 'btn-outline'
                } ${tableControlFocus}`}
              >
                {speed}×
              </button>
            ))}
          </div>

          {/* Open-License Audio Controls */}
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor={`${idPrefix}-projector`} className="cursor-pointer inline-flex items-center gap-2 text-xs font-medium">
              <input
                id={`${idPrefix}-projector`}
                type="checkbox"
                className="checkbox checkbox-sm checkbox-primary"
                checked={projectorEnabled}
                onChange={e => setProjectorEnabled(e.target.checked)}
              />
              <span>Projector</span>
            </label>

            <label htmlFor={`${idPrefix}-music`} className="cursor-pointer inline-flex items-center gap-2 text-xs font-medium">
              <input
                id={`${idPrefix}-music`}
                type="checkbox"
                className="checkbox checkbox-sm checkbox-primary"
                checked={musicEnabled}
                onChange={e => setMusicEnabled(e.target.checked)}
              />
              <span>Ragtime Piano</span>
            </label>

            <button
              type="button"
              aria-pressed={muted}
              onClick={() => setMuted(prev => !prev)}
              className={`btn btn-xs min-h-9 ${muted ? 'btn-warning' : 'btn-outline'} ${tableControlFocus}`}
            >
              {muted ? 'Unmute' : 'Mute'}
            </button>

            {fullscreenSupported && (
              <button
                type="button"
                aria-pressed={isFullscreen}
                onClick={() => void handleToggleFullscreen()}
                className={`btn btn-xs btn-outline min-h-9 ${tableControlFocus}`}
              >
                {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
              </button>
            )}
          </div>
        </div>

        {recordingStatus && (
          <p role="status" aria-live="polite" className="text-xs font-medium text-base-content">
            {recordingStatus}
          </p>
        )}

        {recordingError && (
          <p role="alert" className="text-xs font-medium text-error">
            {recordingError}
          </p>
        )}
      </div>

      {/* Accessible Chronological Transcript & Open-License Audio Credits */}
      <details className="war-disclosure war-disclosure-inset">
        <summary className={tableControlFocus}>
          <span className="war-disclosure-title">Accessible Reel Transcript ({reel.hits.length.toLocaleString('en-US')} hits)</span>
          <span className="war-disclosure-hint">
            Read the chronological scene cards and war hits as plain text.
          </span>
        </summary>
        <div className="war-disclosure-body space-y-3 max-h-80 overflow-y-auto">
          <ol className="space-y-1.5 text-xs ledger-num">
            {reel.hits.slice(0, 200).map(hit => (
              <li key={hit.id} className="border-b border-dotted border-[var(--theme-separator)] pb-1">
                <span className="theme-text-muted">[{formatTctCompact(hit.timestamp)}]</span>{' '}
                <strong>{hit.attackerName}</strong> {hit.result.toLowerCase()}{' '}
                <strong>{hit.defenderName}</strong>
                {hit.isWin && hit.respectGain > 0 ? ` (+${hit.respectGain.toFixed(2)})` : ''}{' '}
                <span className="theme-text-muted">
                  · Score {Math.round(hit.ourScoreAfter)}–{Math.round(hit.theirScoreAfter)}
                </span>
              </li>
            ))}
            {reel.hits.length > 200 && (
              <li className="italic theme-text-muted">
                …plus {(reel.hits.length - 200).toLocaleString('en-US')} additional hits in the full reel.
              </li>
            )}
          </ol>
        </div>
      </details>

      <p className="text-xs theme-text-muted ledger-num">
        Open-license cinema audio: Super-8 Film Projector by Work With Sounds / La Fonderie (CC BY 4.0) ·
        1916 <em>Maple Leaf Rag</em> piano roll by Scott Joplin (Public Domain) via Wikimedia Commons.
      </p>
    </section>
  );
}

export default WarMoviePlayer;
