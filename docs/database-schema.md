# Optimus 3.0 — Database Schema

> **Version:** 0.1.0-alpha  
> **Supported Backends:** PostgreSQL (primary), SQLite (dev), In-Memory (default)

---

## 1. PostgreSQL Schema

### 1.1 Core Schema — Agents & Tasks

```sql
-- =============================================================================
-- Agent State
-- =============================================================================
CREATE TABLE agents (
    id              VARCHAR(64) PRIMARY KEY,
    name            VARCHAR(128) NOT NULL,
    role            VARCHAR(64) NOT NULL,
    domain          VARCHAR(64) NOT NULL,
    description     TEXT,
    status          VARCHAR(32) NOT NULL DEFAULT 'idle',
    config          JSONB NOT NULL DEFAULT '{}',
    -- Metrics
    tasks_completed INTEGER NOT NULL DEFAULT 0,
    tasks_failed    INTEGER NOT NULL DEFAULT 0,
    total_exec_time BIGINT NOT NULL DEFAULT 0,  -- ms
    avg_latency     REAL NOT NULL DEFAULT 0,     -- ms
    -- Heartbeat
    last_heartbeat  TIMESTAMPTZ,
    started_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_agents_status ON agents (status);
CREATE INDEX idx_agents_domain ON agents (domain);
CREATE INDEX idx_agents_role ON agents (role);

-- =============================================================================
-- Agent Capabilities
-- =============================================================================
CREATE TABLE agent_capabilities (
    id              SERIAL PRIMARY KEY,
    agent_id        VARCHAR(64) NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    name            VARCHAR(128) NOT NULL,
    description     TEXT,
    version         VARCHAR(32) NOT NULL DEFAULT '1.0',
    parameters      JSONB DEFAULT '{}',
    UNIQUE (agent_id, name)
);

CREATE INDEX idx_agent_cap_name ON agent_capabilities (name);

-- =============================================================================
-- Task Definitions & Results
-- =============================================================================
CREATE TABLE tasks (
    id                VARCHAR(64) PRIMARY KEY,
    type              VARCHAR(64) NOT NULL,
    title             VARCHAR(256) NOT NULL,
    description       TEXT,
    priority          VARCHAR(16) NOT NULL DEFAULT 'normal',
    status            VARCHAR(32) NOT NULL DEFAULT 'pending',
    input             JSONB NOT NULL DEFAULT '{}',
    output            JSONB,
    error             TEXT,
    required_caps     TEXT[] NOT NULL DEFAULT '{}',
    assigned_agent    VARCHAR(64) REFERENCES agents(id),
    parent_task       VARCHAR(64) REFERENCES tasks(id),
    metadata          JSONB DEFAULT '{}',
    -- Timing
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    started_at        TIMESTAMPTZ,
    completed_at      TIMESTAMPTZ,
    timeout_ms        INTEGER NOT NULL DEFAULT 30000,
    -- Execution metrics
    execution_time_ms BIGINT DEFAULT 0,
    token_usage       INTEGER DEFAULT 0,
    tool_calls        INTEGER DEFAULT 0,
    model_used        VARCHAR(128),
    cost_usd          REAL DEFAULT 0
);

CREATE INDEX idx_tasks_status ON tasks (status);
CREATE INDEX idx_tasks_priority ON tasks (priority);
CREATE INDEX idx_tasks_agent ON tasks (assigned_agent);
CREATE INDEX idx_tasks_created ON tasks (created_at DESC);
CREATE INDEX idx_tasks_parent ON tasks (parent_task);
CREATE INDEX idx_tasks_type ON tasks (type);

-- =============================================================================
-- Task Subtasks (hierarchical task decomposition)
-- =============================================================================
CREATE TABLE task_subtasks (
    id              SERIAL PRIMARY KEY,
    task_id         VARCHAR(64) NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    subtask_id      VARCHAR(64) NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    order_index     INTEGER NOT NULL DEFAULT 0,
    depends_on      VARCHAR(64)[] DEFAULT '{}',
    UNIQUE (task_id, subtask_id)
);
```

### 1.2 Memory Schema

```sql
-- =============================================================================
-- Semantic Memory (Vector Storage via pgvector)
-- =============================================================================
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE memory_vectors (
    id              VARCHAR(64) PRIMARY KEY,
    embedding       vector(384) NOT NULL,        -- 384-dim float array
    metadata        JSONB NOT NULL DEFAULT '{}',
    -- Tracking
    access_count    INTEGER NOT NULL DEFAULT 0,
    access_count_reset TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- HNSW index for fast ANN search
CREATE INDEX idx_memory_vectors_hnsw 
ON memory_vectors 
USING hnsw (embedding vector_cosine_ops)
WITH (m = 16, ef_construction = 200);

-- JSONB index for metadata queries
CREATE INDEX idx_memory_metadata ON memory_vectors USING GIN (metadata);

-- =============================================================================
-- Episodic Memory (Event History)
-- =============================================================================
CREATE TABLE event_history (
    id              VARCHAR(64) PRIMARY KEY,
    event_type      VARCHAR(64) NOT NULL,
    source          VARCHAR(64) NOT NULL,
    data            JSONB NOT NULL,
    severity        VARCHAR(16) NOT NULL DEFAULT 'info',
    correlation_id  VARCHAR(64),
    tenant_id       VARCHAR(64),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_event_type ON event_history (event_type);
CREATE INDEX idx_event_created ON event_history (created_at DESC);
CREATE INDEX idx_event_correlation ON event_history (correlation_id);
CREATE INDEX idx_event_tenant ON event_history (tenant_id);

-- =============================================================================
-- Episodic Memory — Agent Interaction Log
-- =============================================================================
CREATE TABLE interaction_log (
    id              SERIAL PRIMARY KEY,
    session_id      VARCHAR(64) NOT NULL,
    agent_id        VARCHAR(64) NOT NULL,
    role            VARCHAR(16) NOT NULL,       -- 'user' | 'assistant' | 'system'
    content         TEXT NOT NULL,
    metadata        JSONB DEFAULT '{}',
    token_count     INTEGER DEFAULT 0,
    model_used      VARCHAR(128),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_interaction_session ON interaction_log (session_id);
CREATE INDEX idx_interaction_agent ON interaction_log (agent_id);
CREATE INDEX idx_interaction_created ON interaction_log (created_at DESC);

-- =============================================================================
-- Working Memory (Active Session Context)
-- =============================================================================
CREATE TABLE working_memory (
    id              VARCHAR(64) PRIMARY KEY,
    session_id      VARCHAR(64) NOT NULL,
    key             VARCHAR(128) NOT NULL,
    value           JSONB NOT NULL,
    ttl_seconds     INTEGER DEFAULT 3600,       -- 1 hour default
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at      TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '1 hour',
    UNIQUE (session_id, key)
);

CREATE INDEX idx_working_session ON working_memory (session_id);
CREATE INDEX idx_working_expires ON working_memory (expires_at);
```

### 1.3 Learning & Optimization Schema

```sql
-- =============================================================================
-- SONA Learned Patterns
-- =============================================================================
CREATE TABLE sona_patterns (
    id              SERIAL PRIMARY KEY,
    pattern_key     VARCHAR(256) NOT NULL,
    agent_id        VARCHAR(64) NOT NULL,
    confidence      REAL NOT NULL DEFAULT 0.5,
    success_count   INTEGER NOT NULL DEFAULT 0,
    failure_count   INTEGER NOT NULL DEFAULT 0,
    keywords        TEXT[] NOT NULL DEFAULT '{}',
    last_used       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (pattern_key, agent_id)
);

CREATE INDEX idx_sona_confidence ON sona_patterns (confidence DESC);
CREATE INDEX idx_sona_last_used ON sona_patterns (last_used DESC);
CREATE INDEX idx_sona_keywords ON sona_patterns USING GIN (keywords);

-- =============================================================================
-- Q-Learning Table
-- =============================================================================
CREATE TABLE q_learning_table (
    id              SERIAL PRIMARY KEY,
    state_key       VARCHAR(256) NOT NULL,
    route_name      VARCHAR(64) NOT NULL,
    q_value         REAL NOT NULL DEFAULT 0.5,
    visit_count     INTEGER NOT NULL DEFAULT 0,
    last_update     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (state_key, route_name)
);

CREATE INDEX idx_ql_state ON q_learning_table (state_key);
CREATE INDEX idx_ql_route ON q_learning_table (route_name);
CREATE INDEX idx_ql_updated ON q_learning_table (last_update DESC);

-- =============================================================================
-- EWC Consolidation State
-- =============================================================================
CREATE TABLE ewc_patterns (
    id              VARCHAR(64) PRIMARY KEY,
    weights         REAL[] NOT NULL,             -- 384-dim weight vector
    fisher_diagonal REAL[] NOT NULL,             -- 384-dim Fisher info
    importance      REAL NOT NULL DEFAULT 0.5,
    success_count   INTEGER NOT NULL DEFAULT 0,
    failure_count   INTEGER NOT NULL DEFAULT 0,
    pattern_type    VARCHAR(64) NOT NULL,
    description     TEXT,
    last_updated    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_ewc_importance ON ewc_patterns (importance DESC);
CREATE INDEX idx_ewc_updated ON ewc_patterns (last_updated DESC);

-- =============================================================================
-- Experiment Log
-- =============================================================================
CREATE TABLE experiment_runs (
    id              VARCHAR(64) PRIMARY KEY,
    tag             VARCHAR(128) NOT NULL,
    description     TEXT,
    hypothesis      TEXT NOT NULL,
    baseline_score  REAL NOT NULL,
    status          VARCHAR(16) NOT NULL DEFAULT 'running',   -- running | passed | failed | discarded
    modifications   JSONB[] DEFAULT '{}',
    results         JSONB[] DEFAULT '{}',
    started_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at    TIMESTAMPTZ,
    duration_ms     BIGINT DEFAULT 0
);

CREATE INDEX idx_experiment_status ON experiment_runs (status);
CREATE INDEX idx_experiment_tag ON experiment_runs (tag);
```

### 1.4 Cost & Budget Schema

```sql
-- =============================================================================
-- Cost Tracking
-- =============================================================================
CREATE TABLE cost_entries (
    id              VARCHAR(64) PRIMARY KEY,
    agent_id        VARCHAR(64) NOT NULL REFERENCES agents(id),
    model_id        VARCHAR(128) NOT NULL,
    provider        VARCHAR(64) NOT NULL,
    task_id         VARCHAR(64) REFERENCES tasks(id),
    input_tokens    INTEGER NOT NULL DEFAULT 0,
    output_tokens   INTEGER NOT NULL DEFAULT 0,
    cost_usd        REAL NOT NULL DEFAULT 0,
    tags            TEXT[] DEFAULT '{}',
    tenant_id       VARCHAR(64),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_cost_agent ON cost_entries (agent_id);
CREATE INDEX idx_cost_created ON cost_entries (created_at DESC);
CREATE INDEX idx_cost_provider ON cost_entries (provider);
CREATE INDEX idx_cost_model ON cost_entries (model_id);
CREATE INDEX idx_cost_tenant ON cost_entries (tenant_id);

-- Partition retention: daily partition for last 90 days
CREATE TABLE cost_entries_daily PARTITION OF cost_entries
    FOR VALUES FROM ('2026-07-14') TO ('2026-07-15');

-- =============================================================================
-- Budget Rules
-- =============================================================================
CREATE TABLE budget_rules (
    id              VARCHAR(64) PRIMARY KEY,
    name            VARCHAR(128) NOT NULL,
    scope           VARCHAR(32) NOT NULL,        -- global | agent | task-type | model
    scope_value     VARCHAR(64),
    budget          REAL NOT NULL,               -- USD
    period          VARCHAR(16) NOT NULL,         -- daily | weekly | monthly | custom
    custom_period_ms BIGINT,
    action          VARCHAR(16) NOT NULL,         -- warn | block-cheap | block-all
    alert_threshold REAL NOT NULL DEFAULT 0.8,
    enabled         BOOLEAN NOT NULL DEFAULT true,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================================================
-- Model Pricing Catalog
-- =============================================================================
CREATE TABLE model_pricing (
    id                  SERIAL PRIMARY KEY,
    model_id            VARCHAR(128) NOT NULL,
    provider            VARCHAR(64) NOT NULL,
    input_cost_per_mtok REAL NOT NULL,           -- USD per 1M input tokens
    output_cost_per_mtok REAL NOT NULL,          -- USD per 1M output tokens
    tier                VARCHAR(16) NOT NULL,     -- cheap | standard | expensive
    context_length      INTEGER DEFAULT 0,
    UNIQUE (model_id, provider)
);
```

### 1.5 Multi-Tenant Schema

```sql
-- =============================================================================
-- Tenants
-- =============================================================================
CREATE TABLE tenants (
    id              VARCHAR(64) PRIMARY KEY,
    name            VARCHAR(128) NOT NULL,
    namespace       VARCHAR(64) NOT NULL UNIQUE,
    status          VARCHAR(32) NOT NULL DEFAULT 'active',  -- active | suspended | decommissioned
    plan            VARCHAR(32) NOT NULL DEFAULT 'free',     -- free | pro | enterprise
    -- Limits
    max_agents      INTEGER NOT NULL DEFAULT 3,
    max_tasks       INTEGER NOT NULL DEFAULT 50,
    max_memory      INTEGER NOT NULL DEFAULT 100,
    max_concurrent  INTEGER NOT NULL DEFAULT 2,
    max_tokens_day  BIGINT NOT NULL DEFAULT 500000,
    max_cost_month  REAL NOT NULL DEFAULT 5,
    max_storage_gb  REAL NOT NULL DEFAULT 0.5,
    -- Metadata
    metadata        JSONB DEFAULT '{}',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_tenants_status ON tenants (status);
CREATE INDEX idx_tenants_plan ON tenants (plan);

-- =============================================================================
-- Tenant API Keys
-- =============================================================================
CREATE TABLE tenant_api_keys (
    id              SERIAL PRIMARY KEY,
    tenant_id       VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    api_key         VARCHAR(128) NOT NULL UNIQUE,
    name            VARCHAR(64) DEFAULT 'default',
    rotated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at       TIMESTAMPTZ,                 -- NULL = no expiry
    last_used_at    TIMESTAMPTZ,
    UNIQUE (tenant_id, name)
);

CREATE INDEX idx_api_keys_key ON tenant_api_keys (api_key);
CREATE INDEX idx_api_keys_expires ON tenant_api_keys (expires_at);
```

### 1.6 Observability Schema

```sql
-- =============================================================================
-- Metrics Points (for Prometheus-compatible export)
-- =============================================================================
CREATE TABLE metric_points (
    id              BIGSERIAL,
    name            VARCHAR(128) NOT NULL,
    value           REAL NOT NULL,
    tags            JSONB DEFAULT '{}',
    timestamp       TIMESTAMPTZ NOT NULL DEFAULT NOW()
) PARTITION BY RANGE (timestamp);

-- Create daily partitions
CREATE TABLE metric_points_20260714 PARTITION OF metric_points
    FOR VALUES FROM ('2026-07-14') TO ('2026-07-15');

CREATE INDEX idx_metrics_name ON metric_points (name);
CREATE INDEX idx_metrics_time ON metric_points (timestamp DESC);

-- =============================================================================
-- Alert History
-- =============================================================================
CREATE TABLE alert_history (
    id              VARCHAR(64) PRIMARY KEY,
    rule_id         VARCHAR(64),
    rule_name       VARCHAR(128) NOT NULL,
    metric_name     VARCHAR(128) NOT NULL,
    value           REAL NOT NULL,
    threshold       REAL NOT NULL,
    severity        VARCHAR(16) NOT NULL,
    message         TEXT,
    tags            JSONB DEFAULT '{}',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_alerts_severity ON alert_history (severity);
CREATE INDEX idx_alerts_created ON alert_history (created_at DESC);

-- =============================================================================
-- Trace Spans (Distributed Tracing)
-- =============================================================================
CREATE TABLE trace_spans (
    id              VARCHAR(64) PRIMARY KEY,
    parent_id       VARCHAR(64) REFERENCES trace_spans(id),
    name            VARCHAR(256) NOT NULL,
    span_type       VARCHAR(32) NOT NULL,        -- task | skill | workflow | llm-call | tool-call | agent-action
    start_time      TIMESTAMPTZ NOT NULL,
    end_time        TIMESTAMPTZ,
    duration_ms     BIGINT,
    status          VARCHAR(16) NOT NULL DEFAULT 'pending',  -- ok | error | pending
    metadata        JSONB DEFAULT '{}',
    tenant_id       VARCHAR(64),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_traces_parent ON trace_spans (parent_id);
CREATE INDEX idx_traces_type ON trace_spans (span_type);
CREATE INDEX idx_traces_start ON trace_spans (start_time DESC);
```

### 1.7 Plugin & Skill Registry Schema

```sql
-- =============================================================================
-- Plugin Registry
-- =============================================================================
CREATE TABLE plugins (
    name            VARCHAR(128) PRIMARY KEY,
    version         VARCHAR(32) NOT NULL,
    description     TEXT,
    author          VARCHAR(128),
    type            VARCHAR(32) NOT NULL,        -- plugin | skill-pack | mcp-server | adapter
    entry_point     VARCHAR(256) NOT NULL,
    capabilities    TEXT[] NOT NULL DEFAULT '{}',
    dependencies    TEXT[] DEFAULT '{}',
    permissions     TEXT[] DEFAULT '{}',
    config          JSONB DEFAULT '{}',
    status          VARCHAR(16) NOT NULL DEFAULT 'loaded',  -- loaded | active | inactive | error
    loaded_at       TIMESTAMPTZ,
    activated_at    TIMESTAMPTZ,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================================================
-- Skills Registry
-- =============================================================================
CREATE TABLE skills (
    name            VARCHAR(128) PRIMARY KEY,
    version         VARCHAR(32) NOT NULL DEFAULT '1.0.0',
    category        VARCHAR(64) NOT NULL,
    description     TEXT,
    chain_type      VARCHAR(16) NOT NULL DEFAULT 'sequential',  -- sequential | parallel | conditional | loop
    steps           JSONB NOT NULL DEFAULT '[]',
    dependencies    TEXT[] DEFAULT '{}',
    input_schema    JSONB DEFAULT '{}',
    output_schema   JSONB DEFAULT '{}',
    config          JSONB DEFAULT '{}',
    status          VARCHAR(16) NOT NULL DEFAULT 'registered',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_skills_category ON skills (category);
```

### 1.8 Workflow Schema

```sql
-- =============================================================================
-- Workflow Definitions & Executions
-- =============================================================================
CREATE TABLE workflows (
    id              VARCHAR(64) PRIMARY KEY,
    name            VARCHAR(128) NOT NULL,
    description     TEXT,
    dag             JSONB NOT NULL,              -- Full DAG definition (nodes + edges)
    config          JSONB DEFAULT '{}',
    version         VARCHAR(32) NOT NULL DEFAULT '1.0.0',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE workflow_executions (
    id              VARCHAR(64) PRIMARY KEY,
    workflow_id     VARCHAR(64) NOT NULL REFERENCES workflows(id),
    status          VARCHAR(32) NOT NULL DEFAULT 'running',  -- running | completed | failed | cancelled
    context         JSONB DEFAULT '{}',
    result          JSONB,
    error           TEXT,
    started_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at    TIMESTAMPTZ,
    duration_ms     BIGINT DEFAULT 0
);

CREATE INDEX idx_workflow_exec_status ON workflow_executions (status);
CREATE INDEX idx_workflow_exec_workflow ON workflow_executions (workflow_id);
CREATE INDEX idx_workflow_exec_started ON workflow_executions (started_at DESC);
```

---

## 2. Redis Schema (Caching & Pub/Sub)

### 2.1 Key Naming Convention

```
Optimus:<namespace>:<key>[:<subkey>]
```

| Key Pattern | Type | TTL | Purpose |
|------------|------|-----|---------|
| `Optimus:session:<id>` | Hash | 1h | Active session state |
| `Optimus:agent:<id>:state` | Hash | None | Agent runtime state |
| `Optimus:agent:<id>:tasks` | Set | None | Agent task assignments |
| `Optimus:task:<id>` | Hash | 1h | Task cache |
| `Optimus:task:<id>:result` | Hash | 24h | Task result cache |
| `Optimus:queue:<priority>` | List | None | Task priority queue |
| `Optimus:sona:patterns` | Sorted Set | None | SONA patterns (score=confidence) |
| `Optimus:ql:table` | Hash | None | Q-Learning table |
| `Optimus:rate:limit:<tenant>` | String | 1min | Rate limit counter |
| `Optimus:pubsub:events` | Pub/Sub | — | Cross-node event propagation |
| `Optimus:lock:<resource>` | String | 30s | Distributed lock |
| `Optimus:cache:<key>` | String | Varies | General purpose cache |
| `Optimus:cost:daily:<date>` | String | 90d | Daily cost total |
| `Optimus:cost:monthly:<ym>` | String | 24mo | Monthly cost total |
| `Optimus:metrics:<name>` | HyperLogLog | 1h | Distinct metric tracking |
| `Optimus:alert:<rule>:last` | String | None | Last alert time per rule |

### 2.2 Pub/Sub Channels

| Channel | Publisher | Subscribers | Purpose |
|---------|-----------|-------------|---------|
| `Optimus:events:*` | EventBus | All nodes | Cross-node event distribution |
| `Optimus:agent:<id>:messages` | ACP | Agent | Agent-specific messages |
| `Optimus:swarm:control` | SwarmHub | All agents | Swarm control commands |
| `Optimus:cost:alerts` | CostController | Observability | Cost threshold alerts |
| `Optimus:tenant:<id>:notifications` | System | Tenant | Tenant-specific notifications |

---

## 3. Vector Database Schema (Qdrant / Pinecone)

### 3.1 Collection Structure

```json
{
  "collection_name": "mimo_vectors",
  "vectors": {
    "size": 384,
    "distance": "Cosine"
  },
  "payload_schema": {
    "id": { "type": "keyword" },
    "task": { "type": "text" },
    "agent": { "type": "keyword" },
    "outcome": { "type": "keyword" },
    "confidence": { "type": "float" },
    "timestamp": { "type": "integer" },
    "session_id": { "type": "keyword" },
    "tenant_id": { "type": "keyword" }
  },
  "optimizers_config": {
    "default_segment_number": 2,
    "memmap_threshold_kb": 2048
  },
  "hnsw_config": {
    "m": 16,
    "ef_construct": 200,
    "full_scan_threshold": 10000
  }
}
```

### 3.2 Payload Indexes

| Field | Type | Index |
|-------|------|-------|
| agent | keyword | Hash |
| outcome | keyword | Hash |
| tenant_id | keyword | Hash |
| timestamp | integer | Range |
| confidence | float | Range |

---

## 4. Object Storage Schema (Local / S3-Compatible)

### 4.1 Directory Structure

```
~/.mimo/brain/                          # Root brain directory
├── manifest.json                        # Manifest with version and component list
├── sona-patterns.json                   # Learned SONA patterns
├── q-table.json                         # Q-Learning state-action values
├── hnsw-index.json                      # HNSW vector index export
├── ewc-config.json                      # EWC consolidation state
├── cost-data.json                       # Cost history and pricing
├── tenant-data.json                     # Tenant configurations
├── memory/                              # Full memory vector storage
│   ├── index.json
│   └── vectors.bin
├── traces/                              # Trace data exports
│   └── 2026-07-14.json
├── snapshots/                           # Dashboard snapshots
│   └── 2026-07-14T12-00-00.json
└── backups/                             # Rotating backups
    ├── brain-2026-07-14.zip
    └── brain-2026-07-13.zip
```

---

## 5. Performance Considerations

### 5.1 Index Strategy

| Table | Index Type | Columns | Purpose |
|-------|-----------|---------|---------|
| `memory_vectors` | HNSW (pgvector) | embedding | ANN similarity search |
| `memory_vectors` | GIN | metadata | JSONB exploration |
| `tasks` | B-tree | status, priority | Queue management |
| `tasks` | B-tree | created_at DESC | Recent queries |
| `cost_entries` | B-tree | created_at DESC | Time-series queries |
| `cost_entries` | B-tree | agent_id | Per-agent costing |
| `sona_patterns` | GIN | keywords | Keyword pattern search |
| `sona_patterns` | B-tree | confidence DESC | Best patterns first |
| `q_learning_table` | B-tree | state_key, route_name | State-action lookup |

### 5.2 Partitioning Strategy

| Table | Partition Key | Retention |
|-------|--------------|-----------|
| `cost_entries` | Daily (created_at) | 90 days |
| `metric_points` | Daily (timestamp) | 30 days |
| `event_history` | Daily (created_at) | 7 days |
| `interaction_log` | Weekly (created_at) | 12 weeks |
| `trace_spans` | Daily (start_time) | 14 days |

### 5.3 Connection Pooling

```typescript
// Production database pool configuration
const dbConfig = {
  pool: {
    min: 2,
    max: 20,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
  },
  statementTimeout: 30000,
  queryTimeout: 30000,
};
```

---

*End of Database Schema — Optimus 3.0 v0.1.0-alpha*
