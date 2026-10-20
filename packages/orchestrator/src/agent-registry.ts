/**
 * Agent Registry — Adapted from ruflo-main/v3/coordination/agent-registry
 *
 * Manages agent registration, lifecycle, health monitoring, and capability queries.
 */

import {
  AgentId,
  AgentDefinition,
  AgentState,
  AgentStatus,
  AgentMetrics,
  AgentCapability,
  globalEventBus,
  EventBus,
  success,
  failure,
  Result,
  AgentError,
} from '@optimus/core';

export interface IAgentRegistry {
  register(definition: AgentDefinition): Promise<Result<AgentState>>;
  unregister(agentId: AgentId): Promise<Result<void>>;
  getAgent(agentId: AgentId): AgentState | undefined;
  getDefinition(agentId: AgentId): AgentDefinition | undefined;
  listAgents(status?: AgentStatus): AgentState[];
  updateStatus(agentId: AgentId, status: AgentStatus): Promise<void>;
  recordHeartbeat(agentId: AgentId): void;
  findAgentsByCapability(capability: string): AgentDefinition[];
  findAgentsByDomain(domain: string): AgentDefinition[];
  getHealthStatus(): Map<AgentId, boolean>;
  getMetrics(): AgentRegistryMetrics;
}

export interface AgentRegistryMetrics {
  totalAgents: number;
  activeAgents: number;
  idleAgents: number;
  busyAgents: number;
  errorAgents: number;
  averageUptime: number;
}

export class AgentRegistry implements IAgentRegistry {
  private agents: Map<AgentId, AgentState> = new Map();
  private definitions: Map<AgentId, AgentDefinition> = new Map();
  private heartbeats: Map<AgentId, number> = new Map();
  private startTimes: Map<AgentId, number> = new Map();
  private healthCheckInterval: number;

  constructor(healthCheckInterval = 5000) {
    this.healthCheckInterval = healthCheckInterval;
  }

  async register(definition: AgentDefinition): Promise<Result<AgentState>> {
    if (this.agents.has(definition.id)) {
      return failure(new AgentError(`Agent ${definition.id} already registered`, definition.id));
    }

    const state: AgentState = {
      id: definition.id,
      status: 'idle',
      currentTask: undefined,
      metrics: {
        tasksCompleted: 0,
        tasksFailed: 0,
        totalExecutionTime: 0,
        averageLatency: 0,
      },
      lastHeartbeat: new Date().toISOString(),
      startedAt: new Date().toISOString(),
    };

    this.agents.set(definition.id, state);
    this.definitions.set(definition.id, definition);
    this.heartbeats.set(definition.id, Date.now());
    this.startTimes.set(definition.id, Date.now());

    await globalEventBus.emit(
      EventBus.createEvent('agent:spawned', 'agent-registry', {
        agentId: definition.id,
        role: definition.role,
        domain: definition.domain,
      })
    );

    return success(state);
  }

  async unregister(agentId: AgentId): Promise<Result<void>> {
    if (!this.agents.has(agentId)) {
      return failure(new AgentError(`Agent ${agentId} not found`, agentId));
    }

    this.agents.delete(agentId);
    this.definitions.delete(agentId);
    this.heartbeats.delete(agentId);
    this.startTimes.delete(agentId);

    return success(undefined);
  }

  getAgent(agentId: AgentId): AgentState | undefined {
    return this.agents.get(agentId);
  }

  getDefinition(agentId: AgentId): AgentDefinition | undefined {
    return this.definitions.get(agentId);
  }

  listAgents(status?: AgentStatus): AgentState[] {
    const states = Array.from(this.agents.values());
    if (status) {
      return states.filter((a) => a.status === status);
    }
    return states;
  }

  async updateStatus(agentId: AgentId, status: AgentStatus): Promise<void> {
    const agent = this.agents.get(agentId);
    if (!agent) return;

    const previousStatus = agent.status;
    agent.status = status;
    agent.lastHeartbeat = new Date().toISOString();

    await globalEventBus.emit(
      EventBus.createEvent('agent:status-changed', 'agent-registry', {
        agentId,
        previousStatus,
        newStatus: status,
      })
    );
  }

  recordHeartbeat(agentId: AgentId): void {
    this.heartbeats.set(agentId, Date.now());
    const agent = this.agents.get(agentId);
    if (agent) {
      agent.lastHeartbeat = new Date().toISOString();
    }
  }

  findAgentsByCapability(capability: string): AgentDefinition[] {
    return Array.from(this.definitions.values()).filter((d) =>
      d.capabilities.some((c) => c.name === capability)
    );
  }

  findAgentsByDomain(domain: string): AgentDefinition[] {
    return Array.from(this.definitions.values()).filter((d) => d.domain === domain);
  }

  getHealthStatus(): Map<AgentId, boolean> {
    const now = Date.now();
    const status = new Map<AgentId, boolean>();

    for (const [id, lastHeartbeat] of this.heartbeats) {
      const isHealthy = now - lastHeartbeat < this.healthCheckInterval * 3;
      status.set(id, isHealthy);
    }

    return status;
  }

  getMetrics(): AgentRegistryMetrics {
    const states = Array.from(this.agents.values());
    const now = Date.now();

    return {
      totalAgents: states.length,
      activeAgents: states.filter((a) => a.status !== 'offline').length,
      idleAgents: states.filter((a) => a.status === 'idle').length,
      busyAgents: states.filter((a) => a.status === 'busy').length,
      errorAgents: states.filter((a) => a.status === 'error').length,
      averageUptime: states.reduce((acc, a) => {
        const start = this.startTimes.get(a.id) ?? now;
        return acc + (now - start);
      }, 0) / (states.length || 1),
    };
  }

  /**
   * Check for stale agents and mark them offline
   */
  async pruneStaleAgents(): Promise<AgentId[]> {
    const healthStatus = this.getHealthStatus();
    const stale: AgentId[] = [];

    for (const [id, isHealthy] of healthStatus) {
      if (!isHealthy) {
        stale.push(id);
        await this.updateStatus(id, 'offline');
      }
    }

    return stale;
  }

  /**
   * Update agent metrics after a task completes
   */
  updateAgentMetrics(agentId: AgentId, executionTime: number, success: boolean): void {
    const agent = this.agents.get(agentId);
    if (!agent) return;

    if (success) {
      agent.metrics.tasksCompleted++;
    } else {
      agent.metrics.tasksFailed++;
    }

    agent.metrics.totalExecutionTime += executionTime;
    agent.metrics.averageLatency = agent.metrics.totalExecutionTime / agent.metrics.tasksCompleted || 0;
  }
}

export function createAgentRegistry(healthCheckInterval?: number): AgentRegistry {
  return new AgentRegistry(healthCheckInterval);
}
