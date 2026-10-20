# Local-AI capability gaps — analysis and status

Scope: what a full self-hosted local-AI workspace provides, what Optimus 3.0
already implements, and what was closed in this pass. Every status below is
either **verified** (tests + a live check, with the command recorded) or
**declared** (the module exists and builds; it was not exercised end to end).

---

## 1. How the analysis was done

1. Inventoried the reference workspace module-by-module: ~300 source modules,
   11 service groups, 50 route groups, 13 agent tool groups.
2. Mapped each capability onto an Optimus package rather than onto a file, so
   the comparison is architectural and not a name-matching exercise.
3. Classified every capability as **present**, **partial**, or **missing**.
4. For the missing capabilities, ranked by (value to an agent platform) ÷ (work
   to port), and built the top of that list in this pass.

The unit of comparison is the *capability*, not the implementation. Two systems
can both have "RAG" and still differ completely in retrieval quality, which is
why the latency/caching work earlier in this project was worth doing before
adding more surfaces.

---

## 2. Status matrix

### Present and verified in this pass

| Capability | Where | Evidence |
| --- | --- | --- |
| Multi-model embedding lanes (per-model space, fingerprint, re-embed migration, backfill, cross-lane query + dedupe) | `packages/second-brain/src/embedding-lanes.ts` | 26 tests |
| Persistent content-addressed cache tier (SHA-256 keys, TTL, LRU, metrics, degrades to memory) | `packages/second-brain/src/disk-cache.ts` | 18 tests |
| Web tools cache survives a restart | `packages/orchestrator/src/web-tools.ts` | 6 tests + live `GET /api/v1/infra/cache/disk` |
| Adaptive input-token budget derived from the model window | `packages/orchestrator/src/model-window.ts` | 19 tests + live endpoint (`gpt-4o` → 108 800, was capped at 6 000) |
| Real host hardware probe: CPU, RAM, GPUs, homogeneous GPU pools, container/driver honesty | `packages/orchestrator/src/hardware-detect.ts` | 21 tests + live `GET /api/v1/infra/hardware` |
| Local-first outbound URL policy: always blocks metadata/link-local, opt-in private lockdown | `packages/orchestrator/src/ssrf.ts` | 25 tests (`local-ai.test.ts` covers 65 in total) |
| API endpoints for all of the above | `apps/api/src/routes/infra.ts` | live 200s |

### Present (built earlier in this project; not re-exercised in this pass)

| Capability | Where |
| --- | --- |
| Hybrid RAG: BM25 + vector lanes, RRF fusion, deadline budget, single-flight, rerank, retrieval trace | `packages/second-brain/src/retrieval-*.ts`, `lexical-index.ts` |
| MCP servers/clients, tool registry, tool policy and approval gate | `packages/mcp`, `packages/orchestrator/src/tool-registry.ts`, `approval-gate.ts` |
| Skills engine + registry, agent templates, swarm hub/topologies | `packages/skills-engine`, `packages/agent-templates`, `swarm-hub.ts` |
| Memory store, memory compression, session persistence, session log | `packages/second-brain/src/memory-*.ts`, `session-*.ts` |
| Research pipeline with a citation contract (unsourced findings are flagged, never asserted) | `packages/orchestrator/src/research.ts` |
| Web search + page fetch with rate limiting and domain allowlist | `packages/orchestrator/src/web-tools.ts` |
| Serve lifecycle, cleanup/GC, secret store, redaction, injection scan, safety guard | `packages/orchestrator/src/{serve-lifecycle,cleanup,secret-store,redact,prompt-injection,safety-guard}.ts` |
| Message bus over Kafka / RabbitMQ / Redis, HA data tier, K8s manifests, Helm chart, CI | `packages/orchestrator/src/message-bus.ts`, `deploy/` |
| Auth (stateless JWT, cookie policy, same-origin proxy), tenants, cost ledger, workflows, replay ledger | `apps/api/src/routes/`, `packages/orchestrator/src/replay-ledger.ts` |
| Observability, telemetry, evals harness, CLI, web UI (chat, swarm, metrics, cost, workflows, agents, jobs, tasks, memory, skills, sessions, settings, system) | `packages/orchestrator/src/observability*.ts`, `evals/`, `packages/cli`, `apps/web` |

### Partial

| Capability | What exists | What is missing |
| --- | --- | --- |
| Local model management | VRAM estimation + quantization ranking (`hardware-fit.ts`), serve lifecycle (`serve-lifecycle.ts`, `local-serving.ts`) | A model **catalogue/discovery** step (which models exist, what to download, download progress). The hardware probe now supplies real input; nothing consumes it yet. |
| Web search | One provider path with a DuckDuckGo fallback, rate limiting, disk cache | Multi-provider aggregation, provider-level ranking, per-provider analytics. |
| Session search | `session-tools.ts`, session log | Cross-session semantic search over history. |
| Jobs | Job queue + `/api/v1/jobs` | A background-job monitor with progress streaming. |

### Missing

Ordered by value ÷ work:

| # | Capability | Notes |
| --- | --- | --- |
| 1 | **Email** (IMAP/SMTP): triage, labels, summaries, reminders, drafts | Large; needs credential storage (have it), a poller, and a provider-agnostic client. |
| 2 | **Calendar + CalDAV** sync and writeback | Needs iCalendar parsing plus two-way sync conflict rules. |
| 3 | **Notes + reminders** | Small: a note store + a scheduler tick (scheduler exists). |
| 4 | **Voice**: speech-to-text and text-to-speech | `microphone-stream.ts` + a mic route exist; no STT/TTS engine behind them. |
| 5 | **2FA/TOTP + API tokens + device flow** | Small and self-contained; needed before any public deployment. |
| 6 | **Blind A/B compare** of two models on one prompt | Small; useful for provider selection. |
| 7 | **Documents**: Markdown/HTML/CSV editor with AI edits and versioning | Medium; overlaps the PDF/`docx` skills that already exist. |
| 8 | **Gallery / image assets** + image model management | Medium. |
| 9 | **Personal documents / PDF forms / office conversion** | Medium; `pdf` and `docx` skills exist, forms do not. |

---

## 3. What changed in this pass

Four primitives, each closing a gap that had nothing to do with adding a new
*feature surface* — they make the existing surfaces behave like a local-first
system rather than a hosted one.

1. **Embedding lanes.** A vector index fixes its dimension on first insert, so
   two embedding models could never share one index — which meant the local
   model and the hosted model were mutually exclusive. Lanes give each model its
   own space, fingerprint it on `(lane, url, model, dimension)`, re-embed
   preserved rows when the fingerprint changes, backfill a new lane with only
   the ids it is missing, and fuse results across lanes with best-score-wins
   dedupe. A failed lane is reported as unavailable instead of being registered
   empty, and a failed re-embed leaves the old lane intact.

2. **Persistent cache tier.** The existing caches were per-process, so a restart
   or a second worker re-fetched everything. The tier is content-addressed
   (SHA-256 keys), TTL'd, LRU-bounded, and reports hits/misses/evictions/
   expirations; an unwritable directory degrades to memory-only instead of
   throwing. It is wired into the web tools as a second tier, so a fetched page
   or a search result survives a restart.

3. **Adaptive context budget.** The agent loop trimmed every model to a fixed
   6 000 input tokens, so a 128K model used 5% of its window. The budget now
   scales to the model's discovered window (85% headroom, 200K ceiling), honours
   an explicit user cap exactly, and stays conservative when the window is
   unknown. The default value is treated as the "auto" sentinel, because
   settings-save paths materialise defaults — a persisted 6 000 must still read
   as auto.

4. **Real hardware probe.** Model sizing was fed by a caller-supplied struct.
   The probe now reads the actual host, groups identical GPUs into pools that
   are safe for tensor parallel (with `CUDA_VISIBLE_DEVICES` values), and reports
   what it could not determine: "nvidia-smi present but cannot reach the driver"
   is a driver error, not "no GPU"; a container that cannot see the host device
   says so. Live on this machine it correctly reports an Intel i5-1035G1, 8
   cores, 3.7 GB visible RAM, no GPU, `containerized: true`.

Also fixed while verifying:

- **Redis pub/sub listener leak.** Every `subscribe()` attached a new `message`
  listener, so repeated subscriptions leaked listeners and warned past the
  client's limit. There is now one dispatcher and a channel→handlers map, with
  `unsubscribe`. Covered by two new routing tests.
- **Non-hermetic Redis tests.** The suite used fixed keys (`test-lock`,
  `test-key`) and asserted delivery after a fixed 10 ms. With a real Redis
  reachable — which is now the case, since the data tier runs — the suite failed
  on its own leftovers and on network latency. Keys are now unique per run, the
  lock test releases what it acquires, and pub/sub waits for the message instead
  of guessing a delay. Two consecutive runs pass.

---

## 4. Verification

```
pnpm --filter @optimus/orchestrator test   # 601 passed (44 files)
pnpm --filter @optimus/second-brain test   #  87 passed (4 files)
cd apps/api && vitest run                  #  32 passed (5 files)
pnpm evals                                 #  11 passed
cd apps/web && tsc --noEmit                # clean
docker build -f docker/Dockerfile.api      # succeeds (--ignore-scripts install works)
```

Live, against the running compose stack:

```
GET  /api/v1/infra/bus              transport=kafka, connected=true, subscriptions=4
GET  /api/v1/infra/hardware         real CPU/RAM, gpus=[], containerized=true + 2 warnings
GET  /api/v1/infra/context-budget   gpt-4o -> 108800 (window) / explicit 20000 honoured
GET  /api/v1/infra/cache/disk       dir=/home/optimus/.optimus/cache, degraded=false
POST /api/v1/infra/cache/disk/sweep expired=0, evicted=0
POST /api/v1/auth/register (via the web proxy on :3000)  201 + real 3-part JWT
```

---

## 5. Honest limitations

- The lane registry has **no consumer yet**: the RAG engine still uses its single
  embedding space. Wiring lanes into `RagEngine` is the next step and is what
  makes the module pay off.
- The disk cache tier is wired into the web tools only. The retrieval result
  cache is still process-local.
- The hardware probe runs `nvidia-smi`/`rocm-smi`/PowerShell per request. It is
  correct but not cheap; it needs a short TTL cache before it is polled by a UI.
- Apple Silicon GPU budget is an estimate when the kernel does not report
  `iogpu.wired_limit_mb`, and is labelled as such.
- Windows GPU enumeration via CIM returns `AdapterRAM` as a 32-bit value on some
  drivers, which under-reports VRAM above 4 GB. The NVIDIA path is preferred for
  exactly that reason.
- Nothing in section 2 "Missing" was built. Those remain open.
