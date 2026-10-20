/**
 * Capability Seams — the `llm`, `fs`, `shell`, and `tools` Service Definitions.
 *
 * Consumers depend on these interfaces (and their branded names), never on the
 * concrete providers. Composition registers providers onto the shared
 * `ServiceRegistry`; a profile or test can then swap any provider without
 * touching the agent loop. See `packages/plugin-system/src/service-registry.ts`
 * for the Definition/Provider/Consumer mechanics.
 *
 * The provider adapters wrap the implementations Optimus already has:
 * `ProviderExecutor` (`llm`), `LocalToolkit` (`fs`, `shell`), and an
 * `AgentToolProvider` such as the MCP server (`tools`). Nothing is re-implemented
 * — the seam is a stable name in front of working code.
 */

import type {
  ServiceDefinition,
  ServiceProvider,
  ServiceRegistry,
} from '@optimus/plugin-system';

// =============================================================================
// Service Definitions
// =============================================================================

/** A model turn: send messages + tool schemas, get content + tool calls. */
export interface LlmService {
  execute(request: LlmServiceRequest): Promise<LlmServiceResponse>;
}

export interface LlmServiceRequest {
  model: string;
  messages: Array<{ role: string; content: unknown }>;
  temperature?: number;
  maxTokens?: number;
  tools?: unknown[];
  toolChoice?: unknown;
}

export interface LlmServiceResponse {
  id: string;
  model: string;
  content: string;
  toolCalls?: Array<{ id: string; type?: string; function: { name: string; arguments: string } }>;
  usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number };
}

/** File operations confined to the agent workspace. */
export interface FsService {
  readFile(path: unknown, maxBytes?: number): Promise<Record<string, unknown>>;
  writeFile(path: unknown, content: string): Promise<Record<string, unknown>>;
  listDir(path?: unknown): Promise<Record<string, unknown>>;
}

/** Allow-listed command execution (no shell interpolation). */
export interface ShellService {
  run(command: string, args?: unknown[], cwd?: unknown): Promise<Record<string, unknown>>;
}

/** A source of callable tools (MCP server, local toolkit, merged providers). */
export interface ToolsService {
  listTools(): Array<{ name: string; description: string; inputSchema: Record<string, unknown> }>;
  callTool(name: string, args: Record<string, unknown>): Promise<unknown>;
}

/** Branded names — the strings consumers resolve against. */
export const LLM_SEAM = 'llm';
export const FS_SEAM = 'fs';
export const SHELL_SEAM = 'shell';
export const TOOLS_SEAM = 'tools';

/** Declare the core seams on a registry (idempotent). */
export function defineCoreSeams(registry: ServiceRegistry): void {
  registry.define<LlmService>(LLM_SEAM, 'Language-model turns (provider executor)');
  registry.define<FsService>(FS_SEAM, 'Workspace file read/write/list');
  registry.define<ShellService>(SHELL_SEAM, 'Allow-listed command execution');
  registry.define<ToolsService>(TOOLS_SEAM, 'Callable tool source (MCP / local toolkit)');
}

// =============================================================================
// Provider adapters
// =============================================================================

/** Wrap anything implementing `execute(request): Promise<response>` as the `llm` provider. */
export function llmProvider(
  executor: LlmService,
  name = 'provider-executor',
  priority = 0,
): ServiceProvider<LlmService> {
  return {
    name,
    service: LLM_SEAM,
    priority,
    create: () => executor,
  };
}

/** Wrap a `LocalToolkit` (or any object with these methods) as the `fs` provider. */
export function fsProvider(
  toolkit: FsService,
  name = 'workspace-fs',
  priority = 0,
): ServiceProvider<FsService> {
  return {
    name,
    service: FS_SEAM,
    priority,
    create: () => ({
      readFile: (p, maxBytes) => toolkit.readFile(p, maxBytes),
      writeFile: (p, content) => toolkit.writeFile(p, content),
      listDir: (p) => toolkit.listDir(p),
    }),
  };
}

/** Wrap a `LocalToolkit` as the `shell` provider. */
export function shellProvider(
  toolkit: ShellService,
  name = 'workspace-shell',
  priority = 0,
): ServiceProvider<ShellService> {
  return {
    name,
    service: SHELL_SEAM,
    priority,
    create: () => ({ run: (command, args, cwd) => toolkit.run(command, args, cwd) }),
  };
}

/** Register an `AgentToolProvider`-style tool source as the `tools` provider. */
export function toolsProvider(
  source: ToolsService,
  name = 'mcp-server',
  priority = 0,
): ServiceProvider<ToolsService> {
  return {
    name,
    service: TOOLS_SEAM,
    priority,
    create: () => ({
      listTools: () => source.listTools(),
      callTool: (tool, args) => source.callTool(tool, args),
    }),
  };
}

// =============================================================================
// Composition
// =============================================================================

export interface CoreSeamProviders {
  llm?: ServiceProvider<LlmService>;
  fs?: ServiceProvider<FsService>;
  shell?: ServiceProvider<ShellService>;
  tools?: ServiceProvider<ToolsService>;
}

/**
 * Register the core seams and their providers, returning reversible unregister
 * effects for everything provided. `defineCoreSeams` runs first so a provider
 * for a not-yet-declared seam can never be registered by accident.
 */
export function registerCoreSeams(
  registry: ServiceRegistry,
  providers: CoreSeamProviders,
): Array<() => Promise<void>> {
  defineCoreSeams(registry);
  const disposers: Array<() => Promise<void>> = [];
  for (const provider of [providers.llm, providers.fs, providers.shell, providers.tools]) {
    if (provider) disposers.push(registry.provide(provider as ServiceProvider));
  }
  return disposers;
}
