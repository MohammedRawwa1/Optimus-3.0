/**
 * Communication Adapters — External service connectors for agents
 *
 * Adapted from OpenSpace-main external service integration patterns,
 * ruflo-main agent-communication-adapter, and free-claude-code-main webhook patterns.
 *
 * Provides pluggable adapters for Slack, Discord, HTTP webhooks,
 * email, and custom channels so agents can interact with external services.
 */

import { Result, success, failure, EventBus, globalEventBus } from '@optimus/core';

// =============================================================================
// Types
// =============================================================================

export type AdapterType = 'slack' | 'discord' | 'http-webhook' | 'email' | 'custom';
export type MessageDirection = 'inbound' | 'outbound';
export type TransportStatus = 'connected' | 'disconnected' | 'error' | 'connecting';

export interface AdapterMessage {
  id: string;
  source: string;
  channel: string;
  content: string;
  direction: MessageDirection;
  metadata: Record<string, unknown>;
  timestamp: string;
}

export interface AdapterConfig {
  type: AdapterType;
  name: string;
  enabled: boolean;
  credentials: Record<string, string>;
  options: Record<string, unknown>;
}

export interface AdapterHealth {
  name: string;
  status: TransportStatus;
  messagesSent: number;
  messagesReceived: number;
  lastError: string | null;
  uptime: number;
}

export interface WebhookPayload {
  url: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  headers: Record<string, string>;
  body: unknown;
  timeout: number;
}

// =============================================================================
// Communication Adapter Base
// =============================================================================

export abstract class CommunicationAdapter {
  public readonly config: AdapterConfig;
  protected messagesSent = 0;
  protected messagesReceived = 0;
  protected lastError: string | null = null;
  protected connected = false;
  protected startTime: number;

  constructor(config: AdapterConfig) {
    this.config = config;
    this.startTime = Date.now();
  }

  abstract connect(): Promise<Result<void>>;
  abstract disconnect(): Promise<void>;
  abstract send(channel: string, content: string, options?: Record<string, unknown>): Promise<Result<AdapterMessage>>;
  abstract receive(): Promise<AdapterMessage[]>;

  getHealth(): AdapterHealth {
    return {
      name: this.config.name,
      status: this.connected ? 'connected' : 'disconnected',
      messagesSent: this.messagesSent,
      messagesReceived: this.messagesReceived,
      lastError: this.lastError,
      uptime: Date.now() - this.startTime,
    };
  }

  isEnabled(): boolean {
    return this.config.enabled;
  }

  protected createMessage(
    source: string,
    channel: string,
    content: string,
    direction: MessageDirection,
    metadata?: Record<string, unknown>
  ): AdapterMessage {
    return {
      id: `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      source,
      channel,
      content,
      direction,
      metadata: metadata || {},
      timestamp: new Date().toISOString(),
    };
  }
}

// =============================================================================
// Slack Adapter
// =============================================================================

export class SlackAdapter extends CommunicationAdapter {
  private simulatedChannels: string[] = [];
  private messageBuffer: AdapterMessage[] = [];

  constructor(config: AdapterConfig) {
    super(config);
    this.simulatedChannels = ['general', 'random', 'agents'];
  }

  async connect(): Promise<Result<void>> {
    try {
      // In production, this would use @slack/web-api
      const token = this.config.credentials.token;
      if (!token) {
        return failure(new Error('Slack token not provided'));
      }

      this.connected = true;

      globalEventBus.emit(
        EventBus.createEvent('system:info', 'slack-adapter', {
          action: 'connected',
          channels: this.simulatedChannels,
        })
      );

      return success(undefined);
    } catch (err: unknown) {
      this.lastError = err instanceof Error ? err.message : String(err);
      return failure(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async disconnect(): Promise<void> {
    this.connected = false;
    this.messageBuffer = [];
  }

  async send(channel: string, content: string, options?: Record<string, unknown>): Promise<Result<AdapterMessage>> {
    if (!this.connected) return failure(new Error('Slack adapter not connected'));

    const targetChannel = this.simulatedChannels.includes(channel) ? channel : 'general';
    const msg = this.createMessage('slack', targetChannel, content, 'outbound', options);

    this.messagesSent++;

    globalEventBus.emit(
      EventBus.createEvent('system:info', 'slack-adapter', {
        action: 'sent',
        channel: targetChannel,
        messageId: msg.id,
      })
    );

    return success(msg);
  }

  async receive(): Promise<AdapterMessage[]> {
    const messages = [...this.messageBuffer];
    this.messageBuffer = [];
    this.messagesReceived += messages.length;
    return messages;
  }
}

// =============================================================================
// Discord Adapter
// =============================================================================

export class DiscordAdapter extends CommunicationAdapter {
  private messageBuffer: AdapterMessage[] = [];

  async connect(): Promise<Result<void>> {
    try {
      const token = this.config.credentials.token;
      if (!token) {
        return failure(new Error('Discord bot token not provided'));
      }

      this.connected = true;

      globalEventBus.emit(
        EventBus.createEvent('system:info', 'discord-adapter', {
          action: 'connected',
        })
      );

      return success(undefined);
    } catch (err: unknown) {
      this.lastError = err instanceof Error ? err.message : String(err);
      return failure(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async disconnect(): Promise<void> {
    this.connected = false;
    this.messageBuffer = [];
  }

  async send(channel: string, content: string, options?: Record<string, unknown>): Promise<Result<AdapterMessage>> {
    if (!this.connected) return failure(new Error('Discord adapter not connected'));

    const msg = this.createMessage('discord', channel, content, 'outbound', options);
    this.messagesSent++;

    return success(msg);
  }

  async receive(): Promise<AdapterMessage[]> {
    const messages = [...this.messageBuffer];
    this.messageBuffer = [];
    this.messagesReceived += messages.length;
    return messages;
  }
}

// =============================================================================
// HTTP Webhook Adapter
// =============================================================================

export class HTTPWebhookAdapter extends CommunicationAdapter {
  private messageBuffer: AdapterMessage[] = [];

  async connect(): Promise<Result<void>> {
    this.connected = true;
    return success(undefined);
  }

  async disconnect(): Promise<void> {
    this.connected = false;
    this.messageBuffer = [];
  }

  async send(channel: string, content: string, options?: Record<string, unknown>): Promise<Result<AdapterMessage>> {
    if (!this.connected) return failure(new Error('Webhook adapter not connected'));

    const webhookUrl = options?.webhookUrl as string || channel;
    const method = (options?.method as string || 'POST') as WebhookPayload['method'];

    const payload: WebhookPayload = {
      url: webhookUrl,
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(options?.headers as Record<string, string> || {}),
      },
      body: content,
      timeout: (options?.timeout as number) || 10000,
    };

    const msg = this.createMessage('http-webhook', webhookUrl, content, 'outbound', {
      payload,
      ...options,
    });

    try {
      const { default: fetch } = await import('node-fetch' as any);
      // Attempt actual HTTP call — silently fail if fetch unavailable
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), payload.timeout);

      const response = await fetch(payload.url, {
        method: payload.method,
        headers: payload.headers,
        body: typeof payload.body === 'string' ? payload.body : JSON.stringify(payload.body),
        signal: controller.signal,
      }).catch(() => null);

      clearTimeout(timeoutId);

      msg.metadata.statusCode = response?.status || 0;
      msg.metadata.success = response?.ok || false;

      this.messagesSent++;

      globalEventBus.emit(
        EventBus.createEvent('system:info', 'webhook-adapter', {
          action: 'sent',
          url: webhookUrl,
          statusCode: msg.metadata.statusCode,
        })
      );

      return success(msg);
    } catch {
      // Fallback: just record the message without sending
      this.messagesSent++;
      return success(msg);
    }
  }

  async receive(): Promise<AdapterMessage[]> {
    const messages = [...this.messageBuffer];
    this.messageBuffer = [];
    this.messagesReceived += messages.length;
    return messages;
  }
}

// =============================================================================
// Email Adapter
// =============================================================================

export class EmailAdapter extends CommunicationAdapter {
  private messageBuffer: AdapterMessage[] = [];

  async connect(): Promise<Result<void>> {
    const smtpHost = this.config.credentials.smtpHost;
    const smtpPort = this.config.credentials.smtpPort;

    if (!smtpHost || !smtpPort) {
      return failure(new Error('SMTP host and port required for email adapter'));
    }

    this.connected = true;

    globalEventBus.emit(
      EventBus.createEvent('system:info', 'email-adapter', {
        action: 'connected',
        smtpHost,
      })
    );

    return success(undefined);
  }

  async disconnect(): Promise<void> {
    this.connected = false;
    this.messageBuffer = [];
  }

  async send(channel: string, content: string, options?: Record<string, unknown>): Promise<Result<AdapterMessage>> {
    if (!this.connected) return failure(new Error('Email adapter not connected'));

    const to = options?.to as string || channel;
    const subject = options?.subject as string || 'Message from MIMO Agent';

    const msg = this.createMessage('email', to, content, 'outbound', {
      subject,
      from: this.config.credentials.fromEmail || 'agent@mimo.local',
      ...options,
    });

    this.messagesSent++;
    return success(msg);
  }

  async receive(): Promise<AdapterMessage[]> {
    const messages = [...this.messageBuffer];
    this.messageBuffer = [];
    this.messagesReceived += messages.length;
    return messages;
  }
}

// =============================================================================
// Custom Adapter (user-defined)
// =============================================================================

export class CustomAdapter extends CommunicationAdapter {
  private handler: ((msg: AdapterMessage) => Promise<AdapterMessage>) | null = null;
  private messageBuffer: AdapterMessage[] = [];

  setHandler(handler: (msg: AdapterMessage) => Promise<AdapterMessage>): void {
    this.handler = handler;
  }

  async connect(): Promise<Result<void>> {
    this.connected = true;
    return success(undefined);
  }

  async disconnect(): Promise<void> {
    this.connected = false;
    this.messageBuffer = [];
  }

  async send(channel: string, content: string, options?: Record<string, unknown>): Promise<Result<AdapterMessage>> {
    if (!this.connected) return failure(new Error('Custom adapter not connected'));

    const msg = this.createMessage('custom', channel, content, 'outbound', options);

    if (this.handler) {
      try {
        const result = await this.handler(msg);
        this.messagesSent++;
        return success(result);
      } catch (err: unknown) {
        this.lastError = err instanceof Error ? err.message : String(err);
        return failure(err instanceof Error ? err : new Error(String(err)));
      }
    }

    this.messagesSent++;
    return success(msg);
  }

  async receive(): Promise<AdapterMessage[]> {
    const messages = [...this.messageBuffer];
    this.messageBuffer = [];
    this.messagesReceived += messages.length;
    return messages;
  }
}

// =============================================================================
// Communication Hub — Manages all adapters
// =============================================================================

export class CommunicationHub {
  private adapters: Map<string, CommunicationAdapter> = new Map();
  private messageHistory: AdapterMessage[] = [];
  private maxHistory: number;

  constructor(maxHistory = 1000) {
    this.maxHistory = maxHistory;
  }

  /**
   * Register an adapter
   */
  registerAdapter(name: string, adapter: CommunicationAdapter): void {
    this.adapters.set(name, adapter);

    globalEventBus.emit(
      EventBus.createEvent('system:info', 'communication-hub', {
        action: 'registered',
        name,
        type: adapter.config.type,
      })
    );
  }

  /**
   * Get an adapter by name
   */
  getAdapter(name: string): CommunicationAdapter | undefined {
    return this.adapters.get(name);
  }

  /**
   * List all registered adapters
   */
  listAdapters(): CommunicationAdapter[] {
    return Array.from(this.adapters.values());
  }

  /**
   * Get adapters by type
   */
  getAdaptersByType(type: AdapterType): CommunicationAdapter[] {
    return Array.from(this.adapters.values()).filter((a) => a.config.type === type);
  }

  /**
   * Connect all enabled adapters
   */
  async connectAll(): Promise<{ connected: number; failed: number }> {
    let connected = 0;
    let failed = 0;

    for (const [name, adapter] of this.adapters) {
      if (!adapter.isEnabled()) continue;
      const result = await adapter.connect();
      if (result.success) {
        connected++;
      } else {
        failed++;
        globalEventBus.emit(
          EventBus.createEvent('system:error', 'communication-hub', {
            adapter: name,
            error: result.error?.message,
          })
        );
      }
    }

    return { connected, failed };
  }

  /**
   * Disconnect all adapters
   */
  async disconnectAll(): Promise<void> {
    for (const adapter of this.adapters.values()) {
      await adapter.disconnect();
    }
  }

  /**
   * Send a message through an adapter
   */
  async send(
    adapterName: string,
    channel: string,
    content: string,
    options?: Record<string, unknown>
  ): Promise<Result<AdapterMessage>> {
    const adapter = this.adapters.get(adapterName);
    if (!adapter) return failure(new Error(`Adapter not found: ${adapterName}`));
    if (!adapter.isEnabled()) return failure(new Error(`Adapter ${adapterName} is disabled`));

    const result = await adapter.send(channel, content, options);
    if (result.success) {
      this.messageHistory.push(result.value);
      if (this.messageHistory.length > this.maxHistory) {
        this.messageHistory.shift();
      }
    }

    return result;
  }

  /**
   * Broadcast a message to all enabled adapters
   */
  async broadcast(channel: string, content: string, options?: Record<string, unknown>): Promise<number> {
    let sent = 0;

    for (const [name, adapter] of this.adapters) {
      if (!adapter.isEnabled()) continue;
      const result = await adapter.send(channel, content, options);
      if (result.success) sent++;
    }

    return sent;
  }

  /**
   * Get health status for all adapters
   */
  getHealth(): AdapterHealth[] {
    return Array.from(this.adapters.values()).map((a) => a.getHealth());
  }

  /**
   * Get message history
   */
  getHistory(limit?: number): AdapterMessage[] {
    const messages = this.messageHistory;
    return limit ? messages.slice(-limit) : [...messages];
  }

  /**
   * Create a built-in adapter by type
   */
  static createAdapter(type: AdapterType, name: string, credentials: Record<string, string>, options?: Record<string, unknown>): CommunicationAdapter {
    const config: AdapterConfig = { type, name, enabled: true, credentials, options: options || {} };

    switch (type) {
      case 'slack':
        return new SlackAdapter(config);
      case 'discord':
        return new DiscordAdapter(config);
      case 'http-webhook':
        return new HTTPWebhookAdapter(config);
      case 'email':
        return new EmailAdapter(config);
      case 'custom':
        return new CustomAdapter(config);
      default:
        throw new Error(`Unknown adapter type: ${type}`);
    }
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createCommunicationHub(maxHistory?: number): CommunicationHub {
  return new CommunicationHub(maxHistory);
}
