/**
 * Research Pipeline — decompose → search → dedupe → synthesise → cite.
 *
 * The non-obvious value here is the
 * **citation contract**: every finding carries the source ids that support it,
 * and a finding with no source is reported as *unsourced* rather than presented
 * as fact. Search and synthesis are injected, so the pipeline is deterministic
 * under test and provider-agnostic in production.
 */

export interface ResearchSource {
  id: string;
  title: string;
  url?: string;
  snippet: string;
}

export interface ResearchFinding {
  question: string;
  answer: string;
  /** Source ids supporting the answer. Empty ⇒ unsourced. */
  citations: string[];
}

export interface ResearchReport {
  question: string;
  subQuestions: string[];
  findings: ResearchFinding[];
  sources: ResearchSource[];
  unsourced: number;
}

export interface SearchResult {
  title: string;
  url?: string;
  snippet: string;
  /** Stable id for the source; derived from url/title when absent. */
  id?: string;
}

export interface ResearchDeps {
  search(query: string): Promise<SearchResult[]>;
  /** Optional synthesiser; defaults to a deterministic snippet join. */
  synthesise?(question: string, sources: ResearchSource[]): Promise<string> | string;
}

export interface ResearchOptions {
  /** Max sub-questions to explore. Default 4. */
  maxSubQuestions?: number;
  /** Max sources per sub-question. Default 5. */
  maxSourcesPerQuestion?: number;
}

/** Split a question into ordered, deduped sub-questions. Deterministic. */
export function decompose(question: string, max = 4): string[] {
  const parts = question
    .split(/[?;]|\band\b|\bthen\b|\bplus\b/gi)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  const base = parts.length > 0 ? parts : [question.trim()];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of base) {
    const key = part.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(part);
    if (out.length >= max) break;
  }
  return out;
}

function sourceId(r: SearchResult): string {
  if (r.id) return r.id;
  const key = r.url ?? r.title;
  let hash = 5381;
  for (let i = 0; i < key.length; i += 1) hash = ((hash << 5) + hash) ^ key.charCodeAt(i);
  return `s${(hash >>> 0).toString(16)}`;
}

export async function runResearch(
  question: string,
  deps: ResearchDeps,
  options: ResearchOptions = {},
): Promise<ResearchReport> {
  const subQuestions = decompose(question, options.maxSubQuestions ?? 4);
  const perQuestion = options.maxSourcesPerQuestion ?? 5;

  const allSources = new Map<string, ResearchSource>();
  const findings: ResearchFinding[] = [];

  for (const sub of subQuestions) {
    let results: SearchResult[];
    try {
      results = await deps.search(sub);
    } catch {
      results = [];
    }

    const sources: ResearchSource[] = [];
    for (const r of results.slice(0, perQuestion)) {
      const id = sourceId(r);
      if (allSources.has(id)) {
        sources.push(allSources.get(id)!);
        continue;
      }
      const source: ResearchSource = { id, title: r.title, url: r.url, snippet: r.snippet };
      allSources.set(id, source);
      sources.push(source);
    }

    const answer = deps.synthesise
      ? await deps.synthesise(sub, sources)
      : sources.map((s) => s.snippet.trim()).filter(Boolean).join(' ');
    findings.push({
      question: sub,
      answer,
      citations: sources.map((s) => s.id),
    });
  }

  return {
    question,
    subQuestions,
    findings,
    sources: [...allSources.values()],
    unsourced: findings.filter((f) => f.citations.length === 0).length,
  };
}

/** Render a report with inline citations; unsourced findings are flagged. */
export function formatReport(report: ResearchReport): string {
  const byId = new Map(report.sources.map((s) => [s.id, s]));
  const lines = [`# ${report.question}`, ''];
  for (const finding of report.findings) {
    lines.push(`## ${finding.question}`);
    if (finding.citations.length === 0) {
      lines.push('_unsourced — no supporting material found._');
    } else {
      const markers = finding.citations.map((id) => `[${byId.get(id)?.title ?? id}]`).join(' ');
      lines.push(`${finding.answer} ${markers}`.trim());
    }
    lines.push('');
  }
  return lines.join('\n').trim();
}
