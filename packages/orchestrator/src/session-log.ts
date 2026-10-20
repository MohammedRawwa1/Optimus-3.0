/**
 * Session Log — append-only event feed + projections (adapted from deepseek-harness).
 *
 * Durable facts about a conversation (messages, tool calls, plan/todo updates,
 * usage) are appended as immutable `SessionEvent`s. State is never mutated in
 * place: *projections* fold the log into current views (title, todos, plan,
 * usage). Listing sessions and searching them reads the log, so nothing is lost
 * across restarts.
 *
 * Persistence is JSONL — one event per line, one file per session — under
 * `~/.optimus/sessions` (override with `OPTIMUS_SESSIONS_DIR`). Writes are
 * appended, never rewritten. Search is a real in-memory BM25 index over event
 * text; the interface matches a SQLite FTS5 backing so it can be swapped in
 * without touching consumers (see `docs/sweep-integration-plan.md`, phase B).
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';

// =============================================================================
// Types
// =============================================================================

export type SessionEventType =
  | 'session:created'
  | 'session:title'
  | 'message:user'
  | 'message:assistant'
  | 'tool:call'
  | 'tool:result'
  | 'plan:updated'
  | 'todo:updated'
  | 'goal:updated'
  | 'usage'
  | 'workspace:changed'
  | 'error'
  | 'custom';

export interface SessionEvent {
  id: string;
  sessionId: string;
  /** Monotonic per-session sequence number, starting at 1. */
  seq: number;
  type: SessionEventType | string;
  timestamp: string;
  data: Record<string, unknown>;
  /** Searchable text extracted from the event (optional). */
  text?: string;
}

export interface SessionSummary {
  sessionId: string;
  title?: string;
  createdAt: string;
  updatedAt: string;
  eventCount: number;
  preview?: string;
}

export interface SessionTodo {
  id: string;
  text: string;
  status: string;
}

export interface SessionUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
  turns: number;
}

export interface SessionProjection {
  sessionId: string;
  title?: string;
  /** Short human-readable preview derived from the first user message. */
  preview?: string;
  createdAt: string;
  updatedAt: string;
  eventCount: number;
  todos: SessionTodo[];
  goals: string[];
  plan?: unknown;
  usage: SessionUsage;
  /** Files reported changed by `workspace:changed` events. */
  changedFiles: string[];
}

export interface SessionSearchHit {
  sessionId: string;
  seq: number;
  type: string;
  timestamp: string;
  score: number;
  snippet: string;
}

export interface SessionLogOptions {
  /** Directory for JSONL session files. */
  dir?: string;
  /** In-memory event cap per session (file keeps everything). Default 5000. */
  maxEventsPerSession?: number;
  /** Disable disk persistence (tests / ephemeral runs). Default false. */
  inMemory?: boolean;
  /** Maximum events returned by `events()` unless overridden. Default 500. */
  defaultEventLimit?: number;
}

/** Minimal sink the agent loop depends on — satisfied by `SessionLog`. */
export interface SessionEventSink {
  append(
    sessionId: string,
    type: SessionEventType | string,
    data: Record<string, unknown>,
    options?: { text?: string },
  ): Promise<SessionEvent> | SessionEvent;
}

// =============================================================================
// Projection fold
// =============================================================================

const EMPTY_USAGE = (): SessionUsage => ({
  promptTokens: 0,
  completionTokens: 0,
  totalTokens: 0,
  costUsd: 0,
  turns: 0,
});

/**
 * Fold a session's events into its current state. Pure: same events ⇒ same
 * projection. `usage` events accumulate; `todo:updated` events upsert by id.
 */
export function projectSession(events: SessionEvent[]): SessionProjection {
  const projection: SessionProjection = {
    sessionId: events[0]?.sessionId ?? '',
    title: undefined,
    createdAt: events[0]?.timestamp ?? new Date(0).toISOString(),
    updatedAt: events[events.length - 1]?.timestamp ?? new Date(0).toISOString(),
    eventCount: events.length,
    todos: [],
    goals: [],
    usage: EMPTY_USAGE(),
    changedFiles: [],
  };

  const todoIndex = new Map<string, SessionTodo>();
  const goalSet = new Set<string>();

  for (const event of events) {
    projection.updatedAt = event.timestamp;

    switch (event.type) {
      case 'session:title':
        if (typeof event.data.title === 'string') projection.title = event.data.title;
        break;

      case 'message:user':
        // First user message seeds the title when none was set explicitly.
        if (!projection.title && typeof event.data.content === 'string') {
          projection.title = truncate(event.data.content.replace(/\s+/g, ' ').trim(), 60);
        }
        if (!projection.preview && typeof event.data.content === 'string') {
          projection.preview = truncate(event.data.content, 140);
        }
        break;

      case 'plan:updated':
        projection.plan = event.data.plan ?? event.data;
        break;

      case 'todo:updated': {
        const id = String(event.data.id ?? '');
        if (!id) break;
        todoIndex.set(id, {
          id,
          text: String(event.data.text ?? todoIndex.get(id)?.text ?? ''),
          status: String(event.data.status ?? todoIndex.get(id)?.status ?? 'pending'),
        });
        break;
      }

      case 'goal:updated': {
        if (typeof event.data.goal === 'string') goalSet.add(event.data.goal);
        if (Array.isArray(event.data.goals)) {
          for (const g of event.data.goals) goalSet.add(String(g));
        }
        break;
      }

      case 'usage':
        projection.usage.promptTokens += num(event.data.promptTokens);
        projection.usage.completionTokens += num(event.data.completionTokens);
        projection.usage.totalTokens += num(event.data.totalTokens);
        projection.usage.costUsd += num(event.data.costUsd);
        projection.usage.turns += event.data.turns === undefined ? 1 : num(event.data.turns);
        break;

      case 'workspace:changed': {
        const files = event.data.files;
        if (Array.isArray(files)) {
          for (const f of files) {
            const p = String(f);
            if (!projection.changedFiles.includes(p)) projection.changedFiles.push(p);
          }
        } else if (typeof event.data.file === 'string' && !projection.changedFiles.includes(event.data.file)) {
          projection.changedFiles.push(event.data.file);
        }
        break;
      }
    }
  }

  projection.todos = Array.from(todoIndex.values());
  projection.goals = Array.from(goalSet);
  return projection;
}

// =============================================================================
// Tokenizer + BM25
// =============================================================================

const STOPWORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'any', 'can', 'had',
  'her', 'was', 'one', 'our', 'out', 'day', 'get', 'has', 'him', 'his', 'how',
  'its', 'may', 'new', 'now', 'old', 'see', 'two', 'who', 'did', 'yes', 'this',
  'that', 'with', 'have', 'from', 'they', 'will', 'would', 'there', 'their',
  'what', 'about', 'which', 'when', 'your', 'them', 'than', 'then', 'into',
]);

export function tokenize(text: string): string[] {
  const tokens: string[] = [];
  for (const raw of text.toLowerCase().split(/[^a-z0-9_]+/)) {
    if (raw.length < 2 || STOPWORDS.has(raw)) continue;
    tokens.push(raw);
  }
  return tokens;
}

const K1 = 1.2;
const B = 0.75;

// =============================================================================
// Session log
// =============================================================================

export class SessionLog implements SessionEventSink {
  private readonly dir: string;
  private readonly inMemory: boolean;
  private readonly maxEventsPerSession: number;
  private readonly defaultEventLimit: number;

  private sessions: Map<string, SessionEvent[]> = new Map();
  private seqCounters: Map<string, number> = new Map();
  private loaded: Set<string> = new Set();
  private initialized = false;

  // BM25 index over event text.
  private df: Map<string, number> = new Map();
  private postings: Map<string, Set<string>> = new Map();
  private docLen: Map<string, number> = new Map();
  private docText: Map<string, string> = new Map();
  private totalLen = 0;

  constructor(options: SessionLogOptions = {}) {
    this.dir = options.dir
      ?? process.env.OPTIMUS_SESSIONS_DIR
      ?? path.join(os.homedir(), '.optimus', 'sessions');
    this.inMemory = options.inMemory ?? false;
    this.maxEventsPerSession = options.maxEventsPerSession ?? 5000;
    this.defaultEventLimit = options.defaultEventLimit ?? 500;
  }

  /** Load persisted sessions and build the search index. */
  async initialize(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;

    if (!this.inMemory) {
      try {
        await fs.promises.mkdir(this.dir, { recursive: true });
        const files = await fs.promises.readdir(this.dir);
        for (const file of files) {
          if (!file.endsWith('.jsonl')) continue;
          const sessionId = file.slice(0, -'.jsonl'.length);
          await this.loadSession(sessionId);
        }
      } catch (err) {
        console.warn(
          `[SessionLog] Could not read ${this.dir}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
    this.rebuildIndex();
  }

  /** Append an event. The log only ever grows; projections derive state. */
  async append(
    sessionId: string,
    type: SessionEventType | string,
    data: Record<string, unknown> = {},
    options: { text?: string } = {},
  ): Promise<SessionEvent> {
    await this.ensureLoaded(sessionId);

    const events = this.sessions.get(sessionId)!;
    const seq = (this.seqCounters.get(sessionId) ?? events.length) + 1;
    this.seqCounters.set(sessionId, seq);

    const event: SessionEvent = {
      id: `${sessionId}-${seq}`,
      sessionId,
      seq,
      type,
      timestamp: new Date().toISOString(),
      data,
      ...(options.text ? { text: options.text } : {}),
    };

    events.push(event);
    this.indexEvent(event);

    // Bound the in-memory window; the on-disk file is authoritative.
    if (events.length > this.maxEventsPerSession) {
      const dropped = events.splice(0, events.length - this.maxEventsPerSession);
      for (const d of dropped) this.unindexEvent(d);
    }

    if (!this.inMemory) {
      const line = JSON.stringify(event) + '\n';
      try {
        await fs.promises.appendFile(path.join(this.dir, `${sessionId}.jsonl`), line, 'utf-8');
      } catch (err) {
        console.warn(
          `[SessionLog] append to ${sessionId} failed (kept in memory): ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    return event;
  }

  /** Events for a session, oldest first. */
  async events(
    sessionId: string,
    options: { limit?: number; sinceSeq?: number; types?: string[] } = {},
  ): Promise<SessionEvent[]> {
    await this.ensureLoaded(sessionId);
    let events = this.sessions.get(sessionId) ?? [];
    if (options.sinceSeq !== undefined) events = events.filter((e) => e.seq > options.sinceSeq!);
    if (options.types && options.types.length > 0) {
      const allowed = new Set(options.types);
      events = events.filter((e) => allowed.has(e.type));
    }
    const limit = options.limit ?? this.defaultEventLimit;
    if (limit > 0 && events.length > limit) events = events.slice(-limit);
    return events.map((e) => ({ ...e }));
  }

  /** Fold a session's events into its current state. */
  async project(sessionId: string): Promise<SessionProjection | undefined> {
    await this.ensureLoaded(sessionId);
    const events = this.sessions.get(sessionId);
    if (!events || events.length === 0) return undefined;
    return projectSession(events);
  }

  /** All known sessions, most recently updated first. */
  async listSessions(): Promise<SessionSummary[]> {
    if (!this.initialized) await this.initialize();
    if (!this.inMemory) await this.discoverSessions();

    const summaries: SessionSummary[] = [];
    for (const [sessionId, events] of this.sessions) {
      if (events.length === 0) continue;
      const projection = projectSession(events);
      summaries.push({
        sessionId,
        title: projection.title,
        createdAt: projection.createdAt,
        updatedAt: projection.updatedAt,
        eventCount: projection.eventCount,
        preview: projection.preview,
      });
    }
    return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  /**
   * Full-text search over event text (BM25). Returns the highest-scoring events
   * across all sessions with a highlighted snippet.
   */
  async search(query: string, options: { limit?: number; sessionId?: string } = {}): Promise<SessionSearchHit[]> {
    if (!this.initialized) await this.initialize();
    const terms = tokenize(query);
    if (terms.length === 0) return [];
    const limit = options.limit ?? 10;

    const N = this.docLen.size;
    if (N === 0) return [];
    const avgdl = this.totalLen / N;

    const candidates = new Set<string>();
    for (const term of terms) {
      const posting = this.postings.get(term);
      if (!posting) continue;
      for (const key of posting) candidates.add(key);
    }

    const scored: SessionSearchHit[] = [];
    for (const key of candidates) {
      const event = this.eventByKey(key);
      if (!event) continue;
      if (options.sessionId && event.sessionId !== options.sessionId) continue;
      const text = this.docText.get(key) ?? eventText(event);
      const dl = this.docLen.get(key) ?? tokenize(text).length;
      const tokens = tokenize(text);
      const tf = new Map<string, number>();
      for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);

      let score = 0;
      for (const term of terms) {
        const f = tf.get(term);
        if (!f) continue;
        const df = this.df.get(term) ?? 0;
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
        score += idf * ((f * (K1 + 1)) / (f + K1 * (1 - B + B * (dl / (avgdl || 1)))));
      }
      if (score <= 0) continue;

      scored.push({
        sessionId: event.sessionId,
        seq: event.seq,
        type: event.type,
        timestamp: event.timestamp,
        score: Math.round(score * 1000) / 1000,
        snippet: snippetAround(text, terms),
      });
    }

    return scored.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  /** Delete a session and its backing file. */
  async delete(sessionId: string): Promise<boolean> {
    const events = this.sessions.get(sessionId);
    let existed = (events?.length ?? 0) > 0;
    if (!this.inMemory) {
      try {
        await fs.promises.access(path.join(this.dir, `${sessionId}.jsonl`));
        existed = true;
      } catch {
        /* no backing file */
      }
    }
    if (events) for (const e of events) this.unindexEvent(e);
    this.sessions.delete(sessionId);
    this.seqCounters.delete(sessionId);
    this.loaded.delete(sessionId);
    if (!this.inMemory) {
      await fs.promises.unlink(path.join(this.dir, `${sessionId}.jsonl`)).catch(() => undefined);
    }
    return existed;
  }

  stats(): { sessions: number; events: number; terms: number; dir: string; persistent: boolean } {
    let events = 0;
    for (const list of this.sessions.values()) events += list.length;
    return {
      sessions: this.sessions.size,
      events,
      terms: this.df.size,
      dir: this.dir,
      persistent: !this.inMemory,
    };
  }

  // ── Internals ──────────────────────────────────────────────────────────

  private async ensureLoaded(sessionId: string): Promise<void> {
    if (this.loaded.has(sessionId)) return;
    await this.loadSession(sessionId);
  }

  private async loadSession(sessionId: string): Promise<void> {
    if (this.loaded.has(sessionId)) return;
    this.loaded.add(sessionId);
    const events: SessionEvent[] = [];

    if (!this.inMemory) {
      try {
        const raw = await fs.promises.readFile(path.join(this.dir, `${sessionId}.jsonl`), 'utf-8');
        for (const line of raw.split('\n')) {
          if (!line.trim()) continue;
          try {
            events.push(JSON.parse(line) as SessionEvent);
          } catch {
            /* skip corrupt line */
          }
        }
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
          console.warn(`[SessionLog] could not read ${sessionId}: ${(err as Error).message}`);
        }
      }
    }

    this.sessions.set(sessionId, events);
    this.seqCounters.set(sessionId, events.length ? events[events.length - 1].seq : 0);
  }

  /** Pick up session files that appeared after initialize (multi-process). */
  private async discoverSessions(): Promise<void> {
    try {
      const files = await fs.promises.readdir(this.dir);
      for (const file of files) {
        if (!file.endsWith('.jsonl')) continue;
        const sessionId = file.slice(0, -'.jsonl'.length);
        if (!this.loaded.has(sessionId)) await this.loadSession(sessionId);
        // Refresh sessions whose file grew since we last read it.
        else {
          const stat = await fs.promises.stat(path.join(this.dir, file)).catch(() => null);
          const count = this.sessions.get(sessionId)?.length ?? 0;
          if (stat && count === 0) await this.loadSession(sessionId);
        }
      }
    } catch {
      /* directory missing — nothing to discover */
    }
  }

  private key(event: SessionEvent): string {
    return `${event.sessionId}:${event.seq}`;
  }

  private indexEvent(event: SessionEvent): void {
    const key = this.key(event);
    const text = eventText(event);
    const tokens = tokenize(text);
    const tf = new Map<string, number>();
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);

    for (const term of tf.keys()) {
      this.df.set(term, (this.df.get(term) ?? 0) + 1);
      let posting = this.postings.get(term);
      if (!posting) {
        posting = new Set();
        this.postings.set(term, posting);
      }
      posting.add(key);
    }
    this.docLen.set(key, tokens.length);
    this.docText.set(key, text);
    this.totalLen += tokens.length;
  }

  private unindexEvent(event: SessionEvent): void {
    const key = this.key(event);
    const text = this.docText.get(key);
    if (text === undefined) return;
    for (const term of new Set(tokenize(text))) {
      const posting = this.postings.get(term);
      if (posting) {
        posting.delete(key);
        if (posting.size === 0) this.postings.delete(term);
      }
      const df = (this.df.get(term) ?? 1) - 1;
      if (df <= 0) this.df.delete(term);
      else this.df.set(term, df);
    }
    this.totalLen -= this.docLen.get(key) ?? 0;
    this.docLen.delete(key);
    this.docText.delete(key);
  }

  private rebuildIndex(): void {
    this.df.clear();
    this.postings.clear();
    this.docLen.clear();
    this.docText.clear();
    this.totalLen = 0;
    for (const events of this.sessions.values()) {
      for (const event of events) this.indexEvent(event);
    }
  }

  private eventByKey(key: string): SessionEvent | undefined {
    const idx = key.lastIndexOf(':');
    const sessionId = key.slice(0, idx);
    const seq = Number(key.slice(idx + 1));
    return this.sessions.get(sessionId)?.find((e) => e.seq === seq);
  }
}

// =============================================================================
// Helpers
// =============================================================================

function eventText(event: SessionEvent): string {
  if (event.text) return event.text;
  const parts: string[] = [event.type];
  for (const value of Object.values(event.data)) {
    if (typeof value === 'string') parts.push(value);
    else if (value !== null && typeof value === 'object') {
      try {
        parts.push(JSON.stringify(value));
      } catch {
        /* ignore unserialisable */
      }
    }
  }
  return parts.join(' ');
}

function snippetAround(text: string, terms: string[], radius = 60): string {
  const lower = text.toLowerCase();
  let pos = -1;
  let matched = '';
  for (const term of terms) {
    const at = lower.indexOf(term);
    if (at !== -1 && (pos === -1 || at < pos)) {
      pos = at;
      matched = term;
    }
  }
  if (pos === -1) return truncate(text.replace(/\s+/g, ' ').trim(), radius * 2);
  const start = Math.max(0, pos - radius);
  const end = Math.min(text.length, pos + matched.length + radius);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < text.length ? '…' : '';
  return `${prefix}${text.slice(start, end).replace(/\s+/g, ' ').trim()}${suffix}`;
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

// =============================================================================
// Factory
// =============================================================================

export function createSessionLog(options?: SessionLogOptions): SessionLog {
  return new SessionLog(options);
}
