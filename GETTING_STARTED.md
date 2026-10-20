# Getting Started with Optimus 3.0

> **Prerequisites:** Node.js >= 20, pnpm >= 9.0

This guide walks you through setting up Optimus 3.0 and building your first multi-agent system.

---

## Table of Contents

1. [Installation](#installation)
2. [Running the Stack Locally](#running-the-stack-locally)
3. [Signing In](#signing-in)
4. [Your First Swarm](#your-first-swarm)
5. [Working with Skills](#working-with-skills)
6. [Building Workflows](#building-workflows)
7. [Using Memory & Vector Search](#using-memory--vector-search)
8. [MCP Integration](#mcp-integration)
9. [Multi-LLM Providers](#multi-llm-providers)
10. [CLI Usage](#cli-usage)
11. [Dashboard UI](#dashboard-ui)
12. [Troubleshooting](#troubleshooting)

> The numbered sections below are the original framework guide and use `mimo`
> CLI/package names in places. The runtime package scope is `@optimus/*`.

---

## Installation

```bash
# Install dependencies (this also builds every workspace package)
pnpm install

# Or build explicitly after install
pnpm build

# Verify the CLI
pnpm cli -- help
```

> `pnpm install` runs the root `prepare` hook, which builds all packages. Set
> `JWT_SECRET` in `.env` (see below) before starting the API — without it the
> server generates a throwaway signing key and every session is invalidated on
> restart.

---

## Running the Stack Locally

`pnpm dev` starts **both** servers in parallel and watches every workspace
package for changes:

| Process | URL | Notes |
| --- | --- | --- |
| Fastify orchestrator API | http://localhost:3100 | REST + `/api/v1/docs` (Swagger UI) |
| MCP WebSocket | ws://localhost:3101/ws/mcp | Real-time agent event stream |
| Next.js dashboard | http://localhost:3000 | Browser UI |

```bash
pnpm dev
```

The API takes a few seconds longer to come up than the web app: it connects to
Redis/Kafka when those are configured and falls back to in-process drivers when
they are not. Wait for `🚀 Optimus 3.0 API Server running` before signing in, or
check http://localhost:3100/api/v1/health.

Prefer containers? `docker compose up -d` runs the same stack plus Postgres,
Redis, Kafka and RabbitMQ — see [docs/deployment-docker-kubernetes.md](docs/deployment-docker-kubernetes.md).

### Pointing local dev at the Compose data tier

Kafka, Redis and PostgreSQL publish host ports, so `pnpm dev` can use them
directly instead of their in-process fallbacks:

```bash
docker compose up -d kafka            # or the whole data tier
python scripts/configure-local-env.py # fills .env with matching URLs
pnpm dev
```

Kafka is published twice: `kafka:9092` for other containers and
`localhost:29092` for host processes. Check what the API actually connected to:

```bash
curl -s localhost:3100/api/v1/infra/bus   # {"transport":"kafka","connected":true,...}
pnpm kafka:roundtrip                      # cross-process publish/subscribe over the broker
```

A `transport` of `memory` means the broker was unreachable or
`OPTIMUS_MESSAGE_TRANSPORT` was unset — the bus degrades silently rather than
failing, so it is worth checking this endpoint when wiring a new environment.

---

## Signing In

The dashboard issues a **stateless HS256 JWT** and hands it to the browser in an
`HttpOnly; SameSite=Strict` cookie; API and CLI clients use the same token via
`Authorization: Bearer` or `x-api-key`.

1. Open http://localhost:3000/login
2. Choose **Create one** to register — any email plus a password of at least 8
   characters. There is no email verification step in local development.
3. You land on the dashboard; `GET /api/v1/auth/session` validates the cookie on
   every page load.

Google sign-in is wired up but stays disabled until the orchestrator has
`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`; email + password needs no external
configuration.

### How the browser reaches the API

The client calls `/api/v1/*` **on its own origin**. The Next server proxies those
requests to the orchestrator (`ORCHESTRATOR_URL`, default
`http://localhost:3100`), so credentialed requests are same-origin — no CORS
allow-list and no cross-port cookie rules to get wrong.

Point `NEXT_PUBLIC_API_URL` at an absolute URL only when the frontend must talk
to a different API origin; if you do, set `CORS_ORIGIN` on the API to that exact
origin (a literal `*` is rejected by browsers on credentialed requests, and the
API treats it as "reflect the request origin" instead).

### If sign-in fails

| Symptom | Cause |
| --- | --- |
| "Could not reach the Optimus API at …" | API not running — start `pnpm dev`, or check `/api/v1/health` |
| You are signed out after every code change | `JWT_SECRET` is unset, so each restart mints a new key: `openssl rand -hex 32` into `.env` |
| Signed in, then bounced back to `/login` | The session cookie was dropped. Over plain HTTP on a LAN IP, keep `OPTIMUS_COOKIE_SECURE=auto` (a forced-`Secure` cookie is silently discarded) |
| `ORCHESTRATOR_UNREACHABLE` from the browser | The web server cannot reach the API — fix `ORCHESTRATOR_URL` (inside Compose it is `http://api:3100`) |

---

## Your First Swarm

### Step 1: Create a Minimal Agent System

Create a file `examples/quickstart-swarm.ts`:

```typescript
import { EventBus } from '@optimus/core';
import {
  AgentRegistry,
  TaskOrchestrator,
  SwarmHub,
  SwarmConfigBuilder,
} from '@optimus/orchestrator';

async function main() {
  // 1. Core infrastructure
  const bus = new EventBus();
  const registry = new AgentRegistry(bus);
  const orchestrator = new TaskOrchestrator(bus);

  // 2. Register agents
  const researcherId = registry.register({
    id: 'researcher-1',
    name: 'Alpha Research',
    role: 'Research Analyst',
    domain: 'research',
    description: 'Conducts research and analysis tasks',
    capabilities: [
      { name: 'search', description: 'Web search capability', version: '1.0' },
      { name: 'analyze', description: 'Data analysis capability', version: '1.0' },
    ],
    config: {
      maxConcurrency: 3,
      timeout: 30000,
      retryAttempts: 3,
      allowedTools: [],
    },
  });

  const devId = registry.register({
    id: 'developer-1',
    name: 'Beta Dev',
    role: 'Software Engineer',
    domain: 'development',
    description: 'Implements and reviews code changes',
    capabilities: [
      { name: 'code-gen', description: 'Code generation', version: '1.0' },
      { name: 'review', description: 'Code review', version: '1.0' },
      { name: 'test', description: 'Test writing', version: '1.0' },
    ],
    config: {
      maxConcurrency: 2,
      timeout: 60000,
      retryAttempts: 3,
      allowedTools: [],
    },
  });

  console.log('Registered agents:', researcherId, devId);

  // 3. Set up swarm
  const swarmHub = new SwarmHub(registry, bus);
  await swarmHub.initialize({
    name: 'development-swarm',
    topology: 'hierarchical-mesh',
    maxAgents: 5,
    messageTimeout: 30000,
    retryAttempts: 3,
    healthCheckInterval: 30000,
    loadBalancingStrategy: 'capability-match',
  });

  // 4. Subscribe to events
  bus.on('agent:spawned', (e) => console.log('Agent spawned:', e.data));
  bus.on('task:completed', (e) => console.log('Task completed:', e.data));

  // 5. Submit a task
  const task = await swarmHub.submitTask({
    type: 'research',
    title: 'Analyze Latest Code Changes',
    description: 'Review the latest commit and generate a summary',
    priority: 'high',
    input: { repo: 'my-org/my-repo', commit: 'abc123' },
    requiredCapabilities: ['search', 'analyze'],
    metadata: {},
    createdAt: new Date().toISOString(),
    timeout: 60000,
  });

  console.log('Task submitted:', task.id);

  // 6. Check results
  const result = orchestrator.getTaskResult(task.id);
  if (result) {
    console.log('Result:', result);
  }

  // 7. Clean up
  await swarmHub.shutdown();
}

main().catch(console.error);
```

Run it:

```bash
npx tsx examples/quickstart-swarm.ts
```

### Step 2: Pattern — Event-Driven Monitoring

Subscribe to specific events to monitor your swarm:

```typescript
// Monitor task lifecycle
bus.on('task:created', (e) => {
  console.log(`[${e.timestamp}] Task created: ${e.data.taskId}`);
});

bus.on('task:assigned', (e) => {
  console.log(`Task ${e.data.taskId} → Agent ${e.data.agentId}`);
});

bus.on('task:completed', (e) => {
  console.log(`✅ Task ${e.data.taskId} completed in ${e.data.executionTime}ms`);
});

bus.on('task:failed', (e) => {
  console.error(`❌ Task ${e.data.taskId} failed: ${e.data.error}`);
});

// Error monitoring
bus.on('system:error', (e) => {
  console.error(`[CRITICAL] ${e.data.message}`);
});
```

---

## Working with Skills

### Register and Execute a Skill

```typescript
import { SkillRegistry, SkillExecutor, SkillChain } from '@optimus/skills-engine';
import { EventBus } from '@optimus/core';

const bus = new EventBus();
const registry = new SkillRegistry();
const executor = new SkillExecutor(registry, bus);

// Register skills
registry.register({
  name: 'validate-input',
  version: '1.0.0',
  description: 'Validates input parameters',
  handler: async (input) => ({
    valid: true,
    sanitized: input,
  }),
  inputSchema: { type: 'object' },
  outputSchema: { type: 'object' },
});

registry.register({
  name: 'analyze-data',
  version: '1.0.0',
  description: 'Analyzes data for patterns',
  handler: async (input) => ({
    patterns: ['pattern-a', 'pattern-b'],
    confidence: 0.85,
  }),
  inputSchema: { type: 'object' },
  outputSchema: { type: 'object' },
});

// Execute a skill directly
const result = await executor.execute('validate-input', { data: 'test' });
console.log('Validation:', result);

// Build a skill chain
const chain = new SkillChain(registry)
  .addStep({
    type: 'sequential',
    skill: 'validate-input',
    inputMap: (ctx) => ctx.rawInput,
  })
  .addStep({
    type: 'sequential',
    skill: 'analyze-data',
    inputMap: (ctx) => ctx.getResult('validate-input'),
  });

const chainResult = await chain.execute({ rawInput: { dataset: 'sample.csv' } });
console.log('Chain result:', chainResult.getResults());
```

### Skill Chain Types

```typescript
// Sequential — execute in order
chain.addStep({ type: 'sequential', skill: 'step-1' });
chain.addStep({ type: 'sequential', skill: 'step-2' });

// Parallel — execute simultaneously
chain.addStep({
  type: 'parallel',
  skills: ['scrape-web', 'query-database', 'read-files'],
});

// Conditional — branch based on result
chain.addStep({
  type: 'conditional',
  skill: 'summarize',
  condition: 'results.data.length > 0',
  fallback: 'log-warning',
});
```

---

## Building Workflows

DAG-based workflows let you model complex execution flows.

```typescript
import { DAG, WorkflowExecutor } from '@optimus/workflow-engine';

// Define the workflow graph
const dag = new DAG();

dag.addNode('fetch-data', {
  action: 'fetch',
  url: 'https://api.example.com/data',
});

dag.addNode('process-data', {
  action: 'process',
  algorithm: 'nlp',
});

dag.addNode('store-results', {
  action: 'store',
  target: 'database',
});

dag.addNode('notify', {
  action: 'notify',
  channel: 'slack',
});

// Define dependencies
dag.addEdge('fetch-data', 'process-data');
dag.addEdge('process-data', 'store-results');
dag.addEdge('process-data', 'notify');

// Check for cycles (should be none)
const cycles = dag.detectCycles();
if (cycles.length > 0) {
  console.error('Cycles detected:', cycles);
  process.exit(1);
}

// Execute the workflow
const executor = new WorkflowExecutor(dag);
const workflowResult = await executor.execute({
  workflowId: 'wf-001',
  startedAt: new Date().toISOString(),
});

console.log('Workflow complete:', workflowResult);

// Partial execution — start from a specific node
const partialResult = await executor.executePartial('process-data', {
  workflowId: 'wf-002',
  from: 'process-data',
});
```

---

## Using Memory & Vector Search

### Basic Memory Operations

```typescript
import { MemoryStore } from '@optimus/second-brain';

const memory = new MemoryStore();

// Store knowledge entries
memory.store('finding-1', {
  content: 'Agent A completed 95% of tasks successfully',
  tags: ['agent-a', 'performance', 'metrics'],
  source: 'monitor-service',
  timestamp: new Date().toISOString(),
  metadata: { confidence: 0.95 },
});

memory.store('finding-2', {
  content: 'HNSW indexing provides 150x faster search than brute force',
  tags: ['hnsw', 'vector-search', 'optimization'],
  source: 'benchmark-suite',
  timestamp: new Date().toISOString(),
  metadata: { confidence: 0.99 },
});

// Retrieve specific memory
const entry = memory.retrieve('finding-1');
console.log('Retrieved:', entry);

// Search by tags
const results = memory.search(['hnsw', 'vector-search']);
console.log('Search results:', results);
```

### HNSW Vector Search

```typescript
import { HnswLite, cosineSimilarity } from '@optimus/second-brain';

// Create HNSW index
// Parameters: M (connections per layer), maxConn, maxElements, metric
const hnsw = new HnswLite(16, 200, 10000, 'cosine');

// Add vectors with IDs
hnsw.add('doc-1', new Float32Array([0.1, 0.2, 0.3, 0.4]));
hnsw.add('doc-2', new Float32Array([0.5, 0.6, 0.7, 0.8]));
hnsw.add('doc-3', new Float32Array([0.9, 0.9, 0.1, 0.1]));

// Search for nearest neighbors
const query = new Float32Array([0.15, 0.25, 0.35, 0.45]);
const nearest = hnsw.search(query, 2);
console.log('Nearest neighbors:', nearest);

// Each result: { id: string, distance: number, vector: Float32Array }

// Compute direct similarity
const sim = cosineSimilarity(
  new Float32Array([0.1, 0.2]),
  new Float32Array([0.3, 0.4])
);
console.log('Cosine similarity:', sim); // ~0.98
```

---

## MCP Integration

### MCP Server with HTTP Transport

```typescript
import { MCPServer } from '@optimus/mcp';
import { HTTPTransport } from '@optimus/mcp/transport';

const server = new MCPServer({
  name: 'mimo-analyzer',
  version: '0.1.0',
  transport: 'http',
  tools: [
    {
      name: 'analyze_code',
      description: 'Analyze source code for issues',
      inputSchema: {
        type: 'object',
        properties: {
          code: { type: 'string' },
          language: { type: 'string' },
        },
        required: ['code'],
      },
      handler: 'code-analyzer',
    },
    {
      name: 'search_memory',
      description: 'Search the knowledge store',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          limit: { type: 'number', default: 10 },
        },
        required: ['query'],
      },
      handler: 'memory-search',
    },
  ],
  capabilities: ['analysis', 'memory'],
  config: { maxRequestSize: '1mb' },
});

// Register tool handlers
server.registerHandler('code-analyzer', async (input) => {
  // Analysis logic here
  return { issues: [], complexity: 'medium' };
});

// Start HTTP transport
const transport = new HTTPTransport();
transport.onRequest(async (msg) => server.handleRequest(msg));
await transport.start(3100);
console.log('MCP Server running on http://localhost:3100');
```

### MCP Broker for Peer Discovery

```typescript
import { MCPBroker } from '@optimus/mcp';

const broker = new MCPBroker();

// Register peer agents
broker.registerPeer({
  id: 'peer-1',
  name: 'Data Processor',
  capabilities: ['extraction', 'transformation'],
  endpoint: 'http://localhost:3101',
  status: 'online',
  lastSeen: new Date().toISOString(),
});

broker.registerPeer({
  id: 'peer-2',
  name: 'ML Analyzer',
  capabilities: ['classification', 'clustering'],
  endpoint: 'http://localhost:3102',
  status: 'online',
  lastSeen: new Date().toISOString(),
});

// Discover peers by capability
const analyzers = broker.discoverPeers().filter(
  (p) => p.capabilities.includes('classification')
);
console.log('Available analyzers:', analyzers);

// Send a message to a peer
await broker.sendMessage({
  from: 'orchestrator',
  to: 'peer-2',
  type: 'request',
  payload: { action: 'classify', data: { text: 'Sample input' } },
  id: 'msg-001',
  timestamp: new Date().toISOString(),
});
```

---

## Multi-LLM Providers

```typescript
import { ModelRouter, ProviderCatalog, LLMRequest } from '@optimus/orchestrator';

// Register available providers
const router = new ModelRouter();

// Register providers with their configurations
router.registerProvider({
  name: 'openai',
  apiKey: process.env.OPENAI_API_KEY,
  baseUrl: 'https://api.openai.com/v1',
  models: ['gpt-4o', 'gpt-4o-mini', 'gpt-3.5-turbo'],
  rateLimit: 100,
  rateWindow: 60,
});

router.registerProvider({
  name: 'anthropic',
  apiKey: process.env.ANTHROPIC_API_KEY,
  baseUrl: 'https://api.anthropic.com/v1',
  models: ['claude-3-5-sonnet-20241022', 'claude-3-opus-20240229'],
  rateLimit: 50,
  rateWindow: 60,
});

// Register model aliases
router.registerModel('gpt-4o', 'openai', 'gpt-4o');
router.registerModel('claude-sonnet', 'anthropic', 'claude-3-5-sonnet-20241022');

// Route a request
const provider = router.route('gpt-4o');
console.log('Routed to:', provider.name);

// Available models
const models = router.getAvailableModels();
console.log('Available:', models);
```

---

## CLI Usage

```bash
mimo help                     # Show help
mimo version                  # Show version

# Agent & Swarm Management
mimo agent list               # List all agents
mimo swarm init               # Initialize a new swarm
mimo swarm start              # Start a swarm
mimo swarm stop               # Stop a swarm
mimo swarm status             # Check swarm status
mimo task create              # Submit a new task
mimo workflow run             # Run a workflow
mimo mcp start                # Start MCP server

# Skills & Knowledge
mimo skill list               # List loaded skills
mimo brain store              # Store a memory entry
mimo brain query              # Query memory store
mimo learn                    # Extract patterns from work

# New Package Commands (Loop 2/3)
mimo templates list           # List 15+ agent platform templates
mimo templates info <id>      # View template details
mimo taste profiles           # List taste evaluation profiles
mimo taste evaluate <profile> # Evaluate output quality
mimo marketing list           # List 47 marketing skills
mimo marketing info <name>    # View marketing skill details
mimo social list              # List 17 social media skills
mimo transitions list         # List 21 UI animation recipes
mimo transitions apply <recipe> # Apply a transition recipe
```

---

## Dashboard UI

The dashboard package provides a real-time monitoring interface. You can embed it in any web application:

```typescript
import { renderDashboard } from '@optimus/ui';

// Mount the dashboard to a DOM element
const container = document.getElementById('mimo-dashboard');
if (container) {
  renderDashboard(container);
}
```

The dashboard includes:
- **Live agent status** — Online, busy, and error states with visual indicators
- **Performance charts** — Task completion rates and response times
- **Task tracking** — Real-time task list with status badges
- **Agent table** — Detailed agent info including capabilities, uptime, and task counts

---

## Troubleshooting

### Common Issues

| Issue | Solution |
|---|---|
| `pnpm install` fails | Ensure Node.js >= 20 and pnpm >= 9 are installed. Run `node --version` and `pnpm --version`. |
| Build errors | Run `pnpm clean` then `pnpm install` again. If errors persist, check individual packages with `pnpm build:core`. |
| `MimoEvent.create()` not found | This API was removed. Use `EventBus.createEvent()` instead. |
| TypeScript strict mode errors | If using this framework as a dependency, ensure `strict: true` in your `tsconfig.json`. |
| Event handlers not firing | Ensure you subscribed after creating the EventBus but before emitting events. |
| Provider API errors | Verify API keys are set as environment variables (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, etc.). |

### Getting Help

- Open an issue on [GitHub](https://github.com/mimo/mimo-2.6/issues)
- Check [ARCHITECTURE.md](./ARCHITECTURE.md) for detailed design docs
- Review [API Reference](./docs/api/INDEX.md) for full type documentation
