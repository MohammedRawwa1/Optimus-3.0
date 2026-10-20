// =============================================================================
// Optimus 3.0 — Workflow definition store
// =============================================================================
//
// Durable, atomic JSON store for workflow definitions under
// `~/.optimus/workflows.json`. On first use it seeds a few example workflows so
// the builder opens with content; after that it is the source of truth for the
// API (the browser no longer owns workflow state).

import fs from 'node:fs';
import path from 'node:path';
import type { WorkflowDefinition } from './workflow-model.js';

const SEED: WorkflowDefinition[] = [
  {
    id: 'wf-1',
    name: 'Code Review Pipeline',
    description: 'Automated PR review and merge workflow',
    status: 'active',
    lastRun: 'Never',
    trigger: 'PR Created',
    steps: [
      { id: 's1', type: 'trigger', label: 'PR Created', description: 'Triggered on PR open', config: { event: 'pull_request.opened' }, x: 300, y: 40 },
      { id: 's2', type: 'action', label: 'Run Linter', description: 'ESLint + Prettier check', config: { agent: 'Epsilon-1', task: 'lint', timeout: 60 }, x: 300, y: 180 },
      { id: 's3', type: 'condition', label: 'Lint Passed?', description: 'Continue only when lint passes', config: { operator: 'contains', value: 'pass' }, x: 300, y: 320 },
      { id: 's4', type: 'action', label: 'Code Review', description: 'AI code review', config: { agent: 'Gamma-1', task: 'review', timeout: 180 }, x: 300, y: 460 },
      { id: 's5', type: 'notification', label: 'Review Complete', description: 'Notify on completion', config: { channel: '#code-reviews', level: 'info' }, x: 300, y: 600 },
    ],
  },
  {
    id: 'wf-2',
    name: 'Security Audit Scan',
    description: 'Daily security vulnerability scan',
    status: 'active',
    lastRun: 'Never',
    trigger: 'Daily Schedule',
    steps: [
      { id: 's6', type: 'trigger', label: 'Daily Trigger', description: 'Runs at 06:00 UTC', config: { schedule: '0 6 * * *' }, x: 300, y: 40 },
      { id: 's7', type: 'action', label: 'Run Dependency Scan', description: 'Check for CVEs', config: { agent: 'Delta-1', task: 'dependency-scan' }, x: 300, y: 180 },
      { id: 's8', type: 'action', label: 'Generate Report', description: 'Compile findings', config: { agent: 'Delta-1', task: 'report' }, x: 300, y: 320 },
    ],
  },
  {
    id: 'wf-3',
    name: 'Deploy to Staging',
    description: 'Automated staging deployment pipeline',
    status: 'idle',
    lastRun: 'Never',
    trigger: 'Merge to main',
    steps: [
      { id: 's9', type: 'trigger', label: 'Merge Event', description: 'Triggered on merge to main', config: { event: 'push.main' }, x: 300, y: 40 },
      { id: 's10', type: 'action', label: 'Build Artifacts', description: 'Docker build + push', config: { agent: 'Beta-1', task: 'build' }, x: 300, y: 180 },
    ],
  },
];

export class WorkflowStore {
  private definitions = new Map<string, WorkflowDefinition>();

  constructor(private readonly filePath: string) {
    this.load();
  }

  list(): WorkflowDefinition[] {
    return [...this.definitions.values()];
  }

  get(id: string): WorkflowDefinition | undefined {
    return this.definitions.get(id);
  }

  upsert(definition: WorkflowDefinition): WorkflowDefinition {
    this.definitions.set(definition.id, definition);
    this.persist();
    return definition;
  }

  remove(id: string): boolean {
    const removed = this.definitions.delete(id);
    if (removed) this.persist();
    return removed;
  }

  private load(): void {
    try {
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as WorkflowDefinition[];
      if (Array.isArray(parsed)) {
        for (const def of parsed) {
          if (def && typeof def.id === 'string') this.definitions.set(def.id, def);
        }
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') {
        for (const def of SEED) this.definitions.set(def.id, def);
        this.persist();
        return;
      }
      // A corrupt file should not crash the API; start clean and overwrite.
      console.warn(`[Workflows] Could not read ${this.filePath}: ${(err as Error).message}`);
    }
  }

  private persist(): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.list(), null, 2), 'utf-8');
      fs.renameSync(tmp, this.filePath);
    } catch (err) {
      console.warn(`[Workflows] Could not persist ${this.filePath}: ${(err as Error).message}`);
    }
  }
}

export function createWorkflowStore(filePath: string): WorkflowStore {
  return new WorkflowStore(filePath);
}
