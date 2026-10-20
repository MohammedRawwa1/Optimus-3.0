/**
 * Cost Governance — Agent cost tracking, budget-aware dispatching, and spending limits
 *
 * Provides per-agent cost tracking based on model pricing, budget-aware
 * agent dispatching that prefers cost-effective models, cost dashboards
 * with allocation and chargeback, and spending limits with alerts.
 */

import { AgentId, EventBus, globalEventBus, Result, success, failure } from '@optimus/core';

// ============================================================================
// Types
// ============================================================================

export interface ModelPricing {
  /** Model identifier e.g. 'gpt-4o', 'claude-sonnet-4' */
  modelId: string;
  /** Provider identifier */
  provider: string;
  /** Cost per 1M input tokens in USD */
  inputCostPerMTok: number;
  /** Cost per 1M output tokens in USD */
  outputCostPerMTok: number;
  /** Tier for cost optimization: 'cheap' | 'standard' | 'expensive' */
  tier: 'cheap' | 'standard' | 'expensive';
}

export interface CostEntry {
  id: string;
  agentId: AgentId;
  modelId: string;
  provider: string;
  inputTokens: number;
  outputTokens: number;
  cost: number; // USD
  timestamp: number;
  taskId?: string;
  tags?: string[];
}

export interface AgentCostSummary {
  agentId: AgentId;
  totalCost: number;
  totalRequests: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  avgCostPerRequest: number;
  topModels: Array<{ modelId: string; cost: number; pct: number }>;
  timeframeStart: number;
  timeframeEnd: number;
}

export interface BudgetRule {
  id: string;
  name: string;
  scope: 'global' | 'agent' | 'task-type' | 'model';
  scopeValue?: string;
  /** Budget in USD */
  budget: number;
  /** Period: 'daily' | 'weekly' | 'monthly' | 'custom' */
  period: 'daily' | 'weekly' | 'monthly' | 'custom';
  /** Custom period in ms (for 'custom') */
  customPeriodMs?: number;
  /** Action when exceeded: 'warn' | 'block-cheap' | 'block-all' */
  action: 'warn' | 'block-cheap' | 'block-all';
  /** Alert threshold (0.0-1.0) — triggers warning at this usage level */
  alertThreshold: number;
  enabled: boolean;
}

export interface CostDashboardSnapshot {
  timestamp: number;
  period: 'today' | 'week' | 'month';
  totalCost: number;
  costByAgent: Array<{ agentId: string; cost: number; pct: number }>;
  costByModel: Array<{ modelId: string; cost: number; pct: number }>;
  costByProvider: Array<{ provider: string; cost: number; pct: number }>;
  topSpenders: Array<{ agentId: string; cost: number; requests: number }>;
  budgetStatus: Array<{ ruleId: string; name: string; spent: number; budget: number; pct: number; action: string }>;
  projectedCost: number; // Monthly projected based on current usage
}

// ============================================================================
// Default Pricing Catalog (USD per 1M tokens)
// ============================================================================

const DEFAULT_PRICING: ModelPricing[] = [
  // Anthropic
  { modelId: 'claude-sonnet-4-20250514', provider: 'anthropic', inputCostPerMTok: 3, outputCostPerMTok: 15, tier: 'standard' },
  { modelId: 'claude-3-5-haiku-20241022', provider: 'anthropic', inputCostPerMTok: 0.8, outputCostPerMTok: 4, tier: 'cheap' },
  { modelId: 'claude-opus-4-20250514', provider: 'anthropic', inputCostPerMTok: 15, outputCostPerMTok: 75, tier: 'expensive' },
  // OpenAI
  { modelId: 'gpt-4o', provider: 'openai', inputCostPerMTok: 2.5, outputCostPerMTok: 10, tier: 'standard' },
  { modelId: 'gpt-4o-mini', provider: 'openai', inputCostPerMTok: 0.15, outputCostPerMTok: 0.6, tier: 'cheap' },
  { modelId: 'gpt-4-turbo', provider: 'openai', inputCostPerMTok: 10, outputCostPerMTok: 30, tier: 'expensive' },
  // DeepSeek
  { modelId: 'deepseek-chat', provider: 'deepseek', inputCostPerMTok: 0.27, outputCostPerMTok: 1.1, tier: 'cheap' },
  { modelId: 'deepseek-reasoner', provider: 'deepseek', inputCostPerMTok: 0.55, outputCostPerMTok: 2.19, tier: 'standard' },
  // Google
  { modelId: 'gemini-2.0-flash', provider: 'gemini', inputCostPerMTok: 0.10, outputCostPerMTok: 0.40, tier: 'cheap' },
  { modelId: 'gemini-2.0-pro', provider: 'gemini', inputCostPerMTok: 1.25, outputCostPerMTok: 5.0, tier: 'standard' },
  // Mistral
  { modelId: 'mistral-large-latest', provider: 'mistral', inputCostPerMTok: 2.0, outputCostPerMTok: 6.0, tier: 'standard' },
  { modelId: 'mistral-medium', provider: 'mistral', inputCostPerMTok: 0.70, outputCostPerMTok: 2.50, tier: 'cheap' },
  // Groq (typically free or very cheap)
  { modelId: 'llama-3.3-70b-versatile', provider: 'groq', inputCostPerMTok: 0.59, outputCostPerMTok: 0.79, tier: 'cheap' },
  // OpenRouter pricing varies; use approximate averages
  { modelId: 'openai/gpt-4o', provider: 'openrouter', inputCostPerMTok: 3.0, outputCostPerMTok: 12.0, tier: 'standard' },
  { modelId: 'anthropic/claude-sonnet-4', provider: 'openrouter', inputCostPerMTok: 3.5, outputCostPerMTok: 16.0, tier: 'standard' },
  // Together AI
  { modelId: 'mistralai/Mixtral-8x7B-Instruct-v0.1', provider: 'together', inputCostPerMTok: 0.60, outputCostPerMTok: 0.60, tier: 'cheap' },
  { modelId: 'meta-llama/Llama-3-70b-chat-hf', provider: 'together', inputCostPerMTok: 0.90, outputCostPerMTok: 0.90, tier: 'standard' },
  // xAI Grok
  { modelId: 'grok-2', provider: 'xai', inputCostPerMTok: 2.0, outputCostPerMTok: 10.0, tier: 'standard' },
  { modelId: 'grok-2-mini', provider: 'xai', inputCostPerMTok: 0.30, outputCostPerMTok: 1.50, tier: 'cheap' },
  // Perplexity
  { modelId: 'sonar-pro', provider: 'perplexity', inputCostPerMTok: 1.0, outputCostPerMTok: 1.0, tier: 'standard' },
  { modelId: 'sonar-small', provider: 'perplexity', inputCostPerMTok: 0.50, outputCostPerMTok: 0.50, tier: 'cheap' },
  // Cohere
  { modelId: 'command-r-plus', provider: 'cohere', inputCostPerMTok: 3.0, outputCostPerMTok: 15.0, tier: 'standard' },
  { modelId: 'command-r', provider: 'cohere', inputCostPerMTok: 0.50, outputCostPerMTok: 1.50, tier: 'cheap' },
  // NVIDIA NIM
  { modelId: 'meta/llama3-70b-instruct', provider: 'nvidia_nim', inputCostPerMTok: 1.0, outputCostPerMTok: 1.0, tier: 'standard' },
  { modelId: 'mistralai/mistral-7b-instruct-v0.3', provider: 'nvidia_nim', inputCostPerMTok: 0.30, outputCostPerMTok: 0.30, tier: 'cheap' },
  // Local — effectively free
  { modelId: 'llama3', provider: 'ollama', inputCostPerMTok: 0, outputCostPerMTok: 0, tier: 'cheap' },
  { modelId: 'local-model', provider: 'lmstudio', inputCostPerMTok: 0, outputCostPerMTok: 0, tier: 'cheap' },
];

// ============================================================================
// Cost Controller
// ============================================================================

export class CostController {
  private pricing: Map<string, ModelPricing> = new Map();
  private costHistory: CostEntry[] = [];
  private agentCosts: Map<AgentId, CostEntry[]> = new Map();
  private budgetRules: Map<string, BudgetRule> = new Map();
  private periodBuckets: Map<string, number> = new Map(); // periodKey -> spent
  private maxHistory: number;

  constructor(maxHistory = 100000) {
    this.maxHistory = maxHistory;
    for (const price of DEFAULT_PRICING) {
      this.pricing.set(price.modelId.toLowerCase(), price);
    }
  }

  // ============================================================================
  // Pricing
  // ============================================================================

  /** Register a custom pricing entry */
  registerPricing(pricing: ModelPricing): void {
    this.pricing.set(pricing.modelId.toLowerCase(), pricing);
  }

  /** Get pricing for a model */
  getPricing(modelId: string): ModelPricing | undefined {
    return this.pricing.get(modelId.toLowerCase());
  }

  /** Get all known pricing */
  getAllPricing(): ModelPricing[] {
    return Array.from(this.pricing.values());
  }

  /** Estimate cost for a call before making it */
  estimateCost(modelId: string, estimatedInputTokens: number, estimatedOutputTokens: number): number {
    const price = this.pricing.get(modelId.toLowerCase());
    if (!price) return 0;
    return (
      (estimatedInputTokens / 1000000) * price.inputCostPerMTok +
      (estimatedOutputTokens / 1000000) * price.outputCostPerMTok
    );
  }

  /** Get cheapest available model for a task context */
  getCheapestModel(requiredTier?: 'cheap' | 'standard', excludeModels?: string[]): ModelPricing | null {
    const models = Array.from(this.pricing.values())
      .filter((p) => {
        if (excludeModels?.includes(p.modelId)) return false;
        if (requiredTier === 'cheap') return p.tier === 'cheap';
        if (requiredTier === 'standard') return p.tier === 'cheap' || p.tier === 'standard';
        return true;
      })
      .sort((a, b) => a.inputCostPerMTok + a.outputCostPerMTok - (b.inputCostPerMTok + b.outputCostPerMTok));
    return models[0] || null;
  }

  // ============================================================================
  // Cost Tracking
  // ============================================================================

  /** Record a cost entry from an LLM call */
  recordCost(agentId: AgentId, modelId: string, provider: string, inputTokens: number, outputTokens: number, taskId?: string, tags?: string[]): CostEntry {
    const price = this.pricing.get(modelId.toLowerCase());
    const cost = price
      ? (inputTokens / 1000000) * price.inputCostPerMTok + (outputTokens / 1000000) * price.outputCostPerMTok
      : 0;

    const entry: CostEntry = {
      id: `cost-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      agentId,
      modelId,
      provider,
      inputTokens,
      outputTokens,
      cost: Math.round(cost * 1000000) / 1000000, // Round to micro-dollar precision
      timestamp: Date.now(),
      taskId,
      tags,
    };

    this.costHistory.push(entry);
    if (this.costHistory.length > this.maxHistory) this.costHistory.shift();

    if (!this.agentCosts.has(agentId)) this.agentCosts.set(agentId, []);
    this.agentCosts.get(agentId)!.push(entry);
    if (this.agentCosts.get(agentId)!.length > Math.floor(this.maxHistory / 10)) {
      this.agentCosts.get(agentId)!.shift();
    }

    // Track period buckets for budget enforcement
    this.accumulateToBudget(entry);

    // Check budget rules
    this.evaluateBudgetRules(agentId, cost);

    return entry;
  }

  // ============================================================================
  // Budget Rules
  // ============================================================================

  addBudgetRule(rule: Omit<BudgetRule, 'id'>): BudgetRule {
    const id = `budget-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const fullRule: BudgetRule = { id, ...rule };
    this.budgetRules.set(id, fullRule);
    return fullRule;
  }

  removeBudgetRule(id: string): boolean {
    return this.budgetRules.delete(id);
  }

  getBudgetRules(): BudgetRule[] {
    return Array.from(this.budgetRules.values());
  }

  /** Check if an agent is allowed to use a given model based on budget rules */
  canUseModel(agentId: AgentId, modelId: string): { allowed: boolean; reason?: string } {
    const modelTier = this.pricing.get(modelId.toLowerCase())?.tier || 'standard';

    for (const rule of this.budgetRules.values()) {
      if (!rule.enabled) continue;

      // Check scope match
      if (rule.scope === 'agent' && rule.scopeValue !== agentId) continue;
      if (rule.scope === 'model' && rule.scopeValue && modelId.toLowerCase() !== rule.scopeValue.toLowerCase()) continue;

      const spent = this.getPeriodSpend(rule);
      const pct = rule.budget > 0 ? spent / rule.budget : 0;

      if (pct >= 1.0) {
        if (rule.action === 'block-all') {
          return { allowed: false, reason: `Budget exceeded: ${rule.name}` };
        }
        if (rule.action === 'block-cheap' && modelTier === 'cheap') {
          return { allowed: false, reason: `Budget exceeded for cheap models: ${rule.name}` };
        }
      }
    }

    return { allowed: true };
  }

  /** Get agent cost-aware routing suggestion */
  getCostAwareRoute(agentId: AgentId, taskType: string): { recommendedModel: string; reason: string } {
    const agentSummary = this.getAgentSummary(agentId);

    // If budget is tight, suggest cheapest
    for (const rule of this.budgetRules.values()) {
      if (!rule.enabled) continue;
      if (rule.scope === 'agent' && rule.scopeValue !== agentId) continue;
      const spent = this.getPeriodSpend(rule);
      const pct = rule.budget > 0 ? spent / rule.budget : 0;
      if (pct > rule.alertThreshold) {
        const cheapest = this.getCheapestModel('cheap');
        if (cheapest) return { recommendedModel: cheapest.modelId, reason: `Budget at ${(pct * 100).toFixed(0)}% — switching to cheapest model` };
      }
    }

    // No budget pressure — suggest standard model
    return { recommendedModel: 'claude-sonnet-4-20250514', reason: 'Within budget — standard model selected' };
  }

  // ============================================================================
  // Agent Cost Summary
  // ============================================================================

  getAgentSummary(agentId: AgentId, durationMs?: number): AgentCostSummary {
    const entries = this.agentCosts.get(agentId) || [];
    const cutoff = durationMs ? Date.now() - durationMs : 0;
    const filtered = entries.filter((e) => e.timestamp >= cutoff);

    if (filtered.length === 0) {
      return {
        agentId,
        totalCost: 0, totalRequests: 0, totalInputTokens: 0, totalOutputTokens: 0,
        avgCostPerRequest: 0, topModels: [],
        timeframeStart: cutoff, timeframeEnd: Date.now(),
      };
    }

    const totalCost = filtered.reduce((s, e) => s + e.cost, 0);
    const totalInputTokens = filtered.reduce((s, e) => s + e.inputTokens, 0);
    const totalOutputTokens = filtered.reduce((s, e) => s + e.outputTokens, 0);

    // Top models by cost
    const modelCosts = new Map<string, number>();
    for (const e of filtered) {
      modelCosts.set(e.modelId, (modelCosts.get(e.modelId) || 0) + e.cost);
    }
    const topModels = Array.from(modelCosts.entries())
      .map(([modelId, cost]) => ({ modelId, cost, pct: totalCost > 0 ? (cost / totalCost) * 100 : 0 }))
      .sort((a, b) => b.cost - a.cost)
      .slice(0, 5);

    return {
      agentId,
      totalCost: Math.round(totalCost * 1000000) / 1000000,
      totalRequests: filtered.length,
      totalInputTokens,
      totalOutputTokens,
      avgCostPerRequest: filtered.length > 0 ? totalCost / filtered.length : 0,
      topModels,
      timeframeStart: cutoff, timeframeEnd: Date.now(),
    };
  }

  /** Get global cost summary across all agents */
  getGlobalSummary(durationMs?: number): { totalCost: number; totalRequests: number; agentCount: number; avgCostPerAgent: number } {
    const cutoff = durationMs ? Date.now() - durationMs : 0;
    const filtered = this.costHistory.filter((e) => e.timestamp >= cutoff);
    const agents = new Set(filtered.map((e) => e.agentId));
    const totalCost = filtered.reduce((s, e) => s + e.cost, 0);

    return {
      totalCost: Math.round(totalCost * 1000000) / 1000000,
      totalRequests: filtered.length,
      agentCount: agents.size,
      avgCostPerAgent: agents.size > 0 ? totalCost / agents.size : 0,
    };
  }

  /** Get a cost dashboard snapshot */
  getDashboardSnapshot(): CostDashboardSnapshot {
    const now = Date.now();
    const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
    const weekStart = now - 7 * 86400000;
    const monthStart = now - 30 * 86400000;

    const todayEntries = this.costHistory.filter((e) => e.timestamp >= todayStart.getTime());
    const weekEntries = this.costHistory.filter((e) => e.timestamp >= weekStart);
    const monthEntries = this.costHistory.filter((e) => e.timestamp >= monthStart);

    const todayCost = todayEntries.reduce((s, e) => s + e.cost, 0);

    // Cost by agent
    const agentCosts = new Map<string, { cost: number; requests: number }>();
    for (const e of monthEntries) {
      const curr = agentCosts.get(e.agentId) || { cost: 0, requests: 0 };
      curr.cost += e.cost;
      curr.requests++;
      agentCosts.set(e.agentId, curr);
    }
    const monthTotal = monthEntries.reduce((s, e) => s + e.cost, 0);
    const costByAgent = Array.from(agentCosts.entries())
      .map(([agentId, d]) => ({ agentId, cost: Math.round(d.cost * 100) / 100, pct: monthTotal > 0 ? (d.cost / monthTotal) * 100 : 0 }))
      .sort((a, b) => b.cost - a.cost);

    // Cost by model
    const modelCosts = new Map<string, number>();
    for (const e of monthEntries) modelCosts.set(e.modelId, (modelCosts.get(e.modelId) || 0) + e.cost);
    const costByModel = Array.from(modelCosts.entries())
      .map(([modelId, cost]) => ({ modelId, cost: Math.round(cost * 100) / 100, pct: monthTotal > 0 ? (cost / monthTotal) * 100 : 0 }))
      .sort((a, b) => b.cost - a.cost);

    // Cost by provider
    const providerCosts = new Map<string, number>();
    for (const e of monthEntries) providerCosts.set(e.provider, (providerCosts.get(e.provider) || 0) + e.cost);
    const costByProvider = Array.from(providerCosts.entries())
      .map(([provider, cost]) => ({ provider, cost: Math.round(cost * 100) / 100, pct: monthTotal > 0 ? (cost / monthTotal) * 100 : 0 }))
      .sort((a, b) => b.cost - a.cost);

    // Top spenders
    const topSpenders = Array.from(agentCosts.entries())
      .map(([agentId, d]) => ({ agentId, cost: Math.round(d.cost * 100) / 100, requests: d.requests }))
      .sort((a, b) => b.cost - a.cost)
      .slice(0, 10);

    // Budget status
    const budgetStatus = Array.from(this.budgetRules.values())
      .filter((r) => r.enabled)
      .map((rule) => {
        const spent = this.getPeriodSpend(rule);
        const pct = rule.budget > 0 ? (spent / rule.budget) * 100 : 0;
        return {
          ruleId: rule.id, name: rule.name,
          spent: Math.round(spent * 100) / 100,
          budget: rule.budget,
          pct: Math.round(pct * 10) / 10,
          action: pct >= 100 ? rule.action : (pct >= rule.alertThreshold * 100 ? 'approaching' : 'ok'),
        };
      });

    // Monthly projection
    const daysElapsed = monthEntries.length > 0 ? Math.max(1, (now - monthStart) / 86400000) : 1;
    const projectedCost = (monthTotal / daysElapsed) * 30;

    return {
      timestamp: now,
      period: 'month',
      totalCost: Math.round(monthTotal * 100) / 100,
      costByAgent, costByModel, costByProvider, topSpenders, budgetStatus,
      projectedCost: Math.round(projectedCost * 100) / 100,
    };
  }

  /** Export cost data for persistence */
  exportCostData(): { pricing: ModelPricing[]; entries: CostEntry[] } {
    return { pricing: Array.from(this.pricing.values()), entries: this.costHistory };
  }

  /** Import persisted cost data */
  importCostData(data: { pricing?: ModelPricing[]; entries?: CostEntry[] }): void {
    if (data.pricing) for (const p of data.pricing) this.pricing.set(p.modelId.toLowerCase(), p);
    if (data.entries) {
      for (const e of data.entries) {
        this.costHistory.push(e);
        if (!this.agentCosts.has(e.agentId)) this.agentCosts.set(e.agentId, []);
        this.agentCosts.get(e.agentId)!.push(e);
      }
    }
  }

  // ============================================================================
  // Private
  // ============================================================================

  private accumulateToBudget(entry: CostEntry): void {
    const now = entry.timestamp;
    const dayKey = `day:${Math.floor(now / 86400000)}`;
    const weekKey = `week:${Math.floor(now / 604800000)}`;
    const monthKey = `month:${Math.floor(now / 2592000000)}`;

    this.periodBuckets.set(dayKey, (this.periodBuckets.get(dayKey) || 0) + entry.cost);
    this.periodBuckets.set(weekKey, (this.periodBuckets.get(weekKey) || 0) + entry.cost);
    this.periodBuckets.set(monthKey, (this.periodBuckets.get(monthKey) || 0) + entry.cost);

    // Prune old buckets: keep last 90 days, 52 weeks, 24 months
    const cutoffDay = Math.floor((now - 90 * 86400000) / 86400000);
    const cutoffWeek = Math.floor((now - 52 * 604800000) / 604800000);
    const cutoffMonth = Math.floor((now - 24 * 2592000000) / 2592000000);
    for (const [key] of this.periodBuckets) {
      if (key.startsWith('day:') && parseInt(key.split(':')[1]) < cutoffDay) this.periodBuckets.delete(key);
      if (key.startsWith('week:') && parseInt(key.split(':')[1]) < cutoffWeek) this.periodBuckets.delete(key);
      if (key.startsWith('month:') && parseInt(key.split(':')[1]) < cutoffMonth) this.periodBuckets.delete(key);
    }
  }

  private getPeriodSpend(rule: BudgetRule): number {
    const now = Date.now();
    switch (rule.period) {
      case 'daily': {
        const dayKey = `day:${Math.floor(now / 86400000)}`;
        return this.periodBuckets.get(dayKey) || 0;
      }
      case 'weekly': {
        const weekKey = `week:${Math.floor(now / 604800000)}`;
        return this.periodBuckets.get(weekKey) || 0;
      }
      case 'monthly': {
        const monthKey = `month:${Math.floor(now / 2592000000)}`;
        return this.periodBuckets.get(monthKey) || 0;
      }
      case 'custom': {
        const period = rule.customPeriodMs || 3600000;
        const customKey = `custom:${period}:${Math.floor(now / period)}`;
        return this.periodBuckets.get(customKey) || 0;
      }
      default:
        return 0;
    }
  }

  private evaluateBudgetRules(agentId: AgentId, cost: number): void {
    for (const rule of this.budgetRules.values()) {
      if (!rule.enabled) continue;
      if (rule.scope === 'agent' && rule.scopeValue !== agentId) continue;

      const spent = this.getPeriodSpend(rule);
      const pct = rule.budget > 0 ? (spent / rule.budget) * 100 : 0;

      if (pct >= rule.alertThreshold * 100 && spent - cost < rule.budget * rule.alertThreshold) {
        // Just crossed the threshold — emit warning
        globalEventBus.emit(
          EventBus.createEvent('system:warn', 'cost-governance', {
            ruleId: rule.id,
            ruleName: rule.name,
            spent: Math.round(spent * 100) / 100,
            budget: rule.budget,
            pct: Math.round(pct * 10) / 10,
            agentId,
            message: `Budget alert: ${rule.name} at ${pct.toFixed(0)}%`,
          })
        );
      }

      if (pct >= 100 && cost > 0) {
        globalEventBus.emit(
          EventBus.createEvent('system:warn', 'cost-governance', {
            ruleId: rule.id,
            ruleName: rule.name,
            spent: Math.round(spent * 100) / 100,
            budget: rule.budget,
            action: rule.action,
            message: `Budget exceeded: ${rule.name} — action: ${rule.action}`,
          })
        );
      }
    }
  }
}

// Factory
export function createCostController(): CostController {
  return new CostController();
}
