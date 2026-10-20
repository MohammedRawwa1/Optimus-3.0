# Optimus 3.0 — Developer Guide

> **Version:** 0.1.0-alpha  
> **Purpose:** Guide for extending Optimus 3.0 with new models, tools, plugins, skills, MCP servers, and more.

---

## 1. Getting Started as a Developer

### 1.1 Prerequisites

```bash
# Required
node >= 20.0.0
pnpm >= 9.0.0
git >= 2.40.0

# Recommended
TypeScript 5.5+
VS Code (or any TypeScript IDE)
Docker Desktop (for running databases locally)
```

### 1.2 Setup Development Environment

```bash
# Clone the repo
git clone https://github.com/Optimus/optimus-3.0
cd optimus-3.0

# Install dependencies
pnpm install

# Build all packages
pnpm build

# Run in development mode (watch all packages)
pnpm dev

# Run tests
pnpm test
```

### 1.3 Project Structure

```
optimus-3.0/
├── packages/
│   ├── core/                 # Foundation: types, EventBus, error classes
│   ├── orchestrator/         # 29 modules: agents, tasks, MoE, providers, memory
│   ├── skills-engine/        # Skill registry, executor, chaining
│   ├── workflow-engine/      # DAG workflows, topological sort
│   ├── mcp/                  # MCP server, broker, transports
│   ├── second-brain/         # Memory store, HNSW vector index
│   ├── graph-reasoning/      # Knowledge graph builder, query engine
│   ├── prompt-engine/        # Template management, variable rendering
│   ├── plugin-system/        # Plugin loader, lifecycle
│   ├── cli/                  # CLI entry point, REPL
│   └── ui/                   # Dashboard UI
├── docs/                     # Documentation
├── examples/                 # Example code
├── apps/
│   ├── api/                  # Fastify REST API
│   └── web/                  # Next.js dashboard
└── package.json
```

---

## 2. Adding a New LLM Provider

### 2.1 Step 1: Register Provider Descriptor

In `packages/orchestrator/src/providers.ts`, add to `PROVIDER_CATALOG`:

```typescript
export const PROVIDER_CATALOG: Record<string, ProviderDescriptor> = {
  // ... existing providers ...
  
  myprovider: {
    id: 'myprovider',
    displayName: 'My Provider',
    transportType: 'openai_chat',  // or 'anthropic_messages'
    capabilities: ['chat', 'streaming', 'tools', 'rate_limit'],
    defaultBaseUrl: 'https://api.myprovider.com/v1',
    credentialEnv: 'MYPROVIDER_API_KEY',
    credentialUrl: 'https://myprovider.com/api-keys',
  },
};
```

### 2.2 Step 2: Add Provider Pricing

In `packages/orchestrator/src/cost-governance.ts`, add to `DEFAULT_PRICING`:

```typescript
const DEFAULT_PRICING: ModelPricing[] = [
  // ... existing pricing ...
  
  { modelId: 'myprovider-model', provider: 'myprovider', 
    inputCostPerMTok: 1.0, outputCostPerMTok: 5.0, tier: 'standard' },
];
```

### 2.3 Step 3: Add Environment Variable

In `.env.example`:

```bash
MYPROVIDER_API_KEY=
MYPROVIDER_BASE_URL=https://api.myprovider.com/v1
```

### 2.4 Step 4: Add Execute Method (Optional)

If the provider has a non-standard API, add an execute method:

```typescript
private async executeMyProvider(
  request: LLMRequest, 
  modelId: string, 
  config: ProviderConfig
): Promise<LLMResponse> {
  // Implement provider-specific API call
}
```

### 2.5 Done!

Your provider is now available. Agents can use it via:
```typescript
modelRouter.route('myprovider/custom-model');
```

---

## 3. Adding a New Agent

### 3.1 Step 1: Define Agent Role

In `packages/orchestrator/src/swarm-config.ts`, add to `defaultAgentRoles`:

```typescript
export const defaultAgentRoles: AgentRoleConfig[] = [
  // ... existing agents ...
  
  {
    id: 'agent-theta',
    role: 'devops-engineer',
    name: 'DevOps Engineer',
    domain: 'infrastructure',
    description: 'Manages infrastructure, CI/CD, and deployment pipelines',
    capabilities: [
      { name: 'infrastructure-as-code', description: 'Generate Terraform/CloudFormation', version: '1.0' },
      { name: 'deployment-automation', description: 'CI/CD pipeline configuration', version: '1.0' },
      { name: 'container-orchestration', description: 'Docker/Kubernetes management', version: '1.0' },
    ],
    model: 'claude-sonnet-4-20250514',
  },
];
```

### 3.2 Step 2: Add Keyword Categories

In `packages/orchestrator/src/sona-optimizer.ts`, add to `AGENT_CATEGORIES`:

```typescript
const AGENT_CATEGORIES: Record<string, string[]> = {
  // ... existing categories ...
  
  'agent-theta': ['deploy', 'infrastructure', 'cicd', 'pipeline', 'docker', 'kubernetes', 'terraform', 'helm'],
};
```

### 3.3 Step 3: Add Fallback Chain

In `packages/orchestrator/src/swarm-config.ts`, add to `defaultFallbackChains`:

```typescript
export const defaultFallbackChains: AgentFallbackChain[] = [
  // ... existing chains ...
  
  {
    agentId: 'agent-theta',
    primary: { modelId: 'claude-sonnet-4-20250514', provider: 'anthropic', label: 'Sonnet 4' },
    secondary: { modelId: 'gpt-4o', provider: 'openai', label: 'GPT-4o' },
    tertiary: { modelId: 'deepseek-chat', provider: 'deepseek', label: 'DeepSeek Chat' },
  },
];
```

### 3.4 Step 4: Add to Topology Configs (Optional)

In `topologyConfigs`, add the agent to appropriate layers:

```typescript
'agent-theta': ['coordinator-1', 'agent-alpha', ...],
```

### 3.5 Done!

Your agent is registered, routable via SONA, and has a fallback chain.

---

## 4. Adding a New Tool

### 4.1 Step 1: Define Tool

```typescript
import { ToolRegistry, ToolDefinition } from '@optimus/orchestrator';

const registry = new ToolRegistry();

registry.register({
  name: 'deploy_service',
  description: 'Deploy a service to the specified environment',
  category: 'deployment',
  version: '1.0.0',
  parameters: [
    { name: 'service', type: 'string', description: 'Service name', required: true },
    { name: 'environment', type: 'string', description: 'Target environment', 
      required: true, enum: ['development', 'staging', 'production'] },
    { name: 'version', type: 'string', description: 'Version tag', required: false },
  ],
  handler: async (args) => {
    const { service, environment, version } = args;
    // Execute deployment logic
    return {
      success: true,
      output: { 
        deployed: true, 
        service, 
        environment, 
        version: version || 'latest',
        url: `https://${environment}.${service}.example.com`,
      },
      duration: 1500,
    };
  },
  timeout: 60000,
});
```

### 4.2 Step 2: Register with MCP (Optional)

```typescript
// Register tool with MCP server for external access
mcpServer.registerTool({
  name: 'deploy_service',
  description: 'Deploy a service to an environment',
  inputSchema: {
    type: 'object',
    properties: {
      service: { type: 'string', description: 'Service name' },
      environment: { type: 'string', enum: ['dev', 'staging', 'prod'] },
    },
    required: ['service', 'environment'],
  },
});
```

### 4.3 Step 3: Test

```typescript
const result = await registry.call('deploy_service', {
  service: 'api-gateway',
  environment: 'staging',
});
console.log(result.result.success); // true
```

---

## 5. Adding a New Skill

### 5.1 Step 1: Register Skill Definition

```typescript
import { SkillRegistry } from '@optimus/skills-engine';

const registry = new SkillRegistry();

registry.register({
  name: 'infrastructure-audit',
  version: '1.0.0',
  category: 'devops',
  description: 'Audit infrastructure configuration for security and best practices',
  chain: 'sequential',
  steps: [
    { skill: 'vuln-scan-infrastructure', input: 'config', output: 'vulnerabilities' },
    { skill: 'compliance-soc2', input: 'config', output: 'compliance_result' },
    { skill: 'doc-report-generate', input: ['vulnerabilities', 'compliance_result'], 
      output: 'audit_report' },
  ],
  dependencies: ['vuln-scan-infrastructure', 'compliance-soc2'],
  input: { config: 'string' },
  output: { audit_report: 'object' },
});
```

### 5.2 Step 2: Create Skill File (Optional)

For complex skills with custom logic, create a skill definition file:

```markdown
---
name: infrastructure-audit
version: 1.0.0
category: devops
chain: sequential
description: "Audit infrastructure configuration for security and best practices"
---

# Infrastructure Audit Skill

When activated, this skill:
1. Scans infrastructure configs for vulnerabilities
2. Checks compliance against SOC 2 standards
3. Generates a comprehensive audit report with remediation steps

## Steps

1. **vuln-scan-infrastructure**: Runs security scanners on config files
2. **compliance-soc2**: Validates against SOC 2 requirements
3. **doc-report-generate**: Produces markdown report

## Configuration
- `depth`: 'quick' | 'comprehensive'
- `frameworks`: string[] (compliance frameworks to check)
- `outputFormat`: 'markdown' | 'json' | 'pdf'
```

---

## 6. Adding a New Plugin

### 6.1 Step 1: Create Plugin Directory

```
plugins/my-plugin/
├── manifest.json
├── src/
│   └── index.ts
├── package.json
├── tsconfig.json
└── README.md
```

### 6.2 Step 2: Manifest

```json
{
  "name": "@optimus/plugin-my-plugin",
  "version": "0.1.0",
  "description": "My custom plugin for Optimus 3.0",
  "entryPoint": "./dist/index.js",
  "capabilities": ["custom-capability"],
  "hooks": {
    "onInitialize": "initialize",
    "onSkillExecute": "onSkillExecute"
  },
  "permissions": ["read", "execute"],
  "config": {
    "setting1": "default-value"
  }
}
```

### 6.3 Step 3: Implementation

```typescript
// plugins/my-plugin/src/index.ts
import { PluginContext } from '@optimus/plugin-system';

export function initialize(context: PluginContext): void {
  console.log(`Plugin initialized: ${context.manifest.name}`);
  
  // Register custom tools
  context.toolRegistry.register({
    name: 'my_custom_tool',
    description: 'My custom tool',
    category: 'custom',
    version: '1.0.0',
    parameters: [
      { name: 'input', type: 'string', description: 'Input', required: true },
    ],
    handler: async (args) => ({
      success: true,
      output: { result: `Processed: ${args.input}` },
      duration: 100,
    }),
  });
}

export function onSkillExecute(context: PluginContext, skillName: string, input: any): void {
  console.log(`Skill executing: ${skillName}`);
}
```

### 6.4 Step 4: Load Plugin

```typescript
import { PluginLoader } from '@optimus/plugin-system';

const loader = new PluginLoader();
await loader.load('./plugins/my-plugin/manifest.json');
await loader.activate('@optimus/plugin-my-plugin');
```

---

## 7. Adding a New MCP Server

### 7.1 Step 1: Implement MCP Server

```typescript
import { MCPServer } from '@optimus/mcp';

const server = new MCPServer({
  name: 'my-mcp-server',
  version: '1.0.0',
  transport: 'stdio',
  tools: [
    {
      name: 'my_tool',
      description: 'My custom MCP tool',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Query parameter' },
        },
        required: ['query'],
      },
      handler: async (args) => {
        return { result: `Response to: ${args.query}` };
      },
    },
  ],
});

await server.start();
```

### 7.2 Step 2: Connect to Optimus

```typescript
import { MCPIntegrationLayer } from '@optimus/mcp';

const integration = new MCPIntegrationLayer();

await integration.connectServer({
  name: 'my-server',
  transport: 'stdio',
  command: 'node',
  args: ['./path/to/server.js'],
});

// Tools from the server are now registered in Optimus's tool registry
const tools = integration.listTools();
```

---

## 8. Adding a New Communication Adapter

### 8.1 Step 1: Extend Base Adapter

```typescript
import { CommunicationAdapter, AdapterConfig, AdapterMessage } from '@optimus/orchestrator';

export class TelegramAdapter extends CommunicationAdapter {
  constructor(config: AdapterConfig) {
    super(config);
  }

  async connect(): Promise<Result<void>> {
    // Initialize Telegram bot connection
    this.connected = true;
    return success(undefined);
  }

  async disconnect(): Promise<void> {
    this.connected = false;
  }

  async send(channel: string, content: string, options?: Record<string, unknown>): Promise<Result<AdapterMessage>> {
    if (!this.connected) return failure(new Error('Not connected'));
    // Send via Telegram API
    const msg = this.createMessage('telegram', channel, content, 'outbound', options);
    this.messagesSent++;
    return success(msg);
  }

  async receive(): Promise<AdapterMessage[]> {
    // Receive messages from Telegram
    return [];
  }
}
```

### 8.2 Step 2: Register Adapter

```typescript
import { CommunicationHub } from '@optimus/orchestrator';

const hub = new CommunicationHub();

hub.registerAdapter('telegram', new TelegramAdapter({
  type: 'custom',
  name: 'telegram',
  enabled: true,
  credentials: { botToken: process.env.TELEGRAM_BOT_TOKEN! },
  options: {},
}));

await hub.connectAll();
```

---

## 9. Extending the Intelligence Pipeline

### 9.1 Custom Pipeline Step

```typescript
import { IntelligencePipeline, PipelineContext, PipelineResult } from '@optimus/orchestrator';

class MyCustomPipeline extends IntelligencePipeline {
  async run(ctx: PipelineContext): Promise<PipelineResult> {
    // Pre-processing
    const preprocessed = await this.preprocess(ctx);
    
    // Run standard pipeline
    const result = await super.run(preprocessed);
    
    // Post-processing
    const enriched = await this.enrichResult(result);
    
    return enriched;
  }

  private async preprocess(ctx: PipelineContext): Promise<PipelineContext> {
    // Custom logic before the standard pipeline
    return ctx;
  }

  private async enrichResult(result: PipelineResult): Promise<PipelineResult> {
    // Custom logic after the standard pipeline
    return result;
  }
}
```

### 9.2 Custom Scoring Function

```typescript
// Custom HNSW distance function
const customMetric = {
  name: 'custom-similarity',
  compute: (a: number[], b: number[]) => {
    // Custom similarity computation
    return 1 - cosineDistance(a, b);  // or any custom metric
  },
};

const hnsw = new HNSWIndex({
  M: 16,
  efConstruction: 200,
  efSearch: 50,
  metric: 'cosine',
  // For custom metrics, override the computeDistance method
});
```

---

## 10. Adding a New Workflow

### 10.1 Step 1: Define Workflow

```typescript
import { DAG, WorkflowExecutor } from '@optimus/workflow-engine';

function createSecurityAuditWorkflow(): DAG {
  const dag = new DAG();
  
  // Add nodes
  dag.addNode('scope', { 
    type: 'task', 
    description: 'Define audit scope',
    capabilities: ['security-scan', 'threat-modeling'],
  });
  dag.addNode('scan', {
    type: 'skill',
    skillRef: 'vuln-scan-code',
    parallel: true,
  });
  dag.addNode('dep-scan', {
    type: 'skill',
    skillRef: 'vuln-scan-dependencies',
    parallel: true,
  });
  dag.addNode('analyze', {
    type: 'task',
    description: 'Analyze results',
    capabilities: ['threat-modeling'],
  });
  dag.addNode('report', {
    type: 'task',
    description: 'Generate report',
    capabilities: ['api-documentation'],
  });
  
  // Add edges
  dag.addEdge('scope', 'scan');
  dag.addEdge('scope', 'dep-scan');
  dag.addEdge('scan', 'analyze');
  dag.addEdge('dep-scan', 'analyze');
  dag.addEdge('analyze', 'report');
  
  return dag;
}

// Execute
const dag = createSecurityAuditWorkflow();
const executor = new WorkflowExecutor(dag);
const result = await executor.execute({
  scope: 'production-environment',
  priority: 'high',
});
```

### 10.2 Step 2: Register as Reusable Workflow

```typescript
const workflowRegistry = new Map<string, () => DAG>();
workflowRegistry.set('security-audit', createSecurityAuditWorkflow);
```

---

## 11. Adding a New MCP Transport

### 11.1 Step 1: Implement Transport Interface

```typescript
interface Transport {
  start(options?: Record<string, unknown>): Promise<void>;
  stop(): Promise<void>;
  onRequest(handler: (request: MCPRequest) => Promise<MCPResponse>): void;
  sendResponse(requestId: string, result: unknown): Promise<void>;
}

class UnixSocketTransport implements Transport {
  private server: net.Server;
  private handlers: Map<string, (request: MCPRequest) => Promise<MCPResponse>>;

  async start(options: { path: string }): Promise<void> {
    this.server = net.createServer((socket) => {
      socket.on('data', async (data) => {
        const request = JSON.parse(data.toString());
        const handler = this.handlers.get(request.method);
        if (handler) {
          const response = await handler(request);
          socket.write(JSON.stringify(response));
        }
      });
    });
    this.server.listen(options.path);
  }

  async stop(): Promise<void> {
    this.server.close();
  }

  onRequest(handler: (request: MCPRequest) => Promise<MCPResponse>): void {
    this.handlers.set(request.method, handler);
  }

  async sendResponse(requestId: string, result: unknown): Promise<void> {
    // Implementation depends on socket reference
  }
}
```

### 11.2 Step 2: Register Transport

```typescript
const transport = new UnixSocketTransport();
mcpServer.registerTransport('unix-socket', transport);
await transport.start({ path: '/tmp/mimo-mcp.sock' });
```

---

## 12. Testing Your Extension

### 12.1 Unit Tests with Vitest

```typescript
import { describe, it, expect } from 'vitest';
import { MyProviderExecutor } from './my-provider.js';

describe('MyProvider', () => {
  it('should execute a chat completion', async () => {
    const provider = new MyProviderExecutor({ apiKey: 'test-key' });
    const response = await provider.execute({
      model: 'my-model',
      messages: [{ role: 'user', content: 'Hello' }],
    });
    expect(response.content).toBeDefined();
    expect(response.model).toBe('my-model');
  });

  it('should handle authentication errors', async () => {
    const provider = new MyProviderExecutor({ apiKey: 'invalid' });
    await expect(
      provider.execute({ model: 'my-model', messages: [] })
    ).rejects.toThrow('AuthenticationError');
  });
});
```

### 12.2 Integration Tests

```typescript
import { describe, it, expect } from 'vitest';
import { createSwarmHub, createAgentRegistry } from '@optimus/orchestrator';
import { EventBus } from '@optimus/core';

describe('Custom Agent Integration', () => {
  it('should route tasks to the custom agent', async () => {
    const bus = new EventBus();
    const registry = createAgentRegistry();
    const hub = createSwarmHub();
    
    await hub.initialize();
    await hub.spawnAllAgents();
    
    const task = await hub.submitTask({
      type: 'infrastructure',
      title: 'Audit infrastructure',
      description: 'Check deployment configs',
      priority: 'normal',
      requiredCapabilities: ['infrastructure-as-code'],
      metadata: {},
      timeout: 30000,
    });
    
    expect(task.success).toBe(true);
    // Verify routing to agent-theta
  });
});
```

---

## 13. Best Practices

### 13.1 Coding Standards

- Use **strict TypeScript** with all strict checks enabled.
- Use **2-space indentation** and **semicolons**.
- Use **JSDoc comments** on all public exports.
- **No `any` type** — use `unknown` with type guards.
- **Async/await** preferred over raw promises.
- Place tests **adjacent to source**: `src/*.test.ts`.
- **80%+ coverage** for core packages.

### 13.2 Performance Guidelines

- Use `Float32Array` for vector operations (not `number[]`).
- Use LRU caches for frequently accessed data.
- Prefer `Map` over `Object` for dynamic key-value stores.
- Use `EventBus` for cross-component communication (not direct calls).
- Use `PersistenceManager` for all state persistence (atomic writes).

### 13.3 Security Guidelines

- Never hardcode API keys or secrets.
- Never include credentials in logs or error messages.
- Always validate and sanitize tool inputs.
- Always check permissions before executing tools.
- Always use sandboxed execution for untrusted code.

---

*End of Developer Guide — Optimus 3.0 v0.1.0-alpha*
