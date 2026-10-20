/**
 * API Client — Typed programmatic client for the MIMO 2.6 framework
 *
 * Adapted from OpenSpace-main frontend/src/api/ patterns.
 * Provides a unified client for interacting with agents, tasks,
 * workflows, skills, memory, and MCP services.
 */

import {
  AgentDefinition,
  AgentState,
  AgentId,
  Result,
  success,
  failure,
  TaskDefinition,
  TaskResult,
  TaskId,
  SwarmConfig,
  SwarmMetrics,
} from '@optimus/core';
import { AgentRegistry } from './agent-registry.js';
import { TaskOrchestrator } from './task-orchestrator.js';
import { MemoryStore } from '@optimus/second-brain';
import { MCPServer } from '@optimus/mcp';
import { SkillRegistry, SkillExecutor } from '@optimus/skills-engine';

// =============================================================================
// Types
// =============================================================================

export interface ClientConfig {
  baseUrl?: string;
  timeout?: number;
  agentRegistry?: AgentRegistry;
  taskOrchestrator?: TaskOrchestrator;
  memoryStore?: MemoryStore;
  mcpServer?: MCPServer;
  skillRegistry?: SkillRegistry;
  skillExecutor?: SkillExecutor;
}

export interface FrameworkStatus {
  agents: { total: number; active: number; idle: number; busy: number };
  tasks: { created: number; completed: number; failed: number; queued: number };
  memory: { entries: number; tags: number; patterns: number };
  mcp: { running: boolean; tools: number; sessions: number };
  skills: { loaded: number };
  swarm: { name: string; topology: string; agents: number };
}

// =============================================================================
// API Client
// =============================================================================

export class ApiClient {
  private config: ClientConfig;

  constructor(config: ClientConfig = {}) {
    this.config = {
      baseUrl: '/api/v1',
      timeout: 15000,
      ...config,
    };
  }

  // ===========================================================================
  // Agent Operations
  // ===========================================================================

  getAgent(agentId: string): AgentState | undefined {
    return this.config.agentRegistry?.getAgent(agentId);
  }

  getAgentDefinition(agentId: string): AgentDefinition | undefined {
    return this.config.agentRegistry?.getDefinition(agentId);
  }

  listAgents(status?: string): AgentState[] {
    return this.config.agentRegistry?.listAgents(status as any) || [];
  }

  async registerAgent(definition: AgentDefinition): Promise<Result<AgentState>> {
    if (!this.config.agentRegistry) {
      return failure(new Error('AgentRegistry not configured'));
    }
    return this.config.agentRegistry.register(definition);
  }

  async unregisterAgent(agentId: string): Promise<Result<void>> {
    if (!this.config.agentRegistry) {
      return failure(new Error('AgentRegistry not configured'));
    }
    return this.config.agentRegistry.unregister(agentId);
  }

  findAgentsByCapability(capability: string): AgentDefinition[] {
    return this.config.agentRegistry?.findAgentsByCapability(capability) || [];
  }

  findAgentsByDomain(domain: string): AgentDefinition[] {
    return this.config.agentRegistry?.findAgentsByDomain(domain) || [];
  }

  getAgentMetrics(): Record<string, number> {
    const metrics = this.config.agentRegistry?.getMetrics();
    if (!metrics) return {};
    return {
      total: metrics.totalAgents,
      active: metrics.activeAgents,
      idle: metrics.idleAgents,
      busy: metrics.busyAgents,
      error: metrics.errorAgents,
    };
  }

  // ===========================================================================
  // Task Operations
  // ===========================================================================

  getTask(taskId: string): TaskDefinition | undefined {
    return this.config.taskOrchestrator?.getTask(taskId);
  }

  getTaskResult(taskId: string): TaskResult | undefined {
    return this.config.taskOrchestrator?.getTaskResult(taskId);
  }

  getTaskStatus(taskId: string): string | undefined {
    return this.config.taskOrchestrator?.getTaskStatus(taskId);
  }

  listTasks(status?: string): TaskDefinition[] {
    return this.config.taskOrchestrator?.listTasks(status as any) || [];
  }

  async createTask(task: Omit<TaskDefinition, 'id' | 'createdAt'>): Promise<Result<TaskDefinition>> {
    if (!this.config.taskOrchestrator) {
      return failure(new Error('TaskOrchestrator not configured'));
    }
    return this.config.taskOrchestrator.createTask(task);
  }

  async cancelTask(taskId: string): Promise<Result<void>> {
    if (!this.config.taskOrchestrator) {
      return failure(new Error('TaskOrchestrator not configured'));
    }
    return this.config.taskOrchestrator.cancelTask(taskId);
  }

  getTaskMetrics(): Record<string, number> {
    const metrics = this.config.taskOrchestrator?.getMetrics();
    if (!metrics) return {};
    return {
      created: metrics.totalCreated,
      completed: metrics.totalCompleted,
      failed: metrics.totalFailed,
      cancelled: metrics.totalCancelled,
      queued: metrics.queueDepth,
    };
  }

  // ===========================================================================
  // Memory Operations
  // ===========================================================================

  queryMemory(query: { type?: string; tags?: string[]; search?: string; limit?: number }): any[] {
    return this.config.memoryStore?.query(query) || [];
  }

  getMemoryStats(): Record<string, unknown> {
    const stats = this.config.memoryStore?.getStats();
    if (!stats) return {};
    return { ...stats };
  }

  // ===========================================================================
  // MCP Operations
  // ===========================================================================

  listMCPTools(): any[] {
    return this.config.mcpServer?.listTools() || [];
  }

  listMCPSessions(): any[] {
    return this.config.mcpServer?.listSessions() || [];
  }

  getMCPServerInfo(): Record<string, unknown> {
    if (!this.config.mcpServer) return {};
    const config = this.config.mcpServer.getConfig();
    return {
      name: config.name,
      version: config.version,
      transport: config.transport,
      running: this.config.mcpServer.isRunning(),
      tools: this.config.mcpServer.listTools().length,
      sessions: this.config.mcpServer.listSessions().length,
    };
  }

  // ===========================================================================
  // Skill Operations
  // ===========================================================================

  listSkills(): any[] {
    return this.config.skillRegistry?.listSkills() || [];
  }

  searchSkills(query: string): any[] {
    return this.config.skillRegistry?.search(query) || [];
  }

  // ===========================================================================
  // System Status
  // ===========================================================================

  getStatus(): FrameworkStatus {
    const agentMetrics = this.config.agentRegistry?.getMetrics();
    const taskMetrics = this.config.taskOrchestrator?.getMetrics();
    const memoryStats = this.config.memoryStore?.getStats();
    const mcpServer = this.config.mcpServer;

    return {
      agents: {
        total: agentMetrics?.totalAgents || 0,
        active: agentMetrics?.activeAgents || 0,
        idle: agentMetrics?.idleAgents || 0,
        busy: agentMetrics?.busyAgents || 0,
      },
      tasks: {
        created: taskMetrics?.totalCreated || 0,
        completed: taskMetrics?.totalCompleted || 0,
        failed: taskMetrics?.totalFailed || 0,
        queued: taskMetrics?.queueDepth || 0,
      },
      memory: {
        entries: memoryStats?.totalEntries || 0,
        tags: memoryStats?.totalTags || 0,
        patterns: this.config.memoryStore?.patternCount || 0,
      },
      mcp: {
        running: mcpServer?.isRunning() || false,
        tools: mcpServer?.listTools().length || 0,
        sessions: mcpServer?.listSessions().length || 0,
      },
      skills: {
        loaded: this.config.skillRegistry?.count || 0,
      },
      swarm: {
        name: 'mimo-2.6-swarm',
        topology: 'hierarchical-mesh',
        agents: agentMetrics?.totalAgents || 0,
      },
    };
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createApiClient(config?: ClientConfig): ApiClient {
  return new ApiClient(config);
}
