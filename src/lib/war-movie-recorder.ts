/**
 * Client-only MediaRecorder helper to export the War Movie Canvas + Web Audio mix
 * directly into a downloadable high-quality `.webm` (or `.mp4` where preferred) file
 * with zero backend dependencies.
 */

export type WarMovieRecordingQuality = 'high' | 'discord';

export interface WarMovieQualityPreset {
  id: WarMovieRecordingQuality;
  label: string;
  width: number;
  height: number;
  fps: number;
  videoBitsPerSecond: number;
  audioBitsPerSecond: number;
}

export const WAR_MOVIE_QUALITY_PRESETS: Readonly<Record<WarMovieRecordingQuality, WarMovieQualityPreset>> = {
  high: {
    id: 'high',
    label: '1080p HD (60fps)',
    width: 1920,
    height: 1080,
    fps: 60,
    videoBitsPerSecond: 14_000_000,
    audioBitsPerSecond: 192_000,
  },
  discord: {
    id: 'discord',
    label: '720p Compact (30fps)',
    width: 1280,
    height: 720,
    fps: 30,
    videoBitsPerSecond: 6_500_000,
    audioBitsPerSecond: 128_000,
  },
};

export interface WarMovieRecorderHandle {
  stop: () => Promise<Blob>;
  cancel: () => void;
  mimeType: string;
  fileExtension: 'webm' | 'mp4';
}

const PREFERRED_MIME_TYPES_WITH_AUDIO = [
  'video/mp4;codecs=avc1.640028,mp4a.40.2',
  'video/mp4;codecs=avc1.4d4028,mp4a.40.2',
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a.40.2',
  'video/mp4;codecs=h264,aac',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=avc1.640028,opus',
  'video/webm;codecs=h264,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
] as const;

const PREFERRED_MIME_TYPES_VIDEO_ONLY = [
  'video/mp4;codecs=avc1.640028',
  'video/mp4;codecs=avc1.4d4028',
  'video/mp4;codecs=avc1.42E01E',
  'video/mp4;codecs=avc1',
  'video/mp4',
  'video/webm;codecs=vp9',
  'video/webm;codecs=h264',
  'video/webm;codecs=vp8',
  'video/webm',
] as const;

export function selectSupportedMovieMimeType(withAudio = true): string | null {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    return null;
  }
  if (typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'video/mp4';
  }
  const candidates = withAudio
    ? PREFERRED_MIME_TYPES_WITH_AUDIO
    : PREFERRED_MIME_TYPES_VIDEO_ONLY;
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  if (!withAudio) {
    for (const mime of PREFERRED_MIME_TYPES_WITH_AUDIO) {
      if (MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    }
  }
  return null;
}

/** Backwards-compatible alias. */
export const selectSupportedWebmMimeType = selectSupportedMovieMimeType;

export function getMovieExtensionForMime(mimeType: string): 'mp4' | 'webm' {
  return mimeType.toLowerCase().includes('mp4') ? 'mp4' : 'webm';
}

export function getPreferredMovieExtension(withAudio = true): 'mp4' | 'webm' {
  const mime = selectSupportedMovieMimeType(withAudio);
  return mime ? getMovieExtensionForMime(mime) : 'mp4';
}

export function isWarMovieRecordingSupported(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (typeof MediaRecorder === 'undefined') return false;
  const proto = typeof HTMLCanvasElement !== 'undefined' ? HTMLCanvasElement.prototype : null;
  return Boolean(proto && 'captureStream' in proto && selectSupportedMovieMimeType() !== null);
}

export function sanitizeMovieFilename(
  ourFactionName: string,
  opposingFactionName: string,
  warId?: number | string | null,
  extension: 'mp4' | 'webm' = 'mp4',
): string {
  const slug = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'faction';

  const idPart = warId !== null && warId !== undefined ? `-war-${String(warId).replace(/[^a-zA-Z0-9_-]/g, '')}` : '';
  return `torn-war-movie-${slug(ourFactionName)}-vs-${slug(opposingFactionName)}${idPart}.${extension}`;
}

export interface StartRecordingOptions {
  quality?: WarMovieRecordingQuality;
  fps?: number;
  videoBitsPerSecond?: number;
  audioBitsPerSecond?: number;
}

export function startCanvasMovieRecording(
  canvas: HTMLCanvasElement,
  audioStream?: MediaStream | null,
  options: StartRecordingOptions | number = {},
): WarMovieRecorderHandle {
  const hasAudio = Boolean(audioStream && audioStream.getAudioTracks().length > 0);
  const mimeType = selectSupportedMovieMimeType(hasAudio);
  if (!mimeType) {
    throw new Error('This browser does not support MediaRecorder video capture.');
  }
  if (typeof canvas.captureStream !== 'function') {
    throw new Error('This browser does not support canvas.captureStream() video recording.');
  }

  const normalizedOpts: StartRecordingOptions =
    typeof options === 'number' ? { fps: options } : options;
  const preset = WAR_MOVIE_QUALITY_PRESETS[normalizedOpts.quality ?? 'high'];
  const fps = normalizedOpts.fps ?? preset.fps;
  const videoBitsPerSecond = normalizedOpts.videoBitsPerSecond ?? preset.videoBitsPerSecond;
  const audioBitsPerSecond = normalizedOpts.audioBitsPerSecond ?? preset.audioBitsPerSecond;
  const fileExtension = getMovieExtensionForMime(mimeType);

  const canvasStream = canvas.captureStream(fps);
  const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];
  if (audioStream) {
    for (const audioTrack of audioStream.getAudioTracks()) {
      tracks.push(audioTrack);
    }
  }

  const combinedStream = new MediaStream(tracks);
  const chunks: BlobPart[] = [];

  const recorderOptions: MediaRecorderOptions = {
    mimeType,
    videoBitsPerSecond,
    ...(audioStream ? { audioBitsPerSecond } : {}),
  };

  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(combinedStream, recorderOptions);
  } catch {
    // Fallback if browser rejects audioBitsPerSecond with this codec
    recorder = new MediaRecorder(combinedStream, { mimeType, videoBitsPerSecond });
  }

  let cancelled = false;
  let stoppedResolve: ((blob: Blob) => void) | null = null;
  let stoppedReject: ((err: Error) => void) | null = null;

  recorder.ondataavailable = (event: BlobEvent) => {
    if (event.data && event.data.size > 0) {
      chunks.push(event.data);
    }
  };

  recorder.onerror = () => {
    stoppedReject?.(new Error('Video recording encountered an unexpected browser error.'));
  };

  recorder.onstop = () => {
    for (const track of canvasStream.getVideoTracks()) {
      track.stop();
    }
    if (cancelled) return;
    const blob = new Blob(chunks, { type: mimeType });
    stoppedResolve?.(blob);
  };

  // Larger 1000ms timeslice improves VP9/H.264 encoder rate control and sharpness
  recorder.start(1000);

  return {
    mimeType,
    fileExtension,
    stop: () =>
      new Promise<Blob>((resolve, reject) => {
        if (recorder.state === 'inactive') {
          resolve(new Blob(chunks, { type: mimeType }));
          return;
        }
        stoppedResolve = resolve;
        stoppedReject = reject;
        recorder.stop();
      }),
    cancel: () => {
      cancelled = true;
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // Ignore stop errors during cancel
        }
      }
      for (const track of canvasStream.getVideoTracks()) {
        track.stop();
      }
    },
  };
}

export function triggerWebmDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
}
