import { describe, it, expect, afterEach } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SessionLog, createSessionLog, projectSession, tokenize, type SessionEvent } from './session-log.js';
import { createSessionMcpTools } from './session-tools.js';
import { AgentLoop, type AgentLLMExecutor, type AgentToolProvider } from './agent-loop.js';
import type { LLMRequest, LLMResponse } from './providers.js';

const tempDirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'optimus-sessions-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

function response(content: string, toolCalls?: LLMResponse['toolCalls']): LLMResponse {
  return { id: 'r', model: 'm', content, toolCalls };
}

function scriptedExecutor(responses: LLMResponse[]): AgentLLMExecutor {
  let i = 0;
  return { async execute() { return responses[Math.min(i++, responses.length - 1)]; } };
}

// ---------------------------------------------------------------------------
// Tokenizer + projection (pure)
// ---------------------------------------------------------------------------

describe('tokenize', () => {
  it('lowercases, drops stopwords and single characters', () => {
    expect(tokenize('The Redis cache is THE best')).toEqual(['redis', 'cache', 'is', 'best']);
  });
});

describe('projectSession', () => {
  it('folds title, todos, goals, plan, usage and changed files', () => {
    const events: SessionEvent[] = [
      { id: 'a-1', sessionId: 'a', seq: 1, type: 'message:user', timestamp: '2026-01-01T00:00:00.000Z', data: { content: 'Plan the migration' } },
      { id: 'a-2', sessionId: 'a', seq: 2, type: 'todo:updated', timestamp: '2026-01-01T00:00:01.000Z', data: { id: 't1', text: 'draft', status: 'done' } },
      { id: 'a-3', sessionId: 'a', seq: 3, type: 'todo:updated', timestamp: '2026-01-01T00:00:02.000Z', data: { id: 't2', text: 'ship', status: 'pending' } },
      { id: 'a-4', sessionId: 'a', seq: 4, type: 'goal:updated', timestamp: '2026-01-01T00:00:03.000Z', data: { goal: 'zero downtime' } },
      { id: 'a-5', sessionId: 'a', seq: 5, type: 'plan:updated', timestamp: '2026-01-01T00:00:04.000Z', data: { plan: { steps: 3 } } },
      { id: 'a-6', sessionId: 'a', seq: 6, type: 'usage', timestamp: '2026-01-01T00:00:05.000Z', data: { promptTokens: 10, completionTokens: 5, totalTokens: 15, turns: 2 } },
      { id: 'a-7', sessionId: 'a', seq: 7, type: 'workspace:changed', timestamp: '2026-01-01T00:00:06.000Z', data: { files: ['src/a.ts', 'src/b.ts'] } },
    ];

    const projection = projectSession(events);
    expect(projection.title).toBe('Plan the migration');
    expect(projection.todos).toEqual([
      { id: 't1', text: 'draft', status: 'done' },
      { id: 't2', text: 'ship', status: 'pending' },
    ]);
    expect(projection.goals).toEqual(['zero downtime']);
    expect(projection.plan).toEqual({ steps: 3 });
    expect(projection.usage.totalTokens).toBe(15);
    expect(projection.usage.turns).toBe(2);
    expect(projection.changedFiles).toEqual(['src/a.ts', 'src/b.ts']);
    expect(projection.updatedAt).toBe('2026-01-01T00:00:06.000Z');
  });

  it('lets an explicit title win over the first user message', () => {
    const projection = projectSession([
      { id: 's-1', sessionId: 's', seq: 1, type: 'message:user', timestamp: '2026-01-01T00:00:00.000Z', data: { content: 'hello there' } },
      { id: 's-2', sessionId: 's', seq: 2, type: 'session:title', timestamp: '2026-01-01T00:00:01.000Z', data: { title: 'Greeting' } },
    ]);
    expect(projection.title).toBe('Greeting');
  });
});

// ---------------------------------------------------------------------------
// Append + projections
// ---------------------------------------------------------------------------

describe('SessionLog', () => {
  it('appends sequenced events and folds them', async () => {
    const log = createSessionLog({ inMemory: true });
    await log.initialize();

    await log.append('s1', 'message:user', { content: 'explain the redis cache' });
    await log.append('s1', 'message:assistant', { content: 'sure' });
    await log.append('s1', 'usage', { totalTokens: 42 });

    const events = await log.events('s1');
    expect(events.map((e) => e.seq)).toEqual([1, 2, 3]);
    expect(events[1].type).toBe('message:assistant');

    const projection = await log.project('s1');
    expect(projection?.title).toBe('explain the redis cache');
    expect(projection?.usage.totalTokens).toBe(42);
    expect(projection?.eventCount).toBe(3);
  });

  it('lists sessions most recently updated first', async () => {
    const log = new SessionLog({ inMemory: true });
    await log.initialize();
    await log.append('old', 'message:user', { content: 'first' });
    await new Promise((r) => setTimeout(r, 5));
    await log.append('new', 'message:user', { content: 'second' });

    const sessions = await log.listSessions();
    expect(sessions.map((s) => s.sessionId)).toEqual(['new', 'old']);
    expect(sessions[0].eventCount).toBe(1);
  });

  it('filters events by type and sequence', async () => {
    const log = new SessionLog({ inMemory: true });
    await log.initialize();
    await log.append('s', 'message:user', { content: 'a' });
    await log.append('s', 'tool:call', { tool: 'read_file' });
    await log.append('s', 'message:assistant', { content: 'b' });

    expect((await log.events('s', { types: ['tool:call'] })).map((e) => e.type)).toEqual(['tool:call']);
    expect((await log.events('s', { sinceSeq: 1 })).map((e) => e.seq)).toEqual([2, 3]);
  });

  it('deletes a session and forgets it', async () => {
    const log = new SessionLog({ inMemory: true });
    await log.initialize();
    await log.append('gone', 'message:user', { content: 'x' });
    expect(await log.delete('gone')).toBe(true);
    expect(await log.project('gone')).toBeUndefined();
    expect(await log.delete('gone')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

describe('SessionLog.search', () => {
  it('ranks event text by BM25 relevance and scopes to a session', async () => {
    const log = new SessionLog({ inMemory: true });
    await log.initialize();
    await log.append('alpha', 'message:user', { content: 'how do I tune the redis cache eviction policy' });
    await log.append('alpha', 'message:assistant', { content: 'unrelated chatter about weather' });
    await log.append('beta', 'message:user', { content: 'redis cache is discussed here too' });

    const hits = await log.search('redis cache');
    expect(hits.length).toBeGreaterThanOrEqual(2);
    expect(hits[0].score).toBeGreaterThan(0);
    expect(hits.every((h) => /redis/i.test(h.snippet))).toBe(true);

    const scoped = await log.search('redis', { sessionId: 'beta' });
    expect(scoped.every((h) => h.sessionId === 'beta')).toBe(true);
  });

  it('returns nothing for an empty or stopword-only query', async () => {
    const log = new SessionLog({ inMemory: true });
    await log.initialize();
    await log.append('s', 'message:user', { content: 'hello world' });
    expect(await log.search('')).toEqual([]);
    expect(await log.search('the')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

describe('SessionLog persistence', () => {
  it('round-trips sessions through JSONL files', async () => {
    const dir = await tempDir();
    const log = new SessionLog({ dir });
    await log.initialize();
    await log.append('persisted', 'message:user', { content: 'durable fact' });
    await log.append('persisted', 'usage', { totalTokens: 7 });

    // A fresh log over the same directory recovers everything.
    const reopened = new SessionLog({ dir });
    await reopened.initialize();
    const events = await reopened.events('persisted');
    expect(events).toHaveLength(2);
    const projection = await reopened.project('persisted');
    expect(projection?.title).toBe('durable fact');
    expect(projection?.usage.totalTokens).toBe(7);

    // Search index is rebuilt from disk too.
    const hits = await reopened.search('durable');
    expect(hits).toHaveLength(1);
  });

  it('delete removes the backing file', async () => {
    const dir = await tempDir();
    const log = new SessionLog({ dir });
    await log.initialize();
    await log.append('temp', 'message:user', { content: 'bye' });
    await log.delete('temp');

    const reopened = new SessionLog({ dir });
    await reopened.initialize();
    expect(await reopened.project('temp')).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Session tools
// ---------------------------------------------------------------------------

describe('session tools', () => {
  it('exposes search/list/get over the log', async () => {
    const log = new SessionLog({ inMemory: true });
    await log.initialize();
    await log.append('s1', 'message:user', { content: 'investigate the kafka consumer lag' });
    const tools = createSessionMcpTools(log);
    expect(tools.map((t) => t.name)).toEqual(['session_search', 'session_list', 'session_get']);

    const search = await tools[0].handler({ query: 'kafka lag' });
    expect(search.count).toBe(1);

    const list = await tools[1].handler({});
    expect((list.sessions as unknown[]).length).toBe(1);

    const get = await tools[2].handler({ sessionId: 's1' });
    expect(get.found).toBe(true);
    expect((get.projection as { title?: string }).title).toBe('investigate the kafka consumer lag');
  });
});

// ---------------------------------------------------------------------------
// Agent-loop integration
// ---------------------------------------------------------------------------

describe('agent loop → session log', () => {
  it('records the user prompt, assistant reply, tool calls and usage', async () => {
    const log = new SessionLog({ inMemory: true });
    await log.initialize();
    const provider: AgentToolProvider = {
      listTools: () => [{ name: 'read_file', description: 'read', inputSchema: { type: 'object' } }],
      callTool: async () => ({ ok: true }),
    };
    const loop = new AgentLoop(scriptedExecutor([
      response('let me look', [{ id: 'c1', type: 'function', function: { name: 'read_file', arguments: '{"path":"a.ts"}' } }]),
      response('done'),
    ]), { model: 'test', tools: provider, sessionLog: log });

    const result = await loop.run('inspect the file');
    expect(result.stopReason).toBe('completed');

    // The loop auto-generates a session id; find the single session it wrote.
    const sessions = await log.listSessions();
    expect(sessions).toHaveLength(1);
    const all = await log.events(sessions[0].sessionId, { limit: 100 });
    const types = all.map((e) => e.type);
    expect(types).toContain('message:user');
    expect(types).toContain('message:assistant');
    expect(types).toContain('tool:call');
    expect(types).toContain('usage');
    expect(types.filter((t) => t === 'message:assistant')).toHaveLength(2);
  });

  it('honours an explicit session id', async () => {
    const log = new SessionLog({ inMemory: true });
    await log.initialize();
    const loop = new AgentLoop(scriptedExecutor([response('hi')]), { model: 'test', sessionLog: log, sessionId: 'fixed' });
    await loop.run('hello');
    const events = await log.events('fixed');
    expect(events[0].type).toBe('message:user');
    expect(events[events.length - 1].type).toBe('usage');
  });
});
