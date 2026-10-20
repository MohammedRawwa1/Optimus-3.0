/**
 * SkillRecommender — Goal → Skills Mapping Engine (Phase 5)
 *
 * Recommends which registered skills to apply to a given user goal by:
 * 1. Decomposing the goal into sub-tasks (via TaskDecomposer or keyword analysis)
 * 2. Matching each sub-task against skill tags, names, and descriptions
 * 3. Scoring and ranking skills by multi-signal relevance
 * 4. Returning a ranked list with reasoning for each recommendation
 *
 * This bridges the gap between the MetaPlanner's task decomposition and the
 * SkillRegistry's skill inventory — ensuring the right skills are applied
 * to the right goals automatically.
 */

import {
  EventBus,
  globalEventBus,
} from '@optimus/core';
import type { SkillRegistry, SkillMetadata } from '@optimus/skills-engine';
import type { TaskDecomposer, DecomposedTask } from './task-decomposer.js';

// =============================================================================
// Types
// =============================================================================

export interface SkillRecommendation {
  /** Name of the recommended skill */
  skillName: string;
  /** Skill metadata (from registry) */
  skill: SkillMetadata;
  /** Relevance score 0–1 (1 = perfectly relevant) */
  score: number;
  /** Which sub-tasks this skill maps to */
  matchedTasks: string[];
  /** Matching signals that contributed to the score */
  matchSignals: {
    type: 'tag' | 'name' | 'description' | 'task-type';
    term: string;
    weight: number;
  }[];
  /** Brief explanation of why this skill was recommended */
  reasoning: string;
}

export interface SkillRecommendationResult {
  /** The original goal */
  goal: string;
  /** Ranked list of skill recommendations (highest score first) */
  recommendations: SkillRecommendation[];
  /** Sub-tasks derived from the goal */
  decomposedTasks: { id: string; type: string; title: string }[];
  /** Number of skills considered */
  totalSkillsConsidered: number;
  /** Number of skills recommended (score > 0) */
  totalRecommended: number;
  /** Processing time in ms */
  processingTimeMs: number;
  /** Whether LLM decomposition was used */
  usedLLMDecomposition: boolean;
}

export interface SkillRecommenderConfig {
  /** Minimum score (0–1) for a skill to be included in recommendations */
  minScore: number;
  /** Maximum number of recommendations to return */
  maxRecommendations: number;
  /** Weight for tag-based matching */
  tagMatchWeight: number;
  /** Weight for name-based matching */
  nameMatchWeight: number;
  /** Weight for description keyword matching */
  descriptionMatchWeight: number;
  /** Weight for task-type mapping */
  taskTypeMatchWeight: number;
  /** Whether to use LLM-based decomposition (requires TaskDecomposer) */
  useLLMDecomposition: boolean;
  /** Emit progress events */
  emitEvents: boolean;
}

// =============================================================================
// Task Type → Skill Mapping
// =============================================================================

/**
 * Maps standard task types (from TaskDecomposer) to relevant skill tags.
 * This provides a fast-path for matching without full text analysis.
 */
const TASK_TYPE_SKILL_MAP: Record<string, string[]> = {
  research: ['web-search', 'crawler', 'data-analysis', 'research'],
  analysis: ['data-analysis', 'analysis', 'summarization', 'problem-solving'],
  code: ['code-generation', 'engineering', 'development', 'best-practices', 'cli-generation'],
  review: ['code-review', 'quality', 'testing', 'analysis'],
  write: ['summarization', 'communication', 'natural-language', 'presentation', 'reporting'],
  data: ['data-analysis', 'data-formatting', 'visualization', 'extraction'],
  test: ['testing', 'automation', 'quality', 'cli-generation'],
};

// =============================================================================
// Default Config
// =============================================================================

const DEFAULT_CONFIG: SkillRecommenderConfig = {
  minScore: 0.1,
  maxRecommendations: 8,
  tagMatchWeight: 0.5,
  nameMatchWeight: 0.3,
  descriptionMatchWeight: 0.15,
  taskTypeMatchWeight: 0.05,
  useLLMDecomposition: false,
  emitEvents: true,
};

// =============================================================================
// Skill Recommender
// =============================================================================

export class SkillRecommender {
  private config: SkillRecommenderConfig;
  private skillRegistry: SkillRegistry;
  private taskDecomposer?: TaskDecomposer;

  constructor(
    skillRegistry: SkillRegistry,
    config?: Partial<SkillRecommenderConfig>,
    taskDecomposer?: TaskDecomposer
  ) {
    this.skillRegistry = skillRegistry;
    this.taskDecomposer = taskDecomposer;
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Recommend skills for a given goal.
   *
   * 1. Decompose the goal into sub-tasks
   * 2. For each sub-task, find matching skills via tags/name/description/task-type
   * 3. Score and rank all skills
   * 4. Return top recommendations with reasoning
   */
  async recommend(goal: string, context?: Record<string, unknown>): Promise<SkillRecommendationResult> {
    const startTime = Date.now();

    await this.emitEvent('recommender:started', { goal, contextKeys: context ? Object.keys(context) : [] });

    // Step 1: Decompose the goal into sub-tasks
    const decomposedTasks = await this.decomposeGoal(goal, context);
    const usedLLM = decomposedTasks.length > 0 && this.config.useLLMDecomposition && !!this.taskDecomposer;

    if (decomposedTasks.length === 0) {
      // Fallback: create a single generic task from the goal
      decomposedTasks.push({
        id: 'generic-1',
        type: this.inferTaskType(goal),
        title: goal.slice(0, 80),
        description: goal,
        priority: 'normal' as any,
        dependsOn: [],
        requiredCapabilities: [],
        estimatedTokens: 1000,
        retryCount: 0,
        metadata: {},
      });
    }

    await this.emitEvent('recommender:decomposed', {
      taskCount: decomposedTasks.length,
      usedLLM,
      tasks: decomposedTasks.map(t => ({ id: t.id, type: t.type, title: t.title })),
    });

    // Step 2: Get all registered skills
    const allSkills = this.skillRegistry.listSkills();
    const totalSkillsConsidered = allSkills.length;

    // Step 3: Score each skill against the decomposed tasks
    const scoredSkills = allSkills.map(skill => this.scoreSkill(skill, decomposedTasks));

    // Step 4: Filter, sort, and format recommendations
    const recommendations: SkillRecommendation[] = scoredSkills
      .filter(s => s.score >= this.config.minScore)
      .sort((a, b) => b.score - a.score)
      .slice(0, this.config.maxRecommendations)
      .map(s => this.toRecommendation(s.skill, s));

    const processingTimeMs = Date.now() - startTime;

    await this.emitEvent('recommender:completed', {
      goal,
      totalSkillsConsidered,
      totalRecommended: recommendations.length,
      topRecommendation: recommendations[0]?.skillName,
      topScore: recommendations[0]?.score,
      processingTimeMs,
    });

    return {
      goal,
      recommendations,
      decomposedTasks: decomposedTasks.map(t => ({ id: t.id, type: t.type, title: t.title })),
      totalSkillsConsidered,
      totalRecommended: recommendations.length,
      processingTimeMs,
      usedLLMDecomposition: usedLLM,
    };
  }

  /**
   * Quick synchronous recommend without LLM decomposition.
   * Uses keyword analysis on the goal string instead.
   * Good for fast, low-latency suggestions.
   */
  recommendSync(goal: string): SkillRecommendationResult {
    const startTime = Date.now();

    // Lightweight keyword-based decomposition
    const taskType = this.inferTaskType(goal);
    const keywords = this.extractKeywords(goal);
    const decomposedTasks = [{
      id: 'task-1',
      type: taskType,
      title: goal.slice(0, 80),
      description: goal,
      priority: 'normal' as any,
      dependsOn: [],
      requiredCapabilities: [],
      estimatedTokens: 1000,
      retryCount: 0,
      metadata: {},
    }];

    const allSkills = this.skillRegistry.listSkills();
    const totalSkillsConsidered = allSkills.length;

    const scoredSkills = allSkills.map(skill => this.scoreSkillFast(skill, taskType, keywords));
    const recommendations = scoredSkills
      .filter(s => s.score >= this.config.minScore)
      .sort((a, b) => b.score - a.score)
      .slice(0, this.config.maxRecommendations)
      .map(s => this.toRecommendation(s.skill, s));

    return {
      goal,
      recommendations,
      decomposedTasks: [{ id: 'task-1', type: taskType, title: goal.slice(0, 80) }],
      totalSkillsConsidered,
      totalRecommended: recommendations.length,
      processingTimeMs: Date.now() - startTime,
      usedLLMDecomposition: false,
    };
  }

  /**
   * Update configuration at runtime
   */
  updateConfig(update: Partial<SkillRecommenderConfig>): void {
    this.config = { ...this.config, ...update };
  }

  /**
   * Get current configuration
   */
  getConfig(): SkillRecommenderConfig {
    return { ...this.config };
  }

  // =========================================================================
  // Private: Scoring
  // =========================================================================

  /**
   * Full scoring with decomposed tasks (parallel-capable for future batch scoring).
   * Returns an intermediate scored result with all match signals.
   */
  private scoreSkill(
    skill: SkillMetadata,
    tasks: DecomposedTask[]
  ): { skill: SkillMetadata; score: number; matchedTasks: string[]; matchSignals: SkillRecommendation['matchSignals'] } {
    let totalScore = 0;
    const matchedTasks: Set<string> = new Set();
    const allSignals: SkillRecommendation['matchSignals'] = [];
    const weightSum = this.config.tagMatchWeight + this.config.nameMatchWeight
      + this.config.descriptionMatchWeight + this.config.taskTypeMatchWeight;

    // Normalize weights so they sum to 1
    const norm = (w: number) => w / weightSum;

    for (const task of tasks) {
      // Signal 1: Tag matching (highest weight)
      const tagSignal = this.computeTagMatch(skill, task);
      if (tagSignal.score > 0) {
        totalScore += tagSignal.score * norm(this.config.tagMatchWeight);
        allSignals.push(...tagSignal.signals);
        matchedTasks.add(task.id);
      }

      // Signal 2: Name matching
      const nameSignal = this.computeNameMatch(skill, task);
      if (nameSignal.score > 0) {
        totalScore += nameSignal.score * norm(this.config.nameMatchWeight);
        allSignals.push(...nameSignal.signals);
        matchedTasks.add(task.id);
      }

      // Signal 3: Description keyword matching
      const descSignal = this.computeDescriptionMatch(skill, task);
      if (descSignal.score > 0) {
        totalScore += descSignal.score * norm(this.config.descriptionMatchWeight);
        allSignals.push(...descSignal.signals);
        matchedTasks.add(task.id);
      }

      // Signal 4: Task type mapping
      const typeSignal = this.computeTaskTypeMatch(skill, task);
      if (typeSignal.score > 0) {
        totalScore += typeSignal.score * norm(this.config.taskTypeMatchWeight);
        allSignals.push(...typeSignal.signals);
        matchedTasks.add(task.id);
      }
    }

    // Normalize score to 0–1 (average across tasks, capped at 1)
    const normalizedScore = Math.min(1, totalScore / Math.max(1, tasks.length));

    return {
      skill,
      score: normalizedScore,
      matchedTasks: Array.from(matchedTasks),
      matchSignals: allSignals.slice(0, 20), // Cap signals to avoid noise
    };
  }

  /**
   * Fast scoring using only task type and keywords (no decomposed tasks).
   */
  private scoreSkillFast(
    skill: SkillMetadata,
    taskType: string,
    keywords: string[]
  ): { skill: SkillMetadata; score: number; matchedTasks: string[]; matchSignals: SkillRecommendation['matchSignals'] } {
    const allSignals: SkillRecommendation['matchSignals'] = [];
    let totalScore = 0;
    const weightSum = this.config.tagMatchWeight + this.config.nameMatchWeight
      + this.config.descriptionMatchWeight + this.config.taskTypeMatchWeight;
    const norm = (w: number) => w / weightSum;

    // Task type mapping
    const relevantTags = TASK_TYPE_SKILL_MAP[taskType] || [];
    const typeTags = skill.tags.filter(t => relevantTags.some(rt => t.includes(rt)));
    if (typeTags.length > 0) {
      totalScore += Math.min(1, typeTags.length * 0.33) * norm(this.config.taskTypeMatchWeight);
      allSignals.push(...typeTags.slice(0, 3).map(t => ({ type: 'task-type' as const, term: t, weight: 0.33 })));
    }

    // Keyword matching against name and description
    const lowerName = skill.name.toLowerCase();
    const lowerDesc = skill.description.toLowerCase();
    for (const keyword of keywords) {
      const kl = keyword.toLowerCase();
      if (lowerName.includes(kl)) {
        totalScore += 0.5 * norm(this.config.nameMatchWeight);
        allSignals.push({ type: 'name' as const, term: kl, weight: 0.5 });
      }
      if (lowerDesc.includes(kl)) {
        totalScore += 0.25 * norm(this.config.descriptionMatchWeight);
        allSignals.push({ type: 'description' as const, term: kl, weight: 0.25 });
      }
    }

    // Tag matching against keywords
    const tagMatches = skill.tags.filter(t => keywords.some(k => t.includes(k.toLowerCase())));
    if (tagMatches.length > 0) {
      totalScore += Math.min(1, tagMatches.length * 0.33) * norm(this.config.tagMatchWeight);
      allSignals.push(...tagMatches.slice(0, 3).map(t => ({ type: 'tag' as const, term: t, weight: 0.33 })));
    }

    // Name prefix/suffix exact match
    const goalWords = keywords.join(' ').toLowerCase();
    if (goalWords.includes(skill.name.toLowerCase())) {
      totalScore += 1.0 * norm(this.config.nameMatchWeight);
      allSignals.push({ type: 'name' as const, term: skill.name, weight: 1.0 });
    }

    return {
      skill,
      score: Math.min(1, totalScore),
      matchedTasks: ['task-1'],
      matchSignals: allSignals.slice(0, 10),
    };
  }

  // =========================================================================
  // Private: Match Signal Computation
  // =========================================================================

  private computeTagMatch(
    skill: SkillMetadata,
    task: DecomposedTask
  ): { score: number; signals: SkillRecommendation['matchSignals'] } {
    const relevantTags = TASK_TYPE_SKILL_MAP[task.type] || [];
    const signals: SkillRecommendation['matchSignals'] = [];

    // Check if any skill tag matches a relevant tag for this task type
    const matchingTags = skill.tags.filter(t =>
      relevantTags.some(rt => t.includes(rt))
    );

    // Also check against task title and description keywords
    const taskWords = this.extractKeywords(`${task.title} ${task.description}`);
    const keywordTagMatches = skill.tags.filter(t =>
      taskWords.some(w => t.includes(w.toLowerCase()))
    );

    const totalMatches = new Set([...matchingTags, ...keywordTagMatches]);
    if (totalMatches.size === 0) return { score: 0, signals };

    // Score: 0.33 per matching tag, max 1.0
    const score = Math.min(1, totalMatches.size * 0.33);
    const tagArr = Array.from(totalMatches).slice(0, 3);
    for (const tag of tagArr) {
      signals.push({ type: 'tag', term: tag, weight: tagArr.length > 1 ? 0.33 : 1.0 });
    }

    return { score, signals };
  }

  private computeNameMatch(
    skill: SkillMetadata,
    task: DecomposedTask
  ): { score: number; signals: SkillRecommendation['matchSignals'] } {
    const signals: SkillRecommendation['matchSignals'] = [];
    const lowerName = skill.name.toLowerCase();
    const taskText = `${task.title} ${task.description}`.toLowerCase();

    // Exact substring match in task text
    if (taskText.includes(lowerName)) {
      signals.push({ type: 'name', term: skill.name, weight: 1.0 });
      return { score: 1.0, signals };
    }

    // Word-level matching: check if individual words of the skill name appear in task text
    const nameWords = lowerName.split(/[-\s]+/).filter(w => w.length > 2);
    if (nameWords.length === 0) return { score: 0, signals };

    const matchCount = nameWords.filter(w => taskText.includes(w)).length;
    const score = matchCount / nameWords.length;
    if (score > 0) {
      signals.push({ type: 'name', term: nameWords.filter(w => taskText.includes(w)).join(', '), weight: score });
    }

    return { score, signals };
  }

  private computeDescriptionMatch(
    skill: SkillMetadata,
    task: DecomposedTask
  ): { score: number; signals: SkillRecommendation['matchSignals'] } {
    const signals: SkillRecommendation['matchSignals'] = [];
    const lowerDesc = skill.description.toLowerCase();
    const keywords = this.extractKeywords(`${task.title} ${task.description}`);

    let matchCount = 0;
    for (const keyword of keywords) {
      if (lowerDesc.includes(keyword.toLowerCase())) {
        matchCount++;
      }
    }

    if (matchCount === 0) return { score: 0, signals };

    // Score: proportional to keyword matches, capped at 1
    const score = Math.min(1, matchCount * 0.25);
    signals.push({ type: 'description', term: 'keyword-match', weight: score });

    return { score, signals };
  }

  private computeTaskTypeMatch(
    skill: SkillMetadata,
    task: DecomposedTask
  ): { score: number; signals: SkillRecommendation['matchSignals'] } {
    const signals: SkillRecommendation['matchSignals'] = [];
    const relevantTags = TASK_TYPE_SKILL_MAP[task.type] || [];

    if (relevantTags.length === 0) return { score: 0, signals };

    const matchingTags = skill.tags.filter(t =>
      relevantTags.some(rt => t.includes(rt))
    );

    if (matchingTags.length === 0) return { score: 0, signals };

    const score = Math.min(1, matchingTags.length * 0.33);
    signals.push({ type: 'task-type', term: task.type, weight: score });

    return { score, signals };
  }

  // =========================================================================
  // Private: Formatting
  // =========================================================================

  private toRecommendation(
    skill: SkillMetadata,
    scored: Awaited<ReturnType<typeof this.scoreSkill>>
  ): SkillRecommendation {
    const topSignals = scored.matchSignals
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 3);

    // Build human-readable reasoning
    const signalDescriptions: string[] = [];
    const signalTypes = new Set(topSignals.map(s => s.type));
    if (signalTypes.has('tag')) {
      const tagTerms = topSignals.filter(s => s.type === 'tag').map(s => s.term);
      signalDescriptions.push(`matched tags: ${tagTerms.join(', ')}`);
    }
    if (signalTypes.has('name')) {
      const nameTerm = topSignals.find(s => s.type === 'name')?.term;
      if (nameTerm) signalDescriptions.push(`name "${nameTerm}" appears in task`);
    }
    if (signalTypes.has('description')) {
      signalDescriptions.push('description keywords match task context');
    }
    if (signalTypes.has('task-type')) {
      const typeTerm = topSignals.find(s => s.type === 'task-type')?.term;
      if (typeTerm) signalDescriptions.push(`optimized for "${typeTerm}" tasks`);
    }

    const reasoning = signalDescriptions.length > 0
      ? `Relevant (score: ${scored.score.toFixed(2)}) — ${signalDescriptions.join('; ')}.`
      : `Potentially relevant (score: ${scored.score.toFixed(2)}).`;

    return {
      skillName: skill.name,
      skill,
      score: scored.score,
      matchedTasks: scored.matchedTasks,
      matchSignals: topSignals,
      reasoning,
    };
  }

  // =========================================================================
  // Private: Decomposition
  // =========================================================================

  /**
   * Decompose a goal into sub-tasks, using LLM if configured and available.
   */
  private async decomposeGoal(
    goal: string,
    context?: Record<string, unknown>
  ): Promise<DecomposedTask[]> {
    if (this.config.useLLMDecomposition && this.taskDecomposer) {
      try {
        const result = await this.taskDecomposer.decompose(goal, context);
        return result.tasks;
      } catch {
        // Fall through to keyword-based decomposition
      }
    }

    // Keyword-based fallback: create a single task from inferred type
    const taskType = this.inferTaskType(goal);
    return [{
      id: `task-${Date.now()}`,
      type: taskType,
      title: goal.slice(0, 80),
      description: goal,
      priority: 'normal' as any,
      dependsOn: [],
      requiredCapabilities: [],
      estimatedTokens: 1000,
      retryCount: 0,
      metadata: {},
    }];
  }

  /**
   * Infer the task type from a goal string using keyword heuristics.
   */
  private inferTaskType(goal: string): string {
    const lower = goal.toLowerCase();

    // Code generation / engineering tasks
    // Use word-boundary checks for short keywords to avoid false positives
    // (e.g., 'cli' in 'climate', 'api' in 'happiness')
    if (lower.includes('code') || lower.includes('implement') || lower.includes('build')
      || lower.includes('develop') || lower.includes('script') || lower.includes('function')
      || /\b(?:api|cli|app)\b/.test(lower)
      || lower.includes('endpoint') || lower.includes('frontend') || lower.includes('backend')
      || lower.includes('database') || lower.includes('migration')) {
      return 'code';
    }

    // Research / information gathering tasks
    if (lower.includes('research') || lower.includes('find') || lower.includes('search')
      || lower.includes('what is') || lower.includes('how does') || lower.includes('explain')
      || lower.includes('information') || lower.includes('learn') || lower.includes('trend')
      || lower.includes('compare') || lower.includes('list')) {
      return 'research';
    }

    // Data tasks
    if (lower.includes('data') || lower.includes('analyze') || lower.includes('statistic')
      || lower.includes('chart') || lower.includes('graph') || lower.includes('dataset')
      || lower.includes('csv') || lower.includes('json') || lower.includes('transform')
      || lower.includes('extract') || lower.includes('parse')) {
      return 'data';
    }

    // Review tasks
    if (lower.includes('review') || lower.includes('audit') || lower.includes('check')
      || lower.includes('validate') || lower.includes('verify') || lower.includes('inspect')
      || lower.includes('quality')) {
      return 'review';
    }

    // Test tasks
    if (lower.includes('test') || lower.includes('coverage') || lower.includes('assert')
      || lower.includes('spec') || lower.includes('suite')) {
      return 'test';
    }

    // Write / document tasks
    if (lower.includes('write') || lower.includes('document') || lower.includes('report')
      || lower.includes('summarize') || lower.includes('explain') || lower.includes('describe')
      || lower.includes('draft') || lower.includes('compose') || lower.includes('readme')
      || lower.includes('memo') || lower.includes('email')) {
      return 'write';
    }

    // Analysis tasks (catch-all for analysis-type goals)
    if (lower.includes('analyze') || lower.includes('evaluate') || lower.includes('assess')
      || lower.includes('diagnose') || lower.includes('optimize') || lower.includes('improve')
      || lower.includes('strategy') || lower.includes('plan')) {
      return 'analysis';
    }

    return 'analysis'; // Default
  }

  // =========================================================================
  // Private: Helpers
  // =========================================================================

  /**
   * Extract meaningful keywords from a text string.
   * Filters out common stop words and short words.
   */
  private extractKeywords(text: string): string[] {
    const stopWords = new Set([
      'the', 'a', 'an', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'and',
      'or', 'but', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have',
      'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could', 'should',
      'may', 'might', 'can', 'shall', 'this', 'that', 'these', 'those', 'it',
      'its', 'my', 'your', 'our', 'their', 'his', 'her', 'by', 'from', 'as',
      'into', 'through', 'during', 'before', 'after', 'above', 'below', 'between',
      'out', 'off', 'over', 'under', 'again', 'further', 'then', 'once', 'here',
      'there', 'when', 'where', 'why', 'how', 'all', 'each', 'every', 'both',
      'few', 'more', 'most', 'some', 'any', 'no', 'not', 'only', 'own', 'same',
      'so', 'than', 'too', 'very', 'just', 'because', 'about', 'which', 'who',
      'whom', 'what', 'i', 'me', 'we', 'us', 'please', 'need', 'want', 'make',
      'get', 'use', 'like', 'also', 'well', 'much', 'many',
    ]);

    return text
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ') // Keep letters, numbers, spaces, hyphens
      .split(/\s+/)
      .filter(w => w.length > 2 && !stopWords.has(w))
      .filter((w, i, arr) => arr.indexOf(w) === i) // Deduplicate
      .slice(0, 15); // Limit to 15 keywords
  }

  private async emitEvent(type: string, data: Record<string, unknown>): Promise<void> {
    if (!this.config.emitEvents) return;
    try {
      await globalEventBus.emit(
        EventBus.createEvent(type as any, 'skill-recommender', data)
      );
    } catch {
      // Best-effort
    }
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createSkillRecommender(
  skillRegistry: SkillRegistry,
  config?: Partial<SkillRecommenderConfig>,
  taskDecomposer?: TaskDecomposer
): SkillRecommender {
  return new SkillRecommender(skillRegistry, config, taskDecomposer);
}
