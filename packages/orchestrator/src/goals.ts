/**
 * Goal Extraction — derive goals and todos from a conversation.
 *
 * Derives goals and todos from free text. The extractor is a
 * deterministic heuristic over message text, so it is cheap, testable, and
 * never invents a goal the user did not express. Goals/todos feed the session
 * log's `goals`/`todos` projections (see `session-log.ts`).
 */

export type GoalKind = 'goal' | 'todo';

export interface ExtractedItem {
  text: string;
  kind: GoalKind;
  /** For todos, whether the checkbox was checked. Always false for goals. */
  done: boolean;
}

const TODO_RE = /^\s*[-*]\s*\[( |x|X)\]\s+(.+?)\s*$/;
const GOAL_RE = /^\s*(?:goal|objective|aim)\s*[:\-]\s*(.+?)\s*$/i;
const INTENT_RE = /^\s*(?:i|we)\s+(?:will|need to|want to|should|must|plan to)\s+(.+?)\s*$/i;
const TODO_PREFIX_RE = /^\s*TODO\s*[:\-]\s*(.+?)\s*$/i;

/**
 * Extract ordered, deduped goals/todos from a block of text (or a list of
 * message contents). Checkbox lines become todos; `Goal:`/intent lines become
 * goals. Order is preserved; duplicates (case-insensitive) are dropped.
 */
export function extractGoals(input: string | string[]): ExtractedItem[] {
  const text = Array.isArray(input) ? input.join('\n') : input;
  const seen = new Set<string>();
  const out: ExtractedItem[] = [];

  const push = (raw: string, kind: GoalKind, done: boolean) => {
    const value = raw.trim().replace(/\s+/g, ' ');
    if (!value) return;
    const key = value.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ text: value, kind, done });
  };

  for (const line of text.split(/\r?\n/)) {
    const todo = TODO_RE.exec(line);
    if (todo) {
      push(todo[2], 'todo', todo[1].toLowerCase() === 'x');
      continue;
    }
    const prefixed = TODO_PREFIX_RE.exec(line);
    if (prefixed) {
      push(prefixed[1], 'todo', false);
      continue;
    }
    const goal = GOAL_RE.exec(line);
    if (goal) {
      push(goal[1], 'goal', false);
      continue;
    }
    const intent = INTENT_RE.exec(line);
    if (intent) push(intent[1], 'goal', false);
  }

  return out;
}

export interface GoalProjection {
  goals: string[];
  todos: Array<{ text: string; done: boolean }>;
}

/** Fold extracted items into the shape the session log projects. */
export function toProjection(items: ExtractedItem[]): GoalProjection {
  return {
    goals: items.filter((i) => i.kind === 'goal').map((i) => i.text),
    todos: items.filter((i) => i.kind === 'todo').map((i) => ({ text: i.text, done: i.done })),
  };
}
