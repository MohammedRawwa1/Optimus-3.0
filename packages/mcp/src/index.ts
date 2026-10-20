/**
 * @optimus/mcp — MIMO 2.6 MCP Integration Package
 *
 * Model Context Protocol server, broker, transports, and context management.
 *
 * Adapted from:
 * - ruflo-main/v3/mcp: Server, tool registry, session management
 * - claude-peers-mcp-main: Broker daemon, peer discovery, messaging
 * - context7-master: Context management, library docs, auth patterns
 */

export * from './mcp-server.js';
export * from './mcp-broker.js';
export * from './transport/index.js';
export * from './acp-protocol.js';

// Phase 4: Skill Bridge — expose skills-engine skills as MCP tools
export * from './skill-bridge.js';

// Phase 5: Context Manager — documentation search and library references
export * from './context-manager.js';

// Phase 5: Context7 MCP Integration — live documentation from context7.com
export { Context7Integration, createContext7Integration } from './context7-integration.js';
export type { Context7IntegrationConfig } from './context7-integration.js';

// MIMO 2.7: External MCP client — connect stdio / HTTP MCP servers
export {
  MCPClient,
  ExternalMCPManager,
  createExternalMCPManager,
} from './mcp-client.js';
export type {
  ExternalMCPTransport,
  MCPServerConnectionConfig,
  ExternalMCPTool,
  ExternalMCPServerInfo,
  ExternalMCPManagerConfig,
} from './mcp-client.js';
