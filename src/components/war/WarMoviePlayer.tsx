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
import {
  formatWarResultVerb,
  renderWarMovieFrame,
} from '../../lib/war-movie-renderer';
import {
  buildHighlightsReelFromReel,
  buildShareableWarMovieLinks,
  generateMovieQrDataUrl,
  RECOMMENDED_HIGHLIGHTS_HIT_THRESHOLD,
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
  createDiamond24kMockWarMovieInput,
  CREDITS_INTRO_SEC,
  CREDITS_PER_ACCOLADE_SEC,
  pickDefaultDurationSecForHits,
  sampleWarMovieFrame,
  WAR_MOVIE_DURATION_PRESETS,
  type BuildWarMovieReelInput,
  type WarMovieCardKind,
  type WarMovieFrameState,
  type WarMovieIntertitleCard,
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

function formatTctHm(tsSec?: number): string | null {
  if (!tsSec || !Number.isFinite(tsSec) || tsSec <= 0) return null;
  const d = new Date(tsSec * 1000);
  if (Number.isNaN(d.getTime())) return null;
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function describeTimelinePhase(
  reel: WarMovieReel,
  frame: WarMovieFrameState,
  timeSec: number,
): string {
  const card = frame.activeCard;
  if (card?.kind === 'opening') return 'Opening Title';
  if (card?.kind === 'finale') {
    return `Verdict · ${reel.totalWarHits.toLocaleString('en-US')} hits`;
  }
  if (card?.kind === 'tug-of-war-graph') return 'Tug-of-War Graph';
  if (card?.kind === 'accolades-credits') {
    const elapsed = Math.max(0, timeSec - card.startSec);
    const totalAccolades = reel.accolades.length;
    if (elapsed < CREDITS_INTRO_SEC) return 'Credits · Intro';
    if (totalAccolades > 0 && elapsed < CREDITS_INTRO_SEC + totalAccolades * CREDITS_PER_ACCOLADE_SEC) {
      const idx = Math.min(
        totalAccolades - 1,
        Math.floor((elapsed - CREDITS_INTRO_SEC) / CREDITS_PER_ACCOLADE_SEC),
      );
      return `Credits · Honor ${idx + 1} / ${totalAccolades}`;
    }
    return 'Credits · Cast Roll';
  }
  return `Hit ${frame.landedHitCount.toLocaleString('en-US')} / ${reel.totalWarHits.toLocaleString('en-US')}`;
}

interface ChapterNavItem {
  card: WarMovieIntertitleCard;
  label: string;
  tooltip: string;
}

function buildChapterNavItems(cards: WarMovieIntertitleCard[]): ChapterNavItem[] {
  const totals: Partial<Record<WarMovieCardKind, number>> = {};
  for (const card of cards) {
    totals[card.kind] = (totals[card.kind] ?? 0) + 1;
  }
  const seen: Partial<Record<WarMovieCardKind, number>> = {};

  return cards.map(card => {
    const ord = (seen[card.kind] ?? 0) + 1;
    seen[card.kind] = ord;
    const total = totals[card.kind] ?? 1;
    const tct = formatTctHm(card.warTimestamp);
    const clock = formatClockMmSs(card.startSec);

    let label: string;
    let fullName: string;

    switch (card.kind) {
      case 'opening':
        label = 'Opening';
        fullName = 'Opening Title';
        break;
      case 'gap':
        label = tct
          ? total > 1
            ? `Break #${ord} · ${tct}`
            : `Break · ${tct}`
          : total > 1
            ? `Break #${ord}`
            : 'Break';
        fullName = total > 1 ? `Intermission #${ord}` : 'Intermission';
        break;
      case 'lead-change':
        label = total > 1 ? `Lead #${ord}` : 'Lead Change';
        fullName = total > 1 ? `Lead Change #${ord}` : 'Lead Change';
        break;
      case 'chain-break':
        label = total > 1 ? `Chain Break #${ord}` : 'Chain Break';
        fullName = total > 1 ? `Chain Break #${ord}` : 'Chain Break';
        break;
      case 'blitz':
        label = total > 1 ? `Blitz #${ord}` : 'Blitz';
        fullName = total > 1 ? `Blitz #${ord}` : 'Blitz';
        break;
      case 'climax':
        label = 'Final Act';
        fullName = 'Final Act';
        break;
      case 'finale':
        label = 'Verdict';
        fullName = 'Final Verdict';
        break;
      case 'tug-of-war-graph':
        label = 'Graph';
        fullName = 'Tug-of-War Graph';
        break;
      case 'accolades-credits':
        label = 'Credits';
        fullName = 'Accolades Credits';
        break;
      default:
        label = card.kicker || 'Scene';
        fullName = card.kicker || 'Scene';
        break;
    }

    const timeNote = tct ? `${clock} (${tct} TCT)` : clock;
    const tooltip = `${fullName} · ${timeNote}`;
    return { card, label, tooltip };
  });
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
  const [useDemoReel, setUseDemoReel] = useState<'none' | 'small' | 'diamond24k'>('none');
  const [phraseSeedOffset, setPhraseSeedOffset] = useState(0);
  const [theaterCut, setTheaterCut] = useState<'full' | 'highlights'>('full');
  const [customDurationSec, setCustomDurationSec] = useState<number | null>(null);

  const baseInput = useMemo<BuildWarMovieReelInput | null>(() => {
    const base =
      movieInput ??
      (useDemoReel === 'diamond24k'
        ? createDiamond24kMockWarMovieInput()
        : useDemoReel === 'small'
          ? createDemoWarMovieInput()
          : null);
    if (!base) return null;
    if (phraseSeedOffset === 0) return base;
    return {
      ...base,
      seed: ((base.seed ?? 1924) + phraseSeedOffset * 7919) >>> 0,
    };
  }, [movieInput, useDemoReel, phraseSeedOffset]);

  // Reset manual length override when switching to a completely different war
  useEffect(() => {
    setCustomDurationSec(null);
  }, [movieInput, useDemoReel]);

  const effectiveInput = useMemo<BuildWarMovieReelInput | null>(() => {
    if (!baseInput) return null;
    if (customDurationSec === null) return baseInput;
    return {
      ...baseInput,
      targetDurationSec: customDurationSec,
    };
  }, [baseInput, customDurationSec]);

  const fullReel = useMemo<WarMovieReel | null>(
    () => (effectiveInput ? buildWarMovieReel(effectiveInput) : null),
    [effectiveInput],
  );

  const canSwitchToHighlights = Boolean(fullReel && fullReel.totalWarHits > 24);

  const reel = useMemo<WarMovieReel | null>(() => {
    if (!fullReel) return null;
    if (theaterCut === 'highlights' && fullReel.totalWarHits > 24) {
      return buildHighlightsReelFromReel(fullReel, {
        seed: effectiveInput?.seed,
        targetDurationSec: customDurationSec,
      });
    }
    return fullReel;
  }, [fullReel, theaterCut, effectiveInput?.seed, customDurationSec]);

  const activeDurationSec = useMemo(
    () => customDurationSec ?? (reel ? pickDefaultDurationSecForHits(reel.totalWarHits) : 120),
    [customDurationSec, reel],
  );

  // Playback state
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [hasStartedOnce, setHasStartedOnce] = useState(false);
  const [scrubberHover, setScrubberHover] = useState<{ sec: number; pct: number } | null>(null);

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

  // Generate share link & cinema ticket QR code when the Share panel opens
  useEffect(() => {
    if (!shareOpen || !fullReel) return;
    let cancelled = false;
    setShareLoading(true);
    setShareError(null);

    const basePageUrl =
      typeof window !== 'undefined' && window.location
        ? `${window.location.origin}${window.location.pathname}`
        : baseUrl || '/';

    void (async () => {
      try {
        const result = await buildShareableWarMovieLinks(fullReel, basePageUrl, {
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
            err instanceof Error ? err.message : 'Could not make the share link and QR ticket.',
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
  }, [shareOpen, shareMode, fullReel, effectiveInput?.seed, baseUrl]);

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

  const handleTogglePlay = useCallback(async () => {
    if (!reel) return;
    if (isPlayingRef.current) {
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
  }, [reel]);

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

  const handleScrub = useCallback(
    (nextSec: number) => {
      if (!reel) return;
      const clamped = Math.max(0, Math.min(reel.totalDurationSec, nextSec));
      timeRef.current = clamped;
      setCurrentTimeSec(clamped);
      drawAtTime(reel, clamped, true);
    },
    [reel, drawAtTime],
  );

  const handleJumpToChapter = useCallback(
    (card: WarMovieIntertitleCard) => {
      if (!reel) return;
      let targetSec: number;
      if (card.kind === 'opening') {
        targetSec = 0;
      } else if (card.kind === 'tug-of-war-graph') {
        // When paused, jump straight to a fully drawn graph so it's immediately readable
        targetSec = isPlayingRef.current
          ? card.startSec + 0.25
          : card.startSec + (card.endSec - card.startSec) * 0.78;
      } else if (card.kind === 'accolades-credits') {
        // When paused, land directly on Honor #1 cleanly centered instead of a dim fade-in
        targetSec = isPlayingRef.current
          ? card.startSec + 0.25
          : reel.accolades.length > 0
            ? Math.min(card.endSec - 0.5, card.startSec + CREDITS_INTRO_SEC + 0.85)
            : Math.min(card.endSec - 0.3, card.startSec + 0.45);
      } else {
        targetSec = Math.min(card.endSec - 0.25, card.startSec + 0.35);
      }
      setHasStartedOnce(true);
      handleScrub(targetSec);
    },
    [reel, handleScrub],
  );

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
    if (!shareResult || !fullReel) return;
    setTicketExporting('pdf');
    setShareError(null);
    try {
      const pdfBlob = await generateCinemaTicketPdfBlob({
        reel: fullReel,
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
        err instanceof Error ? err.message : 'Could not create the Cinema Ticket PDF.',
      );
    } finally {
      setTicketExporting(null);
    }
  };

  const handleDownloadTicketPng = async () => {
    if (!shareResult || !fullReel) return;
    setTicketExporting('png');
    setShareError(null);
    try {
      const ticketPng = await generateCinemaTicketPngDataUrl({
        reel: fullReel,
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
        err instanceof Error ? err.message : 'Could not create the Cinema Ticket image.',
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

  const handleToggleFullscreen = useCallback(async () => {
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
  }, []);

  // Keyboard shortcuts: Space play/pause, Left/Right skip 5s, Shift+Left/Right jump chapters, M mute, F fullscreen
  useEffect(() => {
    if (!reel || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (isRecordingRef.current) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isTextInput =
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(target?.isContentEditable) ||
        (tag === 'INPUT' && (target as HTMLInputElement).type !== 'range');
      if (isTextInput) return;

      if (e.code === 'Space') {
        if (tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY') return;
        e.preventDefault();
        void handleTogglePlay();
        return;
      }

      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (tag === 'INPUT' && !e.shiftKey) return;
        e.preventDefault();
        if (e.shiftKey && reel.cards.length > 0) {
          const t = timeRef.current;
          if (e.key === 'ArrowRight') {
            const next = reel.cards.find(c => c.startSec > t + 0.45);
            handleJumpToChapter(next ?? reel.cards[reel.cards.length - 1]);
          } else {
            let prev = reel.cards[0];
            for (const c of reel.cards) {
              if (c.startSec < t - 1.2) prev = c;
              else break;
            }
            handleJumpToChapter(prev);
          }
        } else {
          const delta = e.key === 'ArrowRight' ? 5 : -5;
          setHasStartedOnce(true);
          handleScrub(timeRef.current + delta);
        }
        return;
      }

      if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        setMuted(prev => !prev);
        return;
      }

      if ((e.key === 'f' || e.key === 'F') && fullscreenSupported) {
        e.preventDefault();
        void handleToggleFullscreen();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [reel, fullscreenSupported, handleTogglePlay, handleScrub, handleJumpToChapter, handleToggleFullscreen]);

  const currentFrame: WarMovieFrameState | null = useMemo(
    () => (reel ? sampleWarMovieFrame(reel, currentTimeSec) : null),
    [reel, currentTimeSec],
  );

  const chapterItems = useMemo<ChapterNavItem[]>(
    () => (reel ? buildChapterNavItems(reel.cards) : []),
    [reel],
  );

  const scrubberHoverLabel = useMemo(() => {
    if (!reel || !scrubberHover) return null;
    const hoverFrame = sampleWarMovieFrame(reel, scrubberHover.sec);
    return `${formatClockMmSs(scrubberHover.sec)} · ${describeTimelinePhase(reel, hoverFrame, scrubberHover.sec)}`;
  }, [reel, scrubberHover]);

  const displayedSharedNotice = useMemo(() => {
    if (!sharedNotice) return null;
    if (theaterCut === 'highlights' && fullReel && reel) {
      return `Showing Highlights (${reel.totalWarHits.toLocaleString('en-US')} of ${fullReel.totalWarHits.toLocaleString('en-US')} hits) — keeping big chains, broken chains, lead swings, and the exact final score. Switch back to Full War anytime.`;
    }
    return sharedNotice;
  }, [sharedNotice, theaterCut, fullReel, reel]);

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
            This saved backup file only keeps each member&apos;s totals, not every single attack
            time. Connect your Torn API key and load a live or recent Ranked War to watch the full
            hit-by-hit movie — or try the sample movie right now.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={`btn btn-primary min-h-11 ${tableControlFocus}`}
              onClick={() => setUseDemoReel('small')}
            >
              Play Sample Demo Reel
            </button>
            <button
              type="button"
              className={`btn btn-outline min-h-11 ${tableControlFocus}`}
              onClick={() => setUseDemoReel('diamond24k')}
            >
              Play 24k-Hit Diamond War Demo (100v100)
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby={`${idPrefix}-heading`} className="space-y-3">
      <div className="space-y-2.5 pb-3 border-b border-[var(--theme-border)]">
        <div className="space-y-0.5">
          <h2 id={`${idPrefix}-heading`} className="theme-section-title">
            War Movie — Silent Sepia Newsreel
          </h2>
          <p className="news-byline">
            {reel.ourFactionName} vs. {reel.opposingFactionName} ·{' '}
            {theaterCut === 'highlights' && fullReel
              ? `Highlights (${reel.totalWarHits.toLocaleString('en-US')} of ${fullReel.totalWarHits.toLocaleString('en-US')} hits)`
              : `${reel.totalWarHits.toLocaleString('en-US')} War Hits`}{' '}
            · {reel.cards.length} Title Cards
            {useDemoReel !== 'none' && !movieInput
              ? useDemoReel === 'diamond24k'
                ? ' · 24k-Hit 100v100 Mock War'
                : ' · Sample Demo Reel'
              : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {canSwitchToHighlights && (
              <div
                className="inline-flex items-center gap-1"
                role="group"
                aria-label="Choose Full War or Highlights cut"
              >
                <button
                  type="button"
                  disabled={isRecording}
                  aria-pressed={theaterCut === 'full'}
                  onClick={() => {
                    setTheaterCut('full');
                    setShareMode('auto');
                    setCustomDurationSec(null);
                  }}
                  className={`btn btn-sm min-h-10 ${
                    theaterCut === 'full' ? 'btn-primary' : 'btn-outline'
                  } ${tableControlFocus}`}
                >
                  Full War
                </button>
                <button
                  type="button"
                  disabled={isRecording}
                  aria-pressed={theaterCut === 'highlights'}
                  onClick={() => {
                    setTheaterCut('highlights');
                    setShareMode('highlights');
                    setCustomDurationSec(null);
                  }}
                  className={`btn btn-sm min-h-10 ${
                    theaterCut === 'highlights' ? 'btn-primary' : 'btn-outline'
                  } ${tableControlFocus}`}
                  title="Watch just the best moments: big chains, broken chains, lead swings, and top hits"
                >
                  Highlights
                </button>
              </div>
            )}

            <button
              type="button"
              aria-expanded={shareOpen}
              className={`btn btn-outline btn-sm min-h-10 ${tableControlFocus}`}
              disabled={isRecording}
              onClick={() => setShareOpen(prev => !prev)}
            >
              {shareOpen ? 'Hide Share / QR' : 'Share / QR Code'}
            </button>

            <button
              type="button"
              className={`btn btn-outline btn-sm min-h-10 ${tableControlFocus}`}
              disabled={isRecording}
              onClick={() => setPhraseSeedOffset(n => n + 1)}
              title="Pick a fresh set of random silent-cinema intertitle phrases"
            >
              Shuffle Intertitles
            </button>
          </div>

          {recordingSupported && !isRecording && (
            <div className="inline-flex flex-nowrap items-center gap-1.5">
              <label htmlFor={`${idPrefix}-quality`} className="sr-only">
                Recording quality
              </label>
              <select
                id={`${idPrefix}-quality`}
                value={recordingQuality}
                onChange={e => setRecordingQuality(e.target.value as WarMovieRecordingQuality)}
                aria-label="Recording video quality"
                className={`select select-bordered select-sm min-h-10 ledger-num text-xs ${tableControlFocus}`}
              >
                <option value="high">{WAR_MOVIE_QUALITY_PRESETS.high.label}</option>
                <option value="discord">{WAR_MOVIE_QUALITY_PRESETS.discord.label}</option>
              </select>
              <button
                type="button"
                className={`btn btn-primary btn-sm min-h-10 whitespace-nowrap ${tableControlFocus}`}
                onClick={() => void handleStartRecording()}
              >
                Record &amp; Download .{preferredFormat}
              </button>
            </div>
          )}

          {isRecording && (
            <button
              type="button"
              className={`btn btn-error btn-sm min-h-10 ${tableControlFocus}`}
              onClick={handleCancelRecording}
            >
              Cancel Recording
            </button>
          )}
        </div>
      </div>

      {displayedSharedNotice && (
        <div role="note" className="news-clipping text-xs text-base-content">
          {displayedSharedNotice}
        </div>
      )}

      {fullReel &&
        fullReel.totalWarHits >= RECOMMENDED_HIGHLIGHTS_HIT_THRESHOLD &&
        theaterCut === 'full' && (
          <div role="note" className="news-clipping text-xs text-base-content flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>Big war tip:</strong>
              {` This war has ${fullReel.totalWarHits.toLocaleString('en-US')} hits, so names fly by fast in Full War mode. Try `}
              <strong>Highlights</strong>
              {' for an easier-to-follow movie showing the biggest chains, broken chains, lead swings, and top hits.'}
            </span>
            <button
              type="button"
              disabled={isRecording}
              onClick={() => {
                setTheaterCut('highlights');
                setShareMode('highlights');
              }}
              className={`btn btn-xs btn-outline min-h-8 ${tableControlFocus}`}
            >
              Switch to Highlights
            </button>
          </div>
        )}

      {/* Vintage 1920s Cinema Admission Ticket & Share Panel */}
      {shareOpen && fullReel && (
        <section
          aria-label="Share war movie cinema ticket and QR code"
          className="news-rate-card space-y-5"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2.5 border-b border-[var(--theme-border)]">
            <div>
              <h3 className="text-lg font-bold text-base-content">
                Cinema Ticket — Share Link &amp; QR Code
              </h3>
              <p className="text-xs theme-text-muted">
                Anyone who opens this link, clicks the PDF ticket, or scans the QR code can watch
                this war movie in their browser — no Torn API key needed.
              </p>
            </div>
            {shareResult && (
              <div className="flex flex-wrap items-center gap-2">
                {fullReel.totalWarHits > 24 && (
                  <div className="inline-flex items-center gap-1" role="group" aria-label="Choose what to share">
                    <button
                      type="button"
                      aria-pressed={shareMode === 'auto'}
                      onClick={() => setShareMode('auto')}
                      className={`btn btn-xs min-h-8 ledger-num ${
                        shareMode === 'auto' ? 'btn-primary' : 'btn-outline'
                      } ${tableControlFocus}`}
                    >
                      Full War
                    </button>
                    <button
                      type="button"
                      aria-pressed={shareMode === 'highlights'}
                      onClick={() => setShareMode('highlights')}
                      className={`btn btn-xs min-h-8 ledger-num ${
                        shareMode === 'highlights' ? 'btn-primary' : 'btn-outline'
                      } ${tableControlFocus}`}
                      title="Keep the biggest moments for a simpler, faster-scanning QR code"
                    >
                      Highlights Only
                    </button>
                  </div>
                )}
                <span className="badge badge-outline badge-sm ledger-num">
                  {shareResult.fullLinkIsHighlights
                    ? `Highlights: ${shareResult.qrHitCount.toLocaleString('en-US')} of ${shareResult.totalHitCount.toLocaleString('en-US')} hits`
                    : shareResult.qrIsSampled
                      ? `QR: ${shareResult.qrHitCount.toLocaleString('en-US')} highlights · PDF & Link: all ${shareResult.totalHitCount.toLocaleString('en-US')} hits`
                      : `Full War: all ${shareResult.totalHitCount.toLocaleString('en-US')} hits`}
                </span>
              </div>
            )}
          </div>

          {shareLoading && (
            <p className="text-sm theme-text-muted ledger-num">
              Preparing your share link and printing your cinema ticket…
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
                  aria-label={`Cinema admission ticket for ${fullReel.ourFactionName} versus ${fullReel.opposingFactionName}`}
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
                          {fullReel.warId !== null
                            ? `Ranked War #${String(fullReel.warId)}`
                            : 'Silent Sepia Newsreel'}{' '}
                          · {formatTicketDateline(fullReel.warStart)} ·{' '}
                          {formatTicketSerial(fullReel.warId, fullReel.totalWarHits)}
                        </p>

                        <hr className="w-4/5 border-t border-[#8f6c3d]/70" />

                        {/* War Title / Feature Film Headline */}
                        <h4
                          className="text-xl sm:text-2xl font-extrabold leading-tight text-[#1a130b] break-words max-w-full"
                          style={{ fontFamily: '"Newsreader", Georgia, serif' }}
                        >
                          {fullReel.ourFactionName} <span className="italic font-semibold">vs.</span>{' '}
                          {fullReel.opposingFactionName}
                        </h4>

                        {/* Score & Hit Count */}
                        <p className="text-xs sm:text-sm font-bold tracking-wide text-[#1a130b] ledger-num">
                          SCORE {Math.round(fullReel.finalOurScore).toLocaleString('en-US')} —{' '}
                          {Math.round(fullReel.finalTheirScore).toLocaleString('en-US')} ·{' '}
                          {fullReel.totalWarHits.toLocaleString('en-US')} WAR HITS
                        </p>

                        {/* Pressed Crimson Stamp */}
                        <div className="inline-block border-2 border-[#8f2d21] text-[#8f2d21] px-3 py-1 text-xs font-bold tracking-wider uppercase ledger-num">
                          {fullReel.winnerSide === 'ongoing'
                            ? 'Live War In Progress'
                            : fullReel.winnerSide === 'draw'
                              ? 'Dead Heat — Draw'
                              : `Victory: ${fullReel.winnerName ?? 'Winner'}`}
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
                          alt={`Cinema ticket QR code for ${fullReel.ourFactionName} vs ${fullReel.opposingFactionName} war movie`}
                          width={220}
                          height={220}
                          style={{ imageRendering: 'pixelated' }}
                          className="w-52 h-52 sm:w-56 sm:h-56 block"
                        />
                      </div>
                    )}
                    <p className="text-[10px] font-bold tracking-wider uppercase text-[#5c462c] ledger-num text-center">
                      {shareResult.qrIsSampled
                        ? `Highlights (${shareResult.qrHitCount.toLocaleString('en-US')}/${shareResult.totalHitCount.toLocaleString('en-US')} hits)`
                        : `Full War (${shareResult.totalHitCount.toLocaleString('en-US')} hits)`}
                    </p>
                  </div>
                </div>
              </div>

              {/* Ticket Download & Share Link Controls */}
              <div className="space-y-3">
                <label
                  htmlFor={`${idPrefix}-share-url`}
                  className="block text-xs font-semibold uppercase tracking-wider ledger-num text-base-content"
                >
                  {shareResult.fullLinkIsHighlights ? 'Highlights Share Link' : 'Full War Share Link'}
                </label>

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
                      ? 'Making Clickable PDF…'
                      : 'Download Clickable Ticket (PDF)'}
                  </button>

                  <button
                    type="button"
                    disabled={ticketExporting !== null}
                    onClick={() => void handleDownloadTicketPng()}
                    className={`btn btn-outline btn-sm min-h-11 ${tableControlFocus}`}
                  >
                    {ticketExporting === 'png' ? 'Saving Image…' : 'Download Ticket Image (PNG)'}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCopyShareLink('full')}
                    className={`btn btn-outline btn-sm min-h-11 ${tableControlFocus}`}
                  >
                    {copiedLinkKind === 'full'
                      ? 'Link Copied!'
                      : shareResult.fullLinkIsHighlights
                        ? 'Copy Highlights Link'
                        : 'Copy Full War Link'}
                  </button>

                  {shareResult.qrIsSampled && !shareResult.fullLinkIsHighlights && (
                    <button
                      type="button"
                      onClick={() => void handleCopyShareLink('qr')}
                      className={`btn btn-outline btn-sm min-h-11 ${tableControlFocus}`}
                    >
                      {copiedLinkKind === 'qr' ? 'Highlights Link Copied!' : 'Copy Shorter Highlights Link'}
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
                        <strong>Highlights Only</strong> picks the{' '}
                        {shareResult.qrHitCount.toLocaleString('en-US')} biggest moments from this{' '}
                        {shareResult.totalHitCount.toLocaleString('en-US')}-hit war — keeping big
                        chain milestones, broken chains, lead changes, top hits, and the exact
                        final score in a cleaner, easier-to-scan QR code.
                      </>
                    ) : shareResult.fullLinkIsHighlights ? (
                      <>
                        This huge {shareResult.totalHitCount.toLocaleString('en-US')}-hit war is
                        too big for a single web link, so the link and QR code share the best{' '}
                        <strong>Highlights</strong> (big chains, broken chains, lead swings, and
                        the exact final score). To share every single hit, click{' '}
                        <strong>Record &amp; Download .{preferredFormat}</strong> and share the
                        video file.
                      </>
                    ) : (
                      <>
                        This {shareResult.totalHitCount.toLocaleString('en-US')}-hit war is too big
                        to fit every hit inside a phone-scannable QR square, so the QR code shows{' '}
                        {shareResult.qrHitCount.toLocaleString('en-US')} best{' '}
                        <strong>Highlights</strong>. The{' '}
                        <strong>Clickable Ticket PDF</strong> and{' '}
                        <strong>Full War Link</strong> still include{' '}
                        <strong>all {shareResult.totalHitCount.toLocaleString('en-US')} hits</strong>!
                      </>
                    )}
                  </p>
                )}

                <p className="text-xs theme-text-muted">
                  Privacy: This link and ticket only include public war hits — never your Torn API key.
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

      {/* 16:9 Sepia Silent-Cinema Stage (constrained height on desktop so Start button & controls stay above the fold) */}
      <div
        ref={stageRef}
        className={`relative bg-[#120d08] border-2 border-[var(--theme-border)] overflow-hidden ${
          isFullscreen
            ? 'flex items-center justify-center w-screen h-screen border-0'
            : 'mx-auto w-full max-w-[min(100%,calc(54vh*16/9))]'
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
          <div className="absolute inset-0 flex items-end justify-center pb-5 bg-gradient-to-t from-[#120d08]/75 via-transparent to-transparent">
            <button
              type="button"
              onClick={() => void handleTogglePlay()}
              className={`btn btn-primary btn-md sm:btn-lg min-h-11 px-7 shadow-lg font-bold tracking-wide ${tableControlFocus}`}
            >
              ▶ Start Projector
            </button>
          </div>
        )}
      </div>

      {/* Projection Booth Control Deck */}
      <div className="news-rate-card space-y-3">
        {/* Timeline Scrubber */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs ledger-num theme-text-muted">
            <label htmlFor={`${idPrefix}-scrubber`} className="font-semibold text-base-content">
              Reel Timeline
            </label>
            <span title="Total runtime includes the battle footage plus title cards, Tug-of-War graph, and closing credits">
              {formatClockMmSs(currentTimeSec)} / {formatClockMmSs(reel.totalDurationSec)}
              {reel.totalDurationSec > activeDurationSec + 10
                ? ` (${Math.round(activeDurationSec / 60)}m battle + cards & credits)`
                : ''}
              {currentFrame
                ? ` · ${describeTimelinePhase(reel, currentFrame, currentTimeSec)}`
                : ''}
            </span>
          </div>

          <div
            className="relative"
            onMouseMove={e => {
              const rect = e.currentTarget.getBoundingClientRect();
              if (rect.width <= 0) return;
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              setScrubberHover({
                sec: ratio * reel.totalDurationSec,
                pct: ratio * 100,
              });
            }}
            onMouseLeave={() => setScrubberHover(null)}
          >
            {scrubberHover && scrubberHoverLabel && (
              <div
                aria-hidden="true"
                style={{ left: `${Math.max(8, Math.min(92, scrubberHover.pct))}%` }}
                className="pointer-events-none absolute -top-7 -translate-x-1/2 z-10 whitespace-nowrap bg-[#1a130b] text-[#f5ead0] border border-[#c8a66e] px-2 py-0.5 text-[11px] ledger-num shadow-sm"
              >
                {scrubberHoverLabel}
              </div>
            )}
            <input
              id={`${idPrefix}-scrubber`}
              type="range"
              min={0}
              max={reel.totalDurationSec}
              step={0.05}
              value={Math.min(currentTimeSec, reel.totalDurationSec)}
              disabled={isRecording}
              onChange={e => {
                setHasStartedOnce(true);
                handleScrub(Number(e.target.value));
              }}
              aria-label="Scrub war movie timeline"
              className={`w-full accent-[var(--color-primary)] cursor-pointer min-h-7 ${tableControlFocus}`}
            />
          </div>

          {/* Quick Scene Chapter Markers */}
          {chapterItems.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 pt-0.5" aria-label="Movie scene chapters">
              {chapterItems.map(({ card, label, tooltip }) => {
                const isActiveChapter = currentFrame?.activeCard?.id === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    disabled={isRecording}
                    title={tooltip}
                    aria-current={isActiveChapter ? 'step' : undefined}
                    onClick={() => handleJumpToChapter(card)}
                    className={`btn btn-xs min-h-7 h-7 px-2 text-[11px] ledger-num ${
                      isActiveChapter ? 'btn-primary' : 'btn-outline'
                    } ${tableControlFocus}`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Transport, Speed & Audio Booth Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-[var(--theme-separator)]">
          {/* Play / Pause / Restart */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isRecording}
              onClick={() => void handleTogglePlay()}
              className={`btn btn-primary btn-sm min-h-10 px-4 ${tableControlFocus}`}
            >
              {isPlaying ? '❚❚ Pause' : currentTimeSec >= reel.totalDurationSec - 0.1 ? '↻ Replay' : '▶ Play'}
            </button>
            <button
              type="button"
              disabled={isRecording}
              onClick={() => void handleRestart()}
              className={`btn btn-outline btn-sm min-h-10 ${tableControlFocus}`}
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
                className={`btn btn-xs min-h-8 ledger-num ${
                  playbackSpeed === speed ? 'btn-primary' : 'btn-outline'
                } ${tableControlFocus}`}
              >
                {speed}×
              </button>
            ))}
          </div>

          {/* Battle Footage Length Selector (title cards, graph & credits add extra time after) */}
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Battle footage length"
            title="How long the battle hits play (title cards, graph, and credits add extra time)"
          >
            <span className="news-byline mr-1">Battle Length</span>
            {WAR_MOVIE_DURATION_PRESETS.map(opt => (
              <button
                key={opt.label}
                type="button"
                disabled={isRecording}
                aria-pressed={activeDurationSec === opt.targetSec}
                onClick={() => setCustomDurationSec(opt.targetSec)}
                className={`btn btn-xs min-h-8 ledger-num ${
                  activeDurationSec === opt.targetSec ? 'btn-primary' : 'btn-outline'
                } ${tableControlFocus}`}
              >
                {opt.label}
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
              className={`btn btn-xs min-h-8 ${muted ? 'btn-warning' : 'btn-outline'} ${tableControlFocus}`}
            >
              {muted ? 'Unmute' : 'Mute'}
            </button>

            {fullscreenSupported && (
              <button
                type="button"
                aria-pressed={isFullscreen}
                onClick={() => void handleToggleFullscreen()}
                className={`btn btn-xs btn-outline min-h-8 ${tableControlFocus}`}
              >
                {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
              </button>
            )}
          </div>
        </div>

        <p className="text-[11px] theme-text-muted ledger-num">
          Keys: Space play/pause · Left/Right skip 5s · Shift + Left/Right skip chapters · M mute · F fullscreen
        </p>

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

      {/* Plain-English Full War vs Highlights Guide */}
      <details className="war-disclosure war-disclosure-inset">
        <summary className={tableControlFocus}>
          <span className="war-disclosure-title">When should I use Highlights vs. Full War?</span>
          <span className="war-disclosure-hint">
            Simple hit &amp; fighter limits for watching, QR tickets, PDFs, and videos.
          </span>
        </summary>
        <div className="war-disclosure-body space-y-2.5 text-xs theme-prose text-base-content leading-relaxed">
          <ul className="list-disc pl-5 space-y-1.5">
            <li>
              <strong>Best for watching (~600+ hits or ~50+ fighters per side):</strong> Even when
              your browser can play every hit, big wars move very fast. Switch to{' '}
              <strong>Highlights</strong> to watch the best moments — opening &amp; final blows,
              big chain milestones, broken chains, lead changes, and top hits — with the exact
              final score.
            </li>
            <li>
              <strong>QR Code on Ticket (up to ~1,000–1,200 hits, ~100–140 fighters):</strong> Fits
              the whole war inside one phone-scannable QR code. Larger wars automatically put{' '}
              <strong>Highlights</strong> into the QR code so cameras can still scan it cleanly.
            </li>
            <li>
              <strong>Clickable Ticket PDF &amp; Share Link (up to ~7,000–8,000 hits, ~150–200 fighters):</strong>{' '}
              Holds every hit of most competitive wars. For giant 8,000–12,000+ hit wars, links
              switch to <strong>Highlights</strong> so they still open on every phone and computer.
            </li>
            <li>
              <strong>Save Video (.mp4):</strong> Has no hit limit at all — record and share the
              complete hit-by-hit movie for any war of any size.
            </li>
          </ul>
        </div>
      </details>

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
                <strong>{hit.attackerName}</strong> {formatWarResultVerb(hit.result)}{' '}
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
