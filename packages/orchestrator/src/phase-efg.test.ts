import { describe, it, expect, vi, afterEach } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { signWebhook, verifyWebhook, ReplayGuard } from './webhook-verify.js';
import { createTelegramAdapter, createDiscordAdapter, GatewayRegistry } from './gateways.js';
import { DurableAgentStore } from './durable-agents.js';
import { ImprovementLoop, SkillCurator } from './self-improvement.js';
import { createApprovalGate } from './approval-gate.js';
import { bitsPerParam, estimateVramGb, rankModels, bestFit } from './hardware-fit.js';
import { LocalModelServer } from './local-serving.js';

const tempDirs: string[] = [];
async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'optimus-efg-'));
  tempDirs.push(dir);
  return dir;
}
afterEach(async () => {
  while (tempDirs.length) await rm(tempDirs.pop()!, { recursive: true, force: true }).catch(() => undefined);
  delete process.env.OPTIMUS_TELEGRAM_BOT_TOKEN;
});

// ---------------------------------------------------------------------------
// Verified webhooks
// ---------------------------------------------------------------------------

describe('webhook verification', () => {
  it('accepts a valid GitHub-style signature and rejects a tampered body', () => {
    const secret = 's3cret';
    const body = '{"action":"push"}';
    const sig = signWebhook(secret, body);
    expect(verifyWebhook({ secret }, body, sig).ok).toBe(true);
    expect(verifyWebhook({ secret }, body + ' ', sig).ok).toBe(false);
  });

  it('fails closed without a secret or signature', () => {
    expect(verifyWebhook({ secret: undefined }, '{}', 'sha256=abc').ok).toBe(false);
    expect(verifyWebhook({ secret: 'k' }, '{}', undefined).ok).toBe(false);
  });

  it('verifies Stripe-style timestamped signatures and enforces the window', () => {
    const secret = 'whsec';
    const body = '{"event":"x"}';
    const now = Date.now();
    const sig = signWebhook(secret, body, { timestamped: true, timestamp: Math.floor(now / 1000) });
    expect(verifyWebhook({ secret, toleranceMs: 60_000 }, body, sig, now).ok).toBe(true);
    // 10 minutes later the same delivery is stale.
    expect(verifyWebhook({ secret, toleranceMs: 60_000 }, body, sig, now + 600_000).ok).toBe(false);
  });

  it('replay guard rejects a repeat within the window', () => {
    let now = 0;
    const guard = new ReplayGuard(1000, () => now);
    expect(guard.check('delivery-1')).toBe(true);
    expect(guard.check('delivery-1')).toBe(false);
    now = 2000;
    expect(guard.check('delivery-1')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Gateways
// ---------------------------------------------------------------------------

describe('gateway adapters', () => {
  it('sends a Telegram message and reports non-2xx as failure', async () => {
    const fetchOk = vi.fn(async () => new Response('{}', { status: 200 }));
    const adapter = createTelegramAdapter({ botToken: 'tok', chatId: '42' }, fetchOk as unknown as typeof fetch);
    expect(await adapter.send({ text: 'hi' })).toMatchObject({ ok: true, adapter: 'telegram' });

    const fetchFail = vi.fn(async () => new Response('nope', { status: 500 }));
    const bad = createTelegramAdapter({ botToken: 'tok', chatId: '42' }, fetchFail as unknown as typeof fetch);
    expect((await bad.send({ text: 'hi' })).ok).toBe(false);
  });

  it('fails closed when a destination is missing', async () => {
    const adapter = createTelegramAdapter({ botToken: 'tok' }, vi.fn() as unknown as typeof fetch);
    expect((await adapter.send({ text: 'hi' })).ok).toBe(false);
  });

  it('registry routes and broadcasts; unknown gateway fails closed', async () => {
    const registry = new GatewayRegistry();
    const okFetch = vi.fn(async () => new Response('ok', { status: 200 }));
    registry.register(createDiscordAdapter({ webhookUrl: 'https://x' }, okFetch as unknown as typeof fetch));

    expect((await registry.send('discord', { text: 'a' })).ok).toBe(true);
    expect((await registry.send('slack', { text: 'a' })).ok).toBe(false);
    expect((await registry.broadcast({ text: 'b' })).every((r) => r.ok)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Durable runs
// ---------------------------------------------------------------------------

describe('DurableAgentStore', () => {
  it('persists runs across a store restart and reports interrupted work', async () => {
    const dir = await tempDir();
    const store = new DurableAgentStore({ dir, flushDebounceMs: 1 });
    await store.initialize();
    const run = store.create('long research task');
    store.update(run.id, { status: 'running', step: 3 });
    await store.flush();

    const reopened = new DurableAgentStore({ dir });
    await reopened.initialize();
    const loaded = reopened.get(run.id);
    expect(loaded?.status).toBe('running');
    expect(loaded?.step).toBe(3);
    expect(reopened.interrupted().map((r) => r.id)).toEqual([run.id]);
  });

  it('completes a run so it is no longer interrupted', async () => {
    const store = new DurableAgentStore({ dir: await tempDir(), flushDebounceMs: 1 });
    await store.initialize();
    const run = store.create('task');
    store.update(run.id, { status: 'completed', output: 'done' });
    expect(store.interrupted()).toHaveLength(0);
    expect(store.list('completed')).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Self-improvement
// ---------------------------------------------------------------------------

describe('ImprovementLoop', () => {
  const proposal = { id: 'p1', kind: 'prompt' as const, title: 'tighten prompt', rationale: 'low score', payload: {}, createdAt: new Date().toISOString() };

  it('skips when the evaluation already passes', async () => {
    const loop = new ImprovementLoop({ approval: createApprovalGate(), applier: { apply: async () => ({ ok: true }) } });
    const record = await loop.run({ target: 'run-1', score: 0.95, passed: true }, () => proposal);
    expect(record).toBeNull();
  });

  it('applies a proposal when the approval gate allows it', async () => {
    const applier = { apply: vi.fn(async () => ({ ok: true })) };
    const approval = createApprovalGate({ rules: [{ tool: 'apply_improvement', decision: 'allow' }] });
    const loop = new ImprovementLoop({ approval, applier });
    const record = await loop.run({ target: 'run-2', score: 0.3, passed: false }, () => proposal);
    expect(record?.decision).toBe('applied');
    expect(applier.apply).toHaveBeenCalledOnce();
    expect(loop.appliedCount).toBe(1);
  });

  it('fails closed: an ask with no approver rejects the change', async () => {
    const applier = { apply: vi.fn(async () => ({ ok: true })) };
    const approval = createApprovalGate({ rules: [{ tool: 'apply_improvement', decision: 'ask' }] });
    const loop = new ImprovementLoop({ approval, applier });
    const record = await loop.run({ target: 'run-3', score: 0.2, passed: false }, () => proposal);
    expect(record?.decision).toBe('rejected');
    expect(applier.apply).not.toHaveBeenCalled();
  });
});

describe('SkillCurator', () => {
  it('prunes unreliable skills and keeps healthy ones', () => {
    const curator = new SkillCurator({ minAttempts: 5, minSuccessRate: 0.5 });
    const result = curator.review([
      { id: 'good', name: 'good', attempts: 10, successes: 9 },
      { id: 'bad', name: 'bad', attempts: 8, successes: 1 },
      { id: 'new', name: 'new', attempts: 1, successes: 0 },
    ]);
    expect(result.keep.sort()).toEqual(['good', 'new']);
    expect(result.prune).toEqual(['bad']);
    expect(result.reasons.bad).toMatch(/low success rate/);
  });

  it('prunes idle skills', () => {
    const now = Date.now();
    const curator = new SkillCurator({ maxIdleMs: 1000, now: () => now });
    const stale = new Date(now - 5000).toISOString();
    const result = curator.review([{ id: 'old', name: 'old', attempts: 10, successes: 10, lastUsedAt: stale }]);
    expect(result.prune).toEqual(['old']);
  });
});

// ---------------------------------------------------------------------------
// Hardware fit
// ---------------------------------------------------------------------------

describe('hardware fit', () => {
  it('maps quantization labels to bits', () => {
    expect(bitsPerParam('fp16')).toBe(16);
    expect(bitsPerParam('q4_k_m')).toBe(4);
    expect(bitsPerParam(undefined)).toBe(16);
  });

  it('estimates VRAM and prefers the largest model that fits', () => {
    const models = [
      { id: '7b-q4', paramsB: 7, quant: 'q4_k_m' },
      { id: '70b-q4', paramsB: 70, quant: 'q4_k_m' },
      { id: '7b-fp16', paramsB: 7, quant: 'fp16' },
    ];
    expect(estimateVramGb(models[0])).toBeLessThan(estimateVramGb(models[2]));

    const ranked = rankModels(models, { vramGb: 12, ramGb: 32 }, { reserveVramGb: 1 });
    // Both 7B models fit; the tie is broken toward the smaller footprint.
    expect(ranked[0].model.id).toBe('7b-q4');
    expect(ranked.find((r) => r.model.id === '70b-q4')?.fits).toBe(false);
    expect(bestFit(models, { vramGb: 12, ramGb: 32 }, { reserveVramGb: 1 })?.id).toBe('7b-q4');
  });

  it('can allow CPU offload explicitly', () => {
    const ranked = rankModels([{ id: 'big', paramsB: 70, quant: 'q4_k_m' }], { vramGb: 4, ramGb: 64 }, { allowCpuOffload: true });
    expect(ranked[0].fits).toBe(true);
    expect(ranked[0].reason).toMatch(/CPU offload/);
  });
});

// ---------------------------------------------------------------------------
// Local serving
// ---------------------------------------------------------------------------

describe('LocalModelServer', () => {
  it('fails closed when the runtime is not installed', () => {
    const server = new LocalModelServer({ id: 'sglang', command: 'sglang' }, { isAvailable: () => false });
    const result = server.start();
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/not installed/);
    expect(server.status().state).toBe('stopped');
  });

  it('starts, reports running, and stops with a fake spawner', () => {
    const child = { pid: 4242, on: vi.fn(), kill: vi.fn(() => true) };
    const spawnImpl = vi.fn(() => child as never);
    const server = new LocalModelServer({ id: 'llama', command: 'llama-server', port: 8080 }, { isAvailable: () => true, spawnImpl });

    const started = server.start();
    expect(started.ok).toBe(true);
    expect(spawnImpl).toHaveBeenCalledWith('llama-server', ['--port', '8080'], expect.anything());
    expect(server.status()).toMatchObject({ state: 'running', pid: 4242 });

    expect(server.stop().ok).toBe(true);
    expect(server.status().state).toBe('stopped');
  });
});
