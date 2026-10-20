/**
 * Verified Webhooks — authenticate inbound webhook payloads.
 *
 * Supports the two common signing schemes:
 *  - GitHub style: a single `sha256=<hex>` signature over the raw body.
 *  - Stripe style: `t=<unix>,v1=<hex>` where the signature covers `<t>.<body>`.
 *
 * Verification is constant-time and rejects:
 *  - a missing or malformed signature,
 *  - a payload whose HMAC does not match,
 *  - a timestamp outside the replay tolerance window (default 5 minutes).
 *
 * No secret is ever logged, and a missing secret fails closed.
 */

import * as crypto from 'node:crypto';

export interface WebhookVerifyConfig {
  secret: string | undefined;
  /** Replay window in ms. Default 5 minutes. */
  toleranceMs?: number;
}

export interface VerifyResult {
  ok: boolean;
  reason?: string;
  /** Present when the scheme carried a timestamp. */
  timestamp?: number;
}

/** Sign a raw body. `t=<ts>,v1=<hex>` when `timestamped`, else `sha256=<hex>`. */
export function signWebhook(
  secret: string,
  body: string,
  options: { timestamped?: boolean; timestamp?: number } = {},
): string {
  if (options.timestamped) {
    const ts = options.timestamp ?? Math.floor(Date.now() / 1000);
    const hex = crypto.createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex');
    return `t=${ts},v1=${hex}`;
  }
  const hex = crypto.createHmac('sha256', secret).update(body).digest('hex');
  return `sha256=${hex}`;
}

/**
 * Verify a signature header against the raw body.
 */
export function verifyWebhook(
  config: WebhookVerifyConfig,
  rawBody: string,
  signatureHeader: string | undefined,
  now: number = Date.now(),
): VerifyResult {
  if (!config.secret) return { ok: false, reason: 'no webhook secret configured' };
  if (!signatureHeader) return { ok: false, reason: 'missing signature header' };

  const tolerance = config.toleranceMs ?? 5 * 60 * 1000;
  const header = signatureHeader.trim();

  // Stripe-style: t=<ts>,v1=<hex>
  if (header.includes('t=') && header.includes('v1=')) {
    const parts = Object.fromEntries(
      header.split(',').map((kv) => {
        const idx = kv.indexOf('=');
        return [kv.slice(0, idx).trim(), kv.slice(idx + 1).trim()];
      }),
    ) as Record<string, string>;
    const ts = Number(parts.t);
    if (!Number.isFinite(ts)) return { ok: false, reason: 'invalid timestamp' };
    const age = Math.abs(now - ts * 1000);
    if (age > tolerance) return { ok: false, reason: `timestamp outside tolerance (${Math.round(age / 1000)}s)` };

    const expected = crypto.createHmac('sha256', config.secret).update(`${ts}.${rawBody}`).digest('hex');
    return constantTimeEqual(parts.v1, expected)
      ? { ok: true, timestamp: ts }
      : { ok: false, reason: 'signature mismatch' };
  }

  // GitHub-style: sha256=<hex>
  const match = /^sha256=([0-9a-f]+)$/i.exec(header);
  if (!match) return { ok: false, reason: 'unrecognised signature format' };
  const expected = crypto.createHmac('sha256', config.secret).update(rawBody).digest('hex');
  return constantTimeEqual(match[1], expected)
    ? { ok: true }
    : { ok: false, reason: 'signature mismatch' };
}

/**
 * In-memory replay guard: remembers signature ids seen within a window so a
 * captured delivery cannot be replayed. Pass the signature (or delivery id).
 */
export class ReplayGuard {
  private seen: Map<string, number> = new Map();
  private readonly windowMs: number;
  private now: () => number;

  constructor(windowMs = 10 * 60_000, now: () => number = () => Date.now()) {
    this.windowMs = windowMs;
    this.now = now;
  }

  /** Returns true if this id is new (and records it); false if it is a replay. */
  check(id: string): boolean {
    const now = this.now();
    for (const [key, at] of this.seen) if (now - at > this.windowMs) this.seen.delete(key);
    if (this.seen.has(id)) return false;
    this.seen.set(id, now);
    return true;
  }

  get size(): number {
    return this.seen.size;
  }
}

function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
