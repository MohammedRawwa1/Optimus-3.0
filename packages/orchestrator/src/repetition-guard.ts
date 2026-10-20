/**
 * Repetition Guard — detect degenerate model repetition loops.
 *
 * Ported from hermes-agent's `agent/repetition_guard.py`. A model stuck in a
 * loop can spend its entire output budget echoing one fragment; stitching that
 * into the final answer is worse than aborting. Deliberately conservative: only
 * LONG verbatim repeats covering a majority of the text trip it.
 */

export const REPETITION_LOOP_INTERRUPTED =
  '[the reply degenerated into a repetition loop and was interrupted]';

export const MIN_FRAGMENT_LENGTH = 400;
const REPEAT_WINDOW = 60;
const MIN_REPEAT_COUNT = 5;
const DOMINANCE_RATIO = 0.5;
const RUNAWAY_DISTINCT_LINE_RATIO = 0.5;

/** True when a single 60+ char substring recurs often enough to cover half the text. */
export function isRepetitionDominated(text: unknown): boolean {
  if (typeof text !== 'string') return false;
  const n = text.length;
  if (n < MIN_FRAGMENT_LENGTH) return false;

  if (lineRepetitionDominated(text, n)) return true;

  const window = REPEAT_WINDOW;
  const needed = Math.max(MIN_REPEAT_COUNT, Math.ceil((n * DOMINANCE_RATIO) / window));
  const counts = new Map<string, number>();
  for (let i = 0; i <= n - window; i++) {
    const key = text.slice(i, i + window);
    const c = (counts.get(key) ?? 0) + 1;
    if (c >= needed) return true;
    counts.set(key, c);
  }
  return false;
}

/** Stricter: also require the runaway shape (few distinct non-empty lines). */
export function isRunawayRepetition(text: unknown): boolean {
  if (!isRepetitionDominated(text)) return false;
  const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < MIN_REPEAT_COUNT) return true;
  return new Set(lines).size <= lines.length * RUNAWAY_DISTINCT_LINE_RATIO;
}

function lineRepetitionDominated(text: string, n: number): boolean {
  const counts = new Map<string, number>();
  const lengths = new Map<string, number>();
  for (const raw of text.split(/\r?\n/)) {
    const norm = raw.trim();
    if (!norm) continue;
    counts.set(norm, (counts.get(norm) ?? 0) + 1);
    if (!lengths.has(norm)) lengths.set(norm, norm.length);
  }
  for (const [line, count] of counts) {
    if (count >= MIN_REPEAT_COUNT && count * (lengths.get(line) ?? 0) >= n * DOMINANCE_RATIO) {
      return true;
    }
  }
  return false;
}
