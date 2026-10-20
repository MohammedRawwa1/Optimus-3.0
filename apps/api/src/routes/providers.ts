// =============================================================================
// MIMO 2.6 REST API — Provider Routes
// =============================================================================

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getApiContext } from '../lib/state.js';
import type { ApiResponse, ProviderListResponse } from '../types/api.js';
import { PROVIDER_CATALOG, SUPPORTED_PROVIDER_IDS } from '@optimus/orchestrator';

export function registerProviderRoutes(app: FastifyInstance): void {

  // GET /api/v1/providers — List configured providers
  app.get('/api/v1/providers', async (request, reply) => {
    const ctx = getApiContext();
    const configuredProviders = ctx.modelRouter.listConfiguredProviders();

    const providers = SUPPORTED_PROVIDER_IDS.map((id) => {
      const desc = PROVIDER_CATALOG[id];
      return {
        id,
        displayName: desc?.displayName || id,
        configured: configuredProviders.includes(id),
        capabilities: desc?.capabilities || [],
        baseUrl: desc?.defaultBaseUrl,
      };
    });

    const response: ApiResponse<ProviderListResponse> = {
      success: true,
      data: { providers },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });

  // GET /api/v1/providers/:id/models — List available models for provider
  app.get('/api/v1/providers/:id/models', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { id } = request.params;

    const descriptor = ctx.modelRouter.getDescriptor(id);
    if (!descriptor) {
      const response: ApiResponse = {
        success: false,
        error: { code: 'PROVIDER_NOT_FOUND', message: `Provider '${id}' not found` },
      };
      return reply.status(404).send(response);
    }

    // Get pricing info for this provider's models
    const pricing = ctx.cost.getAllPricing().filter((p) => p.provider === id);
    const models = pricing.map((p) => ({
      modelId: p.modelId,
      tier: p.tier,
      inputCostPerMTok: p.inputCostPerMTok,
      outputCostPerMTok: p.outputCostPerMTok,
    }));

    const response: ApiResponse = {
      success: true,
      data: {
        provider: id,
        displayName: descriptor.displayName,
        configured: ctx.modelRouter.listConfiguredProviders().includes(id),
        models,
      },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });
}
