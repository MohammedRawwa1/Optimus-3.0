/**
 * Memory Files — persistent MEMORY.md / USER.md, loaded into every prompt.
 *
 * Adapted from hermes-agent's memory store. `MEMORY.md` holds durable notes the
 * agent has learned; `USER.md` holds the user profile (preferences, identity,
 * standing decisions). Both are plain markdown so the user can edit them, and
 * both are injected into the volatile tier of the system prompt.
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export type MemoryKind = 'memory' | 'user';

export interface MemoryFilesConfig {
  dir?: string;
}

const DEFAULT_DIR = path.join(os.homedir(), '.optimus', 'memories');
const HEADINGS: Record<MemoryKind, string> = { memory: '# Memory', user: '# User profile' };

export class MemoryFiles {
  readonly dir: string;
  readonly memoryPath: string;
  readonly userPath: string;
  private memory = '';
  private userProfile = '';
  private loaded = false;

  constructor(config: MemoryFilesConfig = {}) {
    this.dir = config.dir ?? process.env.OPTIMUS_MEMORY_DIR ?? DEFAULT_DIR;
    this.memoryPath = path.join(this.dir, 'MEMORY.md');
    this.userPath = path.join(this.dir, 'USER.md');
  }

  /** Read both files from disk (missing files become empty strings). */
  async loadFromDisk(): Promise<void> {
    this.memory = await readIfExists(this.memoryPath);
    this.userProfile = await readIfExists(this.userPath);
    this.loaded = true;
  }

  isLoaded(): boolean {
    return this.loaded;
  }

  getMemory(): string {
    return this.memory;
  }

  getUserProfile(): string {
    return this.userProfile;
  }

  formatForSystemPrompt(kind: MemoryKind): string | undefined {
    const content = kind === 'memory' ? this.memory : this.userProfile;
    const trimmed = content.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }

  /**
   * Append a durable note as a dated bullet under the file's heading. Creating
   * the file seeds it with the heading. This is the write path an agent uses
   * when it decides something is worth remembering.
   */
  async appendNote(kind: MemoryKind, note: string, options: { date?: Date } = {}): Promise<string> {
    const clean = note.trim();
    if (!clean) throw new Error('Cannot append an empty memory note');
    const existing = (kind === 'memory' ? this.memory : this.userProfile).trim();
    const body = existing.startsWith(HEADINGS[kind]) ? existing : `${HEADINGS[kind]}\n${existing}`.trim();
    const stamp = (options.date ?? new Date()).toISOString().slice(0, 10);
    const bullet = `- (${stamp}) ${clean}`;
    const next = `${body.trimEnd()}\n${bullet}\n`;
    await this.write(kind, next);
    return next;
  }

  /** Replace the entire content of a memory file (e.g. profile rewrite). */
  async setContent(kind: MemoryKind, content: string): Promise<void> {
    const body = content.trim().length > 0 && !content.trim().startsWith(HEADINGS[kind])
      ? `${HEADINGS[kind]}\n${content.trim()}\n`
      : `${content.trim()}\n`;
    await this.write(kind, body);
  }

  private async write(kind: MemoryKind, content: string): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(kind === 'memory' ? this.memoryPath : this.userPath, content, 'utf-8');
    if (kind === 'memory') this.memory = content;
    else this.userProfile = content;
  }
}

async function readIfExists(filePath: string): Promise<string> {
  try {
    return await fs.readFile(filePath, 'utf-8');
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return '';
    throw err;
  }
}

export function createMemoryFiles(config?: MemoryFilesConfig): MemoryFiles {
  return new MemoryFiles(config);
}
