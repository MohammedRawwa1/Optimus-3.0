// =============================================================================
// MIMO 2.6 REST API — Tenant Routes
// =============================================================================

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getApiContext } from '../lib/state.js';
import type { ApiResponse, CreateTenantRequest, TenantDetailResponse } from '../types/api.js';
import type { Tenant } from '@optimus/orchestrator';

export function registerTenantRoutes(app: FastifyInstance): void {

  // POST /api/v1/tenants — Provision a new tenant
  app.post('/api/v1/tenants', async (request: FastifyRequest<{ Body: CreateTenantRequest }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const body = request.body;

    const result = ctx.tenants.provisionTenant(body.name, body.plan || 'free', body.metadata);
    if (!result.success) {
      const response: ApiResponse = {
        success: false,
        error: { code: 'TENANT_PROVISION_FAILED', message: result.error?.message || 'Provision failed' },
      };
      return reply.status(400).send(response);
    }

    const tenant = result.value;
    const credentials = ctx.tenants.getCredentials(tenant.id);

    const response: ApiResponse = {
      success: true,
      data: { tenant, credentials },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.status(201).send(response);
  });

  // GET /api/v1/tenants — List all tenants
  app.get('/api/v1/tenants', async (request: FastifyRequest<{ Querystring: { status?: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { status } = request.query;

    const tenants = ctx.tenants.listTenants(status as Tenant['status'] | undefined);

    const response: ApiResponse = {
      success: true,
      data: {
        tenants,
        global: ctx.tenants.getGlobalTenantMetrics(),
      },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });

  // GET /api/v1/tenants/:id — Get tenant details
  app.get('/api/v1/tenants/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { id } = request.params;

    const tenant = ctx.tenants.getTenant(id);
    if (!tenant) {
      const response: ApiResponse = {
        success: false,
        error: { code: 'TENANT_NOT_FOUND', message: `Tenant '${id}' not found` },
      };
      return reply.status(404).send(response);
    }

    const credentials = ctx.tenants.getCredentials(id);
    const metrics = ctx.tenants.getTenantMetrics(id);
    const workspace = ctx.tenants.getWorkspace(id);

    const response: ApiResponse<TenantDetailResponse> = {
      success: true,
      data: { tenant, credentials, metrics, workspace },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });

  // POST /api/v1/tenants/:id/suspend — Suspend a tenant
  app.post('/api/v1/tenants/:id/suspend', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { id } = request.params;

    const result = ctx.tenants.suspendTenant(id);
    if (!result.success) {
      const response: ApiResponse = {
        success: false,
        error: { code: 'TENANT_SUSPEND_FAILED', message: result.error?.message || 'Suspend failed' },
      };
      return reply.status(400).send(response);
    }

    const response: ApiResponse = {
      success: true,
      data: { suspended: true, tenantId: id },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });

  // POST /api/v1/tenants/:id/reactivate — Reactivate a tenant
  app.post('/api/v1/tenants/:id/reactivate', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { id } = request.params;

    const result = ctx.tenants.reactivateTenant(id);
    if (!result.success) {
      const response: ApiResponse = {
        success: false,
        error: { code: 'TENANT_REACTIVATE_FAILED', message: result.error?.message || 'Reactivate failed' },
      };
      return reply.status(400).send(response);
    }

    const response: ApiResponse = {
      success: true,
      data: { reactivated: true, tenantId: id },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });

  // POST /api/v1/tenants/:id/rotate — Rotate API key
  app.post('/api/v1/tenants/:id/rotate', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { id } = request.params;

    const credentials = ctx.tenants.rotateCredentials(id);
    if (!credentials) {
      const response: ApiResponse = {
        success: false,
        error: { code: 'TENANT_NOT_FOUND', message: `Tenant '${id}' not found` },
      };
      return reply.status(404).send(response);
    }

    const response: ApiResponse = {
      success: true,
      data: { rotated: true, apiKey: credentials.apiKey, expiresAt: credentials.expiresAt },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });

  // POST /api/v1/tenants/:id/decommission — Decommission a tenant (irreversible)
  app.post('/api/v1/tenants/:id/decommission', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { id } = request.params;

    const result = ctx.tenants.decommissionTenant(id);
    if (!result.success) {
      const response: ApiResponse = {
        success: false,
        error: { code: 'TENANT_DECOMMISSION_FAILED', message: result.error?.message || 'Decommission failed' },
      };
      return reply.status(400).send(response);
    }

    const response: ApiResponse = {
      success: true,
      data: { decommissioned: true, tenantId: id },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });

  // PUT /api/v1/tenants/:id/plan — Update tenant plan
  app.put('/api/v1/tenants/:id/plan', async (request: FastifyRequest<{ Params: { id: string }; Body: { plan: 'free' | 'pro' | 'enterprise' } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { id } = request.params;
    const { plan } = request.body;

    const result = ctx.tenants.updatePlan(id, plan);
    if (!result.success) {
      const response: ApiResponse = {
        success: false,
        error: { code: 'PLAN_UPDATE_FAILED', message: result.error?.message || 'Plan update failed' },
      };
      return reply.status(400).send(response);
    }

    const response: ApiResponse = {
      success: true,
      data: { updated: true, tenant: result.value },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });
}
