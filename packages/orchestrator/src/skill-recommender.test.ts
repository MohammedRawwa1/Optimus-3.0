/**
 * SkillRecommender Tests — Phase 5
 *
 * Tests cover:
 * - Basic recommendation flow (async + sync)
 * - Score computation for different matching signals
 * - Task type inference from goal strings
 * - Keyword extraction
 * - Configuration overrides
 * - Edge cases: empty registry, no matches, fails gracefully
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SkillRecommender, createSkillRecommender, type SkillRecommendation } from './skill-recommender.js';
import type { SkillRegistry, SkillMetadata } from '@optimus/skills-engine';

// =============================================================================
// Helpers
// =============================================================================

function createMockRegistry(skills: Map<string, SkillMetadata>): SkillRegistry {
  return {
    listSkills: () => Array.from(skills.values()),
    getSkill: (name: string) => {
      const skill = skills.get(name);
      return skill ? { name: skill.name, description: skill.description, version: skill.version, author: skill.author, dependencies: skill.dependencies, tags: skill.tags, content: '' } : undefined;
    },
    search: (query: string) => Array.from(skills.values()).filter(s => s.name.includes(query) || s.description.includes(query)),
    hasSkill: (name: string) => skills.has(name),
    register: vi.fn(),
    unregister: vi.fn(),
    clear: vi.fn(),
    loadFromDirectory: vi.fn(),
    getDependencies: () => [],
    get count() { return skills.size; },
  } as unknown as SkillRegistry;
}

function makeSkill(
  name: string,
  tags: string[],
  description?: string
): SkillMetadata {
  return {
    name,
    description: description || `The ${name} skill for automated assistance.`,
    version: '1.0.0',
    author: 'MIMO 3.0',
    dependencies: [],
    tags,
    loadedAt: new Date().toISOString(),
  };
}

// =============================================================================
// Test Suite
// =============================================================================

describe('SkillRecommender', () => {
  // Common skill registry for most tests
  const defaultSkills = new Map<string, SkillMetadata>([
    ['godmode', makeSkill('godmode', ['engineering', 'code-generation', 'debugging', 'testing', 'problem-solving'], 'Engineering pipeline for code, debugging, tests, and deployment')],
    ['ghost-browser', makeSkill('ghost-browser', ['browser', 'automation', 'web-scraping', 'screenshot', 'crawler'], 'Browser automation for web interaction and data extraction')],
    ['cli-hub', makeSkill('cli-hub', ['cli-generation', 'agent-native', 'harness', 'pipeline', 'automation'], 'Generate agent-native CLIs from any code repository')],
    ['humanizer', makeSkill('humanizer', ['humanizer', 'data-formatting', 'natural-language', 'reporting', 'summarization'], 'Convert raw data into human-readable formats')],
  ]);

  describe('recommend() - async flow', () => {
    it('should recommend skills for a code-related goal', async () => {
      const registry = createMockRegistry(defaultSkills);
      const recommender = createSkillRecommender(registry, { useLLMDecomposition: false });

      const result = await recommender.recommend('Implement a REST API with Express and TypeScript');

      expect(result.goal).toBe('Implement a REST API with Express and TypeScript');
      expect(result.recommendations.length).toBeGreaterThan(0);
      expect(result.totalSkillsConsidered).toBe(4);
      expect(result.processingTimeMs).toBeGreaterThanOrEqual(0);
      expect(result.usedLLMDecomposition).toBe(false);

      // godmode should rank highest for code goals
      const topSkill = result.recommendations[0].skillName;
      expect(topSkill).toBe('godmode');
    });

    it('should recommend skills for a research goal', async () => {
      const registry = createMockRegistry(defaultSkills);
      const recommender = createSkillRecommender(registry);

      const result = await recommender.recommend('Research the latest trends in AI agent architectures');

      expect(result.recommendations.length).toBeGreaterThan(0);
      // Browser skill should rank high for research (web scraping)
      const browserRec = result.recommendations.find(r => r.skillName === 'ghost-browser');
      expect(browserRec).toBeDefined();
      expect(browserRec!.score).toBeGreaterThan(0);
    });

    it('should recommend the humanizer skill for writing/reporting goals', async () => {
      const registry = createMockRegistry(defaultSkills);
      const recommender = createSkillRecommender(registry);

      const result = await recommender.recommend('Write a monthly report summarizing system metrics');

      const humanizerRec = result.recommendations.find(r => r.skillName === 'humanizer');
      expect(humanizerRec).toBeDefined();
      expect(humanizerRec!.score).toBeGreaterThan(0);
    });

    it('should include match signals and reasoning for each recommendation', async () => {
      const registry = createMockRegistry(defaultSkills);
      const recommender = createSkillRecommender(registry);

      const result = await recommender.recommend('Build a CLI tool for database migrations');

      const first = result.recommendations[0];
      expect(first.matchSignals.length).toBeGreaterThan(0);
      expect(first.reasoning).toBeTruthy();
      expect(first.matchedTasks.length).toBeGreaterThan(0);
      expect(first.skill).toBeDefined();
    });

    it('should return empty recommendations for empty registry', async () => {
      const registry = createMockRegistry(new Map());
      const recommender = createSkillRecommender(registry);

      const result = await recommender.recommend('Any goal');

      expect(result.recommendations).toEqual([]);
      expect(result.totalSkillsConsidered).toBe(0);
      expect(result.totalRecommended).toBe(0);
    });

    it('should respect maxRecommendations config', async () => {
      const registry = createMockRegistry(defaultSkills);
      const recommender = createSkillRecommender(registry, { maxRecommendations: 2 });

      const result = await recommender.recommend('Build something');

      expect(result.recommendations.length).toBeLessThanOrEqual(2);
    });

    it('should respect minScore config to filter low-scoring skills', async () => {
      const registry = createMockRegistry(defaultSkills);
      const recommender = createSkillRecommender(registry, { minScore: 0.5 });

      // Use a goal that strongly matches ghost-browser tags (browser, automation, web-scraping)
      const result = await recommender.recommend('Browser automation to scrape data from web pages');

      // ghost-browser should exceed threshold for scraping/automation goal
      const ghostRec = result.recommendations.find(r => r.skillName === 'ghost-browser');
      expect(ghostRec).toBeDefined();
      expect(ghostRec!.score).toBeGreaterThanOrEqual(0.5);
      
      // Low-scoring skills (e.g., humanizer for unrelated goal) should be filtered out
      const lowSkillCount = result.recommendations.filter(r => r.score < 0.5).length;
      expect(lowSkillCount).toBe(0);
    });
  });

  describe('recommendSync() - synchronous quick path', () => {
    it('should produce results without async decomposition', () => {
      const registry = createMockRegistry(defaultSkills);
      const recommender = createSkillRecommender(registry);

      const result = recommender.recommendSync('Debug a connection timeout in the database layer');

      expect(result.recommendations.length).toBeGreaterThan(0);
      expect(result.usedLLMDecomposition).toBe(false);
      expect(result.processingTimeMs).toBeGreaterThanOrEqual(0);
      expect(result.decomposedTasks.length).toBe(1);

      // godmode has 'debugging' tag
      const godmodeRec = result.recommendations.find(r => r.skillName === 'godmode');
      expect(godmodeRec).toBeDefined();
      expect(godmodeRec!.score).toBeGreaterThan(0);
    });

    it('should handle empty registry synchronously', () => {
      const registry = createMockRegistry(new Map());
      const recommender = createSkillRecommender(registry);

      const result = recommender.recommendSync('Any goal');

      expect(result.recommendations).toEqual([]);
      expect(result.totalSkillsConsidered).toBe(0);
    });
  });

  describe('task type inference', () => {
    it('should infer code type from implementation goals', async () => {
      const registry = createMockRegistry(defaultSkills);
      const recommender = createSkillRecommender(registry);

      // Access private via any cast for testing
      const infer = (recommender as any).inferTaskType.bind(recommender);

      expect(infer('Build a new API endpoint for user management')).toBe('code');
      expect(infer('Implement payment processing with Stripe')).toBe('code');
      expect(infer('Write a Python script to parse logs')).toBe('code');
    });

    it('should infer research type from research goals', () => {
      const registry = createMockRegistry(defaultSkills);
      const recommender = createSkillRecommender(registry);
      const infer = (recommender as any).inferTaskType.bind(recommender);

      // Avoid goals containing 'cli' (e.g. 'climate') or 'app' to avoid code-type false positives
      expect(infer('Research the latest trends in quantum computing').toLowerCase()).toBe('research');
      expect(infer('Find information about quantum computing startups')).toBe('research');
      expect(infer('Compare cloud providers for machine learning')).toBe('research');
    });

    it('should infer test type from testing goals', () => {
      const registry = createMockRegistry(defaultSkills);
      const recommender = createSkillRecommender(registry);
      const infer = (recommender as any).inferTaskType.bind(recommender);

      expect(infer('Write unit tests for the authentication module')).toBe('test');
      expect(infer('Increase test coverage for the payment system')).toBe('test');
    });

    it('should fall back to analysis for ambiguous goals', () => {
      const registry = createMockRegistry(defaultSkills);
      const recommender = createSkillRecommender(registry);
      const infer = (recommender as any).inferTaskType.bind(recommender);

      expect(infer('Help me with something')).toBe('analysis');
      expect(infer('Hello world')).toBe('analysis');
    });
  });

  describe('keyword extraction', () => {
    it('should extract meaningful keywords from a goal string', () => {
      const registry = createMockRegistry(defaultSkills);
      const recommender = createSkillRecommender(registry);
      const extract = (recommender as any).extractKeywords.bind(recommender);

      const keywords = extract('Build a REST API with Express and TypeScript for user management');

      expect(keywords).toContain('build');
      expect(keywords).toContain('rest');
      expect(keywords).toContain('api');
      expect(keywords).toContain('express');
      expect(keywords).toContain('typescript');
      expect(keywords).not.toContain('a');  // Stop word
      expect(keywords).not.toContain('and'); // Stop word
      expect(keywords).not.toContain('for'); // Stop word
      expect(keywords).not.toContain('with'); // Stop word
    });

    it('should deduplicate keywords', () => {
      const registry = createMockRegistry(defaultSkills);
      const recommender = createSkillRecommender(registry);
      const extract = (recommender as any).extractKeywords.bind(recommender);

      const keywords = extract('test test test the test is test');
      const testCount = keywords.filter(k => k === 'test').length;
      expect(testCount).toBeLessThanOrEqual(1);
    });

    it('should limit to 15 keywords', () => {
      const registry = createMockRegistry(defaultSkills);
      const recommender = createSkillRecommender(registry);
      const extract = (recommender as any).extractKeywords.bind(recommender);

      const longText = 'alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike november oscar papa quebec romeo sierra tango uniform victor whiskey xray yankee zulu';
      const keywords = extract(longText);
      expect(keywords.length).toBeLessThanOrEqual(15);
    });

    it('should filter short words (length <= 2)', () => {
      const registry = createMockRegistry(defaultSkills);
      const recommender = createSkillRecommender(registry);
      const extract = (recommender as any).extractKeywords.bind(recommender);

      const keywords = extract('I am to go by at an ox it up');
      const shortWords = keywords.filter(k => k.length <= 2);
      expect(shortWords).toEqual([]);
    });
  });

  describe('configuration', () => {
    it('should allow runtime configuration updates', () => {
      const registry = createMockRegistry(defaultSkills);
      const recommender = createSkillRecommender(registry);

      const defaultConfig = recommender.getConfig();
      expect(defaultConfig.maxRecommendations).toBe(8);
      expect(defaultConfig.minScore).toBe(0.1);
      expect(defaultConfig.useLLMDecomposition).toBe(false);

      recommender.updateConfig({ maxRecommendations: 3, minScore: 0.5, useLLMDecomposition: true });

      const updatedConfig = recommender.getConfig();
      expect(updatedConfig.maxRecommendations).toBe(3);
      expect(updatedConfig.minScore).toBe(0.5);
      expect(updatedConfig.useLLMDecomposition).toBe(true);
    });
  });

  describe('edge cases', () => {
    it('should handle very short goal strings', async () => {
      const registry = createMockRegistry(defaultSkills);
      const recommender = createSkillRecommender(registry);

      const result = await recommender.recommend('Hi');
      expect(result.recommendations).toBeDefined();
      expect(result.totalSkillsConsidered).toBe(4);
    });

    it('should handle special characters in goal', async () => {
      const registry = createMockRegistry(defaultSkills);
      const recommender = createSkillRecommender(registry);

      const result = await recommender.recommend('Build an API! @#$%^&*()_+-=[]{}|;:,.<>?');
      expect(result.recommendations).toBeDefined();
      expect(result.recommendations.length).toBeGreaterThan(0);
    });

    it('should handle goal with only stop words', async () => {
      const registry = createMockRegistry(defaultSkills);
      const recommender = createSkillRecommender(registry);

      const result = await recommender.recommend('the and of in to a');
      expect(result.recommendations).toBeDefined();
      // Should still work even with no meaningful keywords
      expect(result.decomposedTasks.length).toBe(1);
    });

    it('should return valid scores between 0 and 1', async () => {
      const manySkills = new Map(defaultSkills);
      // Add more skills to increase variety
      manySkills.set('test-skill-1', makeSkill('data-pipeline', ['data-analysis', 'extraction', 'etl', 'pipeline'], 'Build data pipelines for extraction and transformation'));
      manySkills.set('test-skill-2', makeSkill('security-scanner', ['security', 'audit', 'vulnerability', 'scanning'], 'Scan codebases for security vulnerabilities'));

      const registry = createMockRegistry(manySkills);
      const recommender = createSkillRecommender(registry);

      const result = await recommender.recommend('Build a data pipeline for customer analytics');
      for (const rec of result.recommendations) {
        expect(rec.score).toBeGreaterThanOrEqual(0);
        expect(rec.score).toBeLessThanOrEqual(1);
      }
    });
  });

  describe('factory', () => {
    it('should create a SkillRecommender via factory function', () => {
      const registry = createMockRegistry(defaultSkills);
      const recommender = createSkillRecommender(registry);
      expect(recommender).toBeInstanceOf(SkillRecommender);
    });

    it('should accept custom config in factory', () => {
      const registry = createMockRegistry(defaultSkills);
      const recommender = createSkillRecommender(registry, { maxRecommendations: 3, minScore: 0.3 });
      const config = recommender.getConfig();
      expect(config.maxRecommendations).toBe(3);
      expect(config.minScore).toBe(0.3);
    });
  });
});
