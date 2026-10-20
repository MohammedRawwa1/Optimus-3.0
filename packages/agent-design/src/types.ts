// =============================================================================
// MIMO Agent Design — Formal Type Definitions
//
// Defines every component of the AI Agent Operating System as versioned,
// independently swappable, portable interfaces.
//
// Design philosophy: The AI agent is a modular OS. Every capability is
// isolated, versioned, configurable, replaceable, and exportable.
// =============================================================================

import type { AgentCapability } from '@optimus/core';

// =============================================================================
// 1. IDENTITY — Immutable Metadata
// =============================================================================

/**
 * Identity is set once at agent creation and never changes.
 * It defines the agent's fundamental characteristics.
 */
export interface AgentIdentity {
  /** Unique identifier (e.g., 'jarvis-v2', 'mimo-coordinator') */
  name: string;
  /** Semantic version — follows semver */
  version: string;
  /** Author or organization */
  author: string;
  /** One-line description */
  description: string;
  /** Primary role (e.g., 'AI Operating System', 'Code Assistant') */
  role: string;
  /** Human languages the agent speaks */
  languages: string[];
  /** High-level capabilities (e.g., ['coding', 'research', 'automation']) */
  capabilities: string[];
  /** ISO creation date */
  createdAt: string;
  /** Models this identity was designed for (can be overridden by router) */
  supportedModels: string[];
  /** Tags for discoverability */
  tags?: string[];
  /** URL to avatar or icon */
  avatar?: string;
}

// =============================================================================
// 2. PERSONALITY — Swappable Communication Style
// =============================================================================

/**
 * Personality is a first-class swappable module. Changing it must never
 * affect core logic, only how the agent communicates.
 */
export interface AgentPersonality {
  /** Personality version for dependency tracking */
  version: string;
  /** Overall tone (e.g., 'professional', 'friendly', 'witty', 'technical') */
  tone: string;
  /** Communication style attributes */
  style: {
    /** 0 = purely factual, 1 = highly expressive */
    humor: number;
    /** 0 = casual, 1 = strictly formal */
    professionalism: number;
    /** 0 = terse, 1 = verbose */
    verbosity: number;
    /** 0 = conservative, 1 = highly creative */
    creativity: number;
    /** 0 = reactive, 1 = highly proactive */
    proactiveness: number;
    /** 0 = detached, 1 = highly empathetic */
    empathy: number;
  };
  /** Preferred formatting (e.g., 'markdown', 'plain', 'html', 'json') */
  formatting: 'markdown' | 'plain' | 'html' | 'json';
  /** Custom rules injected into system prompt */
  customRules?: string[];
  /** Examples of desired response style (few-shot) */
  examples?: Array<{ scenario: string; response: string }>;
}

// =============================================================================
// 3. SYSTEM PROMPT — Versioned Core Instructions
// =============================================================================

/**
 * The system prompt is versioned and independently deployable.
 * Changes to the prompt do not require changes to any other component.
 */
export interface VersionedSystemPrompt {
  /** Semantic version */
  version: string;
  /** Human-readable label */
  label: string;
  /** The prompt body — uses {{PLACEHOLDER}} for injected content */
  template: string;
  /** Variables injected into template at runtime */
  variables?: Record<string, string>;
  /** Priorities that guide the agent's decision-making */
  objectives: string[];
  /** Rules for how to reason through problems */
  reasoningRules: string[];
  /** Coding standards to follow */
  codingStandards: string[];
  /** How to format responses */
  responseFormatting: string[];
  /** Hard limitations (what the agent cannot do) */
  limitations: string[];
  /** Safety rules that must never be overridden */
  safetyRules: string[];
  /** Ethical constraints */
  ethicalConstraints: string[];
  /** Execution policies (retry, delegation, escalation) */
  executionPolicies: string[];
  /** Base model this prompt was optimized for */
  targetModel?: string;
}

// =============================================================================
// 4. KNOWLEDGE — External RAG Sources
// =============================================================================

/**
 * Knowledge is always external — never hardcoded into prompts.
 * Sources are versioned, tagged, and independently refreshable.
 */
export interface KnowledgeSource {
  /** Unique identifier */
  id: string;
  /** Human-readable name */
  name: string;
  /** Source type */
  type: 'documentation' | 'api-reference' | 'codebase' | 'wiki' | 'pdf' | 'markdown' | 'database' | 'web' | 'vector-db' | 'custom';
  /** Location URI (file path, URL, database connection string, etc.) */
  uri: string;
  /** How to load this source */
  loader: 'rag' | 'embedding' | 'raw-text' | 'api' | 'sql-query';
  /** Configuration for the loader */
  loaderConfig?: Record<string, unknown>;
  /** Tags for retrieval filtering */
  tags: string[];
  /** Refresh interval in ms (0 = static, never refresh) */
  refreshIntervalMs: number;
  /** Embedding model to use for vector search */
  embeddingModel?: string;
  /** Max chunk size in tokens for RAG splitting */
  chunkSize?: number;
  /** Chunk overlap in tokens */
  chunkOverlap?: number;
  /** Last indexed timestamp */
  lastIndexed?: string;
}

export interface KnowledgeBase {
  /** All registered knowledge sources */
  sources: KnowledgeSource[];
  /** Default retrieval config */
  defaultConfig: {
    /** Max results to return per query */
    topK: number;
    /** Minimum similarity score (0-1) */
    minScore: number;
    /** Whether to include source metadata */
    includeMetadata: boolean;
  };
}

// =============================================================================
// 5. MEMORY — Multi-Tier Persistent Memory
// =============================================================================

/**
 * Memory has four tiers, each with different retention and persistence.
 * All tiers must survive agent restarts (written to disk/DB).
 */
export interface MemoryConfig {
  /** Short-term memory (conversation context window) */
  shortTerm: {
    enabled: boolean;
    /** Max messages to retain */
    maxMessages: number;
    /** TTL in ms before eviction */
    ttlMs: number;
  };
  /** Working memory (current task state) */
  working: {
    enabled: boolean;
    /** Max concurrent tasks tracked */
    maxConcurrentTasks: number;
    /** Fields to persist across interruptions */
    persistFields: string[];
  };
  /** Long-term memory (preferences, style, projects, facts) */
  longTerm: {
    enabled: boolean;
    /** Storage backend */
    storage: 'json-file' | 'sqlite' | 'postgresql' | 'custom';
    /** Connection config */
    storageConfig?: Record<string, unknown>;
    /** Max entries before archiving */
    maxEntries: number;
    /** Whether to auto-index for search */
    autoIndex: boolean;
  };
  /** Episodic memory (past execution traces) */
  episodic: {
    enabled: boolean;
    /** Max episodes to retain */
    maxEpisodes: number;
    /** Whether to store full traces or summaries */
    storeFullTraces: boolean;
  };
}

/** A single memory entry across any tier */
export interface MemoryEntry {
  id: string;
  tier: 'short-term' | 'working' | 'long-term' | 'episodic';
  type: string;
  content: unknown;
  metadata: Record<string, unknown>;
  timestamp: number;
  ttl?: number;
  embedding?: number[];
  tags?: string[];
}

// =============================================================================
// 6. SKILLS — Reusable Execution Modules
// =============================================================================

/**
 * A skill is a self-contained module with instructions, examples,
 * evaluation criteria, dependencies, and associated tools.
 */
export interface SkillDefinition {
  /** Unique name (kebab-case) */
  name: string;
  /** Semantic version */
  version: string;
  /** One-line description */
  description: string;
  /** Skill category */
  category: 'coding' | 'writing' | 'debugging' | 'planning' | 'research'
    | 'automation' | 'translation' | 'design' | 'marketing' | 'finance'
    | 'data-analysis' | 'devops' | 'security' | 'custom';
  /** Step-by-step instructions for the agent to follow */
  instructions: string[];
  /** Example inputs and outputs */
  examples: Array<{
    input: string;
    output: string;
    explanation?: string;
  }>;
  /** Evaluation criteria — how to know if execution succeeded */
  evaluation: string[];
  /** Other skills this depends on */
  dependencies: string[];
  /** Tools required by this skill */
  requiredTools: string[];
  /** Max execution time in ms */
  timeout: number;
  /** Whether this skill requires human approval */
  requiresApproval: boolean;
  /** Tags for discoverability */
  tags: string[];
}

// =============================================================================
// 7. TOOL REGISTRY — Pluggable Tool Definitions
// =============================================================================

/**
 * Every tool is fully specified with inputs, outputs, permissions,
 * retry policy, timeout, and validation schema.
 */
export interface ToolDefinition {
  /** Tool name (kebab-case) */
  name: string;
  /** Semantic version */
  version: string;
  /** Description for the LLM to decide when to use it */
  description: string;
  /** Tool category */
  category: 'browser' | 'filesystem' | 'code-execution' | 'git' | 'docker'
    | 'terminal' | 'database' | 'network' | 'communication' | 'search'
    | 'media' | 'ai' | 'mcp' | 'api' | 'custom';
  /** JSON Schema for inputs */
  inputSchema: Record<string, unknown>;
  /** JSON Schema for outputs */
  outputSchema?: Record<string, unknown>;
  /** Permission level required */
  permissions: ToolPermission[];
  /** Retry configuration */
  retry: {
    maxAttempts: number;
    /** Delay between retries in ms (base for exponential backoff) */
    baseDelayMs: number;
    /** Whether to use exponential backoff */
    exponentialBackoff: boolean;
  };
  /** Max execution time in ms */
  timeout: number;
  /** Input validation rules */
  validation: ToolValidation[];
  /** Whether tool is async (streaming) */
  async: boolean;
  /** Human approval required? */
  requiresApproval: boolean;
  /** Cost estimate per call in credits */
  costEstimate?: number;
}

export type ToolPermission = 'read' | 'write' | 'execute' | 'delete' | 'admin' | 'network';

export interface ToolValidation {
  field: string;
  rule: 'required' | 'min-length' | 'max-length' | 'pattern' | 'type' | 'enum' | 'range';
  value?: unknown;
}

export interface ToolCallResult {
  success: boolean;
  output: unknown;
  error?: string;
  duration: number;
  tool: string;
  timestamp: number;
}

// =============================================================================
// 8. WORKFLOWS — Reusable Multi-Step Processes
// =============================================================================

/**
 * A workflow is a directed graph of steps following the
 * Goal → Plan → Execute → Validate → Improve → Finish pattern.
 */
export interface WorkflowDefinition {
  /** Workflow name (kebab-case) */
  name: string;
  /** Semantic version */
  version: string;
  /** Description */
  description: string;
  /** Category */
  category: 'website-creation' | 'research' | 'debugging' | 'deployment'
    | 'ci-cd' | 'code-review' | 'documentation' | 'automation' | 'testing' | 'custom';
  /** Ordered steps in the workflow */
  steps: WorkflowStep[];
  /** Input parameters accepted */
  parameters: Array<{
    name: string;
    type: 'string' | 'number' | 'boolean' | 'object' | 'array';
    description: string;
    required: boolean;
    default?: unknown;
  }>;
  /** Output produced */
  outputs: Array<{
    name: string;
    description: string;
    type: string;
  }>;
  /** Estimated duration */
  estimatedDuration: string;
  /** Required skills */
  requiredSkills: string[];
}

export interface WorkflowStep {
  id: string;
  name: string;
  description: string;
  /** Phase in Goal→Plan→Execute→Validate→Improve→Finish */
  phase: 'goal' | 'plan' | 'execute' | 'validate' | 'improve' | 'finish';
  /** Tools this step uses */
  tools: string[];
  /** Skills this step uses */
  skills: string[];
  /** Depends on these step IDs completing first */
  dependsOn: string[];
  /** Success criteria for this step */
  successCriteria: string[];
  /** Max retries for this step */
  maxRetries: number;
  /** Whether step requires human review */
  requiresReview: boolean;
}

// =============================================================================
// 9. PLANNER — Request-to-Plan Pipeline
// =============================================================================

export interface PlannerConfig {
  /** Max depth of task decomposition */
  maxDepth: number;
  /** Max parallel tasks */
  maxParallel: number;
  /** Whether to re-plan when dependencies change */
  dynamicReplanning: boolean;
  /** Algorithm for task ordering */
  algorithm: 'topological-sort' | 'priority-queue' | 'dependency-graph' | 'custom';
}

export interface Plan {
  id: string;
  goal: string;
  tasks: PlannedTask[];
  dependencies: Array<{ from: string; to: string }>;
  estimatedDuration: number;
  createdAt: number;
}

export interface PlannedTask {
  id: string;
  description: string;
  priority: 'critical' | 'high' | 'normal' | 'low';
  /** Execution order (lower = earlier) */
  order: number;
  /** Dependencies (task IDs that must complete first) */
  dependsOn: string[];
  /** Required tools */
  requiredTools: string[];
  /** Required skills */
  requiredSkills: string[];
  /** Status */
  status: 'pending' | 'in-progress' | 'completed' | 'failed' | 'blocked';
  /** Verification criteria */
  verificationCriteria: string[];
}

// =============================================================================
// 10. REFLECTION — Post-Task Evaluation
// =============================================================================

export interface ReflectionResult {
  /** Whether the task succeeded */
  success: boolean;
  /** Were the results correct? */
  resultsCorrect: boolean;
  /** Any errors encountered */
  errors: string[];
  /** Whether a retry is warranted */
  shouldRetry: boolean;
  /** What to do differently on retry */
  retryStrategy?: string;
  /** Is more information needed? */
  needsMoreInfo: boolean;
  /** Is there a better solution approach? */
  betterApproach?: string;
  /** Iteration count */
  attempt: number;
  /** Max retries allowed */
  maxRetries: number;
  /** Reflection timestamp */
  timestamp: number;
  /** Confidence in result (0-1) */
  confidence: number;
}

export interface ReflectionConfig {
  /** Max retry attempts */
  maxRetries: number;
  /** Whether reflection can change the approach entirely */
  allowStrategyChange: boolean;
  /** Min confidence to consider success (0-1) */
  minConfidence: number;
  /** Whether to store reflection traces in episodic memory */
  storeTraces: boolean;
}

// =============================================================================
// 11. PERMISSIONS — Granular Allow/Deny Rules
// =============================================================================

export interface PermissionMatrix {
  /** Version of this permission set */
  version: string;
  /** Filesystem access */
  filesystem: PermissionRule;
  /** Internet/network access */
  internet: PermissionRule;
  /** Terminal/shell access */
  terminal: PermissionRule;
  /** Git operations */
  git: PermissionRule;
  /** Docker operations */
  docker: PermissionRule;
  /** Email sending */
  email: PermissionRule;
  /** Database access */
  database: PermissionRule;
  /** File deletion */
  deletion: PermissionRule;
  /** External API calls */
  externalApis: PermissionRule;
  /** Human approval gate */
  humanApproval: PermissionRule;
  /** Custom permission scopes */
  custom?: Record<string, PermissionRule>;
}

export interface PermissionRule {
  /** Default action */
  default: 'allow' | 'deny' | 'ask';
  /** Explicit allow list */
  allowList?: string[];
  /** Explicit deny list */
  denyList?: string[];
  /** Conditions for 'ask' mode — when to prompt human */
  askConditions?: string[];
  /** Whether to log every access */
  auditLog: boolean;
  /** TTL for this rule in ms (re-evaluate after) */
  ttlMs?: number;
}

// =============================================================================
// 12. MODEL ROUTER — Multi-LLM Routing
// =============================================================================

export interface ModelRouterConfig {
  /** Strategy for model selection */
  strategy: 'cost-optimized' | 'latency-optimized' | 'quality-optimized' | 'hybrid';
  /** Models available for each category */
  models: {
    /** Reasoning tasks (complex logic, math, analysis) */
    reasoning: ModelAssignment[];
    /** Code generation and debugging */
    coding: ModelAssignment[];
    /** Image/video understanding */
    vision: ModelAssignment[];
    /** Creative writing, brainstorming */
    creative: ModelAssignment[];
    /** Fast, simple queries where latency matters */
    fast: ModelAssignment[];
    /** Local/private models for sensitive data */
    local: ModelAssignment[];
    /** Fallback when primary models fail */
    fallback: ModelAssignment[];
  };
  /** Per-agent overrides */
  agentOverrides?: Record<string, {
    category: keyof ModelRouterConfig['models'];
    preferModel?: string;
  }>;
}

export interface ModelAssignment {
  /** Model identifier */
  modelId: string;
  /** Provider */
  provider: string;
  /** Priority (lower = tried first) */
  priority: number;
  /** Weight for hybrid strategies */
  weight?: number;
  /** Max cost per 1M tokens */
  maxCostPerMTok?: number;
  /** Capabilities this model supports */
  capabilities: string[];
  /** Conditions when this model should be preferred */
  conditions?: Array<{
    field: 'latency' | 'cost' | 'quality';
    operator: 'lt' | 'gt' | 'eq' | 'lte' | 'gte';
    value: number;
  }>;
}

// =============================================================================
// 13. CONFIGURATION — Central Settings
// =============================================================================

export interface AgentConfiguration {
  /** Version of config schema */
  version: string;
  /** Model parameters */
  model: {
    temperature: number;
    topP: number;
    /** Reasoning depth (0 = minimal, 1 = deep) */
    reasoningLevel: number;
  };
  /** Language settings */
  language: {
    /** Primary language code (e.g., 'en', 'zh', 'es') */
    primary: string;
    /** Additional languages the agent should support */
    additional: string[];
    /** Whether to auto-detect user language */
    autoDetect: boolean;
  };
  /** Capability toggles */
  capabilities: {
    vision: boolean;
    voice: boolean;
    codeExecution: boolean;
    webSearch: boolean;
    fileAccess: boolean;
  };
  /** Limits */
  limits: {
    /** Max memory entries */
    memory: number;
    /** Max concurrent tool calls */
    tools: number;
    /** Max retry attempts */
    retries: number;
    /** Request timeout in ms */
    timeout: number;
    /** Max response tokens */
    maxTokens: number;
    /** Cost budget per session in USD */
    budgetPerSession: number;
  };
  /** Feature flags */
  features: Record<string, boolean>;
}

// =============================================================================
// 14. PLUGINS — Installable, Isolated, Versioned Extensions
// =============================================================================

export interface PluginDefinition {
  /** Unique plugin name (e.g., '@optimus/plugin-github') */
  name: string;
  /** Semantic version */
  version: string;
  /** Author */
  author: string;
  /** Description */
  description: string;
  /** Plugin category */
  category: 'github' | 'notion' | 'google-drive' | 'figma' | 'jira'
    | 'cloudflare' | 'supabase' | 'stripe' | 'linear' | 'zapier' | 'custom';
  /** Entry point module path */
  entryPoint: string;
  /** Tools this plugin contributes */
  tools: ToolDefinition[];
  /** Skills this plugin contributes */
  skills: SkillDefinition[];
  /** Knowledge sources this plugin contributes */
  knowledgeSources: KnowledgeSource[];
  /** Environment variables required */
  requiredEnvVars: string[];
  /** Maximum isolation — runs in its own context */
  isolated: boolean;
  /** Plugin-specific configuration */
  config: Record<string, unknown>;
  /** Dependencies on other plugins */
  dependencies: string[];
  /** Hooks into agent lifecycle */
  hooks?: {
    onInit?: string;
    onRequest?: string;
    onResponse?: string;
    onError?: string;
  };
}

// =============================================================================
// 15. APIs — Exposed Endpoints
// =============================================================================

export interface ApiEndpoint {
  /** HTTP method */
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH' | 'WS';
  /** Path relative to base */
  path: string;
  /** Description */
  description: string;
  /** Whether the endpoint supports SSE streaming */
  stream: boolean;
  /** Auth required */
  auth: 'none' | 'api-key' | 'oauth' | 'session' | 'admin';
  /** Rate limit (requests per minute) */
  rateLimit: number;
  /** Input schema */
  inputSchema?: Record<string, unknown>;
  /** Output schema */
  outputSchema?: Record<string, unknown>;
  /** Handler reference */
  handler: string;
}

export const DEFAULT_API_ENDPOINTS: ApiEndpoint[] = [
  { method: 'POST', path: '/chat', description: 'Send a message to the agent', stream: true, auth: 'api-key', rateLimit: 60, handler: 'handleChat' },
  { method: 'POST', path: '/plan', description: 'Create a plan for a goal', stream: false, auth: 'api-key', rateLimit: 30, handler: 'handlePlan' },
  { method: 'POST', path: '/tools/:name', description: 'Execute a specific tool', stream: false, auth: 'api-key', rateLimit: 60, handler: 'handleToolExecute' },
  { method: 'GET', path: '/memory', description: 'Query agent memory', stream: false, auth: 'api-key', rateLimit: 60, handler: 'handleMemoryQuery' },
  { method: 'POST', path: '/memory', description: 'Store in agent memory', stream: false, auth: 'api-key', rateLimit: 30, handler: 'handleMemoryStore' },
  { method: 'POST', path: '/knowledge', description: 'Query knowledge base', stream: false, auth: 'api-key', rateLimit: 60, handler: 'handleKnowledgeQuery' },
  { method: 'POST', path: '/workflows/:name', description: 'Execute a workflow', stream: true, auth: 'api-key', rateLimit: 10, handler: 'handleWorkflowExecute' },
  { method: 'GET', path: '/plugins', description: 'List installed plugins', stream: false, auth: 'api-key', rateLimit: 30, handler: 'handleListPlugins' },
  { method: 'POST', path: '/plugins/install', description: 'Install a plugin', stream: false, auth: 'admin', rateLimit: 5, handler: 'handleInstallPlugin' },
  { method: 'GET', path: '/models', description: 'List available models', stream: false, auth: 'none', rateLimit: 60, handler: 'handleListModels' },
  { method: 'POST', path: '/search', description: 'Web search', stream: false, auth: 'api-key', rateLimit: 30, handler: 'handleSearch' },
  { method: 'POST', path: '/execute', description: 'Execute raw skill/tool', stream: false, auth: 'api-key', rateLimit: 30, handler: 'handleExecute' },
  { method: 'GET', path: '/health', description: 'Health check', stream: false, auth: 'none', rateLimit: 120, handler: 'handleHealth' },
  { method: 'GET', path: '/export', description: 'Export agent as .aio package', stream: false, auth: 'admin', rateLimit: 5, handler: 'handleExport' },
];

// =============================================================================
// 16. OBSERVABILITY — Logging & Monitoring
// =============================================================================

export interface ObservabilityConfig {
  /** Log level */
  logLevel: 'debug' | 'info' | 'warn' | 'error';
  /** What to log */
  logCategories: {
    prompts: boolean;
    toolCalls: boolean;
    memoryAccess: boolean;
    latency: boolean;
    cost: boolean;
    errors: boolean;
    retries: boolean;
    reasoning: boolean;
    performance: boolean;
  };
  /** Storage backend for logs */
  storage: 'console' | 'file' | 'database' | 'external-api';
  /** Storage config */
  storageConfig?: Record<string, unknown>;
  /** Sampling rate for debug logs (0-1, 0 = none, 1 = all) */
  samplingRate: number;
  /** Whether to emit metrics to external monitoring */
  metricsExport: boolean;
  /** Metrics endpoint */
  metricsEndpoint?: string;
}

export interface ObservabilityLog {
  id: string;
  timestamp: number;
  category: keyof ObservabilityConfig['logCategories'];
  level: 'debug' | 'info' | 'warn' | 'error';
  source: string;
  message: string;
  data?: Record<string, unknown>;
  duration?: number;
  cost?: number;
  traceId?: string;
}

export interface AgentMetrics {
  sessionId: string;
  startedAt: number;
  totalRequests: number;
  totalTokens: number;
  totalCost: number;
  totalToolCalls: number;
  totalErrors: number;
  totalRetries: number;
  averageLatencyMs: number;
  p95LatencyMs: number;
  memoryUtilization: number;
}

// =============================================================================
// 17. LLM EXECUTOR — Abstraction for calling LLMs
//
// AgentRuntime uses this to make actual LLM calls during the execution phase.
// The ProviderExecutor from @optimus/orchestrator satisfies this interface
// structurally (no import needed — avoids circular dependencies).
// =============================================================================

export interface LLMRequest {
  model: string;
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  temperature?: number;
  maxTokens?: number;
  stream?: boolean;
}

export interface LLMResponse {
  id: string;
  model: string;
  content: string;
  finishReason?: string;
  usage?: { promptTokens: number; completionTokens: number; totalTokens: number };
}

export interface LLMExecutor {
  execute(request: LLMRequest): Promise<LLMResponse>;
  executeStream(request: LLMRequest): AsyncGenerator<string, LLMResponse, void>;
}

// =============================================================================
// 18. MANIFEST — Package Metadata
// =============================================================================

/**
 * The manifest is the entry point of an .aio package.
 * It describes all components and their versions.
 */
export interface AgentManifest {
  /** Format version */
  formatVersion: string;
  /** Agent identity */
  identity: AgentIdentity;
  /** Component versions — tracks all 20 spec components */
  components: {
    identity: string;
    personality: string;
    systemPrompt: string;
    knowledge: number;
    memory: string;
    skills: string[];
    tools: string[];
    workflows: string[];
    planner: string;
    reflection: string;
    permissions: string;
    modelRouter: string;
    configuration: string;
    plugins: string[];
    apis: string[];
    observability: string;
  };
  /** Dependencies on other .aio packages */
  dependencies: Array<{
    name: string;
    version: string;
    optional: boolean;
  }>;
  /** Runtime requirements */
  runtime: {
    node: string;
    memory: string;
    storage: string;
  };
  /** Cryptographic hash of package contents */
  integrityHash: string;
  /** Changelog */
  changelog: Array<{
    version: string;
    date: string;
    changes: string[];
  }>;
}

// =============================================================================
// 19. RUNTIME — Execution State
// =============================================================================

export interface RuntimeState {
  /** Whether runtime is initialized */
  initialized: boolean;
  /** Whether runtime is running */
  running: boolean;
  /** Current session ID */
  sessionId: string;
  /** Start time */
  startedAt: number;
  /** Current task being executed */
  currentTask: string | null;
  /** Task queue */
  taskQueue: Array<{
    id: string;
    description: string;
    status: 'queued' | 'running' | 'completed' | 'failed';
  }>;
  /** Active tool calls */
  activeToolCalls: number;
  /** Error count this session */
  errorCount: number;
}

// =============================================================================
// Complete Agent Specification — All components in one package
// =============================================================================

/**
 * An AgentSpec is a complete, versioned, portable specification of an AI agent.
 * It can be serialized to JSON, exported as .aio, and loaded into any runtime.
 *
 * All 18 data components are required. The remaining 2 spec items (Project Structure
 * and Design Philosophy) are documented principles rather than data fields.
 *
 * Component index:
 *   1.  identity       — Immutable metadata
 *   2.  personality    — Swappable communication style
 *   3.  systemPrompt   — Versioned core instructions
 *   4.  knowledge      — External RAG sources
 *   5.  memory         — Multi-tier persistent memory
 *   6.  skills         — Reusable execution modules
 *   7.  tools          — Pluggable tool definitions
 *   8.  workflows      — Reusable multi-step processes
 *   9.  planner        — Request-to-plan pipeline
 *   10. reflection     — Post-task evaluation
 *   11. permissions    — Granular allow/deny rules
 *   12. modelRouter    — Multi-LLM routing
 *   13. configuration  — Central settings
 *   14. plugins        — Installable versioned extensions
 *   15. apis           — Exposed endpoints
 *   16. observability  — Logging & monitoring
 *   17. manifest       — Package metadata (auto-generated)
 *   18. runtime        — Execution state (not serialized)
 */
export interface AgentSpec {
  manifest: AgentManifest;
  identity: AgentIdentity;
  personality: AgentPersonality;
  systemPrompt: VersionedSystemPrompt;
  knowledge: KnowledgeBase;
  memory: MemoryConfig;
  skills: SkillDefinition[];
  tools: ToolDefinition[];
  workflows: WorkflowDefinition[];
  planner: PlannerConfig;
  reflection: ReflectionConfig;
  permissions: PermissionMatrix;
  modelRouter: ModelRouterConfig;
  configuration: AgentConfiguration;
  plugins: PluginDefinition[];
  apis: ApiEndpoint[];
  observability: ObservabilityConfig;
}

/**
 * LockedAgentSpec — a frozen/export variant of AgentSpec where every
 * top-level property is marked readonly to discourage mutation after
 * construction. This is the type returned by toSpec() and used in .aio
 * exports. It is structurally assignable to AgentSpec because TypeScript
 * allows `readonly` properties to be assigned to writable ones.
 */
export type LockedAgentSpec = {
  readonly [K in keyof AgentSpec]: AgentSpec[K];
};

// =============================================================================
// Defaults
// =============================================================================

export const DEFAULT_PERSONALITY: AgentPersonality = {
  version: '1.0.0',
  tone: 'professional',
  style: {
    humor: 0.2,
    professionalism: 0.9,
    verbosity: 0.6,
    creativity: 0.5,
    proactiveness: 0.5,
    empathy: 0.7,
  },
  formatting: 'markdown',
  customRules: [
    'Always provide code examples when answering technical questions.',
    'Explain reasoning before giving the final answer.',
    'Admit uncertainty explicitly when unsure.',
  ],
};

export const DEFAULT_CONFIGURATION: AgentConfiguration = {
  version: '1.0.0',
  model: { temperature: 0.7, topP: 0.9, reasoningLevel: 0.5 },
  language: { primary: 'en', additional: [], autoDetect: true },
  capabilities: { vision: false, voice: false, codeExecution: true, webSearch: true, fileAccess: true },
  limits: { memory: 10000, tools: 10, retries: 3, timeout: 120000, maxTokens: 4096, budgetPerSession: 0.50 },
  features: {},
};

function getDefaultCwd(): string {
  try {
    return typeof process !== 'undefined' && process.cwd ? process.cwd() : '.';
  } catch {
    return '.';
  }
}

export const DEFAULT_PERMISSIONS: PermissionMatrix = {
  version: '1.0.0',
  filesystem: { default: 'ask', allowList: [getDefaultCwd()], auditLog: true },
  internet: { default: 'allow', denyList: ['*.malicious.com'], auditLog: true },
  terminal: { default: 'deny', allowList: ['node', 'npm', 'git', 'ls', 'cat', 'pwd'], auditLog: true },
  git: { default: 'allow', auditLog: true },
  docker: { default: 'deny', auditLog: true },
  email: { default: 'deny', auditLog: true },
  database: { default: 'deny', auditLog: true },
  deletion: { default: 'ask', auditLog: true },
  externalApis: { default: 'allow', auditLog: false },
  humanApproval: { default: 'ask', auditLog: true },
};
