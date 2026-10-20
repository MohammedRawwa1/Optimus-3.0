// =============================================================================
// Optimus 3.0 REST API — Autonomous Agent Runtime
// =============================================================================
//
//   POST /api/v1/agent/run                    — plan → act → observe loop
//   GET  /api/v1/agent/subagents              — list registered subagents
//   POST /api/v1/agent/subagents/:id/run      — delegate a task to a subagent
//
// The loop exposes every MCP tool (local fs/shell, RAG, external servers) to
// the model via native function calling.
// =============================================================================

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getApiContext } from '../lib/state.js';
import type { ApiResponse } from '../types/api.js';

interface AgentRunBody {
  input: string;
  model?: string;
  maxSteps?: number;
  useRag?: boolean;
  learn?: boolean;
}

interface SubagentRunBody {
  task: string;
  model?: string;
  maxSteps?: number;
  useRag?: boolean;
}

export function registerAgentLoopRoutes(app: FastifyInstance): void {

  // ── Run the autonomous agent loop ─────────────────────────────────────
  app.post('/api/v1/agent/run', {
    schema: {
      tags: ['Agent'],
      summary: 'Run the autonomous function-calling agent loop',
      body: {
        type: 'object',
        required: ['input'],
        properties: {
          input: { type: 'string', description: 'The task/question for the agent' },
          model: { type: 'string', description: 'Override the default model' },
          maxSteps: { type: 'number', description: 'Maximum tool-use iterations' },
          useRag: { type: 'boolean', description: 'Ground the run in the knowledge base' },
          learn: { type: 'boolean', description: 'Distil successful runs into a reusable skill' },
        },
      },
    },
  }, async (request: FastifyRequest<{ Body: AgentRunBody }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { input, model, maxSteps, useRag, learn } = request.body || {};
    if (!input || typeof input !== 'string') {
      return reply.status(400).send(fail(request, 'INVALID_INPUT', '"input" is required') as ApiResponse);
    }

    let context: string | undefined;
    if (useRag) {
      try { context = (await ctx.rag.buildContext(input, 5)).context || undefined; } catch { context = undefined; }
    }

    try {
      const result = await ctx.agentLoop.run(input, {
        ...(model ? { model } : {}),
        ...(maxSteps ? { maxSteps } : {}),
        ...(context ? { context } : {}),
      });

      let learnedSkillId: string | undefined;
      if (learn && result.stopReason === 'completed') {
        const skill = ctx.agentSkills.learnFromExperience({
          task: input,
          outcome: 'success',
          toolsUsed: result.executions.filter((e) => e.ok).map((e) => e.name),
          summary: result.output.slice(0, 240),
          model: result.model,
        });
        learnedSkillId = skill?.id;
      }

      return reply.send({
        success: true,
        data: {
          output: result.output,
          model: result.model,
          stopReason: result.stopReason,
          steps: result.steps,
          executions: result.executions,
          usage: result.usage,
          ...(learnedSkillId ? { learnedSkillId } : {}),
        },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
      } as ApiResponse);
    } catch (err: unknown) {
      return reply.status(502).send(fail(request, 'AGENT_RUN_FAILED', err instanceof Error ? err.message : 'Agent run failed') as ApiResponse);
    }
  });

  // ── List subagents ────────────────────────────────────────────────────
  app.get('/api/v1/agent/subagents', {
    schema: { tags: ['Agent'], summary: 'List registered subagents' },
  }, async (request, reply) => {
    const ctx = getApiContext();
    return reply.send({
      success: true,
      data: { subagents: ctx.subagents.list(), total: ctx.subagents.list().length },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  // ── Delegate a task to a subagent ─────────────────────────────────────
  app.post('/api/v1/agent/subagents/:id/run', {
    schema: {
      tags: ['Agent'],
      summary: 'Delegate a task to a specialised subagent',
      params: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
      body: {
        type: 'object',
        required: ['task'],
        properties: {
          task: { type: 'string' },
          model: { type: 'string' },
          maxSteps: { type: 'number' },
          useRag: { type: 'boolean' },
        },
      },
    },
  }, async (request: FastifyRequest<{ Params: { id: string }; Body: SubagentRunBody }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { id } = request.params;
    const { task, model, maxSteps, useRag } = request.body || {};
    if (!task) return reply.status(400).send(fail(request, 'INVALID_INPUT', '"task" is required') as ApiResponse);

    let context: string | undefined;
    if (useRag) {
      try { context = (await ctx.rag.buildContext(task, 5)).context || undefined; } catch { context = undefined; }
    }

    const run = await ctx.subagents.spawn(id, task, {
      ...(model ? { model } : {}),
      ...(maxSteps ? { maxSteps } : {}),
      ...(context ? { context } : {}),
    });

    if (!run.ok && run.error?.startsWith('Unknown subagent')) {
      return reply.status(404).send(fail(request, 'UNKNOWN_SUBAGENT', run.error) as ApiResponse);
    }
    return reply.send({
      success: true,
      data: run,
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });
}

function fail(request: FastifyRequest, code: string, message: string): ApiResponse {
  return {
    success: false,
    error: { code, message },
    meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
  };
}
