# Optimus 3.0 — Next-Generation Multi-Agent Orchestration Framework

<div align="center">

[![Version](https://img.shields.io/badge/version-3.0.0-blue)](https://github.com/optimus/optimus-3.0)
[![License](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen)](package.json)
[![pnpm](https://img.shields.io/badge/pnpm-9.0.0-orange)](package.json)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

**Optimus 3.0** is an open-source framework for building, orchestrating, and managing multi-agent AI systems. It provides a unified platform for agent coordination, skill execution, workflow management, memory systems, LLM integration, UI animation, quality evaluation, agent templates, and domain-specific skill libraries — all through a clean, modular TypeScript architecture.

> Built by integrating battle-tested patterns from 25+ open-source AI agent repos including CL4R1T4S, claude-mem, marketingskills, skills-main, transitions.dev, and more.

</div>

---

## ✨ Features

| Category | Capabilities |
|---|---|
| **Agent Orchestration** | Hierarchical-mesh topology, capability-based task routing, priority queuing, retry with backoff, health monitoring |
| **Swarm Management** | Multi-topology swarms (mesh, hierarchical, centralized), load balancing strategies, phase coordination, consensus |
| **Skills Engine** | Dynamic skill loading, sequential/parallel/conditional chaining, registry with dependency resolution, 70+ built-in skills |
| **Workflow Engine** | DAG-based workflow definition, topological execution, cycle detection, partial execution |
| **MCP Integration** | Model Context Protocol server, broker daemon with peer discovery, stdio/HTTP/WebSocket transports |
| **Second Brain** | Persistent memory store, HNSW vector indexing (~150x faster search), pattern recognition, cosine/dot/euclidean metrics, memory compression |
| **Graph Reasoning** | Knowledge graph construction, BFS/DFS traversal, LLM-powered node/edge scoring, relevancy analysis |
| **Prompt Engine** | Template management with variable substitution, multi-provider rendering, versioned templates |
| **Plugin System** | Lifecycle-managed plugins (load/activate/deactivate/unload), semantic versioning, dependency management |
| **Multi-LLM Support** | 12+ providers (OpenAI, Anthropic, Google, Meta, Mistral, Cohere, DeepSeek, Grok, Perplexity, Together, Groq, Fireworks), model routing, provider fallback |
| **Agent Templates** | 15+ pre-built agent configurations for Anthropic, OpenAI, Google, Meta, Mistral, and MIMO platforms |
| **Taste Engine** | Quality evaluation with 5-axis rubric (accuracy, completeness, clarity, actionability, concision), taste profiles, calibration |
| **Marketing Skills** | 47 AI-powered marketing skills covering SEO, content, ads, email, analytics, CRO, and more |
| **Social Skills** | 17 social media skills for content creation, analytics, voice building, and engagement |
| **Transitions Engine** | 21 UI animation recipes with motion tokens, refine agent, and CSS transition optimization |
| **CLI** | Command-line interface for agent management, workflow control, system monitoring, skills, transitions |
| **Dashboard UI** | Real-time agent monitoring, performance charts, task tracking, agent status table, transitions gallery |

---

## 🏗️ Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                        MIMO 2.6 CLI                          │
│                  @optimus/cli — Command Interface                │
└─────────────────────┬───────────────────────────────────────┘
                      │
┌─────────────────────┴───────────────────────────────────────┐
│                     Orchestrator Layer                        │
│  ┌──────────────┐  ┌───────────────┐  ┌──────────────────┐  │
│  │ AgentRegistry │  │ TaskOrchestr  │  │   SwarmHub       │  │
│  │ Registration, │  │  ator         │  │   Coordination,  │  │
│  │ Discovery     │  │  Queuing,Rtr  │  │   Topology,Phsed │  │
│  └──────┬───────┘  └──────┬────────┘  └───────┬──────────┘  │
│         │                 │                    │              │
│  ┌──────┴─────────────────┴────────────────────┴──────────┐  │
│  │              Providers Layer (12 LLMs)                  │  │
│  │     OpenAI · Anthropic · Google · Meta · Mistral       │  │
│  │     Cohere · DeepSeek · Grok · Perplexity · Together   │  │
│  │               Groq · Fireworks                          │  │
│  └────────────────────────────────────────────────────────┘  │
└─────────────────────┬───────────────────────────────────────┘
                      │
┌─────────────────────┴───────────────────────────────────────┐
│                    Execution Layer                            │
│  ┌──────────────┐  ┌───────────────┐  ┌──────────────────┐  │
│  │ SkillsEngine │  │ WorkflowEng   │  │   MCP Layer      │  │
│  │ Loading,Chn  │  │ DAG,TopoSort  │  │   Server, Broker │  │
│  │ Exec,Chain   │  │ Cycle Detect  │  │   Transports     │  │
│  └──────────────┘  └───────────────┘  └──────────────────┘  │
└─────────────────────┬───────────────────────────────────────┘
                      │
┌─────────────────────┴───────────────────────────────────────┐
│                    Reasoning & Memory Layer                    │
│  ┌──────────────┐  ┌───────────────┐  ┌──────────────────┐  │
│  │ Second Brain │  │ GraphReason   │  │   PromptEngine   │  │
│  │ Memory Store │  │ ing           │  │   Templates,     │  │
│  │ HNSW Index   │  │ Build,Query   │  │   Rendering      │  │
│  └──────────────┘  └───────────────┘  └──────────────────┘  │
└─────────────────────┬───────────────────────────────────────┘
                      │
┌─────────────────────┴───────────────────────────────────────┐
│                    Extension Layer                             │
│  ┌──────────────┐  ┌──────────────────┐                     │
│  │ PluginSystem │  │   @optimus/ui       │                     │
│  │ Lifecycle,   │  │   Dashboard      │                     │
│  │ Dependencies │  │   Real-time Mon  │                     │
│  └──────────────┘  └──────────────────┘                     │
└─────────────────────────────────────────────────────────────┘
```

---

## 📦 Packages

MIMO 2.6 is organized as a pnpm monorepo with 16 packages:

| Package | Description | Status |
|---|---|---|
| [`@optimus/core`](./packages/core) | Shared types, event bus, error classes, utility types | ✅ Core |
| [`@optimus/orchestrator`](./packages/orchestrator) | Agent orchestration, swarm coordination, task management, multi-LLM providers | ✅ Core |
| [`@optimus/skills-engine`](./packages/skills-engine) | Skill loading, execution, chaining, and registry (70+ skills) | ✅ Core |
| [`@optimus/workflow-engine`](./packages/workflow-engine) | DAG-based workflow definition and execution | ✅ Core |
| [`@optimus/mcp`](./packages/mcp) | Model Context Protocol server, broker, and transports (+ context manager) | ✅ Core |
| [`@optimus/second-brain`](./packages/second-brain) | Persistent memory store, HNSW vector indexing, memory compression | ✅ Core |
| [`@optimus/graph-reasoning`](./packages/graph-reasoning) | Knowledge graph construction and query engine | ✅ Core |
| [`@optimus/prompt-engine`](./packages/prompt-engine) | Template management and prompt building | ✅ Core |
| [`@optimus/plugin-system`](./packages/plugin-system) | Extensible plugin loading and lifecycle management | ✅ Core |
| [`@optimus/agent-templates`](./packages/agent-templates) | 15+ pre-built agent templates for major AI platforms | 🆕 Extended |
| [`@optimus/taste-engine`](./packages/taste-engine) | AI output quality evaluation with taste profiles | 🆕 Extended |
| [`@optimus/marketing-skills`](./packages/marketing-skills) | 47 AI-powered marketing skills | 🆕 Extended |
| [`@optimus/social-skills`](./packages/social-skills) | 17 social media marketing skills | 🆕 Extended |
| [`@optimus/transitions-engine`](./packages/transitions-engine) | 21 UI animation recipes, motion tokens, refine agent | 🆕 Extended |
| [`@optimus/cli`](./packages/cli) | Command-line interface (all packages surfaced) | ✅ Core |
| [`@optimus/ui`](./packages/ui) | Agent operations dashboard UI + transitions gallery | ✅ Core |

---

## 🚀 Quick Start

### Prerequisites

- **Node.js** >= 20.0.0
- **pnpm** >= 9.0.0

### Installation

```bash
# Clone the repository
git clone https://github.com/mimo/mimo-2.6.git
cd mimo-2.5

# Install all dependencies
pnpm install

# Build all packages
pnpm build

# Run the CLI
pnpm cli -- help
```

### Build Individual Packages

```bash
# Build specific packages
pnpm build:core          # @optimus/core
pnpm build:orchestrator  # @optimus/orchestrator
pnpm build:skills        # @optimus/skills-engine
pnpm build:workflows     # @optimus/workflow-engine
pnpm build:mcp           # @optimus/mcp
pnpm build:brain         # @optimus/second-brain

# Run all tests
pnpm test
```

---

## 💡 Example: Create and Run a Swarm

```typescript
import { EventBus } from '@optimus/core';
import { AgentRegistry, SwarmHub, SwarmConfigBuilder } from '@optimus/orchestrator';

// 1. Create the event bus
const bus = new EventBus();

// 2. Register agents
const registry = new AgentRegistry(bus);
registry.register({
  id: 'researcher-1',
  name: 'Alpha-1',
  role: 'Research Analyst',
  domain: 'research',
  description: 'Researches and analyzes information',
  capabilities: [
    { name: 'search', description: 'Web search', version: '1.0' },
    { name: 'analyze', description: 'Data analysis', version: '1.0' },
  ],
  config: { maxConcurrency: 3, timeout: 30000, retryAttempts: 3, allowedTools: [] },
});

// 3. Configure and start a swarm
const swarmHub = new SwarmHub(registry, bus);
await swarmHub.initialize({
  name: 'research-swarm',
  topology: 'hierarchical-mesh',
  maxAgents: 5,
  messageTimeout: 60000,
  retryAttempts: 3,
  healthCheckInterval: 30000,
  loadBalancingStrategy: 'capability-match',
});

// 4. Submit tasks
const task = await swarmHub.submitTask({
  type: 'research',
  title: 'Analyze Codebase',
  description: 'Analyze the newly pushed code',
  priority: 'high',
  input: { repo: 'my-org/my-repo', depth: 'full' },
  requiredCapabilities: ['search', 'analyze'],
  metadata: {},
  createdAt: new Date().toISOString(),
  timeout: 60000,
});

// 5. Monitor results
bus.on('task:completed', (event) => {
  console.log('Task completed:', event.data);
});
```

---

## 🧪 Running Tests

```bash
# Run all tests
pnpm test

# Run specific package tests
pnpm test:core
pnpm test:orchestrator
```

---

## 🔌 MCP Integration Example

```typescript
import { MCPServer } from '@optimus/mcp';
import { StdioTransport, HTTPTransport } from '@optimus/mcp/transport';

// Create an MCP server
const server = new MCPServer({
  name: 'mimo-agent-server',
  version: '0.1.0',
  transport: 'stdio',
  tools: [
    {
      name: 'execute_skill',
      description: 'Execute a skill by name',
      inputSchema: { type: 'object', properties: { skillName: { type: 'string' } } },
      handler: 'skill_executor',
    },
  ],
  capabilities: ['skills', 'memory'],
  config: {},
});

// Connect via stdio transport
const transport = new StdioTransport();
transport.onRequest(async (msg) => {
  return server.handleRequest(msg);
});
transport.start();
```

---

## 🧠 Memory & Vector Search

```typescript
import { MemoryStore } from '@optimus/second-brain';
import { HnswLite, cosineSimilarity } from '@optimus/second-brain';

// Store memories
const memory = new MemoryStore();
memory.store('mem-1', {
  content: 'Research findings on agent orchestration patterns',
  tags: ['research', 'agents'],
  source: 'researcher-1',
});

// Vector search with HNSW
const index = new HnswLite(16, 200, 10000, 'cosine');
index.add('vec-1', new Float32Array([0.1, 0.2, 0.3, 0.4]));
index.add('vec-2', new Float32Array([0.9, 0.8, 0.7, 0.6]));

const results = index.search(new Float32Array([0.15, 0.25, 0.35, 0.45]), 5);
console.log('Top matches:', results);
```

---

## 📖 Documentation

| Document | Description |
|---|---|
| [ARCHITECTURE.md](./ARCHITECTURE.md) | Detailed architecture, data flow, and design patterns |
| [GETTING_STARTED.md](./GETTING_STARTED.md) | End-to-end tutorial with working examples |
| [AGENTS.md](./AGENTS.md) | AI agent configuration and behavior guide |
| [CLAUDE.md](./CLAUDE.md) | Claude-specific setup and usage instructions |
| [CONTRIBUTING.md](./CONTRIBUTING.md) | How to contribute to MIMO 2.6 |
| [INTEGRATION-PLAN.md](./INTEGRATION-PLAN.md) | Integration plan across all reference repositories |
| [docs/api/INDEX.md](./docs/api/INDEX.md) | API reference documentation |
| [docs/](./docs) | Full documentation directory |

---

## 🔗 Reference Repositories

MIMO 2.6 synthesizes patterns from these open-source projects:

| Repository | Pattern Used |
|---|---|
| [ruflo-main](https://github.com/ruflo/ruflo) | Agent coordination, MCP layer, HNSW vector index, type system |
| [superpowers-main](https://github.com/superpowers/superpowers) | Skill architecture, brainstorming, SDD generation, parallel dispatch |
| [OpenSpace](https://github.com/openspace/OpenSpace) | Workflow engine, skill registry, analytics, dashboard |
| [Second Brain 2.0](https://github.com/secondbrain/SecondBrain) | Memory systems, knowledge structures, pattern detection |
| [ECC-main](https://github.com/ecc/ECC) | Agent definitions, plugin/command architecture, agent teams |
| [graphify-8](https://github.com/graphify/graphify) | Knowledge graph construction, LLM-powered query engine |
| [free-claude-code-main](https://github.com/freeclaude/free-claude-code) | Multi-LLM provider system, model routing, provider catalog |
| [CLI-Anything-main](https://github.com/clianything/CLI-Anything) | CLI architecture, command patterns |
| [ui-ux-pro-max-skill-main](https://github.com/uiuxpromax/ui-ux-pro-max) | Dashboard design, data visualization, responsive UI |
| [claude-peers-mcp-main](https://github.com/claudepeers/claude-peers-mcp) | MCP broker daemon, peer discovery, messaging |
| [agent-skills-main](https://github.com/agentskills/agent-skills) | Agent transcript tools, session viewer, autoreview |
| [open-design-main](https://github.com/opendesign/open-design) | Design system, component templates, CSS grid patterns |
| [Obsidian-CLI-skill-main](https://github.com/obsidiancli/Obsidian-CLI) | CLI documentation patterns, command reference |
| [lead-scraper](https://github.com/leadscraper/lead-scraper) | Data extraction patterns (adapted for agent swarms) |
| [autoresearch-master](https://github.com/autoresearch/autoresearch) | Autonomous research agent patterns |
| [CL4R1T4S-main](https://github.com/cl4r1t4s/cl4r1t4s) | Agent template system, pre-built platform configurations |
| [claude-mem-main](https://github.com/claudemem/claude-mem) | Memory compression, session persistence, summarization |
| [context7-master](https://github.com/context7/context7) | Context management, library/doc search, auth patterns |
| [marketingskills-main](https://github.com/marketingskills/marketingskills) | 47 AI marketing skills library (SEO, content, ads, CRO) |
| [skills-main](https://github.com/skilliverse/skills) | Enhanced skill modules (docx, pdf, mcp-builder, frontend-design) |
| [social-media-skills-main](https://github.com/socialskills/social-media-skills) | 17 social media skills (content, analytics, design) |
| [taste-skill-main](https://github.com/tasteskill/taste-skill) | Quality evaluation engine with taste profiles and calibration |
| [transitions.dev-main](https://github.com/transitionsdev/transitions.dev) | 21 UI animation recipes, motion tokens, CSS refine agent |

---

## 📄 License

[MIT](LICENSE)

---

## 🤝 Contributing

Contributions are welcome! See [CONTRIBUTING.md](./CONTRIBUTING.md) for guidelines.

<p align="center">Built with ❤️ by the MIMO team</p>
