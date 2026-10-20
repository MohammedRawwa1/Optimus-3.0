/**
 * Redactor — scrub secrets from settings and telemetry output.
 *
 * Scrubs secrets out of settings and logs. Two layers: exact literals
 * (secrets the process actually holds) and shape-based patterns (API keys,
 * bearer tokens, private keys). A single shared `redactSecrets` is the
 * non-negotiable "one redactor"; nothing logs key material.
 */

export interface RedactorOptions {
  /** Literal secrets to redact wherever they appear. */
  secrets?: Array<string | undefined>;
  /** Extra patterns. */
  patterns?: RegExp[];
}

const PLACEHOLDER = '[REDACTED]';

const SHAPE_PATTERNS: RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{16,}\b/g,               // OpenAI-style
  /\bsk-ant-[A-Za-z0-9_-]{16,}\b/g,           // Anthropic
  /\bghp_[A-Za-z0-9]{20,}\b/g,                // GitHub PAT
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,                     // AWS access key id
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,         // Slack
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,               // Google API key
  /\bBearer\s+[A-Za-z0-9._~+/-]{10,}=*/g,      // bearer tokens
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
];

export class Redactor {
  private secrets: string[];
  private patterns: RegExp[];

  constructor(options: RedactorOptions = {}) {
    this.secrets = (options.secrets ?? []).filter((s): s is string => typeof s === 'string' && s.length >= 4);
    this.patterns = [...SHAPE_PATTERNS, ...(options.patterns ?? [])];
  }

  addSecret(secret: string | undefined): void {
    if (secret && secret.length >= 4 && !this.secrets.includes(secret)) this.secrets.push(secret);
  }

  redact(text: string): string {
    if (!text) return text;
    let out = text;
    for (const secret of this.secrets) {
      out = out.split(secret).join(PLACEHOLDER);
    }
    for (const pattern of this.patterns) {
      out = out.replace(pattern, PLACEHOLDER);
    }
    return out;
  }

  /** Deep-scrub a JSON-ish value (objects/arrays/strings). Keeps structure. */
  redactValue<T>(value: T): T {
    return redactValue(value, this);
  }
}

function redactValue<T>(value: T, redactor: Redactor): T {
  if (typeof value === 'string') return redactor.redact(value) as unknown as T;
  if (Array.isArray(value)) return value.map((v) => redactValue(v, redactor)) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = redactValue(v, redactor);
    return out as T;
  }
  return value;
}

export function createRedactor(options?: RedactorOptions): Redactor {
  return new Redactor(options);
}

export function redactSecrets(text: string, options?: RedactorOptions): string {
  return new Redactor(options).redact(text);
}
