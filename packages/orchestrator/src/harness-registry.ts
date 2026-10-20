/**
 * Agent Harness System — Wraps external CLI tools/services as agent capabilities
 *
 * Adapted from CLI-Anything-main agent-harness pattern.
 * Enables agents to discover, load, and use external tools via structured manifests.
 */

import { Result, success, failure, EventBus, globalEventBus } from '@optimus/core';

// =============================================================================
// Types
// =============================================================================

export interface HarnessManifest {
  name: string;
  version: string;
  description: string;
  author?: string;
  command: string;
  args?: string[];
  env?: Record<string, string>;
  inputSchema: HarnessIOSchema;
  outputSchema: HarnessIOSchema;
  examples: HarnessExample[];
  tags: string[];
  timeout?: number;
}

export interface HarnessIOSchema {
  type: 'string' | 'json' | 'file' | 'stream';
  description: string;
  schema?: Record<string, unknown>;
}

export interface HarnessExample {
  description: string;
  input: string;
  expectedOutput: string;
}

export interface HarnessExecution {
  id: string;
  manifestName: string;
  input: string;
  output: string;
  exitCode: number;
  duration: number;
  error?: string;
  timestamp: string;
}

// =============================================================================
// Agent Harness Registry
// =============================================================================

export class HarnessRegistry {
  private harnesses: Map<string, HarnessManifest> = new Map();
  private executions: HarnessExecution[] = [];
  private maxExecutions: number;

  constructor(maxExecutions = 500) {
    this.maxExecutions = maxExecutions;
  }

  /**
   * Register a harness manifest
   */
  register(manifest: HarnessManifest): void {
    if (this.harnesses.has(manifest.name)) {
      console.warn(`[HarnessRegistry] Overwriting existing harness: ${manifest.name}`);
    }
    this.harnesses.set(manifest.name, manifest);
  }

  /**
   * Get a harness by name
   */
  get(name: string): HarnessManifest | undefined {
    return this.harnesses.get(name);
  }

  /**
   * List all registered harnesses
   */
  list(): HarnessManifest[] {
    return Array.from(this.harnesses.values());
  }

  /**
   * Search harnesses by name, description, or tags
   */
  search(query: string): HarnessManifest[] {
    const q = query.toLowerCase();
    return Array.from(this.harnesses.values()).filter(
      (h) =>
        h.name.toLowerCase().includes(q) ||
        h.description.toLowerCase().includes(q) ||
        h.tags.some((t) => t.toLowerCase().includes(q))
    );
  }

  /**
   * Execute a harness with given input
   */
  async execute(name: string, input: string): Promise<HarnessExecution> {
    const harness = this.harnesses.get(name);
    if (!harness) {
      return {
        id: `exec-err-${Date.now()}`,
        manifestName: name,
        input,
        output: '',
        exitCode: -1,
        duration: 0,
        error: `Harness not found: ${name}`,
        timestamp: new Date().toISOString(),
      };
    }

    const startTime = Date.now();
    let exitCode = 0;
    let output = '';
    let error: string | undefined;

    try {
      // Execute the harness command
      const cmd = harness.command;
      const args = harness.args || [];

      // We use a simple spawn/exec pattern
      const { execSync } = await import('child_process');

      const fullCommand = `${cmd} ${args.join(' ')}`.trim();
      output = execSync(fullCommand, {
        input,
        encoding: 'utf-8',
        timeout: harness.timeout || 30000,
        env: { ...process.env, ...harness.env },
      }) as string;
    } catch (err: unknown) {
      exitCode = 1;
      error = err instanceof Error ? err.message : String(err);
    }

    const duration = Date.now() - startTime;

    const execution: HarnessExecution = {
      id: `exec-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
      manifestName: name,
      input,
      output,
      exitCode,
      duration,
      error,
      timestamp: new Date().toISOString(),
    };

    this.executions.push(execution);
    if (this.executions.length > this.maxExecutions) this.executions.shift();

    globalEventBus.emit(
      EventBus.createEvent('system:info', 'harness-registry', {
        harnessName: name,
        exitCode,
        duration,
        success: exitCode === 0,
      })
    );

    return execution;
  }

  /**
   * Get execution history
   */
  getHistory(): HarnessExecution[] {
    return [...this.executions];
  }

  /**
   * Get harness count
   */
  get count(): number {
    return this.harnesses.size;
  }

  /**
   * Unregister a harness
   */
  unregister(name: string): boolean {
    return this.harnesses.delete(name);
  }
}

// =============================================================================
// Built-in Harnesses
// =============================================================================

/**
 * Register common development harnesses
 */
export function registerDefaultHarnesses(registry: HarnessRegistry): void {
  // Git harness
  registry.register({
    name: 'git',
    version: '1.0.0',
    description: 'Execute Git commands for version control operations',
    command: 'git',
    inputSchema: { type: 'string', description: 'Git arguments and flags' },
    outputSchema: { type: 'string', description: 'Git command output' },
    examples: [
      { description: 'Check repository status', input: 'status', expectedOutput: 'On branch main' },
      { description: 'List commits', input: 'log --oneline -5', expectedOutput: 'abc1234 Commit message' },
    ],
    tags: ['git', 'vcs', 'version-control'],
    timeout: 15000,
  });

  // Node.js harness
  registry.register({
    name: 'node',
    version: '1.0.0',
    description: 'Execute Node.js scripts and commands',
    command: 'node',
    inputSchema: { type: 'string', description: 'Node.js script or -e code' },
    outputSchema: { type: 'string', description: 'Script output' },
    examples: [
      { description: 'Evaluate expression', input: '-e "console.log(2+2)"', expectedOutput: '4' },
    ],
    tags: ['node', 'javascript', 'runtime'],
  });

  // NPM harness
  registry.register({
    name: 'npm',
    version: '1.0.0',
    description: 'Execute npm package management commands',
    command: 'npm',
    inputSchema: { type: 'string', description: 'NPM command and arguments' },
    outputSchema: { type: 'string', description: 'NPM command output' },
    examples: [
      { description: 'List installed packages', input: 'list --depth=0', expectedOutput: 'project@1.0.0' },
    ],
    tags: ['npm', 'node', 'package-manager'],
  });

  // Docker harness
  registry.register({
    name: 'docker',
    version: '1.0.0',
    description: 'Execute Docker container management commands',
    command: 'docker',
    inputSchema: { type: 'string', description: 'Docker command and arguments' },
    outputSchema: { type: 'string', description: 'Docker command output' },
    examples: [
      { description: 'List running containers', input: 'ps', expectedOutput: 'CONTAINER ID' },
      { description: 'List images', input: 'images', expectedOutput: 'REPOSITORY' },
    ],
    tags: ['docker', 'container', 'devops'],
    timeout: 30000,
  });

  // Python harness
  registry.register({
    name: 'python',
    version: '1.0.0',
    description: 'Execute Python scripts and commands',
    command: 'python3',
    inputSchema: { type: 'string', description: 'Python script or -c code' },
    outputSchema: { type: 'string', description: 'Python script output' },
    examples: [
      { description: 'Evaluate expression', input: '-c "print(2+2)"', expectedOutput: '4' },
    ],
    tags: ['python', 'scripting'],
  });

  // Curl harness
  registry.register({
    name: 'curl',
    version: '1.0.0',
    description: 'Make HTTP requests using curl',
    command: 'curl',
    inputSchema: { type: 'string', description: 'Curl arguments and flags' },
    outputSchema: { type: 'string', description: 'Response body' },
    examples: [
      { description: 'GET request', input: '-s https://api.example.com/health', expectedOutput: '{"status":"ok"}' },
    ],
    tags: ['http', 'api', 'network'],
    timeout: 15000,
  });

  // PNPM harness
  registry.register({
    name: 'pnpm',
    version: '1.0.0',
    description: 'Execute pnpm package management commands',
    command: 'pnpm',
    inputSchema: { type: 'string', description: 'PNPM command and arguments' },
    outputSchema: { type: 'string', description: 'PNPM command output' },
    examples: [
      { description: 'List workspace packages', input: 'ls -r', expectedOutput: '@scope/package' },
    ],
    tags: ['pnpm', 'node', 'package-manager'],
  });

  // TypeScript/tsc harness
  registry.register({
    name: 'tsc',
    version: '1.0.0',
    description: 'TypeScript compiler operations',
    command: 'tsc',
    inputSchema: { type: 'string', description: 'TSC arguments and flags' },
    outputSchema: { type: 'string', description: 'Compiler output' },
    examples: [
      { description: 'Check types without emitting', input: '--noEmit', expectedOutput: '' },
    ],
    tags: ['typescript', 'compiler', 'build'],
    timeout: 60000,
  });
}

// =============================================================================
// Factory
// =============================================================================

export function createHarnessRegistry(): HarnessRegistry {
  return new HarnessRegistry();
}
