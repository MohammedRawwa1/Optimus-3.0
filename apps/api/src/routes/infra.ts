// =============================================================================
// Optimus 3.0 REST API — Infrastructure (cache + message bus)
// =============================================================================
//
//   GET  /api/v1/infra/status        — cache + bus + scheduler health
//   GET  /api/v1/infra/cache         — cache statistics
//   POST /api/v1/infra/cache/reset   — reset cache statistics
//   GET  /api/v1/infra/bus           — message bus status
//   POST /api/v1/infra/bus/publish   — publish a message to a topic
//   GET  /api/v1/infra/hardware      — detected host hardware (GPU pools, RAM, CPU)
//   GET  /api/v1/infra/context-budget— effective input-token budget for a model
//   GET  /api/v1/infra/cache/disk    — persistent (on-disk) cache tier statistics
//   POST /api/v1/infra/cache/disk/sweep — expire + LRU-evict the disk tier
// =============================================================================

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  runCleanup,
  detectHardwareCached,
  invalidateHardwareCache,
  adaptInputTokenBudget,
  type CleanupRoot,
} from '@optimus/orchestrator';
import { DiskCache, defaultCacheDir } from '@optimus/second-brain';
import { summariseLedgerCost, summariseLedgerOverview } from '../lib/ledger-cost.js';
import { getApiContext } from '../lib/state.js';
import type { ApiResponse } from '../types/api.js';

/**
 * Persistent cache tier used by the web tools, opened read-mostly here so its
 * statistics reflect the files actually on disk (the agent process may be a
 * different one).
 */
function openWebDiskCache(): DiskCache<unknown> {
  return new DiskCache<unknown>({
    dir: process.env.OPTIMUS_CACHE_DIR ?? defaultCacheDir(),
    namespace: 'web',
    maxEntries: Number(process.env.OPTIMUS_WEB_CACHE_MAX_ENTRIES ?? 1000),
    ttlMs: Number(process.env.OPTIMUS_WEB_CACHE_TTL_MS ?? 24 * 60 * 60 * 1000),
  });
}

/** Default GC roots: spilled tool outputs and the append-only session log. */
function defaultCleanupRoots(): CleanupRoot[] {
  const maxBytes = Number(process.env.OPTIMUS_CLEANUP_MAX_BYTES ?? 200 * 1024 * 1024);
  const maxAgeMs = Number(process.env.OPTIMUS_CLEANUP_MAX_AGE_MS ?? 30 * 24 * 60 * 60 * 1000);
  return [
    { path: process.env.OPTIMUS_SPILL_DIR ?? join(homedir(), '.optimus', 'spill'), maxAgeMs, maxBytes: Math.floor(maxBytes / 4) },
    { path: process.env.OPTIMUS_SESSIONS_DIR ?? join(homedir(), '.optimus', 'sessions'), maxAgeMs, maxBytes: Math.floor((maxBytes * 3) / 4) },
  ];
}

function badRequest(reply: FastifyReply, requestId: string, code: string, message: string, status = 400) {
  return reply.status(status).send({
    success: false,
    error: { code, message },
    meta: { timestamp: new Date().toISOString(), requestId, version: '3.0.0' },
  } as ApiResponse);
}

export function registerInfraRoutes(app: FastifyInstance): void {

  app.get('/api/v1/infra/status', {
    schema: { tags: ['Infra'], summary: 'Cache, message bus, and scheduler health' },
  }, async (request, reply) => {
    const ctx = getApiContext();
    return reply.send({
      success: true,
      data: {
        cache: ctx.cache.getStats(),
        bus: ctx.bus.getStats(),
        eventBridge: ctx.eventBridge.getStats(),
        redis: { backend: ctx.redis.backend, connected: ctx.redis.isConnected },
        scheduler: { jobs: ctx.scheduler.list().length },
        agentSkills: { total: ctx.agentSkills.list().length },
        estop: { tripped: ctx.estop.list() },
        approval: { rules: ctx.approval.listRules().length },
        sessions: ctx.sessionLog.stats(),
        tokens: ctx.tokenMeter.report(),
      },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.get('/api/v1/infra/cache', {
    schema: { tags: ['Infra'], summary: 'LLM response cache statistics' },
  }, async (request, reply) => {
    const ctx = getApiContext();
    const stats = ctx.cache.getStats();
    const total = stats.hits + stats.misses;
    return reply.send({
      success: true,
      data: {
        ...stats,
        hitRate: total > 0 ? Math.round((stats.hits / total) * 1000) / 1000 : 0,
        semantic: ctx.semanticCache.getStats(),
      },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.post('/api/v1/infra/cache/reset', {
    schema: { tags: ['Infra'], summary: 'Reset cache statistics' },
  }, async (request, reply) => {
    const ctx = getApiContext();
    ctx.cache.resetStats();
    return reply.send({
      success: true,
      data: { reset: true },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.get('/api/v1/infra/bus', {
    schema: { tags: ['Infra'], summary: 'Message bus status' },
  }, async (request, reply) => {
    const ctx = getApiContext();
    return reply.send({
      success: true,
      data: { ...ctx.bus.getStats(), bridge: ctx.eventBridge.getStats() },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  // ---------------------------------------------------------------------
  // ---------------------------------------------------------------------
  // Capability seams (llm / fs / shell / tools providers)
  // ---------------------------------------------------------------------

  app.get('/api/v1/infra/services', {
    schema: { tags: ['Infra'], summary: 'Registered capability seams and their active providers' },
  }, async (request, reply) => {
    const ctx = getApiContext();
    return reply.send({
      success: true,
      data: { services: ctx.serviceRegistry.list() },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.get('/api/v1/infra/credentials', {
    schema: { tags: ['Infra'], summary: 'Credential pool health per provider (ids only, no key material)' },
  }, async (request, reply) => {
    const ctx = getApiContext();
    return reply.send({
      success: true,
      data: { providers: ctx.credentialPool.status() },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.get('/api/v1/infra/sandbox', {
    schema: { tags: ['Infra'], summary: 'Sandbox confinement backends available on this host' },
  }, async (request, reply) => {
    const ctx = getApiContext();
    return reply.send({
      success: true,
      data: { backends: ctx.sandboxBackends, browser: ctx.browser ? { name: ctx.browser.name, capabilities: ctx.browser.capabilities } : null },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.get('/api/v1/infra/gateways', {
    schema: { tags: ['Infra'], summary: 'Configured messaging gateway adapters' },
  }, async (request, reply) => {
    const ctx = getApiContext();
    return reply.send({
      success: true,
      data: { gateways: ctx.gateways.list() },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.get('/api/v1/infra/diagnostics', {
    schema: { tags: ['Infra'], summary: 'In-process runtime diagnostics (memory, live gauges)' },
  }, async (request, reply) => {
    const ctx = getApiContext();
    return reply.send({
      success: true,
      data: ctx.diagnostics.collect(),
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  // ---------------------------------------------------------------------
  // Wave 5 — approval-gated self-modification (extensions) + plugin storage
  // ---------------------------------------------------------------------

  app.get('/api/v1/infra/extensions', {
    schema: { tags: ['Infra'], summary: 'Mounted extensions and the mountable catalog' },
  }, async (request, reply) => {
    const ctx = getApiContext();
    return reply.send({
      success: true,
      data: { mounted: ctx.extensions.list(), catalog: [...ctx.extensionCatalog.keys()].sort() },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.post('/api/v1/infra/extensions/mount', {
    schema: {
      tags: ['Infra'],
      summary: 'Mount an extension (approval-gated; fails closed without an approver)',
      body: {
        type: 'object',
        required: ['id'],
        properties: { id: { type: 'string' }, scope: { type: 'string' } },
      },
    },
  }, async (request: FastifyRequest<{ Body: { id: string; scope?: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { id, scope } = request.body ?? {};
    if (!id) return badRequest(reply, request.id as string, 'EXTENSION_NOT_FOUND', '"id" is required');
    const extension = ctx.extensionCatalog.get(id);
    if (!extension) return badRequest(reply, request.id as string, 'EXTENSION_NOT_FOUND', `Unknown extension "${id}"`, 404);
    const outcome = await ctx.extensions.mount(extension, scope);
    if (!outcome.ok) {
      return reply.status(403).send({
        success: false,
        error: { code: 'EXTENSION_MOUNT_DENIED', message: outcome.error ?? 'Mount denied' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
      } as ApiResponse);
    }
    return reply.send({
      success: true,
      data: { mounted: ctx.extensions.list() },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.post('/api/v1/infra/extensions/unmount', {
    schema: {
      tags: ['Infra'],
      summary: 'Unmount an extension by id',
      body: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
    },
  }, async (request: FastifyRequest<{ Body: { id: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { id } = request.body ?? {};
    if (!id) return badRequest(reply, request.id as string, 'EXTENSION_NOT_FOUND', '"id" is required');
    const outcome = await ctx.extensions.unmount(id);
    if (!outcome.ok) {
      return reply.status(500).send({
        success: false,
        error: { code: 'EXTENSION_UNMOUNT_FAILED', message: outcome.error ?? 'Unmount failed' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
      } as ApiResponse);
    }
    return reply.send({
      success: true,
      data: { mounted: ctx.extensions.list() },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.get('/api/v1/infra/plugins/:pluginId/storage', {
    schema: {
      tags: ['Infra'], summary: 'Per-plugin durable key/value store (quota-capped)',
      params: { type: 'object', properties: { pluginId: { type: 'string' } } },
    },
  }, async (request: FastifyRequest<{ Params: { pluginId: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { pluginId } = request.params;
    try {
      const store = ctx.getPluginStorage(pluginId);
      const values: Record<string, unknown> = {};
      for (const key of store.keys()) values[key] = store.get(key);
      return reply.send({
        success: true,
        data: { pluginId, keys: store.keys(), usageBytes: store.usageBytes(), quota: store.quota(), values },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
      } as ApiResponse);
    } catch (err) {
      return badRequest(reply, request.id as string, 'INVALID_PLUGIN_ID', err instanceof Error ? err.message : 'Invalid plugin id');
    }
  });

  app.put('/api/v1/infra/plugins/:pluginId/storage/:key', {
    schema: {
      tags: ['Infra'],
      summary: 'Write a plugin storage key (approval-gated)',
      params: { type: 'object', properties: { pluginId: { type: 'string' }, key: { type: 'string' } } },
      body: { type: 'object', properties: { value: {} } },
    },
  }, async (request: FastifyRequest<{ Params: { pluginId: string; key: string }; Body: { value?: unknown } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { pluginId, key } = request.params;
    const decision = await ctx.approval.evaluate(
      ctx.approval.createRequest('plugin_storage_write', { pluginId, key })
    );
    if (decision.decision !== 'allow') {
      return reply.status(403).send({
        success: false,
        error: { code: 'PLUGIN_STORAGE_DENIED', message: decision.reason ?? 'Write requires approval' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
      } as ApiResponse);
    }
    try {
      const store = ctx.getPluginStorage(pluginId);
      store.set(key, request.body?.value ?? null);
      return reply.send({
        success: true,
        data: { pluginId, key, usageBytes: store.usageBytes(), quota: store.quota() },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
      } as ApiResponse);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Write failed';
      const code = message.includes('quota') ? 'PLUGIN_STORAGE_QUOTA' : 'INVALID_PLUGIN_ID';
      return reply.status(code === 'PLUGIN_STORAGE_QUOTA' ? 409 : 400).send({
        success: false,
        error: { code, message },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
      } as ApiResponse);
    }
  });

  app.delete('/api/v1/infra/plugins/:pluginId/storage/:key', {
    schema: {
      tags: ['Infra'], summary: 'Delete a plugin storage key',
      params: { type: 'object', properties: { pluginId: { type: 'string' }, key: { type: 'string' } } },
    },
  }, async (request: FastifyRequest<{ Params: { pluginId: string; key: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { pluginId, key } = request.params;
    try {
      const store = ctx.getPluginStorage(pluginId);
      const removed = store.delete(key);
      return reply.send({
        success: true,
        data: { pluginId, key, removed, keys: store.keys() },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
      } as ApiResponse);
    } catch (err) {
      return badRequest(reply, request.id as string, 'INVALID_PLUGIN_ID', err instanceof Error ? err.message : 'Invalid plugin id');
    }
  });

  // T2: aggregate view across every in-memory session ledger (cost overview).
  app.get('/api/v1/infra/replay', {
    schema: { tags: ['Infra'], summary: 'Aggregate token + cost overview across all session ledgers' },
  }, async (request, reply) => {
    const ctx = getApiContext();
    const overview = summariseLedgerOverview(ctx.listReplayLedgers(), ctx.cost.getAllPricing());
    return reply.send({
      success: true,
      data: overview,
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  // T2: per-session replayable token ledger (reconstruct + cost a conversation).
  app.get('/api/v1/infra/replay/:sessionId', {
    schema: {
      tags: ['Infra'], summary: 'Reconstruct + cost a session from its token ledger',
      params: { type: 'object', properties: { sessionId: { type: 'string' } } },
    },
  }, async (request: FastifyRequest<{ Params: { sessionId: string } }>, reply) => {
    const ctx = getApiContext();
    const { sessionId } = request.params;
    const ledger = ctx.getReplayLedger(sessionId);
    const entries = ledger.rebuild();
    // Cost is derived from the real pricing catalog, not invented (see
    // ledger-cost.ts — unpriced models are flagged, not silently zero-costed).
    const cost = summariseLedgerCost(entries, ctx.cost.getAllPricing());

    return reply.send({
      success: true,
      data: {
        sessionId,
        turns: ledger.turns(),
        totalTokens: ledger.totalTokens(),
        promptTokens: ledger.promptTokens(),
        completionTokens: ledger.completionTokens(),
        byCategory: ledger.byCategory(),
        costByModel: cost.costByModel,
        totalCostUsd: cost.totalCostUsd,
        unpricedModels: cost.unpricedModels,
        entries,
      },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.get('/api/v1/infra/runs', {
    schema: {
      tags: ['Infra'], summary: 'Durable long-running agent runs',
      querystring: { type: 'object', properties: { status: { type: 'string' } } },
    },
  }, async (request: FastifyRequest<{ Querystring: { status?: string } }>, reply) => {
    const ctx = getApiContext();
    const status = request.query.status as never;
    const runs = status ? ctx.durableRuns.list(status) : ctx.durableRuns.list();
    return reply.send({
      success: true,
      data: { runs, total: runs.length, interrupted: ctx.durableRuns.interrupted().length },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  // Emergency stop + spill control
  // ---------------------------------------------------------------------

  app.get('/api/v1/infra/estop', {
    schema: { tags: ['Infra'], summary: 'Current emergency-stop scopes' },
  }, async (request, reply) => {
    const ctx = getApiContext();
    return reply.send({
      success: true,
      data: { tripped: ctx.estop.list() },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.post('/api/v1/infra/estop', {
    schema: {
      tags: ['Infra'],
      summary: 'Trip or reset the emergency stop',
      body: {
        type: 'object',
        required: ['action'],
        properties: {
          action: { type: 'string', enum: ['trip', 'reset'] },
          scope: { type: 'string', description: "Scope to stop ('*' for all)" },
          reason: { type: 'string' },
        },
      },
    },
  }, async (request: FastifyRequest<{ Body: { action: 'trip' | 'reset'; scope?: string; reason?: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { action, scope = '*', reason } = request.body || {};
    if (action === 'trip') ctx.estop.trip(scope, reason);
    else if (action === 'reset') ctx.estop.reset(scope);
    else {
      return reply.status(400).send({
        success: false,
        error: { code: 'INVALID_INPUT', message: '"action" must be "trip" or "reset"' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
      } as ApiResponse);
    }
    return reply.send({
      success: true,
      data: { action, scope, tripped: ctx.estop.list() },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.get('/api/v1/infra/spill', {
    schema: { tags: ['Infra'], summary: 'List spilled tool outputs' },
  }, async (request, reply) => {
    const ctx = getApiContext();
    const records = await ctx.spill.list();
    return reply.send({
      success: true,
      data: { count: records.length, bytes: records.reduce((s, r) => s + r.bytes, 0), records: records.slice(0, 50) },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.post('/api/v1/infra/spill/prune', {
    schema: { tags: ['Infra'], summary: 'Prune spilled tool outputs to the configured cap' },
  }, async (request, reply) => {
    const ctx = getApiContext();
    const freed = await ctx.spill.prune();
    return reply.send({
      success: true,
      data: { freedBytes: freed },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  // Phase J / T7: bounded disk GC across spill + session roots (odeysseus cleanup_service).
  app.post('/api/v1/infra/cleanup', {
    schema: {
      tags: ['Infra'],
      summary: 'Run bounded disk GC over spill + session roots (age + size budgets)',
      body: {
        type: 'object',
        properties: {
          dryRun: { type: 'boolean', description: 'Plan without deleting (default false)' },
          maxBytes: { type: 'number', description: 'Total size budget across roots, in bytes' },
          maxAgeMs: { type: 'number', description: 'Delete files older than this, in ms' },
        },
      },
    },
  }, async (request: FastifyRequest<{ Body: { dryRun?: boolean; maxBytes?: number; maxAgeMs?: number } }>, reply: FastifyReply) => {
    const body = request.body ?? {};
    const roots = defaultCleanupRoots().map((root) => ({
      ...root,
      ...(body.maxAgeMs !== undefined ? { maxAgeMs: body.maxAgeMs } : {}),
    }));
    if (body.maxBytes !== undefined) {
      const per = Math.floor(body.maxBytes / roots.length);
      for (const root of roots) root.maxBytes = root.maxBytes === undefined ? undefined : per;
    }
    const result = await runCleanup({ roots, dryRun: body.dryRun === true });
    return reply.send({
      success: true,
      data: { ...result, dryRun: body.dryRun === true, roots: roots.map((r) => r.path) },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.post('/api/v1/infra/bus/publish', {
    schema: {
      tags: ['Infra'],
      summary: 'Publish a message to a bus topic',
      body: {
        type: 'object',
        required: ['topic'],
        properties: {
          topic: { type: 'string', description: 'Topic name (e.g. optimus.agent.events)' },
          payload: { description: 'Arbitrary JSON payload' },
        },
      },
    },
  }, async (request: FastifyRequest<{ Body: { topic: string; payload?: unknown } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { topic, payload } = request.body || {};
    if (!topic) {
      return reply.status(400).send({
        success: false,
        error: { code: 'INVALID_INPUT', message: '"topic" is required' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
      } as ApiResponse);
    }
    try {
      await ctx.bus.publish(topic, payload ?? null);
      return reply.send({
        success: true,
        data: { topic, published: true },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
      } as ApiResponse);
    } catch (err: unknown) {
      return reply.status(502).send({
        success: false,
        error: { code: 'PUBLISH_FAILED', message: err instanceof Error ? err.message : 'Publish failed' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
      } as ApiResponse);
    }
  });

  app.get('/api/v1/infra/hardware', {
    schema: {
      tags: ['Infra'],
      summary: 'Detected host hardware: CPU, RAM, GPUs, and servable GPU pools',
      querystring: {
        type: 'object',
        properties: { fresh: { type: 'boolean', description: 'Re-probe instead of using the cached report' } },
      },
    },
  }, async (request: FastifyRequest<{ Querystring: { fresh?: boolean } }>, reply: FastifyReply) => {
    // A real probe of this host. The values describe the machine the API process
    // can actually see, which in a container may be less than the physical host.
    // Probing shells out, so the result is memoised for a short TTL; `?fresh=1`
    // forces a re-probe (a user pressed Rescan).
    const { report, cached, ageMs } = detectHardwareCached(
      request.query?.fresh ? { fresh: true } : {},
    );
    return reply.send({
      success: true,
      data: { ...report, cached, ageMs },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.post('/api/v1/infra/hardware/rescan', {
    schema: { tags: ['Infra'], summary: 'Invalidate the hardware probe cache and re-detect' },
  }, async (request, reply) => {
    invalidateHardwareCache();
    const { report } = detectHardwareCached({ fresh: true });
    return reply.send({
      success: true,
      data: { ...report, cached: false, ageMs: 0 },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.get('/api/v1/infra/context-budget', {
    schema: {
      tags: ['Infra'],
      summary: 'Effective input-token budget for a model',
      querystring: {
        type: 'object',
        properties: {
          model: { type: 'string', description: 'Model id, e.g. gpt-4o or llama3.1:8b' },
          budget: { type: 'integer', description: 'Configured input budget; omit to derive it' },
          contextLength: { type: 'integer', description: 'Context window reported by the provider, when known' },
        },
      },
    },
  }, async (request: FastifyRequest<{ Querystring: { model?: string; budget?: number; contextLength?: number } }>, reply: FastifyReply) => {
    const model = request.query.model?.trim();
    if (!model) return badRequest(reply, request.id as string, 'INVALID_INPUT', '"model" is required');

    const adapted = adaptInputTokenBudget({
      model,
      configuredBudget: Number(request.query.budget ?? 0),
      ...(request.query.contextLength !== undefined ? { discoveredContextLength: Number(request.query.contextLength) } : {}),
    });
    return reply.send({
      success: true,
      data: { model, ...adapted },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.get('/api/v1/infra/cache/disk', {
    schema: { tags: ['Infra'], summary: 'Persistent cache tier statistics' },
  }, async (request, reply) => {
    const cache = openWebDiskCache();
    return reply.send({
      success: true,
      data: { web: cache.getStats() },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.post('/api/v1/infra/cache/disk/sweep', {
    schema: { tags: ['Infra'], summary: 'Expire TTL entries and LRU-evict the persistent cache tier' },
  }, async (request, reply) => {
    const cache = openWebDiskCache();
    const swept = cache.sweep();
    return reply.send({
      success: true,
      data: { swept, stats: cache.getStats() },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });
}
