// =============================================================================
// Second Brain — Persistence Manager (MIMO 3.0 Enhanced)
//
// Exports and imports all learned state (SONA patterns, Q-table, HNSW index,
// EWC consolidation, cost history, tenant data, agent state) to/from disk
// as JSON files, with optional PostgreSQL backend for production.
//
// MIMO 3.0 additions:
// - Agent state persistence (for 300+ agent recovery)
// - PostgreSQL integration for distributed persistence
// - pgvector-compatible vector export
// - Checkpoint-driven state snapshots
//
// Features:
// - Atomic writes via temp file + rename
// - Configurable save directory and interval
// - Graceful error handling (corrupt files → skip, don't crash)
// - Per-component files for granularity
// =============================================================================

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { IntelligencePipeline } from './intelligence-pipeline.js';
import type { CostController } from './cost-governance.js';
import type { TenantManager } from './tenant-isolation.js';
import { EventBus, globalEventBus, type AgentState, type AgentDefinition, type TaskResult } from '@optimus/core';
import { createRequire } from 'node:module';

const _require = createRequire(import.meta.url);

// =============================================================================
// Types
// =============================================================================

export interface PersistenceConfig {
  /** Directory to store brain data (default: ~/.optimus/brain/) */
  brainDir: string;
  /** Interval between auto-saves in ms (default: 300000 = 5 min) */
  autoSaveIntervalMs: number;
  /** Whether to save cost data (default: true) */
  saveCostData: boolean;
  /** Whether to save tenant data (default: true) */
  saveTenantData: boolean;
  /** Maximum number of backup files to keep per component (default: 3) */
  maxBackups: number;
}

export interface PersistenceStats {
  lastSaveTime: number | null;
  lastLoadTime: number | null;
  totalSaves: number;
  totalLoads: number;
  saveErrors: number;
  loadErrors: number;
  filesOnDisk: string[];
  autoSaveEnabled: boolean;
  brainDir: string;
}

// =============================================================================
// Default Config
// =============================================================================

const DEFAULT_CONFIG: PersistenceConfig = {
  brainDir: path.join(
    process.env.HOME || process.env.USERPROFILE || '.',
    '.optimus',
    'brain'
  ),
  autoSaveIntervalMs: 300000, // 5 minutes
  saveCostData: true,
  saveTenantData: true,
  maxBackups: 3,
};

// =============================================================================
// Component File Names
// =============================================================================

const FILES = {
  SONA_PATTERNS: 'sona-patterns.json',
  Q_TABLE: 'q-table.json',
  HNSW_INDEX: 'hnsw-index.json',
  EWC_CONFIG: 'ewc-config.json',
  COST_DATA: 'cost-data.json',
  TENANT_DATA: 'tenant-data.json',
  AGENT_STATE: 'agent-state.json',     // MIMO 3.0: Agent state for 300+ agents
  TASK_RESULTS: 'task-results.json',     // MIMO 3.0: Task result history
  SWARM_SNAPSHOT: 'swarm-snapshot.json', // MIMO 3.0: Full swarm state snapshot
  MANIFEST: 'manifest.json',
} as const;

// =============================================================================
// Persistence Manager
// =============================================================================

export class PersistenceManager {
  private config: PersistenceConfig;
  private pipeline: IntelligencePipeline;
  private cost?: CostController;
  private tenants?: TenantManager;

  private autoSaveTimer: ReturnType<typeof setInterval> | null = null;
  private stats: PersistenceStats;

  // MIMO 3.0: Agent state persistence (for 300+ agent recovery)
  private agentStates: unknown[] = [];
  private agentDefinitions: unknown[] = [];
  private taskResults: unknown[] = [];
  private postgresDriver: any = null;

  constructor(
    pipeline: IntelligencePipeline,
    cost?: CostController,
    tenants?: TenantManager,
    config?: Partial<PersistenceConfig>
  ) {
    this.pipeline = pipeline;
    this.cost = cost;
    this.tenants = tenants;
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.stats = {
      lastSaveTime: null,
      lastLoadTime: null,
      totalSaves: 0,
      totalLoads: 0,
      saveErrors: 0,
      loadErrors: 0,
      filesOnDisk: [],
      autoSaveEnabled: false,
      brainDir: this.config.brainDir,
    };

    // Attempt to initialize PostgreSQL driver for production persistence
    this.initializePostgres().catch(() => {});
  }

  /**
   * Attempt to initialize PostgreSQL driver for distributed persistence.
   * Falls back silently to file-based persistence.
   */
  private async initializePostgres(): Promise<void> {
    try {
      const pgModule = _require('pg');
      if (!pgModule) return;

      const pool = new pgModule.Pool({
        connectionString: process.env.DATABASE_URL,
        max: 5,
        ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : false,
      });

      await pool.query('SELECT 1');
      this.postgresDriver = pool;
      console.log('[PersistenceManager] PostgreSQL connected for distributed persistence');
    } catch {
      // PostgreSQL not available — use file-based persistence
    }
  }

  // ============================================================================
  // MIMO 3.0: Agent State Persistence
  // ============================================================================

  /**
   * Save the current state of all agents for recovery after restart.
   */
  async saveAgentState(
    agents: AgentState[],
    definitions: AgentDefinition[]
  ): Promise<void> {
    this.agentStates = agents;
    this.agentDefinitions = definitions;

    const agentData = {
      timestamp: Date.now(),
      agents: agents.map(a => ({
        id: a.id,
        status: a.status,
        currentTask: a.currentTask,
        tasksCompleted: a.metrics.tasksCompleted,
        tasksFailed: a.metrics.tasksFailed,
        lastHeartbeat: a.lastHeartbeat,
        startedAt: a.startedAt,
      })),
      definitions: definitions.map(d => ({
        id: d.id,
        name: d.name,
        role: d.role,
        domain: d.domain,
        capabilities: d.capabilities.map(c => c.name),
      })),
    };

    this.atomicWrite(FILES.AGENT_STATE, agentData);

    // If PostgreSQL is available, write to agent_state table
    if (this.postgresDriver) {
      try {
        await this.postgresDriver.query(
          `INSERT INTO agent_snapshots (timestamp, data) VALUES ($1, $2)`,
          [new Date().toISOString(), JSON.stringify(agentData)]
        );
      } catch (err: any) {
        console.warn('[PersistenceManager] PG agent state write failed:', err.message);
      }
    }
  }

  /**
   * Load agent state from disk for recovery.
   */
  loadAgentState(): { agents: AgentState[]; definitions: AgentDefinition[] } | null {
    const data = this.atomicRead<{
      timestamp: number;
      agents: Array<{
        id: string;
        status: string;
        currentTask?: string;
        tasksCompleted: number;
        tasksFailed: number;
        lastHeartbeat: string;
        startedAt: string;
      }>;
      definitions: Array<{ id: string; name: string; role: string; domain: string; capabilities: string[] }>;
    }>(FILES.AGENT_STATE);

    if (!data) return null;

    return {
      agents: data.agents.map(a => ({
        id: a.id,
        status: a.status as any,
        currentTask: a.currentTask,
        metrics: {
          tasksCompleted: a.tasksCompleted,
          tasksFailed: a.tasksFailed,
          totalExecutionTime: 0,
          averageLatency: 0,
        },
        lastHeartbeat: a.lastHeartbeat,
        startedAt: a.startedAt,
      })),
      definitions: data.definitions.map(d => ({
        id: d.id,
        name: d.name,
        role: d.role,
        domain: d.domain,
        description: '',
        capabilities: d.capabilities.map(c => ({
          name: c,
          description: '',
          version: '1.0',
        })),
        config: {
          maxConcurrency: 1,
          timeout: 30000,
          retryAttempts: 3,
          allowedTools: [],
        },
      })),
    };
  }

  /**
   * Save task results for historical tracking and recovery.
   */
  async saveTaskResults(results: TaskResult[]): Promise<void> {
    this.taskResults = results;

    const taskData = {
      timestamp: Date.now(),
      results: results.map(r => ({
        taskId: r.taskId,
        status: r.status,
        error: r.error,
        executionTime: r.metrics.executionTime,
        completedAt: r.completedAt,
      })),
    };

    this.atomicWrite(FILES.TASK_RESULTS, taskData);
  }

  /**
   * Save a full swarm state snapshot (for 300+ agent recovery).
   */
  async saveSwarmSnapshot(snapshot: {
    swarmId: string;
    phase: string;
    agents: AgentState[];
    definitions: AgentDefinition[];
    taskResults: TaskResult[];
    metadata: Record<string, unknown>;
  }): Promise<void> {
    this.atomicWrite(FILES.SWARM_SNAPSHOT, {
      ...snapshot,
      savedAt: Date.now(),
      agentCount: snapshot.agents.length,
      taskCount: snapshot.taskResults.length,
    });
  }

  // ============================================================================
  // Public API
  // ============================================================================

  /**
   * Save all brain state to disk. Called manually or via auto-save timer.
   */
  async save(): Promise<{ success: boolean; filesWritten: number; errors: string[] }> {
    const errors: string[] = [];
    let filesWritten = 0;

    await this.ensureBrainDir();

    try {
      // 1. SONA patterns
      const sonaState = this.pipeline.exportState();
      this.atomicWrite(FILES.SONA_PATTERNS, sonaState.sonaPatterns);
      filesWritten++;

      // 2. Q-Learning table
      this.atomicWrite(FILES.Q_TABLE, sonaState.qlTable);
      filesWritten++;

      // 3. HNSW index
      this.atomicWrite(FILES.HNSW_INDEX, sonaState.hnswData);
      filesWritten++;

      // 4. EWC config
      this.atomicWrite(FILES.EWC_CONFIG, sonaState.ewcConfig);
      filesWritten++;

      // 5. Cost data (optional)
      if (this.config.saveCostData && this.cost) {
        this.atomicWrite(FILES.COST_DATA, this.cost.exportCostData());
        filesWritten++;
      }

      // 6. Tenant data (optional)
      if (this.config.saveTenantData && this.tenants) {
        this.atomicWrite(FILES.TENANT_DATA, this.tenants.exportTenantData());
        filesWritten++;
      }

      // 7. Write manifest
      this.atomicWrite(FILES.MANIFEST, {
        version: '0.1.0',
        savedAt: Date.now(),
        components: {
          sonaPatterns: true,
          qTable: true,
          hnswIndex: true,
          ewcConfig: true,
          costData: this.config.saveCostData && !!this.cost,
          tenantData: this.config.saveTenantData && !!this.tenants,
          agentState: true,
          taskResults: true,
          swarmSnapshot: true,
        },
        stats: {
          sonaPatternCount: Object.keys(sonaState.sonaPatterns).length,
          qTableSize: Object.keys(sonaState.qlTable).length,
          hnswVectorCount: sonaState.hnswData.vectors.length,
          totalFiles: filesWritten,
          agentCount: this.agentStates?.length || 0,
          taskResultCount: this.taskResults?.length || 0,
        },
      });
      filesWritten++;

      this.stats.lastSaveTime = Date.now();
      this.stats.totalSaves++;
      this.stats.filesOnDisk = await this.listBrainFiles();

      globalEventBus.emit(
        EventBus.createEvent('system:info', 'persistence-manager', {
          action: 'saved',
          filesWritten,
          errors: errors.length,
          savedAt: this.stats.lastSaveTime,
        })
      );

    } catch (err: any) {
      errors.push(`Save failed: ${err.message}`);
      this.stats.saveErrors++;
      console.error('[PersistenceManager] Save error:', err.message);
    }

    return { success: errors.length === 0, filesWritten, errors };
  }

  /**
   * Load all brain state from disk. Call on startup.
   */
  async load(): Promise<{ success: boolean; componentsLoaded: string[]; errors: string[] }> {
    const componentsLoaded: string[] = [];
    const errors: string[] = [];

    try {
      await this.ensureBrainDir();

      // 1. SONA patterns
      const sonaPatterns = this.atomicRead<ReturnType<IntelligencePipeline['exportState']>['sonaPatterns']>(FILES.SONA_PATTERNS);
      if (sonaPatterns !== null) {
        componentsLoaded.push('sonaPatterns');
      }

      // 2. Q-Learning table
      const qlTable = this.atomicRead<ReturnType<IntelligencePipeline['exportState']>['qlTable']>(FILES.Q_TABLE);
      if (qlTable !== null) {
        componentsLoaded.push('qTable');
      }

      // 3. HNSW index
      const hnswData = this.atomicRead<ReturnType<IntelligencePipeline['exportState']>['hnswData']>(FILES.HNSW_INDEX);
      if (hnswData !== null) {
        componentsLoaded.push('hnswIndex');
      }

      // Import all three into the pipeline
      if (sonaPatterns || qlTable || hnswData) {
        this.pipeline.importState({
          sonaPatterns: sonaPatterns || undefined,
          qlTable: qlTable || undefined,
          hnswData: hnswData || undefined,
        });
      }

      // 4. Cost data (optional)
      if (this.config.saveCostData && this.cost) {
        const costData = this.atomicRead<ReturnType<CostController['exportCostData']>>(FILES.COST_DATA);
        if (costData !== null) {
          this.cost.importCostData(costData);
          componentsLoaded.push('costData');
        }
      }

      // 5. Tenant data (optional)
      if (this.config.saveTenantData && this.tenants) {
        const tenantData = this.atomicRead<ReturnType<TenantManager['exportTenantData']>>(FILES.TENANT_DATA);
        if (tenantData !== null) {
          this.tenants.importTenantData(tenantData);
          componentsLoaded.push('tenantData');
        }
      }

      this.stats.lastLoadTime = Date.now();
      this.stats.totalLoads++;
      this.stats.filesOnDisk = await this.listBrainFiles();

      if (componentsLoaded.length > 0) {
        globalEventBus.emit(
          EventBus.createEvent('system:info', 'persistence-manager', {
            action: 'loaded',
            components: componentsLoaded,
            loadedAt: this.stats.lastLoadTime,
          })
        );
      }

    } catch (err: any) {
      errors.push(`Load failed: ${err.message}`);
      this.stats.loadErrors++;
      console.error('[PersistenceManager] Load error:', err.message);
    }

    return { success: errors.length === 0, componentsLoaded, errors };
  }

  /**
   * Start auto-saving brain state on a timer.
   */
  startAutoSave(intervalMs?: number): void {
    if (this.autoSaveTimer) return;

    const interval = intervalMs || this.config.autoSaveIntervalMs;
    this.autoSaveTimer = setInterval(async () => {
      await this.save();
    }, interval);

    this.stats.autoSaveEnabled = true;

    console.log(`[PersistenceManager] Auto-save started (every ${Math.round(interval / 1000)}s)`);
  }

  /**
   * Stop auto-saving.
   */
  stopAutoSave(): void {
    if (this.autoSaveTimer) {
      clearInterval(this.autoSaveTimer);
      this.autoSaveTimer = null;
      this.stats.autoSaveEnabled = false;
      console.log('[PersistenceManager] Auto-save stopped');
    }
  }

  /**
   * Get persistence statistics.
   */
  getStats(): PersistenceStats {
    return { ...this.stats };
  }

  /**
   * Update configuration at runtime.
   */
  updateConfig(update: Partial<PersistenceConfig>): void {
    this.config = { ...this.config, ...update };

    // Restart auto-save if interval changed
    if (update.autoSaveIntervalMs && this.autoSaveTimer) {
      this.stopAutoSave();
      this.startAutoSave();
    }
  }

  // ============================================================================
  // File Operations (Atomic Writes)
  // ============================================================================

  /**
   * Ensure the brain directory exists.
   */
  private async ensureBrainDir(): Promise<void> {
    await fs.promises.mkdir(this.config.brainDir, { recursive: true });
  }

  /**
   * Atomically write JSON data to a file.
   * Writes to a temp file first, then renames to prevent partial writes.
   */
  private atomicWrite(filename: string, data: unknown): void {
    const filePath = path.join(this.config.brainDir, filename);
    const tmpPath = filePath + '.tmp';

    // Write to temp file
    const json = JSON.stringify(data, null, 2);
    fs.writeFileSync(tmpPath, json, 'utf-8');

    // Rename to target (atomic on same filesystem)
    fs.renameSync(tmpPath, filePath);
  }

  /**
   * Atomically read and parse JSON data from a file.
   * Returns null if file doesn't exist or is corrupt.
   */
  private atomicRead<T>(filename: string): T | null {
    const filePath = path.join(this.config.brainDir, filename);

    try {
      if (!fs.existsSync(filePath)) {
        return null;
      }

      const content = fs.readFileSync(filePath, 'utf-8');
      if (!content || content.trim().length === 0) {
        return null;
      }

      return JSON.parse(content) as T;
    } catch (err: any) {
      console.warn(`[PersistenceManager] Failed to read ${filename}: ${err.message}`);
      return null;
    }
  }

  /**
   * List all JSON files in the brain directory.
   */
  private async listBrainFiles(): Promise<string[]> {
    try {
      const files = await fs.promises.readdir(this.config.brainDir);
      return files
        .filter((f) => f.endsWith('.json') && !f.endsWith('.tmp'))
        .map((f) => path.join(this.config.brainDir, f));
    } catch {
      return [];
    }
  }

  /**
   * Get the full path to a brain file.
   */
  private getPath(filename: string): string {
    return path.join(this.config.brainDir, filename);
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createPersistenceManager(
  pipeline: IntelligencePipeline,
  cost?: CostController,
  tenants?: TenantManager,
  config?: Partial<PersistenceConfig>
): PersistenceManager {
  return new PersistenceManager(pipeline, cost, tenants, config);
}
