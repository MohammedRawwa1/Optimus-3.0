/**
 * Gateway Adapters — deliver agent output to messaging surfaces.
 *
 * Each adapter is one implementation of a common seam (`send`), configured only
 * when its credentials are present — a missing token means the adapter is not
 * created, and consumers fail closed rather than silently dropping a message.
 * HTTP is injected so adapters are testable without hitting real services.
 */

export interface OutboundMessage {
  text: string;
  /** Adapter-specific destination (chat id, channel). Overrides the default. */
  channel?: string;
  /** Optional metadata forwarded where the platform supports it. */
  meta?: Record<string, unknown>;
}

export interface GatewaySendResult {
  ok: boolean;
  adapter: string;
  error?: string;
  status?: number;
}

export interface GatewayAdapter {
  readonly id: string;
  send(message: OutboundMessage): Promise<GatewaySendResult>;
}

export interface TelegramConfig {
  botToken: string;
  chatId?: string;
}
export interface GatewayWebhookConfig {
  webhookUrl: string;
}

const DEFAULT_TIMEOUT_MS = 10_000;

async function postJson(
  url: string,
  body: unknown,
  fetchImpl: typeof fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<{ ok: boolean; status: number; error?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    return { ok: res.ok, status: res.status, ...(res.ok ? {} : { error: `HTTP ${res.status}` }) };
  } catch (err) {
    return { ok: false, status: 0, error: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timer);
  }
}

export function createTelegramAdapter(config: TelegramConfig, fetchImpl: typeof fetch = fetch): GatewayAdapter {
  return {
    id: 'telegram',
    async send(message) {
      const chatId = message.channel ?? config.chatId;
      if (!chatId) return { ok: false, adapter: 'telegram', error: 'no chat id configured' };
      const result = await postJson(
        `https://api.telegram.org/bot${config.botToken}/sendMessage`,
        { chat_id: chatId, text: message.text, disable_web_page_preview: true },
        fetchImpl,
      );
      return { adapter: 'telegram', ...result };
    },
  };
}

export function createDiscordAdapter(config: GatewayWebhookConfig, fetchImpl: typeof fetch = fetch): GatewayAdapter {
  return {
    id: 'discord',
    async send(message) {
      const result = await postJson(config.webhookUrl, { content: message.text }, fetchImpl);
      return { adapter: 'discord', ...result };
    },
  };
}

export function createSlackAdapter(config: GatewayWebhookConfig, fetchImpl: typeof fetch = fetch): GatewayAdapter {
  return {
    id: 'slack',
    async send(message) {
      const result = await postJson(config.webhookUrl, { text: message.text }, fetchImpl);
      return { adapter: 'slack', ...result };
    },
  };
}

/** A registry of the gateway adapters currently in play. */
export class GatewayRegistry {
  private adapters: Map<string, GatewayAdapter> = new Map();

  register(adapter: GatewayAdapter): () => void {
    this.adapters.set(adapter.id, adapter);
    return () => { this.adapters.delete(adapter.id); };
  }

  get(id: string): GatewayAdapter | undefined {
    return this.adapters.get(id);
  }

  list(): string[] {
    return [...this.adapters.keys()];
  }

  async send(id: string, message: OutboundMessage): Promise<GatewaySendResult> {
    const adapter = this.adapters.get(id);
    if (!adapter) return { ok: false, adapter: id, error: `unknown gateway: ${id}` };
    return adapter.send(message);
  }

  /** Send to every registered adapter; returns per-adapter results. */
  async broadcast(message: OutboundMessage): Promise<GatewaySendResult[]> {
    return Promise.all([...this.adapters.values()].map((a) => a.send(message)));
  }
}

/**
 * Build a registry from environment variables. Only adapters with credentials
 * are created; the rest are simply absent.
 */
export function createGatewaysFromEnv(fetchImpl: typeof fetch = fetch): GatewayRegistry {
  const registry = new GatewayRegistry();
  if (process.env.OPTIMUS_TELEGRAM_BOT_TOKEN) {
    registry.register(
      createTelegramAdapter(
        { botToken: process.env.OPTIMUS_TELEGRAM_BOT_TOKEN, chatId: process.env.OPTIMUS_TELEGRAM_CHAT_ID },
        fetchImpl,
      ),
    );
  }
  if (process.env.OPTIMUS_DISCORD_WEBHOOK_URL) {
    registry.register(createDiscordAdapter({ webhookUrl: process.env.OPTIMUS_DISCORD_WEBHOOK_URL }, fetchImpl));
  }
  if (process.env.OPTIMUS_SLACK_WEBHOOK_URL) {
    registry.register(createSlackAdapter({ webhookUrl: process.env.OPTIMUS_SLACK_WEBHOOK_URL }, fetchImpl));
  }
  return registry;
}
