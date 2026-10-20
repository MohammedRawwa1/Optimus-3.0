# Optimus 3.0 — Deep-Value Extraction Plan

Status: **delivered (T1–T7 + Wave 5–6)** · Supersedes `sweep-integration-plan.md` (fully delivered)
Scope: the reference harness, agent, and local-AI workspaces → `optimus 3.0/`

> **Delivery summary.** Every theme below now ships as a real module with a proof
> test, plus API/web exposure where it is user-facing. Verified green:
> `pnpm build` (19 packages), `pnpm --filter @optimus/orchestrator test`
> (525 tests / 42 files), `pnpm evals` (11 tests). The eval corpus runs as its own
> CI job (`.github/workflows/ci.yml`) separate from unit tests.
>
> **Out of scope here:** the security hardening pass (authz review, secret
> rotation, threat model) is deliberately deferred and tracked separately — the
> safety *modules* it builds on (SSRF unification, redaction, secret store) are
> delivered in T6.

The first sweep asked *"which features are missing?"* and closed the gap matrix.
This plan asks a sharper question: **what durable value does each tree actually
contain that Optimus has not yet internalised?** The unit of work is no longer a
feature and never a port — it is an **algorithm, an invariant, or a failure
mode** worth owning.

---

## 1. Why a new approach

The feature-gap approach ran out. What remains in the trees is not more surface
area; it is:

- **Hard-won invariants** (prompt caching is sacred; fail closed; the core is a
  narrow waist) that must be *enforced by tests*, not documented.
- **Algorithms** (program-to-context, token accounting, hardware-fit ranking,
  research pipelines) that are genuinely non-obvious.
- **Failure modes** encoded as an enormous regression corpus (`hermes-agent/evals/`)
  that Optimus can adopt almost wholesale.

So the method changes from *inventory → port* to **mine → distill → prove**.

---

## 2. Method: the value-mining rubric

For every source module considered, produce five things:

1. **Invariant** — the property it protects (what must never break).
2. **Mechanism** — the algorithm / data structure that protects it.
3. **Failure mode** — the concrete bug it prevents (name it).
4. **Minimal expression** — the smallest Optimus-native form (no framework port).
5. **Proof** — a test that fails if the mechanism is removed.

If a module yields none of 1–3, it is not mined. This filters out the ~90% of
tree files that are platform glue.

---

## 3. What the trees actually hold (targeted dig)

### 3.1 deepseek-harness — seams and economies

Packages worth mining (from `deepseek-harness-master/packages/`):

| Package | Value to extract |
|---|---|
| `ptc-runtime` | Program-to-context: model authors a program, runtime executes it with tools bound, only the result re-enters context. |
| `compaction`, `context` | Tool-result pruning + image offload + token accounting for replay. |
| `guard` | Repeat-tool reminder + `tools/execute` deadline enforcer. |
| `spill` | Oversized observation → bounded surface replacement (already partly done). |
| `deliverables` | Per-turn changed-artifact summaries (started). |
| `credentials` | Credential pool + provider cooldowns (started). |
| `schedule`, `jobs` | Durable scheduled + long-running work (started). |
| `session-query` | FTS over the session log (started, BM25). |
| `workflow`, `goal`, `plan`, `todo` | Planning state as projections over the event log. |
| `interaction`, `preset` | Profiles/bundles/ordered patches as composition. |
| `webhook`, `web` | Verified delivery + fetch. |
| `extensions`, `tool-cordis` | Self-modifying plugin mount/unmount (level 11). |
| `runtime-diagnostics` | In-process diagnostic dump (threads, handles, pending). |
| `browser-use`, `computer-use`, `lsp`, `sandbox`, `ssh` | Reach seams. |
| `acp`, `sdk`, `client` | Out-of-process agent + client surfaces. |

### 3.2 hermes-agent — the failure corpus and product invariants

- **Invariants**: prompt caching is sacred; the core is a narrow waist. Both are
  *testable*, not aspirational.
- **Eval corpus** (`hermes-agent-main/evals/`): each file is a named failure
  mode — `auth_pool_controls`, `approval_deny_dispatch`, `compaction`,
  `browser_use`, `codebase_navigability`, `cron_timeout_fork_race`,
  `delegation_group_schema`, `dashboard_auth`, `delivery_flood_wire`,
  `auxiliary_resource_exhausted`, `desktop_bug_campaign`, and dozens more. This
  is the single most valuable asset in the whole workspace.
- **Plugin family** (`hermes-agent-main/plugins/`): `context_engine`, `kanban`,
  `memory`, `model-providers`, `observability`, `security-guidance`, `cron_providers`,
  `dashboard_auth`, `disk-cleanup`, `plugin_storage`.

### 3.3 Self-hosting lifecycle and safety modules

From the local-AI workspace's source and service modules:

- **Self-hosting**: `cookbook_serve_lifecycle`, `readiness`, `service_health`,
  `bg_jobs`, `task_scheduler`, `cleanup_service`, `runtime_paths`.
- **Safety**: `tool_policy`, `tool_security`, `prompt_security`, `url_safety`,
  `url_security`, `secret_storage`, `settings_scrub`, `tls_overrides`,
  `interactive_gate`, `task_action_policy`, `upload_limits`.
- **Intelligence**: `deep_research`, `research_utils`, `goal_based_extractor`,
  `context_budget`, `context_compactor`, `embedding_lanes`, `session_search`,
  `topic_analyzer`, `agent_runs`.

---

## 4. Value themes (the new approach)

Each theme is a workstream with a *proof* it is done. Themes are ordered by
leverage, not by tree.

### T1 — Invariant codification (proof over prose)

Turn Optimus's stated non-negotiables into executable guards:

- **Prompt-cache stability**: a test that asserts the assembled system prompt is
  byte-identical across turns of a conversation unless an explicit `--now`
  mutation is requested. Extends `ContextBudget.fingerprint`.
- **Fail-closed**: property tests that every guard (approval, sandbox, webhook,
  credential pool, LSP, gateway) denies/refuses when its dependency is absent.
- **Bounded context**: a test that no single observation, reference block, or
  session projection can exceed its configured budget.
- **Narrow waist**: a dependency test — no package may import a concrete
  provider; consumers resolve seams only (`seams.test.ts` generalised).

**Delivered:** `packages/orchestrator/src/invariants.test.ts` (17 tests) failing
closed on all four properties. It immediately caught two real defects, both
fixed: `ContextBudget.references()` was order-dependent for equal priority
(now tie-broken by id) and `validateCsrfToken` threw on a length mismatch (now
returns `false`).

*Acceptance:* removing any guard turns at least one invariant red.

### T2 — Algorithm mining

1. **PTC runtime** (`dsh ptc-runtime`): execute a model-authored program with
   tool bindings, returning only its result. Highest-value single algorithm.
2. **Token accounting for replay** (`dsh compaction`): a deterministic ledger so
   a compacted conversation can be rebuilt and costed exactly. Extends
   `TokenMeter` with a replayable per-turn log.
3. **Research pipeline** (`deep_research`): decompose → parallel search →
   dedupe → synthesise → cite. Optimus has the swarm; add the citation contract.
4. **Hardware-fit ranking** (`hwfit`): delivered (`hardware-fit.ts`);
   extend with live VRAM probing and a serve recommendation.
5. **Goal extraction** (`goal_based_extractor`): derive goals/todos from
   a conversation and fold them into the session log's projections.

**Delivered:** `ptc-runtime.ts`, `replay-ledger.ts`, `research.ts`, `goals.ts`;
`hardware-fit.ts` extended with `recommendServe()`. Proof in
`packages/orchestrator/src/phase-h.test.ts` (18 tests) on frozen inputs.

`ReplayLedger` is wired into the live agent loop: `AgentRuntime` now exposes a
`usageSink`, and the API attaches a per-session ledger, so every LLM turn is
recorded and a conversation can be reconstructed + costed via
`GET /api/v1/infra/replay/:sessionId`. Cost is derived from the real pricing
catalog (`ledger-cost.ts`): prompt/completion tokens are priced at their
respective rates and a model with no price entry is flagged `unpriced`, never
silently costed at zero. The `/sessions` detail panel renders the per-session
ledger and per-model cost breakdown; the `/cost` page is driven entirely by real
data (`GET /api/v1/cost/dashboard` plus the aggregated `GET /api/v1/infra/replay`
overview) with no hardcoded figures. Every session ledger is aggregated into a
cost-over-time view (`daily` + `hourly` series, rendered with a Day/Hour toggle)
alongside per-session and daily tables. Proof:
`apps/api/src/lib/replay-ledger.test.ts` (per-turn recording, streaming path,
sink isolation) and `apps/api/src/lib/ledger-cost.test.ts` (priced, unpriced,
empty).

*Acceptance:* each module has a deterministic unit test; PTC is fail-closed on
timeout and `ReplayLedger.rebuild()` is byte-stable across a JSON round-trip.

### T3 — Failure-mode harvesting (the eval corpus)

Adopt `hermes-agent-main/evals/` as the model for an **Optimus eval harness**:

- Port the *shape*: `evals/<failure>.ts` — a scenario, an injected fault, an
  assertion on the user-visible outcome. Start with the 10 most relevant:
  `approval_deny_dispatch`, `auth_pool_controls`, `compaction`,
  `browser_use`, `codebase_navigability`, `cron_timeout_fork_race`,
  `delegation_group_schema`, `dashboard_auth`, `delivery_flood_wire`,
  `auxiliary_resource_exhausted`.
- Wire into CI as a separate suite from unit tests.

**Delivered:** `evals/harness.ts` + `evals/scenarios/*.ts` (10) +
`evals/run.test.ts` (`pnpm evals`, 11 tests) + `evals/README.md`; runs as a
dedicated CI job in `.github/workflows/ci.yml`.

*Acceptance:* `pnpm evals` is green and each scenario maps to a named Optimus
subsystem; a regression in that subsystem fails its scenario.

### T4 — Reach via adapters (not reimplementation)

- **ACP server + subagent driver** (`dsh acp`, `hermes` ACP): serve Optimus over
  ACP so editors (VS Code/Zed) can drive it; and drive external agents
  (Codex/Claude Code) as subagent drivers.
- **Browser/computer-use providers**: delivered the seam + HTTP provider
  (`browser.ts`); add a Playwright/CDP provider behind the same seam.
- **Messaging surfaces**: delivered the gateway seam + Telegram/Discord/Slack
  (`gateways.ts`); add inbound routes with the verified-webhook guard
  (`webhook-verify.ts`).

**Delivered:** `acp.ts`, `cdp-browser.ts`, `gateway-inbound.ts` (per-gateway
default replay-guarded inbound). Proof in `phase-ijkl.test.ts` against fake
transports. Inbound webhooks are reachable over HTTP; ACP/CDP are seam-level.

*Acceptance:* each adapter passes a contract test against an injected fake
transport; unknown ACP methods return a JSON-RPC error.

### T5 — Self-hosting lifecycle

A real **serve lifecycle** (build → download → start → health →
stop) around `local-serving.ts`, with readiness probes and a cleanup/GC pass
(`cleanup_service`) for spill, spill temp, sessions, and runs.

**Delivered:** `serve-lifecycle.ts` (build→download→start→probe→ready,
fail-closed) and `cleanup.ts` (`runCleanup`: age + size-budget GC, oldest-first,
tolerant of missing roots). `POST /api/v1/infra/cleanup` exposes GC live
(dry-run supported); `pnpm evals` covers the lifecycle race.

*Acceptance:* the lifecycle stops on the first failed stage; cleanup never
leaves a root above its size budget.

### T6 — Safety modules as first-class seams

Distil the safety set into Optimus seams (many already exist):

- `prompt_security` (injection heuristics) → extend `prompt-builder`/`safety-guard`.
- `url_safety` / `url_security` → unify the SSRF guard already duplicated in
  `local-tools.ts` and `browser.ts` into one module.
- `secret_storage` → encrypted-at-rest credential store behind the pool.
- `settings_scrub` → redact secrets from settings/telemetry output.
- `interactive_gate` / `task_action_policy` → extend the approval gate with
  action-intent policies.

**Delivered:** `ssrf.ts` (single canonical guard), `prompt-injection.ts`,
`secret-store.ts` (AES-256-GCM, atomic), `redact.ts`. `browser.ts` and
`local-tools.ts` now import the one SSRF guard; `safety-guard.ts` delegates to
`ssrf` + `redact` (no duplicated logic).

*Acceptance:* redaction tests assert no key material leaks; the one-SSRF-guard
invariant is enforced by `invariants.test.ts`.

### T7 — Operational seams

- **Runtime diagnostics** (`dsh runtime-diagnostics`): an in-process dump route
  (`/infra/diagnostics`) reporting handles, timers, pending promises, queue depth.
- **Plugin storage** (`hermes plugin_storage`): durable per-plugin key/value with
  quota, backing the extensions mount/unmount.
- **Disk cleanup** (`hermes disk-cleanup`): scheduled GC with a size budget.

**Delivered:** `runtime-diagnostics.ts`, `plugin-storage.ts`, `composition.ts`,
`extensions.ts` (approval-gated mount). `ApiContext.diagnostics` registers live
gauges (`gatewayAdapters`, `scheduledJobs`, `interruptedRuns`) exposed via
`GET /api/v1/infra/diagnostics`; the `/system` page renders memory + gauges and a
one-click GC.

Exposed over the infra API (all approval-gated for mutations, fail-closed):
`GET/POST /api/v1/infra/extensions[/mount|/unmount]` and
`GET/PUT/DELETE /api/v1/infra/plugins/:pluginId/storage[/:key]`. The `/system`
page renders the extension catalog with mount/unmount controls.

*Acceptance:* diagnostics reports a live gauge, plugin storage throws when over
quota, and a mount denies without an approver (verified live: 403).

---

## 5. Sequencing

**Wave 1 — Prove the invariants (T1) + harvest the corpus shape (T3).**
Cheapest, highest leverage; makes every later change safer.

**Wave 2 — Algorithms (T2).** PTC runtime, replay ledger, research citations.

**Wave 3 — Reach (T4) + safety unification (T6).** Adapters and the merged
SSRF/redaction/secrets layer.

**Wave 4 — Self-hosting + ops (T5, T7).** Serve lifecycle, cleanup, diagnostics.

**Wave 5 — Composition & self-modification (dsh `preset`, `extensions`).**
Profiles/bundles/ordered patches, then gated model-written plugin mount.

**Wave 6 — Production deployment.** Containerized API/web (multi-stage,
non-root, Next standalone), Docker Compose for a single host, and Kubernetes with
a **production-grade HA data tier**: CloudNativePG Postgres (primary + 2
replicas, sync standby), Redis Sentinel (3 nodes, opt-in `REDIS_SENTINELS` in the
driver), a 3-broker KRaft Kafka cluster, and a 3-node RabbitMQ cluster with
quorum queues. Ships as both Kustomize (`deploy/k8s`) and a Helm chart
(`deploy/helm/optimus`), plus CI image builds and a tag-driven CD pipeline.

---

## 6. Carried-forward non-negotiables

- **Fail closed** — absence of an approver/sandbox/backend/credential is a denial.
- **Bound every external call** — brokers, DBs, HTTP, LSP all have timeouts.
- **Bounded context** — no unbounded observation, reference, or projection.
- **Cache-safe prompts** — byte-stable system prompt per conversation; mutation is opt-in.
- **Evidence over simulation** — a fallback announces itself; no fabricated metrics.
- **One SSRF guard, one redactor, one secret store** — no duplicated safety logic.

---

## 7. Success metrics (maturity ladder 4 → 12)

| Level | Gate | Status | Evidence |
|---|---|---|---|
| 8 | Invariants enforced by tests (T1) and the eval harness runs in CI (T3 shape). | ✅ | `invariants.test.ts`; `evals/` + CI job |
| 9 | PTC runtime + replay ledger + research citations (T2). | ✅ | `phase-h.test.ts` |
| 10 | Reach adapters (ACP, browser, gateways) and self-hosting lifecycle (T4, T5). | ✅ | `phase-ijkl.test.ts` |
| 11 | Gated self-modification: profiles/bundles + model-written plugin mount (T6, Wave 5). | ✅ | `composition.ts`, `extensions.ts` |
| 12 | Operational seams: diagnostics, plugin storage, scheduled GC, and a green eval corpus (T7). | ✅ live | `/infra/diagnostics`, `/infra/cleanup`, `/system` |
| +  | Production deployment: containers + HA data tier + Helm/Kustomize + CI/CD. | ✅ authored | `deploy/k8s`, `deploy/helm/optimus`, `docker-compose.yml`, `.github/workflows` |

Every gate is measured by a test suite that fails when the capability regresses.

### Verification command

```bash
pnpm build                                   # 19 packages
pnpm --filter @optimus/orchestrator test     # 528 tests / 42 files
pnpm evals                                   # 11 tests / 10 scenarios
kubectl kustomize deploy/k8s                 # 20 objects
helm template optimus deploy/helm/optimus    # (with helm installed)
```

All three are green on the current tree.
