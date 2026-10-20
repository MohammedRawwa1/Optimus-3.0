/**
 * Disk cleanup — a bounded GC pass over spill / sessions / runs.
 *
 * Periodic cleanup of spilled tool output and session logs.
 * Two bounds, applied per root: an age limit (drop anything older) and a size
 * budget (drop oldest-first until under budget). A missing root is fine; an
 * unreadable file is recorded, not fatal. No fabrication: the result reports
 * exactly what was scanned, freed, and kept.
 */

import fs from 'node:fs/promises';
import path from 'node:path';

export interface CleanupRoot {
  path: string;
  /** Delete files older than this. Omit to keep by age. */
  maxAgeMs?: number;
  /** After age pruning, cap the root at this many bytes (oldest dropped first). */
  maxBytes?: number;
}

export interface CleanupPolicy {
  roots: CleanupRoot[];
  /** When true, plan without deleting. */
  dryRun?: boolean;
  now?: () => number;
}

export interface CleanupResult {
  scanned: number;
  deleted: number;
  bytesFreed: number;
  kept: number;
  errors: string[];
}

interface FileInfo {
  path: string;
  size: number;
  mtimeMs: number;
}

async function listFiles(root: string): Promise<FileInfo[]> {
  const out: FileInfo[] = [];
  const walk = async (dir: string): Promise<void> => {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile()) {
        const stat = await fs.stat(full);
        out.push({ path: full, size: stat.size, mtimeMs: stat.mtimeMs });
      }
    }
  };
  await walk(root);
  return out;
}

export async function runCleanup(policy: CleanupPolicy): Promise<CleanupResult> {
  const now = (policy.now ?? (() => Date.now()))();
  const result: CleanupResult = { scanned: 0, deleted: 0, bytesFreed: 0, kept: 0, errors: [] };

  for (const root of policy.roots) {
    let files: FileInfo[];
    try {
      files = await listFiles(root.path);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT') result.errors.push(`${root.path}: ${err instanceof Error ? err.message : String(err)}`);
      continue;
    }

    result.scanned += files.length;

    const doomed = new Set<string>();
    if (root.maxAgeMs !== undefined) {
      for (const file of files) {
        if (now - file.mtimeMs > root.maxAgeMs) doomed.add(file.path);
      }
    }

    if (root.maxBytes !== undefined) {
      const survivors = files.filter((f) => !doomed.has(f.path)).sort((a, b) => a.mtimeMs - b.mtimeMs);
      let total = survivors.reduce((sum, f) => sum + f.size, 0);
      for (const file of survivors) {
        if (total <= root.maxBytes) break;
        doomed.add(file.path);
        total -= file.size;
      }
    }

    for (const file of files) {
      if (!doomed.has(file.path)) {
        result.kept += 1;
        continue;
      }
      if (policy.dryRun) {
        result.deleted += 1;
        result.bytesFreed += file.size;
        continue;
      }
      try {
        await fs.rm(file.path, { force: true });
        result.deleted += 1;
        result.bytesFreed += file.size;
      } catch (err) {
        result.errors.push(`${file.path}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  return result;
}

export function createCleanupPolicy(roots: CleanupRoot[], options: { dryRun?: boolean; now?: () => number } = {}): CleanupPolicy {
  return { roots, ...options };
}
