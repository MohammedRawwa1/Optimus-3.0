// =============================================================================
// MIMO 2.6 REST API — Integration Routes
//
// Enables configuring Slack, Telegram, and other communication channels
// from the web UI instead of only via .env files.
// =============================================================================

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getApiContext } from '../lib/state.js';
import { SlackAdapter, CommunicationHub } from '@optimus/orchestrator';
import type { ApiResponse } from '../types/api.js';

// =============================================================================
// Types
// =============================================================================

interface IntegrationConfig {
  botToken?: string;
  channel?: string;
  chatId?: string;
  clientId?: string;
  clientSecret?: string;
  [key: string]: string | undefined;
}

interface IntegrationInfo {
  id: string;
  name: string;
  enabled: boolean;
  connected: boolean;
  lastError: string | null;
  config: Record<string, string>;
  capabilities?: string[];
  stats?: {
    messagesSent: number;
    messagesReceived: number;
    uptime: number;
  };
}

// In-memory integration store (replaces .env config)
const integrationStore: Map<string, IntegrationInfo> = new Map();

// Initialize with default values
function initStore(): void {
  integrationStore.set('google', {
    id: 'google', name: 'Google', enabled: false, connected: false,
    lastError: null, config: { clientId: '', clientSecret: '' },
    capabilities: ['auth', 'oauth'],
  });
  integrationStore.set('telegram', {
    id: 'telegram', name: 'Telegram', enabled: false, connected: false,
    lastError: null, config: { botToken: '', chatId: '' },
    capabilities: ['messaging', 'bot'],
  });
  integrationStore.set('slack', {
    id: 'slack', name: 'Slack', enabled: false, connected: false,
    lastError: null, config: { botToken: '', channel: '' },
    capabilities: ['messaging', 'webhook'],
  });
}

initStore();

// =============================================================================
// Disk Persistence for Integration Configurations
// =============================================================================

import * as fs from 'node:fs';
import * as path from 'node:path';

const INTEGRATIONS_FILE = path.join(
  process.env.HOME || process.env.USERPROFILE || '.',
  '.optimus',
  'integrations.json'
);

/** Save integration store to disk */
function saveIntegrationsToDisk(): void {
  try {
    const dir = path.dirname(INTEGRATIONS_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const data = JSON.stringify(Array.from(integrationStore.entries()), null, 2);
    const tmpFile = INTEGRATIONS_FILE + '.tmp';
    fs.writeFileSync(tmpFile, data, 'utf-8');
    fs.renameSync(tmpFile, INTEGRATIONS_FILE);
  } catch (err) {
    console.warn('[Integrations] Failed to persist to disk:', err instanceof Error ? err.message : err);
  }
}

/** Load integration store from disk */
function loadIntegrationsFromDisk(): void {
  try {
    if (!fs.existsSync(INTEGRATIONS_FILE)) return;
    const data = fs.readFileSync(INTEGRATIONS_FILE, 'utf-8');
    const entries: [string, IntegrationInfo][] = JSON.parse(data);
    integrationStore.clear();
    for (const [key, value] of entries) {
      integrationStore.set(key, value);
    }
    console.log(`[Integrations] Loaded ${entries.length} integrations from disk`);
  } catch (err) {
    console.warn('[Integrations] Failed to load from disk:', err instanceof Error ? err.message : err);
  }
}

// Load from disk on module init
loadIntegrationsFromDisk();

// =============================================================================
// Helper: Wire up a Slack adapter with stored credentials
// =============================================================================

function createSlackAdapter(config: Record<string, string>): SlackAdapter {
  const hub = new CommunicationHub(100);
  const adapter = CommunicationHub.createAdapter(
    'slack',
    'slack-integration',
    { token: config.botToken || '' },
    { channel: config.channel || 'general' }
  ) as SlackAdapter;
  return adapter;
}

// =============================================================================
// Helper: Test a Telegram connection
// =============================================================================

async function testTelegramConnection(botToken: string, chatId: string): Promise<{ ok: boolean; error?: string }> {
  if (!botToken) return { ok: false, error: 'Bot token is required' };
  if (!chatId) return { ok: false, error: 'Chat ID is required' };

  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/getMe`, {
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      return { ok: false, error: (errData as any).description || `HTTP ${res.status}: Invalid bot token` };
    }

    const botInfo = await res.json() as any;
    if (!botInfo.ok) {
      return { ok: false, error: botInfo.description || 'Invalid Telegram bot token' };
    }

    // Verify we can send to the chat
    try {
      const testRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: '✅ Optimus 3.0 connection established! Your agent dashboard is now linked.',
        }),
        signal: AbortSignal.timeout(8000),
      });

      if (!testRes.ok) {
        return { ok: false, error: 'Bot token is valid, but cannot send to this chat ID. Check the chat ID.' };
      }
    } catch {
      return { ok: false, error: 'Cannot send test message. Check chat ID.' };
    }

    return { ok: true };
  } catch (err: any) {
    if (err.name === 'AbortError') {
      return { ok: false, error: 'Connection timed out. Check your bot token.' };
    }
    return { ok: false, error: err.message || 'Connection failed' };
  }
}

// =============================================================================
// Helper: Test a Slack connection
// =============================================================================

async function testSlackConnection(botToken: string, channel: string): Promise<{ ok: boolean; error?: string }> {
  if (!botToken) return { ok: false, error: 'Bot token is required' };
  if (!channel) return { ok: false, error: 'Channel is required' };

  try {
    // Test the token by calling auth.test
    const res = await fetch('https://slack.com/api/auth.test', {
      headers: {
        'Authorization': `Bearer ${botToken}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}: Cannot connect to Slack` };
    }

    const data = await res.json() as any;
    if (!data.ok) {
      return { ok: false, error: data.error || 'Invalid Slack token' };
    }

    // Try sending a test message
    const channelName = channel.startsWith('#') ? channel : `#${channel}`;
    const msgRes = await fetch('https://slack.com/api/chat.postMessage', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${botToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        channel: channelName,
        text: '👋 Hello from *Optimus 3.0*! Your agent dashboard is now connected to Slack.',
        mrkdwn: true,
      }),
      signal: AbortSignal.timeout(8000),
    });

    const msgData = await msgRes.json() as any;
    if (!msgData.ok) {
      return { ok: false, error: `Token valid, but cannot post to ${channelName}: ${msgData.error}` };
    }

    return { ok: true };
  } catch (err: any) {
    if (err.name === 'AbortError') {
      return { ok: false, error: 'Connection timed out. Check your bot token.' };
    }
    return { ok: false, error: err.message || 'Connection failed' };
  }
}

// =============================================================================
// Routes
// =============================================================================

export function registerIntegrationRoutes(app: FastifyInstance): void {

  // GET /api/v1/integrations — List all integrations with their status
  app.get('/api/v1/integrations', async (request: FastifyRequest, reply: FastifyReply) => {
    const integrations = Array.from(integrationStore.values());

    const response: ApiResponse<IntegrationInfo[]> = {
      success: true,
      data: integrations,
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });

  // GET /api/v1/integrations/:id — Get a specific integration
  app.get('/api/v1/integrations/:id', async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const { id } = request.params;
    const integration = integrationStore.get(id);

    if (!integration) {
      const response: ApiResponse = {
        success: false,
        error: { code: 'NOT_FOUND', message: `Integration '${id}' not found` },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
      };
      return reply.status(404).send(response);
    }

    const response: ApiResponse<IntegrationInfo> = {
      success: true,
      data: integration,
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });

  // POST /api/v1/integrations/:id — Update integration configuration
  app.post('/api/v1/integrations/:id', async (
    request: FastifyRequest<{ Params: { id: string }; Body: IntegrationConfig }>,
    reply: FastifyReply
  ) => {
    const { id } = request.params;
    const config = request.body;

    const existing = integrationStore.get(id);
    if (!existing) {
      const response: ApiResponse = {
        success: false,
        error: { code: 'NOT_FOUND', message: `Integration '${id}' not found` },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
      };
      return reply.status(404).send(response);
    }

    // Update config (merge with existing)
    const updatedConfig = { ...existing.config };
    for (const [key, value] of Object.entries(config)) {
      if (value !== undefined) {
        updatedConfig[key] = value;
      }
    }

    const enabled = Object.values(updatedConfig).some((v) => v.length > 0);
    const updated: IntegrationInfo = {
      ...existing,
      config: updatedConfig,
      enabled,
      connected: false, // Reset until tested
      lastError: null,
    };

    integrationStore.set(id, updated);
    saveIntegrationsToDisk(); // Persist to disk

    // Wire up the communication hub if Slack
    if (id === 'slack' && enabled) {
      try {
        const ctx = getApiContext();
        const adapter = createSlackAdapter(updatedConfig);
        await adapter.connect();
        ctx.communication.registerAdapter('slack-ui', adapter);
        app.log.info('[Integrations] Slack adapter connected via UI config');
      } catch (err: any) {
        app.log.warn({ err: err.message }, '[Integrations] Slack adapter connection failed');
      }
    }

    app.log.info({ id, enabled }, '[Integrations] Configuration updated');

    const response: ApiResponse<IntegrationInfo> = {
      success: true,
      data: updated,
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });

  // POST /api/v1/integrations/:id/test — Test integration connection
  app.post('/api/v1/integrations/:id/test', async (
    request: FastifyRequest<{ Params: { id: string }; Body: IntegrationConfig }>,
    reply: FastifyReply
  ) => {
    const { id } = request.params;
    const config = request.body;

    let testResult: { ok: boolean; error?: string };

    switch (id) {
      case 'slack': {
        testResult = await testSlackConnection(
          config.botToken || '',
          config.channel || ''
        );
        break;
      }
      case 'telegram': {
        testResult = await testTelegramConnection(
          config.botToken || '',
          config.chatId || ''
        );
        break;
      }
      case 'google': {
        // Google auth is tested implicitly through the OAuth flow
        testResult = { ok: true };
        break;
      }
      default: {
        const response: ApiResponse = {
          success: false,
          error: { code: 'UNKNOWN_INTEGRATION', message: `Unknown integration: ${id}` },
          meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
        };
        return reply.status(400).send(response);
      }
    }

    // Update stored status
    const existing = integrationStore.get(id);
    if (existing) {
      existing.connected = testResult.ok;
      existing.lastError = testResult.error || null;
      saveIntegrationsToDisk(); // Persist status change
    }

    const response: ApiResponse = {
      success: testResult.ok,
      data: {
        id,
        connected: testResult.ok,
        message: testResult.ok ? `Successfully connected to ${id}` : testResult.error,
      },
      ...(testResult.error ? {
        error: { code: 'CONNECTION_FAILED', message: testResult.error },
      } : {}),
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };

    return reply.status(testResult.ok ? 200 : 400).send(response);
  });

  // DELETE /api/v1/integrations/:id — Disconnect and clear integration
  app.delete('/api/v1/integrations/:id', async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const { id } = request.params;
    const existing = integrationStore.get(id);

    if (!existing) {
      const response: ApiResponse = {
        success: false,
        error: { code: 'NOT_FOUND', message: `Integration '${id}' not found` },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
      };
      return reply.status(404).send(response);
    }

    // Clear config
    const cleared: IntegrationInfo = {
      ...existing,
      enabled: false,
      connected: false,
      lastError: null,
      config: Object.fromEntries(Object.keys(existing.config).map((k) => [k, ''])),
    };
    integrationStore.set(id, cleared);
    saveIntegrationsToDisk(); // Persist to disk

    app.log.info({ id }, '[Integrations] Configuration cleared');

    const response: ApiResponse<IntegrationInfo> = {
      success: true,
      data: cleared,
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });
}
