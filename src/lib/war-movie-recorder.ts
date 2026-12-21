/**
 * Client-only MediaRecorder helper to export the War Movie Canvas + Web Audio mix
 * directly into a downloadable `.webm` file with zero backend dependencies.
 */

export interface WarMovieRecorderHandle {
  stop: () => Promise<Blob>;
  cancel: () => void;
  mimeType: string;
}

const PREFERRED_MIME_TYPES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
] as const;

export function selectSupportedWebmMimeType(): string | null {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    return null;
  }
  if (typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'video/webm';
  }
  for (const mime of PREFERRED_MIME_TYPES) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return null;
}

export function isWarMovieRecordingSupported(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (typeof MediaRecorder === 'undefined') return false;
  const proto = typeof HTMLCanvasElement !== 'undefined' ? HTMLCanvasElement.prototype : null;
  return Boolean(proto && 'captureStream' in proto && selectSupportedWebmMimeType() !== null);
}

export function sanitizeMovieFilename(
  ourFactionName: string,
  opposingFactionName: string,
  warId?: number | string | null,
): string {
  const slug = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'faction';

  const idPart = warId !== null && warId !== undefined ? `-war-${String(warId).replace(/[^a-zA-Z0-9_-]/g, '')}` : '';
  return `torn-war-movie-${slug(ourFactionName)}-vs-${slug(opposingFactionName)}${idPart}.webm`;
}

export function startCanvasMovieRecording(
  canvas: HTMLCanvasElement,
  audioStream?: MediaStream | null,
  fps = 30,
): WarMovieRecorderHandle {
  const mimeType = selectSupportedWebmMimeType();
  if (!mimeType) {
    throw new Error('This browser does not support WebM MediaRecorder video capture.');
  }
  if (typeof canvas.captureStream !== 'function') {
    throw new Error('This browser does not support canvas.captureStream() video recording.');
  }

  const canvasStream = canvas.captureStream(fps);
  const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];
  if (audioStream) {
    for (const audioTrack of audioStream.getAudioTracks()) {
      tracks.push(audioTrack);
    }
  }

  const combinedStream = new MediaStream(tracks);
  const chunks: BlobPart[] = [];
  const recorder = new MediaRecorder(combinedStream, {
    mimeType,
    videoBitsPerSecond: 2_800_000,
  });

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

  recorder.start(250);

  return {
    mimeType,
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
