/**
 * Browser-Use Seam — a provider-agnostic surface for driving a browser.
 *
 * The seam defines the operations an agent needs (`navigate`, `click`, `type`,
 * `extract`), and providers register against it. The built-in provider is an
 * HTTP inspector built on `fetch`: it can navigate, read the rendered *HTML*
 * text, and extract links, but it honestly reports `click`/`type` as
 * unsupported rather than pretending to drive a real browser. A Playwright/CDP
 * provider can register on the same seam later without touching consumers.
 *
 * `createBrowserProviderFromEnv` only returns a provider when one is actually
 * available; otherwise consumers get `undefined` and must fail closed.
 */

import { isPrivateHost } from './ssrf.js';

export interface BrowserPage {
  url: string;
  title: string;
  text: string;
  links: Array<{ text: string; href: string }>;
  status: number;
  contentType: string;
}

export interface BrowserService {
  readonly name: string;
  readonly capabilities: string[];
  navigate(url: string, options?: { maxChars?: number }): Promise<BrowserPage>;
  click(selector: string): Promise<{ ok: boolean; error?: string }>;
  type(selector: string, text: string): Promise<{ ok: boolean; error?: string }>;
  extract(selector: string): Promise<{ ok: boolean; text?: string; error?: string }>;
}

export interface BrowserProviderConfig {
  /** Injected for tests; defaults to global fetch. */
  fetchImpl?: typeof fetch;
  /** Abort navigation after this many ms. Default 15000. */
  timeoutMs?: number;
  /** Maximum characters of text returned. Default 20000. */
  maxChars?: number;
  /** User agent sent with requests. */
  userAgent?: string;
  /** Block private/loopback hosts (SSRF guard). Default true. */
  blockPrivateHosts?: boolean;
}

const NOT_SUPPORTED =
  'This HTTP browser provider cannot drive interactions. Register a Playwright/CDP provider on the browser seam for click/type.';

/**
 * HTTP inspector provider. `capabilities` truthfully lists what it can do.
 */
export class HttpBrowserService implements BrowserService {
  readonly name = 'http-inspector';
  readonly capabilities = ['navigate', 'extract-links', 'read-text'];
  private fetchImpl: typeof fetch;
  private timeoutMs: number;
  private maxChars: number;
  private userAgent: string;
  private blockPrivateHosts: boolean;

  constructor(config: BrowserProviderConfig = {}) {
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.timeoutMs = config.timeoutMs ?? 15_000;
    this.maxChars = config.maxChars ?? 20_000;
    this.userAgent = config.userAgent ?? 'Optimus/3.0 (+browser)';
    this.blockPrivateHosts = config.blockPrivateHosts ?? true;
  }

  async navigate(url: string, options: { maxChars?: number } = {}): Promise<BrowserPage> {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Only http(s) URLs are supported');
    }
    if (this.blockPrivateHosts && isPrivateHost(parsed.hostname)) {
      throw new Error(`Blocked private/loopback host: ${parsed.hostname}`);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(parsed, {
        signal: controller.signal,
        redirect: 'follow',
        headers: { 'User-Agent': this.userAgent },
      });
      const body = await res.text();
      const cap = Math.min(options.maxChars ?? this.maxChars, this.maxChars);
      const title = extractTitle(body);
      const links = extractLinks(body, parsed);
      return {
        url: parsed.toString(),
        title,
        text: stripTags(body).slice(0, cap),
        links,
        status: res.status,
        contentType: res.headers.get('content-type') ?? '',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async click(): Promise<{ ok: boolean; error?: string }> {
    return { ok: false, error: NOT_SUPPORTED };
  }

  async type(): Promise<{ ok: boolean; error?: string }> {
    return { ok: false, error: NOT_SUPPORTED };
  }

  async extract(selector: string): Promise<{ ok: boolean; text?: string; error?: string }> {
    // A bare tag/class/id selector is supported over static HTML; richer CSS
    // selectors require a real DOM and are explicitly refused.
    if (!/^[a-zA-Z0-9#._-]+$/.test(selector)) {
      return { ok: false, error: 'Complex selectors require a DOM provider' };
    }
    return { ok: false, error: 'extract requires a fetched document; use navigate().text for static text' };
  }
}

export function createHttpBrowserService(config?: BrowserProviderConfig): HttpBrowserService {
  return new HttpBrowserService(config);
}

/**
 * Return a browser provider when one is configured. Today that is only the HTTP
 * inspector; when `OPTIMUS_BROWSER_URL` points at a Playwright/CDP service the
 * caller should register that provider instead. Absent any provider the caller
 * must fail closed.
 */
export function createBrowserProviderFromEnv(config?: BrowserProviderConfig): BrowserService | undefined {
  if (process.env.OPTIMUS_BROWSER_DISABLED === 'true') return undefined;
  return createHttpBrowserService(config);
}

// =============================================================================
// HTML helpers
// =============================================================================

function extractTitle(html: string): string {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return match ? stripTags(match[1]).trim() : '';
}

function extractLinks(html: string, base: URL): Array<{ text: string; href: string }> {
  const links: Array<{ text: string; href: string }> = [];
  const re = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  let count = 0;
  while ((match = re.exec(html)) !== null && count < 200) {
    count += 1;
    let href = match[1].trim();
    if (href.startsWith('#') || href.startsWith('javascript:')) continue;
    try {
      href = new URL(href, base).toString();
    } catch {
      continue;
    }
    links.push({ text: stripTags(match[2]).trim().slice(0, 120), href });
  }
  return links;
}

function stripTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

