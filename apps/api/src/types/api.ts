// =============================================================================
// MIMO 2.6 REST API — Shared Types
// =============================================================================

import type {
  AgentId, AgentState, AgentDefinition,
  TaskId, TaskPriority,
  SwarmConfig, SwarmMetrics,
} from '@optimus/core';
import type {
  ModelPricing, BudgetRule, CostDashboardSnapshot, AgentCostSummary,
} from '@optimus/orchestrator';
import type {
  AlertRule, Alert, DashboardSnapshot,
} from '@optimus/orchestrator';
import type {
  Tenant, TenantCredentials, TenantMetrics,
} from '@optimus/orchestrator';

// ============================================================================
// API Envelope
// ============================================================================

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: ApiError;
  meta?: ApiMeta;
}

export interface ApiError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface ApiMeta {
  timestamp: string;
  requestId: string;
  version: string;
  /** Additional response metadata (e.g., chainUsed, modelUsed, providerUsed) */
  [key: string]: unknown;
}

// ============================================================================
// Agent API Types
// ============================================================================

export interface CreateAgentRequest {
  id?: AgentId;
  name: string;
  role: string;
  domain: string;
  description: string;
  capabilities?: Array<{ name: string; description: string; version: string }>;
  config?: Partial<AgentDefinition['config']>;
  tenantId?: string;
}

export interface AgentListResponse {
  agents: AgentState[];
  definitions: Record<string, AgentDefinition>;
  metrics: {
    total: number;
    active: number;
    idle: number;
    busy: number;
    error: number;
  };
}

// ============================================================================
// Task API Types
// ============================================================================

export interface CreateTaskRequest {
  type: string;
  title: string;
  description: string;
  priority: TaskPriority;
  input: Record<string, unknown>;
  requiredCapabilities: string[];
  assignedAgent?: AgentId;
  parentTask?: TaskId;
  subtasks?: TaskId[];
  metadata?: Record<string, unknown>;
  timeout?: number;
  tenantId?: string;
}

// ============================================================================
// Chat API Types
// ============================================================================

export interface ChatRequest {
  message: string;
  model?: string;
  stream?: boolean;
  tenantId?: string;
  conversationId?: string;
  /** Retrieve knowledge-base context for this message (default true). */
  useRag?: boolean;
  /** Execute inline tool directives in the message (/read, /ls, /run, /fetch, /tool). Default true. */
  useTools?: boolean;
  /** Upload ids to make available for retrieval (already indexed on upload). */
  attachmentIds?: string[];
  /** Prior turns for multi-turn continuity. */
  history?: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>;
}

export interface ChatResponse {
  id: string;
  reply: string;
  model: string;
  agent: string;
  cost: number;
  tokens: { input: number; output: number };
  conversationId: string;
  /** Knowledge-base passages that grounded this reply. */
  sources?: Array<{ title: string; source: string; score: number; chunkId: string }>;
}

export interface ChatCommandRequest {
  command: string;
  args?: Record<string, unknown>;
  tenantId?: string;
}

export interface ChatCommandResponse {
  command: string;
  result: unknown;
  duration: number;
}

// ============================================================================
// Swarm API Types
// ============================================================================

export interface SwarmStatusResponse {
  initialized: boolean;
  running: boolean;
  config: SwarmConfig;
  metrics: SwarmMetrics;
  agents: {
    total: number;
    online: number;
    offline: number;
    busy: number;
    idle: number;
  };
  health: 'healthy' | 'degraded' | 'unhealthy';
}

export interface SwarmStartResponse {
  agentsSpawned: number;
  status: string;
}

// ============================================================================
// Metrics API Types
// ============================================================================

export interface MetricsDashboardResponse {
  timeframe: string;
  summary: {
    totalRequests: number;
    successRate: number;
    avgLatency: number;
    totalCost: number;
    activeAgents: number;
  };
  latency: Array<{ timestamp: string; p50: number; p95: number; p99: number }>;
  requestsByModel: Array<{ model: string; count: number; pct: number }>;
  costBreakdown: Array<{ category: string; cost: number; pct: number }>;
  topErrors: Array<{ name: string; count: number }>;
  alerts: Alert[];
}

// ============================================================================
// Cost API Types
// ============================================================================

export interface CreateBudgetRuleRequest {
  name: string;
  scope: BudgetRule['scope'];
  scopeValue?: string;
  budget: number;
  period: BudgetRule['period'];
  action: BudgetRule['action'];
  alertThreshold?: number;
}

// ============================================================================
// Memory API Types
// ============================================================================

export interface MemoryQueryRequest {
  query: string;
  vector: number[];
  k?: number;
  tenantId?: string;
}

export interface MemoryStoreRequest {
  id: string;
  vector: number[];
  metadata?: Record<string, unknown>;
  tenantId?: string;
}

// ============================================================================
// Provider API Types
// ============================================================================

export interface ProviderListResponse {
  providers: Array<{
    id: string;
    displayName: string;
    configured: boolean;
    capabilities: string[];
  }>;
}

// ============================================================================
// Tenant API Types
// ============================================================================

export interface CreateTenantRequest {
  name: string;
  plan?: 'free' | 'pro' | 'enterprise';
  metadata?: Record<string, unknown>;
}

export interface TenantDetailResponse {
  tenant: Tenant;
  credentials?: TenantCredentials;
  metrics: TenantMetrics;
  workspace?: import('@optimus/orchestrator').TenantWorkspace;
}

// ============================================================================
// Skill API Types
// ============================================================================

export interface ExecuteSkillRequest {
  skillName: string;
  args: Record<string, unknown>;
  timeout?: number;
  tenantId?: string;
}

// ============================================================================
// Attachment API Types
// ============================================================================

export interface DownloadAttachmentRequest {
  /** URL to download the attachment from */
  url: string;
}

export interface DownloadBatchRequest {
  urls: string[];
}

export interface AttachmentDownloadResponse {
  metadata: {
    url: string;
    resolvedUrl: string;
    type: string;
    mimeType: string;
    size: number;
    filename: string;
    redirected: boolean;
    virusScanned: boolean;
    virusScanResult?: string;
    docGuardThreatScore?: number;
    docGuardThreatLevel?: string;
    contentHash: string;
    downloadTimeMs: number;
    statusCode: number;
  };
  /** Parsed text content (for text-based attachments) */
  textContent?: string;
  /** Parsed JSON (for application/json) */
  parsedJson?: Record<string, unknown>;
  /** Available only for CSV attachments */
  csvRows?: Record<string, string>[];
  /** Preview/extracted data summary */
  parsed: Record<string, unknown>;
}

export interface AttachmentStatsResponse {
  totalDownloads: number;
  totalBytes: number;
  cacheHits: number;
  failedDownloads: number;
  blockedRequests: number;
  virusScansPerformed: number;
  threatsDetected: number;
  averageDownloadTimeMs: number;
}

// ============================================================================
// Microphone API Types
// ============================================================================

export interface MicrophoneConfigRequest {
  /** Sample rate in Hz (8000, 16000, 22050, 44100, 48000). Default: 16000 */
  sampleRate?: number;
  /** Audio format. Default: 'pcm_s16le' */
  format?: 'pcm_s16le' | 'pcm_f32le' | 'pcm_u8';
  /** Number of channels. Default: 1 */
  channels?: number;
  /** Chunk duration in ms. Default: 100 */
  chunkDurationMs?: number;
  /** Max recording duration in ms (0 = unlimited). Default: 60000 */
  maxDurationMs?: number;
  /** Silence threshold (0-1). Default: 0.02 */
  silenceThreshold?: number;
  /** Silence timeout in ms. Default: 1500 */
  silenceTimeoutMs?: number;
}

export interface MicrophoneStartResponse {
  sessionId: string;
  startedAt: number;
  config: {
    sampleRate: number;
    format: string;
    channels: number;
    maxDurationMs: number;
  };
}

export interface MicrophoneStatusResponse {
  isActive: boolean;
  isPaused: boolean;
  isSilent: boolean;
  totalChunks: number;
  elapsedMs: number;
  config: {
    sampleRate: number;
    format: string;
    channels: number;
    chunkDurationMs: number;
    maxDurationMs: number;
  };
}

export interface MicrophoneRecordingResponse {
  /** Base64-encoded audio data */
  audioData: string;
  totalDurationMs: number;
  totalChunks: number;
  averageAmplitude: number;
  silencePercentage: number;
  format: {
    sampleRate: number;
    format: string;
    channels: number;
    bitsPerSample: number;
    durationMs: number;
    sizeBytes: number;
  };
  startedAt: number;
  endedAt: number;
}

export interface MicrophoneStatsResponse {
  totalSessions: number;
  totalRecordingTimeMs: number;
  totalDataBytes: number;
  averageAmplitude: number;
  sessionsStarted: number;
  sessionsEnded: number;
  errors: number;
}
