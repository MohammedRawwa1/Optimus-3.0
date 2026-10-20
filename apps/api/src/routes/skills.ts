// =============================================================================
// MIMO 2.6 REST API — Skill Routes
// =============================================================================

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getApiContext } from '../lib/state.js';
import type { ApiResponse } from '../types/api.js';

export function registerSkillRoutes(app: FastifyInstance): void {

  // GET /api/v1/skills — List available skills
  app.get('/api/v1/skills', async (request: FastifyRequest<{ Querystring: { category?: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { category } = request.query;
    const tools = ctx.tools.list(category);

    const response: ApiResponse = {
      success: true,
      data: {
        skills: tools.map((t) => ({
          name: t.name,
          description: t.description,
          category: t.category,
          version: t.version,
          parameters: t.parameters,
        })),
        total: tools.length,
      },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });

  // POST /api/v1/skills/execute — Execute a skill with context
  app.post('/api/v1/skills/execute', async (request: FastifyRequest<{ Body: { skillName: string; args?: Record<string, unknown> } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const body = request.body;
    const tool = ctx.tools.get(body.skillName);
    if (!tool) {
      const response: ApiResponse = {
        success: false,
        error: { code: 'SKILL_NOT_FOUND', message: `Skill '${body.skillName}' not found` },
      };
      return reply.status(404).send(response);
    }

    const result = await ctx.tools.call(body.skillName, body.args ?? {});

    const response: ApiResponse = {
      success: result.result.success,
      data: {
        skillName: body.skillName,
        result: result.result.output,
        duration: result.result.duration,
        error: result.result.error,
      },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });
}
