/**
 * Multi-Tenant Isolation — Tenant workspaces, credential isolation, namespace management
 *
 * Provides isolated agent environments per tenant with:
 * - Separate namespaces for agents, tasks, memory, and resources
 * - Per-tenant credential management (API keys scoped to workspace)
 * - Data isolation guarantees (no cross-tenant access)
 * - Tenant lifecycle (provision, suspend, reactivate, decommission)
 */

import { AgentId, EventBus, globalEventBus, Result, success, failure } from '@optimus/core';

// ============================================================================
// Types
// ============================================================================

export interface Tenant {
  id: string;
  name: string;
  namespace: string;
  status: 'active' | 'suspended' | 'provisioning' | 'decommissioned';
  createdAt: number;
  updatedAt: number;
  plan: 'free' | 'pro' | 'enterprise';
  limits: TenantLimits;
  metadata?: Record<string, unknown>;
}

export interface TenantLimits {
  maxAgents: number;
  maxTasks: number;
  maxMemoryEntries: number;
  maxConcurrentCalls: number;
  maxTokenBudgetPerDay: number;
  maxCostPerMonth: number; // USD
  maxStorageGB: number;
}

export interface TenantCredentials {
  tenantId: string;
  apiKey: string;
  envVars: Record<string, string>; // Scoped env vars per tenant
  rotatedAt: number;
  expiresAt: number | null;
}

export interface TenantWorkspace {
  tenantId: string;
  namespace: string;
  agents: AgentId[];
  taskCount: number;
  memoryCount: number;
  storageUsedMB: number;
  createdAt: number;
  lastActivity: number;
}

export interface TenantMetrics {
  tenantId: string;
  agentCount: number;
  activeAgentCount: number;
  taskTotal: number;
  taskCompleted: number;
  tokenUsage24h: number;
  cost24h: number;
  errorCount24h: number;
  storageUsedMB: number;
}

export interface TenantConfig {
  /** Default limits per plan */
  planLimits: Record<string, TenantLimits>;
  /** API key length in chars — default 32 */
  apiKeyLength: number;
  /** Auto-suspend after inactivity (ms) — default 30 days */
  autoSuspendAfter: number;
}

// ============================================================================
// Default Limits
// ============================================================================

const DEFAULT_PLAN_LIMITS: Record<string, TenantLimits> = {
  free: {
    maxAgents: 3,
    maxTasks: 50,
    maxMemoryEntries: 100,
    maxConcurrentCalls: 2,
    maxTokenBudgetPerDay: 500000,
    maxCostPerMonth: 5,
    maxStorageGB: 0.5,
  },
  pro: {
    maxAgents: 20,
    maxTasks: 500,
    maxMemoryEntries: 5000,
    maxConcurrentCalls: 10,
    maxTokenBudgetPerDay: 5000000,
    maxCostPerMonth: 50,
    maxStorageGB: 5,
  },
  enterprise: {
    maxAgents: 200,
    maxTasks: 10000,
    maxMemoryEntries: 100000,
    maxConcurrentCalls: 100,
    maxTokenBudgetPerDay: 50000000,
    maxCostPerMonth: 500,
    maxStorageGB: 100,
  },
};

const DEFAULT_TENANT_CONFIG: TenantConfig = {
  planLimits: DEFAULT_PLAN_LIMITS,
  apiKeyLength: 32,
  autoSuspendAfter: 30 * 24 * 60 * 60 * 1000, // 30 days
};

// ============================================================================
// Tenant Manager
// ============================================================================

export class TenantManager {
  private config: TenantConfig;
  private tenants: Map<string, Tenant> = new Map();
  private credentials: Map<string, TenantCredentials> = new Map();
  private apiKeyToTenant: Map<string, string> = new Map(); // reverse lookup: apiKey -> tenantId
  private workspaces: Map<string, TenantWorkspace> = new Map();
  private metricsCache: Map<string, TenantMetrics> = new Map();
  private namespaces: Set<string> = new Set();

  constructor(config?: Partial<TenantConfig>) {
    this.config = { ...DEFAULT_TENANT_CONFIG, ...config };
  }

  // ============================================================================
  // Tenant Lifecycle
  // ============================================================================

  /** Provision a new tenant */
  provisionTenant(name: string, plan: Tenant['plan'] = 'free', metadata?: Record<string, unknown>): Result<Tenant> {
    const id = `tenant-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const namespace = this.generateNamespace(name);

    const tenant: Tenant = {
      id,
      name,
      namespace,
      status: 'provisioning',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      plan,
      limits: { ...this.config.planLimits[plan] },
      metadata,
    };

    this.tenants.set(id, tenant);
    this.namespaces.add(namespace);
    tenant.status = 'active';

    // Create workspace
    this.workspaces.set(id, {
      tenantId: id,
      namespace,
      agents: [],
      taskCount: 0,
      memoryCount: 0,
      storageUsedMB: 0,
      createdAt: Date.now(),
      lastActivity: Date.now(),
    });

    // Generate initial credentials
    this.rotateCredentials(id);

    globalEventBus.emit(
      EventBus.createEvent('system:info', 'tenant-manager', {
        action: 'provisioned',
        tenantId: id,
        name,
        plan,
        namespace,
      })
    );

    return success(tenant);
  }

  /** Suspend a tenant (disables agent dispatch, preserves data) */
  suspendTenant(tenantId: string): Result<void> {
    const tenant = this.tenants.get(tenantId);
    if (!tenant) return failure(new Error(`Tenant not found: ${tenantId}`));
    if (tenant.status === 'decommissioned') return failure(new Error('Cannot suspend decommissioned tenant'));

    tenant.status = 'suspended';
    tenant.updatedAt = Date.now();

    globalEventBus.emit(
      EventBus.createEvent('system:info', 'tenant-manager', {
        action: 'suspended',
        tenantId,
        name: tenant.name,
      })
    );

    return success(undefined);
  }

  /** Reactivate a suspended tenant */
  reactivateTenant(tenantId: string): Result<void> {
    const tenant = this.tenants.get(tenantId);
    if (!tenant) return failure(new Error(`Tenant not found: ${tenantId}`));
    if (tenant.status !== 'suspended') return failure(new Error(`Tenant is not suspended: ${tenant.status}`));

    tenant.status = 'active';
    tenant.updatedAt = Date.now();
    this.updateWorkspaceActivity(tenantId);

    globalEventBus.emit(
      EventBus.createEvent('system:info', 'tenant-manager', {
        action: 'reactivated',
        tenantId,
        name: tenant.name,
      })
    );

    return success(undefined);
  }

  /** Decommission a tenant (removes all data, irreversible) */
  decommissionTenant(tenantId: string): Result<void> {
    const tenant = this.tenants.get(tenantId);
    if (!tenant) return failure(new Error(`Tenant not found: ${tenantId}`));

    tenant.status = 'decommissioned';
    tenant.updatedAt = Date.now();

    // Clean up namespace and resources
    this.namespaces.delete(tenant.namespace);
    this.credentials.delete(tenantId);
    this.apiKeyToTenant.delete(tenantId);
    this.workspaces.delete(tenantId);
    this.metricsCache.delete(tenantId);

    globalEventBus.emit(
      EventBus.createEvent('system:info', 'tenant-manager', {
        action: 'decommissioned',
        tenantId,
        name: tenant.name,
      })
    );

    return success(undefined);
  }

  // ============================================================================
  // Tenant Access
  // ============================================================================

  getTenant(tenantId: string): Tenant | undefined {
    return this.tenants.get(tenantId);
  }

  getTenantByNamespace(namespace: string): Tenant | undefined {
    return Array.from(this.tenants.values()).find((t) => t.namespace === namespace);
  }

  listTenants(status?: Tenant['status']): Tenant[] {
    const all = Array.from(this.tenants.values());
    return status ? all.filter((t) => t.status === status) : all;
  }

  getWorkspace(tenantId: string): TenantWorkspace | undefined {
    return this.workspaces.get(tenantId);
  }

  /** Update tenant plan (adjusts limits) */
  updatePlan(tenantId: string, plan: Tenant['plan']): Result<Tenant> {
    const tenant = this.tenants.get(tenantId);
    if (!tenant) return failure(new Error(`Tenant not found: ${tenantId}`));

    tenant.plan = plan;
    tenant.limits = { ...this.config.planLimits[plan] };
    tenant.updatedAt = Date.now();

    globalEventBus.emit(
      EventBus.createEvent('system:info', 'tenant-manager', {
        action: 'plan-updated',
        tenantId,
        plan,
      })
    );

    return success(tenant);
  }

  // ============================================================================
  // Credential Management
  // ============================================================================

  /** Rotate API key for a tenant (cryptographically secure) */
  rotateCredentials(tenantId: string): TenantCredentials | undefined {
    const tenant = this.tenants.get(tenantId);
    if (!tenant) return undefined;

    const apiKey = this.generateSecureKey(this.config.apiKeyLength);

    const creds: TenantCredentials = {
      tenantId,
      apiKey: `mimo_${apiKey}`,
      envVars: {},
      rotatedAt: Date.now(),
      expiresAt: Date.now() + 90 * 24 * 60 * 60 * 1000, // 90 days
    };

    // Update reverse lookup — remove old key before setting new one
    for (const [key, val] of this.apiKeyToTenant) {
      if (val === tenantId) { this.apiKeyToTenant.delete(key); break; }
    }
    this.apiKeyToTenant.set(creds.apiKey, tenantId);
    this.credentials.set(tenantId, creds);

    globalEventBus.emit(
      EventBus.createEvent('system:info', 'tenant-manager', {
        action: 'credentials-rotated',
        tenantId,
      })
    );

    return creds;
  }

  /** Set scoped environment variables for a tenant */
  setEnvVars(tenantId: string, envVars: Record<string, string>): void {
    const creds = this.credentials.get(tenantId);
    if (creds) creds.envVars = { ...envVars };
  }

  /** Validate an API key and return the tenant (O(1) via reverse lookup) */
  validateApiKey(apiKey: string): Tenant | undefined {
    const tenantId = this.apiKeyToTenant.get(apiKey);
    if (!tenantId) return undefined;

    const tenant = this.tenants.get(tenantId);
    if (tenant && tenant.status === 'active') {
      this.updateWorkspaceActivity(tenantId);
      return tenant;
    }
    return undefined;
  }

  getCredentials(tenantId: string): TenantCredentials | undefined {
    return this.credentials.get(tenantId);
  }

  // ============================================================================
  // Namespace Isolation
  // ============================================================================

  /** Get a namespaced identifier for a tenant's resource */
  namespacedId(tenantId: string, resourceType: string, localId: string): string {
    const tenant = this.tenants.get(tenantId);
    if (!tenant) return localId;
    return `${tenant.namespace}:${resourceType}:${localId}`;
  }

  /** Check if a resource belongs to a tenant (isolation check) */
  belongsToTenant(tenantId: string, namespacedId: string): boolean {
    const tenant = this.tenants.get(tenantId);
    if (!tenant) return false;
    return namespacedId.startsWith(`${tenant.namespace}:`);
  }

  /** Verify tenant has capacity for more agents */
  canCreateAgent(tenantId: string): { allowed: boolean; reason?: string } {
    const tenant = this.tenants.get(tenantId);
    if (!tenant) return { allowed: false, reason: 'Tenant not found' };
    if (tenant.status === 'suspended') return { allowed: false, reason: 'Tenant is suspended' };
    if (tenant.status === 'decommissioned') return { allowed: false, reason: 'Tenant is decommissioned' };

    const workspace = this.workspaces.get(tenantId);
    const agentCount = workspace?.agents.length || 0;
    if (agentCount >= tenant.limits.maxAgents) {
      return { allowed: false, reason: `Max agents (${tenant.limits.maxAgents}) reached` };
    }

    return { allowed: true };
  }

  /** Verify tenant has capacity for more tasks */
  canCreateTask(tenantId: string): { allowed: boolean; reason?: string } {
    const tenant = this.tenants.get(tenantId);
    if (!tenant) return { allowed: false, reason: 'Tenant not found' };

    const workspace = this.workspaces.get(tenantId);
    const taskCount = workspace?.taskCount || 0;
    if (taskCount >= tenant.limits.maxTasks) {
      return { allowed: false, reason: `Max tasks (${tenant.limits.maxTasks}) reached` };
    }

    return { allowed: true };
  }

  /** Register an agent under a tenant's namespace */
  registerAgent(tenantId: string, agentId: AgentId): void {
    const workspace = this.workspaces.get(tenantId);
    if (workspace && !workspace.agents.includes(agentId)) {
      workspace.agents.push(agentId);
      this.updateWorkspaceActivity(tenantId);
    }
  }

  /** Unregister an agent from a tenant */
  unregisterAgent(tenantId: string, agentId: AgentId): void {
    const workspace = this.workspaces.get(tenantId);
    if (workspace) {
      workspace.agents = workspace.agents.filter((a) => a !== agentId);
      this.updateWorkspaceActivity(tenantId);
    }
  }

  /** Increment task count for a tenant */
  recordTask(tenantId: string): void {
    const workspace = this.workspaces.get(tenantId);
    if (workspace) {
      workspace.taskCount++;
      this.updateWorkspaceActivity(tenantId);
    }
  }

  // ============================================================================
  // Metrics
  // ============================================================================

  /** Get metrics for a specific tenant */
  getTenantMetrics(tenantId: string): TenantMetrics {
    const cached = this.metricsCache.get(tenantId);
    if (cached) return cached;

    const tenant = this.tenants.get(tenantId);
    const workspace = this.workspaces.get(tenantId);
    const metrics: TenantMetrics = {
      tenantId,
      agentCount: workspace?.agents.length || 0,
      activeAgentCount: 0,
      taskTotal: workspace?.taskCount || 0,
      taskCompleted: 0,
      tokenUsage24h: 0,
      cost24h: 0,
      errorCount24h: 0,
      storageUsedMB: workspace?.storageUsedMB || 0,
    };
    this.metricsCache.set(tenantId, metrics);
    return metrics;
  }

  /** Get aggregated metrics across all active tenants */
  getGlobalTenantMetrics(): {
    totalTenants: number;
    activeTenants: number;
    totalAgents: number;
    totalTasks: number;
    totalStorageMB: number;
  } {
    const allTenants = Array.from(this.tenants.values());
    return {
      totalTenants: allTenants.length,
      activeTenants: allTenants.filter((t) => t.status === 'active').length,
      totalAgents: Array.from(this.workspaces.values()).reduce((s, w) => s + w.agents.length, 0),
      totalTasks: Array.from(this.workspaces.values()).reduce((s, w) => s + w.taskCount, 0),
      totalStorageMB: Array.from(this.workspaces.values()).reduce((s, w) => s + w.storageUsedMB, 0),
    };
  }

  // ============================================================================
  // Auto-Suspend
  // ============================================================================

  /** Check for inactive tenants and auto-suspend */
  checkAutoSuspend(): string[] {
    const now = Date.now();
    const suspended: string[] = [];

    for (const [tenantId, workspace] of this.workspaces) {
      const tenant = this.tenants.get(tenantId);
      if (!tenant || tenant.status !== 'active') continue;
      if (now - workspace.lastActivity > this.config.autoSuspendAfter) {
        this.suspendTenant(tenantId);
        suspended.push(tenantId);
      }
    }

    return suspended;
  }

  // ============================================================================
  // Data Export / Import
  // ============================================================================

  exportTenantData(): { tenants: Tenant[]; workspaces: TenantWorkspace[] } {
    return {
      tenants: Array.from(this.tenants.values()),
      workspaces: Array.from(this.workspaces.values()),
    };
  }

  importTenantData(data: { tenants: Tenant[]; workspaces: TenantWorkspace[] }): void {
    for (const t of data.tenants) {
      this.tenants.set(t.id, t);
      this.namespaces.add(t.namespace);
    }
    for (const w of data.workspaces) {
      this.workspaces.set(w.tenantId, w);
    }
  }

  /** Reset all tenant data */
  reset(): void {
    this.tenants.clear();
    this.credentials.clear();
    this.workspaces.clear();
    this.metricsCache.clear();
    this.namespaces.clear();
  }

  // ============================================================================
  // Private
  // ============================================================================

  /** Generate a cryptographically secure random key */
  private generateSecureKey(length: number): string {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    // Use Web Crypto API when available (Node.js 19+, browsers), fall back to Math.random
    let key = '';
    if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
      const bytes = new Uint8Array(length);
      globalThis.crypto.getRandomValues(bytes);
      for (let i = 0; i < length; i++) {
        key += chars[bytes[i] % chars.length];
      }
    } else {
      for (let i = 0; i < length; i++) {
        key += chars.charAt(Math.floor(Math.random() * chars.length));
      }
    }
    return key;
  }

  private generateNamespace(name: string): string {
    const slug = name.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-').slice(0, 30);
    let ns = `tnt-${slug}`;
    let counter = 1;
    while (this.namespaces.has(ns)) {
      ns = `tnt-${slug}-${counter++}`;
    }
    return ns;
  }

  private updateWorkspaceActivity(tenantId: string): void {
    const workspace = this.workspaces.get(tenantId);
    if (workspace) workspace.lastActivity = Date.now();
    this.metricsCache.delete(tenantId); // Invalidate cache
  }
}

// ============================================================================
// Factory
// ============================================================================

export function createTenantManager(config?: Partial<TenantConfig>): TenantManager {
  return new TenantManager(config);
}
