/**
 * Client-only Web Audio API mixer for the War Movie silent-cinema theater.
 * Loads open-license projector loop and public-domain ragtime piano tracks,
 * supports independent toggles + mute, exposes a MediaStreamAudioDestinationNode
 * for MediaRecorder video capture, and falls back to procedural projector noise
 * if an audio file cannot be decoded.
 */

export interface WarMovieAudioOptions {
  baseUrl?: string;
}

export interface WarMovieAudioState {
  projectorEnabled: boolean;
  musicEnabled: boolean;
  muted: boolean;
  masterVolume: number;
  projectorReady: boolean;
  musicReady: boolean;
  usingFallbackProjector: boolean;
}

function resolveAudioPath(baseUrl: string, filename: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  return `${cleanBase}/audio/${filename}`;
}

/**
 * Generates a short loopable mechanical film-projector noise buffer as a
 * graceful offline/decode fallback when the bundled MP3 is unavailable.
 */
function createFallbackProjectorBuffer(ctx: AudioContext): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const durationSec = 2.0;
  const length = Math.floor(sampleRate * durationSec);
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  // 18 fps shutter pulse + soft tape hiss
  const pulseInterval = Math.floor(sampleRate / 18);
  let lp = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    lp = lp * 0.86 + white * 0.14;
    const phase = i % pulseInterval;
    const click = phase < 65 ? Math.exp(-phase / 18) * 0.32 * (Math.random() * 0.5 + 0.5) : 0;
    const hum = Math.sin((2 * Math.PI * 54 * i) / sampleRate) * 0.04;
    data[i] = (lp * 0.14 + click + hum) * 0.55;
  }
  return buffer;
}

export class WarMovieAudioEngine {
  private readonly baseUrl: string;
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private projectorGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private streamDest: MediaStreamAudioDestinationNode | null = null;

  private projectorBuffer: AudioBuffer | null = null;
  private musicBuffer: AudioBuffer | null = null;
  private projectorSource: AudioBufferSourceNode | null = null;
  private musicSource: AudioBufferSourceNode | null = null;

  private loadPromise: Promise<void> | null = null;
  private isPlaying = false;
  private projectorEnabled = true;
  private musicEnabled = true;
  private muted = false;
  private masterVolume = 0.75;
  private usingFallbackProjector = false;

  constructor(options: WarMovieAudioOptions = {}) {
    this.baseUrl = options.baseUrl ?? '';
  }

  getState(): WarMovieAudioState {
    return {
      projectorEnabled: this.projectorEnabled,
      musicEnabled: this.musicEnabled,
      muted: this.muted,
      masterVolume: this.masterVolume,
      projectorReady: this.projectorBuffer !== null,
      musicReady: this.musicBuffer !== null,
      usingFallbackProjector: this.usingFallbackProjector,
    };
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.ctx) return this.ctx;

    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;

    const ctx = new Ctor();
    const masterGain = ctx.createGain();
    const projectorGain = ctx.createGain();
    const musicGain = ctx.createGain();

    projectorGain.connect(masterGain);
    musicGain.connect(masterGain);
    masterGain.connect(ctx.destination);

    if (typeof ctx.createMediaStreamDestination === 'function') {
      this.streamDest = ctx.createMediaStreamDestination();
      masterGain.connect(this.streamDest);
    }

    this.ctx = ctx;
    this.masterGain = masterGain;
    this.projectorGain = projectorGain;
    this.musicGain = musicGain;
    this.syncGains();
    return ctx;
  }

  private syncGains(): void {
    if (!this.ctx || !this.masterGain || !this.projectorGain || !this.musicGain) return;
    const now = this.ctx.currentTime;
    const effectiveMaster = this.muted ? 0 : this.masterVolume;
    this.masterGain.gain.setTargetAtTime(effectiveMaster, now, 0.03);
    // Keep projector subtle beneath the ragtime piano
    this.projectorGain.gain.setTargetAtTime(this.projectorEnabled ? 0.38 : 0, now, 0.03);
    this.musicGain.gain.setTargetAtTime(this.musicEnabled ? 0.55 : 0, now, 0.03);
  }

  private async fetchAndDecode(ctx: AudioContext, url: string): Promise<AudioBuffer | null> {
    try {
      const response = await fetch(url);
      if (!response.ok) return null;
      const arr = await response.arrayBuffer();
      return await ctx.decodeAudioData(arr.slice(0));
    } catch {
      return null;
    }
  }

  async preload(): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (!this.loadPromise) {
      this.loadPromise = (async () => {
        const [projBuf, musicBuf] = await Promise.all([
          this.fetchAndDecode(ctx, resolveAudioPath(this.baseUrl, 'projector-loop.mp3')),
          this.fetchAndDecode(ctx, resolveAudioPath(this.baseUrl, 'ragtime-piano.mp3')),
        ]);
        if (projBuf) {
          this.projectorBuffer = projBuf;
          this.usingFallbackProjector = false;
        } else {
          this.projectorBuffer = createFallbackProjectorBuffer(ctx);
          this.usingFallbackProjector = true;
        }
        this.musicBuffer = musicBuf;
      })();
    }

    await this.loadPromise;
  }

  private stopSources(): void {
    if (this.projectorSource) {
      try {
        this.projectorSource.stop();
        this.projectorSource.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
      this.projectorSource = null;
    }
    if (this.musicSource) {
      try {
        this.musicSource.stop();
        this.musicSource.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
      this.musicSource = null;
    }
  }

  async start(): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // Autoplay restriction; user can toggle sound after interaction
      }
    }

    await this.preload();
    if (!this.ctx || !this.projectorGain || !this.musicGain) return;

    this.stopSources();
    this.syncGains();

    if (this.projectorBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.projectorBuffer;
      src.loop = true;
      src.connect(this.projectorGain);
      src.start(0);
      this.projectorSource = src;
    }

    if (this.musicBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.musicBuffer;
      src.loop = true;
      src.connect(this.musicGain);
      src.start(0);
      this.musicSource = src;
    }

    this.isPlaying = true;
  }

  pause(): void {
    this.stopSources();
    this.isPlaying = false;
  }

  stop(): void {
    this.stopSources();
    this.isPlaying = false;
  }

  setProjectorEnabled(enabled: boolean): void {
    this.projectorEnabled = enabled;
    this.syncGains();
  }

  setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
    this.syncGains();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.syncGains();
  }

  setMasterVolume(volume: number): void {
    this.masterVolume = Math.max(0, Math.min(1, volume));
    this.syncGains();
  }

  /** Returns the live mixed audio stream for MediaRecorder `.webm` capture. */
  getCaptureAudioStream(): MediaStream | null {
    this.ensureContext();
    return this.streamDest?.stream ?? null;
  }

  isCurrentlyPlaying(): boolean {
    return this.isPlaying;
  }

  dispose(): void {
    this.stopSources();
    this.isPlaying = false;
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
      this.projectorGain = null;
      this.musicGain = null;
      this.streamDest = null;
    }
  }
}
