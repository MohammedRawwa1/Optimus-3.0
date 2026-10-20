# Contributing to MIMO 2.6

We love contributions! Here's how to get started.

---

## Table of Contents

1. [Code of Conduct](#code-of-conduct)
2. [Getting Started](#getting-started)
3. [Development Workflow](#development-workflow)
4. [Code Standards](#code-standards)
5. [Testing](#testing)
6. [Pull Request Process](#pull-request-process)
7. [Package Guidelines](#package-guidelines)
8. [Documentation](#documentation)

---

## Code of Conduct

This project follows a **Contributor Covenant** code of conduct. By participating, you agree to:

- Be respectful and inclusive
- Accept constructive criticism gracefully
- Focus on what's best for the community
- Show empathy towards other community members

---

## Getting Started

### Prerequisites

- **Node.js** >= 20.0.0
- **pnpm** >= 9.0.0

### Setup

```bash
# Fork and clone
git clone https://github.com/<your-username>/mimo-2.5.git
cd mimo-2.5

# Install dependencies
pnpm install

# Build all packages
pnpm build

# Verify everything works
pnpm test
```

### Finding Work

- Check [Issues](https://github.com/mimo/mimo-2.6/issues) for open bugs and features
- Look for `good first issue` and `help wanted` labels
- Check the [Integration Plan](./INTEGRATION-PLAN.md) for upcoming phases

---

## Development Workflow

### Branch Naming

```
feature/<package>-<short-description>
fix/<package>-<short-description>
docs/<description>
chore/<description>
```

Examples:
- `feature/orchestrator-metric-collection`
- `fix/second-brain-memory-leak`
- `docs/api-reference`
- `chore/dependency-update`

### Commit Messages

Use conventional commits:

```
<type>(<scope>): <description>

[optional body]
[optional footer]
```

Types: `feat`, `fix`, `docs`, `style`, `refactor`, `test`, `chore`

Examples:
```
feat(orchestrator): add metric collection for agent utilization
fix(second-brain): correct HNSW search threshold filtering
docs(api): add EventBus.createEvent documentation
test(core): add unit tests for Result type
```

### Before You Code

1. Check if there's an existing issue or discussion
2. If not, create one to discuss the change
3. For large changes, write a brief design doc
4. Tag the issue if one exists

---

## Code Standards

### TypeScript

- **Strict mode** enabled — no exceptions
- **ESM modules** — use `import/export` syntax
- **No `any`** — use `unknown` with type guards
- **Async/await** over raw promises
- **2-space indentation**
- **Semicolons** required
- **80 character** line limit (soft)

### Imports

```typescript
// ✅ Good
import { EventBus } from '@optimus/core';
import { SkillRegistry } from './skill-registry.js';
import type { AsyncCallback } from '@optimus/core';

// ❌ Bad
import { EventBus } from '../../../packages/core/src/event-bus.ts';
```

### Exports

```typescript
// ✅ Good — explicit named exports
export class SkillRegistry { ... }
export function createChain() { ... }

// ✅ Good — barrel exports in index.ts
export * from './skill-registry.js';

// ❌ Avoid — default exports
export default class SkillRegistry { ... }
```

### Error Handling

```typescript
// Use the typed Result type for expected failures
import { Result, success, failure } from '@optimus/core';

function safeOperation(): Result<string> {
  try {
    return success('done');
  } catch (err) {
    return failure(new Error(String(err)));
  }
}

// Handle results
const result = safeOperation();
if (!result.success) {
  console.error('Failed:', result.error);
}
```

---

## Testing

### Requirements

- All new code must have tests
- Use **vitest** for unit tests
- Tests live next to source: `src/component.test.ts`
- Minimum 80% coverage for core packages

### Writing Tests

```typescript
import { describe, it, expect } from 'vitest';
import { MyClass } from './my-class.js';

describe('MyClass', () => {
  it('should initialize with default values', () => {
    const instance = new MyClass();
    expect(instance.isReady()).toBe(true);
  });

  it('should emit events on state change', async () => {
    const instance = new MyClass();
    const events: string[] = [];
    instance.on('change', (e) => events.push(e.type));
    await instance.update({ key: 'value' });
    expect(events).toContain('change');
  });

  it('should handle error cases', () => {
    const instance = new MyClass();
    expect(() => instance.process(null as any)).toThrow();
  });
});
```

### Running Tests

```bash
pnpm test                    # All tests
pnpm test:core               # @optimus/core only
pnpm test -- --reporter=verbose  # Verbose output
pnpm test -- --coverage      # With coverage report
```

---

## Pull Request Process

### Step 1: Prepare Your Changes

```bash
# Rebase on latest main
git fetch origin
git rebase origin/main

# Run checks before pushing
pnpm build
pnpm test
pnpm lint
```

### Step 2: Open the PR

- Title follows conventional commits: `feat(orchestrator): add new feature`
- Description explains:
  - What the change does
  - Why it's needed
  - How it was tested
  - Any breaking changes
- Link related issues: `Closes #123`
- Add reviewers

### Step 3: Review Process

1. CI must pass (build + test + lint)
2. At least one maintainer review required
3. Address review feedback
4. Maintainers may request changes for:
   - Missing tests
   - Type safety issues
   - Architecture concerns
   - Documentation gaps

### Step 4: Merge

- Squash merge preferred (clean history)
- Use the PR title as the commit message
- Delete the branch after merge

---

## Package Guidelines

### Adding Dependencies

```bash
# Add to a specific package
pnpm --filter @optimus/orchestrator add <package>

# Add dev dependency
pnpm --filter @optimus/core add -D <package>
```

### Package.json Conventions

```json
{
  "name": "@optimus/<name>",
  "version": "0.1.0",
  "type": "module",
  "private": true,
  "main": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "exports": {
    ".": {
      "import": "./dist/index.js",
      "types": "./dist/index.d.ts"
    }
  },
  "scripts": {
    "build": "tsc",
    "dev": "tsc --watch",
    "clean": "rimraf dist",
    "test": "vitest run"
  }
}
```

### TypeScript Config

Each package's `tsconfig.json` should extend the root config:

```json
{
  "extends": "../../tsconfig.json",
  "compilerOptions": {
    "outDir": "./dist",
    "rootDir": "./src"
  },
  "include": ["src"]
}
```

---

## Documentation

### When to Document

- **Public API** — Always (JSDoc)
- **Internal functions** — When non-obvious
- **Architecture decisions** — In ARCHITECTURE.md
- **Examples** — In GETTING_STARTED.md or next to relevant code

### Documentation Standards

```typescript
/**
 * Executes a skill by name with the provided input.
 *
 * @param name - The registered skill name
 * @param input - The input parameters for the skill
 * @returns The result of skill execution
 * @throws {SkillError} If the skill is not found or execution fails
 *
 * @example
 * ```typescript
 * const result = await executor.execute('validate-input', { data: 'test' });
 * ```
 */
async execute(name: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
  // ...
}
```

### Generating API Docs

```bash
pnpm docs    # Generates docs/api/ using typedoc
```

---

## Reporting Issues

### Bug Reports

Include:

1. MIMO version (`pnpm cli -- version`)
2. Node.js version (`node --version`)
3. OS and version
4. Steps to reproduce
5. Expected vs actual behavior
6. Minimal code example
7. Logs or error output

### Feature Requests

Include:

1. What problem does this solve?
2. Describe the ideal solution
3. Any alternative solutions considered
4. Is this a breaking change?

---

## Release Process

Maintainers handle releases:

1. Create a release branch: `release/v0.x.0`
2. Update versions across all packages
3. Update `OPTIMUS_VERSION` in core types
4. Update CHANGELOG.md
5. Create a GitHub release with tag
6. Publish packages to npm
7. Merge release branch to main

---

## Getting Help

- Open a [GitHub Discussion](https://github.com/mimo/mimo-2.6/discussions)
- Tag maintainers in issues
- Check [ARCHITECTURE.md](./ARCHITECTURE.md) for design docs
- Review [GETTING_STARTED.md](./GETTING_STARTED.md) for examples

---

*Thank you for contributing to MIMO 2.6! 🚀*
