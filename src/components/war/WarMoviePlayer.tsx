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

export function WarMoviePlayer({ movieInput, baseUrl = '' }: WarMoviePlayerProps) {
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
    timeRef.current = 0;
    smoothedRopeRef.current = 0;
    audioRef.current?.stop();
  }, [reel]);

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
