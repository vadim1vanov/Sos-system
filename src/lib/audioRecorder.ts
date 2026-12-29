import { BLUEPRINT_LIMITS } from '../types';

export interface RecordedAudioChunk {
  chunkIndex: number;
  mimeType: string;
  durationSec: number;
  audioData: string;
}

function pickBestMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/ogg;codecs=opus',
    'audio/webm',
    'audio/mp4',
  ];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) {
      return type;
    }
  }
  return '';
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to encode audio chunk'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

type WakeLockSentinelLike = { release: () => Promise<void> };

/**
 * Continuous gapless chunked audio recorder.
 * Starts recorder N+1 on the same open MediaStream at the exact instant recorder N stops
 * so zero seconds are missed between consecutive 60-second segments.
 */
export class ContinuousAudioRecorder {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private rotationTimer: number | null = null;
  private active = false;
  private chunkIndex = 0;
  private chunkStartedAt = 0;
  private mimeType = '';
  private wakeLock: WakeLockSentinelLike | null = null;
  private onChunkReady: (chunk: RecordedAudioChunk) => void;
  private onStatusChange?: (state: 'recording' | 'denied' | 'stopped') => void;

  constructor(
    onChunkReady: (chunk: RecordedAudioChunk) => void,
    onStatusChange?: (state: 'recording' | 'denied' | 'stopped') => void
  ) {
    this.onChunkReady = onChunkReady;
    this.onStatusChange = onStatusChange;
  }

  public async start(ownerLabel: string): Promise<boolean> {
    if (this.active) return true;
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      this.onStatusChange?.('denied');
      return false;
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch {
      this.onStatusChange?.('denied');
      return false;
    }

    this.mimeType = pickBestMimeType();
    this.active = true;
    this.chunkIndex = 0;
    this.onStatusChange?.('recording');

    this.activateBackgroundHints(ownerLabel);
    this.spawnNextRecorder();

    this.rotationTimer = window.setInterval(() => {
      if (this.active) {
        this.rotateChunk();
      }
    }, BLUEPRINT_LIMITS.AUDIO_CHUNK_MS);

    return true;
  }

  private async activateBackgroundHints(ownerLabel: string): Promise<void> {
    try {
      const nav = navigator as unknown as {
        wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
      };
      if (nav.wakeLock) {
        this.wakeLock = await nav.wakeLock.request('screen');
      }
    } catch {
      // Optional best-effort wake lock
    }

    try {
      if ('mediaSession' in navigator && typeof MediaMetadata !== 'undefined') {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: 'Запись экстренного аудио SOS',
          artist: ownerLabel,
          album: 'Маяк SOS',
        });
        navigator.mediaSession.playbackState = 'playing';
      }
    } catch {
      // Optional OS media session hint
    }
  }

  private spawnNextRecorder(): MediaRecorder | null {
    if (!this.stream || !this.active) return null;

    const index = ++this.chunkIndex;
    const startedAt = Date.now();
    const parts: BlobPart[] = [];

    const options: MediaRecorderOptions = {
      audioBitsPerSecond: 16000,
    };
    if (this.mimeType) {
      options.mimeType = this.mimeType;
    }

    const recorder = new MediaRecorder(this.stream, options);
    this.chunkStartedAt = startedAt;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        parts.push(ev.data);
      }
    };

    recorder.onstop = async () => {
      if (parts.length === 0) return;
      const actualMime = recorder.mimeType || this.mimeType || 'audio/webm';
      const blob = new Blob(parts, { type: actualMime });
      const durationSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
      try {
        const audioData = await blobToDataUrl(blob);
        if (audioData.length <= BLUEPRINT_LIMITS.AUDIO_MAX_BASE64_LEN) {
          this.onChunkReady({
            chunkIndex: index,
            mimeType: actualMime,
            durationSec,
            audioData,
          });
        }
      } catch {
        // Skip unreadable fragment silently
      }
    };

    recorder.start();
    this.recorder = recorder;
    return recorder;
  }

  public rotateChunk(): void {
    if (!this.active || !this.stream) return;
    const previous = this.recorder;
    // Start the next chunk BEFORE stopping the previous one for zero-gap rollover
    this.spawnNextRecorder();
    if (previous && previous.state !== 'inactive') {
      try {
        previous.stop();
      } catch {
        // Ignore stop race
      }
    }
  }

  public getCurrentElapsedSec(): number {
    if (!this.active || this.chunkStartedAt === 0) return 0;
    return Math.min(60, Math.floor((Date.now() - this.chunkStartedAt) / 1000));
  }

  public stop(): void {
    if (!this.active) return;
    this.active = false;

    if (this.rotationTimer !== null) {
      window.clearInterval(this.rotationTimer);
      this.rotationTimer = null;
    }

    const last = this.recorder;
    this.recorder = null;
    if (last && last.state !== 'inactive') {
      try {
        last.stop();
      } catch {
        // Ignore stop race
      }
    }

    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }

    if (this.wakeLock) {
      this.wakeLock.release().catch(() => {});
      this.wakeLock = null;
    }

    try {
      if ('mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'none';
      }
    } catch {
      // Ignore
    }

    this.onStatusChange?.('stopped');
  }
}
