# Optimus 3.0 — Architecture Specification

> **Version:** 0.1.0-alpha  
> **Last Updated:** July 2026  
> **Status:** Active Development

---

## 1. System Overview

Optimus 3.0 is a layered multi-agent orchestration framework. It follows an **onion architecture** where each layer builds on the services of the layer below, with clean interfaces through dependency injection and event-driven communication.

### 1.1 Architecture Diagram

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                          USER FACING LAYER                                     │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────────────────────────┐  │
│  │ Web App  │  │ Terminal │  │ Desktop  │  │ Communication Hub            │  │
│  │ (React   │  │ (REPL    │  │ (Elect-  │  │ ┌───┬───┬───┬───┬───┬────┐  │  │
│  │  Next.js)│  │  CLI)    │  │  ron)    │  │ │WA │TG │DS │SL │SG │SMS │  │  │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘  │ └───┴───┴───┴───┴───┴────┘  │  │
│       └─────────────┴─────────────┴─────────┴──────────────────────────────┘  │
│                                              │                                │
├──────────────────────────────────────────────┼────────────────────────────────┤
│              API GATEWAY (Fastify 5)         │                                │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌───┴────────┐ ┌──────────────────┐  │
│  │ Agent    │ │ Task     │ │ Swarm    │ │ Chat/Stream │ │ Tenant/Auth      │  │
│  │ API      │ │ API      │ │ API      │ │ API (SSE)   │ │ API              │  │
│  └──────────┘ └──────────┘ └──────────┘ └─────────────┘ └──────────────────┘  │
├──────────────────────────────────────────────────────────────────────────────┤
│                         ORCHESTRATION LAYER                                    │
│                                                                                │
│  ┌──────────────────────────────────────────────────────────────────────┐     │
│  │  SwarmHub — Topology Manager                                          │     │
│  │  Topologies: Mesh | Hierarchical | Hierarchical-Mesh | Centralized    │     │
│  │  Responsibilities: Agent lifecycle, task dispatch, health monitoring   │     │
│  └──────────────────────────────────────────────────────────────────────┘     │
│  ┌──────────────────────────────────────────────────────────────────────┐     │
│  │  MoE Router — 5-Priority Cascade (IntelligencePipeline subset)       │     │
│  │  P1: SONA Neural Optimizer → P2: Q-Learning Router → P3: Keyword    │     │
│  │  P4: Cost-Aware Dispatch → P5: Default Fallback                      │     │
│  └──────────────────────────────────────────────────────────────────────┘     │
│  ┌──────────────────────────────────────────────────────────────────────┐     │
│  │  TaskOrchestrator — Task Lifecycle Manager                           │     │
│  │  States: pending → queued → assigned → running → completed/failed   │     │
│  │  Priority Queues: critical | high | normal | low                     │     │
│  └──────────────────────────────────────────────────────────────────────┘     │
│  ┌──────────────────────────────────────────────────────────────────────┐     │
│  │  AgentRegistry — Agent Lookup & Health                               │     │
│  │  Indexes: domain | capability | status | role                        │     │
│  │  Health: heartbeat-based staleness detection                         │     │
│  └──────────────────────────────────────────────────────────────────────┘     │
├──────────────────────────────────────────────────────────────────────────────┤
│                         AGENT EXECUTION LAYER                                 │
│                                                                                │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────┐  │
│  │ Coder    │ │Architect │ │Security  │ │ Doc      │ │ Perf.    │ │Resear│  │
│  │ Agent    │ │ Agent    │ │Auditor   │ │ Writer   │ │Optimizer │ │ch    │  │
│  └────┬─────┘ └────┬─────┘ └────┬─────┘ └────┬─────┘ └────┬─────┘ └──┬───┘  │
│       └────────────┴────────────┴────────────┴────────────┴──────────┘       │
│                                                                                │
│  ┌──────────────────────────────────────────────────────────────────────┐     │
│  │  ToolRegistry + SandboxManager + MCP Server                          │     │
│  │  Tools: System, Code Execution, Filesystem, Web, Memory, Admin       │     │
│  │  Sandbox: Resource-limited, permission-gated execution environment    │     │
│  └──────────────────────────────────────────────────────────────────────┘     │
├──────────────────────────────────────────────────────────────────────────────┤
│                         INTELLIGENCE LAYER                                     │
│                                                                                │
│  ┌──────────────────────────────────────────────────────────────────────┐     │
│  │  Second Brain — Multi-Tier Memory                                     │     │
│  │  ┌──────────┐  ┌───────────┐  ┌────────────┐  ┌──────────────────┐  │     │
│  │  │ Working  │  │ Episodic  │  │ Semantic   │  │ Consolidation    │  │     │
│  │  │ (Session)│  │ (Timeline)│  │ (HNSW)     │  │ (EWC++)          │  │     │
│  │  └──────────┘  └───────────┘  └────────────┘  └──────────────────┘  │     │
│  └──────────────────────────────────────────────────────────────────────┘     │
│                                                                                │
│  ┌──────────────────────────────────────────────────────────────────────┐     │
│  │  Intelligence Pipeline: GRAPH_PLAN → RETRIEVE → JUDGE →              │     │
│  │  DISTILL → CONSOLIDATE                                               │     │
│  │  Components: GraphEngine, HNSW, SONA, Q-Learning, EWC++             │     │
│  └──────────────────────────────────────────────────────────────────────┘     │
│                                                                                │
│  ┌──────────────────────────────────────────────────────────────────────┐     │
│  │  Reasoning Bank + GoalPlanner + ExperimentLoop                       │     │
│  │  7 Reasoning Patterns | Goal Decomposition | Autonomous Experiments  │     │
│  └──────────────────────────────────────────────────────────────────────┘     │
├──────────────────────────────────────────────────────────────────────────────┤
│                         PROVIDER LAYER                                        │
│                                                                                │
│  ┌──────────────────────────────────────────────────────────────────────┐     │
│  │  ModelRouter + ProviderExecutor + CostController                      │     │
│  │  ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐ ┌────────┐ │     │
│  │  │Anthrop│OpenAI │DeepS.│Gemini│Mistral│ Groq  │ Local │...11+   │ │     │
│  │  └──────┘ └──────┘ └──────┘ └──────┘ └──────┘ └──────┘ └────────┘ │     │
│  │  Pricing: 17 models across 8 providers, tier-based routing          │     │
│  └──────────────────────────────────────────────────────────────────────┘     │
├──────────────────────────────────────────────────────────────────────────────┤
│                      CROSS-CUTTING SERVICES                                   │
│                                                                                │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────────┐       │
│  │Observab. │ │ Cost     │ │ Tenant   │ │ Resource │ │ Persistence   │       │
│  │Dashboard │ │Governance│ │Manager   │ │Allocator │ │Manager        │       │
│  └──────────┘ └──────────┘ └──────────┘ └──────────┘ └──────────────┘       │
│                                                                                │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────────┐       │
│  │Skills    │ │Workflow  │ │Plugin    │ │Prompt    │ │Graph         │       │
│  │Engine    │ │Engine    │ │System    │ │Engine    │ │Reasoning     │       │
│  └──────────┘ └──────────┘ └──────────┘ └──────────┘ └──────────────┘       │
└──────────────────────────────────────────────────────────────────────────────┘
```

### 1.2 Package Dependency Graph

```
@optimus/core                          (Foundation — no deps)
  ├── @optimus/orchestrator             (Orchestration — depends on core)
  ├── @optimus/skills-engine            (Skills — depends on core)
  ├── @optimus/workflow-engine          (DAG workflows — depends on core)
  ├── @optimus/mcp                      (MCP protocol — depends on core)
  ├── @optimus/second-brain             (Memory — depends on core)
  ├── @optimus/graph-reasoning          (Graph — depends on core)
  ├── @optimus/prompt-engine            (Templates — depends on core)
  └── @optimus/plugin-system            (Plugins — depends on core)
        │
  @optimus/orchestrator ──> @optimus/graph-reasoning   (IntelligencePipeline uses GraphEngine)
  @optimus/orchestrator ──> @optimus/second-brain      (PersistenceManager uses MemoryStore)
        │
  @optimus/cli            ──> @optimus/orchestrator     (CLI uses orchestrator)
  @optimus/ui             ──> @optimus/orchestrator     (Dashboard uses orchestrator)
```

---

## 2. Subsystem Detail

### 2.1 Core Subsystem (`@optimus/core`)

**Purpose:** Foundation types, event bus, and error classes shared across all packages.

**Components:**
- `EventBus` — Typed pub/sub event system with history, wildcard handlers, and auto-cleanup.
- `types.ts` — Agent, task, swarm, MCP, and event type definitions.
- `MimoError` — Base error class with machine-readable code and optional details.
- `AgentError`, `TaskError`, `SkillError` — Typed error subclasses.
- `ProviderError`, `AuthenticationError`, `RateLimitError`, `ModelNotFoundError` — Provider error types.
- `Result<T, E>` — Discriminated union for functional error handling.

**Key Design Decisions:**
- EventBus is dependency-injected (not global singleton) for testability.
- All types are shared via a single `types.ts` to prevent circular imports.
- Error hierarchy enables structured error handling without string matching.

### 2.2 Orchestrator Subsystem (`@optimus/orchestrator`)

**Purpose:** Multi-agent orchestration — swarm coordination, task management, MoE routing, provider abstraction.

**Components (29 files):**

#### 2.2.1 SwarmHub
Manages the swarm lifecycle, topology, and agent coordination.
- **Topologies:** hierarchical-mesh (default), mesh, hierarchical, centralized.
- **Health checks:** Periodic staleness detection with automatic offline marking.
- **Lifecycle:** initialize → start/stop → spawn agents → submit tasks.

#### 2.2.2 AgentRegistry
Manages agent definitions, states, and capability indexes.
- **Indexes:** By domain, by capability name, by role.
- **Metrics:** Tasks completed/failed, average latency, total execution time.
- **Health:** Heartbeat-based staleness tracking with configurable intervals.

#### 2.2.3 TaskOrchestrator
Manages task lifecycle with priority queuing and retry logic.
- **Priority levels:** critical → high → normal → low.
- **States:** pending → queued → assigned → running → completed/failed/cancelled.
- **Retry:** Configurable max retries with exponential backoff.
- **Agent selection:** Capability matching with load-balanced selection.

#### 2.2.4 ModelRouter + ProviderExecutor
Abstracted LLM provider layer with fallback chains.
- **Transport types:** OpenAI-compatible (openai_chat) and Anthropic (anthropic_messages).
- **Provider catalog:** 11+ providers with auto-detection.
- **Model routing:** By alias, by provider/model prefix, by auto-discovery.
- **Streaming:** Full SSE streaming support for both transport types.
- **Fallback chains:** Per-agent primary → secondary → tertiary model fallback.

#### 2.2.5 SONANeuralOptimizer
Self-optimizing neural architecture for agent routing.
- **Pattern learning:** Keyword→agent associations with confidence tracking.
- **Trajectory outcomes:** Success → confidence +0.1, failure → confidence -0.15.
- **Temporal decay:** Exponential decay for stale patterns (decay rate = 0.01/day).
- **Pruning:** Keeps top 80% by confidence when exceeding MAX_PATTERNS (1000).

#### 2.2.6 QLearningRouter
Reinforcement learning for agent selection.
- **State representation:** Feature-hashed vector (64-dim) with keyword, length, word-count, extension, and n-gram features.
- **Experience replay:** Prioritized replay buffer (1000 entries, batch size 32).
- **Exploration decay:** Linear, exponential, or cosine decay from 1.0 to 0.01.
- **LRU cache:** 256-entry cache with 5-minute TTL for repeated patterns.

#### 2.2.7 HNSWIndex
Hierarchical Navigable Small World vector search.
- **Algorithm:** Multi-layer graph with log(n) search complexity.
- **Parameters:** M=16, efConstruction=200, efSearch=50, distance=cosine.
- **Operations:** insert, search, delete, batch insert, clear.
- **Persistence:** Export/import for disk serialization.

#### 2.2.8 EWCConsolidator
Catastrophic forgetting prevention via Elastic Weight Consolidation.
- **Algorithm:** L_total = L_new + (lambda/2) * sum_i(F_i * (theta_i - theta_old_i)^2).
- **Importance weighting:** Success rate (70%) + recency factor (30%).
- **Fisher tracking:** Online EMA updates with configurable decay rate (0.01).
- **Pruning:** Retains patterns above importance threshold (0.3), prunes lowest-importance patterns.

#### 2.2.9 IntelligencePipeline
End-to-end learning pipeline orchestrating all intelligence components.
- **Pipeline:** GRAPH_PLAN → RETRIEVE → JUDGE → DISTILL → CONSOLIDATE.
- **Integration:** Wires SONA, QL, HNSW, EWC, and GraphEngine together.
- **State management:** Export/import all learned state for persistence.

#### 2.2.10 CostController
Per-agent cost tracking, budget-aware routing, and spending limits.
- **Pricing catalog:** 17+ model pricings across 8 providers.
- **Budget rules:** Per-agent or global, daily/weekly/monthly/custom periods.
- **Cost-aware routing:** Alerts at threshold, blocks cheap/all at cap.
- **Dashboard:** Cost breakdown by agent, model, provider; monthly projections.

#### 2.2.11 ToolRegistry
Unified tool registration, discovery, and execution.
- **Categories:** system, agent, memory, web, filesystem, code, admin.
- **Validation:** Required params, enum values, type checking.
- **History:** Last 500 tool calls with duration and outcome.

#### 2.2.12 SandboxManager
Secure sandboxed execution for agent code.
- **Limits:** Memory (512MB), CPU (50%), timeout (30s), output (1MB).
- **Permissions:** read, write, execute, network, env.
- **Resource tracking:** Actual usage vs limits.

#### 2.2.13 ACPProtocol
Agent Communication Protocol for inter-agent RPC.
- **Sessions:** Stateful (active/closed/timed-out) with timeout cleanup.
- **Messaging:** Typed RPC with request/response/notification/error roles.
- **Capability discovery:** Agents register and query capabilities.

#### 2.2.14 ConsensusCoordinator
Multi-agent agreement protocol with voting rounds.
- **Strategies:** majority, unanimous, weighted, median.
- **Rationale requirement:** Configurable for non-abstain votes.
- **Timeout:** Configurable auto-resolution on timeout.

#### 2.2.15 GoalPlanner
High-level goal decomposition into executable sub-tasks.
- **Patterns:** Code goals → analysis/design/implement/test/deploy pipeline.
- **Research goals:** scope/gather/analyze/document pipeline.
- **Security goals:** scope/scan/assess/remediate pipeline.
- **Generic:** analyze/plan/execute/review pipeline.

#### 2.2.16 ReasoningBank
Reusable reasoning patterns for agent problem-solving.
- **7 patterns:** CoT, ToT, first-principles, analogy, divide-and-conquer, hypothesis-testing, abductive.
- **Traces:** Stored for introspection and self-improvement.

#### 2.2.17 ExperimentLoop
Autonomous experiment lifecycle for agent self-improvement.
- **Phases:** think → modify → evaluate → decide.
- **Metrics:** Score comparison with baseline, delta tracking.
- **Automatic acceptance:** When improvement > 10%.

#### 2.2.18 TenantManager
Multi-tenant isolation with namespace-based resource separation.
- **Plans:** free (3 agents, $5/mo), pro (20 agents, $50/mo), enterprise (200 agents, $500/mo).
- **Credentials:** Per-tenant API keys with 90-day auto-rotation.
- **Isolation:** Namespace-prefixed resource IDs prevent cross-tenant access.

#### 2.2.19 ResourceAllocator
Dynamic compute/memory/token resource management.
- **Pools:** compute (cores), memory (MB), tokens, concurrency (slots), storage (GB).
- **Strategies:** fair-share, priority-weighted, demand-driven, reserved.
- **Expiry:** Automatic reclaim of expired allocations.

#### 2.2.20 CommunicationHub + Adapters
Pluggable external communication channels.
- **Adapters:** Slack, Discord, HTTP Webhook, Email, Custom.
- **Broadcast:** Send messages to all enabled channels.
- **Message history:** Last 1000 messages stored for audit.

#### 2.2.21 ObservabilityDashboard + SystemMonitor
Real-time metrics, tracing, and alerting.
- **Metrics:** LLM calls, task durations, agent actions, error rates.
- **Traces:** Distributed span tree with parent-child relationships.
- **Alerts:** Threshold-based with cooldown, configurable rules.
- **Snapshots:** Time-windowed dashboard snapshots (1m/5m/15m).

#### 2.2.22 PersistenceManager
Atomic disk persistence for all learned state.
- **Atomic writes:** Temp file + rename pattern prevents corruption.
- **Components:** SONA patterns, Q-table, HNSW index, EWC config, cost data, tenant data.
- **Auto-save:** Configurable interval (default 5 min) with manifest tracking.

### 2.3 Skills Engine (`@optimus/skills-engine`)

**Purpose:** Modular skill registration, dependency resolution, and execution.

**Components:**
- `SkillRegistry` — Register, lookup, and resolve skill dependencies.
- `SkillExecutor` — Execute named skills with input/output validation.
- `SkillChain` — Chain skills in sequential, parallel, conditional, or loop patterns.

### 2.4 Workflow Engine (`@optimus/workflow-engine`)

**Purpose:** DAG-based workflow execution with cycle detection and topological ordering.

**Components:**
- `DAG` — Directed acyclic graph with node/edge manipulation, cycle detection, topological sort.
- `WorkflowExecutor` — Execute full or partial workflows with context passing.

### 2.5 MCP (`@optimus/mcp`)

**Purpose:** Model Context Protocol integration for tool-based agent interaction.

**Components:**
- `MCPServer` — Register tools and handle JSON-RPC requests.
- `MCPBroker` — Peer discovery and message routing.
- `Transports` — Stdio, HTTP, WebSocket transport implementations.

### 2.6 Second Brain (`@optimus/second-brain`)

**Purpose:** Persistent memory system with vector search.

**Components:**
- `MemoryStore` — Tag-indexed memory storage and retrieval.
- `HnswLite` — Lightweight HNSW implementation for vector ANN search.
- `VectorIndex` — Higher-level vector index with metadata support.

### 2.7 Graph Reasoning (`@optimus/graph-reasoning`)

**Purpose:** Knowledge graph for dependency analysis and task planning.

**Components:**
- `GraphBuilder` — Node/edge construction with type and metadata.
- `GraphEngine` — Dijkstra, A*, topological sort, cycle detection, community analysis.
- `GraphQuery` — BFS/DFS traversal, node scoring, trigram index.

### 2.8 Prompt Engine (`@optimus/prompt-engine`)

**Purpose:** Template-based prompt management with variable substitution.

**Components:**
- `TemplateManager` — Register, render, and list prompt templates with {{ variable }} syntax.

### 2.9 Plugin System (`@optimus/plugin-system`)

**Purpose:** Runtime plugin lifecycle management.

**Components:**
- `PluginLoader` — Load, activate, deactivate, unload plugins by manifest.
- `manifest.json` — Standard plugin metadata format.

### 2.10 CLI (`@optimus/cli`)

**Purpose:** Command-line interface for Optimus interaction.

**Components:**
- `index.ts` — CLI entry point with help and version commands.
- `repl.ts` — Interactive REPL for agent conversations.

### 2.11 UI (`@optimus/ui`)

**Purpose:** Web dashboard for Optimus operations.

**Components:**
- `index.ts` — Dashboard renderer with agent status, metrics, and task views.
- `legacy-dashboard.ts` — Initial dashboard implementation.

---

## 3. Data Flow

### 3.1 Task Execution Lifecycle

```
User → API Gateway (Fastify)
  → SwarmHub.submitTask()
    → TaskOrchestrator.createTask() [status: pending]
      → Emit 'task:created'
      → Enqueue in priority queue [status: queued]
      → Emit 'task:queued'
    → AgentSelector picks best available agent
      → TaskOrchestrator.assignNextTask()
        → AgentRegistry.findByCapability()
        → Select least-loaded capable agent
        → Emit 'task:assigned'
      → Agent executes task (with tool calls via MCP)
        → LLM Call via ProviderRouter
          → CostController.recordCost()
          → IntelligencePipeline.judge() + distill()
        → Emit 'task:started'
        → Task completes
          → TaskOrchestrator.completeTask() [status: completed]
          → AgentRegistry.updateMetrics()
          → IntelligencePipeline.consolidate()
          → Emit 'task:completed'
```

### 3.2 Query Flow

```
User Query → MoE Router (5-Priority Cascade)
  → P1: SONA pattern match?
    → YES → Select agent → Execute
    → NO  → Fall through
  → P2: Q-Learning decision?
    → YES → Select agent → Execute
    → NO  → Fall through
  → P3: Keyword heuristic?
    → YES → Select agent → Execute
    → NO  → Fall through
  → P4: Cost-aware dispatch?
    → OK → Select agent → Execute
    → BLOCKED → Fall through
  → P5: Default fallback (coordinator-1)
    → Execute
```

### 3.3 Intelligence Pipeline Flow

```
Task Outcome
  → GRAPH_PLAN: Decompose into sub-tasks (if complex)
  → RETRIEVE: Query HNSW for similar past experiences
  → JUDGE: Get SONA routing + QL decision
  → DISTILL: Learn from outcome (SONA update + QL update)
  → CONSOLIDATE: EWC++ anti-forgetting
  → Store in HNSW for future retrieval
```

---

## 4. Event System

### 4.1 Event Bus Architecture

The EventBus is a typed pub/sub system. Each event has:
- `id` — Unique identifier
- `type` — Categorized event type (30+ types)
- `timestamp` — ISO 8601 timestamp
- `source` — Component that emitted the event
- `data` — Type-specific payload
- `correlationId` — Optional tracing correlation
- `severity` — info | warn | error | debug

### 4.2 Event Categories

| Category | Events | Emitter |
|----------|--------|---------|
| **Agent** | spawned, status-changed, task-assigned, task-completed, task-failed, error | AgentRegistry |
| **Task** | created, queued, assigned, started, completed, failed, cancelled, blocked | TaskOrchestrator |
| **Swarm** | initialized, phase-changed, milestone-reached, error | SwarmHub |
| **Skill** | loaded, executed, error | SkillExecutor |
| **Workflow** | started, node-completed, completed, failed | WorkflowExecutor |
| **Brain** | memory-stored, memory-retrieved, pattern-detected | MemoryStore |
| **System** | info, error, warn | Any |

### 4.3 Event Subscriptions

```typescript
// Subscribe to a specific event type
const unsubscribe = bus.on('task:completed', async (event) => {
  console.log('Task completed:', event.data.taskId);
});

// Subscribe to all events (wildcard)
bus.onAny(async (event) => {
  console.log('Any event:', event.type);
});

// Subscribe once
bus.once('swarm:initialized', async (event) => {
  console.log('Swarm ready:', event.data);
});

// Unsubscribe
unsubscribe();
```

---

## 5. Design Patterns

### 5.1 Dependency Injection
EventBus and registries are injected via constructor, enabling test mocking and multiple isolated instances.

### 5.2 Observer Pattern (Pub/Sub)
Components communicate through EventBus, not direct method calls — loose coupling.

### 5.3 Strategy Pattern
Swarm topologies, consensus strategies, and allocation strategies are interchangeable implementations.

### 5.4 Chain of Responsibility
Skill chains execute steps sequentially, in parallel, or conditionally based on chain type.

### 5.5 Repository Pattern
MemoryStore abstracts persistence behind a clean CRUD interface.

### 5.6 Proxy Pattern
MCP transports act as proxies between the MCPServer and external processes.

### 5.7 Factory Pattern
Each module provides `create*()` factory functions for dependency injection setup.

### 5.8 Singleton Pattern
`globalEventBus` and singleton `SwarmHub`/`AgentRegistry` instances via `get*()` functions.

---

## 6. Error Handling Strategy

### 6.1 Error Hierarchy

```
MimoError (base)
├── AgentError — Agent-level failures (timeout, offline, crash)
├── TaskError — Task-level failures (invalid input, execution failure, timeout)
├── SkillError — Skill-level failures (loading error, runtime error, dependency missing)
├── ProviderError — Provider-level failures
│   ├── AuthenticationError — API key invalid, expired, or unauthorized
│   ├── RateLimitError — Request throttled by provider
│   └── ModelNotFoundError — Model not available on provider
```

### 6.2 Recovery Strategies

| Error Type | Recovery | Fallback |
|-----------|----------|----------|
| AuthenticationError | Try secondary provider in chain | Yes |
| RateLimitError | Exponential backoff, then fallback | Yes |
| ModelNotFoundError | Try next model in chain | Yes |
| Timeout | Retry with longer timeout | Yes |
| Task execution failure | Retry up to maxRetries | Yes |
| Sandbox violation | Report error | No |
| Validation error | Report error with details | No |

---

## 7. Performance Characteristics

| Operation | Expected Latency | Scaling |
|-----------|-----------------|---------|
| Agent Registration | < 1ms | O(1) Map insert |
| Task Creation | < 1ms | O(1) with ID generation |
| Task Assignment | < 5ms | Capability match scan O(n) |
| SONA Routing | < 2ms | Pattern map lookup O(1) |
| QL Routing | < 3ms | Feature hash + table lookup O(1) |
| HNSW Search (10K vectors) | < 10ms | O(log n) multi-layer graph |
| HNSW Search (100K vectors) | < 50ms | O(log n) |
| EWC Consolidation | < 5ms | O(dimensions) per pattern |
| Event Emission | < 0.5ms | Async with Promise.all |
| Model Fallback Chain | < 100ms | Sequential retry 3 models |
| Graph BFS (1K nodes) | < 5ms | In-memory traversal |
| Graph Dijkstra (1K nodes) | < 10ms | Priority-queue based |

---

## 8. Security Architecture

### 8.1 Sandboxing
- Agent code execution is sandboxed with resource limits (memory, CPU, time).
- Filesystem access is restricted to allowed paths.
- Network access is permission-gated.
- Sandbox violations are logged and reported.

### 8.2 Tenant Isolation
- Each tenant has an independent namespace (`tnt-<slug>`).
- Resource IDs are namespace-prefixed (`tnt-myslug:agent:agent-beta`).
- API keys are tenant-specific with 90-day auto-rotation.
- Cross-tenant access is prevented by namespace check.

### 8.3 Secret Management
- All API keys come from environment variables, never code.
- Keys are never logged or included in error messages.
- Tenant credentials are stored in-memory only, never persisted.
- Agent-delta scans for hardcoded secrets as a built-in capability.

### 8.4 Audit Trail
- Every significant action is logged with actor, action, resource, outcome, and timestamp.
- Events are tenant-aware with correlation IDs for tracing.
- Audit events are stored in the EventBus history (last 1000 events).

---

*End of Architecture Specification — Optimus 3.0 v0.1.0-alpha*
