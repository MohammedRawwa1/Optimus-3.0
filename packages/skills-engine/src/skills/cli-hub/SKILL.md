---
name: "cli-hub"
description: "Generate agent-native CLIs from any code repository using a 7-phase pipeline adapted from CLI-Anything. Transforms GUI applications, web services, and libraries into structured, agent-controllable CLI tools."
tags: ["cli-generation", "agent-native", "harness", "pipeline", "automation"]
version: "1.0.0"
---

# CLI-Hub: Agent-Native CLI Generator

## Overview

CLI-Hub generates structured, agent-native CLI harnesses from any code repository. It follows CLI-Anything's proven 7-phase methodology to transform GUI applications, web services, SDKs, and libraries into command-line tools that AI agents can control deterministically.

## The 7-Phase Pipeline

### Phase 1: Codebase Analysis

Analyze the target repository to understand its architecture, backend engine, data model, and existing CLI surface.

**Steps:**
1. **Identify backend engine** — Find the core library/framework (e.g., MLT for video editors, ImageMagick for image tools)
2. **Map actions to APIs** — Catalog function calls corresponding to GUI actions
3. **Identify data model** — Determine file formats and project state representation (XML, JSON, binary, database)
4. **Find existing CLI tools** — Discover CLI tools shipped with the backend (`melt`, `ffmpeg`, `convert`)
5. **Catalog command/undo system** — Map command pattern operations to CLI commands

### Phase 2: CLI Architecture Design

Design the CLI's interaction model, command groups, state model, and output formats.

**Interaction Model:**
- **Stateful REPL** — For interactive agent sessions with persistent state
- **Subcommand CLI** — For scripting and pipeline use
- **Both** (recommended) — Dual-mode CLI that works both ways

**Command Groups:**
- `project` — new, open, save, close, info
- `<domain>` — Core operations for the software's purpose
- `import` / `export` — File I/O and format conversion
- `config` — Settings and preferences
- `session` — Undo, redo, history, status

### Phase 3: Implementation

Build the CLI using Click (Python) or a comparable framework.

**Order:**
1. Data layer — XML/JSON project file manipulation
2. Probe/info commands — Let agents inspect before modifying
3. Mutation commands — One command per logical operation
4. Backend integration — Module wrapping real software CLI
5. Rendering/export — Generate intermediate files, invoke real software
6. Session management — State persistence, undo/redo
7. REPL with unified skin — Interactive mode wrapping subcommands

### Phase 4: Test Planning

Create test plan (TEST.md) before writing any test code.

**Plan sections:**
- Test inventory — Files and estimated test counts
- Unit test plan — Module, functions, edge cases
- E2E test plan — Real-world scenarios and output verification
- Workflow scenarios — Multi-step operations

### Phase 5: Test Implementation

Write and run tests based on the test plan.

**Layers:**
1. Unit tests — Isolated, synthetic data
2. E2E intermediate files — Structural correctness
3. E2E true backend — Real software invocation
4. CLI subprocess — Installed command verification

### Phase 6: Documentation

Generate SKILL.md, README.md, and TEST.md results.

**Outputs:**
- SKILL.md — Agent-discoverable skill definition
- README.md — User-facing documentation
- TEST.md — Test plan + results

### Phase 7: Publishing

Package CLI for distribution via pip, npx, or registry.

**Steps:**
1. Create setup.py with PEP 420 namespace package
2. Pin dependencies and entry points
3. Submit to CLI-Hub registry (or local registry)

## Principles

- **Use the real software** — Never reimplement rendering in Python. Call the actual backend.
- **Verify everything** — Don't trust exit codes. Check magic bytes, structure, content.
- **Agent-native by default** — `--json` flag on every command. REPL for interactive use.
- **Fail loudly** — Clear error messages for agents to self-correct.
- **Idempotent commands** — Running the same command twice must be safe.
- **Introspection first** — `info`, `list`, `status` commands before mutation.

## Usage

```
/cli-hub <repository-path-or-url>    # Run full 7-phase pipeline
/cli-hub:refine <path> [focus]       # Refine existing harness
/cli-hub:test <path>                 # Run tests and update docs
/cli-hub:validate <path>             # Validate against standards
```
