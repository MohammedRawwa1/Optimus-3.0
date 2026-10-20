import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { SkillRegistry, BUILTIN_SKILLS } from './skills.js';

function tmpStore(): string {
  return path.join(os.tmpdir(), `optimus-skills-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
}

describe('SkillRegistry', () => {
  let store: string;
  beforeEach(() => { store = tmpStore(); });
  afterEach(async () => { await fs.rm(store, { force: true }); });

  it('seeds the built-in skills', () => {
    const reg = new SkillRegistry({ storePath: store });
    expect(reg.list()).toHaveLength(BUILTIN_SKILLS.length);
    expect(reg.get('skill-web-research')).toBeDefined();
  });

  it('registers, searches, and removes skills', () => {
    const reg = new SkillRegistry({ storePath: store, includeBuiltins: false });
    reg.register({ id: 's1', name: 'Data Cleanup', description: 'Clean CSV files', instructions: 'do it', tools: ['read_file'], tags: ['data'], source: 'learned' });
    expect(reg.search('csv')).toHaveLength(1);
    expect(reg.search('data')).toHaveLength(1);
    expect(reg.remove('s1')).toBe(true);
    expect(reg.list()).toHaveLength(0);
  });

  it('tracks usage statistics', () => {
    const reg = new SkillRegistry({ storePath: store, includeBuiltins: false });
    reg.register({ id: 's1', name: 'X', description: 'x', instructions: 'i', tools: [], tags: [], source: 'learned' });
    reg.recordUsage('s1', true);
    reg.recordUsage('s1', true);
    reg.recordUsage('s1', false);
    const skill = reg.get('s1')!;
    expect(skill.usageCount).toBe(3);
    expect(skill.successes).toBe(2);
    expect(skill.failures).toBe(1);
  });

  it('learns a new skill from a successful run', () => {
    const reg = new SkillRegistry({ storePath: store, includeBuiltins: false });
    const skill = reg.learnFromExperience({ task: 'Summarise a PDF report', outcome: 'success', toolsUsed: ['read_file'], summary: 'read then summarise' });
    expect(skill).not.toBeNull();
    expect(skill!.source).toBe('learned');
    expect(skill!.instructions).toContain('Summarise a PDF report');
    expect(skill!.instructions).toContain('read_file');
    expect(skill!.tags).toContain('learned');
  });

  it('does not learn from failures', () => {
    const reg = new SkillRegistry({ storePath: store, includeBuiltins: false });
    expect(reg.learnFromExperience({ task: 'Do something risky', outcome: 'failure' })).toBeNull();
    expect(reg.list()).toHaveLength(0);
  });

  it('reinforces an existing learned skill instead of duplicating it', () => {
    const reg = new SkillRegistry({ storePath: store, includeBuiltins: false });
    const first = reg.learnFromExperience({ task: 'Summarise a PDF report', outcome: 'success', toolsUsed: ['read_file'] });
    const second = reg.learnFromExperience({ task: 'Summarise a PDF report', outcome: 'success', toolsUsed: ['fetch_url'] });
    expect(reg.list()).toHaveLength(1);
    expect(second!.id).toBe(first!.id);
    expect(second!.tools).toContain('read_file');
    expect(second!.tools).toContain('fetch_url');
  });

  it('persists and reloads skills', async () => {
    const reg = new SkillRegistry({ storePath: store, includeBuiltins: false });
    reg.register({ id: 'keep', name: 'Keep', description: 'd', instructions: 'i', tools: [], tags: [], source: 'learned' });
    await reg.save();

    const reloaded = new SkillRegistry({ storePath: store, includeBuiltins: false });
    await reloaded.load();
    expect(reloaded.get('keep')).toBeDefined();
  });
});
