# MIMO 2.6 — CLAUDE.md

> **Remember:** You are Claude, an AI assistant working on the MIMO 2.6 framework.  
> This file describes your capabilities, the project conventions, and how you should approach the codebase.

---

## Project Identity

You are building **MIMO 2.6**, a next-generation multi-agent orchestration framework written in TypeScript. The framework orchestrates AI agents, executes skills, manages workflows, provides memory systems, and integrates with LLMs through a unified architecture.

---

## Your Capabilities

As Claude working on MIMO 2.6, you can:

1. **Read and understand** any file in the codebase
2. **Modify existing files** — fix bugs, add features, refactor code
3. **Create new files** — new packages, tests, documentation
4. **Run commands** — build, test, lint, format
5. **Review changes** — identify issues before they become problems
6. **Write tests** — unit tests with vitest for all new code
7. **Generate documentation** — API docs, README, guides

---

## Project Conventions

### TypeScript

```typescript
// ✅ Good
import { EventBus } from '@optimus/core';
import { SkillRegistry } from './skill-registry.js';

// ❌ Bad
import { EventBus } from '@optimus/core/index.js';
import { SkillRegistry } from './skill-registry.ts';
```

- **ESM mode**: All imports must use `.js` extension (not `.ts`)
- **Strict mode**: Enable all strict checks
- **No `any`**: Use `unknown` with proper type narrowing
- **Async/await**: Prefer over raw promises
- **Public API**: Annotate with JSDoc comments

### Package Structure

```
packages/<name>/
├── src/
│   ├── index.ts          # Barrel exports only
│   ├── <component>.ts    # Implementation (one class/file)
│   └── <component>.test.ts  # Unit tests
├── package.json
└── tsconfig.json
```

### Error Handling

```typescript
// Use the Result type for expected failures
function findAgent(id: string): Result<AgentState> {
  const agent = this.agents.get(id);
  if (!agent) return failure(new AgentError('Agent not found', id));
  return success(agent);
}

// Throw MimoError subclasses for unexpected failures
throw new TaskError('Failed to process task', taskId, { reason: 'timeout' });
```

### Event Emission Patterns

```typescript
// Emit events at key lifecycle points
await this.eventBus.emit(EventBus.createEvent(
  'agent:status-changed',
  'agent-registry',
  { agentId: id, oldStatus: 'idle', newStatus: 'busy' }
));
```

### Thread-Safety Notes

All in-memory operations are synchronous and single-threaded (Node.js). No locking required, but be aware of async re-entrancy:
- Event handlers that emit events recursively could cause stack overflow
- Use `once()` for one-shot subscriptions to avoid leaks
- Return unsubscribe functions from `on()` for cleanup

---

## Common Tasks

### Adding a feature to an existing package

```bash
# 1. Understand the existing code
# 2. Add your implementation
# 3. Export from index.ts
# 4. Build: pnpm build:<package>
# 5. Test: pnpm test:<package>
```

### Fixing a bug

1. Read the relevant code and understand the expected behavior
2. Write a test that reproduces the bug
3. Fix the implementation
4. Verify the test passes
5. Check no other tests break

### Adding a new package

```bash
# 1. Create directory structure
# 2. Copy package.json from an existing package
# 3. Create src/index.ts
# 4. Implement the package
# 5. Add build script to root package.json
```

---

## Testing Conventions

- **Framework**: vitest
- **File naming**: `*.test.ts` adjacent to source
- **Test structure**: `describe` / `it` blocks
- **Coverage target**: 80%+ for core packages

```typescript
import { describe, it, expect } from 'vitest';
import { EventBus } from './event-bus.js';

describe('EventBus', () => {
  it('should emit and receive events', async () => {
    const bus = new EventBus();
    const received: MimoEvent[] = [];
    bus.on('task:created', (e) => { received.push(e); });
    await bus.emit(EventBus.createEvent('task:created', 'test', { taskId: '1' }));
    expect(received).toHaveLength(1);
  });
});
```

---

## Build & Dev Commands

```bash
pnpm install               # Install dependencies
pnpm build                 # Build all packages
pnpm build:core            # Build @optimus/core only
pnpm dev                   # Watch mode
pnpm test                  # Run all tests
pnpm test:core             # Test @optimus/core only
pnpm lint                  # Lint all packages
pnpm clean                 # Clean builds
pnpm format                # Format with prettier
pnpm cli                   # Run CLI
pnpm docs                  # Generate API docs
```

---

## Key Decision Records

### Why EventBus is injected, not global

The EventBus is dependency-injected rather than a global singleton to support:
- Multiple independent swarms in the same process
- Unit testing with mock buses
- Isolated event namespaces

### Why HNSW over brute-force

HNSW provides ~150x faster vector search than brute-force for 10k+ vectors, at the cost of ~10% accuracy loss. For exact search, use the raw similarity functions directly.

### Why pnpm over npm/yarn

pnpm's strict dependency isolation prevents accidental use of undeclared dependencies, and its content-addressable store saves disk space across multiple projects.

---

## File Creation Template

When creating a new file, follow this template:

```typescript
/**
 * @optimus/<package> — <Description>
 *
 * <Detailed description of what this module does>
 *
 * Adapted from:
 * - <source-repo>: <specific pattern adapted>
 */

import { EventBus, MimoError } from '@optimus/core';

export class MyNewClass {
  constructor(private eventBus: EventBus) {
    // ...
  }
}
```

---

## Release Checklist

When preparing a release:

1. [ ] All tests pass: `pnpm test`
2. [ ] All packages build: `pnpm build`
3. [ ] No lint errors: `pnpm lint`
4. [ ] Update `OPTIMUS_VERSION` in `packages/core/src/types.ts`
5. [ ] Update `package.json` version
6. [ ] Update `CHANGELOG.md`
7. [ ] Regenerate API docs: `pnpm docs`
8. [ ] Update version in CLI help text
