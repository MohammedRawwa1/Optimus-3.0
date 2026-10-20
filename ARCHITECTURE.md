# MIMO 2.6 Architecture

> **Version:** 0.1.0-alpha  
> **Last Updated:** July 2026  
> **Inspired by:** ruflo-main, superpowers-main, OpenSpace, Second Brain 2.0, ECC-main, graphify-8

---

## Table of Contents

1. [System Overview](#system-overview)
2. [Package Architecture](#package-architecture)
3. [Layer Architecture](#layer-architecture)
4. [Data Flow](#data-flow)
5. [Event System](#event-system)
6. [Component Diagrams](#component-diagrams)
7. [Design Patterns](#design-patterns)
8. [Dependency Graph](#dependency-graph)

---

## System Overview

MIMO 2.6 is a modular, layered framework for orchestrating multi-agent AI systems. It follows a **layered onion architecture** where each layer builds on the services of the layer below, while maintaining clean interfaces through dependency injection and event-driven communication.

```
┌─────────────────────────────────────────────────────────────────────┐
│                         APPLICATION LAYER                            │
│  ┌─────────┐  ┌──────────┐  ┌──────────┐  ┌──────────────────────┐ │
│  │   CLI   │  │ Dashboard│  │ API Srv  │  │  Custom Integrations │ │
│  └────┬────┘  └────┬─────┘  └────┬─────┘  └──────────┬───────────┘ │
├───────┴────────────┴─────────────┴────────────────────┴────────────┤
│                         ORCHESTRATION LAYER                         │
│  ┌────────────────┐  ┌───────────────┐  ┌────────────────────────┐ │
│  │  AgentRegistry  │  │ TaskOrchestr  │  │      SwarmHub         │ │
│  │  Agent CRUD,   │  │  ator         │  │  Topology Management, │ │
│  │  Capabilities  │  │  Queuing,Rtr  │  │  Phase Coordination   │ │
│  └────────┬───────┘  └──────┬────────┘  └─────────┬──────────────┘ │
│           └─────────────────┼─────────────────────┘                │
│                  ┌──────────┴──────────┐                           │
│                  │   Providers Layer    │                           │
│                  │   Model Router      │                           │
│                  │   Provider Catalog  │                           │
│                  └─────────────────────┘                           │
├────────────────────────────────────────────────────────────────────┤
│                         EXECUTION LAYER                              │
│  ┌────────────────┐  ┌────────────────┐  ┌──────────────────────┐  │
│  │  SkillsEngine   │  │ WorkflowEngine │  │    MCP Layer         │  │
│  │  SkillRegistry  │  │ DAG Engine     │  │ MCPServer/MCPBroker │  │
│  │  SkillExecutor  │  │ Cycle Detector│  │ Stdio/HTTP/WS Trnsp │  │
│  │  SkillChain     │  │ Topo Sorter   │  │ Peer Discovery       │  │
│  └────────────────┘  └────────────────┘  └──────────────────────┘  │
├────────────────────────────────────────────────────────────────────┤
│                      REASONING & MEMORY LAYER                        │
│  ┌────────────────┐  ┌────────────────┐  ┌──────────────────────┐  │
│  │  Second Brain   │  │ GraphReasoning │  │   PromptEngine       │  │
│  │  MemoryStore    │  │ GraphBuilder   │  │   TemplateManager   │  │
│  │  HNSW Index     │  │ GraphQuery    │  │   Renderer           │  │
│  │  PatternRecog   │  │ Score/Traverse│  │   Variables          │  │
│  └────────────────┘  └────────────────┘  └──────────────────────┘  │
├────────────────────────────────────────────────────────────────────┤
│                        EXTENSION LAYER                               │
│  ┌────────────────┐  ┌──────────────────────────────────────────┐  │
│  │  PluginSystem   │  │  Plugins (external, loaded at runtime)   │  │
│  │  PluginLoader   │  │  ┌─────────┐ ┌─────────┐ ┌──────────┐  │  │
│  │  Lifecycle Mgr  │  │  │Plugin A │ │Plugin B │ │ Plugin C │  │  │
│  │  Dependencies   │  │  └─────────┘ └─────────┘ └──────────┘  │  │
│  └────────────────┘  └──────────────────────────────────────────┘  │
├────────────────────────────────────────────────────────────────────┤
│                         INFRASTRUCTURE LAYER                         │
│  ┌────────────────┐  ┌────────────────┐  ┌──────────────────────┐  │
│  │   EventBus      │  │     Types      │  │   Core Utilities    │  │
│  │  Pub/Sub,Hist   │  │  SharedTypes,  │  │   Error Classes,    │  │
│  │  Wildcard Subs  │  │  Interfaces    │  │   Result Types      │  │
│  └────────────────┘  └────────────────┘  └──────────────────────┘  │
└─────────────────────────────────────────────────────────────────────┘
```

---

## Package Architecture

### 1. `@optimus/core` — Foundation Layer

The core package provides shared primitives used by every other package.

```mermaid
classDiagram
    class EventBus {
        -handlers: Map~EventType, Set~AsyncCallback~~>
        -wildcardHandlers: Set~AsyncCallback~~
        -history: MimoEvent[]
        +on(eventType, handler): () => void
        +onAny(handler): () => void
        +once(eventType, handler): void
        +emit(event): Promise~void~
        +clear(eventType?): void
        +getHistory(eventType?): MimoEvent[]
        +getSubscriberCount(eventType?): number
        +createEvent(type, source, data, ...): MimoEvent
    }

    class MimoEvent {
        +id: string
        +type: EventType
        +timestamp: string
        +source: string
        +data: Record~string, unknown~
        +correlationId?: string
        +severity?: 'info' | 'warn' | 'error' | 'debug'
    }

    class MimoError {
        +message: string
        +code: string
        +details?: Record~string, unknown~
    }

    class AgentError {
        +agentId: AgentId
    }

    class TaskError {
        +taskId: TaskId
    }

    class SkillError {
        +skillName: string
    }

    MimoError <|-- AgentError
    MimoError <|-- TaskError
    MimoError <|-- SkillError
```

**Key interfaces:**

| Interface | Fields | Description |
|---|---|---|
| `AgentDefinition` | id, name, role, domain, capabilities, config | Agent registration blueprint |
| `AgentState` | id, status, currentTask, metrics, heartbeat | Runtime agent state |
| `TaskDefinition` | id, type, title, priority, input, timeout | Task creation spec |
| `TaskResult` | taskId, status, output, error, metrics | Task execution result |
| `SwarmConfig` | name, topology, maxAgents, messageTimeout | Swarm configuration |

---

### 2. `@optimus/orchestrator` — Orchestration Layer

The orchestrator manages agents, tasks, swarms, and LLM providers.

```mermaid
classDiagram
    class AgentRegistry {
        -agents: Map~AgentId, AgentState~
        -definitions: Map~AgentId, AgentDefinition~
        +register(def: AgentDefinition): AgentId
        +unregister(id: AgentId): boolean
        +getAgent(id: AgentId): AgentState
        +getDefinition(id: AgentId): AgentDefinition
        +findByCapability(name: string): AgentState[]
        +findByRole(role: AgentRole): AgentState[]
        +findByDomain(domain: AgentDomain): AgentState[]
        +getAllAgents(): Map~AgentId, AgentState~
        +listAvailable(): AgentState[]
        +updateStatus(id: AgentId, status: AgentStatus): void
        +updateMetrics(id: AgentId, metrics: Partial~AgentMetrics~): void
    }

    class TaskOrchestrator {
        -queues: Map~TaskPriority, TaskId[]~
        -results: Map~TaskId, TaskResult~
        -taskStatuses: Map~TaskId, TaskStatus~
        +createTask(def: TaskDefinition): TaskId
        +assignNextTask(agentId: AgentId): TaskDefinition
        +completeTask(taskId: TaskId, output: Record~string, unknown~): TaskResult
        +failTask(taskId: TaskId, error: string): TaskResult
        +cancelTask(taskId: TaskId): boolean
        +getTaskResult(taskId: TaskId): TaskResult
        +listTasks(status?: TaskStatus): TaskDefinition[]
        +getQueueLength(priority?: TaskPriority): number
    }

    class SwarmHub {
        -registry: AgentRegistry
        -orchestrator: TaskOrchestrator
        -eventBus: EventBus
        -state: SwarmState
        +initialize(config: SwarmConfig): Promise~void~
        +shutdown(): Promise~void~
        +submitTask(def: TaskDefinition): Promise~TaskDefinition~
        +getState(): SwarmState
        +getHealth(): object
        +getMetrics(): SwarmMetrics
    }

    class ModelRouter {
        -providers: Map~string, LLMProvider~
        -modelRegistry: Map~string, { provider, model }~
        +registerProvider(provider: LLMProvider): void
        +registerModel(alias: string, provider: string, model: string): void
        +route(modelName: string): LLMProvider
        +getAvailableModels(): string[]
    }

    AgentRegistry --> TaskOrchestrator
    SwarmHub --> AgentRegistry
    SwarmHub --> TaskOrchestrator
    SwarmHub --> EventBus
    ModelRouter --> LLMProvider
```

---

### 3. `@optimus/skills-engine` — Skills Execution Layer

```mermaid
classDiagram
    class SkillRegistry {
        -skills: Map~string, SkillDefinition~
        -dependencies: Map~string, string[]~
        +register(skill: SkillDefinition): void
        +get(name: string): SkillDefinition
        +resolve(order: string[]): string[]
        +hasCycle(): boolean
        +list(): SkillDefinition[]
    }

    class SkillExecutor {
        -registry: SkillRegistry
        -eventBus: EventBus
        +execute(name: string, input: object): Promise~object~
    }

    class SkillChain {
        -steps: ChainStep[]
        +addStep(step: ChainStep): SkillChain
        +execute(context: object): Promise~object~
        +getResults(): Map~string, object~
    }

    SkillRegistry --> SkillDefinition
    SkillExecutor --> SkillRegistry
    SkillChain --> ChainStep
    SkillExecutor --> ChainStep
```

**Chain types:**
- `sequential` — Execute skills one after another, passing context
- `parallel` — Execute skills simultaneously, merging results
- `conditional` — Branch based on condition evaluation
- `loop` — Repeat until a condition is met

---

### 4. `@optimus/workflow-engine` — DAG Workflow Layer

```mermaid
classDiagram
    class DAG {
        -nodes: Map~string, DAGNode~
        -edges: DAGEdge[]
        +addNode(id: string, data: object): DAGNode
        +addEdge(from: string, to: string, condition?: string): void
        +getNode(id: string): DAGNode
        +topologicalSort(): string[]
        +detectCycles(): string[][]
        +getEntryNodes(): string[]
        +getLeafNodes(): string[]
    }

    class WorkflowExecutor {
        -dag: DAG
        +execute(context: object): Promise~object~
        +executePartial(startNode: string, context: object): Promise~object~
    }

    WorkflowExecutor --> DAG
```

---

### 5. `@optimus/mcp` — Model Context Protocol Layer

```mermaid
classDiagram
    class MCPServer {
        -tools: Map~string, MCPToolDefinition~
        -handlers: Map~string, Function~
        +registerTool(tool: MCPToolDefinition): void
        +handleRequest(request: object): Promise~object~
        +getCapabilities(): string[]
    }

    class MCPBroker {
        -peers: Map~string, PeerInfo~
        -topics: Map~string, Set~string~~
        +registerPeer(info: PeerInfo): void
        +sendMessage(msg: object): Promise~void~
        +discoverPeers(): PeerInfo[]
    }

    class StdioTransport {
        +start(): void
        +stop(): void
        +onRequest(handler): void
        +sendResponse(id, result): void
    }

    class HTTPTransport {
        -server: Server
        +start(port: number): void
        +stop(): void
        +onRequest(handler): void
    }

    class WebSocketTransport {
        -server: WebSocketServer
        -connections: Set~WebSocket~
        +start(port: number): void
        +stop(): void
        +onRequest(handler): void
    }

    MCPServer --> MCPToolDefinition
    MCPBroker --> PeerInfo
    MCPServer <.. StdioTransport
    MCPServer <.. HTTPTransport
    MCPServer <.. WebSocketTransport
```

---

### 6. `@optimus/second-brain` — Memory & Vector Search

```mermaid
classDiagram
    class MemoryStore {
        -store: Map~string, MemoryEntry~
        -indices: Map~string, VectorIndex~
        +store(id: string, entry: MemoryEntry): void
        +retrieve(id: string): MemoryEntry
        +search(tags: string[]): MemoryEntry[]
        +createIndex(name: string, dims: number): void
        +delete(id: string): boolean
        +clear(): void
    }

    class HnswLite {
        -nodes: HNSWNode[]
        -levels: number[]
        +add(id: string, vector: Float32Array): void
        +remove(id: string): boolean
        +search(query: Float32Array, k: number, threshold?: number): SearchResult[]
        +getStats(): { vectorCount, levelDistribution }
    }

    class VectorIndex {
        -hnsw: HnswLite
        -metadata: Map~string, object~
        +add(id: string, vector: Float32Array, metadata?: object): void
        +search(query: Float32Array, k: number, threshold?: number): SearchResult[]
        +getStats(): object
    }

    MemoryStore --> HnswLite
    MemoryStore --> VectorIndex
```

---

## Data Flow

### Task Execution Lifecycle

```
┌──────────┐    ┌──────────────┐    ┌────────────┐    ┌─────────────┐
│ SwarmHub │    │ TaskOrchest  │    │ AgentReg   │    │ SkillExec   │
│          │    │ rator        │    │ istry      │    │ utor        │
└────┬─────┘    └──────┬───────┘    └─────┬──────┘    └──────┬──────┘
     │                  │                  │                   │
     │  submitTask()    │                  │                   │
     │─────────────────>│                  │                   │
     │                  │  createTask()    │                   │
     │                  │  (status: pending)                   │
     │                  │  emit('task:created')                │
     │                  │                  │                   │
     │                  │  assignNextTask()│                   │
     │                  │─────────────────>│                   │
     │                  │  (find agent by capability)          │
     │                  │<─────────────────│                   │
     │                  │  (status: assigned)                  │
     │                  │  emit('task:assigned')               │
     │                  │                  │                   │
     │                  │                  │  execute()        │
     │                  │                  │──────────────────>│
     │                  │                  │                   │
     │                  │  completeTask()  │                   │
     │                  │<─────────────────│                   │
     │                  │  (status: completed)                 │
     │                  │  emit('task:completed')              │
     │                  │                  │                   │
     │<─────────────────│                  │                   │
     │   TaskResult     │                  │                   │
```

### Event Flow

```
┌─────────────────────────────────────────────────────────────────────┐
│                          EventBus                                    │
│                                                                      │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌────────────────────┐  │
│  │SwarmHub  │  │Orchestra │  │SkillExec │  │ Custom Handler     │  │
│  │          │  │tor       │  │utor      │  │                    │  │
│  └─────┬────┘  └────┬─────┘  └────┬─────┘  └────────┬───────────┘  │
│        │            │             │                   │              │
│        │  emit(e)   │  emit(e)    │  emit(e)         │  on(e)       │
│        └────────────┴─────────────┴───────────────────┘              │
│                         │                                            │
│                         v                                            │
│                  ┌──────────────┐                                    │
│                  │  All handlers│                                    │
│                  │  + wildcard  │                                    │
│                  └──────────────┘                                    │
└─────────────────────────────────────────────────────────────────────┘
```

---

## Design Patterns

### 1. Dependency Injection

The `EventBus` is injected into components rather than instantiated internally:

```typescript
class SwarmHub {
  constructor(
    private registry: AgentRegistry,
    private eventBus: EventBus
  ) { /* ... */ }
}
```

### 2. Observer Pattern (Pub/Sub)

Components communicate through the event bus, not direct calls:

```typescript
bus.on('task:completed', async (event) => {
  await updateDashboard(event);
});
```

### 3. Strategy Pattern (Topology)

Swarm topologies implement different coordination strategies:

```typescript
type TopologyType = 'hierarchical-mesh' | 'mesh' | 'hierarchical' | 'centralized';
```

### 4. Chain of Responsibility (Skills)

Skill chains execute steps in sequence, parallel, or conditionally:

```typescript
const chain = new SkillChain(registry)
  .addStep({ type: 'sequential', skill: 'validate-input' })
  .addStep({ type: 'parallel', skills: ['analyze-data', 'search-web'] })
  .addStep({ type: 'conditional', skill: 'summarize', condition: 'results.length > 0' });
```

### 5. Repository Pattern (Memory)

The memory store abstracts persistence behind a clean interface:

```typescript
memory.store('key', entry);   // Write
memory.retrieve('key');       // Read
memory.search(['tag']);       // Query
```

### 6. Proxy Pattern (MCP Transport)

Transports act as proxies between MCP server and external processes:

```typescript
transport.onRequest(async (msg) => {
  return server.handleRequest(msg);
});
```

---

## Dependency Graph

```
@optimus/core ──> (no dependencies)
         │
         ├──> @optimus/orchestrator ──> @optimus/core
         │                             │
         ├──> @optimus/skills-engine ───> │                           ┌> @optimus/marketing-skills ──> core + skills-engine
         ├──> @optimus/workflow-engine ──>│                           │
         ├──> @optimus/mcp ──────────────>│                           ├> @optimus/social-skills ──> core + skills-engine
         ├──> @optimus/second-brain ─────>│                           │
         ├──> @optimus/graph-reasoning ───>│                           ├> @optimus/agent-templates ──> core
         ├──> @optimus/prompt-engine ────>│                           │
         ├──> @optimus/plugin-system ────>│                           ├> @optimus/taste-engine ──> core
         ├──> @optimus/agent-templates ───>│                            │
         ├──> @optimus/taste-engine ──────>│                           └> @optimus/transitions-engine ──> core
         ├──> @optimus/marketing-skills ──>├── skills-engine
         ├──> @optimus/social-skills ─────>├── skills-engine
         ├──> @optimus/transitions-engine ─>│
         ├──> @optimus/cli ──────────────>│ + orchestrator + skills-engine + second-brain + workflow-engine + mcp + plugin-system + prompt-engine + agent-design + transitions-engine
         └──> @optimus/ui ───────────────>│
```

Build order: `core` → `orchestrator` + `skills-engine` + `workflow-engine` + `mcp` + `second-brain` + `graph-reasoning` + `prompt-engine` + `plugin-system` + `agent-templates` + `taste-engine` + `transitions-engine` → `marketing-skills` + `social-skills` → `cli` + `ui`

---

## Error Handling Strategy

Errors propagate through a typed hierarchy:

```
MimoError (base)
├── AgentError    — Agent-level failures (timeout, offline, crash)
├── TaskError     — Task-level failures (invalid input, execution failure)
└── SkillError    — Skill-level failures (loading error, runtime error)
```

Each error carries a machine-readable `code` and optional `details` for structured handling.

---

## Configuration & Environment

The framework supports configuration through:

1. **SwarmConfig** — Programmatic configuration for swarm topology, agents, and limits
2. **ProviderConfig** — LLM provider configuration (API keys, rate limits, models)
3. **Plugin Manifests** — Plugin metadata, version, and dependencies
4. **Environment Variables** — For secrets (API keys) and deployment-specific settings

```typescript
// Standard env vars expected by the framework
OPTIMUS_LOG_LEVEL      // Logging verbosity (default: 'info')
OPTIMUS_MCP_PORT       // MCP server port (default: 3100)
OPTIMUS_WS_PORT        // WebSocket transport port (default: 3101)
OPENAI_API_KEY      // OpenAI provider key
ANTHROPIC_API_KEY   // Anthropic provider key
// ... other provider API keys
```

---

## Performance Characteristics

| Operation | Expected Latency | Notes |
|---|---|---|
| Agent Registration | < 1ms | In-memory Map |
| Task Creation | < 1ms | In-memory with ID generation |
| Task Assignment | < 5ms | Capability match scan |
| Skill Execution | Varies | Depends on skill complexity |
| HNSW Search (10k vectors) | < 10ms | 150x faster than brute force |
| Graph BFS (1k nodes) | < 5ms | In-memory traversal |
| Event Emission | < 0.5ms | Async with Promise.all |

---

## Security Considerations

- **API keys** are expected to be provided via environment variables, not code
- **MCP transports** support access control through handler validation
- **Plugin system** can validate manifests against a trust policy
- **Error messages** don't leak sensitive information
