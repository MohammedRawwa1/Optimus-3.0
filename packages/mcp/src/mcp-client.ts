/**
 * MCP Client — MIMO 2.7
 *
 * Connects MIMO to *external* Model Context Protocol servers, the missing
 * half of the protocol in 2.6 (which only implemented the server side).
 *
 * Two transports are supported:
 *   - stdio  — spawn a child process (e.g. `python rag_server.py`, `npx -y @x/y`)
 *              and speak newline-delimited JSON-RPC over its stdin/stdout.
 *   - http   — POST JSON-RPC to a streamable-HTTP MCP endpoint (JSON or SSE reply).
 *
 * Discovered tools are namespaced as `<serverId>__<toolName>` and registered
 * on the shared MCPServer, so agents and the REST API can call remote tools
 * exactly like local ones.
 */

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import * as readline from 'node:readline';
import { EventBus, globalEventBus } from '@optimus/core';
import type { MCPServer } from './mcp-server.js';

// =============================================================================
// Types
// =============================================================================

export type ExternalMCPTransport = 'stdio' | 'http';

export interface MCPServerConnectionConfig {
  /** Unique id (also the tool namespace prefix). */
  id: string;
  /** Human label shown in the UI. */
  name?: string;
  transport: ExternalMCPTransport;
  // stdio
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  shell?: boolean;
  // http
  url?: string;
  headers?: Record<string, string>;
  // shared
  enabled?: boolean;
  timeoutMs?: number;
}

export interface ExternalMCPTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface ExternalMCPServerInfo {
  id: string;
  name: string;
  transport: ExternalMCPTransport;
  connected: boolean;
  enabled: boolean;
  toolCount: number;
  tools: string[];
  lastError: string | null;
  command?: string;
  url?: string;
}

interface JsonRpcMessage {
  jsonrpc?: '2.0';
  id?: number | string;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

const PROTOCOL_VERSION = '2024-11-05';
const DEFAULT_TIMEOUT_MS = 30000;

// =============================================================================
// MCPClient
// =============================================================================

export class MCPClient {
  readonly config: MCPServerConnectionConfig;
  private child: ChildProcessWithoutNullStreams | null = null;
  private rl: readline.Interface | null = null;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
  private connected = false;
  private lastError: string | null = null;
  private tools: ExternalMCPTool[] = [];
  private sessionId: string | null = null;

  constructor(config: MCPServerConnectionConfig) {
    this.config = config;
  }

  get isConnected(): boolean {
    return this.connected;
  }

  get toolsList(): ExternalMCPTool[] {
    return this.tools;
  }

  get error(): string | null {
    return this.lastError;
  }

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  async connect(): Promise<void> {
    if (this.config.transport === 'stdio') {
      await this.connectStdio();
    } else {
      await this.connectHttp();
    }
    this.connected = true;
    await this.handshake();
  }

  private async connectStdio(): Promise<void> {
    if (!this.config.command) throw new Error(`MCP server "${this.config.id}" is missing a command`);
    const child = spawn(this.config.command, this.config.args ?? [], {
      cwd: this.config.cwd,
      env: { ...process.env, ...(this.config.env ?? {}) },
      shell: this.config.shell ?? process.platform === 'win32',
      stdio: ['pipe', 'pipe', 'pipe'],
    }) as ChildProcessWithoutNullStreams;

    this.child = child;
    this.rl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
    this.rl.on('line', (line) => this.handleLine(line));
    child.stderr.on('data', (chunk) => {
      const text = chunk.toString().trim();
      if (text) globalEventBus.emit(EventBus.createEvent('system:info', 'mcp-client', { server: this.config.id, stderr: text.slice(0, 500) }));
    });
    child.on('exit', (code) => {
      this.connected = false;
      this.rejectAll(new Error(`MCP server "${this.config.id}" exited with code ${code}`));
    });
    child.on('error', (err) => {
      this.lastError = err.message;
      this.connected = false;
      this.rejectAll(err);
    });
  }

  private async connectHttp(): Promise<void> {
    if (!this.config.url) throw new Error(`MCP server "${this.config.id}" is missing a url`);
  }

  async close(): Promise<void> {
    this.rejectAll(new Error('MCP client closed'));
    this.rl?.close();
    this.rl = null;
    if (this.child) {
      try { this.child.kill(); } catch { /* already dead */ }
      this.child = null;
    }
    this.connected = false;
  }

  private rejectAll(err: Error): void {
    for (const [, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(err);
    }
    this.pending.clear();
  }

  // ---------------------------------------------------------------------------
  // JSON-RPC
  // ---------------------------------------------------------------------------

  private handleLine(line: string): void {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg: JsonRpcMessage;
    try {
      msg = JSON.parse(trimmed) as JsonRpcMessage;
    } catch {
      return; // non-JSON noise on stdout
    }
    if (msg.id === undefined) return; // notification
    const id = typeof msg.id === 'string' ? Number(msg.id) : msg.id;
    const entry = this.pending.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.pending.delete(id);
    if (msg.error) entry.reject(new Error(`${msg.error.code}: ${msg.error.message}`));
    else entry.resolve(msg.result);
  }

  private async send(method: string, params: Record<string, unknown>): Promise<unknown> {
    if (this.config.transport === 'http') return this.sendHttp(method, params);

    if (!this.child || !this.child.stdin.writable) throw new Error(`MCP server "${this.config.id}" is not connected`);
    const id = this.nextId++;
    const payload: JsonRpcMessage = { jsonrpc: '2.0', id, method, params };
    const timeoutMs = this.config.timeoutMs ?? DEFAULT_TIMEOUT_MS;

    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP request "${method}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.child!.stdin.write(JSON.stringify(payload) + '\n', (err) => {
        if (err) {
          clearTimeout(timer);
          this.pending.delete(id);
          reject(err);
        }
      });
    });
  }

  private async sendHttp(method: string, params: Record<string, unknown>): Promise<unknown> {
    const id = this.nextId++;
    const timeoutMs = this.config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(this.config.url!, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          ...(this.sessionId ? { 'Mcp-Session-Id': this.sessionId } : {}),
          ...(this.config.headers ?? {}),
        },
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
        signal: controller.signal,
      });
      const session = res.headers.get('mcp-session-id');
      if (session) this.sessionId = session;

      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`MCP HTTP ${res.status}: ${body.slice(0, 200)}`);
      }

      const contentType = res.headers.get('content-type') ?? '';
      if (contentType.includes('text/event-stream')) {
        return await this.parseSseResponse(res, id);
      }

      const data = (await res.json()) as JsonRpcMessage;
      if (data.error) throw new Error(`${data.error.code}: ${data.error.message}`);
      return data.result;
    } finally {
      clearTimeout(timer);
    }
  }

  private async parseSseResponse(res: Response, wantedId: number): Promise<unknown> {
    const reader = res.body?.getReader();
    if (!reader) throw new Error('MCP HTTP returned no body');
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() ?? '';
      for (const part of parts) {
        for (const line of part.split('\n')) {
          if (!line.startsWith('data:')) continue;
          const json = line.slice(5).trim();
          if (!json) continue;
          try {
            const msg = JSON.parse(json) as JsonRpcMessage;
            if (msg.id === wantedId || msg.id === undefined) {
              if (msg.error) throw new Error(`${msg.error.code}: ${msg.error.message}`);
              if (msg.result !== undefined) return msg.result;
            }
          } catch (err) {
            if (err instanceof Error && err.message.includes(':')) throw err;
          }
        }
      }
    }
    return undefined;
  }

  private async notify(method: string, params: Record<string, unknown> = {}): Promise<void> {
    if (this.config.transport !== 'stdio' || !this.child?.stdin.writable) return;
    this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }

  private async handshake(): Promise<void> {
    const result = (await this.send('initialize', {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: { tools: {}, resources: {}, prompts: {} },
      clientInfo: { name: 'mimo-2.7', version: '0.3.0' },
    })) as { protocolVersion?: string; serverInfo?: unknown } | undefined;

    await this.notify('notifications/initialized');
    globalEventBus.emit(
      EventBus.createEvent('system:info', 'mcp-client', {
        server: this.config.id,
        action: 'connected',
        protocolVersion: result?.protocolVersion ?? PROTOCOL_VERSION,
      }),
    );
  }

  // ---------------------------------------------------------------------------
  // Tool operations
  // ---------------------------------------------------------------------------

  async listTools(): Promise<ExternalMCPTool[]> {
    const result = (await this.send('tools/list', {})) as { tools?: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }> } | undefined;
    this.tools = (result?.tools ?? []).map((t) => ({
      name: t.name,
      description: t.description ?? '',
      inputSchema: t.inputSchema ?? { type: 'object', properties: {} },
    }));
    return this.tools;
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const result = (await this.send('tools/call', { name, arguments: args })) as {
      content?: Array<{ type: string; text?: string }>;
      isError?: boolean;
    } | undefined;

    const text = (result?.content ?? [])
      .filter((c) => c.type === 'text' && c.text)
      .map((c) => c.text)
      .join('\n');

    return {
      server: this.config.id,
      tool: name,
      isError: result?.isError ?? false,
      content: text || result,
    };
  }
}

// =============================================================================
// ExternalMCPManager — manage + register remote servers
// =============================================================================

export interface ExternalMCPManagerConfig {
  /** Shared MCPServer whose tool registry receives the remote tools. */
  server: MCPServer;
  /** JSON persistence path (default ~/.optimus/mcp-servers.json). */
  persistPath?: string | null;
}

export class ExternalMCPManager {
  private server: MCPServer;
  private clients: Map<string, MCPClient> = new Map();
  private configs: Map<string, MCPServerConnectionConfig> = new Map();
  private persistPath: string | null;

  constructor(config: ExternalMCPManagerConfig) {
    this.server = config.server;
    this.persistPath = config.persistPath === undefined ? null : config.persistPath;
  }

  async load(): Promise<void> {
    if (!this.persistPath) return;
    const fs = await import('node:fs');
    try {
      if (!fs.existsSync(this.persistPath)) return;
      const raw = JSON.parse(fs.readFileSync(this.persistPath, 'utf-8')) as MCPServerConnectionConfig[];
      for (const cfg of raw) {
        this.configs.set(cfg.id, cfg);
        if (cfg.enabled !== false) {
          await this.addServer(cfg).catch(() => { /* keep going, mark error */ });
        }
      }
    } catch {
      /* corrupt or missing — start fresh */
    }
  }

  async save(): Promise<void> {
    if (!this.persistPath) return;
    const fs = await import('node:fs');
    const path = await import('node:path');
    try {
      fs.mkdirSync(path.dirname(this.persistPath), { recursive: true });
      fs.writeFileSync(this.persistPath, JSON.stringify(Array.from(this.configs.values()), null, 2), 'utf-8');
    } catch {
      /* non-fatal */
    }
  }

  /** Connect a server, discover its tools, and register them namespaced. */
  async addServer(config: MCPServerConnectionConfig): Promise<ExternalMCPServerInfo> {
    const existing = this.clients.get(config.id);
    if (existing) await existing.close();

    const client = new MCPClient(config);
    this.clients.set(config.id, client);
    this.configs.set(config.id, config);

    try {
      await client.connect();
      const tools = await client.listTools();
      this.registerTools(config.id, client, tools);
    } catch (err) {
      globalEventBus.emit(
        EventBus.createEvent('system:warn', 'mcp-client', {
          server: config.id,
          message: `Failed to connect: ${err instanceof Error ? err.message : String(err)}`,
        }),
      );
    }

    await this.save();
    return this.describe(config.id);
  }

  private registerTools(serverId: string, client: MCPClient, tools: ExternalMCPTool[]): void {
    for (const tool of tools) {
      const namespaced = `${serverId}__${tool.name}`;
      this.server.registerTool({
        name: namespaced,
        description: `[${serverId}] ${tool.description}`,
        inputSchema: tool.inputSchema,
        handler: (args) => client.callTool(tool.name, args),
      });
    }
  }

  private unregisterTools(serverId: string): void {
    const prefix = `${serverId}__`;
    for (const tool of this.server.listTools()) {
      if (tool.name.startsWith(prefix)) this.server.unregisterTool(tool.name);
    }
  }

  async removeServer(id: string): Promise<boolean> {
    const client = this.clients.get(id);
    if (!client) return false;
    this.unregisterTools(id);
    await client.close();
    this.clients.delete(id);
    this.configs.delete(id);
    await this.save();
    return true;
  }

  async reconnect(id: string): Promise<ExternalMCPServerInfo> {
    const cfg = this.configs.get(id);
    if (!cfg) throw new Error(`Unknown MCP server: ${id}`);
    return this.addServer(cfg);
  }

  describe(id: string): ExternalMCPServerInfo {
    const cfg = this.configs.get(id);
    const client = this.clients.get(id);
    const tools = client?.toolsList ?? [];
    return {
      id,
      name: cfg?.name ?? id,
      transport: cfg?.transport ?? 'stdio',
      connected: client?.isConnected ?? false,
      enabled: cfg?.enabled !== false,
      toolCount: tools.length,
      tools: tools.map((t) => t.name),
      lastError: client?.error ?? null,
      command: cfg?.command,
      url: cfg?.url,
    };
  }

  listServers(): ExternalMCPServerInfo[] {
    return Array.from(this.configs.keys()).map((id) => this.describe(id));
  }

  getTools(serverId: string): ExternalMCPTool[] {
    return this.clients.get(serverId)?.toolsList ?? [];
  }

  async callTool(serverId: string, toolName: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const client = this.clients.get(serverId);
    if (!client) throw new Error(`MCP server not connected: ${serverId}`);
    return client.callTool(toolName, args);
  }

  async closeAll(): Promise<void> {
    for (const client of this.clients.values()) {
      await client.close().catch(() => { /* ignore */ });
    }
    this.clients.clear();
  }
}

export function createExternalMCPManager(config: ExternalMCPManagerConfig): ExternalMCPManager {
  return new ExternalMCPManager(config);
}
