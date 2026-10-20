// =============================================================================
// MIMO 2.6 REST API — Cost Routes
// =============================================================================

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getApiContext } from '../lib/state.js';
import type { ApiResponse, CreateBudgetRuleRequest } from '../types/api.js';
import type { CostDashboardSnapshot, AgentCostSummary, BudgetRule } from '@optimus/orchestrator';

export function registerCostRoutes(app: FastifyInstance): void {

  // GET /api/v1/cost/dashboard — Cost dashboard snapshot
  app.get('/api/v1/cost/dashboard', async (request, reply) => {
    const ctx = getApiContext();

    const dashboard = ctx.cost.getDashboardSnapshot();
    const globalSummary = ctx.cost.getGlobalSummary(86400000);
    const pricing = ctx.cost.getAllPricing();

    const response: ApiResponse = {
      success: true,
      data: {
        dashboard,
        today: globalSummary,
        pricing,
        budgetRules: ctx.cost.getBudgetRules(),
      },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });

  // GET /api/v1/cost/agent/:id — Per-agent cost summary
  app.get('/api/v1/cost/agent/:id', async (request: FastifyRequest<{ Params: { id: string }; Querystring: { duration?: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { id } = request.params;
    const durationMs = request.query.duration ? parseInt(request.query.duration, 10) : undefined;

    const summary = ctx.cost.getAgentSummary(id, durationMs);

    const response: ApiResponse<AgentCostSummary> = {
      success: true,
      data: summary,
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });

  // POST /api/v1/cost/budgets — Create budget rule
  app.post('/api/v1/cost/budgets', async (request: FastifyRequest<{ Body: CreateBudgetRuleRequest }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const body = request.body;

    const rule = ctx.cost.addBudgetRule({
      name: body.name,
      scope: body.scope,
      scopeValue: body.scopeValue,
      budget: body.budget,
      period: body.period,
      action: body.action,
      alertThreshold: body.alertThreshold ?? 0.8,
      enabled: true,
    });

    const response: ApiResponse<BudgetRule> = {
      success: true,
      data: rule,
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.status(201).send(response);
  });

  // DELETE /api/v1/cost/budgets/:id — Delete budget rule
  app.delete('/api/v1/cost/budgets/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { id } = request.params;

    const deleted = ctx.cost.removeBudgetRule(id);
    if (!deleted) {
      const response: ApiResponse = {
        success: false,
        error: { code: 'BUDGET_RULE_NOT_FOUND', message: `Budget rule '${id}' not found` },
      };
      return reply.status(404).send(response);
    }

    const response: ApiResponse = {
      success: true,
      data: { deleted: true, ruleId: id },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });
}
