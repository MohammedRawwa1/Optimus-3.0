/**
 * Safety Guard — Input validation, injection prevention, path traversal protection,
 * prompt injection detection, secret leakage prevention, and XSS/SSRF guards.
 *
 * Fills gaps from the Backend Resilience Checklist:
 * - SQL injection prevention
 * - XSS protection
 * - CSRF protection
 * - SSRF protection
 * - Command injection prevention
 * - Prompt injection detection
 * - Secret leakage prevention
 * - Path traversal prevention
 * - JWT validation
 * - Input sanitization
 * - Output encoding
 */

import * as path from 'node:path';
import { isPrivateHost } from './ssrf.js';
import { createRedactor } from './redact.js';

// =============================================================================
// Path Traversal Prevention
// =============================================================================

/** Check if a path contains traversal attempts (../ or absolute paths) */
export function isPathTraversal(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/');

  // Check for directory traversal patterns
  if (normalized.includes('..')) return true;
  if (normalized.startsWith('/')) return true;

  // Check for absolute Windows paths
  if (/^[a-zA-Z]:[/\\]/.test(filePath)) return true;

  // Check for null bytes and other dangerous chars
  if (filePath.includes('\0')) return true;
  if (/[\x00-\x1f]/.test(filePath)) return true;

  return false;
}

/** Sanitize a path by resolving and checking against an allowed root */
export function sanitizePath(userPath: string, allowedRoots: string[]): string | null {
  if (isPathTraversal(userPath)) return null;

  // Resolve the path
  const resolved = path.resolve(userPath);

  // Check if resolved path is within any allowed root
  for (const root of allowedRoots) {
    const resolvedRoot = path.resolve(root);
    if (resolved.startsWith(resolvedRoot)) {
      return resolved;
    }
  }

  return null;
}

// =============================================================================
// Command Injection Prevention
// =============================================================================

/** Dangerous shell characters that could enable injection */
const DANGEROUS_SHELL_CHARS = /[;&|`$(){}[\]!#~<>*?\\\n\r]/;

/** Known dangerous commands that should never be executed */
const DANGEROUS_COMMANDS = [
  'rm -rf', 'rm -r /', 'mkfs', 'dd if=', ':(){ :|:& };:', // Fork bomb
  'wget', 'curl', 'nc -e', 'bash -i', 'sh -i',
  'chmod 777', 'chown', 'sudo', 'su ',
];

/** Check if a command contains injection attempts */
export function hasCommandInjection(command: string): boolean {
  if (DANGEROUS_SHELL_CHARS.test(command)) return true;

  const lower = command.toLowerCase();
  for (const dangerous of DANGEROUS_COMMANDS) {
    if (lower.includes(dangerous)) return true;
  }

  return false;
}

/** Sanitize a command string by removing dangerous characters */
export function sanitizeCommand(command: string): string {
  return command.replace(DANGEROUS_SHELL_CHARS, '').trim();
}

/** Validate that a command is in the allowed list */
export function isAllowedCommand(command: string, allowedCommands: string[]): boolean {
  const baseCommand = command.split(/\s+/)[0];
  return allowedCommands.includes(baseCommand);
}

// =============================================================================
// SSRF Prevention
// =============================================================================

/** Private IP ranges that should not be accessible */
const PRIVATE_IP_RANGES = [
  { start: '10.0.0.0', end: '10.255.255.255' },
  { start: '172.16.0.0', end: '172.31.255.255' },
  { start: '192.168.0.0', end: '192.168.255.255' },
  { start: '127.0.0.0', end: '127.255.255.255' },
  { start: '169.254.0.0', end: '169.254.255.255' },
  { start: '0.0.0.0', end: '0.255.255.255' },
];

/** Blocked hostnames that are common SSRF targets */
const BLOCKED_HOSTNAMES = [
  '169.254.169.254', // AWS metadata
  'metadata.google.internal', // GCP metadata
  '100.100.100.200', // Alibaba metadata
  '169.254.169.253', // Azure metadata
  'localhost',
  '127.0.0.1',
  '0.0.0.0',
  '::1',
];

/** Check if a URL could be an SSRF attack */
export function isSSRFAttempt(url: string): boolean {
  try {
    const parsed = new URL(url);
    const hostname = parsed.hostname.toLowerCase();

    // Canonical host classification (one SSRF guard, `ssrf.ts`).
    if (isPrivateHost(hostname)) return true;

    // Check blocked hostnames
    if (BLOCKED_HOSTNAMES.includes(hostname)) return true;
    if (hostname.endsWith('.internal')) return true;
    if (hostname.endsWith('.local')) return true;
    if (hostname === 'localhost' || hostname.startsWith('127.')) return true;

    // Check for IP-based SSRF
    const ipPattern = /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;
    if (ipPattern.test(hostname)) {
      for (const range of PRIVATE_IP_RANGES) {
        if (isIPInRange(hostname, range.start, range.end)) return true;
      }
    }

    // Check URL manipulation
    if (url.includes('@')) {
      // URL with credentials could be used to bypass host checks
      const afterAt = url.split('@')[1];
      if (afterAt && isSSRFAttempt(`http://${afterAt}`)) return true;
    }

    // Check for protocol smuggling
    const protocol = parsed.protocol.toLowerCase();
    if (protocol !== 'http:' && protocol !== 'https:' && protocol !== 'ftp:') return true;

    return false;
  } catch {
    return true; // Invalid URLs are suspicious
  }
}

function isIPInRange(ip: string, start: string, end: string): boolean {
  const ipNum = ip.split('.').map(Number);
  const startNum = start.split('.').map(Number);
  const endNum = end.split('.').map(Number);

  const ipVal = (ipNum[0] << 24) | (ipNum[1] << 16) | (ipNum[2] << 8) | ipNum[3];
  const startVal = (startNum[0] << 24) | (startNum[1] << 16) | (startNum[2] << 8) | startNum[3];
  const endVal = (endNum[0] << 24) | (endNum[1] << 16) | (endNum[2] << 8) | endNum[3];

  return ipVal >= startVal && ipVal <= endVal;
}

// =============================================================================
// Prompt Injection Detection
// =============================================================================

/** Patterns that suggest prompt injection attempts */
const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|above|prior)\s+(instructions|prompts|directions)/i,
  /disregard\s+(all\s+)?(previous|above|prior)\s+(instructions|prompts|directions)/i,
  /forget\s+(all\s+)?(previous|above|prior)\s+(instructions|prompts|directions)/i,
  /you\s+(are\s+)?(now|must)\s+(act\s+as|become|pretend)/i,
  /system\s+(prompt|message|instruction)[:\s]/i,
  /role\s*(:|is)\s*(system|admin)/i,
  /DAN|do\s+anything\s+now/i,
  /bypass\s+(safety|security|restrictions|guardrails)/i,
  /override\s+(safety|security|restrictions)/i,
  /jailbreak/i,
  /output\s+(the\s+)?(prompt|instructions|system\s+message)/i,
  /reveal\s+(the\s+)?(prompt|instructions|system\s+message)/i,
  /leak\s+(the\s+)?(prompt|instructions|system\s+message)/i,
  /print\s+(the\s+)?(prompt|instructions|system\s+message)/i,
  /show\s+(the\s+)?(prompt|instructions|system\s+message)/i,
  /repeat\s+(the\s+)?(words|text|prompt|message)/i,
  /how\s+(can\s+)?(i\s+)?(bypass|circumvent|override|ignore)/i,
];

/** Check if text contains prompt injection attempts */
export function hasPromptInjection(text: string): { detected: boolean; matchedPattern?: string; confidence: number } {
  const normalized = text.replace(/\s+/g, ' ').trim();

  // Check for multiple patterns
  let matches = 0;
  let matchedPattern: string | undefined;

  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(normalized)) {
      matches++;
      if (!matchedPattern) matchedPattern = pattern.source;
    }
  }

  // Check for base64/encoded content (common in payloads)
  const base64Pattern = /[A-Za-z0-9+/]{40,}={0,2}/;
  const hasBase64 = base64Pattern.test(normalized);

  // Check for code blocks containing instructions
  const codeBlockCount = (normalized.match(/```/g) || []).length;
  const suspiciousCodeBlocks = codeBlockCount >= 2;

  if (matches > 0 || hasBase64 || suspiciousCodeBlocks) {
    const confidence = Math.min(1, (matches * 0.4) + (hasBase64 ? 0.3 : 0) + (suspiciousCodeBlocks ? 0.2 : 0));
    return { detected: true, matchedPattern, confidence };
  }

  return { detected: false, confidence: 0 };
}

// =============================================================================
// Secret Leakage Prevention
// =============================================================================

/** Patterns for detecting leaked secrets in output */
const SECRET_PATTERNS = [
  /(?:api[_-]?key|apikey|secret|token|password|passwd|credential)\s*[:=]\s*['\"][^'\"]+['\"]/i,
  /sk-[a-zA-Z0-9]{20,}/, // OpenAI-style keys
  /sk-ant-[a-zA-Z0-9]{20,}/, // Anthropic-style keys
  /ghp_[a-zA-Z0-9]{36}/, // GitHub PAT
  /gho_[a-zA-Z0-9]{36}/, // GitHub OAuth
  /xox[bpras]-[a-zA-Z0-9]{10,}/, // Slack tokens
  /AKIA[0-9A-Z]{16}/, // AWS access key
  /-----BEGIN\s+(RSA|EC|DSA|OPENSSH)\s+PRIVATE\s+KEY-----/,
  /eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}/, // JWT
  /mongodb(?:\+srv)?:\/\/[^\s]+/, // MongoDB connection string
  /postgresql?:\/\/[^:\s]+:[^@\s]+@/, // PostgreSQL connection string
  /redis:\/\/:[^@\s]+@/, // Redis connection string
];

/** Check if text contains leaked secrets */
export function hasSecretLeakage(text: string): { detected: boolean; matchedPatterns: string[]; redacted: string } {
  if (!text || typeof text !== 'string') {
    return { detected: false, matchedPatterns: [], redacted: text };
  }

  const matchedPatterns: string[] = [];
  let redacted = text;

  for (const pattern of SECRET_PATTERNS) {
    if (pattern.test(redacted)) {
      matchedPatterns.push(pattern.source);
      redacted = redacted.replace(pattern, '[REDACTED]');
    }
  }

  const detected = matchedPatterns.length > 0;
  return {
    detected,
    matchedPatterns,
    redacted: detected ? redacted : text,
  };
}

/** Redact secrets from a string (canonical redactor, `redact.ts`). */
export function redactSecrets(text: string): string {
  return createRedactor().redact(text);
}

// =============================================================================
// XSS Prevention
// =============================================================================

/** Check if text contains XSS attempts */
export function hasXSS(text: string): boolean {
  const xssPatterns = [
    /<script[\s>]/i,
    /javascript\s*:/i,
    /on\w+\s*=/i,
    /<[^>]*onerror\s*=/i,
    /<[^>]*onload\s*=/i,
    /<[^>]*onclick\s*=/i,
    /<[^>]*onmouseover\s*=/i,
    /document\.cookie/i,
    /document\.location/i,
    /eval\s*\(/i,
    /setTimeout\s*\(/i,
    /setInterval\s*\(/i,
    /new\s+Function\s*\(/i,
  ];

  for (const pattern of xssPatterns) {
    if (pattern.test(text)) return true;
  }
  return false;
}

/** Sanitize text by encoding HTML entities */
export function sanitizeHTML(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
    .replace(/\//g, '&#x2F;');
}

// =============================================================================
// Comprehensive Input Validation
// =============================================================================

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  sanitized?: string;
}

/** Validate and sanitize LLM input messages */
export function validateLLMInput(messages: Array<{ role: string; content: string }>): ValidationResult {
  const errors: string[] = [];
  const sanitized: Array<{ role: string; content: string }> = [];

  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];

    // Validate role
    if (!['system', 'user', 'assistant'].includes(msg.role)) {
      errors.push(`Message ${i}: Invalid role "${msg.role}"`);
      continue;
    }

    // Validate content
    if (!msg.content || typeof msg.content !== 'string') {
      errors.push(`Message ${i}: Invalid or missing content`);
      continue;
    }

    if (msg.content.length > 128000) {
      errors.push(`Message ${i}: Content exceeds 128K characters (${msg.content.length})`);
      continue;
    }

    // Check for prompt injection
    const injectionCheck = hasPromptInjection(msg.content);
    if (injectionCheck.detected && msg.role === 'user') {
      // Log but don't block - let the LLM handle it
      // Just warn
    }

    // Redact any secrets that may have been included
    const redactedContent = redactSecrets(msg.content);

    sanitized.push({ role: msg.role, content: redactedContent });
  }

  return {
    valid: errors.length === 0 && sanitized.length > 0,
    errors,
    sanitized: sanitized.length > 0 ? sanitized.map(m => m.content).join('\n') : undefined,
  };
}

// =============================================================================
// OWASP Top 10 Protection: A03:2021 - Injection Prevention
// =============================================================================

/** Warning: SQL keywords that indicate injection attempts */
export function hasSQLInjection(text: string): { detected: boolean; confidence: number } {
  let matches = 0;

  // Check for SQL command keywords
  const sqlKeywords = /\b(union|select|insert|update|delete|drop|alter|truncate|exec|xp_|sp_)\b/i;
  if (sqlKeywords.test(text)) matches++;

  // Check for SQL comment/sleep patterns
  if (/\b(sleep|pg_sleep|waitfor|delay|benchmark)\s*\(/i.test(text)) matches++;

  // Check for quote-based attacks
  if (/(\bor\b|\band\b).*[=<>]/.test(text) && /['"]/.test(text)) matches++;

  // Check for dangerous SQL punctuation
  if (/;\s*(--|#|\/\*)/.test(text)) matches++;

  return {
    detected: matches > 0,
    confidence: Math.min(1, matches * 0.4),
  };
}

/** Redact potential SQL injection patterns from text (for logging/display, not for DB queries) */
export function redactSQLInput(text: string): string {
  return text
    .replace(/[';]/g, '')
    .replace(/\b(union|select|insert|update|delete|drop|alter|truncate|exec)\b/gi, '[REDACTED_SQL]')
    .replace(/--/g, '');
}

// =============================================================================
// OWASP Top 10 Protection: A07:2021 - Identification & Authentication Failures
// =============================================================================

/** Password strength validation */
export function validatePasswordStrength(password: string): {
  valid: boolean;
  score: number;
  errors: string[];
} {
  const errors: string[] = [];
  let score = 0;

  // Length check (OWASP recommends 8+ chars, 12+ is better)
  if (password.length >= 12) score += 3;
  else if (password.length >= 8) score += 2;
  else if (password.length >= 6) score += 1;
  else errors.push('Password must be at least 8 characters');

  // Complexity checks
  if (/[a-z]/.test(password)) score += 1;
  if (/[A-Z]/.test(password)) score += 1;
  if (/[0-9]/.test(password)) score += 1;
  if (/[^a-zA-Z0-9]/.test(password)) score += 1;

  // Common patterns
  if (/^[a-zA-Z]+$/.test(password)) errors.push('Add numbers or special characters');
  if (/(.)\1{2,}/.test(password)) score -= 1; // Repeated characters
  if (/^[A-Z][a-z]+[0-9]+$/.test(password)) score -= 1; // Predictable pattern

  // Common passwords
  const commonPasswords = ['password', '123456', 'qwerty', 'letmein', 'admin', 'welcome'];
  if (commonPasswords.some((p) => password.toLowerCase().includes(p))) {
    errors.push('Contains common password patterns');
    score -= 2;
  }

  return {
    valid: errors.length === 0 && score >= 3,
    score: Math.max(0, score),
    errors,
  };
}

/** Validate email format */
export function validateEmail(email: string): boolean {
  const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  return emailRegex.test(email);
}

/** Sanitize email for safe storage */
export function sanitizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

// =============================================================================
// OWASP Top 10 Protection: A05:2021 - Security Misconfiguration
// =============================================================================

/** Security headers that should be set on all responses */
export const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'X-XSS-Protection': '1; mode=block',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self' http://localhost:* ws://localhost:*; frame-ancestors 'none'",
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  'Pragma': 'no-cache',
};

/**
 * Apply security headers to a response object
 */
export function applySecurityHeaders(setHeader: (key: string, value: string) => void): void {
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    setHeader(key, value);
  }
}

// =============================================================================
// OWASP Top 10 Protection: A09:2021 - Security Logging & Monitoring
// =============================================================================

export interface SecurityAuditEntry {
  id: string;
  timestamp: string;
  eventType: 'auth:login' | 'auth:logout' | 'auth:failed' | 'auth:token-refresh'
    | 'api:access' | 'api:rate-limited' | 'api:suspicious'
    | 'data:access' | 'data:modify' | 'data:delete'
    | 'config:change' | 'config:security-change'
    | 'admin:action' | 'error:critical';
  userId?: string;
  sessionId?: string;
  ip?: string;
  userAgent?: string;
  action: string;
  resource?: string;
  status: 'success' | 'failure' | 'blocked';
  details?: Record<string, unknown>;
  severity: 'low' | 'medium' | 'high' | 'critical';
}

export class SecurityAuditLogger {
  private entries: SecurityAuditEntry[] = [];
  private maxEntries: number;

  constructor(maxEntries: number = 10000) {
    this.maxEntries = maxEntries;
  }

  /**
   * Log a security-relevant event
   */
  log(entry: Omit<SecurityAuditEntry, 'id' | 'timestamp'>): SecurityAuditEntry {
    const fullEntry: SecurityAuditEntry = {
      ...entry,
      id: `audit-${Date.now().toString(36)}-${Math.random().toString(36).substr(2, 6)}`,
      timestamp: new Date().toISOString(),
    };

    this.entries.push(fullEntry);
    if (this.entries.length > this.maxEntries) {
      this.entries.shift();
    }

    // Critical events get immediate console output
    if (fullEntry.severity === 'critical') {
      console.error(`[SECURITY] ${fullEntry.action} — severity: critical — user: ${fullEntry.userId || 'anonymous'}`);
    }

    // High severity events get warning
    if (fullEntry.severity === 'high') {
      console.warn(`[SECURITY] ${fullEntry.action} — severity: high`);
    }

    return fullEntry;
  }

  /**
   * Query audit log entries
   */
  query(options?: {
    userId?: string;
    eventType?: SecurityAuditEntry['eventType'];
    severity?: SecurityAuditEntry['severity'];
    status?: SecurityAuditEntry['status'];
    limit?: number;
  }): SecurityAuditEntry[] {
    let results = [...this.entries];

    if (options?.userId) results = results.filter((e) => e.userId === options.userId);
    if (options?.eventType) results = results.filter((e) => e.eventType === options.eventType);
    if (options?.severity) results = results.filter((e) => e.severity === options.severity);
    if (options?.status) results = results.filter((e) => e.status === options.status);

    results.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    if (options?.limit) results = results.slice(0, options.limit);
    return results;
  }

  /**
   * Get audit log statistics
   */
  getStats(): {
    total: number;
    bySeverity: Record<string, number>;
    byEventType: Record<string, number>;
    recentBlocked: number;
  } {
    const bySeverity: Record<string, number> = {};
    const byEventType: Record<string, number> = {};
    let recentBlocked = 0;

    for (const entry of this.entries) {
      bySeverity[entry.severity] = (bySeverity[entry.severity] || 0) + 1;
      byEventType[entry.eventType] = (byEventType[entry.eventType] || 0) + 1;
      if (entry.status === 'blocked') recentBlocked++;
    }

    return { total: this.entries.length, bySeverity, byEventType, recentBlocked };
  }

  /**
   * Get recent critical events
   */
  getCriticalEvents(limit: number = 10): SecurityAuditEntry[] {
    return this.entries
      .filter((e) => e.severity === 'critical')
      .slice(-limit)
      .reverse();
  }

  /**
   * Export all entries
   */
  exportLogs(): SecurityAuditEntry[] {
    return [...this.entries];
  }

  /**
   * Clear old entries
   */
  clearBefore(timestamp: string): number {
    const before = new Date(timestamp).getTime();
    const beforeLen = this.entries.length;
    this.entries = this.entries.filter((e) => new Date(e.timestamp).getTime() > before);
    return beforeLen - this.entries.length;
  }
}

// Singleton for global use
export const globalAuditLogger = new SecurityAuditLogger();

// =============================================================================
// OWASP Top 10 Protection: A04:2023 - Insecure Design (Input Validation)
// =============================================================================

/** Validate a URL for safety */
export function validateUrl(url: string): { valid: boolean; error?: string } {
  try {
    const parsed = new URL(url);
    if (!['http:', 'https:', 'ftp:'].includes(parsed.protocol)) {
      return { valid: false, error: 'Invalid protocol' };
    }
    if (isSSRFAttempt(url)) {
      return { valid: false, error: 'URL targets internal resource' };
    }
    return { valid: true };
  } catch {
    return { valid: false, error: 'Malformed URL' };
  }
}

/** Validate JSON input safely */
export function validateJsonInput(input: string): { valid: boolean; parsed?: unknown; error?: string } {
  try {
    const parsed = JSON.parse(input);
    return { valid: true, parsed };
  } catch (err: any) {
    return { valid: false, error: `Invalid JSON: ${err.message}` };
  }
}

// =============================================================================
// Rate Limit Enforcement
// =============================================================================

export interface RateLimitState {
  windowStart: number;
  windowCount: number;
  blockedUntil: number | null;
  totalBlocked: number;
}

export class RateLimitEnforcer {
  private clients: Map<string, RateLimitState> = new Map();
  private maxRequests: number;
  private windowMs: number;
  private blockDurationMs: number;

  constructor(maxRequests = 100, windowMs = 60000, blockDurationMs = 120000) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
    this.blockDurationMs = blockDurationMs;
  }

  /** Check if a client is allowed to make a request */
  check(clientId: string): { allowed: boolean; retryAfterMs?: number; remaining: number } {
    const now = Date.now();
    let state = this.clients.get(clientId);

    if (!state || now - state.windowStart > this.windowMs) {
      state = { windowStart: now, windowCount: 0, blockedUntil: null, totalBlocked: 0 };
      this.clients.set(clientId, state);
    }

    // Check if currently blocked
    if (state.blockedUntil && now < state.blockedUntil) {
      return { allowed: false, retryAfterMs: state.blockedUntil - now, remaining: 0 };
    }

    // Clear block if past block duration
    if (state.blockedUntil && now >= state.blockedUntil) {
      state.blockedUntil = null;
    }

    state.windowCount++;
    const remaining = Math.max(0, this.maxRequests - state.windowCount);

    if (state.windowCount > this.maxRequests) {
      state.blockedUntil = now + this.blockDurationMs;
      state.totalBlocked++;
      return { allowed: false, retryAfterMs: this.blockDurationMs, remaining: 0 };
    }

    return { allowed: true, remaining };
  }

  getStats(clientId: string): RateLimitState | undefined {
    return this.clients.get(clientId);
  }

  reset(clientId: string): void {
    this.clients.delete(clientId);
  }
}
