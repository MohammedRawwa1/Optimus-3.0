// =============================================================================
// MIMO 2.6 REST API — Microphone Routes (Phase 5.2)
// =============================================================================
//
// Endpoints:
//   POST /api/v1/microphone/start    — Start a simulated microphone recording session
//   POST /api/v1/microphone/stop     — Stop the active recording and get the result
//   GET  /api/v1/microphone/status   — Get microphone stream status
//   GET  /api/v1/microphone/stats    — Get microphone stream statistics
//
// The MicrophoneStream simulates audio capture for speech-to-text preprocessing.
// In server-side Node.js, actual hardware microphone access is simulated with
// realistic audio chunk generation (PCM data with configurable parameters).
// =============================================================================

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getApiContext } from '../lib/state.js';
import type {
  ApiResponse,
  MicrophoneConfigRequest,
  MicrophoneStartResponse,
  MicrophoneStatusResponse,
  MicrophoneRecordingResponse,
  MicrophoneStatsResponse,
} from '../types/api.js';

// =============================================================================
// Routes
// =============================================================================

export function registerMicrophoneRoutes(app: FastifyInstance): void {

  // ── POST /api/v1/microphone/start ───────────────────────────────────────
  // Start a simulated microphone recording session.

  app.post('/api/v1/microphone/start', {
    schema: {
      tags: ['Microphone'],
      summary: 'Start microphone recording',
      description: 'Starts a simulated audio recording session with configurable sample rate, format, channels, and duration. Returns session ID and started timestamp.',
      body: {
        type: 'object',
        properties: {
          sampleRate: { type: 'number', description: 'Sample rate in Hz (8000-48000). Default: 16000' },
          format: { type: 'string', enum: ['pcm_s16le', 'pcm_f32le', 'pcm_u8'], description: 'Audio format. Default: pcm_s16le' },
          channels: { type: 'number', description: 'Number of channels (1=mono, 2=stereo). Default: 1' },
          maxDurationMs: { type: 'number', description: 'Max recording duration in ms. Default: 60000 (1 min)' },
        },
      },
    },
  }, async (request: FastifyRequest<{ Body: MicrophoneConfigRequest }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const mic = ctx.microphone;
    const config = request.body;

    // Apply optional config overrides before starting
    mic.updateConfig(config);

    const result = await mic.start();

    if (!result.success) {
      return reply.status(409).send({
        success: false,
        error: { code: 'MICROPHONE_START_FAILED', message: result.error.message },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
      } as ApiResponse);
    }

    const currentConfig = mic.getConfig();

    const response: ApiResponse<MicrophoneStartResponse> = {
      success: true,
      data: {
        sessionId: `mic-${Date.now()}`,
        startedAt: Date.now(),
        config: {
          sampleRate: currentConfig.sampleRate,
          format: currentConfig.format,
          channels: currentConfig.channels,
          maxDurationMs: currentConfig.maxDurationMs,
        },
      },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };

    return reply.send(response);
  });

  // ── POST /api/v1/microphone/stop ────────────────────────────────────────
  // Stop the active recording and return the captured audio data.

  app.post('/api/v1/microphone/stop', {
    schema: {
      tags: ['Microphone'],
      summary: 'Stop recording and get audio data',
      description: 'Stops the active microphone recording session and returns the captured audio data as base64, along with format metadata, duration, and amplitude statistics.',
    },
  }, async (request, reply) => {
    const ctx = getApiContext();
    const mic = ctx.microphone;

    if (!mic.isActive) {
      return reply.status(400).send({
        success: false,
        error: { code: 'MICROPHONE_NOT_ACTIVE', message: 'No active microphone recording session' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
      } as ApiResponse);
    }

    const result = await mic.stop();

    if (!result.success) {
      return reply.status(500).send({
        success: false,
        error: { code: 'MICROPHONE_STOP_FAILED', message: result.error.message },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
      } as ApiResponse);
    }

    const recording = result.value;

    const response: ApiResponse<MicrophoneRecordingResponse> = {
      success: true,
      data: {
        audioData: recording.audioData,
        totalDurationMs: recording.totalDurationMs,
        totalChunks: recording.totalChunks,
        averageAmplitude: recording.averageAmplitude,
        silencePercentage: recording.silencePercentage,
        format: {
          sampleRate: recording.format.sampleRate,
          format: recording.format.format,
          channels: recording.format.channels,
          bitsPerSample: recording.format.bitsPerSample,
          durationMs: recording.format.durationMs,
          sizeBytes: recording.format.sizeBytes,
        },
        startedAt: recording.startedAt,
        endedAt: recording.endedAt,
      },
      meta: {
        timestamp: new Date().toISOString(),
        requestId: request.id as string,
        version: '0.1.0',
        durationMs: recording.totalDurationMs,
      },
    };

    return reply.send(response);
  });

  // ── GET /api/v1/microphone/status ───────────────────────────────────────
  // Get the current microphone stream status.

  app.get('/api/v1/microphone/status', {
    schema: {
      tags: ['Microphone'],
      summary: 'Get microphone stream status',
      description: 'Returns whether the microphone is active, paused, or detecting silence, along with config and chunk count.',
    },
  }, async (request, reply) => {
    const ctx = getApiContext();
    const mic = ctx.microphone;
    const config = mic.getConfig();

    const response: ApiResponse<MicrophoneStatusResponse> = {
      success: true,
      data: {
        isActive: mic.isActive,
        isPaused: mic.isPaused,
        isSilent: mic.isSilent,
        totalChunks: mic.totalChunks,
        elapsedMs: mic.elapsedMs,
        config: {
          sampleRate: config.sampleRate,
          format: config.format,
          channels: config.channels,
          chunkDurationMs: config.chunkDurationMs,
          maxDurationMs: config.maxDurationMs,
        },
      },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };

    return reply.send(response);
  });

  // ── GET /api/v1/microphone/stats ────────────────────────────────────────
  // Get microphone stream statistics.

  app.get('/api/v1/microphone/stats', {
    schema: {
      tags: ['Microphone'],
      summary: 'Get microphone session statistics',
      description: 'Returns aggregate microphone stream statistics: total sessions, total recording time, total data bytes, average amplitude, and error counts.',
    },
  }, async (request, reply) => {
    const ctx = getApiContext();
    const stats = ctx.microphone.getStats();

    const response: ApiResponse<MicrophoneStatsResponse> = {
      success: true,
      data: {
        totalSessions: stats.totalSessions,
        totalRecordingTimeMs: stats.totalRecordingTimeMs,
        totalDataBytes: stats.totalDataBytes,
        averageAmplitude: stats.averageAmplitude,
        sessionsStarted: stats.sessionsStarted,
        sessionsEnded: stats.sessionsEnded,
        errors: stats.errors,
      },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };

    return reply.send(response);
  });
}
