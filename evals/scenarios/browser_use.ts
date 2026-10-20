import { HttpBrowserService } from '../../packages/orchestrator/src/browser.js';
import type { EvalScenario } from '../harness.js';

/**
 * Failure mode: the browser seam pretends to click/type (fabricated success) or
 * happily fetches internal hosts (SSRF) — both silently mislead the agent.
 */
export const browserUse: EvalScenario = {
  id: 'browser_use',
  subsystem: 'browser seam',
  failureMode: 'Fabricated interaction results or SSRF to private hosts',
  async run(ctx) {
    const html = `<!doctype html><html><head><title>Docs</title></head>
      <body><h1>Hello</h1><a href="/next">Next</a><a href="https://ext.example/x">Ext</a></body></html>`;
    const calls: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      calls.push(String(input));
      return new Response(html, { status: 200, headers: { 'content-type': 'text/html' } });
    }) as unknown as typeof fetch;

    const browser = new HttpBrowserService({ fetchImpl, blockPrivateHosts: true });
    const page = await browser.navigate('https://example.com/docs');
    ctx.equals('title extracted', page.title, 'Docs');
    ctx.check('body text extracted', page.text.includes('Hello'));
    ctx.check('links are resolved absolute', page.links.some((l) => l.href === 'https://example.com/next'));
    ctx.equals('status surfaced', page.status, 200);
    ctx.equals('one navigation = one fetch', calls.length, 1);

    // Interaction must fail closed, not fabricate success.
    const click = await browser.click('#go');
    ctx.check('click refuses (no DOM provider)', click.ok === false && !!click.error);
    const type = await browser.type('#q', 'hi');
    ctx.check('type refuses', type.ok === false && !!type.error);

    // SSRF guard.
    await ctx.refuses('loopback host blocked', () => browser.navigate('http://localhost:3100/admin'));
    await ctx.refuses('private IP blocked', () => browser.navigate('http://10.0.0.5/'));
    await ctx.refuses('non-http scheme blocked', () => browser.navigate('file:///etc/passwd'));
  },
};

export default browserUse;
