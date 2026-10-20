/**
 * Swarm Configuration — Adapted from ruflo-main/v3/swarm.config.ts
 *
 * Manages agent definitions, swarm topology, phase configuration,
 * and dynamic topology switching for MIMO 2.6.
 */

import { SwarmConfig, TopologyType, AgentDomain, AgentId, AgentDefinition, AgentCapability } from '@optimus/core';
import type { AgentFallbackChain, ModelRouter } from './providers.js';

// =============================================================================
// Topology Definitions
// =============================================================================

export interface TopologyConfig {
  name: string;
  description: string;
  centralNode: AgentId | null;
  layers: AgentId[][];
  meshConnections: AgentId[][];
}

export const topologyConfigs: Record<TopologyType, TopologyConfig> = {
  'hierarchical-mesh': {
    name: 'Hierarchical Mesh',
    description: 'Coordinator-led hierarchy with mesh communication between domains',
    centralNode: 'coordinator-1',
    layers: [
      ['coordinator-1'],
      ['agent-alpha', 'agent-beta', 'agent-gamma', 'agent-delta', 'agent-epsilon', 'agent-zeta', 'agent-eta'],
      ['agent-omega-1', 'agent-omega-2', 'agent-omega-3'],
    ],
    meshConnections: [
      ['agent-alpha', 'agent-beta', 'agent-gamma'],
      ['agent-delta', 'agent-epsilon'],
    ],
  },
  mesh: {
    name: 'Full Mesh',
    description: 'All agents can communicate with all other agents',
    centralNode: null,
    layers: [['coordinator-1', 'agent-alpha', 'agent-beta', 'agent-gamma', 'agent-delta', 'agent-epsilon', 'agent-zeta', 'agent-eta', 'agent-omega-1', 'agent-omega-2', 'agent-omega-3']],
    meshConnections: [],
  },
  hierarchical: {
    name: 'Hierarchical',
    description: 'Strict hierarchy with no cross-domain communication',
    centralNode: 'coordinator-1',
    layers: [
      ['coordinator-1'],
      ['agent-alpha', 'agent-delta', 'agent-zeta', 'agent-eta'],
      ['agent-beta', 'agent-gamma', 'agent-epsilon', 'agent-omega-1', 'agent-omega-2', 'agent-omega-3'],
    ],
    meshConnections: [],
  },
  centralized: {
    name: 'Centralized',
    description: 'All communication goes through the central coordinator',
    centralNode: 'coordinator-1',
    layers: [
      ['coordinator-1'],
      ['agent-alpha', 'agent-beta', 'agent-gamma', 'agent-delta', 'agent-epsilon', 'agent-zeta', 'agent-eta', 'agent-omega-1', 'agent-omega-2', 'agent-omega-3'],
    ],
    meshConnections: [],
  },
};

// =============================================================================
// Agent Definitions
// =============================================================================

export interface AgentRoleConfig {
  id: AgentId;
  role: string;
  name: string;
  domain: AgentDomain;
  description: string;
  capabilities: AgentCapability[];
  model?: string;
}

export const defaultAgentRoles: AgentRoleConfig[] = [
  {
    id: 'coordinator-1',
    role: 'master-coordinator',
    name: 'Master Coordinator',
    domain: 'core',
    description: 'Orchestrates all agents, manages tasks, and coordinates cross-domain communication',
    capabilities: [
      { name: 'task-dispatch', description: 'Dispatch tasks to appropriate agents', version: '1.0' },
      { name: 'consensus', description: 'Manage multi-agent consensus', version: '1.0' },
      { name: 'load-balancing', description: 'Balance workload across agents', version: '1.0' },
    ],
    model: 'gpt-4',
  },
  {
    id: 'agent-alpha',
    role: 'researcher',
    name: 'Research Agent',
    domain: 'research',
    description: 'Performs web research, gathers information, and analyzes data',
    capabilities: [
      { name: 'web-search', description: 'Search the web for information', version: '1.0' },
      { name: 'data-analysis', description: 'Analyze and summarize data', version: '1.0' },
    ],
  },
  {
    id: 'agent-beta',
    role: 'developer',
    name: 'Development Agent',
    domain: 'engineering',
    description: 'Writes, tests, and refactors code',
    capabilities: [
      { name: 'code-generation', description: 'Generate code from specifications', version: '1.0' },
      { name: 'code-review', description: 'Review code for quality and issues', version: '1.0' },
      { name: 'testing', description: 'Write and run tests', version: '1.0' },
    ],
  },
  {
    id: 'agent-gamma',
    role: 'architect',
    name: 'Architecture Agent',
    domain: 'engineering',
    description: 'Designs system architecture and ensures design coherence',
    capabilities: [
      { name: 'architecture-design', description: 'Design system architecture', version: '1.0' },
      { name: 'pattern-analysis', description: 'Analyze design patterns', version: '1.0' },
    ],
  },
  {
    id: 'agent-delta',
    role: 'security-auditor',
    name: 'Security Auditor',
    domain: 'security',
    description: 'Comprehensive security auditing — scans for vulnerabilities, performs threat modeling, audits dependencies, reviews access controls, and ensures compliance with OWASP, CWE, and industry standards',
    capabilities: [
      { name: 'vulnerability-scanning', description: 'Scan code, dependencies, and infrastructure for known vulnerabilities (CVE, SCA)', version: '1.0' },
      { name: 'threat-modeling', description: 'Build STRIDE/LINDDUN threat models and identify attack surfaces', version: '1.0' },
      { name: 'dependency-audit', description: 'Audit package dependencies for supply-chain risks and outdated libraries', version: '1.0' },
      { name: 'access-control-review', description: 'Review authentication, authorization, and session management patterns', version: '1.0' },
      { name: 'compliance-check', description: 'Check compliance with OWASP Top 10, CWE/SANS, PCI-DSS, and GDPR requirements', version: '1.0' },
      { name: 'secret-detection', description: 'Detect hardcoded secrets, API keys, tokens, and credentials in code', version: '1.0' },
    ],
    model: 'claude-sonnet-4-20250514',
  },
  {
    id: 'agent-epsilon',
    role: 'quality-engineer',
    name: 'Quality Agent',
    domain: 'quality',
    description: 'Ensures code quality, best practices, and standards compliance',
    capabilities: [
      { name: 'quality-check', description: 'Check code quality metrics', version: '1.0' },
      { name: 'standards-compliance', description: 'Verify standards compliance', version: '1.0' },
    ],
  },
  {
    id: 'agent-zeta',
    role: 'documentation-writer',
    name: 'Documentation Writer',
    domain: 'documentation',
    description: 'Generates comprehensive, well-structured documentation — API docs, user guides, architecture overviews, inline code comments, changelogs, and README files with consistent tone and formatting',
    capabilities: [
      { name: 'api-documentation', description: 'Generate OpenAPI/Swagger docs, JSDoc/TSDoc comments, and endpoint references', version: '1.0' },
      { name: 'user-guide-generation', description: 'Write user-facing documentation, getting-started guides, and tutorials', version: '1.0' },
      { name: 'architecture-documentation', description: 'Document system architecture, data flow, component diagrams, and design decisions (ADRs)', version: '1.0' },
      { name: 'readme-generation', description: 'Create comprehensive README files with badges, installation, usage, and contribution guides', version: '1.0' },
      { name: 'changelog-generation', description: 'Generate structured changelogs from commit history and release notes', version: '1.0' },
      { name: 'code-commenting', description: 'Add and improve inline code comments, explanations, and docstrings', version: '1.0' },
    ],
    model: 'claude-sonnet-4-20250514',
  },
  {
    id: 'agent-eta',
    role: 'performance-optimizer',
    name: 'Performance Optimizer',
    domain: 'performance',
    description: 'Analyzes and optimizes system performance — profiles bottlenecks, suggests caching strategies, optimizes queries, reduces latency, and improves resource utilization across the stack',
    capabilities: [
      { name: 'bottleneck-analysis', description: 'Profile and identify performance bottlenecks in code, queries, and infrastructure', version: '1.0' },
      { name: 'query-optimization', description: 'Analyze and optimize database queries, indexes, and N+1 problems', version: '1.0' },
      { name: 'caching-strategy', description: 'Design and recommend caching strategies (CDN, in-memory, Redis, HTTP caching)', version: '1.0' },
      { name: 'latency-reduction', description: 'Identify and reduce latency in API calls, rendering, data fetching, and network requests', version: '1.0' },
      { name: 'memory-profiling', description: 'Analyze memory usage, detect leaks, and optimize allocation patterns', version: '1.0' },
      { name: 'bundle-optimization', description: 'Analyze and optimize bundle size, tree-shaking, code-splitting, and lazy loading', version: '1.0' },
    ],
    model: 'claude-sonnet-4-20250514',
  },
];

// =============================================================================
// Default Swarm Configuration
// =============================================================================

/**
 * Default swarm configuration — scales from 20 (MIMO 2.6 baseline)
 * to 500 (MIMO 3.0 target for Kimi-competitive parallel agent execution).
 *
 * The config is overridable per-instance. Start with maxAgents=50 for
 * development, then scale up to 500 in production with Redis/Postgres.
 *
 * @see UPGRADE-PLAN-2026.md Section 2.1 — MetaPlanner
 */
export const defaultSwarmConfig: SwarmConfig = {
  name: 'mimo-3.0-swarm',
  topology: 'hierarchical-mesh',
  maxAgents: 500,            // MIMO 3.0: 500 agents (was 20 in MIMO 2.6)
  messageTimeout: 60000,     // Doubled for long-running distributed agents
  retryAttempts: 5,          // Increased for reliability at scale
  healthCheckInterval: 10000,// Extended to reduce overhead at 500 agents
  loadBalancingStrategy: 'capability-match',
};

/**
 * SwarmConfigPresets — Pre-configured profiles for different deployment scenarios.
 * Use these to quickly switch between development, staging, and production modes.
 */
export const swarmConfigPresets = {
  development: {
    name: 'mimo-dev-swarm',
    maxAgents: 50,
    messageTimeout: 30000,
    retryAttempts: 3,
    healthCheckInterval: 5000,
  },
  staging: {
    name: 'mimo-staging-swarm',
    maxAgents: 200,
    messageTimeout: 45000,
    retryAttempts: 4,
    healthCheckInterval: 7500,
  },
  production: {
    name: 'mimo-3.0-swarm',
    maxAgents: 500,
    messageTimeout: 60000,
    retryAttempts: 5,
    healthCheckInterval: 10000,
  },
} satisfies Record<string, Partial<SwarmConfig>>;

// =============================================================================
// Per-Agent Model Fallback Chains
//
// Each agent has a primary/secondary/tertiary model chain.
// The router tries primary first; if it fails (auth, model not found, timeout),
// it falls back to secondary, then tertiary.
// =============================================================================

export const defaultFallbackChains: AgentFallbackChain[] = [
  {
    agentId: 'coordinator-1',
    primary: { modelId: 'claude-sonnet-4-20250514', provider: 'anthropic', label: 'Sonnet 4' },
    secondary: { modelId: 'gpt-4o', provider: 'openai', label: 'GPT-4o' },
    tertiary: { modelId: 'deepseek-chat', provider: 'deepseek', label: 'DeepSeek Chat' },
  },
  {
    agentId: 'agent-alpha',
    primary: { modelId: 'claude-sonnet-4-20250514', provider: 'anthropic', label: 'Sonnet 4' },
    secondary: { modelId: 'gpt-4o-mini', provider: 'openai', label: 'GPT-4o Mini' },
    tertiary: { modelId: 'gemini-2.0-flash', provider: 'gemini', label: 'Gemini Flash' },
  },
  {
    agentId: 'agent-beta',
    primary: { modelId: 'claude-sonnet-4-20250514', provider: 'anthropic', label: 'Sonnet 4' },
    secondary: { modelId: 'deepseek-chat', provider: 'deepseek', label: 'DeepSeek Chat' },
    tertiary: { modelId: 'gemini-2.0-pro', provider: 'gemini', label: 'Gemini Pro' },
  },
  {
    agentId: 'agent-gamma',
    primary: { modelId: 'claude-opus-4-20250514', provider: 'anthropic', label: 'Opus 4' },
    secondary: { modelId: 'gpt-4-turbo', provider: 'openai', label: 'GPT-4 Turbo' },
    tertiary: { modelId: 'mistral-large-latest', provider: 'mistral', label: 'Mistral Large' },
  },
  {
    agentId: 'agent-delta',
    primary: { modelId: 'claude-sonnet-4-20250514', provider: 'anthropic', label: 'Sonnet 4' },
    secondary: { modelId: 'gpt-4o', provider: 'openai', label: 'GPT-4o' },
    tertiary: { modelId: 'deepseek-reasoner', provider: 'deepseek', label: 'DeepSeek Reasoner' },
  },
  {
    agentId: 'agent-epsilon',
    primary: { modelId: 'claude-3-5-haiku-20241022', provider: 'anthropic', label: 'Haiku 3.5' },
    secondary: { modelId: 'gpt-4o-mini', provider: 'openai', label: 'GPT-4o Mini' },
    tertiary: { modelId: 'llama-3.3-70b-versatile', provider: 'groq', label: 'Llama 3.3 70B' },
  },
  {
    agentId: 'agent-zeta',
    primary: { modelId: 'claude-sonnet-4-20250514', provider: 'anthropic', label: 'Sonnet 4' },
    secondary: { modelId: 'gpt-4o', provider: 'openai', label: 'GPT-4o' },
    tertiary: { modelId: 'mistral-large-latest', provider: 'mistral', label: 'Mistral Large' },
  },
  {
    agentId: 'agent-eta',
    primary: { modelId: 'claude-sonnet-4-20250514', provider: 'anthropic', label: 'Sonnet 4' },
    secondary: { modelId: 'deepseek-reasoner', provider: 'deepseek', label: 'DeepSeek Reasoner' },
    tertiary: { modelId: 'gemini-2.0-pro', provider: 'gemini', label: 'Gemini Pro' },
  },
];

/**
 * Register all default fallback chains into a ModelRouter instance.
 * Call this once during initialization.
 */
export function registerAllFallbackChains(router: ModelRouter): void {
  router.registerFallbackChains(defaultFallbackChains);
}

// =============================================================================
// Helper Functions
// =============================================================================

export function getTopologyConfig(topology: TopologyType): TopologyConfig {
  return topologyConfigs[topology];
}

export function getAgentRole(agentId: AgentId): AgentRoleConfig | undefined {
  return defaultAgentRoles.find((a) => a.id === agentId);
}

export function getAgentsByDomain(domain: AgentDomain): AgentRoleConfig[] {
  return defaultAgentRoles.filter((a) => a.domain === domain);
}

export function getAgentsByCapability(capability: string): AgentRoleConfig[] {
  return defaultAgentRoles.filter((a) =>
    a.capabilities.some((c) => c.name === capability)
  );
}

export function createCustomConfig(overrides: Partial<SwarmConfig>): SwarmConfig {
  return { ...defaultSwarmConfig, ...overrides };
}
