/**
 * Resource Allocator — Dynamic agent compute/memory/token resource management
 *
 * Adapted from ruflo-main agent-resource-allocator and agent-load-balancer patterns.
 * Enables dynamic allocation of compute, memory, token budgets, and concurrency
 * limits across agents based on priority, load, and availability.
 */

import { AgentId, Result, success, failure, EventBus, globalEventBus } from '@optimus/core';

// =============================================================================
// Types
// =============================================================================

export type ResourceType = 'compute' | 'memory' | 'tokens' | 'concurrency' | 'storage';
export type AllocationStrategy = 'fair-share' | 'priority-weighted' | 'demand-driven' | 'reserved';
export type ResourceUnit = 'cores' | 'mb' | 'tokens' | 'slots' | 'gb';

export interface ResourcePool {
  type: ResourceType;
  unit: ResourceUnit;
  total: number;
  allocated: number;
  reserved: number;
  available: number;
}

export interface ResourceAllocation {
  id: string;
  agentId: AgentId;
  type: ResourceType;
  amount: number;
  unit: ResourceUnit;
  priority: number;
  expiresAt: string | null;
  grantedAt: string;
  tags: string[];
  metadata: Record<string, unknown>;
}

export interface ResourceRequest {
  agentId: AgentId;
  type: ResourceType;
  amount: number;
  priority?: number;
  duration?: number;  // ms, null for indefinite
  tags?: string[];
  metadata?: Record<string, unknown>;
}

export interface AllocatorConfig {
  pools: ResourcePool[];
  strategy: AllocationStrategy;
  maxAllocationsPerAgent: number;
  defaultPriority: number;
  enableAutoScaling: boolean;
}

// =============================================================================
// Default Pools
// =============================================================================

const DEFAULT_POOLS: ResourcePool[] = [
  { type: 'compute', unit: 'cores', total: 8, allocated: 0, reserved: 0, available: 8 },
  { type: 'memory', unit: 'mb', total: 4096, allocated: 0, reserved: 0, available: 4096 },
  { type: 'tokens', unit: 'tokens', total: 1000000, allocated: 0, reserved: 0, available: 1000000 },
  { type: 'concurrency', unit: 'slots', total: 10, allocated: 0, reserved: 0, available: 10 },
  { type: 'storage', unit: 'gb', total: 10, allocated: 0, reserved: 0, available: 10 },
];

// =============================================================================
// Resource Allocator
// =============================================================================

export class ResourceAllocator {
  private pools: Map<ResourceType, ResourcePool> = new Map();
  private allocations: Map<string, ResourceAllocation> = new Map();
  private agentUsage: Map<AgentId, number> = new Map();
  private allocationCounter = 0;
  private config: AllocatorConfig;

  constructor(config?: Partial<AllocatorConfig>) {
    this.config = {
      pools: DEFAULT_POOLS,
      strategy: 'fair-share',
      maxAllocationsPerAgent: 50,
      defaultPriority: 5,
      enableAutoScaling: false,
      ...config,
    };

    // Initialize pools
    for (const pool of this.config.pools) {
      this.pools.set(pool.type, { ...pool });
    }
  }

  /**
   * Request a resource allocation
   */
  async allocate(request: ResourceRequest): Promise<Result<ResourceAllocation>> {
    const pool = this.pools.get(request.type);
    if (!pool) return failure(new Error(`Unknown resource type: ${request.type}`));

    // Check agent allocation limit
    const agentAllocCount = Array.from(this.allocations.values())
      .filter((a) => a.agentId === request.agentId).length;
    if (agentAllocCount >= this.config.maxAllocationsPerAgent) {
      return failure(new Error(
        `Agent ${request.agentId} already has ${agentAllocCount} allocations (max: ${this.config.maxAllocationsPerAgent})`
      ));
    }

    const amount = this.calculateFairShare(request, pool);
    if (amount <= 0) {
      return failure(new Error(`Insufficient ${request.type} resources available`));
    }

    const id = `alloc-${++this.allocationCounter}-${Date.now().toString(36)}`;
    const allocation: ResourceAllocation = {
      id,
      agentId: request.agentId,
      type: request.type,
      amount,
      unit: pool.unit,
      priority: request.priority || this.config.defaultPriority,
      expiresAt: request.duration ? new Date(Date.now() + request.duration).toISOString() : null,
      grantedAt: new Date().toISOString(),
      tags: request.tags || [],
      metadata: request.metadata || {},
    };

    // Update pool
    pool.allocated += amount;
    pool.available = pool.total - pool.allocated - pool.reserved;

    // Track agent usage
    this.agentUsage.set(request.agentId, (this.agentUsage.get(request.agentId) || 0) + amount);

    this.allocations.set(id, allocation);

    globalEventBus.emit(
      EventBus.createEvent('system:info', 'resource-allocator', {
        allocationId: id,
        agentId: request.agentId,
        type: request.type,
        amount,
        poolAvailable: pool.available,
      })
    );

    return success(allocation);
  }

  /**
   * Release a resource allocation
   */
  release(allocationId: string): Result<void> {
    const allocation = this.allocations.get(allocationId);
    if (!allocation) return failure(new Error(`Allocation not found: ${allocationId}`));

    const pool = this.pools.get(allocation.type);
    if (pool) {
      pool.allocated -= allocation.amount;
      pool.available = pool.total - pool.allocated - pool.reserved;
    }

    // Update agent usage
    const currentUsage = this.agentUsage.get(allocation.agentId) || 0;
    const newUsage = Math.max(0, currentUsage - allocation.amount);
    if (newUsage === 0) {
      this.agentUsage.delete(allocation.agentId);
    } else {
      this.agentUsage.set(allocation.agentId, newUsage);
    }

    this.allocations.delete(allocationId);

    globalEventBus.emit(
      EventBus.createEvent('system:info', 'resource-allocator', {
        action: 'released',
        allocationId,
        agentId: allocation.agentId,
        type: allocation.type,
        amount: allocation.amount,
      })
    );

    return success(undefined);
  }

  /**
   * Release all allocations for an agent
   */
  releaseAll(agentId: AgentId): number {
    const toRelease = Array.from(this.allocations.values())
      .filter((a) => a.agentId === agentId);

    for (const alloc of toRelease) {
      this.release(alloc.id);
    }

    return toRelease.length;
  }

  /**
   * Get current usage for an agent
   */
  getAgentUsage(agentId: AgentId): {
    allocations: ResourceAllocation[];
    totalCompute: number;
    totalMemory: number;
    totalTokens: number;
  } {
    const agentAllocs = Array.from(this.allocations.values())
      .filter((a) => a.agentId === agentId);

    const totalCompute = agentAllocs
      .filter((a) => a.type === 'compute')
      .reduce((sum, a) => sum + a.amount, 0);

    const totalMemory = agentAllocs
      .filter((a) => a.type === 'memory')
      .reduce((sum, a) => sum + a.amount, 0);

    const totalTokens = agentAllocs
      .filter((a) => a.type === 'tokens')
      .reduce((sum, a) => sum + a.amount, 0);

    return { allocations: agentAllocs, totalCompute, totalMemory, totalTokens };
  }

  /**
   * Get pool status for all resource types
   */
  getPoolStatus(): ResourcePool[] {
    return Array.from(this.pools.values());
  }

  /**
   * Get all active allocations
   */
  getAllocations(): ResourceAllocation[] {
    return Array.from(this.allocations.values());
  }

  /**
   * Get allocation by ID
   */
  getAllocation(id: string): ResourceAllocation | undefined {
    return this.allocations.get(id);
  }

  /**
   * Calculate available resources based on strategy
   */
  private calculateFairShare(request: ResourceRequest, pool: ResourcePool): number {
    if (pool.available <= 0) return 0;

    switch (this.config.strategy) {
      case 'reserved':
        return Math.min(request.amount, pool.available);

      case 'priority-weighted': {
        const priority = request.priority || this.config.defaultPriority;
        const maxPriority = 10;
        const weight = priority / maxPriority;
        const share = Math.min(
          request.amount,
          Math.floor(pool.available * weight)
        );
        return Math.max(0, share);
      }

      case 'demand-driven': {
        // Allocate based on current demand vs. total capacity
        const demand = Array.from(this.agentUsage.values()).reduce((s, u) => s + u, 0);
        const totalUsed = pool.allocated;
        const demandRatio = demand > 0 ? totalUsed / (totalUsed + request.amount) : 0.5;
        const share = Math.min(
          request.amount,
          Math.floor(pool.available * (1 - demandRatio))
        );
        return Math.max(0, share);
      }

      case 'fair-share':
      default: {
        // Equal distribution among active agents
        const activeAgents = this.agentUsage.size || 1;
        const fairShare = Math.floor(pool.available / activeAgents);
        return Math.min(request.amount, Math.max(0, fairShare));
      }
    }
  }

  /**
   * Reclaim expired allocations
   */
  reclaimExpired(): number {
    const now = Date.now();
    const toReclaim: string[] = [];

    for (const [id, alloc] of this.allocations) {
      if (alloc.expiresAt && new Date(alloc.expiresAt).getTime() <= now) {
        toReclaim.push(id);
      }
    }

    for (const id of toReclaim) {
      this.release(id);
    }

    if (toReclaim.length > 0) {
      globalEventBus.emit(
        EventBus.createEvent('system:info', 'resource-allocator', {
          action: 'reclaimed-expired',
          count: toReclaim.length,
        })
      );
    }

    return toReclaim.length;
  }

  /**
   * Reserve resources for a priority agent
   */
  async reserve(agentId: AgentId, type: ResourceType, amount: number, duration?: number): Promise<Result<ResourceAllocation>> {
    const pool = this.pools.get(type);
    if (!pool) return failure(new Error(`Unknown resource type: ${type}`));

    if (pool.available < amount) {
      return failure(new Error(`Cannot reserve ${amount} ${type}: only ${pool.available} available`));
    }

    pool.reserved += amount;
    pool.available = pool.total - pool.allocated - pool.reserved;

    const allocation = await this.allocate({
      agentId,
      type,
      amount,
      priority: 10, // max priority for reservations
      duration,
      tags: ['reserved'],
      metadata: { reserved: true },
    });

    // Remove from reserved since it's now allocated
    pool.reserved = Math.max(0, pool.reserved - amount);
    pool.available = pool.total - pool.allocated - pool.reserved;

    return allocation;
  }

  /**
   * Get system resource health
   */
  getHealth(): {
    healthy: boolean;
    totalPools: number;
    poolsAtRisk: ResourceType[];
    utilizationPercent: number;
  } {
    const poolsAtRisk: ResourceType[] = [];
    let totalUtilization = 0;
    let poolCount = 0;

    for (const [type, pool] of this.pools) {
      poolCount++;
      const utilization = pool.total > 0
        ? ((pool.allocated + pool.reserved) / pool.total) * 100
        : 0;
      totalUtilization += utilization;

      if (utilization > 85) {
        poolsAtRisk.push(type);
      }
    }

    return {
      healthy: poolsAtRisk.length === 0,
      totalPools: poolCount,
      poolsAtRisk,
      utilizationPercent: poolCount > 0 ? totalUtilization / poolCount : 0,
    };
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createResourceAllocator(config?: Partial<AllocatorConfig>): ResourceAllocator {
  return new ResourceAllocator(config);
}
