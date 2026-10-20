/**
 * MCP Server — Adapted from ruflo-main/v3/mcp and claude-peers-mcp
 *
 * Model Context Protocol server with tool registration,
 * session management, and multiple transport support.
 */

import { EventBus, globalEventBus, MimoEvent, TransportType, MCPServerDefinition } from '@optimus/core';

export type ToolHandler = (args: Record<string, unknown>) => Promise<Record<string, unknown>>;

export interface MCPTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler: ToolHandler;
}

export interface MCPSession {
  id: string;
  clientId: string;
  connectedAt: string;
  lastActivity: string;
  metadata: Record<string, unknown>;
}

export interface MCPServerConfig {
  name: string;
  version: string;
  transport: TransportType;
  host?: string;
  port?: number;
  maxSessions?: number;
  sessionTimeout?: number;
}

export class MCPServer {
  private tools: Map<string, MCPTool> = new Map();
  private sessions: Map<string, MCPSession> = new Map();
  private config: MCPServerConfig;
  private running = false;

  constructor(config: Partial<MCPServerConfig> = {}) {
    this.config = {
      name: 'mimo-mcp-server',
      version: '0.1.0',
      transport: 'stdio',
      maxSessions: 10,
      sessionTimeout: 300000,
      ...config,
    };

    // Register default system tools on construction
    this.registerSystemTools();
  }

  /**
   * Register built-in system tools
   */
  private registerSystemTools(): void {
    this.registerTool({
      name: 'help',
      description: 'List all available MCP tools and their descriptions',
      inputSchema: { type: 'object', properties: {} },
      handler: async () => ({
        tools: this.listTools().map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
        })),
      }),
    });

    this.registerTool({
      name: 'list_tools',
      description: 'List all available MCP tools',
      inputSchema: { type: 'object', properties: {} },
      handler: async () => ({
        toolCount: this.tools.size,
        tools: Array.from(this.tools.keys()),
      }),
    });

    this.registerTool({
      name: 'get_session_info',
      description: 'Get current session information',
      inputSchema: {
        type: 'object',
        properties: {
          sessionId: { type: 'string', description: 'Session ID to query' },
        },
      },
      handler: async (args) => {
        const sessionId = args.sessionId as string;
        const session = this.sessions.get(sessionId);
        if (!session) return { error: `Session not found: ${sessionId}` };
        return {
          id: session.id,
          clientId: session.clientId,
          connectedAt: session.connectedAt,
          lastActivity: session.lastActivity,
          metadata: session.metadata,
        };
      },
    });

    this.registerTool({
      name: 'server_info',
      description: 'Get MCP server configuration and status',
      inputSchema: { type: 'object', properties: {} },
      handler: async () => ({
        name: this.config.name,
        version: this.config.version,
        transport: this.config.transport,
        running: this.running,
        tools: this.tools.size,
        sessions: this.sessions.size,
        sessionLimit: this.config.maxSessions,
      }),
    });
  }

  /**
   * Start the MCP server
   */
  async start(): Promise<void> {
    this.running = true;
    console.log(`[MCPServer] Started: ${this.config.name} v${this.config.version}`);

    await globalEventBus.emit(
      EventBus.createEvent('system:info', 'mcp-server', {
        message: 'MCP Server started',
        name: this.config.name,
        transport: this.config.transport,
      })
    );
  }

  /**
   * Stop the MCP server
   */
  async stop(): Promise<void> {
    this.running = false;
    this.sessions.clear();
    console.log('[MCPServer] Stopped');
  }

  /**
   * Register a tool
   */
  registerTool(tool: MCPTool): void {
    if (this.tools.has(tool.name)) {
      console.warn(`[MCPServer] Overwriting existing tool: ${tool.name}`);
    }
    this.tools.set(tool.name, tool);
  }

  /**
   * Register multiple tools
   */
  registerTools(tools: MCPTool[]): void {
    for (const tool of tools) {
      this.registerTool(tool);
    }
  }

  /**
   * Unregister a tool (used when an external MCP server is removed).
   */
  unregisterTool(name: string): boolean {
    return this.tools.delete(name);
  }

  /**
   * Get a registered tool
   */
  getTool(name: string): MCPTool | undefined {
    return this.tools.get(name);
  }

  /**
   * List all registered tools
   */
  listTools(): MCPTool[] {
    return Array.from(this.tools.values());
  }

  /**
   * Call a tool with arguments
   */
  async callTool(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const tool = this.tools.get(name);
    if (!tool) {
      throw new Error(`Tool not found: ${name}`);
    }
    return tool.handler(args);
  }

  /**
   * Create a new session
   */
  createSession(clientId: string): MCPSession {
    const session: MCPSession = {
      id: `session-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      clientId,
      connectedAt: new Date().toISOString(),
      lastActivity: new Date().toISOString(),
      metadata: {},
    };
    this.sessions.set(session.id, session);
    return session;
  }

  /**
   * Get session by ID
   */
  getSession(sessionId: string): MCPSession | undefined {
    return this.sessions.get(sessionId);
  }

  /**
   * Remove a session
   */
  removeSession(sessionId: string): boolean {
    return this.sessions.delete(sessionId);
  }

  /**
   * List active sessions
   */
  listSessions(): MCPSession[] {
    return Array.from(this.sessions.values());
  }

  /**
   * Get server config
   */
  getConfig(): MCPServerConfig {
    return { ...this.config };
  }

  /**
   * Check if server is running
   */
  isRunning(): boolean {
    return this.running;
  }

  /**
   * Get server definition for registration
   */
  toDefinition(): MCPServerDefinition {
    return {
      name: this.config.name,
      version: this.config.version,
      transport: this.config.transport,
      tools: this.listTools().map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
        handler: `mcp:${t.name}`,
      })),
      capabilities: [],
      config: {},
    };
  }
}

export function createMCPServer(config?: Partial<MCPServerConfig>): MCPServer {
  return new MCPServer(config);
}
