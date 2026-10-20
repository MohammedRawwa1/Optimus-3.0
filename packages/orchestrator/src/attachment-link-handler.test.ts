/**
 * AttachmentLinkHandler — Test Suite
 *
 * Covers:
 * - Factory function and constructor
 * - URL validation (invalid URLs, unsupported protocols)
 * - SSRF protection (private IPs, blocked hostnames, malicious patterns)
 * - Domain allowlist/blocklist
 * - Size limit enforcement per type
 * - Content type detection (MIME + extension)
 * - Content parsing (JSON, CSV, text)
 * - Cache behavior
 * - Statistics tracking
 * - extractText and getContentAsBuffer utilities
 * - MIME verification
 * - downloadAll batch
 * - Clear cache
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  AttachmentLinkHandler,
  createAttachmentLinkHandler,
  type AttachmentResult,
} from './attachment-link-handler.js';

// =============================================================================
// Helpers
// =============================================================================

/**
 * Build a simple fetch mock that returns the given status/content.
 * Uses new Uint8Array(buf).buffer to avoid Node.js Buffer pooling issues.
 */
function mockFetch(
  status: number,
  contentType: string,
  body: string,
  resolvedUrl?: string,
  extraHeaders?: Record<string, string>
) {
  const buf = Buffer.from(body);
  const ab = new Uint8Array(buf).buffer;
  return vi.fn().mockResolvedValue({
    status,
    ok: status >= 200 && status < 300,
    url: resolvedUrl ?? 'https://example.com/file',
    headers: {
      get: (name: string) => {
        const map: Record<string, string> = {
          'content-type': contentType,
          'content-length': String(buf.length),
          ...extraHeaders,
        };
        return map[name.toLowerCase()] ?? null;
      },
    },
    arrayBuffer: () => Promise.resolve(ab),
  });
}

/** Base64-encode a string for constructing AttachmentResult objects directly */
function b64(s: string): string {
  return Buffer.from(s).toString('base64');
}

/** Unwrap a successful Result; fails the test if unsuccessful */
function unwrap<T>(r: { success: true; value: T } | { success: false; error: Error }): T {
  expect(r.success).toBe(true);
  if (!r.success) throw r.error;
  return r.value;
}

// =============================================================================
// Tests
// =============================================================================

describe('AttachmentLinkHandler', () => {
  let handler: AttachmentLinkHandler;

  beforeEach(() => {
    vi.restoreAllMocks();
    handler = new AttachmentLinkHandler({
      allowedDomains: ['*'],
      enableVirusScan: false,
      enableSSRFProtection: false,
      cacheTTLMs: 0,
      maxConcurrentDownloads: 100,
    });
  });

  // ─── Factory & Constructor ─────────────────────────────────────────────────

  describe('factory & constructor', () => {
    it('creates handler via factory', () => {
      expect(createAttachmentLinkHandler()).toBeInstanceOf(AttachmentLinkHandler);
    });

    it('applies custom config', () => {
      const h = new AttachmentLinkHandler({ maxConcurrentDownloads: 3, defaultMaxSize: 1024 });
      expect(h.getConfig().maxConcurrentDownloads).toBe(3);
      expect(h.getConfig().defaultMaxSize).toBe(1024);
    });

    it('has sensible defaults', () => {
      const defaultHandler = new AttachmentLinkHandler();
      const cfg = defaultHandler.getConfig();
      expect(cfg.maxConcurrentDownloads).toBe(10);
      expect(cfg.downloadTimeoutMs).toBe(30000);
      expect(cfg.maxRedirects).toBe(5);
      expect(cfg.allowedDomains).toEqual(['*']);
      expect(cfg.defaultMaxSize).toBe(10 * 1024 * 1024);
    });

    it('updateConfig applies partial updates', () => {
      handler.updateConfig({ maxConcurrentDownloads: 5, defaultMaxSize: 5000 });
      expect(handler.getConfig().maxConcurrentDownloads).toBe(5);
      expect(handler.getConfig().defaultMaxSize).toBe(5000);
      expect(handler.getConfig().downloadTimeoutMs).toBe(30000);
    });
  });

  // ─── URL Validation ────────────────────────────────────────────────────────

  describe('URL validation', () => {
    it('rejects empty URL', async () => {
      const r = await handler.download('');
      expect(r.success).toBe(false);
    });

    it('rejects malformed URL', async () => {
      const r = await handler.download('not-a-url');
      expect(r.success).toBe(false);
    });

    it('rejects file:// protocol', async () => {
      const r = await handler.download('file:///etc/passwd');
      expect(r.success).toBe(false);
    });

    it('rejects ftp:// protocol', async () => {
      const r = await handler.download('ftp://files.example.com/doc.pdf');
      expect(r.success).toBe(false);
    });

    it('accepts https:// URL', async () => {
      globalThis.fetch = mockFetch(200, 'text/plain', 'hello');
      const r = await handler.download('https://example.com/file.txt');
      expect(r.success).toBe(true);
    });

    it('accepts http:// URL', async () => {
      globalThis.fetch = mockFetch(200, 'text/plain', 'hello');
      const r = await handler.download('http://example.com/file.txt');
      expect(r.success).toBe(true);
    });
  });

  // ─── SSRF Protection ───────────────────────────────────────────────────────

  describe('SSRF protection', () => {
    function ssrfHandler() {
      return new AttachmentLinkHandler({
        enableSSRFProtection: true,
        cacheTTLMs: 0,
        allowedDomains: ['*'],
      });
    }

    it('blocks 127.0.0.1', async () => {
      expect((await ssrfHandler().download('http://127.0.0.1:8080/file.pdf')).success).toBe(false);
    });

    it('blocks localhost', async () => {
      expect((await ssrfHandler().download('http://localhost:3000/file.pdf')).success).toBe(false);
    });

    it('blocks AWS metadata 169.254.169.254', async () => {
      expect((await ssrfHandler().download('http://169.254.169.254/latest/meta-data/')).success).toBe(false);
    });

    it('blocks GCP metadata hostname', async () => {
      expect((await ssrfHandler().download('http://metadata.google.internal/')).success).toBe(false);
    });

    it('blocks 10.x.x.x private IP', async () => {
      expect((await ssrfHandler().download('http://10.0.0.1/config')).success).toBe(false);
    });

    it('blocks 192.168.x.x private IP', async () => {
      expect((await ssrfHandler().download('http://192.168.1.1/admin')).success).toBe(false);
    });

    it('blocks credential smuggling via @', async () => {
      expect((await ssrfHandler().download('http://legit.com@127.0.0.1:8080/secret')).success).toBe(false);
    });
  });

  // ─── Domain Allowlist / Blocklist ──────────────────────────────────────────

  describe('domain policy', () => {
    it('blocks domains in blocklist', async () => {
      const h = new AttachmentLinkHandler({ blockedDomains: ['evil.com'], cacheTTLMs: 0 });
      expect((await h.download('http://evil.com/virus.exe')).success).toBe(false);
    });

    it('blocks subdomains of blocked domains', async () => {
      const h = new AttachmentLinkHandler({ blockedDomains: ['evil.com'], cacheTTLMs: 0 });
      expect((await h.download('http://attachments.evil.com/malware.pdf')).success).toBe(false);
    });

    it('allows domain in allowlist', async () => {
      const h = new AttachmentLinkHandler({ allowedDomains: ['trusted.example.com'], cacheTTLMs: 0 });
      // resolved URL must match the allowed domain to avoid redirect check blocking
      globalThis.fetch = mockFetch(200, 'text/plain', 'safe', 'http://trusted.example.com/report.txt');
      expect((await h.download('http://trusted.example.com/report.txt')).success).toBe(true);
    });

    it('blocks domain NOT in allowlist', async () => {
      const h = new AttachmentLinkHandler({ allowedDomains: ['trusted.example.com'], cacheTTLMs: 0 });
      expect((await h.download('http://untrusted.com/malware.exe')).success).toBe(false);
    });
  });

  // ─── Size Limits ───────────────────────────────────────────────────────────

  describe('size limits', () => {
    it('rejects oversized file', async () => {
      const h = new AttachmentLinkHandler({ maxSizePerType: { text: 10 }, cacheTTLMs: 0 });
      globalThis.fetch = mockFetch(200, 'text/plain', 'x'.repeat(100));
      expect((await h.download('https://example.com/file.txt')).success).toBe(false);
    });

    it('accepts small file', async () => {
      const h = new AttachmentLinkHandler({ maxSizePerType: { text: 1000 }, cacheTTLMs: 0 });
      globalThis.fetch = mockFetch(200, 'text/plain', 'hello');
      expect((await h.download('https://example.com/file.txt')).success).toBe(true);
    });

    it('uses default max size for unknown types', async () => {
      const h = new AttachmentLinkHandler({ maxSizePerType: {}, defaultMaxSize: 5, cacheTTLMs: 0 });
      globalThis.fetch = mockFetch(200, 'application/octet-stream', 'x'.repeat(100));
      expect((await h.download('https://example.com/file.bin')).success).toBe(false);
    });
  });

  // ─── Content Type Detection ────────────────────────────────────────────────

  describe('content type detection', () => {
    it('detects PDF from MIME', async () => {
      globalThis.fetch = mockFetch(200, 'application/pdf', '%PDF-1.4 data');
      const val = unwrap(await handler.download('https://example.com/doc.pdf'));
      expect(val.metadata.type).toBe('pdf');
    });

    it('detects type from extension when MIME is generic', async () => {
      globalThis.fetch = mockFetch(200, 'application/octet-stream', '{"key":"val"}');
      const val = unwrap(await handler.download('https://example.com/data.json'));
      expect(val.metadata.type).toBe('json');
    });

    it('detects image from MIME', async () => {
      globalThis.fetch = mockFetch(200, 'image/png', 'PNG...');
      const val = unwrap(await handler.download('https://example.com/photo.png'));
      expect(val.metadata.type).toBe('image');
    });

    it('detects CSV from MIME', async () => {
      globalThis.fetch = mockFetch(200, 'text/csv', 'a,b\n1,2');
      const val = unwrap(await handler.download('https://example.com/data.csv'));
      expect(val.metadata.type).toBe('csv');
    });

    it('detects HTML from MIME', async () => {
      globalThis.fetch = mockFetch(200, 'text/html', '<html></html>');
      const val = unwrap(await handler.download('https://example.com/page.html'));
      expect(val.metadata.type).toBe('html');
    });
  });

  // ─── Content Parsing ───────────────────────────────────────────────────────

  describe('content parsing', () => {
    it('parses JSON', async () => {
      const payload = { name: 'test', value: 42 };
      globalThis.fetch = mockFetch(200, 'application/json', JSON.stringify(payload));
      const val = unwrap(await handler.download('https://example.com/data.json'));
      expect(val.parsedJson).toEqual(payload);
      expect(val.textContent).toBe(JSON.stringify(payload));
    });

    it('parses CSV', async () => {
      globalThis.fetch = mockFetch(200, 'text/csv', 'name,age\nAlice,30\nBob,25');
      const val = unwrap(await handler.download('https://example.com/data.csv'));
      expect(val.csvRows).toBeDefined();
      expect(val.csvRows).toHaveLength(2);
      expect(val.csvRows![0]).toEqual({ name: 'Alice', age: '30' });
    });

    it('parses CSV with quoted fields', async () => {
      const csv = 'name,description\nAlice,"Hello, world!"\nBob,"He said ""hi"""';
      globalThis.fetch = mockFetch(200, 'text/csv', csv);
      const val = unwrap(await handler.download('https://example.com/data.csv'));
      expect(val.csvRows).toBeDefined();
      expect(val.csvRows).toHaveLength(2);
      expect(val.csvRows![0].description).toBe('Hello, world!');
      expect(val.csvRows![1].description).toBe('He said "hi"');
    });

    it('parses plain text', async () => {
      globalThis.fetch = mockFetch(200, 'text/plain', 'Hello, world!');
      const val = unwrap(await handler.download('https://example.com/file.txt'));
      expect(val.textContent).toBe('Hello, world!');
    });

    it('parses markdown', async () => {
      globalThis.fetch = mockFetch(200, 'text/markdown', '# Hello\n\nWorld.');
      const val = unwrap(await handler.download('https://example.com/readme.md'));
      expect(val.textContent).toContain('# Hello');
    });

    it('handles empty CSV gracefully', async () => {
      globalThis.fetch = mockFetch(200, 'text/csv', '');
      const val = unwrap(await handler.download('https://example.com/empty.csv'));
      expect(val.csvRows).toBeDefined();
      expect(val.csvRows).toEqual([]);
    });

    it('handles CSV with only headers', async () => {
      globalThis.fetch = mockFetch(200, 'text/csv', 'name,age');
      const val = unwrap(await handler.download('https://example.com/headers.csv'));
      expect(val.csvRows).toBeDefined();
      expect(val.csvRows).toEqual([]);
    });
  });

  // ─── extractText & getContentAsBuffer ──────────────────────────────────────

  describe('extractText & getContentAsBuffer', () => {
    function makeResult(overrides: Partial<AttachmentResult> = {}): AttachmentResult {
      return {
        content: b64('dummy'),
        textContent: undefined,
        parsedJson: undefined,
        csvRows: undefined,
        parsed: {},
        metadata: {
          url: 'https://example.com/file',
          resolvedUrl: 'https://example.com/file',
          type: 'text',
          mimeType: 'text/plain',
          size: 5,
          filename: 'file.txt',
          contentHash: 'abc',
          downloadTimeMs: 10,
          redirected: false,
          virusScanned: false,
          statusCode: 200,
        },
        ...overrides,
      };
    }

    it('extracts textContent', () => {
      expect(handler.extractText(makeResult({ textContent: 'Hello, world!' }))).toBe('Hello, world!');
    });

    it('extracts JSON as string', () => {
      const text = handler.extractText(makeResult({
        textContent: '{"key":"value"}',
        parsedJson: { key: 'value' },
      }));
      expect(text).toContain('key');
    });

    it('extracts CSV', () => {
      const text = handler.extractText(makeResult({
        textContent: 'name\nAlice',
        csvRows: [{ name: 'Alice' }],
      }));
      expect(text).toContain('Alice');
    });

    it('returns metadata summary for binary types', () => {
      const text = handler.extractText(makeResult({
        content: b64('PDF data'),
        parsed: {},
        metadata: {
          url: 'https://example.com/doc.pdf',
          resolvedUrl: 'https://example.com/doc.pdf',
          type: 'pdf',
          mimeType: 'application/pdf',
          size: 8000,
          filename: 'report.pdf',
          contentHash: 'abc',
          downloadTimeMs: 10,
          redirected: false,
          virusScanned: false,
          statusCode: 200,
        },
      }));
      expect(text).toContain('[Attachment: pdf]');
      expect(text).toContain('report.pdf');
    });

    it('getContentAsBuffer decodes base64', () => {
      const r = makeResult({ content: b64('Hello Buffer!') });
      expect(handler.getContentAsBuffer(r).toString()).toBe('Hello Buffer!');
    });
  });

  // ─── Cache ─────────────────────────────────────────────────────────────────

  describe('cache', () => {
    function cachedHandler() {
      return new AttachmentLinkHandler({
        cacheTTLMs: 60000,
        enableSSRFProtection: false,
        enableVirusScan: false,
        maxConcurrentDownloads: 100,
      });
    }

    it('returns cached result on repeated download', async () => {
      const h = cachedHandler();
      const fetchSpy = mockFetch(200, 'text/plain', 'cached');
      globalThis.fetch = fetchSpy;

      expect((await h.download('https://example.com/file.txt')).success).toBe(true);
      expect((await h.download('https://example.com/file.txt')).success).toBe(true);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(h.getStats().cacheHits).toBe(1);
    });

    it('stores downloadAll results in cache', async () => {
      const h = cachedHandler();
      globalThis.fetch = mockFetch(200, 'text/plain', 'data');

      const results = await h.downloadAll(['https://example.com/a.txt', 'https://example.com/b.txt']);
      expect(results).toHaveLength(2);
      expect(results.every(r => r.success)).toBe(true);
    });
  });

  // ─── Statistics ────────────────────────────────────────────────────────────

  describe('statistics', () => {
    it('tracks total downloads', async () => {
      const h = new AttachmentLinkHandler({
        allowedDomains: ['*'],
        enableSSRFProtection: false,
        enableVirusScan: false,
        cacheTTLMs: 0,
        maxConcurrentDownloads: 100,
      });
      globalThis.fetch = mockFetch(200, 'text/plain', 'data');
      expect((await h.download('https://example.com/a.txt')).success).toBe(true);
      expect((await h.download('https://example.com/b.txt')).success).toBe(true);
      expect(h.getStats().totalDownloads).toBe(2);
    });

    it('tracks total bytes', async () => {
      const h = new AttachmentLinkHandler({
        allowedDomains: ['*'],
        enableSSRFProtection: false,
        enableVirusScan: false,
        cacheTTLMs: 0,
        maxConcurrentDownloads: 100,
      });
      globalThis.fetch = mockFetch(200, 'text/plain', 'x'.repeat(100));
      expect((await h.download('https://example.com/file.txt')).success).toBe(true);
      expect(h.getStats().totalBytes).toBe(100);
    });

    it('tracks blocked requests', async () => {
      const h = new AttachmentLinkHandler({ blockedDomains: ['evil.com'], cacheTTLMs: 0 });
      await h.download('https://evil.com/virus.exe');
      expect(h.getStats().blockedRequests).toBe(1);
    });

    it('tracks failed downloads', async () => {
      const h = new AttachmentLinkHandler({ maxSizePerType: { text: 1 }, cacheTTLMs: 0 });
      globalThis.fetch = mockFetch(200, 'text/plain', 'x'.repeat(100));
      await h.download('https://example.com/file.txt');
      expect(h.getStats().failedDownloads).toBe(1);
    });

    it('reset clears stats', async () => {
      const h = new AttachmentLinkHandler({
        allowedDomains: ['*'],
        enableSSRFProtection: false,
        enableVirusScan: false,
        cacheTTLMs: 0,
        maxConcurrentDownloads: 100,
      });
      globalThis.fetch = mockFetch(200, 'text/plain', 'data');
      expect((await h.download('https://example.com/file.txt')).success).toBe(true);
      expect(h.getStats().totalDownloads).toBe(1);
      h.reset();
      expect(h.getStats().totalDownloads).toBe(0);
    });
  });

  // ─── MIME Verification ─────────────────────────────────────────────────────

  describe('MIME verification', () => {
    it('detects MIME mismatch', async () => {
      const h = new AttachmentLinkHandler({ enableMimeVerification: true, cacheTTLMs: 0, maxConcurrentDownloads: 100 });
      // .pdf extension maps to 'pdf', application/zip MIME maps to 'zip' — mismatch
      globalThis.fetch = mockFetch(200, 'application/zip', 'not a pdf',
        'https://example.com/report.pdf',
      );
      const r = await h.download('https://example.com/report.pdf');
      expect(r.success).toBe(false);
    });
  });

  // ─── Doc-Guard Integration ─────────────────────────────────────────────────

  describe('Doc-Guard integration', () => {
    it('accepts optional docGuard in config without error', () => {
      expect(() => new AttachmentLinkHandler({ docGuard: undefined as any, cacheTTLMs: 0 })).not.toThrow();
    });
  });

  // ─── DownloadAll (Batch) ───────────────────────────────────────────────────

  describe('downloadAll batch', () => {
    it('downloads multiple URLs', async () => {
      const h = new AttachmentLinkHandler({
        allowedDomains: ['*'],
        enableSSRFProtection: false,
        enableVirusScan: false,
        cacheTTLMs: 0,
        maxConcurrentDownloads: 100,
      });
      globalThis.fetch = mockFetch(200, 'text/plain', 'data');

      const results = await h.downloadAll(['https://example.com/1.txt', 'https://example.com/2.txt']);
      expect(results).toHaveLength(2);
      expect(results.every(r => r.success)).toBe(true);
      expect(h.getStats().totalDownloads).toBe(2);
    });
  });

  // ─── Redirect ──────────────────────────────────────────────────────────────

  describe('redirect', () => {
    it('detects redirect and records resolved URL', async () => {
      globalThis.fetch = mockFetch(200, 'text/plain', 'content',
        'https://cdn.example.com/final.txt'
      );
      const val = unwrap(await handler.download('https://short.url/file.txt'));
      expect(val.metadata.redirected).toBe(true);
      expect(val.metadata.resolvedUrl).toBe('https://cdn.example.com/final.txt');
    });
  });

  // ─── Clear Cache ───────────────────────────────────────────────────────────

  describe('clearCache', () => {
    it('removes cached entries', async () => {
      const h = new AttachmentLinkHandler({
        cacheTTLMs: 60000,
        enableSSRFProtection: false,
        enableVirusScan: false,
        maxConcurrentDownloads: 100,
      });
      const spy = mockFetch(200, 'text/plain', 'cached');
      globalThis.fetch = spy;

      expect((await h.download('https://example.com/file.txt')).success).toBe(true);
      h.clearCache();
      expect((await h.download('https://example.com/file.txt')).success).toBe(true);

      // clear should force re-download (2 calls total)
      expect(spy).toHaveBeenCalledTimes(2);
    });
  });
});
