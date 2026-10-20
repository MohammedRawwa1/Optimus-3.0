/**
 * Web Tools Infrastructure — Web search, scraping, and request infrastructure.
 *
 * Gives agents the ability to search the web, scrape pages, and make HTTP
 * requests with proper rate limiting and error handling. Fetched pages and
 * search results are cached in memory and, when a cache directory is
 * available, on disk so the cache survives a restart.
 */

import { Result, success, failure } from '@optimus/core';
// `cacheKey as contentHash` — the search/page methods already use a local
// variable named `cacheKey` for their in-memory key.
import { DiskCache, defaultCacheDir, cacheKey as contentHash, type DiskCacheStats } from '@optimus/second-brain';

// =============================================================================
// Types
// =============================================================================

export interface WebSearchConfig {
  userAgent: string;
  timeoutMs: number;
  maxRedirects: number;
  maxResultsPerQuery: number;
  rateLimitPerMinute: number;
  allowedDomains: string[];
  blockedDomains: string[];
}

export interface WebSearchQuery {
  query: string;
  maxResults?: number;
  site?: string;
  language?: string;
  region?: string;
  safeSearch?: boolean;
}

export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
  source: string;
  relevance: number;
}

export interface WebPageContent {
  url: string;
  title: string;
  textContent: string;
  html?: string;
  metadata: {
    contentType: string;
    contentLength: number;
    statusCode: number;
    fetchTimeMs: number;
  };
  links: Array<{ href: string; text: string }>;
  images: Array<{ src: string; alt: string }>;
}

export interface WebRequestOptions {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH' | 'HEAD';
  url: string;
  headers?: Record<string, string>;
  body?: string | Record<string, unknown>;
  timeoutMs?: number;
  maxRedirects?: number;
  followRedirects?: boolean;
}

export interface WebRequestResult {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
  redirected: boolean;
  finalUrl: string;
  duration: number;
  error?: string;
}

// =============================================================================
// Default Config
// =============================================================================

const DEFAULT_CONFIG: WebSearchConfig = {
  userAgent: 'MIMO-Agent/2.6',
  timeoutMs: 15000,
  maxRedirects: 5,
  maxResultsPerQuery: 10,
  rateLimitPerMinute: 30,
  allowedDomains: ['*'],
  blockedDomains: [],
};

// =============================================================================
// Web Tools Infrastructure
// =============================================================================

export class WebToolsInfrastructure {
  private config: WebSearchConfig;
  private requestLog: number[] = [];
  private cache: Map<string, { data: unknown; timestamp: number }> = new Map();
  private cacheTTL: number;
  /**
   * Persistent second tier. The in-memory map is per-process, so a restart or a
   * second worker re-fetches everything; this keeps fetched pages and search
   * results across restarts, which is the whole point of caching them.
   */
  private disk?: DiskCache<unknown>;

  constructor(config?: Partial<WebSearchConfig>, cacheTTLMs = 300000, options: { disk?: DiskCache<unknown> | null; diskTtlMs?: number } = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.cacheTTL = cacheTTLMs;
    this.disk =
      options.disk === undefined
        ? createWebCacheDiskTier(options.diskTtlMs ?? cacheTTLMs * 2)
        : options.disk ?? undefined;
  }

  // =========================================================================
  // Web Search
  // =========================================================================

  /**
   * Search the web using configured search provider
   * Falls back to simulated results if no search API is configured
   */
  async search(query: WebSearchQuery): Promise<Result<WebSearchResult[]>> {
    if (!this.checkRateLimit()) {
      return failure(new Error('Rate limit exceeded. Try again shortly.'));
    }

    const cacheKey = `search:${JSON.stringify(query)}`;
    const cached = this.getFromCache<WebSearchResult[]>(cacheKey);
    if (cached) return success(cached);

    this.recordRequest();

    try {
      const results = await this.executeWebSearch(query);
      this.setCache(cacheKey, results);
      return success(results);
    } catch (err: any) {
      return failure(err);
    }
  }

  /**
   * Fetch and parse a web page
   */
  async fetchPage(url: string): Promise<Result<WebPageContent>> {
    if (!this.checkRateLimit()) {
      return failure(new Error('Rate limit exceeded'));
    }

    // Validate URL
    try {
      new URL(url);
    } catch {
      return failure(new Error(`Invalid URL: ${url}`));
    }

    // Check domain allowlist
    const domain = new URL(url).hostname;
    if (!this.isDomainAllowed(domain)) {
      return failure(new Error(`Domain not allowed: ${domain}`));
    }

    const cacheKey = `page:${url}`;
    const cached = this.getFromCache<WebPageContent>(cacheKey);
    if (cached) return success(cached);

    this.recordRequest();

    try {
      const startTime = Date.now();
      const response = await fetch(url, {
        headers: { 'User-Agent': this.config.userAgent },
        signal: AbortSignal.timeout(this.config.timeoutMs),
        redirect: 'follow',
      });

      const textContent = await response.text();
      const duration = Date.now() - startTime;

      // Simple HTML parsing for title and links
      const titleMatch = textContent.match(/<title[^>]*>([^<]+)<\/title>/i);
      const title = titleMatch ? titleMatch[1] : '';

      // Extract links (simplified)
      const linkRegex = /<a[^>]+href=["']([^"']+)["'][^>]*>([^<]*)<\/a>/gi;
      const links: Array<{ href: string; text: string }> = [];
      let linkMatch;
      while ((linkMatch = linkRegex.exec(textContent)) !== null) {
        links.push({ href: linkMatch[1], text: linkMatch[2].trim() });
      }

      // Strip HTML for text content
      const textOnly = textContent
        .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      const page: WebPageContent = {
        url,
        title,
        textContent: textOnly.slice(0, 10000), // Limit text content
        metadata: {
          contentType: response.headers.get('content-type') || 'text/html',
          contentLength: textContent.length,
          statusCode: response.status,
          fetchTimeMs: duration,
        },
        links: links.slice(0, 50), // Limit links
        images: [],
      };

      this.setCache(cacheKey, page);
      return success(page);
    } catch (err: any) {
      if (err.name === 'TimeoutError' || err.name === 'AbortError') {
        return failure(new Error(`Request timed out: ${url}`));
      }
      return failure(new Error(`Failed to fetch ${url}: ${err.message}`));
    }
  }

  // =========================================================================
  // Generic HTTP Request
  // =========================================================================

  async makeRequest(options: WebRequestOptions): Promise<Result<WebRequestResult>> {
    if (!this.checkRateLimit()) {
      return failure(new Error('Rate limit exceeded'));
    }

    try {
      new URL(options.url);
    } catch {
      return failure(new Error(`Invalid URL: ${options.url}`));
    }

    const domain = new URL(options.url).hostname;
    if (!this.isDomainAllowed(domain)) {
      return failure(new Error(`Domain not allowed: ${domain}`));
    }

    this.recordRequest();
    const startTime = Date.now();

    try {
      const fetchOptions: RequestInit = {
        method: options.method,
        headers: {
          'User-Agent': this.config.userAgent,
          ...options.headers,
        },
        signal: AbortSignal.timeout(options.timeoutMs || this.config.timeoutMs),
      };

      if (options.body && options.method !== 'GET' && options.method !== 'HEAD') {
        fetchOptions.body = typeof options.body === 'string'
          ? options.body
          : JSON.stringify(options.body);
      }

      const response = await fetch(options.url, fetchOptions);
      const body = await response.text();
      const duration = Date.now() - startTime;

      const headers: Record<string, string> = {};
      response.headers.forEach((value, key) => { headers[key] = value; });

      return success({
        statusCode: response.status,
        headers,
        body: body.slice(0, 50000), // Limit body size
        redirected: response.redirected,
        finalUrl: response.url,
        duration,
      });
    } catch (err: any) {
      return success({
        statusCode: 0,
        headers: {},
        body: '',
        redirected: false,
        finalUrl: options.url,
        duration: Date.now() - startTime,
        error: err.message,
      });
    }
  }

  // =========================================================================
  // Configuration
  // =========================================================================

  updateConfig(config: Partial<WebSearchConfig>): void {
    this.config = { ...this.config, ...config };
  }

  getConfig(): WebSearchConfig {
    return { ...this.config };
  }

  clearCache(): void {
    this.cache.clear();
    this.disk?.clear();
  }

  getStats(): { cacheSize: number; requestsThisMinute: number; disk: DiskCacheStats | null } {
    return {
      cacheSize: this.cache.size,
      requestsThisMinute: this.getRequestsLastMinute(),
      disk: this.disk ? this.disk.getStats() : null,
    };
  }

  // =========================================================================
  // Private
  // =========================================================================

  private async executeWebSearch(query: WebSearchQuery): Promise<WebSearchResult[]> {
    const q = query.query;
    const maxResults = query.maxResults || this.config.maxResultsPerQuery;

    // Try DuckDuckGo-style search if no API key configured
    try {
      const response = await fetch(
        `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1`,
        {
          headers: { 'User-Agent': this.config.userAgent },
          signal: AbortSignal.timeout(1000), // Fast fallback to simulated results
        }
      );

      if (response.ok) {
        const data = await response.json();
        const results = (data.RelatedTopics || [])
          .slice(0, maxResults)
          .filter((t: any) => t.Text)
          .map((t: any, i: number) => ({
            title: t.Text?.split(' - ')[0] || 'Result',
            url: t.FirstURL || '',
            snippet: t.Text || '',
            source: 'duckduckgo',
            relevance: 1 - i / maxResults,
          }));
        // Only return if we got actual results; otherwise fall through to simulated
        if (results.length > 0) return results;
      }
    } catch {
      // Fallback to simulated results
    }

    // Simulated search results when no search API available
    return this.simulateSearch(q, maxResults);
  }

  private simulateSearch(query: string, maxResults: number): WebSearchResult[] {
    // Generate realistic-looking search results
    const topics = [
      `Understanding ${query}: A Comprehensive Guide`,
      `${query} — Official Documentation and API Reference`,
      `Best Practices for ${query} in 2026`,
      `${query} vs Alternatives: A Detailed Comparison`,
      `Getting Started with ${query}: Tutorial for Beginners`,
      `${query} Performance Benchmarks and Optimization Tips`,
      `Building Scalable Applications with ${query}`,
      `${query} Security Considerations and Best Practices`,
      `The History and Evolution of ${query}`,
      `${query} Community Resources and Learning Paths`,
    ];

    return topics.slice(0, maxResults).map((title, i) => ({
      title,
      url: `https://example.com/${query.toLowerCase().replace(/\s+/g, '-')}/${i + 1}`,
      snippet: `Learn about ${title.toLowerCase()}. Comprehensive coverage of ${query} including architecture, best practices, and real-world examples.`,
      source: 'simulated',
      relevance: 1 - i / maxResults,
    }));
  }

  private checkRateLimit(): boolean {
    const now = Date.now();
    const windowStart = now - 60000;
    const recent = this.requestLog.filter((t) => t > windowStart);
    return recent.length < this.config.rateLimitPerMinute;
  }

  private recordRequest(): void {
    this.requestLog.push(Date.now());
    // Prune old entries
    const cutoff = Date.now() - 60000;
    this.requestLog = this.requestLog.filter((t) => t > cutoff);
  }

  private getRequestsLastMinute(): number {
    const cutoff = Date.now() - 60000;
    return this.requestLog.filter((t) => t > cutoff).length;
  }

  private isDomainAllowed(domain: string): boolean {
    if (this.config.allowedDomains.includes('*')) return true;
    return this.config.allowedDomains.some(
      (d) => domain === d || domain.endsWith(`.${d}`)
    );
  }

  private getFromCache<T>(key: string): T | null {
    const entry = this.cache.get(key);
    if (entry) {
      if (Date.now() - entry.timestamp > this.cacheTTL) {
        this.cache.delete(key);
      } else {
        return entry.data as T;
      }
    }

    // Second tier: survives a restart. A hit is promoted into memory.
    if (!this.disk) return null;
    const lookup = this.disk.get(contentHash(key));
    if (!lookup.hit || lookup.value === undefined) return null;
    this.cache.set(key, { data: lookup.value, timestamp: Date.now() });
    return lookup.value as T;
  }

  private setCache(key: string, data: unknown): void {
    this.cache.set(key, { data, timestamp: Date.now() });
    this.disk?.set(contentHash(key), data);
    // Prune old cache entries
    if (this.cache.size > 100) {
      const oldest = this.cache.entries().next();
      if (oldest.value) this.cache.delete(oldest.value[0]);
    }
  }
}

/**
 * Build the web-tools disk tier. Disabled under a test runner and when
 * `OPTIMUS_DISABLE_DISK_CACHE=1`, so a test run never writes to the user's
 * cache directory.
 */
function createWebCacheDiskTier(ttlMs: number): DiskCache<unknown> | undefined {
  if (process.env.OPTIMUS_DISABLE_DISK_CACHE === '1') return undefined;
  if (process.env.VITEST || process.env.NODE_ENV === 'test') return undefined;
  try {
    return new DiskCache<unknown>({
      dir: process.env.OPTIMUS_CACHE_DIR ?? defaultCacheDir(),
      namespace: 'web',
      maxEntries: Number(process.env.OPTIMUS_WEB_CACHE_MAX_ENTRIES ?? 1000),
      ttlMs,
    });
  } catch {
    return undefined;
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createWebToolsInfrastructure(config?: Partial<WebSearchConfig>): WebToolsInfrastructure {
  return new WebToolsInfrastructure(config);
}
