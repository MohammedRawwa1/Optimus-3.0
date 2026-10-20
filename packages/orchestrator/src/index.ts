/**
 * @optimus/orchestrator — MIMO 2.6 Orchestrator Package
 *
 * Multi-agent orchestration with swarm coordination, task management,
 * and pluggable topology strategies.
 *
 * Adapted from:
 * - ruflo-main/v3/coordination: Agent registry, task orchestrator, swarm hub
 * - ruflo-main/v3/swarm.config.ts: Topology and agent configuration
 */

export * from './agent-registry.js';
export * from './task-orchestrator.js';
export * from './swarm-hub.js';
export * from './swarm-config.js';
export * from './providers.js';
export * from './tool-registry.js';
export * from './goal-planner.js';
export * from './consensus.js';
export * from './reasoning-bank.js';
export * from './token-counter.js';
export * from './harness-registry.js';
export * from './observability.js';
export * from './api-client.js';
export * from './experiment-loop.js';
export * from './provider-detection.js';
export * from './resource-allocator.js';
export * from './communication-adapters.js';
export * from './sona-optimizer.js';
export * from './ewc-consolidation.js';
export * from './q-learning-router.js';
export * from './hnsw-vector-search.js';
export * from './intelligence-pipeline.js';
export * from './observability-dashboard.js';
export * from './cost-governance.js';
export * from './tenant-isolation.js';
export * from './persistence-manager.js';
export * from './agent-protocol.js';
export * from './causal-reasoning.js';
export * from './federation-protocol.js';
export * from './web-tools.js';
export * from './local-tools.js';
export * from './graph-mcp-bridge.js';

// Security & JWT modules
export * from './security/jwt-utils.js';

// Resilience modules
export * from './resilience.js';
export * from './safety-guard.js';
export * from './database-pool.js';

// Agent Self-Evaluation — 5-axis quality rubric (ECC-main)
export * from './agent-evaluator.js';

// Session Hooks — lifecycle hooks (superpowers-main)
export * from './session-hooks.js';

// Pattern Extractor — learning cycle engine (Second Brain 2.0)
export * from './pattern-extractor.js';

// Database & Cache Drivers
export * from './drivers/postgres-driver.js';
export * from './drivers/redis-driver.js';

// Webhook System
export * from './webhook-system.js';

// Background Job Queue
export * from './job-queue.js';

// Persistent Audit Logging
export * from './audit-persistence.js';

// MIMO 3.0: Distributed Task Queue
export * from './distributed-queue.js';

// MIMO 3.0: Checkpoint & Recovery
export * from './checkpoint-recovery.js';

// MIMO 3.0: MetaPlanner & TaskDecomposer
export * from './meta-planner.js';
export * from './task-decomposer.js';

// MIMO 3.0: Fan-Out Dispatcher & Batch Executor (Phase 2)
export * from './fan-out-dispatcher.js';
export * from './batch-executor.js';

// MIMO 3.0: ResultAggregator & FactChecker (Phase 3 — Synthesis & Verification)
export * from './result-aggregator.js';
export * from './fact-checker.js';
export * from './synthesis-orchestrator.js';

// MIMO 3.0 Phase 3.5: QualityScorer & OutputAssembler
export * from './quality-scorer.js';
export * from './output-assembler.js';

// MIMO 3.0 Phase 5: SkillRecommender
export * from './skill-recommender.js';

// MIMO 3.0 Phase 5: User-Facing Features
export * from './attachment-link-handler.js';
export * from './microphone-stream.js';
export * from './user-personalizer.js';

// Enhanced Causal Reasoning
// Causal Reasoning v2 (aliased to avoid conflicts with v1)
export type {
  CausalLink,
  InterventionSuggestion,
} from './causal-reasoning-v2.js';
// Re-exported from v1 with v2 suffix to avoid conflict
export type { CausalEvent as CausalEventV2, CausalGraph as CausalGraphV2, CounterfactualResult as CounterfactualResultV2 } from './causal-reasoning-v2.js';
export {
  CausalReasonerV2,
  createCausalReasonerV2,
} from './causal-reasoning-v2.js';

// Federation Protocol v2 (aliased to avoid conflicts with v1)
export type {
  FederationNode,
  FederationMessage,
} from './federation-protocol-v2.js';
export {
  FederationHub,
  createFederationHub,
} from './federation-protocol-v2.js';

// OpenTelemetry Instrumentation
export * from './telemetry.js';

// Section 9: Benchmark Suite — Agent Performance Benchmarks
export * from './benchmark-runner.js';

// Agent Runtime — provider-native function calling (plan → act → observe)
export * from './agent-loop.js';
export * from './subagent.js';
export * from './scheduler.js';
export * from './skills.js';

// Cognitive layer (ported from hermes-agent)
export * from './prompt-builder.js';
export * from './toolsets.js';
export * from './memory-files.js';
export * from './iteration-budget.js';
export * from './repetition-guard.js';
export * from './compaction.js';

// Session log — append-only event feed + projections + full-text search
export * from './session-log.js';
export * from './session-tools.js';

// Capability seams — llm / fs / shell / tools service definitions + providers
export * from './seams.js';

// Context economy — budget/references, token meter, workspace-change tracker
export * from './context-budget.js';
export * from './workspace-changes.js';

// Phase D — tools & reach: LSP, browser seam, sandbox confinement, credential pool
export * from './lsp.js';
export * from './browser.js';
export * from './sandbox-confinement.js';
export * from './credential-pool.js';

// Phase E — persistence & reach: durable runs, gateways, verified webhooks
export * from './durable-agents.js';
export * from './gateways.js';
export * from './webhook-verify.js';

// Phase F — self-improvement loop + skill curator
export * from './self-improvement.js';

// Phase G — self-hosting: hardware fit + local model serving
export * from './hardware-fit.js';
export * from './local-serving.js';
export * from './hardware-detect.js';
export * from './model-window.js';

// Phase H — algorithm mining (T2): program-to-context, replay ledger,
// research citations, goal extraction
export * from './ptc-runtime.js';
export * from './replay-ledger.js';
export * from './research.js';
export * from './goals.js';

// Phase I — reach adapters (T4): ACP server/client, CDP browser, inbound wire
export * from './acp.js';
export * from './cdp-browser.js';
export * from './gateway-inbound.js';

// Phase J — self-hosting lifecycle (T5): serve sequence, bounded cleanup
export * from './serve-lifecycle.js';
export * from './cleanup.js';

// Phase K — safety seams (T6): one SSRF guard, injection scan, secrets, redactor
export * from './ssrf.js';
export * from './prompt-injection.js';
export * from './secret-store.js';
// `redactSecrets` is re-exported by safety-guard (canonical); avoid a collision.
export { Redactor, createRedactor, type RedactorOptions } from './redact.js';

// Phase L — operational seams (T7) + composition (Wave 5)
export * from './runtime-diagnostics.js';
export * from './plugin-storage.js';
export * from './composition.js';
export * from './extensions.js';

// Infrastructure — caching, distributed messaging, rate limiting
export * from './cache.js';
export * from './message-bus.js';
export * from './event-bus-bridge.js';
export * from './rate-limit-store.js';
export * from './tool-output.js';
export * from './estop.js';
export * from './approval-gate.js';

