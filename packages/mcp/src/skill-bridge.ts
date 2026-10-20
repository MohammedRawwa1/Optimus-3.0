/**
 * MCP Skill Bridge — Bridges Skills Engine Skills to MCP Tools
 *
 * Takes registered skills from the SkillRegistry and exposes them as
 * callable MCP tools on the MCPServer. Each skill gets:
 * - An MCP tool registration with name and description
 * - An input schema based on the skill's entry point
 * - A handler that delegates to the SkillExecutor
 *
 * Also registers GodMode and Ghost Browser specific tools for
 * direct invocation without going through the full skill pipeline.
 *
 * Adapted from:
 * - UPGRADE-PLAN-2026.md Section 5.2 — MCP Integration
 */

import { MCPServer, type MCPTool, type ToolHandler } from './mcp-server.js';
import { SkillExecutor, SkillRegistry, ExecutionContext, analyzeProblem, generateCode, debugIssue, generateTestPlan, runEngineeringPipeline, createSession, navigate, interact, extractData, captureScreenshot, analyzeConsoleErrors } from '@optimus/skills-engine';

// =============================================================================
// Skill Bridge
// =============================================================================

export class MCPSkillBridge {
  private server: MCPServer;
  private executor: SkillExecutor;
  private registry: SkillRegistry;

  constructor(server: MCPServer, executor: SkillExecutor, registry: SkillRegistry) {
    this.server = server;
    this.executor = executor;
    this.registry = registry;
  }

  /**
   * Register all skills from the registry as MCP tools
   */
  registerAllSkills(): void {
    const skills = this.registry.listSkills();
    for (const skill of skills) {
      this.registerSkillAsTool(skill.name);
    }
  }

  /**
   * Register a specific skill as an MCP tool
   */
  registerSkillAsTool(skillName: string): MCPTool | undefined {
    const skill = this.registry.getSkill(skillName);
    if (!skill) return undefined;

    const tool: MCPTool = {
      name: `skill_${skillName}`,
      description: `Execute the "${skillName}" skill. ${skill.description.slice(0, 200)}`,
      inputSchema: {
        type: 'object',
        properties: {
          taskId: {
            type: 'string',
            description: 'Unique task identifier for tracking',
          },
          input: {
            type: 'object',
            description: 'Input parameters for the skill',
            additionalProperties: true,
          },
          metadata: {
            type: 'object',
            description: 'Additional metadata',
            additionalProperties: true,
          },
        },
        required: ['taskId', 'input'],
      },
      handler: async (args: Record<string, unknown>) => {
        const context: ExecutionContext = {
          taskId: args.taskId as string,
          input: args.input as Record<string, unknown>,
          metadata: (args.metadata as Record<string, unknown>) || {},
        };

        const result = await this.executor.execute(skillName, context);
        if (!result.success) {
          return { error: result.error?.message || 'Skill execution failed' };
        }
        return result.value.output;
      },
    };

    this.server.registerTool(tool);
    return tool;
  }

  /**
   * Register GodMode-specific MCP tools for direct invocation
   */
  registerGodModeTools(): void {
    // Tool: analyze-problem
    this.server.registerTool({
      name: 'godmode_analyze_problem',
      description: 'Analyze a complex engineering problem and break it down into actionable steps',
      inputSchema: {
        type: 'object',
        properties: {
          problem: { type: 'string', description: 'The problem to analyze' },
          language: { type: 'string', description: 'Programming language' },
          framework: { type: 'string', description: 'Framework (optional)' },
        },
        required: ['problem'],
      },
      handler: async (args) => {
        const result = analyzeProblem(args.problem as string, {
          language: args.language,
          framework: args.framework,
        });
        return result as unknown as Record<string, unknown>;
      },
    });

    // Tool: generate-code
    this.server.registerTool({
      name: 'godmode_generate_code',
      description: 'Generate code with best practices for a given description',
      inputSchema: {
        type: 'object',
        properties: {
          description: { type: 'string', description: 'What to build' },
          language: { type: 'string', description: 'Programming language' },
          framework: { type: 'string', description: 'Framework (optional)' },
          includeTests: { type: 'boolean', description: 'Include test files' },
          includeDocs: { type: 'boolean', description: 'Include documentation' },
        },
        required: ['description', 'language'],
      },
      handler: async (args) => {
        const result = generateCode({
          description: args.description as string,
          language: args.language as string,
          framework: args.framework as string | undefined,
          outputFormat: 'snippet',
          includeTests: (args.includeTests as boolean) ?? true,
          includeDocs: (args.includeDocs as boolean) ?? false,
        });
        return result as unknown as Record<string, unknown>;
      },
    });

    // Tool: debug-issue
    this.server.registerTool({
      name: 'godmode_debug_issue',
      description: 'Analyze an error message and suggest fixes',
      inputSchema: {
        type: 'object',
        properties: {
          errorMessage: { type: 'string', description: 'The error message to debug' },
          codeContext: { type: 'string', description: 'Relevant code snippet (optional)' },
        },
        required: ['errorMessage'],
      },
      handler: async (args) => {
        const result = debugIssue(
          args.errorMessage as string,
          args.codeContext as string | undefined
        );
        return result as unknown as Record<string, unknown>;
      },
    });

    // Tool: plan-tests
    this.server.registerTool({
      name: 'godmode_plan_tests',
      description: 'Generate a comprehensive test plan for a module',
      inputSchema: {
        type: 'object',
        properties: {
          moduleDescription: { type: 'string', description: 'Description of the module to test' },
          language: { type: 'string', description: 'Programming language' },
        },
        required: ['moduleDescription', 'language'],
      },
      handler: async (args) => {
        const result = generateTestPlan(
          args.moduleDescription as string,
          args.language as string
        );
        return result as unknown as Record<string, unknown>;
      },
    });

    // Tool: full-pipeline
    this.server.registerTool({
      name: 'godmode_pipeline',
      description: 'Run the full GodMode engineering pipeline on a problem',
      inputSchema: {
        type: 'object',
        properties: {
          problem: { type: 'string', description: 'The engineering problem to solve' },
          language: { type: 'string', description: 'Programming language' },
          framework: { type: 'string', description: 'Framework (optional)' },
          projectType: { type: 'string', description: 'Project type: web, api, cli, library, mobile' },
          strictness: { type: 'string', enum: ['strict', 'moderate', 'relaxed'], description: 'Strictness level' },
          includePatterns: { type: 'boolean', description: 'Include design patterns' },
        },
        required: ['problem', 'language', 'projectType'],
      },
      handler: async (args) => {
        const result = runEngineeringPipeline(
          args.problem as string,
          {
            language: args.language as string,
            framework: args.framework as string | undefined,
            projectType: args.projectType as string,
            strictness: (args.strictness as 'strict' | 'moderate' | 'relaxed') || 'moderate',
            includePatterns: (args.includePatterns as boolean) ?? true,
            includeSecurityReview: true,
          },
          { codeRequest: true }
        );
        return result as unknown as Record<string, unknown>;
      },
    });
  }

  /**
   * Register Ghost Browser-specific MCP tools for direct invocation
   */
  registerGhostBrowserTools(): void {
    // Tool: browser-navigate
    this.server.registerTool({
      name: 'browser_navigate',
      description: 'Navigate to a URL and load page content',
      inputSchema: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'URL to navigate to' },
          timeout: { type: 'number', description: 'Timeout in ms (optional)' },
          headless: { type: 'boolean', description: 'Run headless (optional)' },
        },
        required: ['url'],
      },
      handler: async (args) => {
        const session = createSession({
          headless: (args.headless as boolean) ?? true,
        });
        const result = await navigate(
          args.url as string,
          session,
          args.timeout as number | undefined
        );
        return { ...result, sessionId: session.id } as unknown as Record<string, unknown>;
      },
    });

    // Tool: browser-extract
    this.server.registerTool({
      name: 'browser_extract',
      description: 'Extract data from the current page using CSS selectors',
      inputSchema: {
        type: 'object',
        properties: {
          sessionId: { type: 'string', description: 'Browser session ID' },
          selector: { type: 'string', description: 'CSS selector for target elements' },
          extract: {
            type: 'string',
            enum: ['text', 'html', 'attribute', 'table'],
            description: 'What to extract',
          },
          attribute: { type: 'string', description: 'Attribute name (if extract=attribute)' },
          multiple: { type: 'boolean', description: 'Extract multiple elements' },
          maxResults: { type: 'number', description: 'Max results (default: 10)' },
        },
        required: ['sessionId', 'selector', 'extract'],
      },
      handler: async (args) => {
        // In production, we'd look up the session from a session store
        const tempSession = { id: args.sessionId as string, actions: [], history: [], config: { viewport: { width: 1280, height: 720 } }, currentUrl: '', startedAt: new Date().toISOString() };
        const result = await extractData(
          {
            selector: args.selector as string,
            extract: args.extract as 'text' | 'html' | 'attribute' | 'table',
            attribute: args.attribute as string | undefined,
            multiple: (args.multiple as boolean) ?? true,
            maxResults: (args.maxResults as number) ?? 10,
          },
          tempSession as any
        );
        return result as unknown as Record<string, unknown>;
      },
    });

    // Tool: browser-interact
    this.server.registerTool({
      name: 'browser_interact',
      description: 'Interact with the page (click, type, select, hover, scroll)',
      inputSchema: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ['click', 'type', 'select', 'hover', 'scroll', 'wait'],
            description: 'Action to perform',
          },
          selector: { type: 'string', description: 'CSS selector for target (for click/type/select/hover)' },
          value: { type: 'string', description: 'Value to type or select' },
          timeout: { type: 'number', description: 'Timeout in ms (for wait action)' },
        },
        required: ['action'],
      },
      handler: async (args) => {
        const tempSession = { id: 'temp', actions: [], history: [], config: { defaultTimeout: 30000 }, currentUrl: '', startedAt: new Date().toISOString() };
        const result = await interact(
          {
            action: args.action as any,
            selector: args.selector as string | undefined,
            value: args.value as string | undefined,
            timeout: args.timeout as number | undefined,
          },
          tempSession as any
        );
        return result as unknown as Record<string, unknown>;
      },
    });

    // Tool: browser-screenshot
    this.server.registerTool({
      name: 'browser_screenshot',
      description: 'Capture a screenshot of the current page',
      inputSchema: {
        type: 'object',
        properties: {
          fullPage: { type: 'boolean', description: 'Capture full page (not just viewport)' },
        },
      },
      handler: async () => {
        const tempSession = { id: 'temp', actions: [], history: [], config: { viewport: { width: 1280, height: 720 } }, currentUrl: '', startedAt: new Date().toISOString() };
        const result = await captureScreenshot(tempSession as any, true);
        return result as unknown as Record<string, unknown>;
      },
    });

    // Tool: browser-console
    this.server.registerTool({
      name: 'browser_console',
      description: 'Analyze console errors from the browser session',
      inputSchema: {
        type: 'object',
        properties: {},
      },
      handler: async () => {
        const tempSession = { id: 'temp', actions: [], history: [], config: {}, currentUrl: '', startedAt: new Date().toISOString() };
        const result = analyzeConsoleErrors(tempSession as any);
        return result as unknown as Record<string, unknown>;
      },
    });
  }

  /**
   * Register all Phase 4 tools (skills + godmode + ghost browser)
   */
  registerAll(): void {
    this.registerAllSkills();
    this.registerGodModeTools();
    this.registerGhostBrowserTools();
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createMCPSkillBridge(
  server: MCPServer,
  executor: SkillExecutor,
  registry: SkillRegistry
): MCPSkillBridge {
  return new MCPSkillBridge(server, executor, registry);
}
