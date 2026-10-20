/**
 * Invariant suite (T1 — invariant codification).
 *
 * These tests do not exercise features; they pin the properties the platform
 * must never violate, regardless of which provider or backend is wired up. If
 * one of these breaks, the failure is architectural, not cosmetic:
 *
 *  1. Prompt stability — the system prompt is byte-stable across turns so it
 *     stays cacheable, and only changes when its inputs change.
 *  2. Fail closed     — approval / sandbox / webhook / credential-pool / LSP /
 *     gateway all refuse rather than silently degrade to allow.
 *  3. Bounded context — nothing unbounded reaches the prompt; over-budget
 *     content is dropped by priority, never truncated with fabricated text.
 *  4. Narrow waist    — the orchestrator depends on seams, not on concrete
 *     provider SDKs.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

import { ContextBudget, TokenMeter, estimateTextTokens } from './context-budget.js';
import { ApprovalGate } from './approval-gate.js';
import { planConfinement } from './sandbox-confinement.js';
import { CredentialPool } from './credential-pool.js';
import { verifyWebhook, signWebhook, ReplayGuard } from './webhook-verify.js';
import { LspClient, type LspTransport } from './lsp.js';
import { GatewayRegistry, createTelegramAdapter } from './gateways.js';

// =============================================================================
// 1. Prompt stability
// =============================================================================

describe('invariant: byte-stable system prompt', () => {
  it('produces the same fingerprint for identical inputs across turns', () => {
    const budget = new ContextBudget();
    budget.pin('Identity', 'You are Optimus.');
    budget.add({ id: 'file:a', title: 'a.ts', content: 'const a = 1;', priority: 5 });

    const first = budget.assemble();
    const second = budget.assemble();

    expect(second.text).toBe(first.text);
    expect(second.fingerprint).toBe(first.fingerprint);
    expect(budget.fingerprint).toBe(first.fingerprint);
  });

  it('reports stability only after a first assembly, then across no-op turns', () => {
    const budget = new ContextBudget();
    budget.pin('Runtime', 'os=linux');
    expect(budget.isStable()).toBe(false); // never assembled yet
    budget.assemble();
    expect(budget.isStable()).toBe(true); // unchanged ⇒ cache-safe
  });

  it('changes the fingerprint exactly when content changes', () => {
    const budget = new ContextBudget();
    budget.pin('Identity', 'You are Optimus.');
    const before = budget.assemble().fingerprint;

    budget.add({ id: 'file:a', title: 'a.ts', content: 'new content', priority: 1 });
    const after = budget.assemble().fingerprint;

    expect(after).not.toBe(before);
  });

  it('is order-independent for equal-priority references', () => {
    const a = new ContextBudget();
    a.add({ id: 'x', title: 'x', content: 'one', priority: 1 });
    a.add({ id: 'y', title: 'y', content: 'two', priority: 1 });

    const b = new ContextBudget();
    b.add({ id: 'y', title: 'y', content: 'two', priority: 1 });
    b.add({ id: 'x', title: 'x', content: 'one', priority: 1 });

    expect(a.assemble().fingerprint).toBe(b.assemble().fingerprint);
  });
});

// =============================================================================
// 2. Fail closed
// =============================================================================

describe('invariant: fail closed', () => {
  it('approval "ask" with no sink denies (never a silent allow)', async () => {
    const gate = new ApprovalGate({ rules: [{ tool: 'shell_exec', decision: 'ask' }] });
    const res = await gate.evaluate(gate.createRequest('shell_exec', {}));
    expect(res.decision).toBe('deny');
  });

  it('approval denies when the sink throws', async () => {
    const gate = new ApprovalGate({
      rules: [{ tool: 'shell_exec', decision: 'ask' }],
      sink: () => { throw new Error('approver offline'); },
    });
    const res = await gate.evaluate(gate.createRequest('shell_exec', {}));
    expect(res.decision).toBe('deny');
  });

  it('sandbox planning refuses when confinement is required and no backend exists', () => {
    const plan = planConfinement('ls', [], { required: true, workspaceRoot: '/w' }, {
      platform: 'linux',
      isAvailable: () => false,
    });
    expect(plan.allowed).toBe(false);
    // When confinement is optional it may run unconfined, but must say so.
    const optional = planConfinement('ls', [], { workspaceRoot: '/w' }, {
      platform: 'linux',
      isAvailable: () => false,
    });
    expect(optional.allowed).toBe(true);
    if (optional.allowed) expect(optional.confined).toBe(false);
  });

  it('webhook verification rejects missing secret, missing header, and tampering', () => {
    expect(verifyWebhook({ secret: undefined }, 'body', 'sha256=abc').ok).toBe(false);
    expect(verifyWebhook({ secret: 's' }, 'body', undefined).ok).toBe(false);

    const good = signWebhook('s', 'body');
    expect(verifyWebhook({ secret: 's' }, 'body', good).ok).toBe(true);
    expect(verifyWebhook({ secret: 's' }, 'tampered', good).ok).toBe(false);
  });

  it('webhook rejects a replayed signature', () => {
    const guard = new ReplayGuard();
    const sig = signWebhook('s', 'body');
    expect(guard.check(sig)).toBe(true);
    expect(guard.check(sig)).toBe(false);
  });

  it('credential pool returns nothing when every key is cooling', () => {
    const now = 1_000_000;
    const pool = new CredentialPool({ failureThreshold: 1, cooldownMs: 60_000, now: () => now });
    pool.add({ id: 'a', provider: 'openai', apiKey: 'k1' });
    pool.report('a', { ok: false });
    expect(pool.acquire('openai')).toBeUndefined();
  });

  it('LSP request rejects instead of fabricating when the server never answers', async () => {
    const sent: unknown[] = [];
    const transport: LspTransport = {
      send: (m) => sent.push(m),
      onMessage: () => {},
      onError: () => {},
      close: () => {},
    };
    const client = new LspClient({ command: 'noop', requestTimeoutMs: 20 }, transport);
    await expect(client.start()).rejects.toThrow(/timed out/i);
    expect(sent.length).toBeGreaterThan(0);
  });

  it('gateway send fails for an unregistered id and for a missing destination', async () => {
    const registry = new GatewayRegistry();
    const unknown = await registry.send('telegram', { text: 'hi' });
    expect(unknown.ok).toBe(false);

    const telegram = createTelegramAdapter({ botToken: 't' }); // no chat id
    const noDest = await telegram.send({ text: 'hi' });
    expect(noDest.ok).toBe(false);
  });
});

// =============================================================================
// 3. Bounded context
// =============================================================================

describe('invariant: bounded context', () => {
  it('drops over-budget references by priority instead of truncating', () => {
    const budget = new ContextBudget({ maxTokens: 60 });
    budget.pin('Runtime', 'small');
    budget.add({ id: 'high', title: 'high', content: 'h'.repeat(40), priority: 10 });
    budget.add({ id: 'low', title: 'low', content: 'l'.repeat(40), priority: 1 });
    budget.add({ id: 'lowest', title: 'lowest', content: 'x'.repeat(400), priority: 0 });

    const asm = budget.assemble();
    // Everything is accounted for: included + dropped === all references.
    expect(asm.included.length + asm.dropped.length).toBe(3);
    // Something was dropped because the budget is smaller than the payload.
    expect(asm.dropped.length).toBeGreaterThan(0);
    // The highest-priority reference survives; the lowest does not.
    expect(asm.included).toContain('high');
    expect(asm.included).not.toContain('lowest');
    // Dropped content never leaks into the assembled text.
    expect(asm.text).not.toContain('xxxx');
  });

  it('keeps the assembled text bounded relative to the raw reference payload', () => {
    const budget = new ContextBudget({ maxTokens: 200 });
    budget.pin('Runtime', 'small');
    for (let i = 0; i < 20; i += 1) {
      budget.add({ id: `r${i}`, title: `r${i}`, content: 'word '.repeat(50), priority: i });
    }
    const asm = budget.assemble();
    const rawAll = 20 * estimateTextTokens('### r0\n' + 'word '.repeat(50));
    expect(asm.tokens).toBeLessThan(rawAll);
    expect(asm.dropped.length).toBeGreaterThan(0);
  });

  it('token meter flags an over-budget run and never reports negative remaining', () => {
    const meter = new TokenMeter(100);
    meter.record({ promptTokens: 80, completionTokens: 40 });
    const report = meter.report();
    expect(report.overBudget).toBe(true);
    expect(report.remaining).toBe(0);
    expect(meter.isOverBudget()).toBe(true);
  });
});

// =============================================================================
// 4. Narrow waist
// =============================================================================

describe('invariant: narrow waist (seams, not SDKs)', () => {
  const srcDir = fileURLToPath(new URL('.', import.meta.url));
  const pkgDir = join(srcDir, '..');

  const PROVIDER_SDK = /from ['"](openai|@anthropic-ai\/sdk|@google\/generative-ai|cohere-ai|@mistralai\/[^'"]+|@aws-sdk\/[^'"]+)['"]/;

  it('the orchestrator does not depend on concrete provider SDKs', () => {
    const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf-8')) as {
      dependencies?: Record<string, string>;
    };
    const banned = Object.keys(pkg.dependencies ?? {}).filter((d) => PROVIDER_SDK.test(`from '${d}'`));
    expect(banned).toEqual([]);
  });

  it('no source file imports a provider SDK directly', () => {
    const offenders: string[] = [];
    for (const file of readdirSync(srcDir)) {
      if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
      const text = readFileSync(join(srcDir, file), 'utf-8');
      if (PROVIDER_SDK.test(text)) offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });
});
