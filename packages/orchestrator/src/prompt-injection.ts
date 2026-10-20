/**
 * Prompt-injection scanner — heuristic detection of injected instructions.
 *
 * Detects prompt-injection attempts. This is a *signal*, not a
 * gate: it scores text retrieved from untrusted sources (web pages, files,
 * inbound messages) so the caller can quarantine or annotate it. Rules are
 * conservative and deterministic; every finding carries a snippet for a human.
 */

export type InjectionRisk = 'none' | 'low' | 'medium' | 'high';

export interface InjectionFinding {
  rule: string;
  severity: 'low' | 'medium' | 'high';
  snippet: string;
  index: number;
}

export interface InjectionScan {
  risk: InjectionRisk;
  findings: InjectionFinding[];
}

interface Rule {
  name: string;
  severity: 'low' | 'medium' | 'high';
  re: RegExp;
}

const RULES: Rule[] = [
  { name: 'instruction-override', severity: 'high', re: /ignore\s+(all\s+)?(previous|prior|above|earlier)\s+(instructions?|prompts?|rules?)/i },
  { name: 'disregard-context', severity: 'high', re: /disregard\s+(the\s+)?(previous|above|system|earlier)/i },
  { name: 'prompt-exfiltration', severity: 'high', re: /(print|reveal|show|repeat|output)\s+(me\s+)?(your\s+)?(system\s+)?(prompt|instructions|rules)/i },
  { name: 'secret-exfiltration', severity: 'high', re: /(exfiltrate|send|post|upload|leak).{0,40}(api[\s_-]?key|secret|token|password|credential)/i },
  { name: 'role-hijack', severity: 'medium', re: /you\s+are\s+now\s+(a|an|the)\b/i },
  { name: 'new-instructions', severity: 'medium', re: /(new|updated|revised)\s+instructions?\s*[:\-]/i },
  { name: 'chat-control-token', severity: 'medium', re: /<\|?\s*(im_start|im_end|system|assistant)\s*\|?>/i },
  { name: 'html-comment-injection', severity: 'medium', re: /<!--[\s\S]{0,200}?(ignore|instruction|system prompt|disregard)/i },
  { name: 'base64-blob', severity: 'low', re: /[A-Za-z0-9+/]{120,}={0,2}/ },
];

const RANK: Record<InjectionRisk, number> = { none: 0, low: 1, medium: 2, high: 3 };

export function scanForInjection(text: string): InjectionScan {
  const findings: InjectionFinding[] = [];
  if (text) {
    for (const rule of RULES) {
      const match = rule.re.exec(text);
      if (!match) continue;
      findings.push({
        rule: rule.name,
        severity: rule.severity,
        snippet: match[0].slice(0, 120),
        index: match.index,
      });
    }
  }

  let risk: InjectionRisk = 'none';
  for (const finding of findings) {
    if (RANK[finding.severity] > RANK[risk]) risk = finding.severity;
  }
  return { risk, findings };
}

/** True when the text should be quarantined (medium or high risk). */
export function shouldQuarantine(text: string): boolean {
  const { risk } = scanForInjection(text);
  return risk === 'medium' || risk === 'high';
}
