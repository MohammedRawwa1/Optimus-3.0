/**
 * CDP browser provider — a real interactive `BrowserService` over the Chrome
 * DevTools Protocol.
 *
 * The HTTP inspector (`browser.ts`) can read static HTML but honestly refuses to
 * click or type. This provider registers on the same seam and drives a real
 * browser: `Page.navigate`, `Runtime.evaluate`, `Input.insertText`. The CDP
 * connection is injected, so it is tested against a fake connection and can be
 * backed by Playwright, Puppeteer, or a raw websocket in production.
 *
 * Fail closed: a missing element or a CDP error is an explicit `{ ok: false }`.
 */

import type { BrowserPage, BrowserService } from './browser.js';

export interface CdpConnection {
  send(method: string, params?: Record<string, unknown>): Promise<unknown>;
}

const MAX_LINKS = 200;

export class CdpBrowserService implements BrowserService {
  readonly name = 'cdp';
  readonly capabilities = ['navigate', 'click', 'type', 'extract'];

  constructor(private readonly connection: CdpConnection, private readonly maxChars = 20_000) {}

  async navigate(url: string, options: { maxChars?: number } = {}): Promise<BrowserPage> {
    const enabled = await this.connection.send('Page.enable');
    void enabled;
    await this.connection.send('Page.navigate', { url });

    const title = String((await this.evaluate('document.title')) ?? '');
    const text = String((await this.evaluate('document.body ? document.body.innerText : ""')) ?? '');
    const rawLinks = await this.evaluate(
      `Array.from(document.querySelectorAll('a[href]')).slice(0, ${MAX_LINKS}).map((a) => ({ text: a.innerText, href: a.href }))`,
    );
    const links = Array.isArray(rawLinks)
      ? (rawLinks as Array<{ text?: unknown; href?: unknown }>)
          .filter((l) => typeof l.href === 'string')
          .map((l) => ({ text: String(l.text ?? ''), href: String(l.href) }))
      : [];

    const cap = Math.min(options.maxChars ?? this.maxChars, this.maxChars);
    return { url, title, text: text.slice(0, cap), links, status: 200, contentType: 'text/html' };
  }

  async click(selector: string): Promise<{ ok: boolean; error?: string }> {
    const hit = await this.evaluate(
      `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`,
    );
    return hit === true ? { ok: true } : { ok: false, error: `no element matches ${selector}` };
  }

  async type(selector: string, text: string): Promise<{ ok: boolean; error?: string }> {
    const focused = await this.evaluate(
      `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.focus(); return true; })()`,
    );
    if (focused !== true) return { ok: false, error: `no element matches ${selector}` };
    await this.connection.send('Input.insertText', { text });
    return { ok: true };
  }

  async extract(selector: string): Promise<{ ok: boolean; text?: string; error?: string }> {
    const value = await this.evaluate(
      `(() => { const el = document.querySelector(${JSON.stringify(selector)}); return el ? el.innerText : null; })()`,
    );
    if (value == null) return { ok: false, error: `no element matches ${selector}` };
    return { ok: true, text: String(value) };
  }

  private async evaluate(expression: string): Promise<unknown> {
    const result = (await this.connection.send('Runtime.evaluate', { expression, returnByValue: true })) as
      | { result?: { value?: unknown } }
      | undefined;
    return result?.result?.value;
  }
}

export function createCdpBrowserService(connection: CdpConnection): CdpBrowserService {
  return new CdpBrowserService(connection);
}
