// =============================================================================
// MIMO 2.6 API Client — Frontend fetch wrappers for the Fastify backend
// =============================================================================

import { API_BASE } from './api-base';

/** Standard API envelope returned by the backend */
export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: { code: string; message: string; details?: Record<string, unknown> };
  meta?: { timestamp: string; requestId: string; version: string };
}

// =============================================================================
// Agent API Types
// =============================================================================

export interface ApiAgentDefinition {
  id: string;
  name: string;
  role: string;
  domain: string;
  description: string;
  capabilities: Array<{ name: string; description: string; version: string }>;
  config: {
    maxConcurrency: number;
    timeout: number;
    retryAttempts: number;
    allowedTools: string[];
    model?: string;
    temperature?: number;
  };
}

export interface ApiAgentState {
  id: string;
  status: 'idle' | 'busy' | 'error' | 'offline' | 'initializing';
  currentTask?: string;
  metrics: {
    tasksCompleted: number;
    tasksFailed: number;
    totalExecutionTime: number;
    averageLatency: number;
  };
  lastHeartbeat: string;
  startedAt: string;
}

export interface CreateAgentPayload {
  name: string;
  role: string;
  domain: string;
  description: string;
  capabilities?: Array<{ name: string; description: string; version: string }>;
  config?: Partial<{
    maxConcurrency: number;
    timeout: number;
    retryAttempts: number;
    allowedTools: string[];
    model: string;
    temperature: number;
  }>;
}

// =============================================================================
// Auth Types
// =============================================================================

export interface GoogleAuthPayload {
  idToken: string;
  email: string;
  name: string;
  avatar?: string;
}

export interface AuthResponseData {
  user: {
    id: string;
    name: string;
    email: string;
    avatar: string | null;
    provider: 'google';
  };
  sessionToken: string;
  createdAt: string;
}

// =============================================================================
// Integration Types
// =============================================================================

export interface IntegrationInfo {
  id: string;
  name: string;
  enabled: boolean;
  connected: boolean;
  lastError: string | null;
  config: Record<string, string>;
  capabilities?: string[];
  stats?: {
    messagesSent: number;
    messagesReceived: number;
    uptime: number;
  };
}

export interface IntegrationConfig {
  botToken?: string;
  channel?: string;
  chatId?: string;
  clientId?: string;
  clientSecret?: string;
  [key: string]: string | undefined;
}

// =============================================================================
// Helpers
// =============================================================================

async function request<T>(path: string, options?: RequestInit): Promise<ApiResponse<T>> {
  try {
    // The session JWT lives in an HttpOnly cookie the page cannot read, so the
    // browser authenticates with `credentials: 'include'` (cookie) rather than a
    // header. Non-browser callers can still pass Authorization / x-api-key via
    // `options.headers`.
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...((options?.headers as Record<string, string> | undefined) ?? {}),
    };
    const res = await fetch(`${API_BASE}${path}`, {
      credentials: 'include',
      ...options,
      headers,
    });
    const json: ApiResponse<T> = await res.json();
    return json;
  } catch (err) {
    return {
      success: false,
      error: {
        code: 'NETWORK_ERROR',
        message: err instanceof Error ? err.message : 'Failed to connect to API',
      },
    };
  }
}

// =============================================================================
// Agent Endpoints
// =============================================================================

export async function fetchAgents() {
  return request<{
    agents: ApiAgentState[];
    definitions: Record<string, ApiAgentDefinition>;
    metrics: { total: number; active: number; idle: number; busy: number; error: number };
  }>('/api/v1/agents');
}

export async function createAgent(payload: CreateAgentPayload) {
  return request<ApiAgentState>('/api/v1/agents', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function deleteAgent(agentId: string) {
  return request<{ deleted: boolean; agentId: string }>(`/api/v1/agents/${encodeURIComponent(agentId)}`, {
    method: 'DELETE',
  });
}

export async function fetchAgentDetail(agentId: string) {
  return request<{
    state: ApiAgentState;
    definition: ApiAgentDefinition;
    healthy: boolean;
  }>(`/api/v1/agents/${encodeURIComponent(agentId)}`);
}

// =============================================================================
// Auth Endpoints
// =============================================================================

/** Sign in with Google OAuth */
export async function googleSignIn(payload: GoogleAuthPayload) {
  return request<AuthResponseData>('/api/v1/auth/google', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/** Check current session validity (authenticated by the HttpOnly cookie). */
export async function checkSession() {
  return request<{ valid: boolean; userId: string; expiresAt: string }>('/api/v1/auth/session');
}

/** Logout / invalidate session */
export async function logout() {
  return request<{ message: string }>('/api/v1/auth/logout', {
    method: 'POST',
  });
}

// =============================================================================
// Integration Endpoints
// =============================================================================

/** List all integrations with their status */
export async function fetchIntegrations() {
  return request<IntegrationInfo[]>('/api/v1/integrations');
}

/** Get a specific integration detail */
export async function fetchIntegration(id: string) {
  return request<IntegrationInfo>(`/api/v1/integrations/${encodeURIComponent(id)}`);
}

/** Update integration configuration */
export async function updateIntegration(id: string, config: IntegrationConfig) {
  return request<IntegrationInfo>(`/api/v1/integrations/${encodeURIComponent(id)}`, {
    method: 'POST',
    body: JSON.stringify(config),
  });
}

/** Test an integration connection */
export async function testIntegration(id: string, config: IntegrationConfig) {
  return request<{ id: string; connected: boolean; message: string }>(
    `/api/v1/integrations/${encodeURIComponent(id)}/test`,
    {
      method: 'POST',
      body: JSON.stringify(config),
    }
  );
}

/** Disconnect and clear integration */
export async function disconnectIntegration(id: string) {
  return request<IntegrationInfo>(`/api/v1/integrations/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

// =============================================================================
// Chat / RAG / Uploads (MIMO 2.7)
//
// These talk to the Next.js route handlers under /api/*, which proxy to the
// Fastify orchestrator. All reasoning, retrieval, and provider selection happen
// server-side in the real agent runtime.
// =============================================================================

export interface RagSource {
  title: string;
  source: string;
  score: number;
}

export interface ChatStreamChunk {
  type: 'token' | 'meta' | 'done' | 'error';
  content?: string;
  index?: number;
  model?: string;
  sources?: RagSource[];
  error?: string;
}

export interface ChatStreamResult {
  content: string;
  model: string;
  sources: RagSource[];
  error?: string;
}

export interface StreamChatOptions {
  messages: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>;
  modelId: string;
  modelName?: string;
  useRag?: boolean;
  attachmentIds?: string[];
  conversationId?: string;
  signal?: AbortSignal;
}

/**
 * Stream a chat completion through the orchestrator. Yields UI chunks and
 * returns the final result (including RAG sources that grounded the answer).
 */
export async function* streamChat(
  options: StreamChatOptions,
): AsyncGenerator<ChatStreamChunk, ChatStreamResult, void> {
  const { messages, modelId, modelName, useRag, attachmentIds, conversationId, signal } = options;
  let content = '';
  let model = modelId;
  let sources: RagSource[] = [];

  let res: Response;
  try {
    res = await fetch('/api/chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modelId, modelName, messages, useRag, attachmentIds, conversationId }),
      signal,
    });
  } catch (err) {
    const error = err instanceof Error ? err.message : 'Network error';
    yield { type: 'error', error };
    return { content, model, sources, error };
  }

  if (!res.body) {
    const error = `Chat stream returned no body (HTTP ${res.status})`;
    yield { type: 'error', error };
    return { content, model, sources, error };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() ?? '';

      for (const part of parts) {
        let eventType = '';
        let dataStr = '';
        for (const line of part.split('\n')) {
          if (line.startsWith('event:')) eventType = line.slice(6).trim();
          else if (line.startsWith('data:')) dataStr = line.slice(5).trim();
        }
        if (!eventType || !dataStr) continue;

        let data: Record<string, unknown>;
        try {
          data = JSON.parse(dataStr) as Record<string, unknown>;
        } catch {
          continue;
        }

        if (eventType === 'token') {
          const token = String(data.token ?? '');
          content += token;
          yield { type: 'token', content: token, index: Number(data.index ?? 0) };
        } else if (eventType === 'meta') {
          if (data.model) model = String(data.model);
          if (Array.isArray(data.sources)) sources = data.sources as RagSource[];
          yield { type: 'meta', model, sources };
        } else if (eventType === 'done') {
          if (data.model) model = String(data.model);
          if (Array.isArray(data.sources)) sources = data.sources as RagSource[];
          yield { type: 'done', model, sources };
        } else if (eventType === 'error') {
          const error = String(data.error ?? 'Stream error');
          yield { type: 'error', error };
          return { content, model, sources, error };
        }
      }
    }
  } finally {
    reader.releaseLock?.();
  }

  return { content, model, sources };
}

// =============================================================================
// Uploads
// =============================================================================

export interface UploadRecord {
  id: string;
  filename: string;
  mime: string;
  size: number;
  hash: string;
  path: string;
  extracted: 'text' | 'pdf' | 'binary';
  indexed: boolean;
  chunks: number;
  warning?: string;
  createdAt: string;
}

/** Upload files to the orchestrator (stored + indexed for RAG). */
export async function uploadFiles(files: File[]): Promise<ApiResponse<{ uploads: UploadRecord[]; indexed: number }>> {
  const form = new FormData();
  for (const file of files) form.append('files', file);
  try {
    const res = await fetch('/api/uploads', { method: 'POST', body: form });
    return (await res.json()) as ApiResponse<{ uploads: UploadRecord[]; indexed: number }>;
  } catch (err) {
    return {
      success: false,
      error: { code: 'NETWORK_ERROR', message: err instanceof Error ? err.message : 'Upload failed' },
    };
  }
}

/** List previously uploaded files. */
export async function listUploads(): Promise<ApiResponse<{ uploads: UploadRecord[]; total: number }>> {
  return request<{ uploads: UploadRecord[]; total: number }>('/api/uploads');
}

/** Delete an uploaded file (and its index entry). */
export async function deleteUpload(id: string): Promise<ApiResponse<{ deleted: boolean; id: string }>> {
  return request<{ deleted: boolean; id: string }>(`/api/uploads?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

// =============================================================================
// Sessions (append-only session log)
// =============================================================================

export interface SessionSummary {
  sessionId: string;
  title?: string;
  createdAt: string;
  updatedAt: string;
  eventCount: number;
  preview?: string;
}

export interface SessionTodo {
  id: string;
  text: string;
  status: string;
}

export interface SessionProjection {
  sessionId: string;
  title?: string;
  preview?: string;
  createdAt: string;
  updatedAt: string;
  eventCount: number;
  todos: SessionTodo[];
  goals: string[];
  plan?: unknown;
  usage: { promptTokens: number; completionTokens: number; totalTokens: number; costUsd: number; turns: number };
  changedFiles: string[];
}

export interface SessionEventRecord {
  id: string;
  sessionId: string;
  seq: number;
  type: string;
  timestamp: string;
  data: Record<string, unknown>;
  text?: string;
}

export interface SessionSearchHit {
  sessionId: string;
  seq: number;
  type: string;
  timestamp: string;
  score: number;
  snippet: string;
}

export interface SessionLogStats {
  sessions: number;
  events: number;
  terms: number;
  dir: string;
  persistent: boolean;
}

/** List sessions (summaries) plus log statistics. */
export async function fetchSessions() {
  return request<{ sessions: SessionSummary[]; total: number; stats: SessionLogStats }>('/api/v1/sessions');
}

/** Fetch one session: its folded projection plus recent events. */
export async function fetchSession(sessionId: string, eventLimit = 200) {
  return request<{ projection: SessionProjection; events: SessionEventRecord[] }>(
    `/api/v1/sessions/${encodeURIComponent(sessionId)}?eventLimit=${eventLimit}`,
  );
}

/** Full-text search across session events. */
export async function searchSessions(query: string, limit = 20) {
  return request<{ query: string; results: SessionSearchHit[]; total: number }>(
    `/api/v1/sessions/search?q=${encodeURIComponent(query)}&limit=${limit}`,
  );
}

/** Append an event to a session log. */
export async function appendSessionEvent(
  sessionId: string,
  type: string,
  data: Record<string, unknown> = {},
) {
  return request<SessionEventRecord>(`/api/v1/sessions/${encodeURIComponent(sessionId)}/events`, {
    method: 'POST',
    body: JSON.stringify({ type, data }),
  });
}

/** Delete a session and its log. */
export async function deleteSession(sessionId: string) {
  return request<{ id: string; deleted: boolean }>(`/api/v1/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
  });
}

// =============================================================================
// Infrastructure / capability seams
// =============================================================================

export interface ServiceDescriptor {
  name: string;
  description: string;
  providers: string[];
  active?: string;
  instantiated: boolean;
}

export interface InfraStatus {
  cache: Record<string, number>;
  bus: { transport: string; connected: boolean; published: number; received: number; subscriptions: number; errors: number };
  eventBridge: Record<string, number>;
  redis: { backend: string; connected: boolean };
  scheduler: { jobs: number };
  agentSkills: { total: number };
  estop: { tripped: unknown[] };
  approval: { rules: number };
  sessions: SessionLogStats;
  tokens: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    turns: number;
    byCategory: Record<string, number>;
    budget?: number;
    remaining?: number;
    overBudget: boolean;
  };
}

/** Aggregate infrastructure health (cache, bus, seams, sessions, tokens). */
export async function fetchInfraStatus() {
  return request<InfraStatus>('/api/v1/infra/status');
}

/** Registered capability seams and their active providers. */
export async function fetchServices() {
  return request<{ services: ServiceDescriptor[] }>('/api/v1/infra/services');
}

export interface RuntimeDiagnostics {
  uptimeMs: number;
  memory: { rss: number; heapUsed: number; heapTotal: number; external: number };
  handles: Record<string, number>;
  queues: Record<string, number>;
  at: string;
}

/** In-process runtime diagnostics: memory, live gauges, queues. */
export async function fetchDiagnostics() {
  return request<RuntimeDiagnostics>('/api/v1/infra/diagnostics');
}

export interface CleanupResult {
  scanned: number;
  deleted: number;
  bytesFreed: number;
  kept: number;
  errors: string[];
  dryRun: boolean;
  roots: string[];
}

/** Run bounded disk GC over spill + session roots. */
export async function runCleanup(options: { dryRun?: boolean; maxBytes?: number; maxAgeMs?: number } = {}) {
  return request<CleanupResult>('/api/v1/infra/cleanup', {
    method: 'POST',
    body: JSON.stringify(options),
  });
}

/** Mounted extensions + the catalog this API can mount. */
export async function fetchExtensions() {
  return request<{ mounted: string[]; catalog: string[] }>('/api/v1/infra/extensions');
}

/** Mount an extension (approval-gated; fails closed without an approver). */
export async function mountExtension(id: string, scope?: string) {
  return request<{ mounted: string[] }>('/api/v1/infra/extensions/mount', {
    method: 'POST',
    body: JSON.stringify({ id, scope }),
  });
}

/** Unmount an extension by id. */
export async function unmountExtension(id: string) {
  return request<{ mounted: string[] }>('/api/v1/infra/extensions/unmount', {
    method: 'POST',
    body: JSON.stringify({ id }),
  });
}

export interface PluginStorageView {
  pluginId: string;
  keys: string[];
  usageBytes: number;
  quota: number;
  values: Record<string, unknown>;
}

/** Per-plugin durable key/value store. */
export async function fetchPluginStorage(pluginId: string) {
  return request<PluginStorageView>(`/api/v1/infra/plugins/${encodeURIComponent(pluginId)}/storage`);
}

export interface SessionCostRow {
  modelId: string;
  provider?: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  priced: boolean;
}

export interface SessionReplay {
  sessionId: string;
  turns: number;
  totalTokens: number;
  promptTokens: number;
  completionTokens: number;
  byCategory: Record<string, number>;
  costByModel: SessionCostRow[];
  totalCostUsd: number;
  unpricedModels: string[];
  entries: Array<{ turn: number; phase: string; tokens: number; category?: string; at: string }>;
}

/** Reconstruct + cost a session from its token ledger. */
export async function fetchSessionReplay(sessionId: string) {
  return request<SessionReplay>(`/api/v1/infra/replay/${encodeURIComponent(sessionId)}`);
}

export interface LedgerOverview {
  sessions: Array<{
    sessionId: string;
    turns: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    costUsd: number;
    unpricedModels: string[];
  }>;
  daily: Array<{ date: string; tokens: number; costUsd: number }>;
  hourly: Array<{ hour: string; tokens: number; costUsd: number }>;
  totals: { sessions: number; turns: number; tokens: number; costUsd: number };
}

/** Aggregate token + cost overview across all session ledgers. */
export async function fetchReplayOverview() {
  return request<LedgerOverview>('/api/v1/infra/replay');
}

// =============================================================================
// Cost governance
// =============================================================================

export interface CostDashboardSnapshot {
  timestamp: number;
  period: 'today' | 'week' | 'month';
  totalCost: number;
  costByAgent: Array<{ agentId: string; cost: number; pct: number }>;
  costByModel: Array<{ modelId: string; cost: number; pct: number }>;
  costByProvider: Array<{ provider: string; cost: number; pct: number }>;
  topSpenders: Array<{ agentId: string; cost: number; requests: number }>;
  budgetStatus: Array<{ ruleId: string; name: string; spent: number; budget: number; pct: number; action: string }>;
  projectedCost: number;
}

export interface ModelPricingEntry {
  modelId: string;
  provider: string;
  inputCostPerMTok: number;
  outputCostPerMTok: number;
  tier: string;
}

export interface CostDashboard {
  dashboard: CostDashboardSnapshot;
  today: { totalCost: number; totalRequests: number; agentCount: number; avgCostPerAgent: number };
  pricing: ModelPricingEntry[];
  budgetRules: Array<{ id: string; name: string; budget: number; period: string; action: string; enabled: boolean }>;
}

/** Real cost-governance snapshot (aggregated from recorded cost entries). */
export async function fetchCostDashboard() {
  return request<CostDashboard>('/api/v1/cost/dashboard');
}

// =============================================================================
// Workflows
// =============================================================================

export type WorkflowStepType = 'trigger' | 'action' | 'condition' | 'wait' | 'notification' | 'subflow';

export interface WorkflowStepDef {
  id: string;
  type: WorkflowStepType;
  label: string;
  description: string;
  config: Record<string, string | number | boolean>;
  x: number;
  y: number;
}

export interface WorkflowDefinitionDef {
  id: string;
  name: string;
  description: string;
  steps: WorkflowStepDef[];
  status: 'active' | 'idle' | 'paused';
  lastRun: string;
  trigger: string;
}

export interface WorkflowPlan {
  stages: string[][];
  criticalPath: string[];
  parallelizable: boolean;
  estimatedDurationMs: number;
}

export interface WorkflowValidation {
  valid: boolean;
  errors: string[];
  warnings: string[];
  plan: WorkflowPlan | null;
}

export type WorkflowRunStatus = 'running' | 'completed' | 'failed' | 'cancelled';
export type WorkflowNodeStatus = 'pending' | 'running' | 'completed' | 'failed' | 'skipped' | 'cancelled';

export interface WorkflowRunState {
  runId: string;
  workflowId: string;
  name: string;
  status: WorkflowRunStatus;
  nodeStates: Record<string, WorkflowNodeStatus>;
  nodeOutputs: Record<string, string>;
  error: string | null;
  startedAt: string;
  completedAt: string | null;
  currentStepId: string | null;
}

/** Durable workflow definitions + recent runs. */
export async function fetchWorkflows() {
  return request<{ workflows: WorkflowDefinitionDef[]; runs: WorkflowRunState[] }>('/api/v1/workflows');
}

/** Create or update a workflow definition (validated server-side). */
export async function saveWorkflow(definition: WorkflowDefinitionDef) {
  return request<{ definition: WorkflowDefinitionDef; validation: WorkflowValidation }>(`/api/v1/workflows/${encodeURIComponent(definition.id)}`, {
    method: 'PUT',
    body: JSON.stringify(definition),
  });
}

/** Delete a workflow definition. */
export async function deleteWorkflow(id: string) {
  return request<{ removed: boolean; id: string }>(`/api/v1/workflows/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** Validate a workflow and build its real execution plan. */
export async function validateWorkflow(definition: WorkflowDefinitionDef) {
  return request<WorkflowValidation>('/api/v1/workflows/validate', {
    method: 'POST',
    body: JSON.stringify(definition),
  });
}

/** Start a workflow run (background). Poll with fetchWorkflowRun. */
export async function runWorkflow(payload: { id?: string; definition?: WorkflowDefinitionDef }) {
  return request<{ runId: string; status: string; plan: WorkflowPlan | null }>('/api/v1/workflows/run', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/** One run's live state. */
export async function fetchWorkflowRun(runId: string) {
  return request<WorkflowRunState>(`/api/v1/workflows/runs/${encodeURIComponent(runId)}`);
}

/** Cancel a running workflow. */
export async function cancelWorkflowRun(runId: string) {
  return request<{ cancelled: boolean; runId: string }>(`/api/v1/workflows/runs/${encodeURIComponent(runId)}/cancel`, { method: 'POST' });
}

/** Export a workflow as its DAG definition. */
export async function exportWorkflow(id: string) {
  return request<{ definition: WorkflowDefinitionDef; dag: unknown }>(`/api/v1/workflows/${encodeURIComponent(id)}/export`);
}

export interface EstopState {
  action: string;
  scope: string;
  reason?: string;
  at: string;
}

/** Current emergency-stop scopes. */
export async function fetchEstop() {
  return request<{ tripped: EstopState[] }>('/api/v1/infra/estop');
}

/** Trip or reset the emergency stop. */
export async function setEstop(action: 'trip' | 'reset', scope = '*', reason?: string) {
  return request<{ action: string; scope: string; tripped: EstopState[] }>('/api/v1/infra/estop', {
    method: 'POST',
    body: JSON.stringify({ action, scope, reason }),
  });
}

// =============================================================================
// Scheduled jobs
// =============================================================================

export interface JobSchedule {
  type: 'interval' | 'cron';
  everyMs?: number;
  expression?: string;
}

export interface ScheduledJob {
  id: string;
  name: string;
  prompt: string;
  schedule: JobSchedule;
  model?: string;
  enabled: boolean;
  maxRuns?: number;
  runCount?: number;
  lastRunAt?: string;
  nextRunAt?: string;
}

export interface JobRun {
  id: string;
  jobId: string;
  status: string;
  output?: string;
  error?: string;
  startedAt: string;
  finishedAt?: string;
}

export async function fetchJobs() {
  return request<{ jobs: ScheduledJob[]; total: number }>('/api/v1/jobs');
}

export async function createJob(payload: { name: string; prompt: string; schedule: JobSchedule; model?: string; enabled?: boolean; maxRuns?: number }) {
  return request<ScheduledJob>('/api/v1/jobs', { method: 'POST', body: JSON.stringify(payload) });
}

export async function deleteJob(id: string) {
  return request<{ id: string; deleted: boolean }>(`/api/v1/jobs/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function runJob(id: string) {
  return request<JobRun>(`/api/v1/jobs/${encodeURIComponent(id)}/run`, { method: 'POST' });
}

export async function setJobEnabled(id: string, enabled: boolean) {
  return request<ScheduledJob>(`/api/v1/jobs/${encodeURIComponent(id)}/${enabled ? 'enable' : 'disable'}`, { method: 'POST' });
}

export async function fetchJobHistory(jobId?: string) {
  const qs = jobId ? `?jobId=${encodeURIComponent(jobId)}` : '';
  return request<{ history: JobRun[]; total: number }>(`/api/v1/jobs/history${qs}`);
}

// =============================================================================
// Agent skills (self-improving)
// =============================================================================

export interface AgentSkill {
  id: string;
  name: string;
  description: string;
  instructions: string;
  tools: string[];
  tags: string[];
  source?: string;
  usage?: { attempts: number; successes: number; failures: number };
  createdAt?: string;
}

export async function fetchAgentSkills(q?: string) {
  const qs = q ? `?q=${encodeURIComponent(q)}` : '';
  return request<{ skills: AgentSkill[]; total: number }>(`/api/v1/agent-skills${qs}`);
}

export async function createAgentSkill(payload: { name: string; description: string; instructions: string; tools?: string[]; tags?: string[] }) {
  return request<AgentSkill>('/api/v1/agent-skills', { method: 'POST', body: JSON.stringify(payload) });
}

export async function deleteAgentSkill(id: string) {
  return request<{ id: string; deleted: boolean }>(`/api/v1/agent-skills/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function recordSkillUsage(id: string, success: boolean) {
  return request<AgentSkill>(`/api/v1/agent-skills/${encodeURIComponent(id)}/usage`, {
    method: 'POST',
    body: JSON.stringify({ success }),
  });
}

export async function learnSkill(payload: { task: string; outcome: 'success' | 'failure'; summary?: string; toolsUsed?: string[] }) {
  return request<{ learned: boolean; skill: AgentSkill | null }>('/api/v1/agent-skills/learn', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
