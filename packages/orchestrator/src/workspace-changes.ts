/**
 * Workspace Changes — per-turn deliverables summary.
 *
 * Records which files an agent run actually touched, inferred from the tools it
 * called (`write_file`, `edit_file`, `delete_file`, …). The resulting summary is
 * what a UI can show as "changed files this turn" and what the session log
 * persists as a `workspace:changed` fact — evidence of work, not a simulation.
 */

export type FileAction = 'created' | 'modified' | 'deleted' | 'read';

export interface WorkspaceChange {
  path: string;
  action: FileAction;
  tool: string;
  at: string;
  /** Byte size reported by the tool, when it provides one. */
  bytes?: number;
}

/** Tools that mutate the workspace, mapped to the action they imply. */
const MUTATING_TOOLS: Record<string, FileAction | 'unknown'> = {
  write_file: 'unknown', // created vs modified depends on prior existence
  create_file: 'created',
  edit_file: 'modified',
  apply_patch: 'modified',
  replace_in_file: 'modified',
  delete_file: 'deleted',
  remove_file: 'deleted',
};

const READ_ONLY_TOOLS = new Set(['read_file', 'list_dir', 'grep', 'search_files']);

export interface WorkspaceSummary {
  files: string[];
  created: string[];
  modified: string[];
  deleted: string[];
  reads: string[];
  count: number;
  /** One-line human summary, empty when nothing changed. */
  text: string;
}

export class WorkspaceChangeTracker {
  private changes: WorkspaceChange[] = [];
  /** Paths known to have existed before this tracker saw them. */
  private known = new Set<string>();

  /**
   * Record a tool call. `ok` is the execution outcome — failed mutations are not
   * reported as changes. Returns the recorded change, or undefined when the tool
   * does not touch the filesystem.
   */
  record(
    tool: string,
    args: Record<string, unknown>,
    ok: boolean,
    at = new Date().toISOString(),
  ): WorkspaceChange | undefined {
    const path = extractPath(args);

    if (READ_ONLY_TOOLS.has(tool)) {
      if (!path) return undefined;
      const change: WorkspaceChange = { path, action: 'read', tool, at };
      this.changes.push(change);
      return change;
    }

    const implied = MUTATING_TOOLS[tool];
    if (!implied || !path) return undefined;
    if (!ok) return undefined;

    let action: FileAction;
    if (implied === 'unknown') {
      action = this.known.has(path) ? 'modified' : 'created';
    } else {
      action = implied;
    }
    this.known.add(path);

    const change: WorkspaceChange = { path, action, tool, at };
    const bytes = args.bytes ?? args.bytesWritten ?? args.size;
    if (typeof bytes === 'number') change.bytes = bytes;
    this.changes.push(change);
    return change;
  }

  list(): WorkspaceChange[] {
    return [...this.changes];
  }

  /** Distinct paths mutated (created/modified/deleted), in first-seen order. */
  touched(): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const change of this.changes) {
      if (change.action === 'read') continue;
      if (seen.has(change.path)) continue;
      seen.add(change.path);
      out.push(change.path);
    }
    return out;
  }

  summary(): WorkspaceSummary {
    const created = new Set<string>();
    const modified = new Set<string>();
    const deleted = new Set<string>();
    const reads = new Set<string>();
    for (const change of this.changes) {
      if (change.action === 'created') created.add(change.path);
      else if (change.action === 'modified') modified.add(change.path);
      else if (change.action === 'deleted') deleted.add(change.path);
      else reads.add(change.path);
    }
    const files = this.touched();
    return {
      files,
      created: [...created],
      modified: [...modified],
      deleted: [...deleted],
      reads: [...reads],
      count: files.length,
      text: describe(files, created, modified, deleted),
    };
  }

  reset(): void {
    this.changes = [];
    this.known.clear();
  }
}

function extractPath(args: Record<string, unknown>): string | undefined {
  for (const key of ['path', 'file', 'filePath', 'filename', 'target']) {
    const value = args[key];
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return undefined;
}

function describe(
  files: string[],
  created: Set<string>,
  modified: Set<string>,
  deleted: Set<string>,
): string {
  if (files.length === 0) return '';
  const parts: string[] = [];
  if (created.size) parts.push(`${created.size} created`);
  if (modified.size) parts.push(`${modified.size} modified`);
  if (deleted.size) parts.push(`${deleted.size} deleted`);
  return `${files.length} file${files.length === 1 ? '' : 's'} changed (${parts.join(', ')})`;
}

export function createWorkspaceChangeTracker(): WorkspaceChangeTracker {
  return new WorkspaceChangeTracker();
}
