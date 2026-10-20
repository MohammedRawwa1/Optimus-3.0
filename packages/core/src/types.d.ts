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
export type EventType = 'agent:spawned' | 'agent:status-changed' | 'agent:task-assigned' | 'agent:task-completed' | 'agent:task-failed' | 'agent:error' | 'task:created' | 'task:queued' | 'task:assigned' | 'task:started' | 'task:completed' | 'task:failed' | 'task:cancelled' | 'task:blocked' | 'swarm:initialized' | 'swarm:phase-changed' | 'swarm:milestone-reached' | 'swarm:error' | 'skill:loaded' | 'skill:executed' | 'skill:error' | 'workflow:started' | 'workflow:node-completed' | 'workflow:completed' | 'workflow:failed' | 'brain:memory-stored' | 'brain:memory-retrieved' | 'brain:pattern-detected' | 'system:info' | 'system:error' | 'system:warn';
export interface MimoEvent {
    id: string;
    type: EventType;
    timestamp: string;
    source: string;
    data: Record<string, unknown>;
    correlationId?: string;
    severity?: 'info' | 'warn' | 'error' | 'debug';
}
export declare class MimoError extends Error {
    code: string;
    details?: Record<string, unknown> | undefined;
    constructor(message: string, code: string, details?: Record<string, unknown> | undefined);
}
export declare class AgentError extends MimoError {
    agentId: AgentId;
    constructor(message: string, agentId: AgentId, details?: Record<string, unknown>);
}
export declare class TaskError extends MimoError {
    taskId: TaskId;
    constructor(message: string, taskId: TaskId, details?: Record<string, unknown>);
}
export declare class SkillError extends MimoError {
    skillName: string;
    constructor(message: string, skillName: string, details?: Record<string, unknown>);
}
export declare class ProviderError extends MimoError {
    providerId: string;
    constructor(message: string, providerId: string, details?: Record<string, unknown>);
}
export declare class AuthenticationError extends ProviderError {
    constructor(providerId: string, message?: string);
}
export declare class RateLimitError extends ProviderError {
    constructor(providerId: string, message?: string);
}
export declare class ModelNotFoundError extends ProviderError {
    constructor(providerId: string, modelId: string);
}
export type DeepPartial<T> = T extends object ? {
    [P in keyof T]?: DeepPartial<T[P]>;
} : T;
export type AsyncCallback<T = void> = (result: T) => void | Promise<void>;
export type Result<T, E = Error> = {
    success: true;
    value: T;
} | {
    success: false;
    error: E;
};
export declare function success<T>(value: T): Result<T>;
export declare function failure<E = Error>(error: E): Result<never, E>;
export declare const OPTIMUS_VERSION: {
    major: number;
    minor: number;
    patch: number;
    prerelease: string;
    full: string;
    buildDate: string;
};
export declare const OPTIMUS_INFO: {
    name: string;
    version: string;
    description: string;
    components: string[];
};
//# sourceMappingURL=types.d.ts.map