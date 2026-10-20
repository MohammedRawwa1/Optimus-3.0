import { describe, it, expect, vi } from 'vitest';
import { CredentialPool, createCredentialPoolFromEnv } from './credential-pool.js';
import { LspClient, encodeLspMessage, decodeLspMessages, type LspTransport } from './lsp.js';
import { detectSandboxBackends, resolveBackend, planConfinement } from './sandbox-confinement.js';
import { HttpBrowserService, createBrowserProviderFromEnv } from './browser.js';

// ---------------------------------------------------------------------------
// Credential pool
// ---------------------------------------------------------------------------

describe('CredentialPool', () => {
  it('rotates round-robin across ready credentials', () => {
    const pool = new CredentialPool();
    pool.add({ id: 'a', provider: 'openai', apiKey: 'k1' });
    pool.add({ id: 'b', provider: 'openai', apiKey: 'k2' });
    expect(pool.acquire('openai')?.id).toBe('a');
    expect(pool.acquire('openai')?.id).toBe('b');
    expect(pool.acquire('openai')?.id).toBe('a');
  });

  it('cools a credential after the failure threshold and picks the other', () => {
    let now = 1000;
    const pool = new CredentialPool({ failureThreshold: 2, cooldownMs: 500, now: () => now });
    pool.add({ id: 'a', provider: 'openai', apiKey: 'k1' });
    pool.add({ id: 'b', provider: 'openai', apiKey: 'k2' });

    pool.report('a', { ok: false });
    pool.report('a', { ok: false });
    expect(pool.providerStatus('openai').credentials.find((c) => c.id === 'a')?.state).toBe('cooling');
    expect(pool.acquire('openai')?.id).toBe('b');

    now += 600; // cooldown elapsed
    expect(pool.providerStatus('openai').credentials.find((c) => c.id === 'a')?.state).toBe('ready');
  });

  it('fails closed when every credential is cooling', () => {
    const pool = new CredentialPool({ failureThreshold: 1, cooldownMs: 60_000 });
    pool.add({ id: 'a', provider: 'anthropic', apiKey: 'k1' });
    pool.report('a', { ok: false });
    expect(pool.acquire('anthropic')).toBeUndefined();
  });

  it('honours a server Retry-After over the local backoff', () => {
    let now = 0;
    const pool = new CredentialPool({ failureThreshold: 5, now: () => now });
    pool.add({ id: 'a', provider: 'x', apiKey: 'k' });
    pool.report('a', { ok: false, retryAfterMs: 9000 });
    expect(pool.providerStatus('x').credentials[0].state).toBe('cooling');
    now = 8999;
    expect(pool.acquire('x')).toBeUndefined();
    now = 9001;
    expect(pool.acquire('x')?.id).toBe('a');
  });

  it('cools only a model when a model-specific failure is reported', () => {
    const pool = new CredentialPool({ cooldownMs: 10_000 });
    pool.add({ id: 'a', provider: 'openai', apiKey: 'k' });
    pool.report('a', { ok: false, model: 'gpt-4o' });
    expect(pool.acquire('openai', 'gpt-4o')).toBeUndefined();
    expect(pool.acquire('openai', 'gpt-4o-mini')?.id).toBe('a');
  });

  it('seeds from environment variables', () => {
    process.env.OPTIMUS_OPENAI_API_KEYS = 'k1, k2 ,k3';
    const pool = createCredentialPoolFromEnv(['openai']);
    expect(pool.providerStatus('openai').total).toBe(3);
    delete process.env.OPTIMUS_OPENAI_API_KEYS;
  });
});

// ---------------------------------------------------------------------------
// LSP framing + client
// ---------------------------------------------------------------------------

describe('LSP framing', () => {
  it('round-trips framed messages', () => {
    const msg = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { a: 'x' } };
    const encoded = encodeLspMessage(msg);
    expect(encoded.startsWith('Content-Length: ')).toBe(true);
    const { messages, rest } = decodeLspMessages(encoded);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ id: 1, method: 'initialize' });
    expect(rest).toBe('');
  });

  it('decodes multiple messages and keeps partial bytes', () => {
    const buffer = encodeLspMessage({ id: 1, result: 'a' }) + encodeLspMessage({ id: 2, result: 'b' }) + 'Content-Length: 10\r\n\r\n{"id"';
    const { messages, rest } = decodeLspMessages(buffer);
    expect(messages.map((m) => m.id)).toEqual([1, 2]);
    expect(rest.startsWith('Content-Length: 10')).toBe(true);
  });
});

class FakeTransport implements LspTransport {
  sent: Array<Record<string, unknown>> = [];
  private messageHandlers: Array<(m: any) => void> = [];
  private errorHandlers: Array<(e: Error) => void> = [];

  send(message: unknown): void {
    const m = message as Record<string, unknown>;
    this.sent.push(m);
    if (m.id !== undefined) {
      let result: unknown = null;
      const method = String(m.method);
      if (method === 'initialize') result = { capabilities: {} };
      else if (method.includes('definition')) result = [{ uri: 'file:///a.ts', range: { start: { line: 1, character: 2 }, end: { line: 1, character: 5 } } }];
      else if (method.includes('references')) result = [];
      else if (method.includes('hover')) result = { contents: 'the docs' };
      queueMicrotask(() => this.emit({ id: m.id as number, result }));
    }
  }
  onMessage(handler: (m: any) => void): void { this.messageHandlers.push(handler); }
  onError(handler: (e: Error) => void): void { this.errorHandlers.push(handler); }
  close(): void {}
  emit(message: unknown): void { for (const h of this.messageHandlers) h(message); }
  fail(error: Error): void { for (const h of this.errorHandlers) h(error); }
}

describe('LspClient', () => {
  it('handshakes, opens a document, and resolves definitions', async () => {
    const transport = new FakeTransport();
    const client = new LspClient({ command: 'noop', rootPath: '/tmp' }, transport);

    const locations = await client.definition('file:///a.ts', 1, 2);
    expect(transport.sent.some((m) => m.method === 'initialize')).toBe(true);
    expect(transport.sent.some((m) => m.method === 'textDocument/didOpen')).toBe(true);
    expect(locations).toEqual([{ uri: 'file:///a.ts', range: { start: { line: 1, character: 2 }, end: { line: 1, character: 5 } } }]);
  });

  it('returns hover text and empty references', async () => {
    const client = new LspClient({ command: 'noop' }, new FakeTransport());
    expect(await client.hover('file:///a.ts', 0, 0)).toBe('the docs');
    expect(await client.references('file:///a.ts', 0, 0)).toEqual([]);
  });

  it('rejects pending requests when the transport errors (fail closed)', async () => {
    const transport = new FakeTransport();
    const client = new LspClient({ command: 'noop', requestTimeoutMs: 50 }, transport);
    const pending = client.definition('file:///a.ts', 0, 0);
    transport.fail(new Error('server died'));
    await expect(pending).rejects.toThrow('server died');
  });
});

// ---------------------------------------------------------------------------
// Sandbox confinement
// ---------------------------------------------------------------------------

describe('sandbox confinement', () => {
  const deps = { platform: 'linux' as NodeJS.Platform, isAvailable: (b: string) => b === 'bwrap' };

  it('detects backends for the platform', () => {
    expect(detectSandboxBackends(deps)).toEqual(['bwrap']);
    expect(resolveBackend({}, deps)).toBe('bwrap');
  });

  it('wraps a command with bwrap and no network by default', () => {
    const plan = planConfinement('node', ['script.js'], { workspaceRoot: '/work' }, deps);
    expect(plan.allowed).toBe(true);
    if (plan.allowed) {
      expect(plan.backend).toBe('bwrap');
      expect(plan.confined).toBe(true);
      expect(plan.argv).toContain('--unshare-net');
      expect(plan.argv.slice(-3)).toEqual(['--', 'node', 'script.js']);
    }
  });

  it('refuses when confinement is required but no backend exists', () => {
    const none = { platform: 'linux' as NodeJS.Platform, isAvailable: () => false };
    const plan = planConfinement('node', [], { required: true }, none);
    expect(plan.allowed).toBe(false);
    if (!plan.allowed) expect(plan.reason).toMatch(/No sandbox backend/);
  });

  it('runs unconfined with an explicit reason when confinement is optional', () => {
    const none = { platform: 'linux' as NodeJS.Platform, isAvailable: () => false };
    const plan = planConfinement('echo', ['hi'], {}, none);
    expect(plan.allowed).toBe(true);
    if (plan.allowed) {
      expect(plan.confined).toBe(false);
      expect(plan.reason).toMatch(/unconfined/);
      expect(plan.argv).toEqual(['echo', 'hi']);
    }
  });
});

// ---------------------------------------------------------------------------
// Browser seam
// ---------------------------------------------------------------------------

const SAMPLE_HTML = `<html><head><title>Test Page</title></head><body>
<h1>Hello</h1><a href="/about">About</a><script>evil()</script>
</body></html>`;

function fakeFetch(body: string, contentType = 'text/html') {
  return vi.fn(async () => new Response(body, { status: 200, headers: { 'content-type': contentType } }));
}

describe('browser seam', () => {
  it('navigates and extracts title, text and resolved links', async () => {
    const browser = new HttpBrowserService({ fetchImpl: fakeFetch(SAMPLE_HTML) as unknown as typeof fetch });
    const page = await browser.navigate('https://example.com/docs');
    expect(page.title).toBe('Test Page');
    expect(page.text).toContain('Hello');
    expect(page.text).not.toContain('evil()');
    expect(page.links).toEqual([{ text: 'About', href: 'https://example.com/about' }]);
  });

  it('fails closed on interactions it cannot perform', async () => {
    const browser = new HttpBrowserService({ fetchImpl: fakeFetch(SAMPLE_HTML) as unknown as typeof fetch });
    expect((await browser.click('#btn')).ok).toBe(false);
    expect((await browser.type('#in', 'hi')).ok).toBe(false);
  });

  it('blocks private/loopback hosts', async () => {
    const browser = new HttpBrowserService({ fetchImpl: fakeFetch('') as unknown as typeof fetch });
    await expect(browser.navigate('http://localhost:3100/admin')).rejects.toThrow(/private\/loopback/);
  });

  it('returns a provider unless disabled', () => {
    expect(createBrowserProviderFromEnv()).toBeDefined();
    process.env.OPTIMUS_BROWSER_DISABLED = 'true';
    expect(createBrowserProviderFromEnv()).toBeUndefined();
    delete process.env.OPTIMUS_BROWSER_DISABLED;
  });
});
