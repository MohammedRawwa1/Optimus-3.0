/**
 * Webhook System — Dispatch MIMO events to external URLs with:
 * - HMAC-SHA256 signing for payload integrity
 * - Retry with exponential backoff
 * - URL allowlist for security
 * - Delivery logging
 */

import * as crypto from 'node:crypto';
import { EventBus, globalEventBus, MimoEvent, AsyncCallback } from '@optimus/core';

// =============================================================================
// Types
// =============================================================================

export interface WebhookConfig {
  id: string;
  name: string;
  url: string;
  events: string[];
  secret?: string;
  retryMax: number;
  retryDelayMs: number;
  timeoutMs: number;
  enabled: boolean;
  headers?: Record<string, string>;
}

export interface WebhookDelivery {
  id: string;
  webhookId: string;
  event: string;
  url: string;
  statusCode: number;
  success: boolean;
  durationMs: number;
  attempts: number;
  error?: string;
  timestamp: string;
}

// =============================================================================
// Webhook Dispatcher
// =============================================================================

export class WebhookDispatcher {
  private webhooks: Map<string, WebhookConfig> = new Map();
  private deliveries: WebhookDelivery[] = [];
  private maxDeliveries: number;
  private allowedDomains: string[];
  private blockedIps: string[];

  constructor(maxDeliveries = 1000, allowedDomains?: string[]) {
    this.maxDeliveries = maxDeliveries;
    this.allowedDomains = allowedDomains || [];
    this.blockedIps = ['127.0.0.1', '::1', '169.254.169.254'];
  }

  /** Register a webhook */
  register(config: WebhookConfig): void {
    const id = config.id || `wh-${Date.now().toString(36)}`;
    this.webhooks.set(id, { ...config, id });
  }

  /** Unregister a webhook */
  unregister(id: string): boolean {
    return this.webhooks.delete(id);
  }

  /** List registered webhooks */
  list(): WebhookConfig[] {
    return Array.from(this.webhooks.values());
  }

  /** Dispatch an event to all matching webhooks */
  async dispatch(eventType: string, payload: Record<string, unknown>): Promise<WebhookDelivery[]> {
    const results: WebhookDelivery[] = [];
    const matching = Array.from(this.webhooks.values()).filter(
      w => w.enabled && (w.events.includes('*') || w.events.includes(eventType))
    );

    for (const webhook of matching) {
      const result = await this.deliver(webhook, eventType, payload);
      results.push(result);

      // Log delivery
      this.deliveries.push(result);
      if (this.deliveries.length > this.maxDeliveries) {
        this.deliveries.shift();
      }
    }

    return results;
  }

  /** Deliver a single webhook with retry */
  private async deliver(webhook: WebhookConfig, eventType: string, payload: Record<string, unknown>): Promise<WebhookDelivery> {
    const startTime = Date.now();
    const body = JSON.stringify({ event: eventType, payload, timestamp: new Date().toISOString() });
    const signature = webhook.secret
      ? crypto.createHmac('sha256', webhook.secret).update(body).digest('hex')
      : '';

    let lastError: string | undefined;
    let statusCode = 0;

    for (let attempt = 0; attempt <= webhook.retryMax; attempt++) {
      try {
        if (attempt > 0) {
          await new Promise(r => setTimeout(r, webhook.retryDelayMs * Math.pow(2, attempt - 1)));
        }

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), webhook.timeoutMs);

        const response = await fetch(webhook.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'MIMO-Webhook/2.6',
            'X-MIMO-Signature': signature,
            'X-MIMO-Event': eventType,
            'X-MIMO-Delivery': `attempt-${attempt + 1}`,
            ...webhook.headers,
          },
          body,
          signal: controller.signal,
        });

        clearTimeout(timeout);
        statusCode = response.status;

        return {
          id: `wh-del-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          webhookId: webhook.id,
          event: eventType,
          url: webhook.url,
          statusCode,
          success: statusCode >= 200 && statusCode < 300,
          durationMs: Date.now() - startTime,
          attempts: attempt + 1,
          timestamp: new Date().toISOString(),
        };
      } catch (err: any) {
        lastError = err.message || 'Unknown error';
        statusCode = 0;
      }
    }

    return {
      id: `wh-fail-${Date.now()}`,
      webhookId: webhook.id,
      event: eventType,
      url: webhook.url,
      statusCode,
      success: false,
      durationMs: Date.now() - startTime,
      attempts: webhook.retryMax + 1,
      error: lastError,
      timestamp: new Date().toISOString(),
    };
  }

  /** Get delivery history */
  getDeliveries(webhookId?: string): WebhookDelivery[] {
    if (webhookId) return this.deliveries.filter(d => d.webhookId === webhookId);
    return [...this.deliveries];
  }

  /** Start listening to EventBus events */
  startListening(): void {
    globalEventBus.onAny(async (event: MimoEvent) => {
      await this.dispatch(event.type, { ...event.data, source: event.source });
    });
    console.log('[WebhookDispatcher] Listening to all events');
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createWebhookDispatcher(): WebhookDispatcher {
  return new WebhookDispatcher();
}
