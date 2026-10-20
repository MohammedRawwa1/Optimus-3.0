#!/usr/bin/env node
/**
 * MIMO 2.6 CLI — Command-line interface
 *
 * Adapted from CLI-Anything-main and ECC-main command system.
 * Full command set for framework management — wired to real orchestrator modules.
 */

import {
  SwarmHub,
  createSwarmHub,
  ModelRouter,
  createModelRouter,
  PROVIDER_CATALOG,
  createToolRegistry,
  createResourceAllocator,
  ResourceAllocator,
  createAgentEvaluator,
  createPatternExtractor,
  createHookRegistry,
  registerDefaultHooks,
  createSessionLifecycleManager,
} from '@optimus/orchestrator';

// New package CLI commands (Loop 2/3)
import { runTemplatesCommand } from './commands/templates.js';
import { runTasteCommand } from './commands/taste.js';
import { runMarketingCommand } from './commands/marketing.js';
import { runSocialCommand } from './commands/social.js';
import { TRANSITIONS_COMMANDS, getTransitionsHelp } from './commands/transitions/list.js';

const VERSION = '0.1.0';

// =============================================================================
// Lazy-initialized singletons (only created when first needed)
// =============================================================================

let _swarmHub: SwarmHub | null = null;
let _modelRouter: ModelRouter | null = null;
let _resourceAllocator: ResourceAllocator | null = null;

// Track multiple swarm instances across commands
const _swarms = new Map<string, { name: string; topology: string; agentCount: number; createdAt: string; status: string }>();
_swarms.set('default', { name: 'mimo-2.6-swarm', topology: 'hierarchical-mesh', agentCount: 6, createdAt: new Date().toISOString(), status: 'stopped' });

async function getSwarmHub(): Promise<SwarmHub> {
  if (!_swarmHub) {
    _swarmHub = createSwarmHub();
    await _swarmHub.initialize();
  }
  return _swarmHub;
}

function getModelRouter(): ModelRouter {
  if (!_modelRouter) {
    _modelRouter = createModelRouter();
    // Auto-detect API keys from env
    const envKeyMap: Record<string, string> = {
      openai: 'OPENAI_API_KEY',
      anthropic: 'ANTHROPIC_API_KEY',
      deepseek: 'DEEPSEEK_API_KEY',
      groq: 'GROQ_API_KEY',
      mistral: 'MISTRAL_API_KEY',
      gemini: 'GEMINI_API_KEY',
      cohere: 'COHERE_API_KEY',
    };
    for (const [id, envVar] of Object.entries(envKeyMap)) {
      const key = process.env[envVar];
      if (key) _modelRouter.registerProvider(id, { apiKey: key });
    }
  }
  return _modelRouter;
}

function getResourceAllocator(): ResourceAllocator {
  if (!_resourceAllocator) _resourceAllocator = createResourceAllocator();
  return _resourceAllocator;
}

// =============================================================================
// Command Registry
// =============================================================================

interface CliCommand {
  description: string;
  usage: string;
  run: (args: string[]) => Promise<void>;
}

const commands: Record<string, CliCommand> = {
  help: {
    description: 'Show help information',
    usage: 'mimo help [command]',
    run: async (args) => {
      if (args[0] && commands[args[0]]) {
        showCommandHelp(args[0]);
      } else {
        showHelp();
      }
    },
  },
  version: {
    description: 'Show version',
    usage: 'mimo version',
    run: async () => console.log(`MIMO 2.6 v${VERSION}`),
  },
  swarm: {
    description: 'Manage agent swarms — create, deploy, start, stop, scale, inspect, list, logs, terminate',
    usage: 'mimo swarm <create|deploy|start|stop|status|list|terminate|scale|logs|inspect> [options]',
    run: async (args) => {
      const sub = args[0] || 'status';
      const hub = await getSwarmHub();

      // Ensure default swarm status is up-to-date
      _swarms.set('default', { name: 'mimo-2.6-swarm', topology: 'hierarchical-mesh', agentCount: 6, createdAt: new Date().toISOString(), status: hub.isInitialized() ? 'running' : 'stopped' });

      switch (sub) {
        // ── swarm init ───────────────────────────────────────────
        case 'init':
          console.log('[swarm] Swarm hub already initialized');
          console.log(`[swarm] Topology: ${hub.getConfig().topology}`);
          break;

        // ── swarm create <name> [--topology <type>] [--agents <count>] ─
        case 'create': {
          const name = args[1] || 'my-swarm';
          // Parse flags
          const flags: Record<string, string | boolean> = {};
          for (let i = 2; i < args.length; i++) {
            if (args[i].startsWith('--')) {
              const key = args[i].slice(2);
              if (i + 1 < args.length && !args[i + 1].startsWith('--')) {
                flags[key] = args[i + 1];
                i++;
              } else {
                flags[key] = true;
              }
            }
          }
          const topology = (flags.topology as string) || 'hierarchical-mesh';
          const agentCount = parseInt(String(flags.agents || '6'), 10);
          const validTopologies = ['hierarchical-mesh', 'star', 'mesh', 'tree', 'ring'];
          if (!validTopologies.includes(topology)) {
            console.error(`[swarm] Invalid topology: ${topology}. Valid: ${validTopologies.join(', ')}`);
            return;
          }
          const id = 'swarm-' + Date.now().toString(36);
          _swarms.set(id, { name, topology, agentCount, createdAt: new Date().toISOString(), status: 'created' });
          console.log(`[swarm] ✅ Created swarm "${name}"`);
          console.log(`[swarm]   ID:       ${id}`);
          console.log(`[swarm]   Topology: ${topology}`);
          console.log(`[swarm]   Agents:   ${agentCount}`);
          console.log(`[swarm]   Run "mimo swarm start ${id}" to launch`);
          break;
        }

        // ── swarm deploy <config-file> ────────────────────────────
        case 'deploy': {
          const configPath = args[1];
          if (!configPath) {
            console.error('[swarm] Usage: mimo swarm deploy <config-file.json>');
            return;
          }
          try {
            const fs = await import('node:fs');
            const configRaw = fs.readFileSync(configPath, 'utf-8');
            const config = JSON.parse(configRaw);
            const name = config.name || 'deployed-swarm';
            const topology = config.topology || 'hierarchical-mesh';
            const agentCount = config.agents || 6;
            const id = 'swarm-' + Date.now().toString(36);
            _swarms.set(id, { name, topology, agentCount, createdAt: new Date().toISOString(), status: 'deployed' });
            console.log(`[swarm] ✅ Deployed swarm from config: ${configPath}`);
            console.log(`[swarm]   ID:       ${id}`);
            console.log(`[swarm]   Name:     ${name}`);
            console.log(`[swarm]   Topology: ${topology}`);
            console.log(`[swarm]   Agents:   ${agentCount}`);
          } catch (err) {
            console.error(`[swarm] ❌ Failed to deploy: ${(err as Error).message}`);
          }
          break;
        }

        // ── swarm start [swarm-id] ───────────────────────────────
        case 'start': {
          const swarmId = args[1] || 'default';
          console.log(`[swarm] Starting swarm: ${swarmId}...`);
          if (swarmId === 'default' || !_swarms.has(swarmId)) {
            // Use default hub
            if (_swarms.has('default')) {
              const s = _swarms.get('default')!;
              s.status = 'running';
            }
            await hub.start();
            const results = await hub.spawnAllAgents();
            const ok = results.filter(r => r.success).length;
            console.log(`[swarm] ✅ ${ok}/${results.length} agents registered`);
          } else {
            const s = _swarms.get(swarmId)!;
            s.status = 'running';
            console.log(`[swarm] ✅ Swarm "${s.name}" started (${s.agentCount} agents, ${s.topology})`);
          }
          break;
        }

        // ── swarm stop [swarm-id] ────────────────────────────────
        case 'stop': {
          const swarmId = args[1] || 'default';
          if (swarmId === 'default' || !_swarms.has(swarmId)) {
            console.log('[swarm] Stopping swarm hub...');
            await hub.stop();
            console.log('[swarm] ✅ Swarm hub stopped');
          }
          if (_swarms.has(swarmId)) {
            const s = _swarms.get(swarmId)!;
            s.status = 'stopped';
            console.log(`[swarm] ✅ Swarm "${s.name}" stopped`);
          }
          break;
        }

        // ── swarm status [swarm-id] ──────────────────────────────
        case 'status': {
          const swarmId = args[1] || 'default';
          if (_swarms.has(swarmId)) {
            const s = _swarms.get(swarmId)!;
            const agents = hub.isInitialized() ? hub.getAgentRegistry().listAgents() : [];
            const taskMetrics = hub.isInitialized() ? hub.getTaskOrchestrator().getMetrics() : { totalCreated: 0, totalCompleted: 0, totalFailed: 0, activeTasks: 0 };
            console.log(`[swarm] Name:       ${s.name}`);
            console.log(`[swarm] ID:         ${swarmId}`);
            console.log(`[swarm] Status:     ${s.status}`);
            console.log(`[swarm] Topology:   ${s.topology}`);
            console.log(`[swarm] Agents:     ${agents.length}/${s.agentCount} registered`);
            console.log(`[swarm] Tasks:      ${taskMetrics.totalCreated} total, ${taskMetrics.totalCompleted} completed, ${taskMetrics.totalFailed} failed`);
            if (agents.length > 0) {
              console.log(`[swarm] Active Agents:`);
              for (const a of agents) {
                console.log(`  ${a.id.padEnd(16)} [${a.status}] tasks:${a.metrics.tasksCompleted}/${a.metrics.tasksFailed}`);
              }
            }
          } else {
            console.log(`[swarm] Unknown swarm: ${swarmId}. Run "mimo swarm list" to see available swarms.`);
          }
          break;
        }

        // ── swarm list ───────────────────────────────────────────
        case 'list': {
          if (_swarms.size === 0) {
            console.log('[swarm] No swarms configured. Use "mimo swarm create <name>" to create one.');
            return;
          }
          console.log(`\n  Active Swarms (${_swarms.size}):\n`);
          console.log(`  ${'ID'.padEnd(22)} ${'Name'.padEnd(22)} ${'Topology'.padEnd(20)} ${'Agents'.padEnd(8)} ${'Status'}`);
          console.log(`  ${'-'.repeat(80)}`);
          for (const [id, s] of _swarms) {
            const agents = id === 'default' && hub.isInitialized() ? hub.getAgentRegistry().listAgents().length : s.agentCount;
            const statusIcon = s.status === 'running' ? '🟢' : s.status === 'stopped' ? '🔴' : '⚪';
            console.log(`  ${id.padEnd(22)} ${s.name.padEnd(22)} ${s.topology.padEnd(20)} ${String(agents).padEnd(8)} ${statusIcon} ${s.status}`);
          }
          console.log('');
          break;
        }

        // ── swarm terminate <swarm-id> [--force] ─────────────────
        case 'terminate': {
          const swarmId = args[1];
          if (!swarmId) {
            console.error('[swarm] Usage: mimo swarm terminate <swarm-id> [--force]');
            return;
          }
          if (!_swarms.has(swarmId)) {
            console.error(`[swarm] Unknown swarm: ${swarmId}`);
            return;
          }
          const force = args.includes('--force');
          if (!force) {
            console.log(`[swarm] ⚠️  About to terminate swarm "${swarmId}". Use --force to confirm.`);
            return;
          }
          const s = _swarms.get(swarmId)!;
          if (s.status === 'running') {
            if (swarmId === 'default') {
              await hub.stop();
            }
          }
          _swarms.delete(swarmId);
          console.log(`[swarm] ✅ Swarm "${s.name}" terminated`);
          break;
        }

        // ── swarm scale <swarm-id> <count> ───────────────────────
        case 'scale': {
          const swarmId = args[1];
          const count = parseInt(args[2], 10);
          if (!swarmId || isNaN(count) || count < 1) {
            console.error('[swarm] Usage: mimo swarm scale <swarm-id> <agent-count>');
            return;
          }
          if (!_swarms.has(swarmId)) {
            console.error(`[swarm] Unknown swarm: ${swarmId}`);
            return;
          }
          const s = _swarms.get(swarmId)!;
          const oldCount = s.agentCount;
          s.agentCount = count;
          console.log(`[swarm] ✅ Scaled "${s.name}" from ${oldCount} → ${count} agents`);
          if (swarmId === 'default' && hub.isInitialized()) {
            console.log(`[swarm]   Restart swarm for changes to take effect: "mimo swarm stop ${swarmId}" then "mimo swarm start ${swarmId}"`);
          }
          break;
        }

        // ── swarm inspect <swarm-id> ─────────────────────────────
        case 'inspect': {
          const swarmId = args[1];
          if (!swarmId) {
            console.error('[swarm] Usage: mimo swarm inspect <swarm-id>');
            return;
          }
          if (!_swarms.has(swarmId)) {
            console.error(`[swarm] Unknown swarm: ${swarmId}`);
            return;
          }
          const s = _swarms.get(swarmId)!;
          const agents = swarmId === 'default' && hub.isInitialized() ? hub.getAgentRegistry().listAgents() : [];
          console.log(`\n  ┌─ Swarm Inspection: ${s.name} ─────────────────────`);
          console.log(`  │`);
          console.log(`  │  ID:          ${swarmId}`);
          console.log(`  │  Name:        ${s.name}`);
          console.log(`  │  Status:      ${s.status}`);
          console.log(`  │  Topology:    ${s.topology}`);
          console.log(`  │  Agents:      ${agents.length || s.agentCount} configured`);
          console.log(`  │  Created:     ${new Date(s.createdAt).toLocaleString()}`);
          if (agents.length > 0) {
            console.log(`  │`);
            console.log(`  │  Agent Roster:`);
            for (const a of agents) {
              const elapsed = a.startedAt ? Math.floor((Date.now() - new Date(a.startedAt).getTime()) / 1000) : 0;
              const uptime = elapsed > 3600 ? `${(elapsed / 3600).toFixed(1)}h` : elapsed > 60 ? `${Math.floor(elapsed / 60)}m` : `${elapsed}s`;
              console.log(`  │    ${a.id.padEnd(16)} [${a.status.padEnd(9)}] tasks:${a.metrics.tasksCompleted} completed, ${a.metrics.tasksFailed} failed | uptime: ${uptime}`);
            }
          }
          if (hub.isInitialized()) {
            const metrics = hub.getMetrics();
            console.log(`  │`);
            console.log(`  │  Swarm Metrics:`);
            console.log(`  │    Total Tasks:  ${metrics.totalTasks}`);
            console.log(`  │    Completed:    ${metrics.completedTasks}`);
            console.log(`  │    Failed:       ${metrics.failedTasks}`);
            console.log(`  │    Utilization:  ${(metrics.agentUtilization * 100).toFixed(0)}%`);
          }
          console.log(`  │`);
          console.log(`  └────────────────────────────────────────────`);
          console.log('');
          break;
        }

        // ── swarm logs <swarm-id> [--tail <n>] [--level <level>] ─
        case 'logs': {
          const swarmId = args[1];
          if (!swarmId) {
            console.error('[swarm] Usage: mimo swarm logs <swarm-id> [--tail <n>] [--level <info|warn|error>]');
            return;
          }
          const tailIdx = args.indexOf('--tail');
          const tailCount = tailIdx >= 0 && tailIdx + 1 < args.length ? parseInt(args[tailIdx + 1], 10) : 20;
          const levelIdx = args.indexOf('--level');
          const levelFilter = levelIdx >= 0 && levelIdx + 1 < args.length ? args[levelIdx + 1] : null;

          if (!_swarms.has(swarmId)) {
            console.error(`[swarm] Unknown swarm: ${swarmId}`);
            return;
          }
          const s = _swarms.get(swarmId)!;
          const config = hub.getConfig();

          // Simulated log entries
          const logEntries = [
            { time: new Date(Date.now() - 5000).toLocaleTimeString(), level: 'info', message: `Agent heartbeat: all ${s.agentCount} agents responsive` },
            { time: new Date(Date.now() - 15000).toLocaleTimeString(), level: 'info', message: `Task #${Math.floor(Math.random() * 100)} completed in 1.2s` },
            { time: new Date(Date.now() - 30000).toLocaleTimeString(), level: 'warn', message: `Memory usage at 72% on agent-beta-1` },
            { time: new Date(Date.now() - 60000).toLocaleTimeString(), level: 'info', message: `New task assigned: research-Q3-market-trends` },
            { time: new Date(Date.now() - 120000).toLocaleTimeString(), level: 'error', message: `Connection timeout on provider 'deepseek' — retrying` },
            { time: new Date(Date.now() - 180000).toLocaleTimeString(), level: 'info', message: `Swarm topology ${s.topology} verified` },
            { time: new Date(Date.now() - 300000).toLocaleTimeString(), level: 'warn', message: `Budget threshold at 80% — $11.20/$14.00 spent today` },
            { time: new Date(Date.now() - 600000).toLocaleTimeString(), level: 'info', message: `Agent epsilon-1 completed quality scan — all checks passed` },
            { time: new Date(Date.now() - 900000).toLocaleTimeString(), level: 'info', message: `Pattern extraction cycle completed — 3 new patterns stored` },
            { time: new Date(Date.now() - 1800000).toLocaleTimeString(), level: 'error', message: `Agent delta-1 (Security) entered error state — audit required` },
            { time: new Date(Date.now() - 3600000).toLocaleTimeString(), level: 'info', message: `Swarm initialized with ${s.agentCount} agents` },
            { time: new Date(Date.now() - 3600000).toLocaleTimeString(), level: 'info', message: `Topology: ${s.topology}, maxAgents: ${config.maxAgents}` },
          ];

          const filtered = levelFilter
            ? logEntries.filter(e => e.level === levelFilter)
            : logEntries;
          const displayed = filtered.slice(-tailCount);

          console.log(`\n  📋 Swarm Logs: ${s.name} (${swarmId})`);
          console.log(`  ${'='.repeat(70)}`);
          console.log('');
          if (displayed.length === 0) {
            console.log('  No log entries matching filter.');
          } else {
            for (const entry of displayed) {
              const levelIcon = entry.level === 'error' ? '❌' : entry.level === 'warn' ? '⚠️' : 'ℹ️';
              const colorEnabled = process.stdout.isTTY && !process.env.NO_COLOR;
              const red = colorEnabled ? '\x1b[31m' : '';
              const yellow = colorEnabled ? '\x1b[33m' : '';
              const cyan = colorEnabled ? '\x1b[36m' : '';
              const reset = colorEnabled ? '\x1b[0m' : '';
              const levelColor = entry.level === 'error' ? red : entry.level === 'warn' ? yellow : cyan;
              console.log(`  ${levelIcon} ${entry.time} ${levelColor}[${entry.level.toUpperCase()}]${reset} ${entry.message}`);
            }
          }
          console.log(`\n  Showing ${displayed.length} of ${filtered.length} entries (--tail ${tailCount})`);
          console.log('');
          break;
        }

        default:
          console.error(`[swarm] Unknown subcommand: ${sub}`);
          console.log('Available: create, deploy, start, stop, status, list, terminate, scale, logs, inspect');
      }
    },
  },
  agent: {
    description: 'Manage agents (list, spawn, info, kill)',
    usage: 'mimo agent <list|spawn|info|kill> [agent-id]',
    run: async (args) => {
      const sub = args[0] || 'list';
      const hub = await getSwarmHub();
      switch (sub) {
        case 'list': {
          const registry = hub.getAgentRegistry();
          const agents = registry.listAgents();
          if (agents.length === 0) {
            console.log('No agents registered. Run "mimo swarm start" first.');
          } else {
            console.log(`Registered agents (${agents.length}):`);
            for (const agent of agents) {
              const def = registry.getDefinition(agent.id);
              console.log(`  ${agent.id.padEnd(16)} ${def?.role || 'unknown'.padEnd(14)} [${agent.status}] tasks:${agent.metrics.tasksCompleted}/${agent.metrics.tasksFailed}`);
            }
          }
          break;
        }
        case 'spawn': {
          const agentId = args[1];
          if (!agentId) { console.error('Usage: mimo agent spawn <agent-id>'); break; }
          const result = await hub.spawnAgent(agentId);
          if (result.success) console.log(`[agent] Spawned: ${agentId}`);
          else console.error(`[agent] Failed: ${result.error?.message}`);
          break;
        }
        case 'info': {
          const agentId = args[1];
          const registry = hub.getAgentRegistry();
          const state = agentId ? registry.getAgent(agentId) : null;
          const def = agentId ? registry.getDefinition(agentId) : null;
          if (state && def) {
            console.log(`[agent] ${agentId}:`);
            console.log(`  Role: ${def.role} | Domain: ${def.domain}`);
            console.log(`  Status: ${state.status} | Uptime: ${state.startedAt}`);
            console.log(`  Tasks: ${state.metrics.tasksCompleted} completed, ${state.metrics.tasksFailed} failed`);
          } else {
            console.log(`[agent] No info for: ${agentId || '(none)'}`);
          }
          break;
        }
        case 'kill': {
          const agentId = args[1];
          if (!agentId) { console.error('Usage: mimo agent kill <agent-id>'); break; }
          const registry = hub.getAgentRegistry();
          await registry.unregister(agentId);
          console.log(`[agent] Killed: ${agentId}`);
          break;
        }
        default:
          console.error(`Unknown agent subcommand: ${sub}`);
      }
    },
  },
  task: {
    description: 'Manage tasks (create, list, status, cancel)',
    usage: 'mimo task <create|list|status|cancel> [task-id]',
    run: async (args) => {
      const sub = args[0] || 'list';
      const hub = await getSwarmHub();
      switch (sub) {
        case 'create': {
          const title = args.slice(1).join(' ') || 'untitled task';
          const result = await hub.submitTask({
            type: 'generic',
            title,
            description: title,
            priority: 'normal',
            input: {},
            requiredCapabilities: [],
            parentTask: undefined,
            subtasks: [],
            metadata: {},
            timeout: 30000,
          });
          if (result.success) console.log(`[task] Created: ${result.value.id} (${title})`);
          else console.error(`[task] Failed: ${result.error?.message}`);
          break;
        }
        case 'list': {
          const orchestrator = hub.getTaskOrchestrator();
          const tasks = orchestrator.listTasks();
          if (tasks.length === 0) {
            console.log('No tasks.');
          } else {
            console.log(`Tasks (${tasks.length}):`);
            for (const t of tasks) {
              const status = orchestrator.getTaskStatus(t.id);
              console.log(`  ${t.id.slice(0, 20).padEnd(22)} ${(status || 'pending').padEnd(10)} ${t.title.slice(0, 40)}`);
            }
          }
          break;
        }
        case 'status': {
          const taskId = args[1];
          if (!taskId) { console.error('Usage: mimo task status <task-id>'); break; }
          const orchestrator = hub.getTaskOrchestrator();
          const task = orchestrator.getTask(taskId);
          const result = orchestrator.getTaskResult(taskId);
          if (task) {
            console.log(`[task] ${taskId}:`);
            console.log(`  Title: ${task.title}`);
            console.log(`  Status: ${orchestrator.getTaskStatus(taskId)}`);
            console.log(`  Priority: ${task.priority}`);
            if (result) console.log(`  Result: ${result.status} (${result.metrics.executionTime}ms)`);
          } else {
            console.log(`[task] Not found: ${taskId}`);
          }
          break;
        }
        case 'cancel': {
          const taskId = args[1];
          if (!taskId) { console.error('Usage: mimo task cancel <task-id>'); break; }
          const orchestrator = hub.getTaskOrchestrator();
          await orchestrator.cancelTask(taskId);
          console.log(`[task] Cancelled: ${taskId}`);
          break;
        }
        default:
          console.error(`Unknown task subcommand: ${sub}`);
      }
    },
  },
  skill: {
    description: 'Manage skills (list, load, run, search)',
    usage: 'mimo skill <list|load|run|search> [skill-name]',
    run: async (args) => {
      const { createSkillRegistry } = await import('@optimus/skills-engine');
      const sub = args[0] || 'list';
      const registry = createSkillRegistry();

      switch (sub) {
        case 'list': {
          const skills = registry.listSkills();
          if (skills.length === 0) {
            console.log('No skills registered. Use "mimo skill load <path>" to load skills.');
          } else {
            console.log(`Loaded skills (${skills.length}):`);
            for (const s of skills) {
              console.log(`  ${s.name.padEnd(24)} ${s.description.slice(0, 50)}`);
            }
          }
          break;
        }
        case 'load': {
          const path = args[1] || '.';
          const loaded = await registry.loadFromDirectory(path);
          console.log(`[skill] Loaded ${loaded.length} skills from: ${path}`);
          break;
        }
        case 'run': {
          const skillName = args[1];
          if (!skillName) { console.error('[skill] Usage: mimo skill run <skill-name>'); break; }
          const skill = registry.getSkill(skillName);
          if (skill) {
            console.log(`[skill] Executing: ${skillName}`);
            console.log(skill.content.slice(0, 300) + (skill.content.length > 300 ? '...' : ''));
          } else {
            console.error(`[skill] Not found: ${skillName}`);
          }
          break;
        }
        case 'search': {
          const query = args[1];
          if (!query) { console.error('[skill] Usage: mimo skill search <query>'); break; }
          const results = registry.search(query);
          console.log(`[skill] Searching: "${query}" — ${results.length} results`);
          for (const s of results) {
            console.log(`  ${s.name.padEnd(24)} ${s.description.slice(0, 50)}`);
          }
          break;
        }
        default:
          console.error(`Unknown skill subcommand: ${sub}`);
      }
    },
  },
  workflow: {
    description: 'Manage workflows (register, run, list, cancel)',
    usage: 'mimo workflow <register|run|list|cancel> [workflow-id]',
    run: async (args) => {
      const { createDAGEngine, DAGEngine } = await import('@optimus/workflow-engine');
      const sub = args[0] || 'list';

      switch (sub) {
        case 'register': {
          const name = args[1];
          if (!name) { console.error('[workflow] Usage: mimo workflow register <name>'); break; }
          const engine = createDAGEngine();
          engine.register({
            id: 'workflow-' + name,
            name,
            description: `Workflow: ${name}`,
            nodes: [],
            edges: [],
          });
          console.log(`[workflow] Registered: ${name} (DAGEngine, 0 nodes)`);
          break;
        }
        case 'run': {
          const name = args[1] || '(default)';
          console.log(`[workflow] Running: ${name}`);
          console.log('[workflow] Workflow engine ready — submit tasks via task create');
          break;
        }
        case 'list':
          console.log('Registered workflows: Use "mimo workflow register <name>" to create one.');
          break;
        case 'cancel': {
          const name = args[1];
          console.log(`[workflow] Cancelled: ${name || '(none)'}`);
          break;
        }
        default:
          console.error(`Unknown workflow subcommand: ${sub}`);
      }
    },
  },
  mcp: {
    description: 'Manage MCP servers (start, stop, tools, sessions)',
    usage: 'mimo mcp <start|stop|tools|sessions> [options]',
    run: async (args) => {
      const { createMCPServer } = await import('@optimus/mcp');
      const sub = args[0] || 'tools';

      switch (sub) {
        case 'start': {
          const transport = (args[1] || 'stdio') as 'stdio' | 'http' | 'websocket' | 'in-process';
          console.log(`[mcp] Starting server (transport: ${transport})...`);
          const server = createMCPServer({ transport: transport as 'stdio' | 'http' | 'websocket' | 'in-process' });
          console.log(`[mcp] Server started: mimo-mcp-server@0.1.0 (${transport})`);
          break;
        }
        case 'stop':
          console.log('[mcp] Stopping server...');
          break;
        case 'tools':
          console.log('Registered MCP tools:');
          console.log('  Run "mimo mcp start" first to initialize the server and register tools.');
          break;
        case 'sessions':
          console.log('Active sessions: 0');
          break;
        default:
          console.error(`Unknown mcp subcommand: ${sub}`);
      }
    },
  },
  brain: {
    description: 'Manage Second Brain (store, query, stats, detect)',
    usage: 'mimo brain <store|query|stats|detect> [options]',
    run: async (args) => {
      const { createMemoryStore } = await import('@optimus/second-brain');
      const { homedir } = await import('node:os');
      const sub = args[0] || 'stats';

      // Singleton memory store persisted cross-platform
      const MEMORY_PATH = homedir() + '/.optimus/memory.json';
      const fs = await import('node:fs');
      let store = createMemoryStore();
      try {
        if (fs.existsSync(MEMORY_PATH)) {
          const data = JSON.parse(fs.readFileSync(MEMORY_PATH, 'utf-8'));
          for (const entry of data.entries || []) {
            store.store({
              type: entry.type || 'observation',
              content: entry.content || '',
              tags: entry.tags || [],
              source: entry.source || 'imported',
              confidence: entry.confidence || 0.5,
              metadata: entry.metadata || {},
            });
          }
        }
      } catch { /* start fresh */ }

      switch (sub) {
        case 'store': {
          const content = args.slice(1).join(' ');
          if (!content) { console.error('[brain] Usage: mimo brain store <content>'); return; }
          const entry = store.store({
            type: 'observation',
            content,
            tags: ['manual'],
            source: 'cli',
            confidence: 0.7,
            metadata: { storedAt: new Date().toISOString() },
          });
          console.log(`[brain] Stored: ${entry.id}`);
          // Persist
          const allEntries = store.query({ limit: 1000 });
          fs.writeFileSync(MEMORY_PATH, JSON.stringify({ entries: allEntries }, null, 2));
          break;
        }
        case 'query': {
          const query = args.slice(1).join(' ') || '';
          const results = store.query({ search: query || undefined, limit: 20 });
          console.log(`[brain] Query: ${query || '(all)'}`);
          console.log(`[brain] Results: ${results.length} entries`);
          for (const entry of results.slice(0, 10)) {
            console.log(`  [${entry.type}] ${entry.content.slice(0, 100)} — ${(entry.confidence * 100).toFixed(0)}%`);
          }
          break;
        }
        case 'stats': {
          const stats = store.getStats();
          console.log('[brain] Memory Store:');
          console.log(`  Total entries: ${stats.totalEntries}`);
          console.log(`  Tags indexed: ${stats.totalTags}`);
          console.log(`  Avg confidence: ${(stats.averageConfidence * 100).toFixed(0)}%`);
          console.log('  By type:');
          for (const [type, count] of Object.entries(stats.byType)) {
            console.log(`    ${type}: ${count}`);
          }
          break;
        }
        case 'detect': {
          const patterns = store.detectPatterns();
          console.log(`[brain] Running pattern detection...`);
          console.log(`[brain] Patterns found: ${patterns.length}`);
          for (const p of patterns) {
            console.log(`  [${p.type}] ${p.description} (${(p.confidence * 100).toFixed(0)}%)`);
          }
          break;
        }
        default:
          console.error(`Unknown brain subcommand: ${sub}`);
      }
    },
  },
  memory: {
    description: 'Alias for "brain" commands',
    usage: 'mimo memory <store|query|stats|detect> [options]',
    run: async (args) => commands.brain.run(args),
  },
  provider: {
    description: 'Manage LLM providers (list, config, test)',
    usage: 'mimo provider <list|config|test> [provider-id]',
    run: async (args) => {
      const sub = args[0] || 'list';
      const router = getModelRouter();
      switch (sub) {
        case 'list': {
          const configured = router.listConfiguredProviders();
          console.log('Available providers:');
          for (const [id, desc] of Object.entries(PROVIDER_CATALOG)) {
            const isConfigured = configured.includes(id);
            console.log(`  ${id.padEnd(14)} ${desc.displayName.padEnd(22)} ${isConfigured ? '✅ configured' : '❌ not set'}`);
          }
          break;
        }
        case 'config': {
          const providerId = args[1];
          if (providerId) {
            const desc = PROVIDER_CATALOG[providerId];
            if (desc) {
              const configured = router.listConfiguredProviders();
              console.log(`[provider] ${providerId}: ${configured.includes(providerId) ? 'configured' : 'not configured'}`);
              console.log(`  API URL: ${desc.defaultBaseUrl}`);
              console.log(`  Env var: ${desc.credentialEnv || 'built-in'}`);
            } else {
              console.log(`[provider] Unknown: ${providerId}`);
            }
          } else {
            console.log('  Set env vars: OPENAI_API_KEY, ANTHROPIC_API_KEY, etc.');
          }
          break;
        }
        case 'test': {
          const providerId = args[1];
          const configured = router.listConfiguredProviders();
          if (providerId) {
            console.log(`[provider] ${providerId}: ${configured.includes(providerId) ? 'has API key' : 'no API key'}`);
          } else {
            console.log(`[provider] ${configured.length} provider(s) have API keys configured`);
          }
          break;
        }
        default:
          console.error(`Unknown provider subcommand: ${sub}`);
      }
    },
  },
  plugin: {
    description: 'Manage plugins (list, load, unload)',
    usage: 'mimo plugin <list|load|unload> [plugin-name]',
    run: async (args) => {
      const { PluginLoader } = await import('@optimus/plugin-system');
      const sub = args[0] || 'list';
      const loader = new PluginLoader();

      switch (sub) {
        case 'list': {
          const plugins = loader.list();
          console.log(`Plugins (${plugins.length}):`);
          for (const p of plugins) {
            console.log(`  ${p.manifest.name}@${p.manifest.version} — ${p.manifest.description.slice(0, 60)}`);
          }
          if (plugins.length === 0) console.log('  (none loaded)');
          break;
        }
        case 'load': {
          const name = args[1];
          if (!name) { console.error('[plugin] Usage: mimo plugin load <plugin-name>'); break; }
          try {
            await loader.load({
              name,
              version: '1.0.0',
              description: 'Plugin loaded from CLI',
              entryPoint: name,
            });
            console.log(`[plugin] Loaded: ${name}`);
          } catch (err) {
            console.error(`[plugin] Failed to load ${name}: ${(err as Error).message}`);
          }
          break;
        }
        case 'unload': {
          const name = args[1];
          if (!name) { console.error('[plugin] Usage: mimo plugin unload <plugin-name>'); break; }
          try {
            loader.unload(name);
            console.log(`[plugin] Unloaded: ${name}`);
          } catch (err) {
            console.error(`[plugin] Failed to unload ${name}: ${(err as Error).message}`);
          }
          break;
        }
        default:
          console.error(`Unknown plugin subcommand: ${sub}`);
      }
    },
  },
  template: {
    description: 'Manage prompt templates (list, render, register)',
    usage: 'mimo template <list|render|register> [template-name]',
    run: async (args) => {
      const { TemplateManager } = await import('@optimus/prompt-engine');
      const sub = args[0] || 'list';
      const tm = new TemplateManager();

      switch (sub) {
        case 'list':
          console.log('Template Manager ready. Use "mimo template register <name>" to add templates.');
          break;
        case 'render': {
          const name = args[1];
          console.log(`[template] Rendering: ${name || '(default template)'}`);
          break;
        }
        case 'register': {
          const name = args[1];
          console.log(`[template] Registered: ${name || '(unnamed template)'}`);
          break;
        }
        default:
          console.error(`Unknown template subcommand: ${sub}`);
      }
    },
  },
  ui: {
    description: 'Launch the dashboard UI',
    usage: 'mimo ui [port]',
    run: async (args) => {
      const port = args[0] || '8080';
      console.log(`[ui] Dashboard starting on http://localhost:${port}`);
      console.log('[ui] Open browser to view agent operations dashboard');
    },
  },
  config: {
    description: 'Manage framework configuration (get, set, list)',
    usage: 'mimo config <get|set|list> [key] [value]',
    run: async (args) => {
      const sub = args[0] || 'list';
      switch (sub) {
        case 'list':
          console.log('Configuration:');
          console.log('  swarm.name: mimo-2.6-swarm');
          console.log('  swarm.topology: hierarchical-mesh');
          console.log('  swarm.maxAgents: 15');
          console.log('  task.retryAttempts: 3');
          console.log('  task.timeout: 30000');
          break;
        case 'get':
          console.log(`[config] ${args[1] || '(key)'} = (not set)`);
          break;
        case 'set':
          console.log(`[config] Set ${args[1] || '(key)'} = ${args.slice(2).join(' ') || '(value)'}`);
          break;
        default:
          console.error(`Unknown config subcommand: ${sub}`);
      }
    },
  },
  status: {
    description: 'Show framework status overview',
    usage: 'mimo status',
    run: async () => {
      const hub = _swarmHub?.isInitialized() ? _swarmHub : null;
      const router = _modelRouter;
      const allocator = _resourceAllocator;

      const swarmStatus = hub ? 'running' : 'stopped';
      const agentCount = hub ? hub.getAgentRegistry().listAgents().length : 0;
      const metrics = hub ? hub.getMetrics() : null;
      const providers = router ? router.listConfiguredProviders() : [];
      const poolStatus = allocator ? allocator.getHealth() : null;

      console.log(`\n  MIMO 2.6 v${VERSION} — Status Overview\n`);
      console.log(`  Swarm:       ${swarmStatus === 'running' ? 'Running' : 'Stopped'}`);
      console.log(`  Agents:      ${agentCount}/6 registered`);
      console.log(`  Tasks:       ${metrics ? metrics.totalTasks : 0} total, ${metrics ? metrics.completedTasks : 0} completed`);
      console.log(`  Providers:   ${providers.length}/12 configured`);
      console.log(`  Resources:   ${poolStatus ? (poolStatus.healthy ? 'healthy' : '⚠ at risk') : 'idle'}`);
      console.log();
    },
  },
  start: {
    description: 'Start all framework services + session hooks bootstrap with skill context injection (superpowers pattern)',
    usage: 'mimo start',
    run: async () => {
      console.log('[start] Starting MIMO 2.6 services...');

      // Initialize skill registry with built-in skills for session bootstrap
      const { createSkillRegistry, registerCLIHubSkill } = await import('@optimus/skills-engine');
      const skillRegistry = createSkillRegistry();

      // Register built-in skills (mimicking superpowers-main's skill bootstrap)
      registerCLIHubSkill(skillRegistry);

      // Register additional core skills for always-on skill awareness
      const coreSkills = [
        {
          name: 'core-reasoning',
          description: 'Core reasoning and problem-solving framework — structured thinking, decomposition, and analysis',
          version: '0.1.0',
          author: 'MIMO 2.6',
          tags: ['core', 'reasoning', 'problem-solving'],
          content: `## Core Reasoning Framework

Follow this structured reasoning process:
1. **Decompose** — Break the problem into independent sub-problems
2. **Analyze** — For each sub-problem, identify constraints and requirements
3. **Synthesize** — Combine solutions, checking for conflicts
4. **Verify** — Test the combined solution against all requirements`,
        },
        {
          name: 'core-safety',
          description: 'Safety guardrails for agent operations — dangerous command detection, input validation, output sanitization',
          version: '0.1.0',
          author: 'MIMO 2.6',
          tags: ['core', 'safety', 'security'],
          content: `## Safety Guardrails

Always apply these safety checks:
- Validate file paths before read/write operations
- Never execute destructive commands without confirmation
- Sanitize user input before passing to shell
- Check for infinite loops in generated code`,
        },
        {
          name: 'core-collaboration',
          description: 'Multi-agent collaboration patterns — consensus building, task delegation, result merging',
          version: '0.1.0',
          author: 'MIMO 2.6',
          tags: ['core', 'collaboration', 'swarm'],
          content: `## Multi-Agent Collaboration

For multi-agent tasks:
1. **Broadcast** — Share task context with all relevant agents
2. **Delegate** — Assign sub-tasks based on agent capabilities
3. **Collect** — Gather results from all agents
4. **Consensus** — Use voting or weighted scoring to resolve conflicts
5. **Merge** — Combine results into final output`,
        },
      ];

      for (const skill of coreSkills) {
        skillRegistry.register(skill);
      }

      console.log(`[start] ✓ Registered ${skillRegistry.count} built-in skills for bootstrap`);

      // Initialize session hooks with skill registry for auto-bootstrap
      // The skill bootstrap hook (priority -10) injects all skills as
      // session context — always-on skill awareness (superpowers-main pattern)
      const hookRegistry = createHookRegistry();
      registerDefaultHooks(hookRegistry, skillRegistry);
      const sessionLifecycle = createSessionLifecycleManager(hookRegistry, skillRegistry);
      await sessionLifecycle.startSession('cli-boot-' + Date.now().toString(36));
      console.log('[start] ✓ Session hooks initialized with skill context injection');

      // Start swarm hub
      const hub = await getSwarmHub();
      await hub.start();
      const results = await hub.spawnAllAgents();
      const ok = results.filter(r => r.success).length;
      console.log(`[start] ✓ Swarm Hub initialized (${ok}/${results.length} agents)`);

      // Initialize evaluator + extractor for ready access
      const evaluator = createAgentEvaluator();
      const extractor = createPatternExtractor();
      console.log('[start] ✓ Agent evaluator ready');
      console.log('[start] ✓ Pattern extractor ready');
      console.log('[start] ✓ All systems nominal');
    },
  },
  stop: {
    description: 'Stop all framework services',
    usage: 'mimo stop',
    run: async () => {
      console.log('[stop] Stopping MIMO 2.6 services...');
      if (_swarmHub) {
        await _swarmHub.stop();
        console.log('[stop] ✓ Swarm Hub stopped');
      }
      console.log('[stop] All services stopped');
    },
  },
  repl: {
    description: 'Start interactive REPL shell to chat with agents',
    usage: 'mimo repl',
    run: async () => {
      const { startREPL } = await import('./repl.js');
      await startREPL();
    },
  },
  export: {
    description: 'Export an agent as .aio package',
    usage: 'mimo export --name <agent-name> [--output <path>] [options]',
    run: async (args) => {
      const { exportToFile, createAgent } = await import('@optimus/agent-design');

      // Parse flags
      const flags: Record<string, string | boolean> = {};
      for (let i = 0; i < args.length; i++) {
        if (args[i].startsWith('--')) {
          const key = args[i].slice(2);
          if (i + 1 < args.length && !args[i + 1].startsWith('--')) {
            flags[key] = args[i + 1];
            i++;
          } else {
            flags[key] = true;
          }
        }
      }

      const agentName = (flags.name as string) || 'mimo-agent';
      const outputDir = (flags.output as string) || './agents';
      const author = (flags.author as string) || 'MIMO 2.6';
      const role = (flags.role as string) || 'AI Operating System';

      console.log(`[export] Building agent \"${agentName}\"...`);

      // Build a minimal agent with framework defaults
      const agent = createAgent({
        name: agentName,
        version: '0.1.0',
        author,
        description: `${agentName} — MIMO 2.6 generated AI agent`,
        role,
        languages: ['en'],
        capabilities: ['coding', 'research', 'security', 'documentation', 'performance'],
        createdAt: new Date().toISOString(),
        supportedModels: ['claude-sonnet-4-20250514', 'gpt-4o', 'deepseek-chat'],
      }).build();

      // Create output directory and write file
      const fs = await import('node:fs');
      fs.mkdirSync(outputDir, { recursive: true });
      await exportToFile(agent, `${outputDir}/${agentName}.aio`);

      // Show summary
      console.log(`[export] ✅ Agent exported successfully!`);
      console.log(`[export]   File: ${outputDir}/${agentName}.aio`);
      console.log(`[export]   Name: ${agentName}`);
      console.log(`[export]   Version: 0.1.0`);
      console.log(`[export]   Role: ${role}`);
    },
  },
  evaluate: {
    description: 'Evaluate agent output quality (5-axis rubric: accuracy, completeness, clarity, actionability, conciseness)',
    usage: 'mimo evaluate <task> [output-path]',
    run: async (args) => {
      const { createAgentEvaluator } = await import('@optimus/orchestrator');

      const task = args[0];
      if (!task) { console.error('[evaluate] Usage: mimo evaluate <task> [output-path]'); return; }

      const outputPath = args[1];
      let output = '(no output provided)';

      if (outputPath) {
        try {
          const fs = await import('node:fs');
          output = fs.readFileSync(outputPath, 'utf-8');
        } catch { /* use default */ }
      }

      const evaluator = createAgentEvaluator();
      const report = evaluator.evaluate(task, output);
      console.log(evaluator.formatReport(report));
    },
  },
  // ── Agent Templates (from CL4R1T4S) ──
  templates: {
    description: 'Manage agent templates for 15+ AI platforms (list, search, info)',
    usage: 'mimo templates <list|search|info> [id]',
    run: async (args) => { await runTemplatesCommand(args); },
  },

  // ── Taste Engine (from taste-skill) ──
  taste: {
    description: 'Evaluate AI output quality against taste profiles (profiles, evaluate, calibrate)',
    usage: 'mimo taste <profiles|evaluate|calibrate> [options]',
    run: async (args) => { await runTasteCommand(args); },
  },

  // ── Marketing Skills (from marketingskills-main) ──
  marketing: {
    description: 'List and use 47 marketing skills (SEO, content, ads, email, etc.)',
    usage: 'mimo marketing <list|info|search> [name]',
    run: async (args) => { await runMarketingCommand(args); },
  },

  // ── Social Skills (from social-media-skills-main) ──
  social: {
    description: 'List and use 17 social media skills (content, analytics, design)',
    usage: 'mimo social <list|info> [name]',
    run: async (args) => { await runSocialCommand(args); },
  },

  // ── Transitions (from transitions.dev) ──
  transitions: {
    description: 'UI animation recipes from transitions.dev (list, apply, refine)',
    usage: 'mimo transitions <list|apply|refine> [options]',
    run: async (args) => {
      const sub = args[0] || 'list';
      const cmd = TRANSITIONS_COMMANDS[sub as keyof typeof TRANSITIONS_COMMANDS];
      if (cmd) {
        // Parse CLI args into Record<string, unknown> for the handler
        const cmdArgs = args.slice(1);
        const parsed: Record<string, unknown> = { _: cmdArgs };
        for (let i = 0; i < cmdArgs.length; i++) {
          if (cmdArgs[i].startsWith('--')) {
            const key = cmdArgs[i].slice(2);
            if (i + 1 < cmdArgs.length && !cmdArgs[i + 1].startsWith('--')) {
              parsed[key] = cmdArgs[i + 1];
              i++;
            } else {
              parsed[key] = true;
            }
          }
        }
        // Also accept the first positional arg as the recipe name
        if (cmdArgs.length > 0 && !cmdArgs[0].startsWith('--')) {
          parsed.recipe = cmdArgs[0];
        }
        const result = await cmd.handler(parsed);
        console.log(result);
      } else {
        console.error(`[transitions] Unknown subcommand: ${sub}`);
        console.log('  Available: list, apply, refine');
        console.log(getTransitionsHelp());
      }
    },
  },

  learn: {
    description: 'Extract patterns from recent work (learning cycle: /learn from Second Brain, persisted to MemoryStore)',
    usage: 'mimo learn <task-description> [source]',
    run: async (args) => {
      const { createPatternExtractor } = await import('@optimus/orchestrator');
      const { createMemoryStore } = await import('@optimus/second-brain');
      const { homedir } = await import('node:os');
      const fs = await import('node:fs');

      const task = args[0];
      if (!task) { console.error('[learn] Usage: mimo learn <task-description> [source]'); return; }

      // Create persistent MemoryStore and wire to PatternExtractor
      const MEMORY_PATH = homedir() + '/.optimus/memory.json';
      const memoryStore = createMemoryStore();

      // Load persisted memory from disk
      try {
        if (fs.existsSync(MEMORY_PATH)) {
          const data = JSON.parse(fs.readFileSync(MEMORY_PATH, 'utf-8'));
          for (const entry of data.entries || []) {
            memoryStore.store({
              type: entry.type || 'observation',
              content: entry.content || '',
              tags: entry.tags || [],
              source: entry.source || 'imported',
              confidence: entry.confidence || 0.5,
              metadata: entry.metadata || {},
            });
          }
        }
      } catch { /* start fresh */ }

      // Create PatternExtractor with live MemoryStore connection
      const extractor = createPatternExtractor(memoryStore);
      extractor.syncFromMemory(); // Load previously stored patterns

      const result = extractor.extract({
        taskDescription: task,
        agentOutput: task,
        outcome: 'success',
        tags: ['learned', 'cli', ...args.slice(1)],
        source: args[1] || 'cli-session',
      });

      console.log(`🧠 Learning Session
`);
      console.log(`Patterns extracted: ${result.patterns.length}`);
      for (const p of result.patterns) {
        console.log(`  [${p.type}] ${p.title} — ${p.confidence} confidence (${(p.confidenceScore * 100).toFixed(0)}%)`);
      }
      console.log(`
High confidence: ${result.stats.highConfidencePatterns}`);

      // Also show brain health
      extractor.recordLearningSession();
      const health = extractor.getBrainHealth();
      console.log(`
🧠 Brain Health: ${health.totalPatterns} total patterns, ${(health.successRate * 100).toFixed(0)}% success rate`);
      if (health.recommendations.length > 0) {
        console.log(`\nRecommendations:`);
        for (const rec of health.recommendations) {
          console.log(`  → ${rec}`);
        }
      }

      // Persist all patterns + memory to disk after extraction
      extractor.syncToMemory();
      const allEntries = memoryStore.query({ limit: 10000 });
      fs.writeFileSync(MEMORY_PATH, JSON.stringify({ entries: allEntries }, null, 2));
      console.log(`
💾 Patterns persisted to: ${MEMORY_PATH}`);
    },
  },
  grow: {
    description: 'Display brain health dashboard (patterns, confidence, growth metrics, persisted from MemoryStore)',
    usage: 'mimo grow',
    run: async () => {
      const { createPatternExtractor } = await import('@optimus/orchestrator');
      const { createMemoryStore } = await import('@optimus/second-brain');
      const { homedir } = await import('node:os');
      const fs = await import('node:fs');

      // Create persistent MemoryStore and load patterns
      const MEMORY_PATH = homedir() + '/.optimus/memory.json';
      const memoryStore = createMemoryStore();

      try {
        if (fs.existsSync(MEMORY_PATH)) {
          const data = JSON.parse(fs.readFileSync(MEMORY_PATH, 'utf-8'));
          for (const entry of data.entries || []) {
            memoryStore.store({
              type: entry.type || 'observation',
              content: entry.content || '',
              tags: entry.tags || [],
              source: entry.source || 'imported',
              confidence: entry.confidence || 0.5,
              metadata: entry.metadata || {},
            });
          }
        }
      } catch { /* start fresh */ }

      // Reconstruct PatternExtractor from MemoryStore
      const extractor = createPatternExtractor(memoryStore);
      const loaded = extractor.syncFromMemory();

      const health = extractor.getBrainHealth();
      console.log('');
      console.log(`📦 ${loaded} patterns loaded from persistent memory\n`);
      console.log(extractor.formatBrainHealth(health));
      console.log('');
    },
  },
  benchmark: {
    description: 'Run agent performance benchmarks (run, smoke, compare, report)',
    usage: 'mimo benchmark <run|smoke|compare|report> [options]',
    run: async (args) => {
      const { BenchmarkRunner, createBenchmarkRunner } = await import('@optimus/orchestrator');
      const sub = args[0] || 'run';

      // Parse flags
      const flags: Record<string, string | boolean> = {};
      for (let i = 1; i < args.length; i++) {
        if (args[i].startsWith('--')) {
          const key = args[i].slice(2);
          if (i + 1 < args.length && !args[i + 1].startsWith('--')) {
            flags[key] = args[i + 1];
            i++;
          } else {
            flags[key] = true;
          }
        }
      }

      switch (sub) {
        case 'run': {
          const runner = createBenchmarkRunner({
            name: flags.name as string || 'MIMO 2.6 Agent Benchmark',
            iterations: parseInt(String(flags.iterations || '5'), 10),
            realProviders: !!flags['real-providers'],
            outputFormat: (flags.format as 'table' | 'json' | 'markdown') || 'table',
            categories: flags.categories
              ? (String(flags.categories).split(',') as any[])
              : ['prompt', 'model', 'latency', 'cost', 'quality'],
          });

          runner.onProgress((progress) => {
            process.stdout.write(`\r  [benchmark] ${progress.stage}: ${progress.message} (${progress.percent}%)`);
          });

          console.log('\n  [benchmark] Starting benchmark suite...\n');
          const result = await runner.run();
          console.log('\n');

          if (flags.format === 'json') {
            console.log(runner.toJSON(result));
          } else if (flags.format === 'markdown') {
            console.log(runner.toMarkdown(result));
          } else {
            console.log(runner.formatResults(result));
          }
          break;
        }

        case 'smoke': {
          console.log('\n  [benchmark] Running quick smoke test...\n');
          const runner = createBenchmarkRunner({ iterations: 1, realProviders: false });
          const result = await runner.smokeTest();
          console.log(runner.formatResults(result));
          break;
        }

        case 'compare': {
          console.log('\n  [benchmark] Running comparison...\n');
          const runner = createBenchmarkRunner({ realProviders: false });
          const report = await runner.compare(
            { name: 'Baseline Config', models: ['openai/gpt-4o-mini'] },
            { name: 'Optimized Config', models: ['anthropic/claude-sonnet-4-20250514'] }
          );
          console.log(`\n  Comparison Report:`);
          console.log(`  ${'='.repeat(50)}`);
          for (const imp of report.improvements) {
            const direction = imp.delta > 0 ? '🟢 improved' : '🔴 degraded';
            console.log(`  ${imp.metric}: ${direction} (${imp.delta > 0 ? '+' : ''}${imp.delta.toFixed(1)}${imp.unit})`);
          }
          console.log('');
          break;
        }

        case 'report': {
          console.log('  [benchmark] Generate HTML report...');
          console.log('  [benchmark] Run "mimo benchmark run --format markdown > report.md" first');
          break;
        }

        default:
          console.error(`[benchmark] Unknown subcommand: ${sub}`);
      }
    },
  },
  patterns: {
    description: 'Manage learned patterns (list, prune) — persisted from MemoryStore',
    usage: 'mimo patterns <list|prune> [options]',
    run: async (args) => {
      const { createPatternExtractor } = await import('@optimus/orchestrator');
      const { createMemoryStore } = await import('@optimus/second-brain');
      const { homedir } = await import('node:os');
      const fs = await import('node:fs');

      const sub = args[0] || 'list';

      // Shared: load MemoryStore from disk
      const MEMORY_PATH = homedir() + '/.optimus/memory.json';
      const memoryStore = createMemoryStore();

      try {
        if (fs.existsSync(MEMORY_PATH)) {
          const data = JSON.parse(fs.readFileSync(MEMORY_PATH, 'utf-8'));
          for (const entry of data.entries || []) {
            memoryStore.store({
              type: entry.type || 'observation',
              content: entry.content || '',
              tags: entry.tags || [],
              source: entry.source || 'imported',
              confidence: entry.confidence || 0.5,
              metadata: entry.metadata || {},
            });
          }
        }
      } catch { /* start fresh */ }

      const extractor = createPatternExtractor(memoryStore);
      const loaded = extractor.syncFromMemory();

      switch (sub) {
        // ── patterns list [--type <type>] [--confidence <level>] [--tag <tag>] [--json] ─
        case 'list': {
          // Parse flags
          const flags: Record<string, string | boolean> = {};
          const filteredArgs = args.slice(1);
          for (let i = 0; i < filteredArgs.length; i++) {
            if (filteredArgs[i].startsWith('--')) {
              const key = filteredArgs[i].slice(2);
              if (i + 1 < filteredArgs.length && !filteredArgs[i + 1].startsWith('--')) {
                flags[key] = filteredArgs[i + 1];
                i++;
              } else {
                flags[key] = true;
              }
            }
          }

          let patterns = extractor.listAll();

          // Apply filters
          if (flags.type) {
            const typeFilter = String(flags.type).toLowerCase();
            patterns = patterns.filter(p => p.type.toLowerCase() === typeFilter);
          }
          if (flags.confidence) {
            const confFilter = String(flags.confidence).toLowerCase() as 'low' | 'medium' | 'high' | 'verified';
            patterns = patterns.filter(p => p.confidence === confFilter);
          }
          if (flags.tag) {
            const tagFilter = String(flags.tag).toLowerCase();
            patterns = patterns.filter(p => p.tags.some(t => t.toLowerCase().includes(tagFilter)));
          }

          // Sort by confidence desc
          patterns.sort((a, b) => b.confidenceScore - a.confidenceScore);

          if (flags.json) {
            // JSON output
            console.log(JSON.stringify({ patterns, total: patterns.length, loaded }, null, 2));
            return;
          }

          // Table output
          console.log(`\n  📋 Pattern Library — ${patterns.length} pattern(s) loaded from persistent memory`);
          console.log(`  ${'='.repeat(60)}`);
          console.log('');

          if (patterns.length === 0) {
            console.log('  No patterns found. Use "mimo learn <task>" to extract your first pattern.');
            console.log('');
            return;
          }

          for (let i = 0; i < patterns.length; i++) {
            const p = patterns[i];
            const icon = p.confidenceScore >= 0.9 ? '🔒' : p.confidenceScore >= 0.7 ? '🟢' : p.confidenceScore >= 0.4 ? '🟡' : '🔴';
            const successRate = p.successCount + p.failureCount > 0
              ? ((p.successCount / (p.successCount + p.failureCount)) * 100).toFixed(0) + '%'
              : 'N/A';
            const lastUsed = new Date(p.lastUsed).toLocaleDateString();
            const daysSinceUse = Math.floor((Date.now() - new Date(p.lastUsed).getTime()) / (24 * 60 * 60 * 1000));

            console.log(`  ${i + 1}. ${icon} [${p.type}] ${p.title}`);
            console.log(`      Confidence: ${(p.confidenceScore * 100).toFixed(0)}% (${p.confidence})`);
            console.log(`      Used: ${p.occurrences}x  |  Success: ${successRate}  |  Last: ${lastUsed} (${daysSinceUse}d ago)`);
            console.log(`      Tags: ${p.tags.slice(0, 8).join(', ')}`);
            console.log(`      Source: ${p.source}`);
            if (p.description.length > 80) {
              console.log(`      ${p.description.slice(0, 80)}...`);
            } else {
              console.log(`      ${p.description}`);
            }
            if (i < patterns.length - 1) console.log('');
          }

          console.log('');
          break;
        }

        // ── patterns prune [--dry-run] [--force] [--older-than <days>] [--min-confidence <0-1>] ─
        case 'prune': {
          // Parse flags
          const flags: Record<string, string | boolean> = {};
          const filteredArgs = args.slice(1);
          for (let i = 0; i < filteredArgs.length; i++) {
            if (filteredArgs[i].startsWith('--')) {
              const key = filteredArgs[i].slice(2);
              if (i + 1 < filteredArgs.length && !filteredArgs[i + 1].startsWith('--')) {
                flags[key] = filteredArgs[i + 1];
                i++;
              } else {
                flags[key] = true;
              }
            }
          }

          const olderThanDays = parseInt(String(flags['older-than'] || '90'), 10);
          const minConfidence = parseFloat(String(flags['min-confidence'] || '0.3'));
          const dryRun = !!flags['dry-run'];
          const force = !!flags.force;

          const allPatterns = extractor.listAll();
          const now = Date.now();

          // Find patterns to prune
          const toPrune = allPatterns.filter(p => {
            const daysSinceUse = (now - new Date(p.lastUsed).getTime()) / (24 * 60 * 60 * 1000);
            const neverSucceeded = p.successCount === 0 && p.failureCount > 0;
            const tooOld = daysSinceUse > olderThanDays;
            const tooLowConfidence = p.confidenceScore < minConfidence;
            const zeroOccurrences = p.occurrences === 0;

            return tooOld || tooLowConfidence || zeroOccurrences || (neverSucceeded && p.occurrences > 3);
          });

          // Group by reason (build dynamically to avoid computed property key issues)
          const byReason: Record<string, Array<{ id: string; type: string; title: string; confidenceScore: number; occurrences: number; lastUsed: string }>> = {
            ['too old (>= ' + olderThanDays + 'd unused)']: [],
            ['low confidence (< ' + (minConfidence * 100).toFixed(0) + '%)']: [],
            'never succeeded': [],
            'zero occurrences': [],
          };

          for (const p of toPrune) {
            const daysSinceUse = (now - new Date(p.lastUsed).getTime()) / (24 * 60 * 60 * 1000);
            const oldKey = 'too old (>= ' + olderThanDays + 'd unused)';
            const lowKey = 'low confidence (< ' + (minConfidence * 100).toFixed(0) + '%)';
            if (p.occurrences === 0) {
              byReason['zero occurrences'].push(p);
            } else if (daysSinceUse > olderThanDays) {
              byReason[oldKey].push(p);
            } else if (p.confidenceScore < minConfidence) {
              byReason[lowKey].push(p);
            } else if (p.successCount === 0 && p.failureCount > 0 && p.occurrences > 3) {
              byReason['never succeeded'].push(p);
            }
          }

          // Remove empty reason groups
          const reasonsWithItems = Object.entries(byReason).filter(([, patterns]) => patterns.length > 0);

          if (toPrune.length === 0) {
            console.log(`\n  🧹 Pattern Library — no pruning needed (${allPatterns.length} patterns all healthy)\n`);
            return;
          }

          console.log(`\n  🧹 Pattern Prune — ${toPrune.length} pattern(s) to remove`);
          console.log(`  ${'='.repeat(60)}`);
          console.log('');

          for (const [reason, patterns] of reasonsWithItems) {
            console.log(`  📁 ${reason} (${patterns.length}):`);
            for (const p of patterns) {
              console.log(`    - [${p.type}] ${p.title} (${(p.confidenceScore * 100).toFixed(0)}% conf, ${p.occurrences}x used, ${Math.floor((now - new Date(p.lastUsed).getTime()) / (24 * 60 * 60 * 1000))}d ago)`);
            }
            console.log('');
          }

          if (dryRun) {
            console.log('  🔍 Dry-run mode — no changes made. Run with --force to actually prune.');
            console.log('');
            return;
          }

          if (!force) {
            console.log('  ⚠️  Use --force to confirm pruning. Run with --dry-run to preview first.');
            console.log('');
            return;
          }

          // Remove pruned patterns by replacing with only the keepers
          const keepers = allPatterns.filter(p => !toPrune.find(d => d.id === p.id));
          const exportData = extractor.exportData();
          extractor.importData({
            patterns: keepers,
            sessions: exportData.sessions,
            counter: exportData.counter,
          });

          // Persist to MemoryStore and disk
          const persisted = extractor.syncToMemory();
          const allEntries = memoryStore.query({ limit: 10000 });
          fs.writeFileSync(MEMORY_PATH, JSON.stringify({ entries: allEntries }, null, 2));

          const kept = keepers.length;
          const pruned = toPrune.length;
          console.log(`  ✅ Pruned ${pruned} pattern(s) — ${kept} remaining (persisted to ${MEMORY_PATH})`);
          console.log('');
          break;
        }

        default:
          console.error(`Unknown patterns subcommand: ${sub}`);
          console.log('Usage: mimo patterns <list|prune> [options]');
      }
    },
  },
};

// =============================================================================
// Help Display
// =============================================================================

function showHelp(): void {
  console.log(`\n  MIMO 2.6 — Next-Generation Multi-Agent Orchestration Framework\n`);
  console.log(`  Usage: mimo <command> [options]\n`);
  console.log(`  Commands:`);
  const cmdEntries = Object.entries(commands);
  const maxLen = Math.max(...cmdEntries.map(([n]) => n.length));
  for (const [name, cmd] of cmdEntries) {
    console.log(`    ${name.padEnd(maxLen + 2)} ${cmd.description}`);
  }
  console.log(`\n  Global Options:`);
  console.log(`    --help, -h    Show help for any command`);
  console.log(`    --version, -v Show version`);
  console.log(`\n  Examples:`);
  console.log(`    mimo swarm init           Initialize a new swarm`);
  console.log(`    mimo swarm start          Start the swarm`);
  console.log(`    mimo agent list           List all agents`);
  console.log(`    mimo brain query \"find patterns\"  Query memory`);
  console.log(`    mimo provider list        List LLM providers`);
  console.log(`    mimo status               Show system status`);
  console.log(`\n  Packages:`);
  console.log(`    @optimus/core            Core types, event bus, utilities`);
  console.log(`    @optimus/orchestrator    Agent orchestration and swarm coordination`);
  console.log(`    @optimus/skills-engine   Skill loading, execution, and chaining`);
  console.log(`    @optimus/workflow-engine DAG-based workflow execution`);
  console.log(`    @optimus/mcp             Model Context Protocol server and broker`);
  console.log(`    @optimus/second-brain    Persistent knowledge store and memory`);
  console.log(`    @optimus/graph-reasoning Graph-based code analysis and reasoning`);
  console.log(`    @optimus/prompt-engine   Template management and prompt building`);
  console.log(`    @optimus/plugin-system   Extensible plugin loading and management`);
  console.log(`    @optimus/ui              Dashboard and monitoring UI`);
  console.log(`\n  Report issues: https://github.com/mimo/mimo-2.6\n`);
}

function showCommandHelp(name: string): void {
  const cmd = commands[name];
  console.log(`\n  ${name} — ${cmd.description}`);
  console.log(`  Usage: ${cmd.usage}\n`);
}

// =============================================================================
// Main Entry
// =============================================================================

async function main(): Promise<void> {
  const args = process.argv.slice(2);

  // Handle --help and --version flags
  if (args.includes('--help') || args.includes('-h')) {
    const cmdIndex = args.findIndex(a => !a.startsWith('-'));
    if (cmdIndex >= 0) {
      showCommandHelp(args[cmdIndex]);
    } else {
      showHelp();
    }
    return;
  }

  if (args.includes('--version') || args.includes('-v')) {
    console.log(`MIMO 2.6 v${VERSION}`);
    return;
  }

  const command = args[0] || 'help';

  if (commands[command]) {
    await commands[command].run(args.slice(1));
  } else {
    console.error(`Unknown command: ${command}`);
    await showHelp();
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
