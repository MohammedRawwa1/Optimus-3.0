// =============================================================================
// MIMO 2.6 REST API — Chat Routes (SSE Streaming)
//
// Routes chat requests through the AgentRuntime for full planning + reflection.
// The runtime handles: intent classification → knowledge retrieval → memory
// loading → planning → model selection → LLM execution → reflection → response.
//
// Non-streaming path:  runtime.execute()  → RuntimeResponse
// Streaming path:      runtime.executeStream() → tokens → RuntimeResponse
// =============================================================================

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getApiContext, formatSSE } from '../lib/state.js';
import type { ApiResponse, ChatRequest, ChatResponse, ChatCommandRequest, ChatCommandResponse } from '../types/api.js';

// =============================================================================
// Inline tool directives
// =============================================================================

interface ToolDirective {
  tool: string;
  args: Record<string, unknown>;
}

/**
 * Parse inline tool directives from a chat message. Each directive occupies
 * its own line. Unknown directives are ignored so normal prose passes through.
 */
function parseToolDirectives(message: string): ToolDirective[] {
  const directives: ToolDirective[] = [];
  for (const rawLine of message.split('\n')) {
    const line = rawLine.trim();
    if (!line.startsWith('/')) continue;

    if (line.startsWith('/tool ')) {
      const rest = line.slice(6).trim();
      const spaceIdx = rest.indexOf(' ');
      const name = spaceIdx === -1 ? rest : rest.slice(0, spaceIdx);
      let args: Record<string, unknown> = {};
      if (spaceIdx !== -1) {
        const jsonStr = rest.slice(spaceIdx + 1).trim();
        if (jsonStr.length > 0) {
          try { args = JSON.parse(jsonStr) as Record<string, unknown>; } catch { continue; }
        }
      }
      if (name) directives.push({ tool: name, args });
      continue;
    }

    const match = /^\/(read|ls|list|run|fetch)\b\s*(.*)$/i.exec(line);
    if (!match) continue;
    const verb = match[1].toLowerCase();
    const rest = match[2].trim();

    switch (verb) {
      case 'read':
        if (rest) directives.push({ tool: 'read_file', args: { path: rest } });
        break;
      case 'ls':
        directives.push({ tool: 'list_dir', args: { path: rest || '.' } });
        break;
      case 'fetch':
        if (rest) directives.push({ tool: 'fetch_url', args: { url: rest } });
        break;
      case 'run': {
        const parts = rest.split(/\s+/).filter(Boolean);
        if (parts.length > 0) directives.push({ tool: 'run_command', args: { command: parts[0], args: parts.slice(1) } });
        break;
      }
      case 'list':
        directives.push({ tool: 'list_dir', args: { path: rest || '.' } });
        break;
    }
  }
  return directives;
}

// =============================================================================
// Routes
// =============================================================================

export function registerChatRoutes(app: FastifyInstance): void {

  // POST /api/v1/chat — Send a message (returns SSE stream or JSON)
  // Routes through MoE to determine the target agent, then executes via the
  // AgentRuntime with full planning, reflection, and model fallback chains.
  app.post('/api/v1/chat', async (request: FastifyRequest<{ Body: ChatRequest }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const body = request.body;

    // Route message through MoE to determine target agent identity
    const suggestion = ctx.pipeline.getSONA().getRoutingSuggestion(body.message);
    const routeDecision = ctx.pipeline.getQL().route(body.message);
    const selectedAgent = suggestion.confidence >= 0.6 ? suggestion.agent : routeDecision.route;

    // ── Retrieval-Augmented Generation ──────────────────────────────────
    // Pull the most relevant knowledge-base passages (uploaded files, ingested
    // docs, memory) and inject them into the system prompt so answers are
    // grounded in real content instead of the model's priors.
    let ragContext = '';
    let ragSources: Array<{ title: string; source: string; score: number; chunkId: string }> = [];
    if (body.useRag !== false) {
      try {
        const built = await ctx.rag.buildContext(body.message, 5, 4000);
        ragContext = built.context;
        ragSources = built.hits.map((h) => ({ title: h.title, source: h.source, score: h.score, chunkId: h.chunkId }));
      } catch { /* retrieval is best-effort */ }
    }

    // ── Inline tool directives ──────────────────────────────────────────
    // Let the user drive the real sandboxed agent tools from chat, e.g.
    //   /ls .            /read src/index.ts
    //   /run node -v     /fetch https://example.com
    //   /tool write_file {"path":"a.txt","content":"hi"}
    // Results are injected into the system prompt as grounded observations.
    let toolContext = '';
    const toolResults: Array<{ tool: string; ok: boolean }> = [];
    if (body.useTools !== false) {
      for (const directive of parseToolDirectives(body.message)) {
        try {
          const result = await ctx.mcpServer.callTool(directive.tool, directive.args);
          toolResults.push({ tool: directive.tool, ok: true });
          toolContext += `\n\n[Tool ${directive.tool} result]\n${JSON.stringify(result).slice(0, 4000)}`;
        } catch (err: unknown) {
          toolResults.push({ tool: directive.tool, ok: false });
          toolContext += `\n\n[Tool ${directive.tool} failed]\n${err instanceof Error ? err.message : String(err)}`;
        }
      }
    }

    // Build the system prompt with agent identity + retrieved/tool context injected
    const systemContent = [
      `You are Optimus 3.0, acting as agent "${selectedAgent}". Provide your best response.`,
      ragContext
        ? `\n\nUse the retrieved context below when it is relevant, and cite the source title in square brackets. If the context does not answer the question, say so and answer from your own knowledge.\n\n=== RETRIEVED CONTEXT ===\n${ragContext}\n=== END RETRIEVED CONTEXT ===`
        : '',
      toolContext
        ? `\n\nThe user invoked local tools; use their results below when answering.\n\n=== TOOL RESULTS ===${toolContext}\n=== END TOOL RESULTS ===`
        : '',
    ].join('');

    // Shared messages for both streaming and non-streaming paths (multi-turn aware)
    const history = Array.isArray(body.history) ? body.history : [];
    const messages = [
      { role: 'system' as const, content: systemContent },
      ...history.map((m) => ({ role: m.role, content: m.content })),
      { role: 'user' as const, content: body.message },
    ];

    if (body.stream) {
      // ── SSE Streaming Path ───────────────────────────────────────────────
      reply.raw.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });

      let connectionActive = true;
      request.raw.on('close', () => { connectionActive = false; });

      const sseWrite = (event: string, data: unknown, id?: string) => {
        if (!connectionActive || reply.raw.destroyed) return;
        reply.raw.write(formatSSE(event, data, id));
      };

      // Send initial event with routing info + grounding sources
      sseWrite('chat:start', {
        id: `chat-${Date.now()}`,
        message: body.message,
        model: body.model || 'claude-sonnet-4-20250514',
        routedAgent: selectedAgent,
        routingConfidence: suggestion.confidence,
        sources: ragSources,
        tools: toolResults,
      });

      try {
        // Execute via AgentRuntime with full planning + reflection
        const stream = ctx.runtime.executeStream({
          message: body.message,
          messages,
          model: body.model,
          maxTokens: 4096,
          sessionId: body.conversationId,
        });

        // Use manual iteration to capture the generator's return value (RuntimeResponse)
        const iter = stream[Symbol.asyncIterator]();
        let fullContent = '';
        let tokenResult: IteratorResult<string, any> = await iter.next();

        while (!tokenResult.done) {
          fullContent += tokenResult.value;
          sseWrite('chat:stream:token', { token: tokenResult.value });
          if (!connectionActive) break;
          tokenResult = await iter.next();
        }

        // tokenResult.value is the RuntimeResponse when done === true
        const runtimeResponse = tokenResult.value;

        if (connectionActive) {
          const response: ChatResponse = {
            id: `chat-${Date.now()}`,
            reply: fullContent,
            model: runtimeResponse?.modelUsed || body.model || 'claude-sonnet-4-20250514',
            agent: selectedAgent,
            cost: runtimeResponse?.usage
              ? (runtimeResponse.usage.promptTokens / 1000000) * 3 + (runtimeResponse.usage.completionTokens / 1000000) * 15
              : (fullContent.length / 4) * 0.000003,
            tokens: runtimeResponse?.usage
              ? { input: runtimeResponse.usage.promptTokens, output: runtimeResponse.usage.completionTokens }
              : { input: Math.ceil(body.message.length / 4), output: Math.ceil(fullContent.length / 4) },
            conversationId: body.conversationId || `conv-${Date.now()}`,
            sources: ragSources,
          };
          sseWrite('chat:stream:done', response);
        }
      } catch (err: any) {
        sseWrite('chat:error', { error: err.message || 'Stream error', agent: selectedAgent });
      }

      if (connectionActive) reply.raw.end();
      return reply;
    }

    // ── Non-streaming (JSON) Path — Full Planning + Reflection ─────────────
    try {
      // Only cache deterministic, context-free requests: tool directives and
      // RAG grounding both change the answer, so they bypass the cache.
      const cacheable = body.useRag === false && body.useTools === false && !body.message.trim().startsWith('/');
      const cacheKey = `chat:${body.model ?? 'default'}:${body.message}`;

      let result: Awaited<ReturnType<typeof ctx.runtime.execute>>;
      const cached = cacheable ? await ctx.cache.get<string>(cacheKey) : { hit: false as const };
      if (cached.hit && cached.value !== undefined) {
        result = {
          success: true,
          content: cached.value,
          modelUsed: body.model ?? 'cache',
          chainUsed: 'cache',
          providerUsed: 'cache',
          sessionId: body.conversationId ?? 'cache',
          usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
          trace: { totalDuration: 0, steps: [], toolsCalled: [], retries: 0 },
        };
      } else {
        result = await ctx.runtime.execute({
          message: body.message,
          messages,
          model: body.model,
          maxTokens: 1024,
          sessionId: body.conversationId,
        });
        if (cacheable && result.success && result.content) {
          await ctx.cache.set(cacheKey, result.content);
        }
      }

      if (!result.success) {
        throw new Error(result.error || 'Agent execution failed');
      }

      // Broadcast the completion so other nodes can observe swarm activity.
      void ctx.bus.publish('optimus.chat.completed', {
        model: result.modelUsed, agent: selectedAgent, cached: cached.hit,
      }).catch(() => { /* bus is best-effort */ });

      const chatResponse: ChatResponse = {
        id: `chat-${Date.now()}`,
        reply: result.content,
        model: result.modelUsed,
        agent: selectedAgent,
        cost: result.usage
          ? (result.usage.promptTokens / 1000000) * 3 + (result.usage.completionTokens / 1000000) * 15
          : 0,
        tokens: result.usage
          ? { input: result.usage.promptTokens, output: result.usage.completionTokens }
          : { input: 0, output: 0 },
        conversationId: body.conversationId || `conv-${Date.now()}`,
        sources: ragSources,
      };

      const apiResponse: ApiResponse<ChatResponse> = {
        success: true,
        data: chatResponse,
        meta: {
          timestamp: new Date().toISOString(),
          requestId: request.id as string,
          version: '0.1.0',
          chainUsed: result.chainUsed,
          modelUsed: result.modelUsed,
          providerUsed: result.providerUsed,
          planningSteps: result.trace.steps.map(s => `${s.phase}(${Math.round(s.duration)}ms)`).join(', '),
        },
      };

      return reply.send(apiResponse);
    } catch (err: any) {
      const apiResponse: ApiResponse = {
        success: false,
        error: { code: 'CHAT_ERROR', message: err.message || 'Chat execution failed', details: { agent: selectedAgent } },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
      };
      return reply.status(500).send(apiResponse);
    }
  });

  // POST /api/v1/chat/command — Execute a slash command
  app.post('/api/v1/chat/command', async (request: FastifyRequest<{ Body: ChatCommandRequest }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { command, args } = request.body;
    const startTime = Date.now();

    let result: unknown;

    switch (command) {
      case '/swarm status':
      case 'swarm:status': {
        const metrics = ctx.swarm.getMetrics();
        const config = ctx.swarm.getConfig();
        result = {
          initialized: ctx.swarm.isInitialized(),
          config,
          metrics,
          agents: ctx.swarm.getAgentRegistry().getMetrics(),
        };
        break;
      }

      case '/swarm start':
      case 'swarm:start': {
        await ctx.swarm.start();
        const spawnResults = await ctx.swarm.spawnAllAgents();
        result = {
          status: 'started',
          agentsSpawned: spawnResults.filter((r) => r.success).length,
        };
        break;
      }

      case '/swarm stop':
      case 'swarm:stop': {
        await ctx.swarm.stop();
        result = { status: 'stopped' };
        break;
      }

      case '/metrics':
      case 'metrics:dashboard': {
        const snapshot = ctx.observability.getLatestSnapshot();
        const costSummary = ctx.cost.getDashboardSnapshot();
        result = { metrics: snapshot, cost: costSummary };
        break;
      }

      case '/cost':
      case 'cost:dashboard': {
        result = ctx.cost.getDashboardSnapshot();
        break;
      }

      case '/agents list':
      case 'agents:list': {
        const agents = ctx.swarm.getAgentRegistry().listAgents();
        const definitions = agents.map((a) => ({
          id: a.id,
          status: a.status,
          metrics: a.metrics,
          definition: ctx.swarm.getAgentRegistry().getDefinition(a.id),
        }));
        result = { agents: definitions };
        break;
      }

      default: {
        // Try to find a matching tool in the registry
        const tool = ctx.tools.search(command.replace(/^\//, ''));
        if (tool.length > 0) {
          const toolCall = await ctx.tools.call(tool[0].name, args || {});
          result = toolCall.result;
        } else {
          result = { error: `Unknown command: ${command}`, available: ['/swarm status', '/swarm start', '/swarm stop', '/metrics', '/cost', '/agents list'] };
        }
      }
    }

    const duration = Date.now() - startTime;
    const response: ApiResponse<ChatCommandResponse> = {
      success: true,
      data: { command, result, duration },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });
}
