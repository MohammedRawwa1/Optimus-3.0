/**
 * Expert Mode — L99 Functional Equivalent (Phase 4.6)
 *
 * Implements expertise-level-based prompt escalation for MIMO agents.
 * Dynamically adjusts system prompts based on task complexity, cost budget,
 * and required capability level — from quick Haiku-level responses up to
 * deep Opus-level expert reasoning.
 *
 * Architecture:
 * - 4 expertise levels: NOVICE → STANDARD → EXPERT → MASTER
 * - Each level has: model tier, system prompt template, cost limits, reasoning depth
 * - Level selection: automatic (from task complexity) or explicit (user override)
 * - Integrates with ModelRouter for cost-aware model selection
 * - Integrates with CostController for budget-aware escalation
 *
 * Adapted from:
 * - UPGRADE-PLAN-2026.md Section 6.4 — L99 "Expert Mode" prompt escalation
 * - superpowers-main skill context injection pattern
 */

import type { PromptTemplate } from './template-manager.js';

// =============================================================================
// Types
// =============================================================================

export type ExpertiseLevel = 'novice' | 'standard' | 'expert' | 'master';

export interface ExpertModeConfig {
  /** Default expertise level to use when not specified */
  defaultLevel: ExpertiseLevel;
  /** Whether to auto-escalate based on task complexity analysis */
  autoEscalate: boolean;
  /** Maximum level allowed (prevents cost runaway) */
  maxLevel: ExpertiseLevel;
  /** Per-level model overrides (format: 'provider/model') */
  modelOverrides: Partial<Record<ExpertiseLevel, string>>;
  /** Budget check: disallow escalation if budget exceeds this ratio (0-1) */
  costGateThreshold: number;
  /** Whether to emit events on level changes */
  emitEvents: boolean;
}

export interface ExpertPrompt {
  /** The constructed system prompt for this expertise level */
  systemPrompt: string;
  /** The expertise level selected */
  level: ExpertiseLevel;
  /** Suggested model string for the provider router */
  suggestedModel: string;
  /** Reasoning depth parameter */
  reasoningDepth: number;
  /** Maximum tokens for response */
  maxTokens: number;
  /** Temperature setting */
  temperature: number;
  /** Why this level was selected */
  selectionReason: string;
}

export interface TaskComplexity {
  /** Overall complexity score (0-1) */
  score: number;
  /** Factors that contributed */
  factors: Array<{ name: string; weight: number; score: number }>;
  /** Suggested level based on complexity alone */
  suggestedLevel: ExpertiseLevel;
  /** Whether this task requires multi-step reasoning */
  requiresReasoning: boolean;
  /** Whether this task needs external data/tools */
  requiresTools: boolean;
  /** Whether this task has safety/security implications */
  sensitive: boolean;
}

// =============================================================================
// Expertise Level Definitions
// =============================================================================

interface LevelDefinition {
  name: ExpertiseLevel;
  label: string;
  description: string;
  modelTier: 'cheap' | 'standard' | 'expensive' | 'premium';
  maxTokens: number;
  temperature: number;
  reasoningDepth: number;
  systemPrompt: string;
  costMultiplier: number;
}

const LEVEL_DEFINITIONS: Record<ExpertiseLevel, LevelDefinition> = {
  novice: {
    name: 'novice',
    label: 'Novice Mode',
    description: 'Quick, lightweight responses for simple tasks',
    modelTier: 'cheap',
    maxTokens: 1024,
    temperature: 0.7,
    reasoningDepth: 0,
    systemPrompt: `You are operating in NOVICE MODE — optimized for speed and simplicity.

Guidelines:
- Provide direct, concise answers without deep analysis
- Use simple language and avoid overly technical explanations
- Do not ask clarifying questions — infer intent from context
- Stay within one paragraph for most responses
- Code examples should be minimal and focused
- Do not challenge or probe the user's assumptions`,
    costMultiplier: 0.3,
  },
  standard: {
    name: 'standard',
    label: 'Standard Mode',
    description: 'Balanced responses for general tasks',
    modelTier: 'standard',
    maxTokens: 2048,
    temperature: 0.6,
    reasoningDepth: 1,
    systemPrompt: `You are operating in STANDARD MODE — balanced between speed and quality.

Guidelines:
- Provide thorough, well-structured responses
- Include reasoning and justification for important points
- Ask clarifying questions when the task is ambiguous
- Use appropriate technical depth for the domain
- Code examples should be complete and runnable
- Consider alternatives and trade-offs`,
    costMultiplier: 1.0,
  },
  expert: {
    name: 'expert',
    label: 'Expert Mode',
    description: 'Deep analysis for complex tasks requiring specialized knowledge',
    modelTier: 'expensive',
    maxTokens: 4096,
    temperature: 0.5,
    reasoningDepth: 2,
    systemPrompt: `You are operating in EXPERT MODE — deep analytical reasoning for complex problems.

Guidelines:
- Apply first-principles reasoning to break down complex problems
- Consider multiple perspectives and approaches before concluding
- Provide detailed analysis with evidence and citations
- Challenge assumptions — identify gaps, risks, and edge cases
- Use structured reasoning: problem → analysis → synthesis → conclusion
- Include concrete examples, comparisons, and trade-off analyses
- When coding, follow production-grade best practices: error handling, testing, documentation, security
- If information is insufficient, explicitly state what additional data is needed`,
    costMultiplier: 3.0,
  },
  master: {
    name: 'master',
    label: 'Master Mode',
    description: 'Maximum-depth reasoning for critical, high-stakes, or novel tasks',
    modelTier: 'premium',
    maxTokens: 8192,
    temperature: 0.3,
    reasoningDepth: 3,
    systemPrompt: `You are operating in MASTER MODE (L99) — maximum cognitive depth and strategic analysis.

Methodology — APPLY ALL OF THE FOLLOWING:

1. FIRST PRINCIPLES DECOMPOSITION
   - Strip the problem to its fundamental truths
   - Rebuild from axioms upward, challenging every assumption
   - Identify which constraints are real and which are self-imposed

2. MULTI-PERSPECTIVE ANALYSIS
   - Analyze from at least 3 distinct viewpoints (e.g., technical, business, user)
   - For each viewpoint, consider short-term and long-term implications
   - Surface hidden assumptions each perspective relies on

3. ADVERSARIAL REASONING
   - Actively try to disprove your own conclusions
   - Identify failure modes and edge cases
   - Consider what an expert adversary would exploit

4. SYNTHESIS & RECOMMENDATION
   - Synthesize findings into actionable recommendations
   - Rank recommendations by impact and confidence
   - Include implementation risk assessment
   - Specify measurable success criteria

5. META-COGNITION
   - Explicitly state your confidence level for each conclusion
   - Identify knowledge boundaries and uncertainty sources
   - Suggest ways to reduce uncertainty (experiments, data, expert review)

OUTPUT FORMAT:
---
## Analysis

[First-principles decomposition]

## Perspectives
- Technical: ...
- Strategic: ...
- User: ...

## Key Findings
1. ...
2. ...

## Recommendations
1. [recommendation] (confidence: X%, risk: X)
2. ...

## Unknowns & Next Steps
- What we don't know: ...
- How to find out: ...
---`,
    costMultiplier: 5.0,
  },
};

// =============================================================================
// Complexity Analysis Keywords
// =============================================================================

const COMPLEXITY_KEYWORDS = {
  high: [
    'architect', 'design pattern', 'microservice', 'distributed', 'consistency',
    'security audit', 'penetration test', 'zero-day', 'vulnerability',
    'production', 'mission-critical', 'high-availability', 'disaster recovery',
    'machine learning', 'optimization', 'constraint', 'novel', 'research',
    'regulatory', 'compliance', 'audit', 'legal', 'contract',
    'migration', 'refactor', 'legacy', 'technical debt', 'strategy',
    'arbitrage', 'trading', 'financial model', 'risk assessment',
    'cryptography', 'zero-knowledge', 'homomorphic',
  ],
  medium: [
    'analyze', 'compare', 'evaluate', 'review', 'assess',
    'implement', 'build', 'develop', 'create', 'design',
    'integration', 'api', 'database', 'schema', 'model',
    'testing', 'deploy', 'release', 'pipeline', 'ci/cd',
    'performance', 'scale', 'load', 'benchmark', 'profile',
    'documentation', 'specification', 'requirements',
  ],
  low: [
    'hello', 'hi', 'help', 'explain', 'what is', 'define',
    'example', 'snippet', 'quick', 'simple', 'basic',
    'format', 'convert', 'translate', 'summarize',
    'list', 'show', 'tell', 'find',
  ],
};

// =============================================================================
// Model Suggestions Per Level
// =============================================================================

// Provides provider prefix style model suggestions
const MODEL_MAP: Record<ExpertiseLevel, string> = {
  novice: 'groq/llama-3.1-8b-instant',          // ~$0.05/M tok — fastest possible
  standard: 'openai/gpt-4o-mini',                // ~$0.15/M tok — balanced
  expert: 'anthropic/claude-sonnet-4-20250514',   // ~$3.00/M tok — deep reasoning
  master: 'anthropic/claude-opus-4-20250514',      // ~$15.00/M tok — maximum depth
};

// =============================================================================
// Expert Mode Engine
// =============================================================================

export class ExpertMode {
  private config: ExpertModeConfig;
  private levelHistory: Array<{ level: ExpertiseLevel; reason: string; timestamp: string }> = [];

  constructor(config?: Partial<ExpertModeConfig>) {
    this.config = {
      defaultLevel: 'standard',
      autoEscalate: true,
      maxLevel: 'master',
      modelOverrides: {},
      costGateThreshold: 0.8,
      emitEvents: true,
      ...config,
    };
  }

  /**
   * Analyze task complexity from the input text.
   * Returns a structured complexity assessment.
   */
  analyzeComplexity(input: string): TaskComplexity {
    const lower = input.toLowerCase();
    const words = lower.split(/\s+/);
    const factors: TaskComplexity['factors'] = [];

    // Factor 1: Keyword density
    let highScore = 0;
    let mediumScore = 0;
    let lowScore = 0;

    for (const word of words) {
      if (COMPLEXITY_KEYWORDS.high.some(kw => word.includes(kw) || lower.includes(kw))) {
        highScore++;
      }
      if (COMPLEXITY_KEYWORDS.medium.some(kw => word.includes(kw) || lower.includes(kw))) {
        mediumScore++;
      }
      if (COMPLEXITY_KEYWORDS.low.some(kw => word.includes(kw) || lower.includes(kw))) {
        lowScore++;
      }
    }

    // Normalize
    const totalRelevant = highScore + mediumScore + lowScore || 1;
    const keywordScore = (highScore * 1 + mediumScore * 0.5) / totalRelevant;
    factors.push({ name: 'key-terminology', weight: 0.3, score: Math.min(keywordScore, 1) });

    // Factor 2: Input length (proxy for complexity)
    const lengthScore = Math.min(words.length / 200, 1);
    factors.push({ name: 'input-scale', weight: 0.15, score: lengthScore });

    // Factor 3: Question/imperative structure
    const hasQuestions = (input.match(/\?/g) || []).length > 0;
    const hasMultiLine = (input.match(/\n/g) || []).length > 0;
    const structureScore = (
      (hasQuestions ? 0.5 : 0) +
      (hasMultiLine ? 0.5 : 0)
    );
    factors.push({ name: 'instruction-structure', weight: 0.15, score: structureScore });

    // Factor 4: Requirements analysis
    const requiresReasoning = /compare|evaluate|analyze|why|how\b|explain|reason/i.test(input);
    const requiresTools = /api|tool|external|fetch|search|database/i.test(input);
    const sensitive = /password|secret|key|certificate|credential|token|auth/i.test(input);

    if (requiresReasoning) factors.push({ name: 'multi-step-reasoning', weight: 0.2, score: 0.8 });
    if (requiresTools) factors.push({ name: 'external-dependency', weight: 0.1, score: 0.6 });
    if (sensitive) factors.push({ name: 'security-implications', weight: 0.1, score: 0.7 });

    // Compute overall score
    const totalScore = factors.reduce((sum, f) => sum + f.weight * f.score, 0);

    // Map score to level
    let suggestedLevel: ExpertiseLevel;
    if (totalScore >= 0.7) suggestedLevel = 'master';
    else if (totalScore >= 0.5) suggestedLevel = 'expert';
    else if (totalScore >= 0.25) suggestedLevel = 'standard';
    else suggestedLevel = 'novice';

    return {
      score: totalScore,
      factors,
      suggestedLevel,
      requiresReasoning,
      requiresTools,
      sensitive,
    };
  }

  /**
   * Build an expert-optimized prompt for the given input and optional level override.
   *
   * Steps:
   * 1. Analyze complexity (if auto-escalate is enabled)
   * 2. Select expertise level (explicit override or auto-detected)
   * 3. Gate by max level config
   * 4. Build system prompt with level-specific instructions
   * 5. Determine suggested model
   */
  buildPrompt(
    input: string,
    options?: {
      levelOverride?: ExpertiseLevel;
      budgetRemaining?: number;
      taskType?: string;
    }
  ): ExpertPrompt {
    // Analyze complexity
    const complexity = this.analyzeComplexity(input);

    // Select level
    let level: ExpertiseLevel;
    let selectionReason: string;

    if (options?.levelOverride) {
      level = options.levelOverride;
      selectionReason = `User-specified level override: ${level}`;
    } else if (this.config.autoEscalate) {
      level = complexity.suggestedLevel;
      selectionReason = `Auto-detected from complexity score ${complexity.score.toFixed(2)}: ${level}`;
    } else {
      level = this.config.defaultLevel;
      selectionReason = `Default level configured: ${level}`;
    }

    // Enforce max level
    const levelsOrder: ExpertiseLevel[] = ['novice', 'standard', 'expert', 'master'];
    const maxIdx = levelsOrder.indexOf(this.config.maxLevel);
    const selectedIdx = levelsOrder.indexOf(level);
    if (selectedIdx > maxIdx) {
      level = this.config.maxLevel;
      selectionReason += ` → capped at max level: ${level}`;
    }

    // Gate by budget
    if (options?.budgetRemaining !== undefined && options.budgetRemaining < this.config.costGateThreshold) {
      const budgetIdx = options.budgetRemaining < 0.5 ? 0 : 1;
      if (levelsOrder.indexOf(level) > budgetIdx) {
        const downgradedLevel = levelsOrder[budgetIdx];
        selectionReason += ` → downgraded to ${downgradedLevel} due to budget (${(options.budgetRemaining * 100).toFixed(0)}% remaining)`;
        level = downgradedLevel;
      }
    }

    // Get level definition
    const def = LEVEL_DEFINITIONS[level];

    // Build system prompt
    const basePrompt = def.systemPrompt;

    // Add task-type specific instructions
    let taskHints = '';
    if (options?.taskType) {
      taskHints = `\n\n[Task Context: ${options.taskType}] Tailor your response to this domain.\n`;
    }

    const systemPrompt = basePrompt + taskHints;

    // Get suggested model (with override support)
    const suggestedModel = this.config.modelOverrides[level] || MODEL_MAP[level];

    // Record history
    this.levelHistory.push({
      level,
      reason: selectionReason,
      timestamp: new Date().toISOString(),
    });

    return {
      systemPrompt,
      level,
      suggestedModel,
      reasoningDepth: def.reasoningDepth,
      maxTokens: def.maxTokens,
      temperature: def.temperature,
      selectionReason,
    };
  }

  /**
   * Get a template registration helper for prompt-engine integration.
   * Returns an array of templates for each expertise level.
   */
  getTemplates(): PromptTemplate[] {
    return Object.values(LEVEL_DEFINITIONS).map(def => ({
      name: `expert-mode:${def.name}`,
      description: def.description,
      version: '1.0.0',
      template: def.systemPrompt,
      variables: ['TASK_INPUT', 'TASK_TYPE'],
      category: 'expert-mode',
      metadata: {
        level: def.name,
        modelTier: def.modelTier,
        reasoningDepth: def.reasoningDepth,
        costMultiplier: def.costMultiplier,
      },
    }));
  }

  /**
   * Get escalation history
   */
  getHistory(): Array<{ level: ExpertiseLevel; reason: string; timestamp: string }> {
    return [...this.levelHistory];
  }

  /**
   * Get available level details
   */
  getLevelDetails(): LevelDefinition[] {
    return Object.values(LEVEL_DEFINITIONS);
  }

  /**
   * Get current config
   */
  getConfig(): ExpertModeConfig {
    return { ...this.config };
  }

  /**
   * Update config at runtime
   */
  updateConfig(update: Partial<ExpertModeConfig>): void {
    this.config = { ...this.config, ...update };
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createExpertMode(config?: Partial<ExpertModeConfig>): ExpertMode {
  return new ExpertMode(config);
}
