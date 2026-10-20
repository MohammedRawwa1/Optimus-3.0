/**
 * Tool Registry — Agents use tools to interact with the world
 *
 * Adapted from ECC-main agent commands and CLI-Anything-main agent-harness patterns.
 * Provides tool registration, discovery, execution, and lifecycle management.
 */

import { Result, success, failure, EventBus, globalEventBus } from '@optimus/core';

// =============================================================================
// Types
// =============================================================================

export type ToolParameterType = 'string' | 'number' | 'boolean' | 'array' | 'object';

export interface ToolParameter {
  name: string;
  type: ToolParameterType;
  description: string;
  required?: boolean;
  default?: unknown;
  enum?: string[];
}

export interface ToolDefinition {
  name: string;
  description: string;
  category: string;
  version: string;
  parameters: ToolParameter[];
  handler: (args: Record<string, unknown>) => Promise<ToolResult>;
  timeout?: number;
  metadata?: Record<string, unknown>;
}

export interface ToolResult {
  success: boolean;
  output: unknown;
  error?: string;
  duration: number;
  metadata?: Record<string, unknown>;
}

export interface ToolCallResult {
  callId: string;
  toolName: string;
  result: ToolResult;
  completedAt: string;
}

// =============================================================================
// Tool Registry
// =============================================================================

export class ToolRegistry {
  private tools: Map<string, ToolDefinition> = new Map();
  private callHistory: ToolCallResult[] = [];
  private maxHistory: number;

  constructor(maxHistory = 500) {
    this.maxHistory = maxHistory;
    this.registerSystemTools();
  }

  /**
   * Register a tool definition
   */
  register(tool: ToolDefinition): void {
    if (this.tools.has(tool.name)) {
      console.warn(`[ToolRegistry] Overwriting existing tool: ${tool.name}`);
    }
    this.tools.set(tool.name, tool);
  }

  /**
   * Register multiple tools
   */
  registerAll(tools: ToolDefinition[]): void {
    for (const tool of tools) {
      this.register(tool);
    }
  }

  /**
   * Get a tool by name
   */
  get(name: string): ToolDefinition | undefined {
    return this.tools.get(name);
  }

  /**
   * List all registered tools, optionally filtered by category
   */
  list(category?: string): ToolDefinition[] {
    const all = Array.from(this.tools.values());
    if (category) return all.filter((t) => t.category === category);
    return all;
  }

  /**
   * Search tools by name or description
   */
  search(query: string): ToolDefinition[] {
    const q = query.toLowerCase();
    return Array.from(this.tools.values()).filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q)
    );
  }

  /**
   * Call a tool with arguments
   */
  async call(name: string, args: Record<string, unknown>, caller = 'system'): Promise<ToolCallResult> {
    const tool = this.tools.get(name);
    if (!tool) {
      return {
        callId: `call-err-${Date.now()}`,
        toolName: name,
        result: { success: false, output: null, error: `Tool not found: ${name}`, duration: 0 },
        completedAt: new Date().toISOString(),
      };
    }

    // Validate required parameters
    const errors = this.validateParams(tool, args);
    if (errors.length > 0) {
      return {
        callId: `call-err-${Date.now()}`,
        toolName: name,
        result: { success: false, output: null, error: errors.join('; '), duration: 0 },
        completedAt: new Date().toISOString(),
      };
    }

    const startTime = Date.now();

    try {
      const output = await tool.handler(args);
      const duration = Date.now() - startTime;

      const callResult: ToolCallResult = {
        callId: `call-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
        toolName: name,
        result: { success: true, output, duration },
        completedAt: new Date().toISOString(),
      };

      this.callHistory.push(callResult);
      if (this.callHistory.length > this.maxHistory) this.callHistory.shift();

      return callResult;
    } catch (err) {
      const duration = Date.now() - startTime;

      const callResult: ToolCallResult = {
        callId: `call-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
        toolName: name,
        result: {
          success: false,
          output: null,
          error: err instanceof Error ? err.message : String(err),
          duration,
        },
        completedAt: new Date().toISOString(),
      };

      this.callHistory.push(callResult);
      return callResult;
    }
  }

  /**
   * Get tool call history
   */
  getHistory(): ToolCallResult[] {
    return [...this.callHistory];
  }

  /**
   * Get the number of registered tools
   */
  get count(): number {
    return this.tools.size;
  }

  /**
   * Unregister a tool
   */
  unregister(name: string): boolean {
    return this.tools.delete(name);
  }

  /**
   * Validate parameters against the tool definition
   */
  private validateParams(tool: ToolDefinition, args: Record<string, unknown>): string[] {
    const errors: string[] = [];

    for (const param of tool.parameters) {
      if (param.required && args[param.name] === undefined) {
        errors.push(`Missing required parameter: ${param.name}`);
      }

      if (param.enum && args[param.name] !== undefined) {
        if (!param.enum.includes(args[param.name] as string)) {
          errors.push(`Parameter ${param.name} must be one of: ${param.enum.join(', ')}`);
        }
      }
    }

    return errors;
  }

  /**
   * Register built-in system tools
   */
  private registerSystemTools(): void {
    this.register({
      name: 'list_tools',
      description: 'List all available tools, optionally filtered by category',
      category: 'system',
      version: '1.0.0',
      parameters: [
        { name: 'category', type: 'string', description: 'Filter by category', required: false },
      ],
      handler: async (args) => ({
        success: true,
        output: this.list(args.category as string | undefined),
        duration: 0,
      }),
    });

    this.register({
      name: 'search_tools',
      description: 'Search for tools by name or description',
      category: 'system',
      version: '1.0.0',
      parameters: [
        { name: 'query', type: 'string', description: 'Search query', required: true },
      ],
      handler: async (args) => ({
        success: true,
        output: this.search(args.query as string),
        duration: 0,
      }),
    });

    this.register({
      name: 'echo',
      description: 'Echo back the input (useful for testing)',
      category: 'system',
      version: '1.0.0',
      parameters: [
        { name: 'message', type: 'string', description: 'Message to echo', required: true },
      ],
      handler: async (args) => ({
        success: true,
        output: { message: args.message, timestamp: new Date().toISOString() },
        duration: 0,
      }),
    });
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createToolRegistry(): ToolRegistry {
  return new ToolRegistry();
}
