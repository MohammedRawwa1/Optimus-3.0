// =============================================================================
// Optimus 3.0 REST API — Agent Skills (self-improving)
// =============================================================================
//
//   GET    /api/v1/agent-skills            — list / search agent skills
//   POST   /api/v1/agent-skills            — register a skill
//   GET    /api/v1/agent-skills/:id        — fetch one skill
//   DELETE /api/v1/agent-skills/:id        — delete a skill
//   POST   /api/v1/agent-skills/:id/usage  — record a usage outcome
//   POST   /api/v1/agent-skills/learn      — distil a successful run into a skill
//
// Distinct from /api/v1/skills, which serves the ToolRegistry-backed skills.
// =============================================================================

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getApiContext } from '../lib/state.js';
import type { ApiResponse } from '../types/api.js';

interface AgentSkillBody {
  id?: string;
  name: string;
  description: string;
  instructions: string;
  tools?: string[];
  tags?: string[];
}

export function registerAgentSkillRoutes(app: FastifyInstance): void {

  app.get('/api/v1/agent-skills', {
    schema: {
      tags: ['Agent'],
      summary: 'List or search agent skills',
      querystring: { type: 'object', properties: { q: { type: 'string' } } },
    },
  }, async (request: FastifyRequest<{ Querystring: { q?: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const skills = request.query.q ? ctx.agentSkills.search(request.query.q) : ctx.agentSkills.list();
    return reply.send({
      success: true,
      data: { skills, total: skills.length },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.post('/api/v1/agent-skills', {
    schema: {
      tags: ['Agent'],
      summary: 'Register a new agent skill',
      body: {
        type: 'object',
        required: ['name', 'description', 'instructions'],
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          description: { type: 'string' },
          instructions: { type: 'string' },
          tools: { type: 'array', items: { type: 'string' } },
          tags: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  }, async (request: FastifyRequest<{ Body: AgentSkillBody }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const body = request.body;
    if (!body?.name || !body?.instructions) {
      return reply.status(400).send(fail(request, 'INVALID_INPUT', '"name" and "instructions" are required') as ApiResponse);
    }
    const skill = ctx.agentSkills.register({
      id: body.id ?? `skill-${Date.now().toString(36)}`,
      name: body.name,
      description: body.description ?? '',
      instructions: body.instructions,
      tools: body.tools ?? [],
      tags: body.tags ?? [],
      source: 'builtin',
    });
    return reply.status(201).send({
      success: true,
      data: skill,
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.get('/api/v1/agent-skills/:id', {
    schema: {
      tags: ['Agent'], summary: 'Fetch an agent skill by id',
      params: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    },
  }, async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const skill = ctx.agentSkills.get(request.params.id);
    if (!skill) return reply.status(404).send(fail(request, 'SKILL_NOT_FOUND', `No skill: ${request.params.id}`) as ApiResponse);
    return reply.send({
      success: true, data: skill,
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.delete('/api/v1/agent-skills/:id', {
    schema: {
      tags: ['Agent'], summary: 'Delete an agent skill',
      params: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    },
  }, async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const removed = ctx.agentSkills.remove(request.params.id);
    if (!removed) return reply.status(404).send(fail(request, 'SKILL_NOT_FOUND', `No skill: ${request.params.id}`) as ApiResponse);
    return reply.send({
      success: true, data: { id: request.params.id, deleted: true },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.post('/api/v1/agent-skills/:id/usage', {
    schema: {
      tags: ['Agent'], summary: 'Record an agent skill usage outcome',
      params: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
      body: { type: 'object', properties: { success: { type: 'boolean' } }, required: ['success'] },
    },
  }, async (request: FastifyRequest<{ Params: { id: string }; Body: { success: boolean } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const skill = ctx.agentSkills.recordUsage(request.params.id, request.body?.success !== false);
    if (!skill) return reply.status(404).send(fail(request, 'SKILL_NOT_FOUND', `No skill: ${request.params.id}`) as ApiResponse);
    return reply.send({
      success: true, data: skill,
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.post('/api/v1/agent-skills/learn', {
    schema: {
      tags: ['Agent'], summary: 'Distil a successful run into a reusable skill',
      body: {
        type: 'object',
        required: ['task', 'outcome'],
        properties: {
          task: { type: 'string' },
          outcome: { type: 'string', enum: ['success', 'failure'] },
          summary: { type: 'string' },
          toolsUsed: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  }, async (request: FastifyRequest<{ Body: { task: string; outcome: 'success' | 'failure'; summary?: string; toolsUsed?: string[] } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { task, outcome, summary, toolsUsed } = request.body ?? {};
    if (!task || (outcome !== 'success' && outcome !== 'failure')) {
      return reply.status(400).send(fail(request, 'INVALID_INPUT', '"task" and a valid "outcome" are required') as ApiResponse);
    }
    const skill = ctx.agentSkills.learnFromExperience({ task, outcome, summary, toolsUsed });
    return reply.send({
      success: true,
      data: { learned: skill !== null, skill },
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
