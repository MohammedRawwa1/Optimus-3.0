import { describe, it, expect } from 'vitest';
import {
  AgentLoop,
  createAgentToolProvider,
  createLocalToolProvider,
  mergeToolProviders,
  withResponseCache,
  type AgentToolProvider,
  type AgentLLMExecutor,
} from './agent-loop.js';
import { ResponseCache } from './cache.js';
import type { LLMRequest, LLMResponse } from './providers.js';

/** Executor that replays a scripted list of responses and records requests. */
function scriptedExecutor(responses: LLMResponse[]): AgentLLMExecutor & { requests: LLMRequest[] } {
  const requests: LLMRequest[] = [];
  let i = 0;
  return {
    requests,
    async execute(request: LLMRequest): Promise<LLMResponse> {
      requests.push(request);
      return responses[Math.min(i++, responses.length - 1)];
    },
  };
}

function toolCallResponse(name: string, args: Record<string, unknown>, id = 'call-1'): LLMResponse {
  return {
    id: 'r1',
    model: 'test-model',
    content: '',
    toolCalls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }],
  };
}

function textResponse(content: string): LLMResponse {
  return { id: 'r2', model: 'test-model', content, usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 } };
}

function echoProvider(): AgentToolProvider {
  return {
    listTools: () => [{ name: 'echo', description: 'Echo input back', inputSchema: { type: 'object', properties: { value: { type: 'string' } } } }],
    callTool: async (name, args) => ({ tool: name, echo: args.value }),
  };
}

describe('AgentLoop', () => {
  it('completes immediately when the model requests no tools', async () => {
    const executor = scriptedExecutor([textResponse('hello there')]);
    const loop = new AgentLoop(executor, { model: 'm' });
    const result = await loop.run('say hi');
    expect(result.stopReason).toBe('completed');
    expect(result.output).toBe('hello there');
    expect(result.steps).toHaveLength(1);
    expect(result.executions).toHaveLength(0);
  });

  it('executes a tool call then produces a final answer', async () => {
    const executor = scriptedExecutor([
      toolCallResponse('echo', { value: 'world' }),
      textResponse('the echo said world'),
    ]);
    const loop = new AgentLoop(executor, { model: 'm', tools: echoProvider() });
    const result = await loop.run('echo world');

    expect(result.stopReason).toBe('completed');
    expect(result.output).toBe('the echo said world');
    expect(result.executions).toHaveLength(1);
    expect(result.executions[0].ok).toBe(true);
    expect(result.executions[0].name).toBe('echo');

    // The second request must include the tool observation as a `tool` message.
    const second = executor.requests[1];
    const toolMsg = second.messages.find((m) => m.role === 'tool');
    expect(toolMsg).toBeDefined();
    expect(toolMsg?.toolCallId).toBe('call-1');
    expect(toolMsg?.content).toContain('world');

    // Tools are advertised on the first request.
    expect(executor.requests[0].tools?.[0].function.name).toBe('echo');
    expect(result.usage.totalTokens).toBe(15);
  });

  it('feeds tool errors back as observations and keeps going', async () => {
    const failing: AgentToolProvider = {
      listTools: () => [{ name: 'boom', description: 'always fails', inputSchema: { type: 'object', properties: {} } }],
      callTool: async () => { throw new Error('kaput'); },
    };
    const executor = scriptedExecutor([
      toolCallResponse('boom', {}),
      textResponse('recovered'),
    ]);
    const loop = new AgentLoop(executor, { model: 'm', tools: failing });
    const result = await loop.run('try boom');

    expect(result.executions[0].ok).toBe(false);
    expect(result.executions[0].error).toBe('kaput');
    const toolMsg = executor.requests[1].messages.find((m) => m.role === 'tool');
    expect(toolMsg?.content).toContain('boom');
    expect(toolMsg?.content).toContain('kaput');
    expect(result.output).toBe('recovered');
  });

  it('stops at maxSteps when the model keeps calling tools', async () => {
    const executor = scriptedExecutor([toolCallResponse('echo', { value: 'x' })]);
    const loop = new AgentLoop(executor, { model: 'm', tools: echoProvider(), maxSteps: 3 });
    const result = await loop.run('loop forever');
    expect(result.stopReason).toBe('max-steps');
    expect(result.steps).toHaveLength(3);
    expect(result.executions).toHaveLength(3);
  });

  it('honours the allowedTools allow-list', async () => {
    const executor = scriptedExecutor([textResponse('done')]);
    const loop = new AgentLoop(executor, {
      model: 'm',
      tools: echoProvider(),
      allowedTools: ['other_tool'],
    });
    await loop.run('hi');
    // No tool matched, so none are advertised.
    expect(executor.requests[0].tools).toBeUndefined();
  });

  it('invokes onStep for each model turn', async () => {
    const steps: number[] = [];
    const executor = scriptedExecutor([
      toolCallResponse('echo', { value: 'a' }),
      textResponse('done'),
    ]);
    const loop = new AgentLoop(executor, { model: 'm', tools: echoProvider(), onStep: (s) => steps.push(s.index) });
    await loop.run('go');
    expect(steps).toEqual([0, 1]);
  });

  it('truncates oversized observations', async () => {
    const big: AgentToolProvider = {
      listTools: () => [{ name: 'big', description: 'returns a lot', inputSchema: { type: 'object', properties: {} } }],
      callTool: async () => 'x'.repeat(10_000),
    };
    const executor = scriptedExecutor([toolCallResponse('big', {}), textResponse('ok')]);
    const loop = new AgentLoop(executor, { model: 'm', tools: big, maxObservationChars: 100 });
    const result = await loop.run('go');
    expect(result.executions[0].output.length).toBeLessThan(200);
    expect(result.executions[0].output).toContain('truncated');
  });
});

describe('tool provider adapters', () => {
  it('adapts an MCP-style source', async () => {
    const provider = createAgentToolProvider({
      listTools: () => [{ name: 't', description: 'd', inputSchema: { type: 'object' } }],
      callTool: async (name, args) => ({ name, args }),
    });
    expect(provider.listTools()).toEqual([{ name: 't', description: 'd', inputSchema: { type: 'object' } }]);
    await expect(provider.callTool('t', { a: 1 })).resolves.toEqual({ name: 't', args: { a: 1 } });
  });

  it('adapts a LocalToolkit-shaped source', async () => {
    const provider = createLocalToolProvider({
      listTools: () => [{ name: 'read_file', description: 'read', inputSchema: { type: 'object' }, handler: async (args) => ({ content: 'ok', path: args.path }) }],
    });
    await expect(provider.callTool('read_file', { path: 'a.txt' })).resolves.toEqual({ content: 'ok', path: 'a.txt' });
  });

  it('merges providers and routes calls to the owning provider', async () => {
    const a: AgentToolProvider = { listTools: () => [{ name: 'a', description: '', inputSchema: {} }], callTool: async () => 'A' };
    const b: AgentToolProvider = { listTools: () => [{ name: 'b', description: '', inputSchema: {} }], callTool: async () => 'B' };
    const merged = mergeToolProviders(a, b);
    expect(merged.listTools().map((t) => t.name).sort()).toEqual(['a', 'b']);
    await expect(merged.callTool('a', {})).resolves.toBe('A');
    await expect(merged.callTool('b', {})).resolves.toBe('B');
  });
});

describe('withResponseCache', () => {
  it('serves a repeated deterministic turn from cache', async () => {
    const executor = scriptedExecutor([textResponse('cached answer')]);
    let calls = 0;
    const inner: AgentLLMExecutor = {
      async execute(req) { calls += 1; return executor.execute(req); },
    };
    const cache = new ResponseCache({ maxEntries: 10 });
    const wrapped = withResponseCache(inner, cache);

    const request: LLMRequest = { model: 'm', messages: [{ role: 'user', content: 'hi' }], temperature: 0 };
    const first = await wrapped.execute(request);
    const second = await wrapped.execute(request);

    expect(first.content).toBe('cached answer');
    expect(second.content).toBe('cached answer');
    expect(calls).toBe(1);
    expect(cache.getStats().hits).toBe(1);
  });

  it('caches tool calls alongside content', async () => {
    const withTools = toolCallResponse('echo', { value: 'x' });
    const executor = scriptedExecutor([withTools]);
    const cache = new ResponseCache({ maxEntries: 10 });
    const wrapped = withResponseCache(executor, cache);
    const request: LLMRequest = { model: 'm', messages: [{ role: 'user', content: 'go' }], temperature: 0 };

    await wrapped.execute(request);
    const hit = await wrapped.execute(request);
    expect(hit.toolCalls?.[0].function.name).toBe('echo');
  });

  it('bypasses the cache for non-deterministic temperatures', async () => {
    let calls = 0;
    const inner: AgentLLMExecutor = { async execute() { calls += 1; return textResponse('x'); } };
    const wrapped = withResponseCache(inner, new ResponseCache({ maxEntries: 10 }));
    const request: LLMRequest = { model: 'm', messages: [{ role: 'user', content: 'hi' }], temperature: 0.9 };

    await wrapped.execute(request);
    await wrapped.execute(request);
    expect(calls).toBe(2);
  });
});
