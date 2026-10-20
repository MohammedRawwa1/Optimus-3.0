# Optimus 3.0 documentation

> Product name is **Optimus 3.0**. A few identifier-shaped tokens remain as
> `mimo*` on purpose because they match code and config that were intentionally
> not renamed (`MimoEvent`, `mimo_*` localStorage keys, `mimo-logo.svg`,
> `vnd.mimo`, `api.mimo.ai`). Everything else has been rebranded.

## Start here

| Doc | What it is |
|---|---|
| [`deep-value-plan.md`](./deep-value-plan.md) | **The delivered plan.** Mine → distill → prove; themes T1–T7, waves 1–5 — all shipped with proof tests. |
| [`architecture-spec.md`](./architecture-spec.md) | System architecture and layers. |
| [`developer-guide.md`](./developer-guide.md) | Local setup, packages, commands. |
| [`deployment-docker-kubernetes.md`](./deployment-docker-kubernetes.md) | **Containerize & deploy:** Docker, Compose, Kubernetes (HA data tier + load balancer), Helm chart, CI/CD. |
| [`deployment-stack.md`](./deployment-stack.md) | Deployment topology and runtime config. |
| [`security-blueprint.md`](./security-blueprint.md) | Threat model, auth, safety seams. |

## Reference

| Doc | What it is |
|---|---|
| [`system-prompt.md`](./system-prompt.md) | The agent system prompt and context assembly contract. |
| [`skills-library.md`](./skills-library.md) | Built-in skills catalog. |
| [`workflow-library.md`](./workflow-library.md) | Built-in workflows catalog. |
| [`plugin-mcp-manifest.md`](./plugin-mcp-manifest.md) | Plugin / MCP manifest format. |
| [`database-schema.md`](./database-schema.md) | Persistence schema (primary: PostgreSQL). |
| [`guide-getting-started-api-keys-and-nextjs.md`](./guide-getting-started-api-keys-and-nextjs.md) | End-to-end walkthrough: API keys → Next.js UI. |
| [`humanizer.md`](./humanizer.md) | Humanizer skill reference. |
| [`api/`](./api) | Generated TypeDoc API reference (`pnpm docs`). |

## Eval corpus

Failure-mode evals live in [`../evals/`](../evals). Run them with `pnpm evals`;
they execute as their own CI job (`.github/workflows/ci.yml`) separate from unit
tests. Each scenario maps to a named Optimus subsystem.

## Removed

Superseded MIMO 2.6-era planning and spec docs were deleted once their content
was fully delivered or captured by `deep-value-plan.md`:
`consolidation-plan.md`, `integration-plan.md`, `fullstack-ai-spec.md`,
`platform-architecture-diagram.md`, `ip-audit.md`, `whitepaper-ai-operating-system.md`.
