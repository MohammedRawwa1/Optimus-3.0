// =============================================================================
// MIMO 2.6 — OpenClaw Bridge Plugin
//
// Receives messages from OpenClaw's omnichannel gateway, routes them through
// MIMO 2.6's MoE pipeline (SONA → Q-Learning → Keyword → Cost → Fallback),
// and sends responses back through the appropriate channel.
//
// Also subscribes to EventBus events for proactive notification forwarding.
// =============================================================================

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getApiContext } from '../lib/state.js';
import { globalEventBus, type MimoEvent } from '@optimus/core';
import {
  type OpenClawIncomingMessage,
  type OpenClawOutgoingMessage,
  type OpenClawBridgeConfig,
  type OpenClawBridgeHealth,
  type OpenClawChannel,
  type ChannelAdapterInfo,
  type OpenClawNotificationRule,
  DEFAULT_OPENCLAW_CONFIG,
} from '../types/openclaw.js';

// =============================================================================
// OpenClaw Client
// =============================================================================

class OpenClawClient {
  private config: OpenClawBridgeConfig;
  private channelStats: Map<string, { received: number; sent: number; lastError: string | null }> = new Map();

  constructor(config: OpenClawBridgeConfig) {
    this.config = config;
  }

  private getOrCreateStats(channel: string): { received: number; sent: number; lastError: string | null } {
    if (!this.channelStats.has(channel)) {
      this.channelStats.set(channel, { received: 0, sent: 0, lastError: null });
    }
    return this.channelStats.get(channel)!;
  }

  async sendMessage(msg: OpenClawOutgoingMessage): Promise<boolean> {
    const stats = this.getOrCreateStats(msg.channel);

    try {
      const response = await fetch(`${this.config.gatewayUrl}/api/messages/send`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.config.gatewayApiKey ? { 'Authorization': `Bearer ${this.config.gatewayApiKey}` } : {}),
        },
        body: JSON.stringify({
          channel: msg.channel,
          target: msg.targetId,
          text: msg.text,
          format: msg.format || 'markdown',
          reply_to: msg.replyTo,
          attachments: msg.attachments,
          metadata: msg.metadata,
        }),
        signal: AbortSignal.timeout(15000),
      });

      if (!response.ok) {
        const errText = await response.text().catch(() => 'unknown');
        throw new Error(`OpenClaw API error (${response.status}): ${errText}`);
      }

      stats.sent++;
      return true;
    } catch (err: any) {
      console.error(`[OpenClawBridge] Failed to send to ${msg.channel}:`, err.message);
      stats.lastError = err.message;
      stats.sent++;
      return false;
    }
  }

  async forwardEvent(event: MimoEvent, rule: OpenClawNotificationRule): Promise<void> {
    const template = rule.format || `[${event.type}] ${JSON.stringify(event.data)}`;
    const message = this.interpolateTemplate(template, {
      ...event.data,
      eventType: event.type,
      timestamp: event.timestamp,
      severity: event.severity,
    });

    await this.sendMessage({
      channel: rule.channel,
      targetId: rule.targetId,
      text: message,
      format: 'markdown',
      metadata: { eventType: event.type, forwarded: true },
    });
  }

  private interpolateTemplate(template: string, data: Record<string, unknown>): string {
    return template.replace(/\{(\w+)\}/g, (_, key: string) => {
      const value = data[key];
      return value !== undefined ? String(value) : `{${key}}`;
    });
  }

  recordReceived(channel: string): void {
    this.getOrCreateStats(channel).received++;
  }

  getHealth(): OpenClawBridgeHealth {
    const channels: OpenClawBridgeHealth['channels'] = [];
    for (const [name, stats] of this.channelStats) {
      channels.push({
        name: name as OpenClawChannel,
        messagesReceived: stats.received,
        messagesSent: stats.sent,
        lastError: stats.lastError,
      });
    }
    return {
      connected: true,
      gatewayUrl: this.config.gatewayUrl,
      channels,
      uptime: Date.now(),
      notificationsEnabled: this.config.enableNotifications,
    };
  }
}

// =============================================================================
// Message Processing
// =============================================================================

async function processChannelMessage(
  message: OpenClawIncomingMessage,
  config: OpenClawBridgeConfig
): Promise<string> {
  const ctx = getApiContext();
  const text = message.text.trim();

  if (text.startsWith('/')) {
    return processSlashCommand(text, ctx);
  }

  const suggestion = ctx.pipeline.getSONA().getRoutingSuggestion(text);
  const routeDecision = ctx.pipeline.getQL().route(text);
  const selectedAgent = suggestion.confidence >= 0.6
    ? suggestion.agent
    : routeDecision.route;

  // Execute through agent's fallback chain (primary → secondary → tertiary)
  const result = await ctx.providerExecutor.executeWithFallback(selectedAgent, {
    model: config.defaultModel,
    messages: [
      { role: 'system', content: config.systemPrompt },
      { role: 'user', content: text },
    ],
    maxTokens: 2048,
  }, {
    costController: ctx.cost,
    recordCost: true,
  });

  if (!result.success || !result.response) {
    return `⚠️ Sorry, all model fallbacks failed for agent *${selectedAgent}*: ${result.error || 'Unknown error'}`;
  }

  const response = result.response;
  const modelUsed = response.model || result.modelUsed || config.defaultModel;

  const costStr = response.usage
    ? ((response.usage.promptTokens / 1000000) * 3 + (response.usage.completionTokens / 1000000) * 15).toFixed(4)
    : '?';

  const chainLabel = result.chainUsed === 'primary' ? '🔵' : result.chainUsed === 'secondary' ? '🟡' : '🔴';

  return [
    response.content,
    '',
    `— ${chainLabel} *${selectedAgent}* (${result.modelUsed}, $${costStr}) — ${result.chainUsed} model`,
  ].join('\n');
}

async function processSlashCommand(command: string, ctx: ReturnType<typeof getApiContext>): Promise<string> {
  switch (command.toLowerCase()) {
    case '/swarm status':
    case '/status': {
      const metrics = ctx.swarm.getMetrics();
      const agentMetrics = ctx.swarm.getAgentRegistry().getMetrics();
      return [
        '## Swarm Status 🟢',
        '',
        '| Metric | Value |',
        '|--------|-------|',
        `| Agents Online | ${agentMetrics.activeAgents}/${agentMetrics.totalAgents} |`,
        `| Tasks | ${metrics.completedTasks} completed, ${metrics.failedTasks} failed |`,
        `| Avg Latency | ${metrics.averageCompletionTime.toFixed(0)}ms |`,
        `| Uptime | ${Math.floor(ctx.observability.getSystemMonitor().getHealth().uptime / 1000 / 60)}m |`,
        '',
        'Use `/agents` to list available agents.',
      ].join('\n');
    }

    case '/agents':
    case '/agents list': {
      const agents = ctx.swarm.getAgentRegistry().listAgents();
      const lines = ['## Available Agents 🤖', ''];
      for (const a of agents) {
        const def = ctx.swarm.getAgentRegistry().getDefinition(a.id);
        lines.push(`- **${def?.name || a.id}** (${a.status}) — ${def?.description || ''}`);
      }
      return lines.join('\n');
    }

    case '/cost':
    case '/cost dashboard': {
      const dashboard = ctx.cost.getDashboardSnapshot();
      const lines = [
        '## Cost Dashboard 💰',
        '',
        '| Period | Cost |',
        '|--------|------|',
        `| Total (30d) | $${dashboard.totalCost.toFixed(2)} |`,
        `| Projected Monthly | $${dashboard.projectedCost.toFixed(2)} |`,
        '',
        '**Top Spenders:**',
        ...dashboard.topSpenders.slice(0, 3).map((s) => `- ${s.agentId}: $${s.cost.toFixed(2)} (${s.requests} calls)`),
        '',
        ...dashboard.budgetStatus.map((b) => `- ${b.name}: ${b.pct.toFixed(0)}% of $${b.budget.toFixed(2)} budget`),
      ];
      return lines.join('\n');
    }

    case '/metrics':
    case '/perf': {
      const health = ctx.observability.getSystemMonitor().getHealth();
      const costSummary = ctx.cost.getGlobalSummary(3600000);
      return [
        '## System Metrics 📊',
        '',
        '| Metric | Value |',
        '|--------|-------|',
        `| Status | ${health.status} |`,
        `| Errors (1m) | ${health.errorsLastMinute} |`,
        `| Avg Latency | ${health.averageResponseTime.toFixed(1)}ms |`,
        `| Memory | ${health.memoryUsage.toFixed(0)}MB |`,
        `| Cost (1h) | $${costSummary.totalCost.toFixed(4)} |`,
      ].join('\n');
    }

    case '/help': {
      return [
        '## MIMO 2.6 Commands 📋',
        '',
        'Just send a message and I\'ll route it to the best agent!',
        '',
        '**Commands:**',
        '- `/status` — Swarm health',
        '- `/agents` — List all agents',
        '- `/cost` — Cost dashboard',
        '- `/metrics` — System metrics',
        '- `/help` — This message',
      ].join('\n');
    }

    default:
      return `Unknown command: \`${command}\`. Try \`/help\` for available commands.`;
  }
}

// =============================================================================
// Notification Matching
// =============================================================================

function matchesRule(event: MimoEvent, rule: OpenClawNotificationRule): boolean {
  const matchesType = rule.eventTypes.some((type) => {
    if (type.endsWith('*')) {
      return event.type.startsWith(type.slice(0, -1));
    }
    return event.type === type;
  });
  if (!matchesType) return false;

  if (rule.filter && event.data) {
    const data = event.data;
    return Object.values(data).some((v) => String(v).includes(rule.filter!));
  }
  return true;
}

// =============================================================================
// Notification Manager
// =============================================================================

class NotificationManager {
  private client: OpenClawClient;
  private rules: OpenClawNotificationRule[];
  private unsubscribers: Array<() => void> = [];
  private enabled: boolean;

  constructor(client: OpenClawClient, rules: OpenClawNotificationRule[], enabled: boolean) {
    this.client = client;
    this.rules = rules;
    this.enabled = enabled;
  }

  start(): void {
    if (!this.enabled || this.unsubscribers.length > 0) return;

    // Always use a single wildcard subscription — simplest and catches all patterns
    this.unsubscribers.push(
      globalEventBus.onAny(async (event) => {
        for (const rule of this.rules) {
          if (matchesRule(event, rule)) {
            await this.client.forwardEvent(event, rule);
          }
        }
      })
    );
  }

  stop(): void {
    for (const unsub of this.unsubscribers) {
      unsub();
    }
    this.unsubscribers = [];
  }

  updateRules(rules: OpenClawNotificationRule[], enabled: boolean): void {
    this.stop();
    this.rules = rules;
    this.enabled = enabled;
    this.start();
  }
}

// =============================================================================
// Fastify Plugin
// =============================================================================

export function registerOpenClawBridge(
  app: FastifyInstance,
  config?: Partial<OpenClawBridgeConfig>
): void {
  const bridgeConfig: OpenClawBridgeConfig = { ...DEFAULT_OPENCLAW_CONFIG, ...config };
  const client = new OpenClawClient(bridgeConfig);
  const notificationManager = new NotificationManager(client, bridgeConfig.notificationRules, bridgeConfig.enableNotifications);

  notificationManager.start();

  // POST /api/v1/openclaw/incoming
  app.post('/api/v1/openclaw/incoming', async (
    request: FastifyRequest<{ Body: OpenClawIncomingMessage }>,
    reply: FastifyReply
  ) => {
    const incoming = request.body;
    client.recordReceived(incoming.channel);

    app.log.info({ channel: incoming.channel, userId: incoming.userId }, '[OpenClawBridge] Message received');

    // Fire-and-forget: send 202 immediately, process async
    reply.status(202).send({
      success: true,
      message: 'Message received and processing',
      messageId: incoming.id,
    });

    // Process in background — don't await to free up the handler
    processChannelMessage(incoming, bridgeConfig)
      .then(async (responseText) => {
        await client.sendMessage({
          channel: incoming.channel,
          targetId: incoming.conversationId || incoming.userId,
          text: responseText,
          format: 'markdown',
          replyTo: incoming.id,
          metadata: { processedBy: 'mimo-2.5' },
        });
      })
      .catch(async (err: Error) => {
        app.log.error({ err, channel: incoming.channel }, '[OpenClawBridge] Processing error');
        await client.sendMessage({
          channel: incoming.channel,
          targetId: incoming.conversationId || incoming.userId,
          text: `⚠️ Sorry, I encountered an error: ${err.message}`,
          format: 'markdown',
          replyTo: incoming.id,
        });
      });
  });

  // POST /api/v1/openclaw/send
  app.post('/api/v1/openclaw/send', async (
    request: FastifyRequest<{ Body: OpenClawOutgoingMessage }>,
    reply: FastifyReply
  ) => {
    const outgoing = request.body;
    const sent = await client.sendMessage(outgoing);
    reply.status(sent ? 200 : 502).send({ success: sent, channel: outgoing.channel });
  });

  // POST /api/v1/openclaw/config
  app.post('/api/v1/openclaw/config', async (
    request: FastifyRequest<{ Body: Partial<OpenClawBridgeConfig> }>,
    reply: FastifyReply
  ) => {
    const update = request.body;
    if (update.gatewayUrl) bridgeConfig.gatewayUrl = update.gatewayUrl;
    if (update.gatewayApiKey !== undefined) bridgeConfig.gatewayApiKey = update.gatewayApiKey;
    if (update.defaultModel) bridgeConfig.defaultModel = update.defaultModel;
    if (update.systemPrompt) bridgeConfig.systemPrompt = update.systemPrompt;
    if (update.enableNotifications !== undefined || update.notificationRules) {
      const enabled = update.enableNotifications ?? bridgeConfig.enableNotifications;
      const rules = update.notificationRules ?? bridgeConfig.notificationRules;
      bridgeConfig.enableNotifications = enabled;
      bridgeConfig.notificationRules = rules;
      notificationManager.updateRules(rules, enabled);
    }
    reply.send({ success: true, message: 'OpenClaw bridge configuration updated' });
  });

  // GET /api/v1/openclaw/health
  app.get('/api/v1/openclaw/health', async (_request, reply) => {
    const health = client.getHealth();
    reply.send({ success: true, data: health });
  });

  // GET /api/v1/openclaw/channels
  app.get('/api/v1/openclaw/channels', async (_request, reply) => {
    const ctx = getApiContext();
    const adapters = ctx.communication.listAdapters();
    const health = client.getHealth();

    const channels: ChannelAdapterInfo[] = health.channels.map((ch) => {
      const matchingAdapter = adapters.find((a) => a.config.type === ch.name);
      return {
        channel: ch.name,
        name: matchingAdapter?.config.name || ch.name,
        enabled: matchingAdapter?.isEnabled() ?? true,
        connected: ch.lastError === null,
        lastError: ch.lastError,
        messagesIn: ch.messagesReceived,
        messagesOut: ch.messagesSent,
      };
    });

    reply.send({ success: true, data: channels });
  });

  // Cleanup
  app.addHook('onClose', async () => {
    notificationManager.stop();
    app.log.info('[OpenClawBridge] Notification manager stopped');
  });

  app.log.info({ gatewayUrl: bridgeConfig.gatewayUrl }, '[OpenClawBridge] Plugin registered');
}
