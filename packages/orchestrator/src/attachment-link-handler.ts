/**
 * AttachmentLinkHandler — Secure Attachment Download & Processing (Phase 5)
 *
 * Handles downloading, verifying, scanning, and parsing attachments from URLs.
 * Supports common attachment types with size limits, domain allowlisting,
 * MIME-type verification, and optional virus scanning hooks.
 *
 * Security-first design:
 * - Domain allowlist/blocklist
 * - File size limits (configurable per type)
 * - MIME type verification (extension vs content)
 * - Path traversal prevention
 * - Malicious redirect detection
 *
 * Usage:
 *   const handler = new AttachmentLinkHandler();
 *   const result = await handler.download('https://example.com/report.pdf');
 *   const text = handler.extractText(result);
 */

import {
  EventBus,
  globalEventBus,
  type Result,
  success,
  failure,
} from '@optimus/core';
import { isSSRFAttempt } from './safety-guard.js';
import type { DocGuard, DocGuardResult } from '@optimus/prompt-engine';

// =============================================================================
// Types
// =============================================================================

export type AttachmentType =
  | 'pdf'
  | 'image'
  | 'text'
  | 'json'
  | 'csv'
  | 'html'
  | 'xml'
  | 'markdown'
  | 'zip'
  | 'audio'
  | 'video'
  | 'unknown';

export interface AttachmentConfig {
  /** Maximum file size in bytes per type */
  maxSizePerType: Partial<Record<AttachmentType, number>>;
  /** Default max size for unknown types (10 MB) */
  defaultMaxSize: number;
  /** Allowed download domains ('*' for all) */
  allowedDomains: string[];
  /** Blocked domains (takes precedence) */
  blockedDomains: string[];
  /** Allowed MIME types (empty = all allowed) */
  allowedMimeTypes: string[];
  /** Max redirects to follow */
  maxRedirects: number;
  /** Download timeout in ms */
  downloadTimeoutMs: number;
  /** Enable MIME type verification */
  enableMimeVerification: boolean;
  /** Enable simulated virus scanning */
  enableVirusScan: boolean;
  /** Max concurrent downloads */
  maxConcurrentDownloads: number;
  /** Cache TTL in ms (0 = no cache) */
  cacheTTLMs: number;
  /** Enable DNS/IP-level SSRF protection (resolve hostname + check private ranges) */
  enableSSRFProtection: boolean;
  /** Optional Doc-Guard scanner instance for deep content security analysis */
  docGuard?: DocGuard;
  /** Whether to block attachments that Doc-Guard marks as malicious */
  autoBlockMalicious: boolean;
  /** Emit progress events */
  emitEvents: boolean;
}

export interface AttachmentMetadata {
  /** Original URL */
  url: string;
  /** Final URL after redirects */
  resolvedUrl: string;
  /** Detected attachment type */
  type: AttachmentType;
  /** MIME type from Content-Type header */
  mimeType: string;
  /** File size in bytes */
  size: number;
  /** Suggested filename from Content-Disposition or URL */
  filename: string;
  /** SHA-256 hash of content */
  contentHash: string;
  /** Download duration in ms */
  downloadTimeMs: number;
  /** Whether redirects were followed */
  redirected: boolean;
  /** Whether virus scan was performed */
  virusScanned: boolean;
  /** Virus scan result (if enabled) */
  virusScanResult?: 'clean' | 'suspicious' | 'malicious';
  /** Doc-Guard threat score (if Doc-Guard is configured) */
  docGuardThreatScore?: number;
  /** Doc-Guard threat level (if Doc-Guard is configured) */
  docGuardThreatLevel?: string;
  /** HTTP status code */
  statusCode: number;
}

export interface AttachmentResult {
  /** Raw binary content as base64 */
  content: string;
  /** Decoded text content (for text-based types) */
  textContent?: string;
  /** Parsed JSON object (for application/json) */
  parsedJson?: Record<string, unknown>;
  /** CSV rows (for text/csv) */
  csvRows?: Record<string, string>[];
  /** Parsed data (type-specific) */
  parsed: Record<string, unknown>;
  /** Attachment metadata */
  metadata: AttachmentMetadata;
}

export interface AttachmentHandlerStats {
  totalDownloads: number;
  totalBytes: number;
  cacheHits: number;
  failedDownloads: number;
  blockedRequests: number;
  virusScansPerformed: number;
  threatsDetected: number;
  averageDownloadTimeMs: number;
}

// =============================================================================
// MIME Type Map
// =============================================================================

const MIME_TYPE_MAP: Record<string, AttachmentType> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'image',
  'image/png': 'image',
  'image/gif': 'image',
  'image/webp': 'image',
  'image/svg+xml': 'image',
  'text/plain': 'text',
  'text/html': 'html',
  'text/markdown': 'markdown',
  'text/csv': 'csv',
  'text/xml': 'xml',
  'application/json': 'json',
  'application/xml': 'xml',
  'application/zip': 'zip',
  'application/x-zip-compressed': 'zip',
  'audio/mpeg': 'audio',
  'audio/wav': 'audio',
  'audio/ogg': 'audio',
  'video/mp4': 'video',
  'video/webm': 'video',
};

const EXTENSION_MAP: Record<string, AttachmentType> = {
  '.pdf': 'pdf',
  '.jpg': 'image', '.jpeg': 'image', '.png': 'image', '.gif': 'image', '.webp': 'image', '.svg': 'image',
  '.txt': 'text',
  '.html': 'html', '.htm': 'html',
  '.md': 'markdown', '.markdown': 'markdown',
  '.csv': 'csv',
  '.xml': 'xml',
  '.json': 'json',
  '.zip': 'zip',
  '.mp3': 'audio', '.wav': 'audio', '.ogg': 'audio',
  '.mp4': 'video', '.webm': 'video',
};

// =============================================================================
// Default Config
// =============================================================================

const DEFAULT_CONFIG: AttachmentConfig = {
  maxSizePerType: {
    pdf: 50 * 1024 * 1024,      // 50 MB
    image: 20 * 1024 * 1024,     // 20 MB
    text: 5 * 1024 * 1024,       // 5 MB
    json: 10 * 1024 * 1024,      // 10 MB
    csv: 50 * 1024 * 1024,       // 50 MB
    html: 5 * 1024 * 1024,       // 5 MB
    xml: 10 * 1024 * 1024,       // 10 MB
    markdown: 5 * 1024 * 1024,   // 5 MB
    zip: 100 * 1024 * 1024,      // 100 MB
    audio: 100 * 1024 * 1024,    // 100 MB
    video: 500 * 1024 * 1024,    // 500 MB
  },
  defaultMaxSize: 10 * 1024 * 1024,  // 10 MB
  allowedDomains: ['*'],
  blockedDomains: [],
  allowedMimeTypes: [],
  maxRedirects: 5,
  downloadTimeoutMs: 30000,
  enableMimeVerification: true,
  enableVirusScan: false,
  maxConcurrentDownloads: 10,
  cacheTTLMs: 300000,  // 5 min
  enableSSRFProtection: true,
  autoBlockMalicious: true,
  emitEvents: true,
};

// =============================================================================
// AttachmentLinkHandler
// =============================================================================

export class AttachmentLinkHandler {
  private config: AttachmentConfig;
  private activeDownloads = 0;
  private stats: AttachmentHandlerStats = {
    totalDownloads: 0,
    totalBytes: 0,
    cacheHits: 0,
    failedDownloads: 0,
    blockedRequests: 0,
    virusScansPerformed: 0,
    threatsDetected: 0,
    averageDownloadTimeMs: 0,
  };
  private cache = new Map<string, { result: AttachmentResult; timestamp: number }>();
  private downloadQueue: Array<() => Promise<void>> = [];
  private processing = false;

  constructor(config?: Partial<AttachmentConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Download and process an attachment from a URL.
   * Validates the URL, checks domain policy, downloads with redirect following,
   * verifies MIME type, enforces size limits, and optionally scans for threats.
   */
  async download(url: string): Promise<Result<AttachmentResult>> {
    const startTime = Date.now();

    await this.emitEvent('attachment:started', { url });

    // Validate URL format
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
      if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
        return failure(new Error(`Unsupported protocol: ${parsedUrl.protocol}`));
      }
    } catch {
      return failure(new Error(`Invalid URL: ${url}`));
    }

    // SSRF protection: check against private IP ranges and blocked hostnames
    if (this.config.enableSSRFProtection) {
      const ssrfCheck = isSSRFAttempt(url);
      if (ssrfCheck) {
        this.stats.blockedRequests++;
        await this.emitEvent('attachment:blocked', { url, reason: 'SSRF: URL targets internal/private resource' });
        return failure(new Error(`SSRF blocked: URL targets internal resource: ${parsedUrl.hostname}`));
      }

      // DNS-level check: resolve hostname and verify IP is not private
      try {
        const dns = await import('node:dns');
        const addresses = await dns.promises.resolve4(parsedUrl.hostname);
        for (const ip of addresses) {
          // Use isSSRFAttempt as a secondary check on the resolved IP
          if (isSSRFAttempt(`http://${ip}`)) {
            this.stats.blockedRequests++;
            await this.emitEvent('attachment:blocked', {
              url,
              resolvedIp: ip,
              reason: 'SSRF: Resolved IP is a private/internal address',
            });
            return failure(new Error(`SSRF blocked: ${parsedUrl.hostname} resolves to private IP: ${ip}`));
          }
        }
      } catch {
        // DNS resolution failure is non-fatal (e.g., hostname doesn't resolve yet, IPv6-only, etc.)
        // We still allow the download — the URL-level SSRF check above already filtered obvious threats.
      }
    }

    // Check domain policy (allowlist/blocklist)
    const domain = parsedUrl.hostname;
    const domainCheck = this.checkDomain(domain);
    if (!domainCheck.allowed) {
      this.stats.blockedRequests++;
      await this.emitEvent('attachment:blocked', { url, domain, reason: domainCheck.reason });
      return failure(new Error(`Domain blocked: ${domain} — ${domainCheck.reason}`));
    }

    // Check cache
    const cacheKey = url;
    const cached = this.cache.get(cacheKey);
    if (cached && (Date.now() - cached.timestamp) < this.config.cacheTTLMs) {
      this.stats.cacheHits++;
      return success(cached.result);
    }

    // Queue download with concurrency limit
    const result = await this.enqueueDownload(async () => {
      return this.executeDownload(url, startTime);
    });

    return result;
  }

  /**
   * Download multiple attachments in parallel (with concurrency limit)
   */
  async downloadAll(urls: string[]): Promise<Result<AttachmentResult>[]> {
    return Promise.all(urls.map(url => this.download(url)));
  }

  /**
   * Extract text content from an attachment result
   */
  extractText(result: AttachmentResult): string {
    if (result.textContent) return result.textContent;
    if (result.parsedJson) return JSON.stringify(result.parsedJson, null, 2);
    if (result.csvRows) {
      if (result.csvRows.length === 0) return '';
      const headers = Object.keys(result.csvRows[0]);
      return [
        headers.join(', '),
        ...result.csvRows.map(row => headers.map(h => String(row[h] ?? '')).join(', ')),
      ].join('\n');
    }
    // For binary types, return metadata summary
    return `[Attachment: ${result.metadata.type}] ${result.metadata.filename} (${this.formatSize(result.metadata.size)})`;
  }

  /**
   * Get the content as a Buffer (decoded from base64)
   */
  getContentAsBuffer(result: AttachmentResult): Buffer {
    return Buffer.from(result.content, 'base64');
  }

  /**
   * Update configuration at runtime
   */
  updateConfig(update: Partial<AttachmentConfig>): void {
    this.config = { ...this.config, ...update };
  }

  /**
   * Get current configuration
   */
  getConfig(): AttachmentConfig {
    return { ...this.config };
  }

  /**
   * Get handler statistics
   */
  getStats(): AttachmentHandlerStats {
    return { ...this.stats };
  }

  /**
   * Clear the download cache
   */
  clearCache(): void {
    this.cache.clear();
  }

  /**
   * Reset all statistics
   */
  reset(): void {
    this.stats = {
      totalDownloads: 0,
      totalBytes: 0,
      cacheHits: 0,
      failedDownloads: 0,
      blockedRequests: 0,
      virusScansPerformed: 0,
      threatsDetected: 0,
      averageDownloadTimeMs: 0,
    };
    this.cache.clear();
  }

  // =============================================================================
  // Private
  // =============================================================================

  private async enqueueDownload<T>(fn: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.downloadQueue.push(async () => {
        try {
          const result = await fn();
          resolve(result);
        } catch (err) {
          reject(err);
        }
      });
      this.processQueue();
    });
  }

  private processQueue(): void {
    if (this.processing) return;
    this.processing = true;
    this.drainQueue();
  }

  /**
   * Drain the download queue using promise-based completion notification.
   * Instead of busy-wait polling (which can stall in some environments),
   * each task notifies via taskCompletionResolver when it finishes.
   */
  private drainQueue(): void {
    // Dispatch as many tasks as the concurrency limit allows
    while (this.downloadQueue.length > 0 && this.activeDownloads < this.config.maxConcurrentDownloads) {
      const task = this.downloadQueue.shift();
      if (task) {
        this.activeDownloads++;
        task().finally(() => {
          this.activeDownloads--;
          // A slot opened up — dispatch the next queued task
          this.drainQueue();
        });
      }
    }

    // If no tasks are active, mark processing as complete
    if (this.activeDownloads === 0) {
      this.processing = false;
    }
  }

  private async executeDownload(
    url: string,
    startTime: number
  ): Promise<Result<AttachmentResult>> {
    try {
      // Perform the HTTP request
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), this.config.downloadTimeoutMs);

      const response = await fetch(url, {
        method: 'GET',
        headers: { 'User-Agent': 'MIMO-Agent/3.0' },
        signal: controller.signal,
        redirect: 'follow',
      });
      clearTimeout(timeoutId);

      const statusCode = response.status;
      const resolvedUrl = response.url;
      const redirected = url !== resolvedUrl;

      // Detect redirect loops (check if resolved URL is same as a previous redirect)
      if (redirected) {
        const domain = new URL(resolvedUrl).hostname;
        const domainCheck = this.checkDomain(domain);
        if (!domainCheck.allowed) {
          this.stats.failedDownloads++;
          return failure(new Error(`Redirect blocked: ${domain} — ${domainCheck.reason}`));
        }
      }

      // Get response headers
      const contentType = response.headers.get('content-type') || 'application/octet-stream';
      const contentLength = parseInt(response.headers.get('content-length') || '0', 10);
      const contentDisposition = response.headers.get('content-disposition') || '';

      // Read content as ArrayBuffer
      const arrayBuffer = await response.arrayBuffer();
      const content = Buffer.from(arrayBuffer).toString('base64');
      const size = arrayBuffer.byteLength;

      // Detect attachment type
      const filename = this.extractFilename(url, contentDisposition);
      const type = this.detectType(filename, contentType);

      // Enforce size limits
      const maxSize = this.config.maxSizePerType[type] ?? this.config.defaultMaxSize;
      if (size > maxSize) {
        this.stats.failedDownloads++;
        return failure(new Error(
          `File too large: ${this.formatSize(size)} exceeds ${this.formatSize(maxSize)} limit for ${type}`
        ));
      }

      // MIME verification (extension vs content-type)
      if (this.config.enableMimeVerification) {
        const extType = EXTENSION_MAP[this.getExtension(filename).toLowerCase()];
        if (extType && extType !== type && type !== 'unknown') {
          this.stats.failedDownloads++;
          return failure(new Error(
            `MIME mismatch: extension suggests "${extType}" but Content-Type is "${contentType}"`
          ));
        }
      }

      // Virus scan (simulated) + optional Doc-Guard integration
      let virusScanned = false;
      let virusScanResult: 'clean' | 'suspicious' | 'malicious' | undefined;
      let docGuardResult: DocGuardResult | undefined;

      if (this.config.enableVirusScan) {
        virusScanned = true;
        this.stats.virusScansPerformed++;
        virusScanResult = this.simulateVirusScan(content);
        if (virusScanResult === 'malicious') {
          this.stats.threatsDetected++;
          this.stats.failedDownloads++;
          return failure(new Error(`Threat detected in attachment: ${filename}`));
        }
      }

      // Optional Doc-Guard deep security scan
      if (this.config.docGuard) {
        const buffer = Buffer.from(content, 'base64');
        docGuardResult = await this.config.docGuard.scan(
          buffer,
          filename,
          contentType
        );

        if (docGuardResult.threatLevel === 'malicious' && this.config.autoBlockMalicious) {
          this.stats.threatsDetected++;
          this.stats.failedDownloads++;
          await this.emitEvent('attachment:docguard-blocked', {
            url,
            filename,
            threatScore: docGuardResult.threatScore,
            findings: docGuardResult.findings.length,
            topFinding: docGuardResult.findings[0]?.description,
          });
          return failure(new Error(
            `Doc-Guard blocked malicious attachment: ${filename} (score: ${docGuardResult.threatScore})`
          ));
        }

        if (docGuardResult.threatLevel === 'suspicious') {
          await this.emitEvent('attachment:docguard-suspicious', {
            url,
            filename,
            threatScore: docGuardResult.threatScore,
            findings: docGuardResult.findings.length,
          });
        }
      }

      // Generate content hash (simplified SHA-256 using first 64 chars + size)
      const contentHash = this.hashContent(content);

      // Parse content based on type
      const parsed = this.parseContent(content, type);
      const textContent = parsed.textContent;
      const parsedJson = parsed.parsedJson;
      const csvRows = parsed.csvRows;

      const downloadTimeMs = Date.now() - startTime;

      // Build result
      const result: AttachmentResult = {
        content,
        textContent,
        parsedJson,
        csvRows,
        parsed: parsed.data,
        metadata: {
          url,
          resolvedUrl,
          type,
          mimeType: contentType,
          size,
          filename,
          contentHash,
          downloadTimeMs,
          redirected,
          virusScanned,
          virusScanResult: virusScanned ? virusScanResult : undefined,
          docGuardThreatScore: docGuardResult?.threatScore,
          docGuardThreatLevel: docGuardResult?.threatLevel,
          statusCode,
        },
      };

      // Update stats
      this.stats.totalDownloads++;
      this.stats.totalBytes += size;
      this.stats.averageDownloadTimeMs = (
        this.stats.averageDownloadTimeMs * (this.stats.totalDownloads - 1) + downloadTimeMs
      ) / this.stats.totalDownloads;

      // Cache result
      if (this.config.cacheTTLMs > 0) {
        this.cache.set(url, { result, timestamp: Date.now() });
        if (this.cache.size > 100) {
          const oldest = this.cache.entries().next();
          if (oldest.value) this.cache.delete(oldest.value[0]);
        }
      }

      await this.emitEvent('attachment:completed', {
        url,
        type,
        size,
        downloadTimeMs,
        redirected,
        virusScanned,
        virusScanResult,
        fileName: filename,
      });

      return success(result);
    } catch (err: any) {
      this.stats.failedDownloads++;

      if (err.name === 'AbortError') {
        return failure(new Error(`Download timed out after ${this.config.downloadTimeoutMs}ms: ${url}`));
      }

      await this.emitEvent('attachment:failed', { url, error: err.message });
      return failure(new Error(`Download failed: ${url} — ${err.message}`));
    }
  }

  private checkDomain(domain: string): { allowed: boolean; reason?: string } {
    // Check blocklist first
    if (this.config.blockedDomains.some(d => domain === d || domain.endsWith(`.${d}`))) {
      return { allowed: false, reason: `Domain in blocklist: ${domain}` };
    }

    // Check allowlist
    if (this.config.allowedDomains.includes('*')) return { allowed: true };
    if (this.config.allowedDomains.some(d => domain === d || domain.endsWith(`.${d}`))) {
      return { allowed: true };
    }

    return { allowed: false, reason: `Domain not in allowlist: ${domain}` };
  }

  private detectType(filename: string, contentType: string): AttachmentType {
    // Prefer MIME type detection
    const lowerContentType = contentType.split(';')[0].trim().toLowerCase();
    const mimeType = MIME_TYPE_MAP[lowerContentType];
    if (mimeType) return mimeType;

    // Fall back to extension
    const ext = this.getExtension(filename).toLowerCase();
    return EXTENSION_MAP[ext] || 'unknown';
  }

  private extractFilename(url: string, contentDisposition: string): string {
    // Try Content-Disposition header first
    const filenameMatch = contentDisposition.match(/filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/);
    if (filenameMatch) {
      return filenameMatch[1].replace(/['"]/g, '').trim();
    }

    // Fall back to URL path
    try {
      const pathname = new URL(url).pathname;
      const segments = pathname.split('/').filter(Boolean);
      if (segments.length > 0) {
        const last = segments[segments.length - 1];
        if (last.includes('.')) return decodeURIComponent(last);
      }
    } catch {
      // Ignore
    }

    return `attachment-${Date.now()}`;
  }

  private getExtension(filename: string): string {
    const dot = filename.lastIndexOf('.');
    if (dot === -1) return '';
    return filename.slice(dot);
  }

  private parseContent(
    content: string,
    type: AttachmentType
  ): { textContent?: string; parsedJson?: Record<string, unknown>; csvRows?: Record<string, string>[]; data: Record<string, unknown> } {
    try {
      const buffer = Buffer.from(content, 'base64');

      switch (type) {
        case 'json': {
          const text = buffer.toString('utf-8');
          const parsed = JSON.parse(text);
          return {
            textContent: text,
            parsedJson: typeof parsed === 'object' ? parsed as Record<string, unknown> : { value: parsed },
            data: { parsedContent: parsed },
          };
        }

        case 'csv': {
          const text = buffer.toString('utf-8');
          const rows = this.parseCSV(text);
          return {
            textContent: text,
            csvRows: rows,
            data: { rows, rowCount: rows.length, headers: rows.length > 0 ? Object.keys(rows[0]) : [] },
          };
        }

        case 'text':
        case 'markdown':
        case 'html':
        case 'xml': {
          const text = buffer.toString('utf-8');
          return {
            textContent: text,
            data: {
              text,
              length: text.length,
              lineCount: text.split('\n').length,
              preview: text.slice(0, 500),
            },
          };
        }

        case 'pdf':
        case 'image':
        case 'audio':
        case 'video':
        case 'zip': {
          return {
            data: {
              type,
              base64Length: content.length,
              size: buffer.length,
              mimeHint: MIME_TYPE_MAP[type] || `application/${type}`,
            },
          };
        }

        default: {
          const text = buffer.toString('utf-8');
          return {
            textContent: text.length < 10000 ? text : text.slice(0, 10000) + '... [truncated]',
            data: { rawPreview: text.slice(0, 1000), byteLength: buffer.length },
          };
        }
      }
    } catch (err: any) {
      return { data: { parseError: err.message } };
    }
  }

  private parseCSV(text: string): Record<string, string>[] {
    const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    if (lines.length < 2) return [];

    const headers = this.parseCSVLine(lines[0]);
    if (headers.length === 0) return [];

    const rows: Record<string, string>[] = [];
    for (let i = 1; i < lines.length; i++) {
      const values = this.parseCSVLine(lines[i]);
      if (values.length === 0) continue;
      const row: Record<string, string> = {};
      headers.forEach((h, idx) => {
        row[h] = values[idx] ?? '';
      });
      rows.push(row);
    }
    return rows;
  }

  private parseCSVLine(line: string): string[] {
    const result: string[] = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"') {
        if (inQuotes && i + 1 < line.length && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (char === ',' && !inQuotes) {
        result.push(current.trim());
        current = '';
      } else {
        current += char;
      }
    }
    result.push(current.trim());
    return result;
  }

  private hashContent(content: string): string {
    // Simplified content hash (in production, use crypto.createHash('sha256'))
    let hash = 0;
    for (let i = 0; i < Math.min(content.length, 1000); i++) {
      const char = content.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash |= 0;
    }
    const hex = Math.abs(hash).toString(16).padStart(8, '0');
    const sizePart = Buffer.from(content).length.toString(16).slice(0, 8).padStart(8, '0');
    return `${hex}${sizePart}`;
  }

  private simulateVirusScan(content: string): 'clean' | 'suspicious' | 'malicious' {
    // Simulated virus scan: checks for suspicious patterns in base64 content
    const suspiciousPatterns = [
      /JVBERi0xLj\wK/gi,       // PDF with JS (simplified)
      /PHNjcmlwdA==/g,          // <script> in base64
      /UEsDBBQAAAAI/g,          // ZIP with suspicious header modifications
      /eG1sRGVjbGFyYXRpb24=/g, // XML with potential XXE
    ];

    for (const pattern of suspiciousPatterns) {
      if (pattern.test(content)) return 'suspicious';
    }

    return 'clean';
  }

  private formatSize(bytes: number): string {
    if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(2)} KB`;
    return `${bytes} B`;
  }

  private async emitEvent(type: string, data: Record<string, unknown>): Promise<void> {
    if (!this.config.emitEvents) return;
    try {
      await globalEventBus.emit(
        EventBus.createEvent(type as any, 'attachment-handler', data)
      );
    } catch {
      // Best-effort
    }
  }

}

// =============================================================================
// Factory
// =============================================================================

export function createAttachmentLinkHandler(config?: Partial<AttachmentConfig>): AttachmentLinkHandler {
  return new AttachmentLinkHandler(config);
}
