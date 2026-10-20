import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { buildSystemPrompt, buildSystemPromptParts, buildPlanPrompt, buildLearnPrompt } from './prompt-builder.js';
import { resolveTools, toolsForToolsets, validateToolset, selectPostureToolset, sampleDistribution } from './toolsets.js';
import { MemoryFiles } from './memory-files.js';
import { IterationBudget } from './iteration-budget.js';
import { isRepetitionDominated, isRunawayRepetition } from './repetition-guard.js';
import { microCompact, compressConversation, estimateMessageTokens } from './compaction.js';
import type { LLMMessage } from './providers.js';

// ---------------------------------------------------------------------------
// prompt-builder
// ---------------------------------------------------------------------------

describe('prompt builder', () => {
  const tools = [
    { name: 'read_file', description: 'Read a file', inputSchema: { type: 'object' } },
    { name: 'run_command', description: 'Run a command', inputSchema: { type: 'object' } },
  ];

  it('assembles identity, tool index, skills, memory and a timestamp', () => {
    const prompt = buildSystemPrompt({
      tools,
      skills: [{ name: 'web-research', description: 'Research a topic from the web.' }],
      memory: '- (2026-01-01) user prefers pnpm',
      userProfile: '- Name: Ada',
      model: 'gpt-4o-mini',
      workspaceRoot: '/work',
    });
    expect(prompt).toContain('You are Optimus 3.0');
    expect(prompt).toContain('# Available tools');
    expect(prompt).toContain('- read_file');
    expect(prompt).toContain('# Available skills');
    expect(prompt).toContain('- web-research');
    expect(prompt).toContain('MEMORY.md');
    expect(prompt).toContain('user prefers pnpm');
    expect(prompt).toContain('USER.md');
    expect(prompt).toContain('Conversation started:');
    expect(prompt).toContain('Workspace: /work');
  });

  it('orders tiers stable -> context -> volatile', () => {
    const parts = buildSystemPromptParts({
      tools,
      systemMessage: 'RETRIEVED CONTEXT HERE',
      contextFiles: 'PROJECT CONTEXT HERE',
      memory: 'MEMORY HERE',
    });
    expect(parts.stable).toContain('You are Optimus 3.0');
    expect(parts.context).toContain('RETRIEVED CONTEXT HERE');
    expect(parts.context).toContain('PROJECT CONTEXT HERE');
    expect(parts.volatile).toContain('MEMORY HERE');
    expect(parts.stable).not.toContain('RETRIEVED CONTEXT HERE');
  });

  it('adds model-family tool-use enforcement', () => {
    const withGpt = buildSystemPrompt({ tools, model: 'gpt-4o-mini' });
    const withClaude = buildSystemPrompt({ tools, model: 'claude-sonnet-4-20250514' });
    expect(withGpt).toContain('# Tool-use enforcement');
    expect(withClaude).not.toContain('# Tool-use enforcement');
  });

  it('switches to plan mode and learn mode directives', () => {
    expect(buildPlanPrompt('add auth')).toContain('PLAN MODE');
    expect(buildPlanPrompt('add auth')).toContain('add auth');
    expect(buildLearnPrompt()).toContain('[/learn]');
    expect(buildLearnPrompt()).toContain('skill-authoring standards');

    const planPrompt = buildSystemPrompt({ tools, planMode: true, planTask: 'ship it' });
    expect(planPrompt).toContain('PLAN MODE');
    expect(planPrompt).not.toContain('# Available tools');
  });
});

// ---------------------------------------------------------------------------
// toolsets
// ---------------------------------------------------------------------------

describe('toolsets', () => {
  it('validates and resolves nested includes', () => {
    expect(validateToolset('web')).toBe(true);
    expect(validateToolset('nope')).toBe(false);
    const coding = resolveTools(['coding']);
    expect(coding.has('read_file')).toBe(true);
    expect(coding.has('run_command')).toBe(true);
    expect(coding.has('fetch_url')).toBe(true);
    expect(coding.has('rag_search')).toBe(true);
  });

  it('maps scenario toolsets', () => {
    const safe = toolsForToolsets(['safe']);
    expect(safe.has('fetch_url')).toBe(true);
    expect(safe.has('run_command')).toBe(false);
    expect(safe.has('write_file')).toBe(false);
  });

  it('selects a posture', () => {
    expect(selectPostureToolset({ safe: true, codingWorkspace: true })).toBe('safe');
    expect(selectPostureToolset({ codingWorkspace: true })).toBe('coding');
    expect(selectPostureToolset({})).toBeUndefined();
  });

  it('samples distributions deterministically by rng', () => {
    // 100% probability always fires, regardless of the roll.
    expect(sampleDistribution('minimal', () => 0)).toEqual(['web']);
    expect(sampleDistribution('minimal', () => 0.999)).toEqual(['web']);
    // A partial probability is included on a low roll and excluded on a high one.
    expect(sampleDistribution('research', () => 0)).toContain('web');
    expect(sampleDistribution('research', () => 0.999).length).toBe(0);
    expect(sampleDistribution('does-not-exist', () => 0)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// memory files
// ---------------------------------------------------------------------------

describe('MemoryFiles', () => {
  let dir: string;
  beforeEach(() => { dir = path.join(os.tmpdir(), `optimus-mem-${Date.now()}-${Math.random().toString(36).slice(2)}`); });
  afterEach(async () => { await fs.rm(dir, { recursive: true, force: true }); });

  it('appends dated notes and formats them for the prompt', async () => {
    const mem = new MemoryFiles({ dir });
    await mem.appendNote('memory', 'prefers pnpm over npm', { date: new Date('2026-03-04T00:00:00Z') });
    await mem.appendNote('memory', 'targets Node 20');

    const content = mem.getMemory();
    expect(content).toContain('# Memory');
    expect(content).toContain('- (2026-03-04) prefers pnpm over npm');
    expect(content).toContain('targets Node 20');
    expect(mem.formatForSystemPrompt('memory')).toContain('pnpm');
    expect(mem.formatForSystemPrompt('user')).toBeUndefined();
  });

  it('persists and reloads user profiles', async () => {
    const mem = new MemoryFiles({ dir });
    await mem.setContent('user', '- Name: Ada\n- Timezone: UTC+3');

    const reloaded = new MemoryFiles({ dir });
    await reloaded.loadFromDisk();
    expect(reloaded.getUserProfile()).toContain('# User profile');
    expect(reloaded.getUserProfile()).toContain('Name: Ada');
  });

  it('rejects empty notes', async () => {
    const mem = new MemoryFiles({ dir });
    await expect(mem.appendNote('memory', '   ')).rejects.toThrow();
  });
});

// ---------------------------------------------------------------------------
// iteration budget
// ---------------------------------------------------------------------------

describe('IterationBudget', () => {
  it('consumes, refunds, and reports remaining', () => {
    const budget = new IterationBudget(2);
    expect(budget.consume()).toBe(true);
    expect(budget.consume()).toBe(true);
    expect(budget.consume()).toBe(false);
    expect(budget.exhausted).toBe(true);
    budget.refund();
    expect(budget.remaining).toBe(1);
    expect(budget.consume()).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// repetition guard
// ---------------------------------------------------------------------------

describe('repetition guard', () => {
  it('flags a long single-fragment loop', () => {
    const looped = 'the quick brown fox jumps over the lazy dog '.repeat(20);
    expect(isRepetitionDominated(looped)).toBe(true);
    expect(isRunawayRepetition(looped)).toBe(true);
  });

  it('ignores short text and distinct batch output', () => {
    expect(isRepetitionDominated('short')).toBe(false);
    const rows = Array.from({ length: 40 }, (_, i) => `INSERT INTO t VALUES (${i}, 'value number ${i}');`).join('\n');
    expect(isRepetitionDominated(rows)).toBe(false);
    expect(isRunawayRepetition(rows)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// compaction
// ---------------------------------------------------------------------------

describe('compaction', () => {
  it('elides older tool results but keeps the most recent', () => {
    const big = 'x'.repeat(5000);
    const messages: LLMMessage[] = [
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'do it' },
      { role: 'tool', content: big, toolCallId: '1', name: 'a' },
      { role: 'tool', content: big, toolCallId: '2', name: 'b' },
      { role: 'tool', content: big, toolCallId: '3', name: 'c' },
    ];
    const result = microCompact(messages, { maxToolResultChars: 100, keepRecentToolResults: 1 });
    expect(result.elided).toBe(2);
    expect(result.savedTokens).toBeGreaterThan(0);
    expect(result.messages[2].content).toContain('elided');
    expect(result.messages[4].content).toBe(big);
  });

  it('compresses older turns into a summary and preserves recent ones', async () => {
    const messages: LLMMessage[] = [{ role: 'system', content: 'sys' }];
    for (let i = 0; i < 20; i++) {
      messages.push({ role: 'user', content: `task ${i} `.repeat(500) });
      messages.push({ role: 'assistant', content: `result ${i} `.repeat(500) });
    }

    const result = await compressConversation(messages, async () => 'SUMMARY OF EARLIER WORK', {
      maxTokens: 1000,
      keepRecentMessages: 4,
    });

    expect(result.compacted).toBe(true);
    expect(result.summarizedMessages).toBeGreaterThan(0);
    expect(result.messages[0]).toEqual({ role: 'system', content: 'sys' });
    expect(result.messages[1].content).toContain('SUMMARY OF EARLIER WORK');
    expect(estimateMessageTokens(result.messages)).toBeLessThan(estimateMessageTokens(messages));
  });

  it('does not compact small conversations', async () => {
    const messages: LLMMessage[] = [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }];
    const result = await compressConversation(messages, async () => 'nope', { maxTokens: 100_000 });
    expect(result.compacted).toBe(false);
    expect(result.messages).toBe(messages);
  });
});
