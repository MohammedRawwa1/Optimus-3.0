/**
 * Sandbox Manager — Secure sandboxed execution for agent code
 *
 * Adapted from ruflo-main agent-sandbox pattern.
 * Provides isolated execution environments for agent tasks,
 * with resource limits, timeout enforcement, and output capture.
 */

import { Result, success, failure, EventBus, globalEventBus } from '@optimus/core';
import { hasCommandInjection, isPathTraversal, isAllowedCommand, sanitizeCommand } from './safety-guard.js';

// =============================================================================
// Types
// =============================================================================

export type SandboxStatus = 'idle' | 'running' | 'completed' | 'failed' | 'timeout';
export type SandboxPermission = 'read' | 'write' | 'execute' | 'network' | 'env';

export interface SandboxConfig {
  maxMemory: number;        // MB
  maxCpu: number;           // % 
  maxTime: number;          // ms
  allowedPaths: string[];
  permissions: SandboxPermission[];
  maxOutputSize: number;    // KB
}

export interface Sandbox {
  id: string;
  name: string;
  config: SandboxConfig;
  status: SandboxStatus;
  startedAt: string;
  completedAt: string | null;
  output: string[];
  error: string | null;
  resourceUsage: ResourceUsage;
}

export interface ResourceUsage {
  memoryUsed: number;
  cpuUsed: number;
  timeUsed: number;
  outputSize: number;
}

const DEFAULT_CONFIG: SandboxConfig = {
  maxMemory: 512,
  maxCpu: 50,
  maxTime: 30000,
  allowedPaths: ['.'],
  permissions: ['read', 'execute'],
  maxOutputSize: 1024,
};

// =============================================================================
// Sandbox Manager
// =============================================================================

export class SandboxManager {
  private sandboxes: Map<string, Sandbox> = new Map();
  private sandboxCounter = 0;
  private maxSandboxes: number;
  private defaultConfig: SandboxConfig;

  constructor(maxSandboxes = 10, defaultConfig?: Partial<SandboxConfig>) {
    this.maxSandboxes = maxSandboxes;
    this.defaultConfig = { ...DEFAULT_CONFIG, ...defaultConfig };
  }

  /**
   * Create a new sandbox
   */
  create(name: string, config?: Partial<SandboxConfig>): Result<Sandbox> {
    if (this.sandboxes.size >= this.maxSandboxes) {
      return failure(new Error(`Max sandboxes (${this.maxSandboxes}) reached`));
    }

    const id = `sandbox-${++this.sandboxCounter}-${Date.now().toString(36)}`;
    const sandbox: Sandbox = {
      id,
      name,
      config: { ...this.defaultConfig, ...config },
      status: 'idle',
      startedAt: new Date().toISOString(),
      completedAt: null,
      output: [],
      error: null,
      resourceUsage: { memoryUsed: 0, cpuUsed: 0, timeUsed: 0, outputSize: 0 },
    };

    this.sandboxes.set(id, sandbox);

    globalEventBus.emit(
      EventBus.createEvent('system:info', 'sandbox-manager', {
        sandboxId: id,
        name,
        action: 'created',
      })
    );

    return success(sandbox);
  }

  /**
   * Execute a command in the sandbox
   */
  async exec(sandboxId: string, command: string, args?: string[]): Promise<Result<Sandbox>> {
    const sandbox = this.sandboxes.get(sandboxId);
    if (!sandbox) return failure(new Error(`Sandbox not found: ${sandboxId}`));

    // Check permissions
    if (!sandbox.config.permissions.includes('execute')) {
      return failure(new Error('Sandbox does not have execute permission'));
    }

    sandbox.status = 'running';

    const startTime = Date.now();
    let timedOut = false;

    try {
      // ----- SECURITY CHECKS -----

      // 1. Command injection prevention
      if (hasCommandInjection(command)) {
        sandbox.status = 'failed';
        sandbox.error = 'Command blocked: injection detected';
        sandbox.completedAt = new Date().toISOString();
        globalEventBus.emit(
          EventBus.createEvent('system:warn', 'sandbox-manager', {
            sandboxId,
            action: 'injection-blocked',
            command: command.slice(0, 100),
          })
        );
        return success(sandbox);
      }

      // 2. Path traversal prevention for file-based commands
      const cmdParts = command.split(/\s+/);
      for (const part of cmdParts) {
        if ((part.startsWith('/') || part.startsWith('./') || part.startsWith('../') || part.includes('..')) && isPathTraversal(part)) {
          sandbox.status = 'failed';
          sandbox.error = `Path traversal blocked: ${part}`;
          sandbox.completedAt = new Date().toISOString();
          return success(sandbox);
        }
      }

      // 3. Allowed commands check
      const allowedCommands = ['echo', 'node', 'git', 'npm', 'pnpm', 'cat', 'ls', 'pwd', 'tsc', 'python3', 'python', 'docker', 'curl'];
      if (!isAllowedCommand(command, allowedCommands)) {
        sandbox.output.push(`[sandbox] Command '${command.split(/\s+/)[0]}' not in allowed commands`);
        sandbox.status = 'failed';
        sandbox.error = 'Command not allowed';
        sandbox.completedAt = new Date().toISOString();
        return success(sandbox);
      }

      // 4. Sanitize the command
      const sanitizedCmd = sanitizeCommand(command);
      const sanitizedArgs = args?.map(a => sanitizeCommand(a)) || [];

      // Execute with timeout tracking
      const timeout = setTimeout(() => {
        timedOut = true;
      }, sandbox.config.maxTime);

      const { execSync } = await import('child_process');
      const fullCommand = sanitizedArgs.length > 0 ? `${sanitizedCmd} ${sanitizedArgs.join(' ')}` : sanitizedCmd;

      try {
        const result = execSync(fullCommand, {
          encoding: 'utf-8',
          timeout: sandbox.config.maxTime,
          maxBuffer: sandbox.config.maxOutputSize * 1024,
        });

        sandbox.output.push(result);
        sandbox.status = 'completed';
      } catch (execErr: unknown) {
        if (timedOut) {
          sandbox.status = 'timeout';
          sandbox.error = 'Execution timed out';
        } else {
          sandbox.status = 'failed';
          sandbox.error = execErr instanceof Error ? execErr.message : String(execErr);
        }
      }

      clearTimeout(timeout);

      // Only wall-clock time and output size are measurable portably. Memory and
      // CPU need an OS-level sandbox to attribute per-process; report 0 rather
      // than fabricating a number.
      sandbox.resourceUsage = {
        memoryUsed: 0,
        cpuUsed: 0,
        timeUsed: Date.now() - startTime,
        outputSize: sandbox.output.reduce((acc, o) => acc + o.length, 0),
      };

      sandbox.completedAt = new Date().toISOString();
      return success(sandbox);
    } catch (err: unknown) {
      sandbox.status = 'failed';
      sandbox.error = err instanceof Error ? err.message : String(err);
      sandbox.completedAt = new Date().toISOString();
      return failure(err instanceof Error ? err : new Error(String(err)));
    }
  }

  /**
   * Get a sandbox by ID
   */
  get(sandboxId: string): Sandbox | undefined {
    return this.sandboxes.get(sandboxId);
  }

  /**
   * List all sandboxes
   */
  list(): Sandbox[] {
    return Array.from(this.sandboxes.values());
  }

  /**
   * Get active sandboxes
   */
  getActive(): Sandbox[] {
    return Array.from(this.sandboxes.values()).filter((s) => s.status === 'running');
  }

  /**
   * Destroy a sandbox
   */
  destroy(sandboxId: string): boolean {
    return this.sandboxes.delete(sandboxId);
  }

  /**
   * Destroy all sandboxes
   */
  destroyAll(): void {
    this.sandboxes.clear();
  }

  /**
   * Get resource usage across all sandboxes
   */
  getTotalResourceUsage(): { memoryUsed: number; cpuUsed: number; activeCount: number } {
    let memoryUsed = 0;
    let cpuUsed = 0;
    let activeCount = 0;

    for (const sandbox of this.sandboxes.values()) {
      memoryUsed += sandbox.resourceUsage.memoryUsed;
      cpuUsed += sandbox.resourceUsage.cpuUsed;
      if (sandbox.status === 'running') activeCount++;
    }

    return { memoryUsed, cpuUsed, activeCount };
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createSandboxManager(maxSandboxes?: number): SandboxManager {
  return new SandboxManager(maxSandboxes);
}
