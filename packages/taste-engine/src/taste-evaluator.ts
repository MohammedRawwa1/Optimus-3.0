/**
 * Taste Evaluator — Adapted from taste-skill-main quality system
 *
 * Evaluates AI output quality against configurable taste criteria.
 * Supports visual, functional, UX, code quality, and design evaluation.
 * Includes research-backed calibration for reducing model "laziness."
 */

import { EventBus, globalEventBus, TasteCriteria, TasteEvaluation, TasteProfile } from '@optimus/core';

export interface TasteEvaluationResult {
  evaluation: TasteEvaluation;
  strengths: string[];
  improvements: string[];
  meetsThreshold: boolean;
}

export class TasteEvaluator {
  private profiles: Map<string, TasteProfile> = new Map();
  private evaluationHistory: TasteEvaluation[] = [];
  private calibrationData: Map<string, number[]> = new Map(); // criteria -> score history

  constructor() {
    this.registerDefaultProfiles();
  }

  /**
   * Register default taste profiles
   */
  private registerDefaultProfiles(): void {
    this.registerProfile({
      id: 'default-code-quality',
      name: 'Code Quality',
      description: 'Evaluates code quality, maintainability, and best practices',
      criteria: [
        { id: 'readability', name: 'Readability', description: 'Code is clear, well-named, and easy to understand', weight: 0.2, category: 'code-quality' },
        { id: 'maintainability', name: 'Maintainability', description: 'Code is modular, DRY, and follows SOLID principles', weight: 0.2, category: 'code-quality' },
        { id: 'correctness', name: 'Correctness', description: 'Code handles edge cases and produces correct results', weight: 0.3, category: 'code-quality' },
        { id: 'performance', name: 'Performance', description: 'Code is efficient and considers time/space complexity', weight: 0.15, category: 'code-quality' },
        { id: 'security', name: 'Security', description: 'Code follows security best practices and avoids vulnerabilities', weight: 0.15, category: 'code-quality' },
      ],
      version: '1.0',
      createdAt: new Date().toISOString(),
    });

    this.registerProfile({
      id: 'default-ui-design',
      name: 'UI Design',
      description: 'Evaluates user interface design quality',
      criteria: [
        { id: 'visual-hierarchy', name: 'Visual Hierarchy', description: 'Clear visual hierarchy guides the user\'s attention', weight: 0.2, category: 'visual' },
        { id: 'consistency', name: 'Consistency', description: 'Consistent use of colors, typography, and spacing', weight: 0.2, category: 'design' },
        { id: 'responsive', name: 'Responsiveness', description: 'Design works well across different screen sizes', weight: 0.2, category: 'functional' },
        { id: 'accessibility', name: 'Accessibility', description: 'Design is accessible to users with disabilities', weight: 0.2, category: 'ux' },
        { id: 'aesthetics', name: 'Aesthetics', description: 'Visually appealing with good use of color and space', weight: 0.2, category: 'visual' },
      ],
      version: '1.0',
      createdAt: new Date().toISOString(),
    });

    this.registerProfile({
      id: 'default-output-quality',
      name: 'Output Quality',
      description: 'Evaluates general AI output quality and helpfulness',
      criteria: [
        { id: 'accuracy', name: 'Accuracy', description: 'Information is factually correct and well-researched', weight: 0.3, category: 'code-quality' },
        { id: 'completeness', name: 'Completeness', description: 'Response fully addresses the user\'s request', weight: 0.2, category: 'functional' },
        { id: 'clarity', name: 'Clarity', description: 'Response is clear, well-structured, and easy to follow', weight: 0.2, category: 'ux' },
        { id: 'actionability', name: 'Actionability', description: 'Response provides actionable insights and next steps', weight: 0.15, category: 'functional' },
        { id: 'concision', name: 'Concision', description: 'Response is appropriately detailed without being verbose', weight: 0.15, category: 'ux' },
      ],
      version: '1.0',
      createdAt: new Date().toISOString(),
    });
  }

  /**
   * Register a taste profile
   */
  registerProfile(profile: TasteProfile): void {
    this.profiles.set(profile.id, profile);
  }

  /**
   * Get a profile by ID
   */
  getProfile(profileId: string): TasteProfile | undefined {
    return this.profiles.get(profileId);
  }

  /**
   * Create a custom profile
   */
  createProfile(id: string, name: string, description: string, criteria: TasteCriteria[]): TasteProfile {
    const profile: TasteProfile = {
      id,
      name,
      description,
      criteria,
      version: '1.0',
      createdAt: new Date().toISOString(),
    };
    this.registerProfile(profile);
    return profile;
  }

  /**
   * Evaluate a target against a taste profile
   */
  evaluate(
    targetId: string,
    profileId: string,
    scores: Record<string, number>,
    feedback: string[],
    evaluator?: string
  ): TasteEvaluationResult {
    const profile = this.profiles.get(profileId);
    if (!profile) {
      throw new Error(`Taste profile not found: ${profileId}`);
    }

    // Validate and normalize scores
    const normalizedScores: Record<string, number> = {};
    for (const criterion of profile.criteria) {
      const score = scores[criterion.id];
      normalizedScores[criterion.id] = score !== undefined
        ? Math.max(0, Math.min(100, score))
        : 50; // Default to neutral
    }

    // Calculate weighted overall score
    let overallScore = 0;
    const strengths: string[] = [];
    const improvements: string[] = [];

    for (const criterion of profile.criteria) {
      const score = normalizedScores[criterion.id];
      overallScore += score * criterion.weight;

      if (score >= 70) {
        strengths.push(`${criterion.name}: ${score}/100 — ${criterion.description}`);
      } else if (score < 50) {
        improvements.push(`${criterion.name}: ${score}/100 — needs improvement in ${criterion.description}`);
      }

      // Track calibration data
      this.recordCalibration(criterion.id, score);
    }

    const evaluation: TasteEvaluation = {
      id: `eval-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      targetId,
      criteria: normalizedScores,
      overallScore: Math.round(overallScore * 100) / 100,
      feedback,
      evaluatedAt: new Date().toISOString(),
      evaluator: evaluator || 'taste-evaluator',
    };

    this.evaluationHistory.push(evaluation);

    globalEventBus.emit(
      EventBus.createEvent('taste:evaluated', 'taste-evaluator', {
        targetId,
        profileId,
        overallScore: evaluation.overallScore,
        criteriaCount: Object.keys(normalizedScores).length,
      })
    );

    return {
      evaluation,
      strengths,
      improvements,
      meetsThreshold: evaluation.overallScore >= 60,
    };
  }

  /**
   * Record calibration data for a criterion
   */
  private recordCalibration(criterionId: string, score: number): void {
    if (!this.calibrationData.has(criterionId)) {
      this.calibrationData.set(criterionId, []);
    }
    this.calibrationData.get(criterionId)!.push(score);
  }

  /**
   * Get calibration stats for all criteria
   */
  getCalibration(): Record<string, { mean: number; stddev: number; min: number; max: number; count: number }> {
    const result: Record<string, Record<string, number>> = {};

    for (const [criterionId, scores] of this.calibrationData) {
      const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
      const variance = scores.reduce((a, b) => a + (b - mean) ** 2, 0) / scores.length;
      result[criterionId] = {
        mean: Math.round(mean * 100) / 100,
        stddev: Math.round(Math.sqrt(variance) * 100) / 100,
        min: Math.min(...scores),
        max: Math.max(...scores),
        count: scores.length,
      };
    }

    return result as any;
  }

  /**
   * Compare two evaluations to detect score drift
   */
  compareEvaluations(eval1Id: string, eval2Id: string): {
    deltas: Record<string, number>;
    overallDelta: number;
    significantChanges: string[];
  } {
    const eval1 = this.evaluationHistory.find(e => e.id === eval1Id);
    const eval2 = this.evaluationHistory.find(e => e.id === eval2Id);

    if (!eval1 || !eval2) {
      throw new Error('Evaluation not found');
    }

    const deltas: Record<string, number> = {};
    const significantChanges: string[] = [];

    for (const [criterion, score1] of Object.entries(eval1.criteria)) {
      const score2 = eval2.criteria[criterion] || 0;
      const delta = score2 - score1;
      deltas[criterion] = delta;
      if (Math.abs(delta) >= 15) {
        significantChanges.push(`${criterion}: ${delta > 0 ? '+' : ''}${delta} points`);
      }
    }

    return {
      deltas,
      overallDelta: eval2.overallScore - eval1.overallScore,
      significantChanges,
    };
  }

  /**
   * Get evaluation history for a target
   */
  getHistory(targetId: string): TasteEvaluation[] {
    return this.evaluationHistory.filter(e => e.targetId === targetId);
  }

  /**
   * Get all available profiles
   */
  listProfiles(): TasteProfile[] {
    return Array.from(this.profiles.values());
  }

  /**
   * Get evaluator statistics
   */
  getStats(): { totalEvaluations: number; totalProfiles: number; calibratedCriteria: number } {
    return {
      totalEvaluations: this.evaluationHistory.length,
      totalProfiles: this.profiles.size,
      calibratedCriteria: this.calibrationData.size,
    };
  }
}

export function createTasteEvaluator(): TasteEvaluator {
  return new TasteEvaluator();
}
