import { describe, it, expect } from 'vitest';
import { ResponseCache, SemanticCache, requestCacheKey, normalizePrompt, semanticCacheKey } from './cache.js';
import { MessageBus, resolveTransport, BUS_TOPICS } from './message-bus.js';
import type { LLMRequest } from './providers.js';

function request(overrides: Partial<LLMRequest> = {}): LLMRequest {
  return { model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'hello' }], ...overrides };
}

describe('ResponseCache', () => {
  it('misses then hits, and counts tokens saved', async () => {
    const cache = new ResponseCache({ maxEntries: 10 });
    const req = request();
    expect((await cache.getResponse(req)).hit).toBe(false);

    await cache.setResponse(req, 'world');
    const hit = await cache.getResponse(req);
    expect(hit.hit).toBe(true);
    expect(hit.value).toBe('world');
    expect(cache.getStats().estimatedTokensSaved).toBeGreaterThan(0);
  });

  it('getOrCompute only computes once', async () => {
    const cache = new ResponseCache({ maxEntries: 10 });
    let calls = 0;
    const compute = async () => { calls += 1; return 'computed'; };

    const first = await cache.getOrCompute(request(), compute);
    const second = await cache.getOrCompute(request(), compute);
    expect(first.cached).toBe(false);
    expect(second.cached).toBe(true);
    expect(calls).toBe(1);
    expect(second.content).toBe('computed');
  });

  it('keys distinct requests differently', () => {
    expect(requestCacheKey(request())).not.toBe(requestCacheKey(request({ model: 'gpt-4o' })));
    expect(requestCacheKey(request())).not.toBe(requestCacheKey(request({ temperature: 0.9 })));
    expect(requestCacheKey(request())).toBe(requestCacheKey(request()));
  });

  it('ignores tool ordering in the key', () => {
    const a = request({ tools: [
      { type: 'function', function: { name: 'b', parameters: {} } },
      { type: 'function', function: { name: 'a', parameters: {} } },
    ] });
    const b = request({ tools: [
      { type: 'function', function: { name: 'a', parameters: {} } },
      { type: 'function', function: { name: 'b', parameters: {} } },
    ] });
    expect(requestCacheKey(a)).toBe(requestCacheKey(b));
  });
});

describe('SemanticCache', () => {
  it('normalises whitespace and case', () => {
    expect(normalizePrompt('  Hello   World ')).toBe('hello world');
    expect(semanticCacheKey('Hello World')).toBe(semanticCacheKey('  hello   world  '));
  });

  it('serves a cached answer for a rephrased prompt', async () => {
    const cache = new SemanticCache();
    let calls = 0;
    const compute = async () => { calls += 1; return 'answer'; };
    await cache.getOrCompute('What is Redis?', compute);
    const second = await cache.getOrCompute('  what IS   redis? ', compute);
    expect(second.cached).toBe(true);
    expect(calls).toBe(1);
  });
});

describe('MessageBus', () => {
  it('resolves the transport from config and env', () => {
    expect(resolveTransport({ transport: 'kafka' })).toBe('kafka');
    expect(resolveTransport({ transport: 'rabbitmq' })).toBe('rabbitmq');
    expect(resolveTransport({ transport: 'memory' })).toBe('memory');
  });

  it('publishes and delivers in-process messages', async () => {
    const bus = new MessageBus({ transport: 'memory' });
    await bus.connect();
    expect(bus.transportName).toBe('memory');

    const received: unknown[] = [];
    await bus.subscribe(BUS_TOPICS.agentEvents, (msg) => { received.push(msg.payload); });

    await bus.publish(BUS_TOPICS.agentEvents, { agent: 'coder', status: 'busy' });
    await bus.publish(BUS_TOPICS.agentEvents, { agent: 'reviewer', status: 'idle' });

    // publish on the memory transport is synchronous emit; handlers run async.
    await new Promise((r) => setTimeout(r, 10));
    expect(received).toHaveLength(2);
    expect(received[0]).toEqual({ agent: 'coder', status: 'busy' });
    expect(bus.getStats().published).toBe(2);
    expect(bus.getStats().received).toBe(2);
    await bus.close();
  });

  it('keeps topics isolated', async () => {
    const bus = new MessageBus({ transport: 'memory' });
    await bus.connect();
    const agentMsgs: unknown[] = [];
    const taskMsgs: unknown[] = [];
    await bus.subscribe(BUS_TOPICS.agentEvents, (m) => { agentMsgs.push(m.payload); });
    await bus.subscribe(BUS_TOPICS.taskEvents, (m) => { taskMsgs.push(m.payload); });

    await bus.publish(BUS_TOPICS.agentEvents, 'a');
    await bus.publish(BUS_TOPICS.taskEvents, 't');
    await new Promise((r) => setTimeout(r, 10));

    expect(agentMsgs).toEqual(['a']);
    expect(taskMsgs).toEqual(['t']);
    await bus.close();
  });

  it('degrades to memory when a broker is unavailable', async () => {
    // No broker at this address → the connection attempt is bounded and falls
    // back to the in-process transport instead of hanging.
    process.env.OPTIMUS_BUS_CONNECT_TIMEOUT = '300';
    try {
      const bus = new MessageBus({ transport: 'kafka', kafkaBrokers: ['localhost:1'] });
      await bus.connect();
      expect(bus.transportName).toBe('memory');
      expect(bus.isConnected).toBe(true);
      await bus.close();
    } finally {
      delete process.env.OPTIMUS_BUS_CONNECT_TIMEOUT;
    }
  });
});
