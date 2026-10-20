// =============================================================================
// MIMO 2.6 REST API — Task Routes
// =============================================================================

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getApiContext } from '../lib/state.js';
import type { ApiResponse, CreateTaskRequest } from '../types/api.js';
import {
  type TaskDefinition, type TaskId, type TaskStatus,
  type TaskPriority,
} from '@optimus/core';

// =============================================================================
// Routes
// =============================================================================

export function registerTaskRoutes(app: FastifyInstance): void {

  // POST /api/v1/tasks — Create a new task
  app.post('/api/v1/tasks', async (request: FastifyRequest<{ Body: CreateTaskRequest }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const body = request.body;

    // Check tenant capacity
    const tenantId = body.tenantId || request.tenantId;
    if (tenantId) {
      const capacity = ctx.tenants.canCreateTask(tenantId);
      if (!capacity.allowed) {
        const response: ApiResponse = {
          success: false,
          error: { code: 'TENANT_LIMIT_REACHED', message: capacity.reason || 'Task limit reached' },
        };
        return reply.status(403).send(response);
      }
    }

    const result = await ctx.swarm.submitTask({
      type: body.type,
      title: body.title,
      description: body.description,
      priority: body.priority as TaskPriority || 'normal',
      input: body.input || {},
      requiredCapabilities: body.requiredCapabilities || [],
      assignedAgent: body.assignedAgent,
      parentTask: body.parentTask,
      subtasks: body.subtasks,
      metadata: { ...body.metadata, tenantId },
      timeout: body.timeout || 30000,
    });

    if (!result.success) {
      const response: ApiResponse = { success: false, error: { code: 'TASK_CREATION_FAILED', message: result.error?.message || 'Task creation failed' } };
      return reply.status(400).send(response);
    }

    // Record in tenant workspace
    if (tenantId) ctx.tenants.recordTask(tenantId);

    const response: ApiResponse<TaskDefinition> = {
      success: true,
      data: result.value,
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.status(201).send(response);
  });

  // GET /api/v1/tasks — List tasks
  app.get('/api/v1/tasks', async (request: FastifyRequest<{ Querystring: { status?: string; agent?: string; limit?: string; offset?: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { status, agent } = request.query;
    const limit = parseInt(request.query.limit || '50', 10);
    const offset = parseInt(request.query.offset || '0', 10);

    const orchestrator = ctx.swarm.getTaskOrchestrator();
    let tasks = orchestrator.listTasks(status as TaskStatus | undefined);

    // Filter by assigned agent
    if (agent) {
      tasks = tasks.filter((t) => t.assignedAgent === agent);
    }

    const total = tasks.length;
    const paginatedTasks = tasks.slice(offset, offset + limit);

    const response: ApiResponse = {
      success: true,
      data: {
        tasks: paginatedTasks,
        total,
        limit,
        offset,
      },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });

  // GET /api/v1/tasks/:id — Get task detail + result
  app.get('/api/v1/tasks/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { id } = request.params;

    const task = ctx.swarm.getTask(id);
    if (!task) {
      const response: ApiResponse = { success: false, error: { code: 'TASK_NOT_FOUND', message: `Task '${id}' not found` } };
      return reply.status(404).send(response);
    }

    const result = ctx.swarm.getTaskResult(id);
    const status = ctx.swarm.getTaskOrchestrator().getTaskStatus(id);

    const response: ApiResponse = {
      success: true,
      data: { task, result, status },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });

  // POST /api/v1/tasks/:id/cancel — Cancel a task
  app.post('/api/v1/tasks/:id/cancel', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { id } = request.params;

    const result = await ctx.swarm.getTaskOrchestrator().cancelTask(id);
    if (!result.success) {
      const response: ApiResponse = { success: false, error: { code: 'TASK_CANCEL_FAILED', message: result.error?.message || 'Cancel failed' } };
      return reply.status(404).send(response);
    }

    const response: ApiResponse = {
      success: true,
      data: { cancelled: true, taskId: id },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });
}
