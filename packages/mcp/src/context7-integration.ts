/**
 * Context7 MCP Integration
 *
 * Connects to the live Context7 MCP server (https://mcp.context7.com/mcp)
 * and exposes its tools as native MIMO MCP tools via the MCPServer.
 *
 * Two tools are registered:
 * 1. context7_resolve_library — Resolves a library name to a Context7 library ID
 * 2. context7_query_docs — Fetches up-to-date documentation for a library
 *
 * Uses the standard MCP protocol (tools/call) via HTTP POST JSON-RPC.
 * Requires CONTEXT7_API_KEY env var for authenticated access.
 * Falls back gracefully if no API key is configured.
 */

import { MCPServer, type MCPTool } from './mcp-server.js';

// =============================================================================
// Constants
// =============================================================================

const CONTEXT7_MCP_URL = 'https://mcp.context7.com/mcp';
const DEFAULT_TIMEOUT_MS = 15000;

// =============================================================================
// JSON-RPC Client for Context7 MCP Server (Standard MCP Protocol)
// =============================================================================

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string;
  result?: {
    content?: Array<{ type: string; text?: string }>;
    isError?: boolean;
  };
  error?: { code: number; message: string };
}

/**
 * Initialize an MCP session (required by the MCP protocol before tool calls).
 * Returns server capabilities if successful.
 */
async function mcpInitialize(apiKey: string): Promise<boolean> {
  try {
    const response = await fetch(CONTEXT7_MCP_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CONTEXT7_API_KEY': apiKey,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: `init-${Date.now()}`,
        method: 'initialize',
        params: {
          protocolVersion: '0.1.0',
          capabilities: {},
          clientInfo: { name: 'mimo-2.6', version: '0.2.0' },
        },
      }),
      signal: AbortSignal.timeout?.(10000) ?? AbortSignal.timeout(10000),
    });
    const data = (await response.json()) as JsonRpcResponse;
    return !data.error && !!data.result;
  } catch {
    return false;
  }
}

/**
 * Send a JSON-RPC request to the Context7 MCP server.
 * Automatically performs the initialize handshake before tool calls.
 */
async function sendContext7Request(
  method: string,
  params: Record<string, unknown>,
  apiKey: string,
): Promise<unknown> {
  // MCP requires initialize before tools/call on each HTTP connection
  if (method === 'tools/call') {
    await mcpInitialize(apiKey);
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  try {
    const response = await fetch(CONTEXT7_MCP_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CONTEXT7_API_KEY': apiKey,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: `ctx7-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        method,
        params,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const text = await response.text().catch(() => 'Unknown error');
      throw new Error(`Context7 API error (${response.status}): ${text}`);
    }

    const data = (await response.json()) as JsonRpcResponse;

    if (data.error) {
      throw new Error(`Context7 RPC error (${data.error.code}): ${data.error.message}`);
    }

    // Extract text content from the MCP tool response
    const content = data.result?.content;
    if (content && Array.isArray(content)) {
      const textParts = content
        .filter((c) => c.type === 'text' && c.text)
        .map((c) => c.text);
      return textParts.join('\n');
    }

    return data.result;
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error(`Context7 request timed out after ${DEFAULT_TIMEOUT_MS}ms`);
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

// =============================================================================
// Context7 MCP Tool Handlers
// =============================================================================

/**
 * Resolve a library name to a Context7 library ID.
 * Calls context7's resolve-library-id tool via standard MCP tools/call.
 */
async function handleResolveLibrary(
  args: Record<string, unknown>,
  apiKey: string,
): Promise<Record<string, unknown>> {
  const libraryName = args.libraryName as string;
  const query = (args.query as string) || libraryName;

  if (!libraryName || typeof libraryName !== 'string') {
    return { error: 'libraryName is required (string)' };
  }

  try {
    const result = await sendContext7Request('tools/call', {
      name: 'resolve-library-id',
      arguments: { libraryName, query },
    }, apiKey);

    return {
      success: true,
      libraryId: result,
      libraryName,
      query,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      error: message,
      libraryName,
    };
  }
}

/**
 * Fetch documentation for a library using its Context7 library ID.
 * Calls context7's get-library-docs tool via standard MCP tools/call.
 */
async function handleQueryDocs(
  args: Record<string, unknown>,
  apiKey: string,
): Promise<Record<string, unknown>> {
  const libraryId = args.libraryId as string;
  const query = (args.query as string) || '';

  if (!libraryId || typeof libraryId !== 'string') {
    return { error: 'libraryId is required (string)' };
  }

  try {
    const result = await sendContext7Request('tools/call', {
      name: 'get-library-docs',
      arguments: { libraryId, query },
    }, apiKey);

    return {
      success: true,
      libraryId,
      query,
      documentation: result,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      error: message,
      libraryId,
      query,
    };
  }
}

// =============================================================================
// Tool Definitions
// =============================================================================

function createResolveLibraryTool(apiKey: string): MCPTool {
  return {
    name: 'context7_resolve_library',
    description: 'Resolve a library/framework name to a Context7-compatible library ID for documentation lookup. Use this first before querying docs. Examples: "Next.js", "React", "Supabase", "Prisma", "Tailwind CSS".',
    inputSchema: {
      type: 'object',
      properties: {
        libraryName: {
          type: 'string',
          description: 'The name of the library or framework to look up (e.g. "Next.js", "React", "Supabase")',
        },
        query: {
          type: 'string',
          description: 'Optional context query to help rank results by relevance (defaults to libraryName)',
        },
      },
      required: ['libraryName'],
    },
    handler: async (args) => handleResolveLibrary(args, apiKey),
  };
}

function createQueryDocsTool(apiKey: string): MCPTool {
  return {
    name: 'context7_query_docs',
    description: 'Fetch up-to-date documentation, code examples, and API references for a library using its Context7 library ID. Always call context7_resolve_library first to get the correct libraryId.',
    inputSchema: {
      type: 'object',
      properties: {
        libraryId: {
          type: 'string',
          description: 'The Context7 library ID (e.g. "/vercel/next.js", "/react/react", "/supabase/supabase"). Get this from context7_resolve_library first.',
        },
        query: {
          type: 'string',
          description: 'The specific question or task to get relevant documentation for (e.g. "how to set up middleware", "authentication API")',
        },
      },
      required: ['libraryId', 'query'],
    },
    handler: async (args) => handleQueryDocs(args, apiKey),
  };
}

// =============================================================================
// Integration Class
// =============================================================================

export interface Context7IntegrationConfig {
  /** API key from https://context7.com/dashboard */
  apiKey?: string;
  /** Timeout in ms for API calls (default: 15000) */
  timeout?: number;
}

export class Context7Integration {
  private server: MCPServer;
  private apiKey: string;
  private toolsRegistered = false;
  private _initialized = false;

  constructor(server: MCPServer, config: Context7IntegrationConfig = {}) {
    this.server = server;
    this.apiKey = config.apiKey || process.env.CONTEXT7_API_KEY || '';
  }

  /**
   * Whether the Context7 API key is configured
   */
  get isConfigured(): boolean {
    return this.apiKey.length > 0;
  }

  /**
   * Whether the MCP initialization handshake completed successfully
   */
  get isInitialized(): boolean {
    return this._initialized;
  }

  /**
   * Register both Context7 MCP tools on the MCPServer.
   * If no API key is configured, registers placeholder tools
   * that guide the user to configure Context7.
   */
  registerTools(): void {
    if (this.toolsRegistered) return;
    this.toolsRegistered = true;

    if (!this.isConfigured) {
      this.server.registerTool({
        name: 'context7_resolve_library',
        description: 'Resolve a library name to a Context7 library ID. Requires CONTEXT7_API_KEY env var — currently not configured.',
        inputSchema: {
          type: 'object',
          properties: {
            libraryName: { type: 'string', description: 'Library name' },
          },
          required: ['libraryName'],
        },
        handler: async () => ({
          success: false,
          configured: false,
          error: 'Context7 is not configured. Set the CONTEXT7_API_KEY environment variable. Get a free key at https://context7.com/dashboard',
        }),
      });

      this.server.registerTool({
        name: 'context7_query_docs',
        description: 'Fetch live documentation for a library. Requires CONTEXT7_API_KEY env var — currently not configured.',
        inputSchema: {
          type: 'object',
          properties: {
            libraryId: { type: 'string', description: 'Library ID from resolve tool' },
            query: { type: 'string', description: 'Documentation query' },
          },
          required: ['libraryId', 'query'],
        },
        handler: async () => ({
          success: false,
          configured: false,
          error: 'Context7 is not configured. Set the CONTEXT7_API_KEY environment variable. Get a free key at https://context7.com/dashboard',
        }),
      });
      return;
    }

    this.server.registerTool(createResolveLibraryTool(this.apiKey));
    this.server.registerTool(createQueryDocsTool(this.apiKey));
  }

  /**
   * Run the MCP initialization handshake with the Context7 server.
   * Should be called once after registerTools() to ensure the server is reachable.
   */
  async initialize(): Promise<boolean> {
    if (this._initialized || !this.isConfigured) return false;

    const success = await mcpInitialize(this.apiKey);
    this._initialized = success;
    return success;
  }

  /**
   * Check if the Context7 API is reachable by running the initialization handshake.
   */
  async healthCheck(): Promise<{ connected: boolean; message: string }> {
    if (!this.isConfigured) {
      return { connected: false, message: 'CONTEXT7_API_KEY not configured. Get a free key at https://context7.com/dashboard' };
    }

    try {
      const initOk = await mcpInitialize(this.apiKey);
      if (initOk) {
        this._initialized = true;
        return { connected: true, message: 'Context7 MCP server reachable' };
      }
      // Fallback: try listing tools via the standard tools/list protocol method
      await sendContext7Request('tools/list', {}, this.apiKey);
      this._initialized = true;
      return { connected: true, message: 'Context7 MCP server reachable' };
    } catch {
      return { connected: false, message: 'Context7 MCP server unreachable' };
    }
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createContext7Integration(
  server: MCPServer,
  config?: Context7IntegrationConfig,
): Context7Integration {
  return new Context7Integration(server, config);
}
