# MIMO 2.6 — AI Agent Guide

> **Purpose:** This file configures AI coding assistants working on the MIMO 2.6 codebase.  
> **Inspired by:** superpowers-main, ruflo-main, ECC-main agent patterns

---

## Overview

MIMO 2.6 is a TypeScript monorepo using pnpm workspaces. It provides a modular framework for building multi-agent AI systems with orchestration, skill execution, workflow management, memory systems, MCP integration, and multi-LLM support.

---

## Project Structure

```
mimo-2.6/
├── packages/
│   ├── core/                 # Shared types, EventBus, error classes
│   ├── orchestrator/         # Agent registry, task orchestration, swarm coordination, providers
│   ├── skills-engine/        # Skill registry, executor, chaining (70+ built-in skills)
│   ├── workflow-engine/      # DAG definitions, topological sort, execution
│   ├── mcp/                  # MCP server, broker, transports (stdio/HTTP/WebSocket) + context manager
│   ├── second-brain/         # Memory store, HNSW vector indexing, memory compression
│   ├── graph-reasoning/      # Knowledge graph builder, query engine
│   ├── prompt-engine/        # Template manager, variable rendering
│   ├── plugin-system/        # Plugin loader, lifecycle management
│   ├── agent-templates/      # 15+ pre-built agent templates for major AI platforms
│   ├── taste-engine/         # AI output quality evaluation with taste profiles
│   ├── marketing-skills/     # 47 AI-powered marketing skills (SEO, content, ads, CRO)
│   ├── social-skills/        # 17 social media skills (content, analytics, design)
│   ├── transitions-engine/   # 21 UI animation recipes, motion tokens, refine agent
│   ├── cli/                  # Command-line interface (all packages surfaced)
│   └── ui/                   # Dashboard UI + transitions gallery
├── docs/
│   └── api/                  # API reference documentation
├── package.json              # Root workspace config
├── pnpm-workspace.yaml       # Workspace definition
└── tsconfig.json             # Root TypeScript config
```

---

## Development Workflow

### Building

```bash
pnpm install          # Install all dependencies
pnpm build            # Build all packages
pnpm build:core       # Build specific: @optimus/core
pnpm dev              # Watch mode for all packages
pnpm clean            # Clean all build artifacts
```

### Testing

```bash
pnpm test             # Run all tests
pnpm test:core        # Test specific: @optimus/core
pnpm test:orchestrator # Test specific: @optimus/orchestrator
```

### CLI

```bash
pnpm cli -- help      # Run the CLI
pnpm cli -- version   # Check version
```

---

## Architecture Principles

1. **Dependency injection** — `EventBus` is injected into all components
2. **Event-driven communication** — Components communicate via pub/sub, not direct calls
3. **Layered architecture** — Core → Orchestration → Execution → Memory → Extension
4. **Modular packages** — Each package has a single responsibility and clean exports
5. **Type safety** — Full TypeScript with strict mode, all exports typed

---

## Package Conventions

Each package follows this structure:

```
packages/<name>/
├── src/
│   ├── index.ts          # Public API exports
│   └── *.ts              # Implementation files
├── package.json          # Package config with @optimus/<name> name
└── tsconfig.json         # TypeScript config extending root
```

### Package Rules

- **Exports** — Only export what's needed via `src/index.ts`. Use barrel exports.
- **Imports** — Use `.js` extensions for local imports (TypeScript ESM convention)
- **Naming** — Classes: PascalCase; functions/variables: camelCase; constants: UPPER_CASE
- **No circular dependencies** — Use dependency graph: `core` depends on nothing, all others depend on `core`

---

## Core Patterns

### Event Bus

```typescript
import { EventBus } from '@optimus/core';

// Create (or inject) the bus
const bus = new EventBus();

// Subscribe
const unsubscribe = bus.on('task:completed', async (event) => {
  console.log('Task done:', event.data.taskId);
});

// Emit
await bus.emit(EventBus.createEvent(
  'task:completed',
  'my-component',
  { taskId: 't-001', result: 'success' }
));

// Clean up
unsubscribe();
```

### Error Handling

```typescript
import { MimoError, AgentError, TaskError, failure, success } from '@optimus/core';

// Use Result type for recoverable operations
function processTask(id: string): Result<Output> {
  try {
    return success({ id, status: 'done' });
  } catch (err) {
    return failure(new TaskError('Processing failed', id));
  }
}

// Handle errors
const result = processTask('t-001');
if (result.success) {
  console.log(result.value);
} else {
  throw result.error;
}
```

### Creating Standard Exports

```typescript
// index.ts
export * from './my-class.js';
export * from './my-function.js';
```

---

## Adding a New Package

1. Create `packages/<name>/` directory
2. Add `package.json`:
   ```json
   {
     "name": "@optimus/<name>",
     "version": "0.1.0",
     "type": "module",
     "private": true,
     "main": "./dist/index.js",
     "types": "./dist/index.d.ts",
     "exports": { ".": { "import": "./dist/index.js", "types": "./dist/index.d.ts" } },
     "scripts": {
       "build": "tsc",
       "dev": "tsc --watch",
       "clean": "rm -rf dist",
       "test": "vitest run"
     }
   }
   ```
3. Add `tsconfig.json` extending root
4. Create `src/index.ts` with public exports
5. Add to `pnpm build:<name>` script in root `package.json`
6. Register in `packages/core/src/types.ts` `OPTIMUS_INFO.components`

---

## Testing Guidelines

- Use **vitest** for all tests
- Place tests next to source: `src/*.test.ts`
- Test public API, not internal implementation
- Use the EventBus for integration tests (subscribe to events, assert outcomes)

```typescript
// Example test
import { describe, it, expect } from 'vitest';
import { HnswLite } from './hnsw-lite.js';

describe('HnswLite', () => {
  it('should find nearest neighbors', () => {
    const hnsw = new HnswLite(4, 8, 50, 'cosine');
    hnsw.add('a', new Float32Array([1, 0, 0, 0]));
    hnsw.add('b', new Float32Array([0, 1, 0, 0]));
    const results = hnsw.search(new Float32Array([1, 0, 0, 0]), 2);
    expect(results[0].id).toBe('a');
    expect(results[0].distance).toBeGreaterThan(0.9);
  });
});
```

---

## Integration Patterns

### Connecting to MIMO from external tools

The MCP protocol is the recommended integration path:

```
External Tool ↔ MCP Transport (stdio/HTTP/WS) ↔ MCPServer ↔ MIMO Components
```

### Adding a new LLM provider

1. Add the provider config in `packages/orchestrator/src/providers.ts`
2. Add the provider to `PROVIDER_CATALOG`
3. Configure the `execute{Provider}()` method
4. Environment variable naming: `{PROVIDER}_API_KEY`

---

## Code Style

- **TypeScript** strict mode (`strict: true` in tsconfig)
- **ESM** modules (type: "module" in package.json)
- **2-space** indentation
- **Semicolons** required
- **JSDoc** on public exports
- **80 char** line limit (soft)
- **No `any`** — use `unknown` and type guards