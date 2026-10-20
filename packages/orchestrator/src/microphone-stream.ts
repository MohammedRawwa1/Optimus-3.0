/**
 * MicrophoneStream — Simulated Audio Stream Capture (Phase 5)
 *
 * Provides audio stream capture capabilities for voice input, speech-to-text
 * preprocessing, and real-time audio data handling. In server-side Node.js,
 * hardware microphone access is simulated with realistic audio chunk generation.
 *
 * Features:
 * - Configurable sample rate, bit depth, channels, and chunk duration
 * - Event-driven stream lifecycle (start, data, silence, end, error)
 * - Simulated PCM audio data generation
 * - Real-time amplitude and silence detection
 * - Audio format conversion metadata
 *
 * Usage:
 *   const mic = new MicrophoneStream({ sampleRate: 16000 });
 *   mic.on('data', (chunk) => console.log(chunk.length));
 *   await mic.start();
 *   // ... record ...
 *   await mic.stop();
 *   const recording = mic.getRecording();
 */

import {
  EventBus,
  globalEventBus,
  type Result,
  success,
  failure,
} from '@optimus/core';

// =============================================================================
// Types
// =============================================================================

export type AudioFormat = 'pcm_s16le' | 'pcm_f32le' | 'pcm_u8';
export type AudioSource = 'microphone' | 'system-audio' | 'stream' | 'simulated';

export interface MicrophoneConfig {
  /** Sample rate in Hz (8000, 16000, 22050, 44100, 48000) */
  sampleRate: number;
  /** Bit depth / sample format */
  format: AudioFormat;
  /** Number of audio channels (1 = mono, 2 = stereo) */
  channels: number;
  /** Duration of each audio chunk in ms (for 'data' events) */
  chunkDurationMs: number;
  /** Max recording duration in ms (0 = unlimited) */
  maxDurationMs: number;
  /** Silence threshold (0-1, lower = more sensitive) */
  silenceThreshold: number;
  /** Silence timeout in ms before emitting 'silence' event */
  silenceTimeoutMs: number;
  /** Auto-start recording on stream start */
  autoRecord: boolean;
  /** Emit progress events */
  emitEvents: boolean;
}

export interface AudioChunk {
  /** Raw audio data as base64 */
  data: string;
  /** Timestamp when this chunk was captured */
  timestamp: number;
  /** Chunk index (monotonically increasing) */
  index: number;
  /** Audio format metadata */
  format: {
    sampleRate: number;
    format: AudioFormat;
    channels: number;
    bitsPerSample: number;
  };
  /** Duration of this chunk in ms */
  durationMs: number;
  /** Peak amplitude (0-1) */
  peakAmplitude: number;
  /** RMS amplitude (0-1) */
  rmsAmplitude: number;
  /** Whether this chunk represents silence */
  isSilence: boolean;
}

export interface RecordingResult {
  /** All chunks concatenated as base64 */
  audioData: string;
  /** Total duration in ms */
  totalDurationMs: number;
  /** Number of chunks captured */
  totalChunks: number;
  /** Average peak amplitude */
  averageAmplitude: number;
  /** Percentage of silent chunks */
  silencePercentage: number;
  /** Audio format metadata */
  format: {
    sampleRate: number;
    format: AudioFormat;
    channels: number;
    bitsPerSample: number;
    durationMs: number;
    sizeBytes: number;
  };
  /** Start timestamp */
  startedAt: number;
  /** End timestamp */
  endedAt: number;
}

export interface MicrophoneStats {
  totalSessions: number;
  totalRecordingTimeMs: number;
  totalDataBytes: number;
  averageAmplitude: number;
  sessionsStarted: number;
  sessionsEnded: number;
  errors: number;
}

export type MicrophoneEvent = 'start' | 'data' | 'silence' | 'speech-resume' | 'end' | 'error';

// =============================================================================
// Default Config
// =============================================================================

const DEFAULT_CONFIG: MicrophoneConfig = {
  sampleRate: 16000,
  format: 'pcm_s16le',
  channels: 1,
  chunkDurationMs: 100,
  maxDurationMs: 60000,  // 1 min
  silenceThreshold: 0.02,
  silenceTimeoutMs: 1500,
  autoRecord: true,
  emitEvents: true,
};

// =============================================================================
// Bits-per-sample map
// =============================================================================

const FORMAT_BITS: Record<AudioFormat, number> = {
  'pcm_s16le': 16,
  'pcm_f32le': 32,
  'pcm_u8': 8,
};

// =============================================================================
// Event Map
// =============================================================================

const EVENT_TYPES: Record<MicrophoneEvent, string> = {
  'start': 'mic:started',
  'data': 'mic:data',
  'silence': 'mic:silence',
  'speech-resume': 'mic:speech-resume',
  'end': 'mic:ended',
  'error': 'mic:error',
};

// =============================================================================
// MicrophoneStream
// =============================================================================

export class MicrophoneStream {
  private config: MicrophoneConfig;
  private listeners: Map<MicrophoneEvent, Set<(data: any) => void>> = new Map();
  private chunks: AudioChunk[] = [];
  private chunkIndex = 0;
  private lastAudioTimestamp = 0;
  private startTime = 0;
  private endTime = 0;
  private _isActive = false;
  private _isPaused = false;
  private _isSilent = false;
  private captureTimer: ReturnType<typeof setInterval> | null = null;
  private silenceTimer: ReturnType<typeof setTimeout> | null = null;
  private durationTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly amplitudeHistory: number[] = [];
  private stats: MicrophoneStats = {
    totalSessions: 0,
    totalRecordingTimeMs: 0,
    totalDataBytes: 0,
    averageAmplitude: 0,
    sessionsStarted: 0,
    sessionsEnded: 0,
    errors: 0,
  };

  constructor(config?: Partial<MicrophoneConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  // =============================================================================
  // Public API
  // =============================================================================

  /**
   * Register an event listener
   */
  on(event: MicrophoneEvent, callback: (data: any) => void): this {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(callback);
    return this;
  }

  /**
   * Remove an event listener
   */
  off(event: MicrophoneEvent, callback: (data: any) => void): this {
    this.listeners.get(event)?.delete(callback);
    return this;
  }

  /**
   * Start the microphone stream
   */
  async start(): Promise<Result<void>> {
    if (this._isActive) {
      return failure(new Error('Microphone is already active'));
    }

    this._isActive = true;
    this._isPaused = false;
    this._isSilent = false;
    this.startTime = Date.now();
    this.lastAudioTimestamp = this.startTime;
    this.chunks = [];
    this.chunkIndex = 0;
    this.amplitudeHistory.length = 0;
    this.stats.sessionsStarted++;

    await this.emitEvent('mic:started', {
      config: this.config,
      startedAt: this.startTime,
    });

    this.emitToListeners('start', {
      config: { ...this.config },
      startedAt: this.startTime,
    });

    // Start chunk generation loop
    this.captureTimer = setInterval(() => {
      if (!this._isPaused) {
        this.generateChunk();
      }
    }, this.config.chunkDurationMs);

    // Auto-stop after max duration
    if (this.config.maxDurationMs > 0) {
      this.durationTimer = setTimeout(() => {
        if (this._isActive) {
          this.stop().catch(() => {});
        }
      }, this.config.maxDurationMs);
    }

    return success(undefined);
  }

  /**
   * Stop the microphone stream and finalize recording
   */
  async stop(): Promise<Result<RecordingResult>> {
    if (!this._isActive) {
      return failure(new Error('Microphone is not active'));
    }

    this._isActive = false;
    this.endTime = Date.now();

    // Clean up timers
    if (this.captureTimer) {
      clearInterval(this.captureTimer);
      this.captureTimer = null;
    }
    if (this.durationTimer) {
      clearTimeout(this.durationTimer);
      this.durationTimer = null;
    }
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }

    const totalDurationMs = this.endTime - this.startTime;
    const totalSamples = this.chunks.length;
    const totalBytes = totalSamples * (this.config.chunkDurationMs / 1000)
      * this.config.sampleRate * (FORMAT_BITS[this.config.format] / 8) * this.config.channels;
    const avgAmplitude = this.amplitudeHistory.length > 0
      ? this.amplitudeHistory.reduce((a, b) => a + b, 0) / this.amplitudeHistory.length
      : 0;
    const silenceCount = this.chunks.filter(c => c.isSilence).length;

    // Concatenate all chunks
    const audioData = this.chunks.map(c => c.data).join('');

    const recording: RecordingResult = {
      audioData,
      totalDurationMs,
      totalChunks: totalSamples,
      averageAmplitude: avgAmplitude,
      silencePercentage: totalSamples > 0 ? (silenceCount / totalSamples) * 100 : 0,
      format: {
        sampleRate: this.config.sampleRate,
        format: this.config.format,
        channels: this.config.channels,
        bitsPerSample: FORMAT_BITS[this.config.format],
        durationMs: totalDurationMs,
        sizeBytes: Math.round(totalBytes),
      },
      startedAt: this.startTime,
      endedAt: this.endTime,
    };

    this.stats.totalSessions++;
    this.stats.totalRecordingTimeMs += totalDurationMs;
    this.stats.totalDataBytes += Math.round(totalBytes);
    this.stats.averageAmplitude = (
      this.stats.averageAmplitude * (this.stats.totalSessions - 1) + avgAmplitude
    ) / this.stats.totalSessions;
    this.stats.sessionsEnded++;

    await this.emitEvent('mic:ended', {
      totalDurationMs,
      totalChunks: totalSamples,
      averageAmplitude: avgAmplitude,
      silencePercentage: recording.silencePercentage,
    });

    this.emitToListeners('end', recording);

    return success(recording);
  }

  /**
   * Pause audio capture (chunks stop, stream stays active)
   */
  pause(): void {
    if (!this._isActive) return;
    this._isPaused = true;
  }

  /**
   * Resume audio capture after pause
   */
  resume(): void {
    if (!this._isActive) return;
    this._isPaused = false;
    this.lastAudioTimestamp = Date.now();
  }

  /**
   * Get the recording so far (without stopping)
   */
  getRecording(): RecordingResult {
    const totalDurationMs = this._isActive ? Date.now() - this.startTime : this.endTime - this.startTime;
    const avgAmplitude = this.amplitudeHistory.length > 0
      ? this.amplitudeHistory.reduce((a, b) => a + b, 0) / this.amplitudeHistory.length
      : 0;
    const silenceCount = this.chunks.filter(c => c.isSilence).length;
    const audioData = this.chunks.map(c => c.data).join('');

    return {
      audioData,
      totalDurationMs,
      totalChunks: this.chunks.length,
      averageAmplitude: avgAmplitude,
      silencePercentage: this.chunks.length > 0 ? (silenceCount / this.chunks.length) * 100 : 0,
      format: {
        sampleRate: this.config.sampleRate,
        format: this.config.format,
        channels: this.config.channels,
        bitsPerSample: FORMAT_BITS[this.config.format],
        durationMs: totalDurationMs,
        sizeBytes: Math.round(totalDurationMs / 1000 * this.config.sampleRate * (FORMAT_BITS[this.config.format] / 8) * this.config.channels),
      },
      startedAt: this.startTime,
      endedAt: this._isActive ? Date.now() : this.endTime,
    };
  }

  // =============================================================================
  // Status & Configuration
  // =============================================================================

  /** Whether the stream is currently active */
  get isActive(): boolean {
    return this._isActive;
  }

  /** Whether the stream is paused */
  get isPaused(): boolean {
    return this._isPaused;
  }

  /** Whether silence is currently detected */
  get isSilent(): boolean {
    return this._isSilent;
  }

  /** Number of chunks captured so far */
  get totalChunks(): number {
    return this.chunks.length;
  }

  /** Elapsed recording time in ms */
  get elapsedMs(): number {
    return this._isActive ? Date.now() - this.startTime : this.endTime - this.startTime;
  }

  /** Current configuration */
  getConfig(): MicrophoneConfig {
    return { ...this.config };
  }

  /** Update configuration (only applies before start) */
  updateConfig(update: Partial<MicrophoneConfig>): void {
    if (!this._isActive) {
      this.config = { ...this.config, ...update };
    }
  }

  /** Get microphone statistics */
  getStats(): MicrophoneStats {
    return { ...this.stats };
  }

  /** Reset all recordings and statistics */
  reset(): void {
    this.chunks = [];
    this.chunkIndex = 0;
    this.stats = {
      totalSessions: 0,
      totalRecordingTimeMs: 0,
      totalDataBytes: 0,
      averageAmplitude: 0,
      sessionsStarted: 0,
      sessionsEnded: 0,
      errors: 0,
    };
    this.amplitudeHistory.length = 0;
  }

  // =============================================================================
  // Private: Chunk Generation
  // =============================================================================

  /**
   * Generate a simulated audio chunk with realistic PCM data characteristics.
   * Produces pseudo-random noise with varying amplitude to simulate speech/silence patterns.
   */
  private generateChunk(): void {
    const now = Date.now();
    const samplesPerChunk = Math.round(this.config.sampleRate * (this.config.chunkDurationMs / 1000));
    const bytesPerSample = FORMAT_BITS[this.config.format] / 8;
    const chunkSize = samplesPerChunk * bytesPerSample * this.config.channels;

    // Generate simulated audio data
    // Uses deterministic pseudo-random noise with amplitude modulation
    // to simulate realistic speech patterns
    const buffer = Buffer.alloc(chunkSize);
    let peak = 0;
    let sumSquares = 0;

    // Simulated speech: alternating high/low amplitude with frequency content
    const time = now / 1000; // seconds
    const amplitudeModulator = 0.3 + 0.7 * (
      0.5 + 0.5 * Math.sin(time * 2.0 * Math.PI * 3.0)  // Slow amplitude variation ~3 Hz
        * Math.sin(time * 2.0 * Math.PI * 7.0)           // Faster modulation ~7 Hz
        + 0.3 * (Math.sin(now * 0.01) * 0.5 + 0.5)       // Very slow trend
    );

    for (let i = 0; i < samplesPerChunk; i++) {
      // Simulated speech signal: mix of frequencies + noise
      const t = (this.chunkIndex * samplesPerChunk + i) / this.config.sampleRate;
      const signal =
        Math.sin(2 * Math.PI * 200 * t) * 0.3 +     // Base frequency ~200 Hz (vowel formant)
        Math.sin(2 * Math.PI * 800 * t) * 0.15 +     // Higher formant ~800 Hz
        Math.sin(2 * Math.PI * 50 * t) * 0.1 +        // Low hum ~50 Hz
        (Math.random() - 0.5) * 0.1;                  // Noise floor

      const amplitude = Math.max(0.01, Math.min(1, amplitudeModulator));
      const sample = Math.max(-1, Math.min(1, signal * amplitude));

      const absSample = Math.abs(sample);
      peak = Math.max(peak, absSample);
      sumSquares += sample * sample;

      // Write sample in the configured format
      const byteOffset = i * bytesPerSample * this.config.channels;
      for (let ch = 0; ch < this.config.channels; ch++) {
        switch (this.config.format) {
          case 'pcm_s16le': {
            const intSample = Math.round(sample * 32767);
            buffer.writeInt16LE(Math.max(-32768, Math.min(32767, intSample)), byteOffset + ch * 2);
            break;
          }
          case 'pcm_f32le': {
            buffer.writeFloatLE(sample, byteOffset + ch * 4);
            break;
          }
          case 'pcm_u8': {
            const u8Sample = Math.round((sample + 1) * 127.5);
            buffer.writeUInt8(Math.max(0, Math.min(255, u8Sample)), byteOffset + ch);
            break;
          }
        }
      }
    }

    const rms = Math.sqrt(sumSquares / samplesPerChunk);
    const isSilence = peak < this.config.silenceThreshold;

    const chunk: AudioChunk = {
      data: buffer.toString('base64'),
      timestamp: now,
      index: this.chunkIndex++,
      format: {
        sampleRate: this.config.sampleRate,
        format: this.config.format,
        channels: this.config.channels,
        bitsPerSample: FORMAT_BITS[this.config.format],
      },
      durationMs: this.config.chunkDurationMs,
      peakAmplitude: peak,
      rmsAmplitude: rms,
      isSilence,
    };

    this.chunks.push(chunk);
    this.amplitudeHistory.push(peak);

    // Track silence state
    if (isSilence) {
      if (!this._isSilent) {
        this.silenceTimer = setTimeout(() => {
          if (this._isActive && this._isSilent) {
            this._isSilent = true;
            this.emitToListeners('silence', {
              duration: this.config.silenceTimeoutMs,
              lastChunkIndex: chunk.index,
            });
          }
        }, this.config.silenceTimeoutMs);
        this._isSilent = true;
      }
    } else {
      this._isSilent = false;
      if (this.silenceTimer) {
        clearTimeout(this.silenceTimer);
        this.silenceTimer = null;
      }
      this.lastAudioTimestamp = now;

      // If we were silent and now have non-silent audio, emit speech-resume
      if (this._isSilent !== false) {
        this.emitToListeners('speech-resume', { chunkIndex: chunk.index });
      }
    }

    // Emit data event
    this.emitToListeners('data', chunk);

    // Event bus event (throttled: every 5 chunks)
    if (chunk.index % 5 === 0) {
      this.emitEvent('mic:data', {
        chunkIndex: chunk.index,
        peakAmplitude: peak,
        rmsAmplitude: rms,
        isSilence,
        timestamp: now,
      }).catch(() => {});
    }
  }

  // =============================================================================
  // Private: Event Helpers
  // =============================================================================

  private emitToListeners(event: MicrophoneEvent, data: any): void {
    const listeners = this.listeners.get(event);
    if (listeners) {
      for (const cb of listeners) {
        try {
          cb(data);
        } catch {
          // Individual listener errors are non-fatal
        }
      }
    }
  }

  private async emitEvent(type: string, data: Record<string, unknown>): Promise<void> {
    if (!this.config.emitEvents) return;
    try {
      await globalEventBus.emit(
        EventBus.createEvent(type as any, 'microphone-stream', data)
      );
    } catch {
      // Best-effort
    }
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createMicrophoneStream(config?: Partial<MicrophoneConfig>): MicrophoneStream {
  return new MicrophoneStream(config);
}

// =============================================================================
// Convenience: Record audio for a given duration
// =============================================================================

export async function recordAudio(
  durationMs: number,
  config?: Partial<MicrophoneConfig>
): Promise<Result<RecordingResult>> {
  const mic = new MicrophoneStream({ ...config, maxDurationMs: durationMs, autoRecord: true });
  const startResult = await mic.start();
  if (!startResult.success) return startResult;

  // Wait for duration
  await new Promise<void>(resolve => {
    mic.on('end', () => resolve());
  });

  // If we're past max duration, mic auto-stopped — get recording
  return success(mic.getRecording());
}
