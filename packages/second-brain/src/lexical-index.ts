/**
 * BM25 lexical index — the embedding-free retrieval lane.
 *
 * A vector lane always costs an embedding round-trip before it can rank
 * anything. A lexical lane costs a tokenizer pass over an in-memory posting
 * list, which is microseconds, and it is the only lane that reliably finds
 * exact identifiers (`BudgetService.retry`, `OPTIMUS_BUS_CONNECT_TIMEOUT`) that
 * embeddings blur away.
 *
 * Running both lanes concurrently and fusing the rankings is what makes the
 * retrieval path fast *and* more accurate than either lane alone — if the
 * embedding backend is slow or down, the lexical lane still returns results, and
 * the fused answer is bounded by the slower lane rather than the sum of both.
 *
 * Classic Okapi BM25 with k1/b parameters and incremental add/remove, so
 * ingestion never has to rebuild the index.
 */

export interface LexicalDoc {
  /** Chunk id. */
  id: string;
  text: string;
}

export interface LexicalHit {
  id: string;
  /** BM25 score (unbounded, higher is better). */
  score: number;
  /** 1-based position in the lexical ranking, used for rank fusion. */
  rank: number;
}

export interface LexicalSearchOptions {
  k?: number;
  /** Ignore terms rarer than this (guards against typos flooding the index). */
  minTermLength?: number;
}

export interface LexicalIndexStats {
  documents: number;
  terms: number;
  postings: number;
  avgDocLength: number;
  searches: number;
}

const DEFAULT_K1 = 1.5;
const DEFAULT_B = 0.75;

/**
 * Tokenize into lowercase alphanumeric runs, keeping identifiers whole.
 *
 * `snake_case`, `kebab-case`, `camelCase` and dotted paths are split into their
 * parts *and* the original token is kept, so a query for `bus_connect_timeout`
 * matches a document containing `OPTIMUS_BUS_CONNECT_TIMEOUT` while a query for
 * `timeout` matches too.
 */
export function tokenize(text: string): string[] {
  const tokens: string[] = [];
  // Unicode-aware word characters; everything else is a separator. Matched on
  // the ORIGINAL text so camelCase boundaries are still visible — lowercasing
  // first would erase them and make the split below dead code.
  const runs = text.match(/[\p{L}\p{N}_]+/gu);
  if (!runs) return tokens;

  for (const run of runs) {
    const lower = run.toLowerCase();
    if (lower.length < 2) continue;
    tokens.push(lower);

    // camelCase / PascalCase -> camel, case
    const camelParts = run
      .split(/(?<=[a-z0-9])(?=[A-Z])/)
      .map((p) => p.toLowerCase())
      .filter((p) => p.length > 1);
    if (camelParts.length > 1) tokens.push(...camelParts);

    // snake_case -> parts
    if (lower.includes('_')) {
      tokens.push(...lower.split('_').filter((p) => p.length > 1));
    }
  }
  return tokens;
}

interface Posting {
  /** docId -> term frequency in that doc. */
  docs: Map<string, number>;
}

export class LexicalIndex {
  private postings = new Map<string, Posting>();
  private docLengths = new Map<string, number>();
  /** docId -> (term -> tf), so a doc can be removed without scanning the index. */
  private docTerms = new Map<string, Map<string, number>>();
  private totalLength = 0;
  private searches = 0;

  private readonly k1: number;
  private readonly b: number;

  constructor(k1 = DEFAULT_K1, b = DEFAULT_B) {
    this.k1 = k1;
    this.b = b;
  }

  get size(): number {
    return this.docLengths.size;
  }

  /** Number of distinct terms in the index. */
  get termCount(): number {
    return this.postings.size;
  }

  add(doc: LexicalDoc): void {
    if (this.docLengths.has(doc.id)) this.remove(doc.id);

    const counts = new Map<string, number>();
    const tokens = tokenize(doc.text);
    for (const token of tokens) {
      counts.set(token, (counts.get(token) ?? 0) + 1);
    }

    for (const [term, tf] of counts) {
      let posting = this.postings.get(term);
      if (!posting) {
        posting = { docs: new Map() };
        this.postings.set(term, posting);
      }
      posting.docs.set(doc.id, tf);
    }

    this.docTerms.set(doc.id, counts);
    this.docLengths.set(doc.id, tokens.length);
    this.totalLength += tokens.length;

    this.pruneEmpty();
  }

  remove(id: string): boolean {
    const counts = this.docTerms.get(id);
    const length = this.docLengths.get(id);
    if (counts === undefined || length === undefined) return false;

    for (const term of counts.keys()) {
      const posting = this.postings.get(term);
      if (!posting) continue;
      posting.docs.delete(id);
    }
    this.docTerms.delete(id);
    this.docLengths.delete(id);
    this.totalLength -= length;
    this.pruneEmpty();
    return true;
  }

  /** Drop postings with no documents left, so `termCount` stays honest. */
  private pruneEmpty(): void {
    for (const [term, posting] of this.postings) {
      if (posting.docs.size === 0) this.postings.delete(term);
    }
  }

  clear(): void {
    this.postings.clear();
    this.docLengths.clear();
    this.docTerms.clear();
    this.totalLength = 0;
  }

  search(query: string, options: LexicalSearchOptions = {}): LexicalHit[] {
    this.searches += 1;
    const k = Math.max(1, options.k ?? 10);
    const minTermLength = options.minTermLength ?? 2;
    const n = this.docLengths.size;
    if (n === 0) return [];

    const terms = tokenize(query).filter((t) => t.length >= minTermLength);
    if (terms.length === 0) return [];

    const avgLength = this.totalLength / n || 1;
    const scores = new Map<string, number>();

    for (const term of new Set(terms)) {
      const posting = this.postings.get(term);
      if (!posting) continue;
      const df = posting.docs.size;
      if (df === 0) continue;

      // BM25 idf with the +0.5 smoothing; floor at 0 so a term present in every
      // document contributes nothing instead of a negative score.
      const idf = Math.max(0, Math.log(1 + (n - df + 0.5) / (df + 0.5)));

      for (const [docId, tf] of posting.docs) {
        const docLength = this.docLengths.get(docId) ?? avgLength;
        const denominator = tf + this.k1 * (1 - this.b + this.b * (docLength / avgLength));
        const contribution = idf * ((tf * (this.k1 + 1)) / denominator);
        scores.set(docId, (scores.get(docId) ?? 0) + contribution);
      }
    }

    const ranked = Array.from(scores.entries())
      .filter(([, score]) => score > 0)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, k);

    return ranked.map(([id, score], i) => ({ id, score, rank: i + 1 }));
  }

  getStats(): LexicalIndexStats {
    let postings = 0;
    for (const posting of this.postings.values()) postings += posting.docs.size;
    return {
      documents: this.docLengths.size,
      terms: this.postings.size,
      postings,
      avgDocLength: this.docLengths.size === 0 ? 0 : this.totalLength / this.docLengths.size,
      searches: this.searches,
    };
  }
}
