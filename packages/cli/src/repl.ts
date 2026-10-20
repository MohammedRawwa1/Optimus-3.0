#!/usr/bin/env node
/**
 * MIMO 2.6 Interactive REPL — Talk to agents in real-time
 *
 * Uses actual LLM providers via ProviderExecutor when API keys are configured,
 * with real-time streaming. Falls back to simulated responses for demo mode.
 */

import * as readline from 'readline';
import {
  ModelRouter,
  ProviderExecutor,
  PROVIDER_CATALOG,
  ResourceAllocator,
  createResourceAllocator,
  CommunicationHub,
  createCommunicationHub,
  SwarmHub,
  createSwarmHub,
} from '@optimus/orchestrator';

import { globalEventBus, EventType } from '@optimus/core';

const VERSION = '0.1.0';

// =============================================================================
// LLM Provider Setup
// =============================================================================

/** Agent-specific system prompts to set the AI's role */
const AGENT_PROMPTS: Record<string, string> = {
  'coordinator-1': 'You are the Master Coordinator of a multi-agent AI swarm. You orchestrate tasks, delegate work, and coordinate cross-domain communication. Be strategic and clear.',
  'agent-alpha': 'You are a Research Agent. You excel at searching for information, analyzing data, and providing well-researched answers. Be thorough and cite your reasoning.',
  'agent-beta': 'You are a Development Agent. You write clean, tested, maintainable code. You follow best practices and design patterns. Be precise and provide code examples.',
  'agent-gamma': 'You are an Architecture Agent. You design system architecture, analyze design patterns, and ensure coherence. Be thoughtful and consider trade-offs.',
  'agent-delta': 'You are a Security Auditor. You audit code and architecture for vulnerabilities. You follow OWASP guidelines and security best practices. Be thorough and cautious.',
  'agent-epsilon': 'You are a Quality Engineer. You ensure code quality, standards compliance, and best practices. Be detailed and systematic in your reviews.',
};

/** Default model to use when none specified */
const DEFAULT_MODEL = 'gpt-4o-mini';

/** User-specified model override (set via /setmodel) */
let userModelOverride = '';

// =============================================================================
// Resource Allocator & Communication Hub
// =============================================================================

const resourceAllocator: ResourceAllocator = createResourceAllocator();
const commHub: CommunicationHub = createCommunicationHub();

// Register a built-in webhook adapter if OPTIMUS_WEBHOOK_URL is set
const webhookUrl = process.env.OPTIMUS_WEBHOOK_URL;
if (webhookUrl) {
  // Pass URL in options (4th param), not credentials (3rd param)
  const webhook = CommunicationHub.createAdapter(
    'http-webhook', 'default-webhook', {}, { webhookUrl }
  );
  commHub.registerAdapter('default-webhook', webhook);
  webhook.connect().catch(() => {});
}

// Register a custom local adapter for REPL-local messaging
const localAdapter = CommunicationHub.createAdapter('custom', 'local', {});
commHub.registerAdapter('local', localAdapter);
localAdapter.connect().catch(() => {});

// =============================================================================
// Swarm Hub
// =============================================================================

let swarmHub: SwarmHub | null = null;
let swarmRunning = false;

// =============================================================================
// Logging Middleware — subscribe to EventBus and log to console
// =============================================================================

let loggingEnabled = true;

function setupLoggingMiddleware(): void {
  // Subscribe to key event types and log them
  const logEvents: EventType[] = [
    'agent:spawned', 'agent:status-changed',
    'task:created', 'task:completed', 'task:failed', 'task:cancelled',
    'swarm:initialized',
    'system:info', 'system:error', 'system:warn',
    'brain:memory-stored', 'brain:pattern-detected',
  ];

  for (const eventType of logEvents) {
    globalEventBus.on(eventType, (event: any) => {
      if (loggingEnabled) {
        const source = event?.source || 'system';
        const data = event?.data || {};
        if (event.type === 'system:error') {
          console.log(`  [err] ${source}: ${data.message || data.error || JSON.stringify(data)}`);
        } else if (event.type === 'system:warn') {
          console.log(`  [warn] ${source}: ${data.message || JSON.stringify(data)}`);
        } else if (event.type.startsWith('agent:')) {
          if (data.action === 'spawned') {
            console.log(`  [agent] ${data.agentId}: spawned`);
          }
        } else if (event.type.startsWith('task:')) {
          console.log(`  [task] ${data.taskId}: ${event.type.slice(5)}`);
        } else if (event.type.startsWith('brain:')) {
          console.log(`  [brain] ${event.type}: ${data.entryId || data.patternCount || ''}`);
        }
      }
    });
  }
}

setupLoggingMiddleware();

// =============================================================================
// Provider Initialization
// =============================================================================

let modelRouter: ModelRouter | null = null;
let providerExecutor: ProviderExecutor | null = null;
let hasConfiguredProvider = false;

function initializeProviders(): void {
  modelRouter = new ModelRouter();

  // Auto-detect API keys from environment variables
  const envKeyMap: Record<string, string> = {
    openai: 'OPENAI_API_KEY',
    anthropic: 'ANTHROPIC_API_KEY',
    deepseek: 'DEEPSEEK_API_KEY',
    groq: 'GROQ_API_KEY',
    openrouter: 'OPENROUTER_API_KEY',
    mistral: 'MISTRAL_API_KEY',
    gemini: 'GEMINI_API_KEY',
    nvidia_nim: 'NVIDIA_NIM_API_KEY',
    cohere: 'COHERE_API_KEY',
  };

  let configuredCount = 0;

  for (const [providerId, envVar] of Object.entries(envKeyMap)) {
    const apiKey = process.env[envVar];
    if (apiKey) {
      modelRouter.registerProvider(providerId, {
        apiKey,
        baseUrl: PROVIDER_CATALOG[providerId]?.defaultBaseUrl,
      });
      configuredCount++;
    }
  }

  // Register local providers (always available)
  modelRouter.registerProvider('ollama', {
    apiKey: 'ollama',
    baseUrl: 'http://localhost:11434',
    timeout: 120000,
  });

  modelRouter.registerProvider('lmstudio', {
    apiKey: 'lm-studio',
    baseUrl: 'http://localhost:1234/v1',
    timeout: 120000,
  });

  providerExecutor = new ProviderExecutor(modelRouter);
  hasConfiguredProvider = configuredCount > 0;

  if (hasConfiguredProvider) {
    console.log(`  [providers] ${configuredCount} API providers configured`);
  }
}

// Call initialization
initializeProviders();

// =============================================================================
// REPL State
// =============================================================================

interface REPLState {
  agent: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
}

const state: REPLState = {
  agent: 'coordinator-1',
  messages: [],
};

// =============================================================================
// LLM-based Response Generation
// =============================================================================

async function generateLLMResponse(userInput: string): Promise<string> {
  if (!providerExecutor || !hasConfiguredProvider) {
    return ''; // Empty = use fallback
  }

  const systemPrompt = AGENT_PROMPTS[state.agent] || AGENT_PROMPTS['coordinator-1'];

  // Build message history (last 10 messages for context window)
  const recentMessages = state.messages.slice(-10);
  const messages = [
    { role: 'system' as const, content: systemPrompt },
    ...recentMessages.map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content })),
    { role: 'user' as const, content: userInput },
  ];  // Try configured providers in priority order (user override first if set)
    const defaultModels = [
      `openai/${DEFAULT_MODEL}`,
      `anthropic/claude-sonnet-4-20250514`,
      `deepseek/deepseek-chat`,
      `groq/llama-3.3-70b-versatile`,
      `gemini/gemini-2.0-flash`,
    ];

    const modelsToTry = userModelOverride
      ? [userModelOverride, ...defaultModels]
      : defaultModels;

  for (const model of modelsToTry) {
    try {
      const stream = providerExecutor.executeStream({
        model,
        messages,
        temperature: 0.7,
        maxTokens: 2048,
      });

      let fullContent = '';
      process.stdout.write(`  [${state.agent}] `);

      for await (const chunk of stream) {
        fullContent += chunk;
        process.stdout.write(chunk);
      }

      process.stdout.write('\n');
      return fullContent;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      // Only log for non-auth/connection errors
      if (!msg.includes('401') && !msg.includes('Authentication') && !msg.includes('ECONNREFUSED')) {
        console.error(`\n  [provider] ${msg}`);
      }
      // Continue to next model
    }
  }

  return ''; // All providers failed — use fallback
}

// =============================================================================
// Fallback Message Handler (simulated)
// =============================================================================

const FALLBACK_RESPONSES: Record<string, Record<string, string[]>> = {
  'coordinator-1': {
    greeting: ['Hello! I\'m the Master Coordinator. How can I help orchestrate your tasks today?', 'Greetings! Ready to coordinate your agent swarm.'],
    help: ['I can help you coordinate tasks across multiple agents. Try asking me to delegate a task.', 'As coordinator, I manage the entire agent lifecycle. What would you like to orchestrate?'],
    default: ['I\'ll process that request and coordinate the appropriate agents.', 'Understood. I\'m analyzing the best approach for this task.'],
  },
  'agent-alpha': {
    greeting: ['Hello! I\'m the Research Agent. I can search and analyze information for you.', 'Research Agent at your service!'],
    search: ['Let me search for that information... I found several relevant sources.', 'Searching my knowledge bases for the most recent and relevant information.'],
    code: ['I can research code patterns and best practices for your project.', 'Let me analyze the codebase documentation for relevant patterns.'],
    default: ['Interesting question. Let me research that topic thoroughly.', 'I\'ll dive into my research resources to find the answer.'],
  },
  'agent-beta': {
    greeting: ['Development Agent ready! I can write, test, and refactor code.', 'Developer mode activated. What are we building?'],
    code: ['I can write that code for you. What language and framework are you using?', 'Let me implement that feature with clean, testable code.'],
    test: ['I\'ll write comprehensive tests covering edge cases and main paths.', 'Testing is crucial. Let me set up the test suite.'],
    default: ['I\'ll tackle that development task. Let me write the implementation.', 'Development task received. I\'ll ensure quality code delivery.'],
  },
  'agent-gamma': {
    greeting: ['Architecture Agent here. I design system architecture and ensure design coherence.', 'Ready to design robust system architectures.'],
    design: ['Let me analyze the requirements and design an appropriate architecture.', 'I recommend a modular architecture with clear separation of concerns.'],
    code: ['Let me review the architecture implications of this code change.', 'I\'ll ensure this follows our architectural patterns and best practices.'],
    default: ['I\'ll analyze the architectural impact of this request.', 'Let me design a scalable solution for this requirement.'],
  },
  'agent-delta': {
    greeting: ['Security Agent on duty. I audit code and architecture for vulnerabilities.', 'Security audit ready. Let me review your codebase.'],
    security: ['I\'ve identified several security considerations. Let me detail them.', 'Running security analysis... found potential vulnerabilities to address.'],
    code: ['Let me audit this code for security issues and OWASP Top 10 compliance.', 'Security review in progress. Checking for common vulnerabilities.'],
    default: ['I\'ll assess the security implications of this request.', 'Security analysis initiated. I\'ll report any findings.'],
  },
  'agent-epsilon': {
    greeting: ['Quality Engineer here! I ensure code quality, best practices, and standards.', 'Quality check ready. Let me review your standards compliance.'],
    quality: ['I\'ll run quality metrics and ensure best practices are followed.', 'Quality analysis complete. Here are my recommendations.'],
    code: ['Let me review this for code quality, maintainability, and standards compliance.', 'Code review in progress. Checking for quality issues.'],
    default: ['I\'ll apply quality standards to this request.', 'Quality assurance review underway.'],
  },
};

function generateFallbackResponse(input: string, agent: string): string {
  const lower = input.toLowerCase();
  const agentResponses = FALLBACK_RESPONSES[agent] || FALLBACK_RESPONSES['coordinator-1'];

  let category = 'default';
  if (lower.includes('hello') || lower.includes('hi') || lower.includes('hey') || lower.includes('greet')) category = 'greeting';
  if (lower.includes('help') || lower.includes('what can') || lower.includes('?')) category = 'help';

  if (agent === 'agent-alpha' && (lower.includes('search') || lower.includes('find') || lower.includes('lookup'))) category = 'search';
  if (agent === 'agent-beta' && lower.includes('test')) category = 'test';
  if (agent === 'agent-gamma' && (lower.includes('design') || lower.includes('architect'))) category = 'design';
  if (agent === 'agent-delta' && (lower.includes('security') || lower.includes('vulnerab') || lower.includes('audit'))) category = 'security';
  if (agent === 'agent-epsilon' && (lower.includes('quality') || lower.includes('standard') || lower.includes('best practice'))) category = 'quality';
  if ((agent === 'agent-beta' || agent === 'agent-gamma' || agent === 'agent-delta' || agent === 'agent-epsilon') && (lower.includes('code') || lower.includes('write') || lower.includes('implement'))) category = 'code';

  const options = agentResponses[category] || agentResponses['default'];
  return options[Math.floor(Math.random() * options.length)];
}

function getFallbackThinking(input: string): string {
  const lower = input.toLowerCase();
  if (lower.includes('help') || lower.includes('?')) return 'Analyzing user request for assistance...';
  if (lower.includes('code') || lower.includes('write') || lower.includes('create')) return 'Processing code generation request...';
  if (lower.includes('search') || lower.includes('find') || lower.includes('lookup')) return 'Initiating search across knowledge base...';
  if (lower.includes('analyze') || lower.includes('review')) return 'Running analysis on requested subject...';
  if (lower.includes('deploy') || lower.includes('run') || lower.includes('execute')) return 'Preparing execution environment...';
  if (lower.includes('hello') || lower.includes('hi') || lower.includes('hey')) return 'Greeting user...';
  return 'Processing input through reasoning pipeline...';
}

// =============================================================================
// Message Handler
// =============================================================================

async function handleMessage(input: string): Promise<void> {
  state.messages.push({ role: 'user', content: input });

  // Try LLM first (with live streaming), fall back to simulated
  if (hasConfiguredProvider) {
    const thinkingMsgs = [
      'Analyzing your request through neural pipeline...',
      'Consulting knowledge bases and training data...',
      'Synthesizing response from multiple reasoning paths...',
    ];
    const thinkingMsg = thinkingMsgs[Math.floor(Math.random() * thinkingMsgs.length)];
    console.log(`  [thinking] ${thinkingMsg}`);

    const response = await generateLLMResponse(input);
    if (response) {
      state.messages.push({ role: 'assistant', content: response });
      return;
    }

    // Provider failed — fall through to simulated
    console.log('  [provider] All providers unavailable, using simulated response');
  }

  // Fallback: simulated response
  console.log(`  [thinking] ${getFallbackThinking(input)}`);
  await new Promise((resolve) => setTimeout(resolve, 300 + Math.random() * 700));
  const response = generateFallbackResponse(input, state.agent);
  console.log(`  [${state.agent}] ${response}`);
  state.messages.push({ role: 'assistant', content: response });
}

// =============================================================================
// Command Handlers
// =============================================================================

const handlers: Record<string, (args: string[]) => Promise<void>> = {
  help: async () => {
    console.log(`
  MIMO 2.6 Interactive Shell v${VERSION}

  Commands:
    /help                  Show this help
    /agent <name>          Switch to a different agent
    /agents                List available agents
    /setmodel <provider/model>  Set LLM model (e.g., openai/gpt-4o-mini)
    /tools                 List available tools
    /status                Show system status (incl. resources & comms)
    /swarm [start|stop|status]  Manage the agent swarm
    /task create <description>   Create a new task
    /task list                   List all tasks
    /task status <id>            Show task details
    /task cancel <id>            Cancel a task
    /resources             Show resource pool allocation status
    /resources allocate <type> <amount>  Allocate resources to current agent
    /resources release <id>             Release a resource allocation
    /comms                 Show communication adapter status
    /comms send <adapter> <channel> <msg>  Send message via adapter
    /comms register <type> <name>        Register a new adapter
    /clear                 Clear the screen
    /context               Show current conversation context
    /api                   Show API provider configuration status
    /logging [on|off]      Toggle system event logging
    /exit, /quit           Exit the shell

  Agents:
    coordinator-1   Master Coordinator
    agent-alpha     Research Agent
    agent-beta      Development Agent
    agent-gamma     Architecture Agent
    agent-delta     Security Auditor
    agent-epsilon   Quality Engineer

  Providers: ${hasConfiguredProvider ? 'API-configured (live)' : 'Simulated (no API keys detected)'}
  Type any message to chat with the current agent.
`);
  },

  agent: async (args) => {
    const name = args[0];
    if (!name) {
      console.log(`  Current agent: ${state.agent}`);
      return;
    }
    const validAgents = ['coordinator-1', 'agent-alpha', 'agent-beta', 'agent-gamma', 'agent-delta', 'agent-epsilon'];
    if (validAgents.includes(name)) {
      state.agent = name;
      console.log(`  Switched to agent: ${name}`);
    } else {
      console.log(`  Unknown agent: ${name}. Try: ${validAgents.join(', ')}`);
    }
  },

  agents: async () => {
    const providerStatus = hasConfiguredProvider ? 'live' : 'simulated';
    console.log(`
  Available Agents (mode: ${providerStatus}):
    coordinator-1   Master Coordinator    (core)        [idle]
    agent-alpha     Research Agent        (research)    [idle]
    agent-beta      Development Agent     (engineering) [idle]
    agent-gamma     Architecture Agent    (engineering) [idle]
    agent-delta     Security Auditor      (security)    [idle]
    agent-epsilon   Quality Engineer      (quality)     [idle]
`);
  },

  setmodel: async (args) => {
    const model = args.join('/') || args[0];
    if (model) {
      const parts = model.split('/');
      if (parts.length === 2) {
        // Prepend user's chosen model to the try list so it's tried first
        userModelOverride = model;
        console.log(`  Model set: ${model} (will be tried first)`);
      } else {
        console.log(`  Usage: /setmodel <provider>/<model> (e.g., openai/gpt-4o-mini)`);
      }
    }
  },

  tools: async () => {
    console.log(`
  Available System Tools:
    list_tools      List all available tools
    search_tools    Search for tools by name/description
    echo            Echo back input (testing)

  To add custom tools, use the ToolRegistry API.
`);
  },

  status: async () => {
    const configuredProviders = modelRouter?.listConfiguredProviders() || [];

    // Resource health
    const resourceHealth = resourceAllocator.getHealth();
    const pools = resourceAllocator.getPoolStatus();
    const poolLine = pools.map(
      (p) => `${p.type}=${p.allocated}/${p.total}${p.unit}`
    ).join(', ');

    // Comms health
    const adapters = commHub.listAdapters();
    const adapterHealth = commHub.getHealth();
    const commsLine = adapterHealth.map(
      (h) => `${h.name}:${h.status}(${h.messagesSent} sent)`
    ).join(', ') || 'none registered';

    // Swarm status
    const swarmState = swarmRunning ? 'Running' : 'Stopped';
    const agentCount = swarmHub ? swarmHub.getAgentRegistry().listAgents().length : 0;
    const taskCount = swarmHub ? swarmHub.getTaskOrchestrator().listTasks().length : 0;

    console.log(`
  MIMO 2.6 v${VERSION} — Status

  Swarm:         ${swarmState}
  Agents:        ${agentCount}/6 registered
  Active Agent:  ${state.agent}
  Tasks:         ${taskCount} total
  Messages:      ${state.messages.length}
  AI Mode:       ${hasConfiguredProvider ? 'LIVE (API)' : 'SIMULATED (fallback)'}
  Providers:     ${configuredProviders.length > 0 ? configuredProviders.join(', ') : 'none detected'}
  ${configuredProviders.length > 0 ? '' : '  Set OPENAI_API_KEY env var for live responses!'}
  Logging:       ${loggingEnabled ? 'on' : 'off'}
  Resources:     ${resourceHealth.healthy ? 'healthy' : '⚠ at risk'} | ${poolLine}
  Comms:         ${adapters.length} adapter(s) | ${commsLine}
  `);
  },

  clear: async () => {
    console.clear();
    console.log(`  MIMO 2.6 Interactive Shell v${VERSION} — Type /help for commands\n`);
  },

  context: async () => {
    if (state.messages.length === 0) {
      console.log('  No messages in current context.');
      return;
    }
    // Show last 10 messages
    const recent = state.messages.slice(-10);
    console.log(`  Context (${state.messages.length} messages, showing last ${recent.length}):`);
    for (const msg of recent) {
      const prefix = msg.role === 'user' ? 'You' : state.agent;
      const truncated = msg.content.length > 80 ? msg.content.slice(0, 80) + '...' : msg.content;
      console.log(`    [${prefix}] ${truncated}`);
    }
  },

  api: async () => {
    console.log(`\n  API Provider Configuration:\n`);
    for (const [providerId, desc] of Object.entries(PROVIDER_CATALOG)) {
      const envVar = desc.credentialEnv || '(static)';
      const isConfigured = !!modelRouter?.listConfiguredProviders().includes(providerId);
      const status = isConfigured ? '✅ configured' : '❌ not set';
      console.log(`    ${providerId.padEnd(14)} ${desc.displayName.padEnd(22)} ${status}`);
      console.log(`    ${' '.repeat(14)} Env var: ${envVar}`);
      if (!isConfigured && desc.credentialUrl) {
        console.log(`    ${' '.repeat(14)} Get key: ${desc.credentialUrl}`);
      }
      console.log();
    }
  },

  swarm: async (args) => {
    const subCmd = args[0]?.toLowerCase() || 'status';

    switch (subCmd) {
      case 'start': {
        if (swarmRunning) {
          console.log('  Swarm already running.');
          return;
        }
        if (!swarmHub) {
          swarmHub = createSwarmHub();
          await swarmHub.initialize();
        }
        await swarmHub.start();
        await swarmHub.spawnAllAgents();
        swarmRunning = true;
        console.log('  ✅ Swarm started with 6 agents registered');
        break;
      }
      case 'stop': {
        if (!swarmRunning) {
          console.log('  Swarm not running.');
          return;
        }
        await swarmHub!.stop();
        swarmRunning = false;
        console.log('  ✅ Swarm stopped');
        break;
      }
      case 'status':
      default: {
        if (!swarmHub || !swarmRunning) {
          console.log('  Swarm: Stopped (use /swarm start to launch)');
          return;
        }
        const metrics = swarmHub.getMetrics();
        const agents = swarmHub.getAgentRegistry().listAgents();
        const tasks = swarmHub.getTaskOrchestrator();
        const taskList = tasks.listTasks();
        console.log(`\n  Swarm Status: Running`);
        console.log(`  Agents:       ${agents.length} registered`);
        for (const a of agents) {
          console.log(`    ${a.id.padEnd(16)} [${a.status}] tasks:${a.metrics.tasksCompleted}/${a.metrics.tasksFailed}`);
        }
        console.log(`  Tasks:        ${metrics.totalTasks} total, ${metrics.completedTasks} completed, ${metrics.failedTasks} failed`);
        if (taskList.length > 0) {
          console.log(`  Recent:`);
          for (const t of taskList.slice(-5)) {
            const st = tasks.getTaskStatus(t.id);
            console.log(`    ${t.id.slice(0, 18).padEnd(20)} ${(st || 'pending').padEnd(10)} ${t.title.slice(0, 40)}`);
          }
        }
        console.log(`  Utilization:  ${(metrics.agentUtilization * 100).toFixed(0)}%\n`);
        break;
      }
    }
  },

  task: async (args) => {
    if (args.length === 0) {
      console.log('  Usage: /task create|list|status|cancel [args]');
      return;
    }

    if (!swarmRunning || !swarmHub) {
      console.log('  Swarm not running. Use /swarm start first to launch agents.');
      return;
    }

    const subCmd = args[0].toLowerCase();
    const orchestrator = swarmHub.getTaskOrchestrator();

    switch (subCmd) {
      case 'create': {
        const title = args.slice(1).join(' ') || 'untitled task';
        const result = await swarmHub.submitTask({
          type: 'generic',
          title,
          description: title,
          priority: 'normal',
          input: { source: 'repl', timestamp: new Date().toISOString() },
          requiredCapabilities: [],
          parentTask: undefined,
          subtasks: [],
          metadata: {},
          timeout: 30000,
        });
        if (result.success) {
          console.log(`  ✅ Task created: ${result.value.id}`);
        } else {
          console.log(`  ❌ ${result.error?.message}`);
        }
        break;
      }
      case 'list': {
        const tasks = orchestrator.listTasks();
        if (tasks.length === 0) {
          console.log('  No tasks.');
        } else {
          console.log(`\n  Tasks (${tasks.length}):`);
          for (const t of tasks) {
            const status = orchestrator.getTaskStatus(t.id);
            console.log(`    ${t.id.slice(0, 20).padEnd(22)} ${(status || 'pending').padEnd(10)} ${t.title.slice(0, 45)}`);
          }
          console.log();
        }
        break;
      }
      case 'status': {
        const taskId = args[1];
        if (!taskId) { console.log('  Usage: /task status <task-id>'); return; }
        const task = orchestrator.getTask(taskId);
        const result = orchestrator.getTaskResult(taskId);
        if (task) {
          console.log(`\n  Task: ${taskId}`);
          console.log(`  Title:    ${task.title}`);
          console.log(`  Status:   ${orchestrator.getTaskStatus(taskId)}`);
          console.log(`  Priority: ${task.priority}`);
          console.log(`  Created:  ${task.createdAt}`);
          if (task.assignedAgent) console.log(`  Agent:    ${task.assignedAgent}`);
          if (result) console.log(`  Result:   ${result.status} (${result.metrics.executionTime}ms)`);
          console.log();
        } else {
          console.log(`  Task not found: ${taskId}`);
        }
        break;
      }
      case 'cancel': {
        const taskId = args[1];
        if (!taskId) { console.log('  Usage: /task cancel <task-id>'); return; }
        await orchestrator.cancelTask(taskId);
        console.log(`  ✅ Cancelled: ${taskId}`);
        break;
      }
      default:
        console.log(`  Unknown subcommand: ${subCmd}. Try: create, list, status, cancel`);
    }
  },

  logging: async (args) => {
    const val = args[0]?.toLowerCase();
    if (val === 'on') { loggingEnabled = true; console.log('  Logging enabled'); }
    else if (val === 'off') { loggingEnabled = false; console.log('  Logging disabled'); }
    else console.log(`  Logging: ${loggingEnabled ? 'on' : 'off'} (use /logging on|off)`);
  },

  resources: async (args) => {
    if (args.length === 0) {
      // Show resource pool status
      const pools = resourceAllocator.getPoolStatus();
      const health = resourceAllocator.getHealth();
      const allocations = resourceAllocator.getAllocations();

      console.log(`\n  Resource Pool Status (${health.healthy ? '✅ healthy' : '⚠ pools at risk'}):\n`);

      for (const pool of pools) {
        const barLen = 20;
        const used = Math.round((pool.allocated / pool.total) * barLen);
        const bar = '█'.repeat(Math.min(used, barLen)).padEnd(barLen, '░');
        const pct = ((pool.allocated / pool.total) * 100).toFixed(1);
        console.log(`    ${pool.type.padEnd(12)} ${bar} ${pool.allocated}/${pool.total} ${pool.unit} (${pct}%)`);
      }

      if (allocations.length > 0) {
        console.log(`\n  Active Allocations:`);
        for (const alloc of allocations) {
          const expires = alloc.expiresAt
            ? ` expires ${new Date(alloc.expiresAt).toLocaleTimeString()}`
            : ' no expiry';
          console.log(`    ${alloc.id.slice(0, 16)}.. | ${alloc.agentId.padEnd(14)} | ${alloc.type.padEnd(10)} ${alloc.amount} ${alloc.unit} | priority ${alloc.priority}${expires}`);
        }
      }

      console.log(`\n  Strategy: ${resourceAllocator.getHealth().utilizationPercent.toFixed(0)}% utilization\n`);
      return;
    }

    const subCmd = args[0].toLowerCase();

    if (subCmd === 'allocate' && args.length >= 3) {
      const type = args[1] as any;
      const amount = parseInt(args[2], 10);
      const validTypes = ['compute', 'memory', 'tokens', 'concurrency', 'storage'];

      if (!validTypes.includes(type)) {
        console.log(`  Invalid resource type: ${type}. Valid: ${validTypes.join(', ')}`);
        return;
      }
      if (isNaN(amount) || amount <= 0) {
        console.log('  Amount must be a positive number');
        return;
      }

      const result = await resourceAllocator.allocate({
        agentId: state.agent,
        type,
        amount,
        priority: 7,
        tags: ['repl-request'],
      });

      if (result.success) {
        console.log(`  ✅ Allocated ${amount} ${type} to ${state.agent}`);
      } else {
        console.log(`  ❌ Allocation failed: ${result.error?.message}`);
      }
      return;
    }

    if (subCmd === 'release' && args.length >= 2) {
      const allocId = args[1];
      const result = resourceAllocator.release(allocId);
      if (result.success) {
        console.log(`  ✅ Released allocation: ${allocId}`);
      } else {
        console.log(`  ❌ Release failed: ${result.error?.message}`);
      }
      return;
    }

    console.log(`
  Usage:
    /resources                                 Show pool status
    /resources allocate <type> <amount>        Allocate resources
    /resources release <id>                    Release an allocation

  Resource types: compute (cores), memory (mb), tokens, concurrency (slots), storage (gb)
  `);
  },

  comms: async (args) => {
    if (args.length === 0) {
      // Show communication adapter status
      const adapters = commHub.listAdapters();
      const health = commHub.getHealth();

      if (adapters.length === 0) {
        console.log('  No communication adapters registered.');
        console.log('  Use /comms register <type> <name> to add one.');
        return;
      }

      console.log(`\n  Communication Adapters (${adapters.length} registered):\n`);
      for (const h of health) {
        const statusIcon = h.status === 'connected' ? '✅' : h.status === 'error' ? '❌' : '⏸';
        const uptime = h.uptime > 60000
          ? `${(h.uptime / 60000).toFixed(1)}m`
          : `${(h.uptime / 1000).toFixed(0)}s`;
        console.log(`    ${statusIcon} ${h.name.padEnd(20)} ${h.status.padEnd(14)} sent:${h.messagesSent} recv:${h.messagesReceived} uptime:${uptime}`);
        if (h.lastError) console.log(`       last error: ${h.lastError}`);
      }

      const history = commHub.getHistory(5);
      if (history.length > 0) {
        console.log(`\n  Recent Messages (last ${history.length}):`);
        for (const msg of history) {
          const truncated = msg.content.length > 60 ? msg.content.slice(0, 60) + '...' : msg.content;
          console.log(`    [${msg.source}] #${msg.channel}: ${truncated}`);
        }
      }
      console.log();
      return;
    }

    const subCmd = args[0].toLowerCase();

    if (subCmd === 'send' && args.length >= 3) {
      const adapterName = args[1];
      const channel = args[2];
      const message = args.slice(3).join(' ') || '(empty message)';

      const result = await commHub.send(adapterName, channel, message);
      if (result.success) {
        console.log(`  ✅ Message sent via ${adapterName} to #${channel}`);
      } else {
        console.log(`  ❌ Send failed: ${result.error?.message}`);
      }
      return;
    }

    if (subCmd === 'register' && args.length >= 2) {
      const type = args[1];
      const name = args[2] || type;
      const validTypes = ['slack', 'discord', 'http-webhook', 'email', 'custom'];

      if (!validTypes.includes(type)) {
        console.log(`  Invalid adapter type: ${type}. Valid: ${validTypes.join(', ')}`);
        return;
      }

      try {
        const adapter = CommunicationHub.createAdapter(type as any, name, {});
        commHub.registerAdapter(name, adapter);

        if (type === 'custom') {
          // For custom adapters, try to connect immediately
          await adapter.connect();
          console.log(`  ✅ Registered and connected custom adapter: ${name}`);
        } else {
          console.log(`  ✅ Registered ${type} adapter: ${name}`);
          console.log(`  Note: Set credentials via env vars or adapter config to connect.`);
        }
      } catch (err: unknown) {
        console.log(`  ❌ Registration failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    console.log(`
  Usage:
    /comms                                    Show adapter status
    /comms send <adapter> <channel> <msg>     Send message
    /comms register <type> <name>             Register a new adapter

  Adapter types: slack, discord, http-webhook, email, custom
  `);
  },

  exit: async () => {
    // Graceful shutdown: stop swarm, disconnect comms, release resources
    if (swarmRunning && swarmHub) {
      await swarmHub.stop();
    }
    await commHub.disconnectAll();
    console.log('  Goodbye!');
    process.exit(0);
  },

  quit: async () => {
    await handlers.exit([]);
  },
};

// =============================================================================
// REPL Main Loop
// =============================================================================

const BANNER = `
  ╔══════════════════════════════════════════════════════╗
  ║              MIMO 2.6 Interactive Shell              ║
  ║     Next-Generation Multi-Agent Orchestration         ║
  ║              v${VERSION.padEnd(27)}║
  ╚══════════════════════════════════════════════════════╝

  AI Mode: ${hasConfiguredProvider ? 'LIVE (API providers detected)' : 'SIMULATED (set OPENAI_API_KEY for live AI)'}
  Agent:   ${state.agent}
  Type /help for commands, or just start chatting!
`;

export async function startREPL(options?: { prompt?: string }): Promise<void> {
  console.log(BANNER);

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: options?.prompt || `  🤖 ${state.agent}> `,
    terminal: true,
  });

  rl.prompt();

  rl.on('line', async (line) => {
    const input = line.trim();

    if (!input) {
      rl.prompt();
      return;
    }

    if (input.startsWith('/')) {
      // Command handling
      const parts = input.slice(1).split(/\s+/);
      const cmd = parts[0].toLowerCase();
      const args = parts.slice(1);

      if (handlers[cmd]) {
        await handlers[cmd](args);
      } else {
        console.log(`  Unknown command: ${cmd}. Type /help for available commands.`);
      }
    } else {
      // Chat message — try LLM first, fall back to simulated
      await handleMessage(input);
    }

    // Update prompt with current agent
    (rl as any)._prompt = `  🤖 ${state.agent}> `;
    rl.prompt();
  });

  rl.on('close', () => {
    console.log('\n  Goodbye!');
    process.exit(0);
  });
}

// Allow direct invocation
const isMain = process.argv[1]?.includes('repl');
if (isMain) {
  startREPL().catch(console.error);
}
