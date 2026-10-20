# MIMO 2.6 — API Reference

> **Generated from source** | **Version:** 0.1.0-alpha

---

## Package Index

| Package | Exports | Description |
|---|---|---|
| [`@optimus/core`](#mimocore) | EventBus, types, error classes, utilities | Shared foundation |
| [`@optimus/orchestrator`](#mimoorchestrator) | AgentRegistry, TaskOrchestrator, SwarmHub, ModelRouter | Agent orchestration |
| [`@optimus/skills-engine`](#mimoskills-engine) | SkillRegistry, SkillExecutor, SkillChain | Skill management |
| [`@optimus/workflow-engine`](#mimoworkflow-engine) | DAG, WorkflowExecutor | DAG workflows |
| [`@optimus/mcp`](#mimomcp) | MCPServer, MCPBroker, Transports | MCP integration |
| [`@optimus/second-brain`](#mimosecond-brain) | MemoryStore, HnswLite, VectorIndex | Memory & vector search |
| [`@optimus/graph-reasoning`](#mimograph-reasoning) | GraphBuilder, GraphQueryEngine | Knowledge graphs |
| [`@optimus/prompt-engine`](#mimoprompt-engine) | TemplateManager | Prompt templates |
| [`@optimus/plugin-system`](#mimoplugin-system) | PluginLoader | Plugin management |
| [`@optimus/cli`](#mimocli) | CLI commands | Command-line interface |
| [`@optimus/ui`](#mimoui) | renderDashboard | Dashboard UI |

---

## `@optimus/core`

### EventBus

Central publish-subscribe event system.

```typescript
import { EventBus } from '@optimus/core';

const bus = new EventBus(maxHistory?: number);
```

| Method | Signature | Description |
|---|---|---|
| `on` | `(type: EventType, handler: AsyncCallback<MimoEvent>) => () => void` | Subscribe to event type, returns unsubscribe |
| `onAny` | `(handler: AsyncCallback<MimoEvent>) => () => void` | Subscribe to all events |
| `once` | `(type: EventType, handler: AsyncCallback<MimoEvent>) => void` | Subscribe for one event, then auto-unsubscribe |
| `emit` | `(event: MimoEvent) => Promise<void>` | Emit an event to all subscribers |
| `clear` | `(eventType?: EventType) => void` | Remove handlers (all or by type) |
| `getHistory` | `(eventType?: EventType) => MimoEvent[]` | Get event history |
| `getSubscriberCount` | `(eventType?: EventType) => number` | Get subscriber count |
| `createEvent` | `(type, source, data, correlationId?, severity?) => MimoEvent` | Create a typed event (static) |

### Types

| Type/Interface | Description |
|---|---|
| `AgentId`, `AgentRole`, `AgentDomain` | Agent identifier types |
| `AgentStatus` | `'idle' \| 'busy' \| 'error' \| 'offline' \| 'initializing'` |
| `AgentCapability` | `{ name, description, version, parameters? }` |
| `AgentDefinition` | Full agent registration spec |
| `AgentConfig` | `{ maxConcurrency, timeout, retryAttempts, allowedTools, model?, temperature? }` |
| `AgentState` | Runtime agent state |
| `AgentMetrics` | `{ tasksCompleted, tasksFailed, totalExecutionTime, averageLatency }` |
| `TaskId`, `TaskStatus`, `TaskPriority` | Task identifier types |
| `TaskDefinition` | Full task creation spec |
| `TaskResult` | `{ taskId, status, output, error?, startedAt, completedAt, metrics }` |
| `SwarmConfig` | `{ name, topology, maxAgents, messageTimeout, retryAttempts, healthCheckInterval, loadBalancingStrategy }` |
| `SwarmState`, `SwarmMetrics` | Swarm runtime state |
| `TransportType` | `'stdio' \| 'http' \| 'websocket' \| 'in-process'` |
| `MCPToolDefinition`, `MCPServerDefinition` | MCP type definitions |
| `EventType` | All 30+ event types in the system |
| `MimoEvent` | `{ id, type, timestamp, source, data, correlationId?, severity? }` |
| `DeepPartial<T>` | Recursive partial type |
| `AsyncCallback<T>` | Async handler type |
| `Result<T, E>` | `{ success: true, value: T } \| { success: false, error: E }` |

### Error Classes

| Class | Constructor | Use Case |
|---|---|---|
| `MimoError` | `(message, code, details?)` | Base error |
| `AgentError` | `(message, agentId, details?)` | Agent-level errors |
| `TaskError` | `(message, taskId, details?)` | Task-level errors |
| `SkillError` | `(message, skillName, details?)` | Skill-level errors |

### Utility Functions

| Function | Signature | Description |
|---|---|---|
| `success` | `<T>(value: T) => Result<T>` | Create success result |
| `failure` | `<E>(error: E) => Result<never, E>` | Create failure result |

### Constants

| Constant | Value | Description |
|---|---|---|
| `OPTIMUS_VERSION` | `{ major: 0, minor: 1, patch: 0, prerelease: 'alpha', full: '0.1.0-alpha', buildDate }` | Version info |
| `OPTIMUS_INFO` | `{ name, version, description, components }` | Framework info |
| `globalEventBus` | `EventBus` instance | Global singleton event bus |

---

## `@optimus/orchestrator`

### AgentRegistry

```typescript
import { AgentRegistry } from '@optimus/orchestrator';
const registry = new AgentRegistry(eventBus: EventBus);
```

| Method | Signature | Description |
|---|---|---|
| `register` | `(def: AgentDefinition) => AgentId` | Register a new agent |
| `unregister` | `(id: AgentId) => boolean` | Remove an agent |
| `getAgent` | `(id: AgentId) => AgentState` | Get agent state |
| `getDefinition` | `(id: AgentId) => AgentDefinition` | Get agent definition |
| `findByCapability` | `(name: string) => AgentState[]` | Find agents by capability |
| `findByRole` | `(role: AgentRole) => AgentState[]` | Find agents by role |
| `findByDomain` | `(domain: AgentDomain) => AgentState[]` | Find agents by domain |
| `getAllAgents` | `() => Map<AgentId, AgentState>` | Get all agent states |
| `listAvailable` | `() => AgentState[]` | List idle agents |
| `updateStatus` | `(id: AgentId, status: AgentStatus) => void` | Update agent status |
| `updateMetrics` | `(id: AgentId, metrics: Partial<AgentMetrics>) => void` | Update agent metrics |

### TaskOrchestrator

```typescript
import { TaskOrchestrator } from '@optimus/orchestrator';
const orchestrator = new TaskOrchestrator(eventBus: EventBus);
```

| Method | Signature | Description |
|---|---|---|
| `createTask` | `(def: TaskDefinition) => TaskId` | Create and queue a task |
| `assignNextTask` | `(agentId: AgentId) => TaskDefinition` | Assign highest priority task |
| `completeTask` | `(taskId, output) => TaskResult` | Mark task as completed |
| `failTask` | `(taskId, error) => TaskResult` | Mark task as failed (with retry) |
| `cancelTask` | `(taskId) => boolean` | Cancel a queued task |
| `getTaskResult` | `(taskId) => TaskResult` | Get execution result |
| `listTasks` | `(status?: TaskStatus) => TaskDefinition[]` | List tasks by status |
| `getQueueLength` | `(priority?: TaskPriority) => number` | Queue size |

### SwarmHub

```typescript
import { SwarmHub } from '@optimus/orchestrator';
const hub = new SwarmHub(registry: AgentRegistry, eventBus: EventBus);
```

| Method | Signature | Description |
|---|---|---|
| `initialize` | `(config: SwarmConfig) => Promise<void>` | Initialize the swarm |
| `shutdown` | `() => Promise<void>` | Shutdown the swarm |
| `submitTask` | `(def: TaskDefinition) => Promise<TaskDefinition>` | Submit a task |
| `getState` | `() => SwarmState` | Get swarm state |
| `getHealth` | `() => { status, uptime, agentCount, taskCount }` | Health check |
| `getMetrics` | `() => SwarmMetrics` | Swarm metrics |

### ModelRouter & Providers

```typescript
import { ModelRouter } from '@optimus/orchestrator';
const router = new ModelRouter();
```

| Method | Signature | Description |
|---|---|---|
| `registerProvider` | `(config: ProviderConfig) => void` | Register an LLM provider |
| `registerModel` | `(alias, provider, model) => void` | Register model alias |
| `route` | `(modelName: string) => { name, execute }` | Route to a provider |
| `getAvailableModels` | `() => string[]` | List available models |

Supported providers: `openai`, `anthropic`, `google`, `meta`, `mistral`, `cohere`, `deepseek`, `grok`, `perplexity`, `together`, `groq`, `fireworks`

---

## `@optimus/skills-engine`

### SkillRegistry

```typescript
import { SkillRegistry } from '@optimus/skills-engine';
const registry = new SkillRegistry();
```

| Method | Signature | Description |
|---|---|---|
| `register` | `(skill: SkillDefinition) => void` | Register a skill |
| `get` | `(name: string) => SkillDefinition` | Get skill by name |
| `resolve` | `(order: string[]) => string[]` | Resolve dependency order |
| `hasCycle` | `() => boolean` | Check for circular dependencies |
| `list` | `() => SkillDefinition[]` | List all skills |

### SkillExecutor

```typescript
import { SkillExecutor } from '@optimus/skills-engine';
const executor = new SkillExecutor(registry, eventBus);
```

| Method | Signature | Description |
|---|---|---|
| `execute` | `(name: string, input) => Promise<object>` | Execute a skill |

### SkillChain

```typescript
import { SkillChain } from '@optimus/skills-engine';
const chain = new SkillChain(registry);
```

| Method | Signature | Description |
|---|---|---|
| `addStep` | `(step: ChainStep) => SkillChain` | Add a step (chainable) |
| `execute` | `(context) => Promise<Map<string, object>>` | Execute the chain |
| `getResults` | `() => Map<string, object>` | Get execution results |

---

## `@optimus/workflow-engine`

### DAG

```typescript
import { DAG } from '@optimus/workflow-engine';
const dag = new DAG();
```

| Method | Signature | Description |
|---|---|---|
| `addNode` | `(id: string, data?) => DAGNode` | Add a node |
| `addEdge` | `(from, to, condition?) => void` | Add a directed edge |
| `getNode` | `(id: string) => DAGNode` | Get node by ID |
| `topologicalSort` | `() => string[]` | Topological ordering |
| `detectCycles` | `() => string[][]` | Detect cycles |
| `getEntryNodes` | `() => string[]` | Entry point nodes |
| `getLeafNodes` | `() => string[]` | Terminal nodes |

### WorkflowExecutor

```typescript
import { WorkflowExecutor } from '@optimus/workflow-engine';
const executor = new WorkflowExecutor(dag);
```

| Method | Signature | Description |
|---|---|---|
| `execute` | `(context) => Promise<object>` | Execute full workflow |
| `executePartial` | `(startNode, context) => Promise<object>` | Execute from node |

---

## `@optimus/mcp`

### MCPServer

```typescript
import { MCPServer } from '@optimus/mcp';
const server = new MCPServer(def: MCPServerDefinition);
```

| Method | Signature | Description |
|---|---|---|
| `registerTool` | `(tool: MCPToolDefinition) => void` | Register a tool |
| `handleRequest` | `(request) => Promise<object>` | Handle incoming request |
| `getCapabilities` | `() => string[]` | Server capabilities |

### MCPBroker

```typescript
import { MCPBroker } from '@optimus/mcp';
```

| Method | Signature | Description |
|---|---|---|
| `registerPeer` | `(info: PeerInfo) => void` | Register a peer |
| `sendMessage` | `(msg) => Promise<void>` | Send message to peer |
| `discoverPeers` | `() => PeerInfo[]` | Discover available peers |

### Transports

```typescript
import { StdioTransport, HTTPTransport, WebSocketTransport } from '@optimus/mcp/transport';
```

Each transport implements:
- `start()` / `stop()` — Lifecycle management
- `onRequest(handler)` — Set the request handler function
- `sendResponse(id, result)` — Send response back

---

## `@optimus/second-brain`

### MemoryStore

```typescript
import { MemoryStore } from '@optimus/second-brain';
```

| Method | Signature | Description |
|---|---|---|
| `store` | `(id: string, entry) => void` | Store a memory entry |
| `retrieve` | `(id: string) => MemoryEntry` | Retrieve by ID |
| `search` | `(tags: string[]) => MemoryEntry[]` | Search by tags |
| `createIndex` | `(name: string, dims: number) => void` | Create vector index |
| `delete` | `(id: string) => boolean` | Delete an entry |
| `clear` | `() => void` | Clear all memory |

### HnswLite

```typescript
import { HnswLite } from '@optimus/second-brain';
const hnsw = new HnswLite(M: number, maxConn: number, maxElements: number, metric: 'cosine' | 'dot' | 'euclidean');
```

| Method | Signature | Description |
|---|---|---|
| `add` | `(id: string, vector: Float32Array) => void` | Add a vector |
| `remove` | `(id: string) => boolean` | Remove a vector |
| `search` | `(query, k, threshold?) => SearchResult[]` | K-nearest neighbors |
| `getStats` | `() => { vectorCount, levelDistribution }` | Index statistics |

### VectorIndex

```typescript
import { VectorIndex } from '@optimus/second-brain';
const index = new VectorIndex(M, maxConn, maxElements, metric);
```

| Method | Signature | Description |
|---|---|---|
| `add` | `(id, vector, metadata?) => void` | Add vector with metadata |
| `search` | `(query, k, threshold?) => SearchResult[]` | Search with metadata |
| `getStats` | `() => object` | Index statistics |

---

## `@optimus/graph-reasoning`

### GraphBuilder

```typescript
import { GraphBuilder } from '@optimus/graph-reasoning';
const builder = new GraphBuilder();
```

| Method | Signature | Description |
|---|---|---|
| `addNode` | `(id, label, metadata?) => GraphNode` | Add a node |
| `addEdge` | `(from, to, label?, weight?) => void` | Add a directed edge |
| `getNode` | `(id: string) => GraphNode` | Get node by ID |
| `toJSON` | `() => object` | Serialize to JSON |

### GraphQueryEngine

```typescript
import { GraphQueryEngine } from '@optimus/graph-reasoning';
const engine = new GraphQueryEngine(graph: DependencyGraph);
```

| Method | Signature | Description |
|---|---|---|
| `query` | `(query: string) => QueryResult` | Full query with scoring |
| `bfs` | `(seeds: string[], maxDepth?) => { nodes, edges }` | BFS traversal |
| `dfs` | `(seeds: string[], maxDepth?) => { nodes, edges }` | DFS traversal |
| `scoreNodes` | `(query: string) => [number, string, string][]` | Score nodes by relevancy |

---

## `@optimus/prompt-engine`

### TemplateManager

```typescript
import { TemplateManager } from '@optimus/prompt-engine';
const manager = new TemplateManager();
```

| Method | Signature | Description |
|---|---|---|
| `register` | `(name, template) => void` | Register a template |
| `get` | `(name: string) => string` | Get a template |
| `render` | `(name, variables) => string` | Render with variables |
| `list` | `() => string[]` | List template names |

Template syntax: `{{ variableName }}` for variable substitution.

---

## `@optimus/plugin-system`

### PluginLoader

```typescript
import { PluginLoader } from '@optimus/plugin-system';
const loader = new PluginLoader();
```

| Method | Signature | Description |
|---|---|---|
| `load` | `(manifest: PluginManifest) => void` | Load a plugin |
| `activate` | `(name: string) => void` | Activate a plugin |
| `deactivate` | `(name: string) => void` | Deactivate a plugin |
| `unload` | `(name: string) => void` | Unload a plugin |
| `list` | `() => PluginStatus[]` | List all plugins |
| `isActive` | `(name: string) => boolean` | Check if active |

---

## `@optimus/cli`

### CLI Commands

```bash
mimo help         # Show help with all commands and packages
mimo version      # Show MIMO version
```

---

## `@optimus/ui`

### renderDashboard

```typescript
import { renderDashboard } from '@optimus/ui';
renderDashboard(container: HTMLElement): void
```

Renders the full MIMO operations dashboard into a DOM element. The dashboard includes:
- Agent status table with online/busy/error indicators
- Performance line chart (tasks completed, response time)
- Doughnut chart showing agent distribution
- Recent tasks feed
- Sidebar navigation with Dashboard, Agents, Tasks, Workflows, Memory, Settings
- Search bar and deploy button
- KPI cards (Active Agents, Success Rate, Response Time, Tasks Today)

---

## Type Index

For the complete type definitions, see `packages/core/src/types.ts` in the source code.
