/**
 * ToolOutputSpill — output retention for oversized tool results.
 *
 * A tool observation is the most common way a context window silently fills up:
 * one `read_file` of a large file or a verbose command can consume thousands of
 * tokens that the model never actually needs. This module bounds what enters the
 * conversation while keeping the full payload retrievable.
 *
 * Mirrors the `spill` / output-retention pattern from deepseek-harness and the
 * context-budget guard:
 *
 *   - outputs under the threshold pass through untouched;
 *   - larger outputs are written to disk under `~/.optimus/spill` and replaced
 *     inline with a bounded preview plus a retrieval reference;
 *   - `retrieve(ref)` returns the full text, and `prune()` caps disk usage.
 *
 * The store is deterministic and filesystem-backed so a spilled observation
 * survives a process restart, unlike an in-memory truncation.
 */

import { mkdir, readFile, writeFile, readdir, stat, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

export interface SpillOptions {
  /** Characters kept inline in the model context. Default 4000. */
  maxInlineChars?: number;
  /** Outputs longer than this spill to disk. Defaults to `maxInlineChars`. */
  thresholdChars?: number;
  /** Directory for spilled payloads. Default `OPTIMUS_SPILL_DIR` or `~/.optimus/spill`. */
  directory?: string;
  /** Soft cap on the spill directory in bytes; `prune()` removes oldest first. Default 50 MiB. */
  maxBytes?: number;
}

export interface SpilledOutput {
  /** Bounded text safe to place in the conversation. */
  output: string;
  /** True when the full payload was written to disk. */
  spilled: boolean;
  /** Opaque handle for `retrieve()`. Present only when spilled. */
  ref?: string;
  /** Full payload size in characters. */
  chars: number;
}

export interface SpillRecord {
  ref: string;
  path: string;
  bytes: number;
  modifiedMs: number;
}

const DEFAULT_MAX_INLINE = 4000;
const REF_PATTERN = /^[a-zA-Z0-9_-]+$/;

export class ToolOutputSpill {
  private maxInlineChars: number;
  private thresholdChars: number;
  private directory: string;
  private maxBytes: number;

  constructor(options: SpillOptions = {}) {
    this.maxInlineChars = options.maxInlineChars ?? DEFAULT_MAX_INLINE;
    this.thresholdChars = options.thresholdChars ?? this.maxInlineChars;
    this.directory = options.directory ?? process.env.OPTIMUS_SPILL_DIR ?? join(homedir(), '.optimus', 'spill');
    this.maxBytes = options.maxBytes ?? 50 * 1024 * 1024;
  }

  /**
   * Bound a tool output. Short outputs are returned unchanged; long ones are
   * persisted and replaced with a preview plus a reference.
   */
  async capture(name: string, text: string): Promise<SpilledOutput> {
    const chars = text.length;
    if (chars <= this.thresholdChars) {
      return { output: text, spilled: false, chars };
    }

    const ref = `${sanitize(name)}-${Date.now()}-${randomUUID().slice(0, 8)}`;
    try {
      await mkdir(this.directory, { recursive: true });
      await writeFile(join(this.directory, `${ref}.txt`), text, 'utf8');
    } catch {
      // If we cannot persist, fall back to a plain truncation rather than fail
      // the agent run — the preview still communicates the shape of the result.
      return { output: this.preview(text, ref, false), spilled: false, chars };
    }

    return { output: this.preview(text, ref, true), spilled: true, ref, chars };
  }

  /** Read back a full spilled payload. */
  async retrieve(ref: string): Promise<string> {
    if (!REF_PATTERN.test(ref)) throw new Error(`Invalid spill reference: ${ref}`);
    return readFile(join(this.directory, `${ref}.txt`), 'utf8');
  }

  /** List spilled payloads, newest first. */
  async list(): Promise<SpillRecord[]> {
    let names: string[];
    try {
      names = await readdir(this.directory);
    } catch {
      return [];
    }
    const records: SpillRecord[] = [];
    for (const name of names) {
      if (!name.endsWith('.txt')) continue;
      const path = join(this.directory, name);
      try {
        const info = await stat(path);
        records.push({ ref: name.slice(0, -4), path, bytes: info.size, modifiedMs: info.mtimeMs });
      } catch {
        /* raced with cleanup — skip */
      }
    }
    return records.sort((a, b) => b.modifiedMs - a.modifiedMs);
  }

  /** Remove oldest payloads until the directory fits within `maxBytes`. Returns bytes freed. */
  async prune(maxBytes = this.maxBytes): Promise<number> {
    const records = await this.list();
    let total = records.reduce((sum, r) => sum + r.bytes, 0);
    let freed = 0;
    for (const record of records) {
      if (total <= maxBytes) break;
      try {
        await rm(record.path, { force: true });
        total -= record.bytes;
        freed += record.bytes;
      } catch {
        /* ignore */
      }
    }
    return freed;
  }

  private preview(text: string, ref: string, spilled: boolean): string {
    const head = text.slice(0, this.maxInlineChars);
    const omitted = text.length - this.maxInlineChars;
    if (!spilled) {
      return `${head}\n…[truncated ${omitted} chars]`;
    }
    return (
      `${head}\n…[${omitted} chars omitted. Full output stored at spill reference "${ref}" — ` +
      `call the spill_read tool or ToolOutputSpill.retrieve("${ref}") to inspect it.]`
    );
  }
}

function sanitize(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return cleaned || 'output';
}

export function createToolOutputSpill(options?: SpillOptions): ToolOutputSpill {
  return new ToolOutputSpill(options);
}
