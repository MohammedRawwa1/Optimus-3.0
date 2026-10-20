# Optimus eval corpus

The shape is borrowed from `hermes-agent-main/evals/`: each eval is a **named
failure mode**, not a unit test. A scenario injects a realistic fault into a real
Optimus subsystem and asserts the *user-visible outcome* — a refusal, a bounded
result, a labelled error — rather than an internal call.

## Layout

```
evals/
  harness.ts            EvalScenario / EvalContext / runScenario (framework-free)
  scenarios/<mode>.ts   one file per failure mode
  scenarios/index.ts    SCENARIOS registry
  run.test.ts           the runner: one `it` per scenario
  vitest.config.ts      dedicated config (kept out of `pnpm test`)
```

## Running

```bash
pnpm evals         # runs the whole corpus, separate from unit tests
pnpm evals -- <name>   # vitest filtering by file/id
```

`run.test.ts` fails with a message naming the scenario, its subsystem, and the
failure mode it protects, plus every check that did not pass.

## Scenarios

| id | subsystem | failure mode guarded |
|---|---|---|
| `approval_deny_dispatch` | approval-gate | denied tool calls reach the executor |
| `auth_pool_controls` | credential pool + jwt | dead keys reused; revoked tokens authenticate |
| `compaction` | compaction | unbounded tool observations overflow context |
| `browser_use` | browser seam | fabricated interactions / SSRF to private hosts |
| `codebase_navigability` | lsp seam | fabricated or hanging navigation |
| `cron_timeout_fork_race` | job scheduler | timed-out job reports success / loses schedule |
| `delegation_group_schema` | subagent manager | unknown delegation throws or fabricates |
| `dashboard_auth` | session security | revoked token / mismatched CSRF accepted |
| `delivery_flood_wire` | gateway registry | one flooded surface blocks the others |
| `auxiliary_resource_exhausted` | rate-limit / pool / sandbox | exhausted resource treated as healthy |

## Adding a scenario

1. Create `scenarios/<failure_mode>.ts` exporting an `EvalScenario` with
   `id`, `subsystem`, `failureMode`, and `run(ctx)`.
2. Drive the **real** module. Inject faults (fetch, transport, clock) rather
   than faking the subsystem.
3. Use `ctx.check` / `ctx.equals` / `ctx.refuses` so every assertion is
   reported, even when an earlier one fails.
4. Register it in `scenarios/index.ts`.
