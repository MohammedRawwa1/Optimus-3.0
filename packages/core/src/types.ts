// =============================================================================
// Core Types for MIMO 2.6
// =============================================================================

// --- Agent Types ---

export type AgentId = string;
export type AgentRole = string;
export type AgentDomain = string;
export type AgentStatus = 'idle' | 'busy' | 'error' | 'offline' | 'initializing';

export interface AgentCapability {
  name: string;
  description: string;
  version: string;
  parameters?: Record<string, unknown>;
}

export interface AgentDefinition {
  id: AgentId;
  name: string;
  role: AgentRole;
  domain: AgentDomain;
  description: string;
  capabilities: AgentCapability[];
  config: AgentConfig;
}

export interface AgentConfig {
  maxConcurrency: number;
  timeout: number;
  retryAttempts: number;
  allowedTools: string[];
  model?: string;
  temperature?: number;
}

export interface AgentState {
  id: AgentId;
  status: AgentStatus;
  currentTask?: TaskId;
  metrics: AgentMetrics;
  lastHeartbeat: string;
  startedAt: string;
}

export interface AgentMetrics {
  tasksCompleted: number;
  tasksFailed: number;
  totalExecutionTime: number;
  averageLatency: number;
}

// --- Task Types ---

export type TaskId = string;
export type TaskStatus = 'pending' | 'queued' | 'assigned' | 'running' | 'completed' | 'failed' | 'cancelled' | 'blocked';
export type TaskPriority = 'low' | 'normal' | 'high' | 'critical';

export interface TaskDefinition {
  id: TaskId;
  type: string;
  title: string;
  description: string;
  priority: TaskPriority;
  input: Record<string, unknown>;
  requiredCapabilities: string[];
  assignedAgent?: AgentId;
  parentTask?: TaskId;
  subtasks?: TaskId[];
  metadata: Record<string, unknown>;
  createdAt: string;
  timeout: number;
}

export interface TaskResult {
  taskId: TaskId;
  status: 'completed' | 'failed';
  output: Record<string, unknown>;
  error?: string;
  startedAt: string;
  completedAt: string;
  metrics: TaskResultMetrics;
}

export interface TaskResultMetrics {
  executionTime: number;
  tokenUsage?: number;
  toolCalls?: number;
}

// --- Swarm Types ---

export type TopologyType = 'hierarchical-mesh' | 'mesh' | 'hierarchical' | 'centralized';

export interface SwarmConfig {
  name: string;
  topology: TopologyType;
  maxAgents: number;
  messageTimeout: number;
  retryAttempts: number;
  healthCheckInterval: number;
  loadBalancingStrategy: 'capability-match' | 'round-robin' | 'least-loaded' | 'random';
}

export interface SwarmState {
  config: SwarmConfig;
  agents: Map<AgentId, AgentState>;
  activeTasks: Map<TaskId, TaskDefinition>;
  metrics: SwarmMetrics;
  startedAt: string;
}

export interface SwarmMetrics {
  totalTasks: number;
  completedTasks: number;
  failedTasks: number;
  averageCompletionTime: number;
  agentUtilization: number;
}

// --- MCP Types ---

export type TransportType = 'stdio' | 'http' | 'websocket' | 'in-process';

export interface MCPToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  handler: string;
}

export interface MCPServerDefinition {
  name: string;
  version: string;
  transport: TransportType;
  tools: MCPToolDefinition[];
  capabilities: string[];
  config: Record<string, unknown>;
}

// --- Event Types ---

export type EventType =
  | 'agent:spawned'
  | 'agent:status-changed'
  | 'agent:task-assigned'
  | 'agent:task-completed'
  | 'agent:task-failed'
  | 'agent:error'
  | 'task:created'
  | 'task:queued'
  | 'task:assigned'
  | 'task:started'
  | 'task:completed'
  | 'task:failed'
  | 'task:cancelled'
  | 'task:blocked'
  | 'swarm:initialized'
  | 'swarm:phase-changed'
  | 'swarm:milestone-reached'
  | 'swarm:error'
  | 'skill:loaded'
  | 'skill:executed'
  | 'skill:error'
  | 'workflow:started'
  | 'workflow:node-completed'
  | 'workflow:completed'
  | 'workflow:failed'
  | 'brain:memory-stored'
  | 'brain:memory-retrieved'
  | 'brain:pattern-detected'
  | 'brain:pattern-extracted'
  | 'evaluator:complete'
  | 'hooks:blocked'
  | 'session:started'
  | 'session:ended'
  | 'system:info'
  | 'system:error'
  | 'system:warn'
  // Federation Events
  | 'federation:heartbeat'
  | 'federation:task-forward'
  | 'federation:node-join'
  | 'federation:node-leave'
  | 'federation:state-sync'
  // Job Queue Events
  | 'job:added'
  | 'job:completed'
  | 'job:failed'
  | 'job:retrying'
  | 'job:progress'
  // ACP Events
  | 'acp:incoming'
  | 'acp:outgoing'
  | 'acp:session-create'
  | 'acp:session-close'
  // Webhook Events
  | 'webhook:dispatched'
  | 'webhook:failed'
  // Audit Events
  | 'audit:log'
  | 'audit:flush'
  | 'audit:error'
  // Memory Compression Events
  | 'memory:compressed'
  | 'memory:consolidated'
  | 'memory:session-saved'
  | 'memory:session-restored'
  // Context Management Events
  | 'context:created'
  | 'context:updated'
  | 'context:searched'
  | 'context:synced'
  // Taste/Quality Events
  | 'taste:evaluated'
  | 'taste:score-recorded'
  | 'taste:calibrated'
  // Agent Template Events
  | 'template:applied'
  | 'template:created';

// --- Event Interface ---

export interface MimoEvent {
  id: string;
  type: EventType;
  timestamp: string;
  source: string;
  data: Record<string, unknown>;
  correlationId?: string;
  severity?: 'info' | 'warn' | 'error' | 'debug';
}

// --- Error Types ---

export class MimoError extends Error {
  constructor(
    message: string,
    public code: string,
    public details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'MimoError';
  }
}

export class AgentError extends MimoError {
  constructor(message: string, public agentId: AgentId, details?: Record<string, unknown>) {
    super(message, 'AGENT_ERROR', details);
    this.name = 'AgentError';
  }
}

export class TaskError extends MimoError {
  constructor(message: string, public taskId: TaskId, details?: Record<string, unknown>) {
    super(message, 'TASK_ERROR', details);
    this.name = 'TaskError';
  }
}

export class SkillError extends MimoError {
  constructor(message: string, public skillName: string, details?: Record<string, unknown>) {
    super(message, 'SKILL_ERROR', details);
    this.name = 'SkillError';
  }
}

// --- Provider Error Types ---

export class ProviderError extends MimoError {
  constructor(message: string, public providerId: string, details?: Record<string, unknown>) {
    super(message, 'PROVIDER_ERROR', details);
    this.name = 'ProviderError';
  }
}

export class AuthenticationError extends ProviderError {
  constructor(providerId: string, message = 'Authentication failed') {
    super(message, providerId, { code: 'AUTH_FAILED' });
    this.name = 'AuthenticationError';
  }
}

export class RateLimitError extends ProviderError {
  constructor(providerId: string, message = 'Rate limit exceeded') {
    super(message, providerId, { code: 'RATE_LIMITED' });
    this.name = 'RateLimitError';
  }
}

export class ModelNotFoundError extends ProviderError {
  constructor(providerId: string, modelId: string) {
    super(`Model not found: ${modelId} on ${providerId}`, providerId, { code: 'MODEL_NOT_FOUND', modelId });
    this.name = 'ModelNotFoundError';
  }
}

// --- Utility Types ---

export type DeepPartial<T> = T extends object
  ? { [P in keyof T]?: DeepPartial<T[P]> }
  : T;

export type AsyncCallback<T = void> = (result: T) => void | Promise<void>;

export type Result<T, E = Error> =
  | { success: true; value: T }
  | { success: false; error: E };

export function success<T>(value: T): Result<T> {
  return { success: true, value };
}

export function failure<E = Error>(error: E): Result<never, E> {
  return { success: false, error };
}

// --- Version Info ---

export const OPTIMUS_VERSION = {
  /** Product name shown in the API, UI, and banners. */
  name: 'Optimus 3.0',
  major: 3,
  minor: 0,
  patch: 0,
  prerelease: '',
  full: '3.0.0',
  buildDate: new Date().toISOString(),
};

// --- Memory Compression Types (from claude-mem) ---

export interface MemoryCompressionConfig {
  maxEntriesBeforeCompress: number;
  compressThresholdDays: number;
  minConfidenceForRetention: number;
  sessionTTLMs: number;
  enableAutoConsolidation: boolean;
}

export interface MemorySession {
  id: string;
  agentId: string;
  startedAt: string;
  lastActivity: string;
  memoryCount: number;
  compressedMemoryIds: string[];
  metadata: Record<string, unknown>;
}

export interface CompressionResult {
  originalCount: number;
  compressedCount: number;
  compressionRatio: number;
  summariesCreated: string[];
  entriesRemoved: string[];
  timestamp: string;
}

// --- Context Management Types (from context7) ---

export interface ContextDocument {
  id: string;
  libraryId: string;
  libraryName: string;
  title: string;
  content: string;
  snippets: CodeSnippet[];
  source: string;
  version: string;
  lastIndexed: string;
  relevanceScore: number;
}

export interface CodeSnippet {
  code: string;
  description: string;
  language: string;
}

export interface ContextSearchQuery {
  query: string;
  libraryId?: string;
  libraryName?: string;
  maxResults?: number;
  minRelevance?: number;
}

export interface ContextSearchResult {
  documents: ContextDocument[];
  totalResults: number;
  searchTime: string;
}

// --- Taste/Quality Types (from taste-skill) ---

export interface TasteCriteria {
  id: string;
  name: string;
  description: string;
  weight: number;
  category: 'visual' | 'functional' | 'ux' | 'code-quality' | 'design' | 'custom';
}

export interface TasteEvaluation {
  id: string;
  targetId: string;
  criteria: Record<string, number>; // criteria name -> score (0-100)
  overallScore: number;
  feedback: string[];
  evaluatedAt: string;
  evaluator: string;
}

export interface TasteProfile {
  id: string;
  name: string;
  description: string;
  criteria: TasteCriteria[];
  version: string;
  createdAt: string;
}

// --- Agent Template Types (from CL4R1T4S) ---

export interface AgentTemplate {
  id: string;
  name: string;
  platform: string;
  role: string;
  systemPrompt: string;
  capabilities: string[];
  config: Record<string, unknown>;
  model?: string;
  version: string;
  createdAt: string;
  tags: string[];
}

export interface AgentTemplateCollection {
  name: string;
  description: string;
  templates: AgentTemplate[];
  version: string;
}

export const DEFAULT_MEMORY_CONFIG: MemoryCompressionConfig = {
  maxEntriesBeforeCompress: 100,
  compressThresholdDays: 7,
  minConfidenceForRetention: 0.3,
  sessionTTLMs: 3600000,
  enableAutoConsolidation: true,
};

export const OPTIMUS_INFO = {
  name: 'mimo-2.6',
  version: OPTIMUS_VERSION.full,
  description: 'Next-Generation Multi-Agent Orchestration Framework — The Most Powerful AI',
  components: [
    '@optimus/core',
    '@optimus/orchestrator',
    '@optimus/skills-engine',
    '@optimus/workflow-engine',
    '@optimus/mcp',
    '@optimus/second-brain',
    '@optimus/graph-reasoning',
    '@optimus/prompt-engine',
    '@optimus/plugin-system',
    '@optimus/cli',
    '@optimus/ui',
    '@optimus/agent-templates',
    '@optimus/taste-engine',
    '@optimus/marketing-skills',
    '@optimus/social-skills',
    '@optimus/transitions-engine',
  ],
};
