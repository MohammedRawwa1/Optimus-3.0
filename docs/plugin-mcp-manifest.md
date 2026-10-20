# Optimus 3.0 — Plugin & MCP Manifest

> **Version:** 0.1.0-alpha  
> **Type:** Plugin Registry + MCP Server Manifest

---

## 1. Plugin Manifest Format

Every Optimus 3.0 plugin must provide a `manifest.json` in its root directory.

### 1.1 Standard Manifest Schema

```json
{
  "name": "@optimus/plugin-<name>",
  "version": "0.1.0",
  "description": "Plugin description",
  "author": "Plugin Author",
  "license": "MIT",
  "type": "plugin",
  "entryPoint": "./dist/index.js",
  "capabilities": ["capability-1", "capability-2"],
  "hooks": {
    "onInitialize": "initialize-handler",
    "onSkillExecute": "skill-execute-handler",
    "onAgentSpawn": "agent-spawn-handler",
    "onTaskComplete": "task-complete-handler"
  },
  "config": {
    "setting1": "default-value",
    "setting2": 42
  },
  "dependencies": {
    "plugins": ["@optimus/plugin-core"],
    "packages": ["@optimus/skills-engine", "@optimus/mcp"]
  },
  "permissions": ["read", "execute"],
  "mcp": {
    "server": false,
    "tools": [],
    "resources": []
  }
}
```

### 1.2 Plugin Lifecycle Hooks

| Hook | Trigger | Handler Signature | Description |
|------|---------|------------------|-------------|
| `onInitialize` | Plugin loaded | `(config: any) => Promise<void>` | Initialize plugin resources |
| `onActivate` | Plugin activated | `() => Promise<void>` | Start plugin services |
| `onDeactivate` | Plugin deactivated | `() => Promise<void>` | Pause plugin services |
| `onUnload` | Plugin unloaded | `() => Promise<void>` | Clean up plugin resources |
| `onSkillExecute` | Skill executed | `(name: string, input: any) => Promise<any>` | Intercept skill execution |
| `onAgentSpawn` | Agent spawned | `(agentId: string) => Promise<void>` | Hook into agent creation |
| `onTaskComplete` | Task completed | `(taskId: string, result: any) => Promise<void>` | Post-task processing |
| `onEventEmit` | Event emitted | `(event: MimoEvent) => Promise<void>` | React to system events |

### 1.3 Plugin Registry

```typescript
// Plugin loader registration
interface PluginManifest {
  name: string;
  version: string;
  description: string;
  author?: string;
  license?: string;
  type: 'plugin' | 'skill-pack' | 'mcp-server' | 'adapter';
  entryPoint: string;
  capabilities: string[];
  hooks: Record<string, string>;
  config: Record<string, unknown>;
  dependencies: {
    plugins?: string[];
    packages?: string[];
  };
  permissions: string[];
  mcp: {
    server: boolean;
    tools: string[];
    resources: string[];
  };
}
```

---

## 2. MCP Server Manifest

Optimus 3.0 exposes all agent capabilities as MCP tools. MCP servers can be internal (built into Optimus) or external (connected via transport).

### 2.1 MCP Server Registration

```typescript
interface MCPServerManifest {
  name: string;
  version: string;
  transport: 'stdio' | 'http' | 'websocket';
  tools: MCPToolDefinition[];
  resources: MCPResourceDefinition[];
  prompts: MCPPromptDefinition[];
  capabilities: string[];
}

interface MCPToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, SchemaProperty>;
    required?: string[];
  };
  outputSchema?: {
    type: 'object';
    properties: Record<string, SchemaProperty>;
  };
}

interface MCPResourceDefinition {
  uri: string;
  name: string;
  description: string;
  mimeType?: string;
}

interface MCPPromptDefinition {
  name: string;
  description: string;
  arguments: Array<{
    name: string;
    description: string;
    required: boolean;
  }>;
}
```

### 2.2 Built-in MCP Tools

The Optimus 3.0 MCPServer registers all tools from the ToolRegistry as MCP tools:

#### Agent Tools
```
mcp__agent__execute     — Execute a task on a specific agent
mcp__agent__status      — Get agent status and metrics
mcp__agent__list        — List all registered agents
mcp__agent__spawn       — Spawn a new agent
```

#### Task Tools
```
mcp__task__create       — Create and dispatch a task
mcp__task__result       — Get task execution result
mcp__task__cancel       — Cancel a queued task
mcp__task__list         — List tasks by status
```

#### Memory Tools
```
mcp__memory__query      — Query semantic memory (HNSW search)
mcp__memory__store      — Store in semantic memory
mcp__memory__delete     — Delete from memory
mcp__memory__stats      — Get memory statistics
```

#### Provider Tools
```
mcp__providers__list         — List configured providers
mcp__providers__route        — Route a request to best provider
mcp__providers__pricing      — List model pricing
```

#### Cost Tools
```
mcp__cost__estimate      — Estimate cost before execution
mcp__cost__dashboard     — Get cost dashboard
mcp__cost__budgets       — List budget rules
```

#### Swarm Tools
```
mcp__swarm__status       — Get swarm health metrics
mcp__swarm__topology     — Get/set swarm topology
mcp__swarm__agents       — List all agents with status
```

#### Skills Tools
```
mcp__skills__list        — List available skills
mcp__skills__execute     — Execute a named skill
mcp__skills__chains      — List skill chains
```

#### Graph Tools
```
mcp__graph__query        — Query the knowledge graph
mcp__graph__stats        — Get graph statistics
mcp__graph__shortest-path — Find shortest path between nodes
```

#### System Tools
```
mcp__system__health      — Get system health status
mcp__system__metrics     — Get system metrics
mcp__system__config      — Get system configuration
```

---

## 3. External MCP Servers

### 3.1 Connection Configuration

```json
{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/workspace"],
      "transport": "stdio"
    },
    "github": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-github"],
      "transport": "stdio",
      "env": {
        "GITHUB_TOKEN": "${GITHUB_TOKEN}"
      }
    },
    "database": {
      "url": "http://localhost:3101/mcp",
      "transport": "http",
      "apiKey": "${MCP_DB_KEY}"
    },
    "browser": {
      "url": "ws://localhost:3102/mcp",
      "transport": "websocket"
    }
  }
}
```

### 3.2 Standard External Servers

| Server | Transport | Tools | Purpose |
|--------|-----------|-------|---------|
| Filesystem | stdio | read, write, search, list | File operations |
| GitHub | stdio | repos, files, issues, PRs, search | GitHub API |
| Database | HTTP | query, schema, migrate | Database operations |
| Browser | WebSocket | navigate, click, type, screenshot | Browser automation |
| Figma | HTTP | read, search, components | Design system access |
| Slack | HTTP | messages, channels, users | Slack integration |
| Email | HTTP | send, receive, search | Email operations |
| Jira | HTTP | issues, projects, sprints | Project management |
| PagerDuty | HTTP | incidents, on-call, services | Incident management |
| GitLab | stdio | repos, MRs, pipelines | GitLab API |
| Discord | WebSocket | messages, channels, guilds | Discord integration |
| Notion | HTTP | pages, databases, search | Notion API |

---

## 4. Capability Registry

All Optimus 3.0 plugins and MCP servers register capabilities in a shared registry:

```typescript
interface CapabilityDeclaration {
  name: string;
  version: string;
  description: string;
  provider: string;           // Plugin name or MCP server name
  type: 'plugin' | 'mcp' | 'builtin';
  parameters?: Record<string, unknown>;
  returns?: string;
}
```

### 4.1 Capability Index

| Capability | Provider Type | Description |
|-----------|--------------|-------------|
| `task-dispatch` | builtin | Dispatch tasks to agents |
| `consensus` | builtin | Multi-agent consensus |
| `load-balancing` | builtin | Balance workload |
| `web-search` | builtin | Web search |
| `code-generation` | builtin | Code generation |
| `code-review` | builtin | Code review |
| `security-scan` | builtin | Security scanning |
| `threat-modeling` | builtin | Threat modeling |
| `compliance-check` | builtin | Compliance checking |
| `api-documentation` | builtin | API documentation |
| `user-guide-generation` | builtin | User guide generation |
| `bottleneck-analysis` | builtin | Performance analysis |
| `query-optimization` | builtin | Query optimization |
| `caching-strategy` | builtin | Caching design |
| `file-operations` | mcp (filesystem) | File read/write/search |
| `git-operations` | mcp (github) | Git repository operations |
| `db-query` | mcp (database) | Database queries |
| `browser-automation` | mcp (browser) | Browser control |
| `design-access` | mcp (figma) | Design system access |

---

## 5. Plugin Store & Distribution

### 5.1 Plugin Package Format

```
@optimus/plugin-<name>/
├── manifest.json          # Required: Plugin manifest
├── dist/
│   └── index.js          # Plugin implementation
├── src/
│   └── index.ts          # Source code (TypeScript)
├── README.md              # Documentation
├── CHANGELOG.md           # Version history
├── package.json           # NPM package
└── tsconfig.json          # TypeScript config
```

### 5.2 Plugin Trust Policy

| Policy | Behavior |
|--------|----------|
| `strict` | Only run plugins from trusted sources (allowlist) |
| `permissive` | Run any plugin, prompt user on first use |
| `custom` | Custom validation logic via plugin hook |

### 5.3 Secure Plugin Loading

```typescript
// Loading a plugin with trust validation
async function loadPlugin(path: string): Promise<PluginManifest> {
  const manifest = JSON.parse(await fs.readFile(`${path}/manifest.json`, 'utf-8'));
  
  // Validate manifest
  validateManifest(manifest);
  
  // Check trust policy
  if (!isTrusted(manifest)) {
    throw new Error(`Plugin ${manifest.name} is not trusted`);
  }
  
  // Verify entry point exists
  if (!fs.existsSync(`${path}/${manifest.entryPoint}`)) {
    throw new Error(`Entry point not found: ${manifest.entryPoint}`);
  }
  
  return manifest;
}
```

---

## 6. MCP Transport Configuration

### 6.1 Stdio Transport

```typescript
import { StdioTransport } from '@optimus/mcp';

// Create an external MCP server via stdio
const transport = new StdioTransport();
transport.start({
  command: 'npx',
  args: ['-y', '@modelcontextprotocol/server-filesystem', '/workspace'],
});

// Handle requests
transport.onRequest(async (request) => {
  return mcpServer.handleRequest(request);
});
```

### 6.2 HTTP Transport

```typescript
import { HTTPTransport } from '@optimus/mcp';

// Create HTTP transport (server-side)
const transport = new HTTPTransport();
transport.start(3101);

// Register routes
transport.get('/mcp/tools', async (req, res) => {
  res.json(await mcpServer.getCapabilities());
});
```

### 6.3 WebSocket Transport

```typescript
import { WebSocketTransport } from '@optimus/mcp';

// Create WebSocket transport
const transport = new WebSocketTransport();
transport.start(3102);

transport.onRequest(async (request) => {
  return mcpServer.handleRequest(request);
});
```

---

## 7. MCP Broker Configuration

The MCP Broker enables peer-to-peer agent communication across different Optimus instances.

```json
{
  "mcpBroker": {
    "enabled": true,
    "port": 3103,
    "discovery": {
      "type": "multicast",
      "group": "239.255.0.1",
      "port": 3104
    },
    "peers": [
      {
        "id": "mimo-instance-2",
        "url": "http://mimo2.local:3103",
        "capabilities": ["agent-orchestration", "code-analysis"]
      }
    ],
    "heartbeatInterval": 30000,
    "messageTimeout": 10000
  }
}
```

---

## 8. Plugin Marketplace

### 8.1 Official Plugins (Planned)

| Plugin | Description | Status |
|--------|-------------|--------|
| `@optimus/plugin-obsidian` | Obsidian vault integration | Planned |
| `@optimus/plugin-github-actions` | GitHub Actions CI/CD | Planned |
| `@optimus/plugin-slack-bot` | Slack bot integration | Planned |
| `@optimus/plugin-discord-bot` | Discord bot integration | Planned |
| `@optimus/plugin-web-search` | Web search and scraping | Planned |
| `@optimus/plugin-browser` | Browser automation | Planned |
| `@optimus/plugin-pagerduty` | Incident management | Planned |
| `@optimus/plugin-jira` | Project management | Planned |
| `@optimus/plugin-notion` | Notion integration | Planned |
| `@optimus/plugin-gitlab` | GitLab integration | Planned |

### 8.2 Plugin Installation

```bash
# From npm registry
pnpm add @optimus/plugin-obsidian

# From local path
Optimus plugin install ./path/to/plugin

# From URL
Optimus plugin install https://github.com/Optimus/plugins/obsidian

# List installed plugins
Optimus plugin list

# Activate/deactivate
Optimus plugin activate plugin-name
Optimus plugin deactivate plugin-name
```

---

*End of Plugin & MCP Manifest — Optimus 3.0 v0.1.0-alpha*
