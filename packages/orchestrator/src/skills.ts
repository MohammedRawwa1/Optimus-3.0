/**
 * Skill Registry — reusable, self-improving agent skills.
 *
 * A skill captures *how* to accomplish a recurring kind of task: optional
 * guiding instructions plus the tools that usually help. Successful agent runs
 * can be distilled into new skills via `learnFromExperience`, ported from the
 * hermes self-improving skills loop and the deepseek-harness `skill` package.
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

// =============================================================================
// Types
// =============================================================================

export interface Skill {
  id: string;
  name: string;
  description: string;
  /** Guidance injected into a subagent/system prompt when the skill is used. */
  instructions: string;
  /** Tools this skill tends to rely on. */
  tools: string[];
  tags: string[];
  source: 'builtin' | 'learned';
  usageCount: number;
  successes: number;
  failures: number;
  createdAt: string;
  updatedAt: string;
}

export interface SkillExperience {
  task: string;
  outcome: 'success' | 'failure';
  summary?: string;
  toolsUsed?: string[];
  model?: string;
}

const DEFAULTS_STORE = path.join(os.homedir(), '.optimus', 'skills.json');

// =============================================================================
// Built-in skills
// =============================================================================

export const BUILTIN_SKILLS: Skill[] = [
  {
    id: 'skill-web-research',
    name: 'Web Research',
    description: 'Research a topic from the web and summarise it with citations.',
    instructions: 'Search the web, fetch the most authoritative pages, and summarise the findings with explicit URLs. Prefer primary sources.',
    tools: ['fetch_url', 'web_search'],
    tags: ['research', 'web'],
    source: 'builtin',
    usageCount: 0, successes: 0, failures: 0,
    createdAt: '2024-01-01T00:00:00.000Z', updatedAt: '2024-01-01T00:00:00.000Z',
  },
  {
    id: 'skill-code-change',
    name: 'Code Change',
    description: 'Make a focused change to the workspace and explain it.',
    instructions: 'Read the relevant files first, make the smallest change that satisfies the request, then report the files touched and the rationale.',
    tools: ['read_file', 'write_file', 'list_dir'],
    tags: ['code'],
    source: 'builtin',
    usageCount: 0, successes: 0, failures: 0,
    createdAt: '2024-01-01T00:00:00.000Z', updatedAt: '2024-01-01T00:00:00.000Z',
  },
  {
    id: 'skill-rag-answer',
    name: 'Grounded Answer',
    description: 'Answer a question strictly from the knowledge base.',
    instructions: 'Search the knowledge base, answer only from the retrieved passages, and cite each source. Say when the knowledge base lacks the answer.',
    tools: ['rag_search'],
    tags: ['rag', 'qa'],
    source: 'builtin',
    usageCount: 0, successes: 0, failures: 0,
    createdAt: '2024-01-01T00:00:00.000Z', updatedAt: '2024-01-01T00:00:00.000Z',
  },
];

// =============================================================================
// SkillRegistry
// =============================================================================

export interface SkillRegistryOptions {
  storePath?: string;
  includeBuiltins?: boolean;
  /** Max learned skills retained (oldest/lowest-value pruned). Default 200. */
  maxLearned?: number;
}

export class SkillRegistry {
  private skills = new Map<string, Skill>();
  private storePath: string;
  private maxLearned: number;

  constructor(options: SkillRegistryOptions = {}) {
    this.storePath = options.storePath ?? process.env.OPTIMUS_SKILLS ?? DEFAULTS_STORE;
    this.maxLearned = options.maxLearned ?? 200;
    if (options.includeBuiltins !== false) {
      for (const skill of BUILTIN_SKILLS) this.skills.set(skill.id, { ...skill });
    }
  }

  register(input: Omit<Skill, 'createdAt' | 'updatedAt' | 'usageCount' | 'successes' | 'failures'> & Partial<Pick<Skill, 'createdAt' | 'updatedAt' | 'usageCount' | 'successes' | 'failures'>>): Skill {
    const now = new Date().toISOString();
    const skill: Skill = {
      createdAt: now, updatedAt: now,
      usageCount: 0, successes: 0, failures: 0,
      ...input,
      tools: input.tools ?? [],
      tags: input.tags ?? [],
      id: input.id || `skill-${randomUUID()}`,
    };
    this.skills.set(skill.id, skill);
    void this.persist();
    return skill;
  }

  get(id: string): Skill | undefined {
    return this.skills.get(id);
  }

  list(): Skill[] {
    return Array.from(this.skills.values());
  }

  search(query: string): Skill[] {
    const q = query.toLowerCase();
    return this.list().filter((s) =>
      s.name.toLowerCase().includes(q) ||
      s.description.toLowerCase().includes(q) ||
      s.tags.some((t) => t.toLowerCase().includes(q)),
    );
  }

  remove(id: string): boolean {
    const removed = this.skills.delete(id);
    if (removed) void this.persist();
    return removed;
  }

  /** Record the outcome of using a skill, updating its success statistics. */
  recordUsage(id: string, success: boolean): Skill | undefined {
    const skill = this.skills.get(id);
    if (!skill) return undefined;
    skill.usageCount += 1;
    if (success) skill.successes += 1;
    else skill.failures += 1;
    skill.updatedAt = new Date().toISOString();
    void this.persist();
    return skill;
  }

  /**
   * Distil a completed run into a reusable skill. Only successful runs learn;
   * failures are ignored so bad habits are not encoded. If a skill with the
   * same slug already exists it is reinforced instead of duplicated.
   */
  learnFromExperience(experience: SkillExperience): Skill | null {
    if (experience.outcome !== 'success') return null;
    const task = experience.task.trim();
    if (!task) return null;

    const slug = `learned-${slugify(task).slice(0, 48) || 'task'}`;
    const existing = this.skills.get(slug);
    const tools = dedupe(experience.toolsUsed ?? []);
    const instructions = [
      `When asked to: ${task}`,
      experience.summary ? `Working approach: ${experience.summary}` : undefined,
      tools.length > 0 ? `Tools that succeeded: ${tools.join(', ')}.` : undefined,
    ].filter(Boolean).join('\n');

    if (existing) {
      existing.instructions = instructions;
      existing.tools = dedupe([...existing.tools, ...tools]);
      existing.successes += 1;
      existing.usageCount += 1;
      existing.updatedAt = new Date().toISOString();
      void this.persist();
      return existing;
    }

    const skill = this.register({
      id: slug,
      name: titleCase(task).slice(0, 80),
      description: `Learned from a successful run on ${new Date().toISOString().slice(0, 10)}: ${task.slice(0, 140)}`,
      instructions,
      tools,
      tags: ['learned'],
      source: 'learned',
    });
    this.pruneLearned();
    return skill;
  }

  private pruneLearned(): void {
    const learned = this.list().filter((s) => s.source === 'learned');
    if (learned.length <= this.maxLearned) return;
    // Keep the most-used; prune from the least-used/oldest.
    learned.sort((a, b) => (a.usageCount - b.usageCount) || a.updatedAt.localeCompare(b.updatedAt));
    const excess = learned.length - this.maxLearned;
    for (let i = 0; i < excess; i++) this.skills.delete(learned[i].id);
  }

  async load(): Promise<number> {
    try {
      const raw = await fs.readFile(this.storePath, 'utf-8');
      const parsed = JSON.parse(raw) as { skills?: Skill[] };
      for (const skill of parsed.skills ?? []) {
        if (skill && typeof skill.id === 'string') this.skills.set(skill.id, skill);
      }
      return this.skills.size;
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return this.skills.size;
      throw err;
    }
  }

  async save(): Promise<void> {
    await fs.mkdir(path.dirname(this.storePath), { recursive: true });
    await fs.writeFile(this.storePath, JSON.stringify({ version: 1, skills: this.list() }, null, 2), 'utf-8');
  }

  private persist(): Promise<void> {
    return this.save().catch(() => { /* best-effort */ });
  }
}

// =============================================================================
// Helpers
// =============================================================================

function slugify(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function titleCase(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function dedupe(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean)));
}
