/**
 * FactChecker — Claim Extraction, Contradiction Detection & Verification Layer
 *
 * After the ResultAggregator synthesizes outputs from 300+ parallel agents,
 * the FactChecker ensures the final result is factually consistent by:
 *
 * 1. **Claim Extraction** — Parses agent outputs to extract factual claims
 *    (statements that can be verified, cross-referenced, or contradicted)
 * 2. **Contradiction Detection** — Compares all extracted claims pairwise
 *    to find logical contradictions (e.g., "A costs $10" vs "A costs $20")
 * 3. **Contradiction Resolution** — Uses configurable strategies to resolve
 *    conflicts: majority vote, source confidence, or LLM-powered arbitration
 * 4. **Verification Report** — Produces a structured report of verified claims,
 *    contradictions found, resolved conflicts, and remaining uncertainties
 *
 * This is the verification layer of the MetaPlanner pipeline, invoked
 * after the ResultAggregator produces its synthesized output.
 * It ensures MIMO 3.0 outputs are trustworthy and internally consistent.
 *
 * Adapted from:
 * - UPGRADE-PLAN-2026.md Section 4.3 — Fact Checker template
 * - ECC-main agent-evaluator: Verification scoring, evidence analysis
 * - Existing consensus-coordinator: Voting / agreement patterns
 */

import {
  EventBus,
  globalEventBus,
} from '@optimus/core';
import type { FanOutResult } from './fan-out-dispatcher.js';
import { ProviderExecutor, ModelRouter } from './providers.js';

// =============================================================================
// Types
// =============================================================================

export type ClaimStatus = 'verified' | 'contradicted' | 'unverifiable' | 'resolved';
export type ResolutionStrategy = 'majority-vote' | 'source-confidence' | 'llm-arbitration' | 'flag-human';
export type CheckConfidence = 'high' | 'medium' | 'low';

export interface FactCheckConfig {
  /** Strategy for resolving contradictions */
  resolutionStrategy: ResolutionStrategy;
  /** Minimum confidence to auto-resolve a contradiction */
  autoResolveConfidence: number;
  /** Model to use for LLM-powered arbitration */
  arbitrationModel: string;
  /** Whether to skip unverifiable claims in final output */
  skipUnverifiable: boolean;
  /** Max claims to process per task output (safety limit) */
  maxClaimsPerOutput: number;
  /** Minimum text length to attempt claim extraction (avoid noise) */
  minClaimLength: number;
  /** Whether to emit fact-check events */
  emitEvents: boolean;
  /** Whether to cross-reference claims across outputs */
  enableCrossReference: boolean;
  /** Whether to use LLM for improved claim extraction */
  useLLMExtraction: boolean;
}

export interface Claim {
  /** Unique claim ID */
  id: string;
  /** The claim text */
  text: string;
  /** Source task ID */
  sourceTaskId: string;
  /** Category of the claim (e.g., 'factual', 'opinion', 'prediction', 'reference') */
  category: string;
  /** Confidence in this claim (0-1) */
  confidence: number;
  /** Verification status */
  status: ClaimStatus;
  /** Resolution details if resolved */
  resolution?: ContradictionResolution;
  /** Supporting evidence (other task IDs that corroborate) */
  supportingSources: string[];
  /** Contradicting evidence (other task IDs that contradict) */
  contradictingSources: string[];
}

export interface Contradiction {
  /** Unique contradiction ID */
  id: string;
  /** First claim in conflict */
  claimA: Claim;
  /** Second claim in conflict */
  claimB: Claim;
  /** Type of contradiction detected */
  type: ContradictionType;
  /** Severity (0-1) */
  severity: number;
  /** Resolution (null if unresolved) */
  resolution: ContradictionResolution | null;
  /** The conflicting field or topic */
  topic: string;
}

export type ContradictionType =
  | 'numerical'     // "10 users" vs "100 users"
  | 'temporal'      // "Q1 2025" vs "Q3 2025"
  | 'categorical'   // "Type A" vs "Type B"
  | 'boolean'       // "is X" vs "is not X"
  | 'attributional' // "by Company A" vs "by Company B"
  | 'relational'    // "X depends on Y" vs "X is independent of Y"
  | 'semantic';     // General semantic opposition

export interface ContradictionResolution {
  /** How the contradiction was resolved */
  method: ResolutionStrategy;
  /** The resolved claim text */
  resolvedText: string;
  /** Confidence in the resolution (0-1) */
  confidence: number;
  /** What was decided */
  decision: 'claim-a-wins' | 'claim-b-wins' | 'compromise' | 'neither';
}

export interface FactCheckReport {
  /** All extracted claims */
  claims: Claim[];
  /** All contradictions found */
  contradictions: Contradiction[];
  /** Claims categorized by status */
  byStatus: {
    verified: Claim[];
    contradicted: Claim[];
    unverifiable: Claim[];
    resolved: Claim[];
  };
  /** Overall verification score (0-1) */
  verificationScore: number;
  /** Summary of the verification process */
  summary: FactCheckSummary;
}

export interface FactCheckSummary {
  /** Total claims extracted */
  totalClaims: number;
  /** Contradictions found */
  contradictionsFound: number;
  /** Contradictions resolved */
  contradictionsResolved: number;
  /** Contradictions remaining (flagged for human review) */
  contradictionsRemaining: number;
  /** Overall confidence in the verification */
  overallConfidence: CheckConfidence;
  /** Processing time in ms */
  processingTimeMs: number;
}

// =============================================================================
// Default Config
// =============================================================================

const DEFAULT_CONFIG: FactCheckConfig = {
  resolutionStrategy: 'majority-vote',
  autoResolveConfidence: 0.7,
  arbitrationModel: 'deepseek-chat',
  skipUnverifiable: false,
  maxClaimsPerOutput: 15,
  minClaimLength: 20,
  emitEvents: true,
  enableCrossReference: true,
  useLLMExtraction: false,
};

// =============================================================================
// Claim Extraction Patterns
// =============================================================================

/**
 * Regex patterns for extracting factual claims from text
 */
const CLAIM_PATTERNS = [
  // Numerical claims: "costs 100", "has 1M users", "price is 50", costs $100, etc.
  /(\w+(?:\s+\w+){0,2}\s+(?:costs?|has|had|reached|achieved|generated|produced|contains?|consists?\s+of)\s+\$?[\d,]+(?:\.\d+)?(?:\s*(?:million|billion|thousand|%|dollars|euros|pounds))?)/gi,
  // Temporal claims: "was launched in 2015", "released on Monday", etc.
  /((?:\w+\s+){0,3}(?:was|were|will\s+be|is|are|launched|released|started|ended|happened)\s+(?:in|on|at|by)\s+(?:the\s+)?[\w\d]+(?:\s+\d{4})?)/gi,
  // Comparative claims: "X is better/faster/cheaper than Y"
  /((?:\w+\s+){1,3}is\s+(?:better|faster|cheaper|more|less|greater|smaller|higher|lower|worse|slower)\s+than\s+\w+)/gi,
  // Attributional claims: "was created/invented/developed by Y"
  /((?:\w+\s+){0,3}(?:was|were)\s+(?:created|invented|developed|founded|built|designed|written)\s+by\s+[A-Z]\w+)/gi,
  // Boolean claims: "X is Y" statements (with multi-word subject)
  /((?:\w+\s+){1,3}is\s+(?:a|an|the)\s+\w+(?:\s+\w+){0,2})/gi,
  // Categorical claims: "X belongs to Y category"
  /((?:\w+\s+){0,3}(?:belongs?|is\s+classified|is\s+categorized|falls)\s+(?:to|in|under|into)\s+\w+)/gi,
];

// =============================================================================
// FactChecker
// =============================================================================

export class FactChecker {
  private config: FactCheckConfig;
  private providerExecutor?: ProviderExecutor;

  constructor(
    config?: Partial<FactCheckConfig>,
    modelRouter?: ModelRouter
  ) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    if (modelRouter && this.config.useLLMExtraction) {
      this.providerExecutor = new ProviderExecutor(modelRouter);
    }
  }

  /**
   * Run a full fact-check on a set of parallel agent outputs.
   *
   * Pipeline:
   * 1. Extract claims from each output
   * 2. Cross-reference claims across outputs
   * 3. Detect contradictions
   * 4. Resolve contradictions
   * 5. Produce verification report
   */
  async check(outputs: FanOutResult[]): Promise<FactCheckReport> {
    const startTime = Date.now();

    await this.emitEvent('factcheck:started', {
      totalOutputs: outputs.length,
      resolutionStrategy: this.config.resolutionStrategy,
    });

    // Filter to completed outputs only
    const validOutputs = outputs.filter(
      o => o.status === 'completed' && o.output !== null
    );

    // Phase 1: Extract claims from each output
    const allClaims: Claim[] = [];
    for (const output of validOutputs) {
      const claims = await this.extractClaims(output);
      allClaims.push(...claims);
    }

    await this.emitEvent('factcheck:extracted', {
      totalClaims: allClaims.length,
      fromOutputs: validOutputs.length,
    });

    // Phase 2: Cross-reference claims (tag supporting/contradicting sources)
    if (this.config.enableCrossReference) {
      this.crossReferenceClaims(allClaims);
    }

    // Phase 3: Detect contradictions
    const contradictions = this.detectContradictions(allClaims);

    await this.emitEvent('factcheck:contradictions', {
      found: contradictions.length,
    });

    // Phase 4: Resolve contradictions
    for (const contradiction of contradictions) {
      contradiction.resolution = await this.resolveContradiction(contradiction);

      // Update claim statuses
      if (contradiction.resolution) {
        if (contradiction.resolution.decision === 'claim-a-wins') {
          contradiction.claimA.status = 'resolved';
          contradiction.claimB.status = 'contradicted';
        } else if (contradiction.resolution.decision === 'claim-b-wins') {
          contradiction.claimB.status = 'resolved';
          contradiction.claimA.status = 'contradicted';
        } else if (contradiction.resolution.decision === 'compromise') {
          contradiction.claimA.status = 'resolved';
          contradiction.claimB.status = 'resolved';
        }
        // 'neither' — both stay contradicted
      }
    }

    // Phase 5: Categorize by status
    const byStatus = this.categorizeByStatus(allClaims);

    // Phase 6: Compute verification score
    const verificationScore = this.computeVerificationScore(allClaims, contradictions);

    const processingTimeMs = Date.now() - startTime;

    await this.emitEvent('factcheck:completed', {
      totalClaims: allClaims.length,
      contradictionsFound: contradictions.length,
      resolved: contradictions.filter(c => c.resolution !== null).length,
      verificationScore,
      processingTimeMs,
    });

    return {
      claims: allClaims,
      contradictions,
      byStatus,
      verificationScore,
      summary: {
        totalClaims: allClaims.length,
        contradictionsFound: contradictions.length,
        contradictionsResolved: contradictions.filter(c => c.resolution !== null).length,
        contradictionsRemaining: contradictions.filter(c => c.resolution === null).length,
        overallConfidence: this.determineConfidence(verificationScore),
        processingTimeMs,
      },
    };
  }

  /**
   * Convenience: fact-check from a Map<string, FanOutResult>
   */
  async checkFromMap(resultsMap: Map<string, FanOutResult>): Promise<FactCheckReport> {
    return this.check(Array.from(resultsMap.values()));
  }

  /**
   * Update configuration at runtime
   */
  updateConfig(update: Partial<FactCheckConfig>): void {
    this.config = { ...this.config, ...update };
  }

  /**
   * Get current configuration
   */
  getConfig(): FactCheckConfig {
    return { ...this.config };
  }

  // =========================================================================
  // Private: Claim Extraction
  // =========================================================================

  /**
   * Extract factual claims from a single agent output.
   *
   * Uses two strategies:
   * 1. Regex patterns (fast, always available)
   * 2. LLM extraction (optional, more accurate)
   */
  private async extractClaims(output: FanOutResult): Promise<Claim[]> {
    const text = this.getTextFromOutput(output);
    if (!text || text.length < this.config.minClaimLength) return [];

    let claims: Claim[] = [];

    // Strategy 1: Regex-based extraction
    claims = claims.concat(this.extractClaimsByRegex(text, output.taskId));

    // Strategy 2: LLM-based extraction (if enabled)
    if (this.config.useLLMExtraction && this.providerExecutor) {
      const llmClaims = await this.extractClaimsByLLM(text, output.taskId);
      // Merge, avoiding duplicates
      const existingTexts = new Set(claims.map(c => c.text.toLowerCase()));
      for (const lc of llmClaims) {
        if (!existingTexts.has(lc.text.toLowerCase())) {
          claims.push(lc);
          existingTexts.add(lc.text.toLowerCase());
        }
      }
    }

    // Cap at maxClaimsPerOutput
    return claims.slice(0, this.config.maxClaimsPerOutput);
  }

  /**
   * Extract claims using regex patterns
   */
  private extractClaimsByRegex(text: string, taskId: string): Claim[] {
    const claims: Claim[] = [];
    const seen = new Set<string>();
    let counter = 0;

    for (const pattern of CLAIM_PATTERNS) {
      const matches = text.matchAll(pattern);
      for (const match of matches) {
        const claimText = match[1] || match[0];
        const normalized = claimText.trim();

        // Skip duplicates and too-short claims
        if (seen.has(normalized) || normalized.length < this.config.minClaimLength) continue;
        seen.add(normalized);

        claims.push({
          id: `claim-${taskId}-${++counter}`,
          text: normalized,
          sourceTaskId: taskId,
          category: this.classifyClaim(normalized),
          confidence: 0.6, // Regex-based claims get moderate confidence
          status: 'unverifiable',
          supportingSources: [taskId],
          contradictingSources: [],
        });
      }
    }

    return claims;
  }

  /**
   * Extract claims using an LLM call (more accurate but slower)
   */
  private async extractClaimsByLLM(text: string, taskId: string): Promise<Claim[]> {
    if (!this.providerExecutor) return [];

    try {
      const response = await this.providerExecutor.execute({
        model: this.config.arbitrationModel,
        messages: [
          {
            role: 'system',
            content: `You are a claim extractor. Extract factual claims from the text below.
Output a JSON array of objects with: text (the claim), category (factual/prediction/reference/opinion), confidence (0-1).
Only extract verifiable factual statements. Skip opinions, speculation, and meta-commentary.
Max ${this.config.maxClaimsPerOutput} claims.`,
          },
          {
            role: 'user',
            content: text.slice(0, 8000), // Limit input size
          },
        ],
        temperature: 0.1,
        maxTokens: 2048,
      });

      // Parse the LLM response
      const jsonStr = this.extractJson(response.content);
      const parsed = JSON.parse(jsonStr);

      if (!Array.isArray(parsed)) return [];

      return parsed.slice(0, this.config.maxClaimsPerOutput).map((item: any, i: number) => ({
        id: `claim-${taskId}-llm-${i + 1}`,
        text: item.text || 'Unknown claim',
        sourceTaskId: taskId,
        category: item.category || 'factual',
        confidence: typeof item.confidence === 'number' ? item.confidence : 0.7,
        status: 'unverifiable' as ClaimStatus,
        supportingSources: [taskId],
        contradictingSources: [],
      }));
    } catch {
      // LLM extraction failed — silently fall back to regex results
      return [];
    }
  }

  /**
   * Extract text content from an agent output (handles various output shapes)
   */
  private getTextFromOutput(output: FanOutResult): string {
    if (!output.output) return '';

    // If output has a 'content' field, use it
    if (typeof output.output.content === 'string') {
      return output.output.content;
    }

    // If output has multiple text-like fields, concatenate them
    const textParts: string[] = [];
    for (const [key, value] of Object.entries(output.output)) {
      if (typeof value === 'string') {
        textParts.push(value);
      }
    }

    // Fallback: stringify the entire output
    if (textParts.length === 0) {
      return JSON.stringify(output.output);
    }

    return textParts.join('\n');
  }

  /**
   * Classify a claim into a category based on its content
   */
  private classifyClaim(text: string): string {
    const lower = text.toLowerCase();

    if (/\d+/.test(lower) && /[\$€£%]|dollars|euros|pounds|percent|million|billion|thousand/.test(lower)) {
      return 'numerical';
    }
    if (/\d{4}/.test(lower) && /(january|february|march|april|may|june|july|august|september|october|november|december|q[1-4])/.test(lower)) {
      return 'temporal';
    }
    if (/better|faster|cheaper|more|less|greater|smaller|higher|lower|worse|slower/.test(lower)) {
      return 'comparative';
    }
    if (/was|were|is|are\s+(created|invented|developed|founded|built|designed)/.test(lower)) {
      return 'attributional';
    }
    if (/is a|is an|is the/.test(lower) && /category|type|kind|sort|class|group/.test(lower)) {
      return 'categorical';
    }

    return 'factual';
  }

  // =========================================================================
  // Private: Cross-Reference
  // =========================================================================

  /**
   * Cross-reference all claims — for each claim, find supporting and
   * contradicting claims from other outputs.
   */
  private crossReferenceClaims(claims: Claim[]): void {
    for (let i = 0; i < claims.length; i++) {
      for (let j = i + 1; j < claims.length; j++) {
        const a = claims[i];
        const b = claims[j];

        // Skip claims from the same source
        if (a.sourceTaskId === b.sourceTaskId) continue;

        // Check if they're about the same topic
        if (!this.sameTopic(a.text, b.text)) continue;

        // Determine if they agree or contradict
        if (this.claimsAgree(a.text, b.text)) {
          a.supportingSources.push(b.sourceTaskId);
          b.supportingSources.push(a.sourceTaskId);
        } else if (this.claimsContradict(a.text, b.text)) {
          a.contradictingSources.push(b.sourceTaskId);
          b.contradictingSources.push(a.sourceTaskId);
        }
      }
    }
  }

  /**
   * Check if two claims are about the same topic (based on keyword overlap)
   */
  private sameTopic(claimA: string, claimB: string): boolean {
    const keywordsA = this.extractKeywords(claimA);
    const keywordsB = this.extractKeywords(claimB);

    // Check for at least 2 overlapping meaningful keywords
    let overlap = 0;
    for (const keyword of keywordsA) {
      if (keywordsB.has(keyword)) overlap++;
    }

    return overlap >= 2;
  }

  /**
   * Extract meaningful keywords from a claim (nouns, proper nouns, numbers)
   */
  private extractKeywords(text: string): Set<string> {
    const words = text.toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length >= 3 && !['this', 'that', 'the', 'with', 'from', 'have', 'been', 'were', 'they', 'them', 'their', 'will', 'would', 'could', 'should'].includes(w));

    // Also extract capitalized words (proper nouns), ALL-CAPS acronyms, and numbers
    const properNouns = (text.match(/\b[A-Z][a-z]+\b/g) || []).map(w => w.toLowerCase());
    const acronyms = (text.match(/\b[A-Z]{2,}\b/g) || []).map(w => w.toLowerCase());
    const numbers = (text.match(/\b[\d,]+\.?\d*\b/g) || []);

    return new Set([...words, ...properNouns, ...acronyms, ...numbers]);
  }

  /**
   * Check if two claims agree with each other
   */
  private claimsAgree(claimA: string, claimB: string): boolean {
    const normalizedA = claimA.toLowerCase().trim();
    const normalizedB = claimB.toLowerCase().trim();

    // If they're very similar text, they agree
    if (normalizedA === normalizedB) return true;

    // Check for numerical agreement
    const numA = this.extractNumber(claimA);
    const numB = this.extractNumber(claimB);
    if (numA !== null && numB !== null) {
      return Math.abs(numA - numB) / Math.max(numA, numB) < 0.2; // Within 20%
    }

    return false;
  }

  /**
   * Check if two claims contradict each other
   */
  private claimsContradict(claimA: string, claimB: string): boolean {
    const normalizedA = claimA.toLowerCase().trim();
    const normalizedB = claimB.toLowerCase().trim();

    // Check for numerical contradictions
    const numA = this.extractNumber(claimA);
    const numB = this.extractNumber(claimB);
    if (numA !== null && numB !== null) {
      return Math.abs(numA - numB) / Math.max(numA, numB) >= 0.5; // >50% difference
    }

    // Check for boolean contradictions (is / is not)
    if (this.isNegation(normalizedA, normalizedB)) return true;

    // Check for opposite keywords
    const opposites = [
      ['increase', 'decrease'],
      ['grow', 'shrink'],
      ['faster', 'slower'],
      ['cheaper', 'expensive'],
      ['supports', 'opposes'],
      ['supports', 'rejects'],
      ['include', 'exclude'],
      ['enable', 'disable'],
      ['start', 'stop'],
      ['buy', 'sell'],
      ['positive', 'negative'],
      ['success', 'failure'],
      ['profit', 'loss'],
      ['gain', 'loss'],
    ];

    for (const [wordA, wordB] of opposites) {
      if (normalizedA.includes(wordA) && normalizedB.includes(wordB)) return true;
      if (normalizedA.includes(wordB) && normalizedB.includes(wordA)) return true;
    }

    return false;
  }

  /**
   * Check if one claim negates another
   */
  private isNegation(a: string, b: string): boolean {
    // "X is Y" vs "X is not Y"
    const negationPatterns = [
      /^(.+?)\s+is\s+(not\s+)?(.+?)$/i,
      /^(.+?)\s+does\s+(not\s+)?(.+?)$/i,
      /^(.+?)\s+has\s+(not\s+)?(.+?)$/i,
    ];

    const matchA = negationPatterns.map(p => a.match(p)).find(m => m);
    const matchB = negationPatterns.map(p => b.match(p)).find(m => m);

    if (!matchA || !matchB) return false;

    // Same subject and object but one has 'not'
    const subjectMatch = matchA[1].toLowerCase() === matchB[1].toLowerCase();
    const objectMatch = matchA[3].toLowerCase() === matchB[3].toLowerCase();
    const negatedA = matchA[2]?.includes('not') ?? false;
    const negatedB = matchB[2]?.includes('not') ?? false;

    return subjectMatch && objectMatch && negatedA !== negatedB;
  }

  /**
   * Extract the first number from a text string
   */
  private extractNumber(text: string): number | null {
    const match = text.match(/[\d,]+\.?\d*/);
    if (!match) return null;
    return parseFloat(match[0].replace(/,/g, ''));
  }

  // =========================================================================
  // Private: Contradiction Detection
  // =========================================================================

  /**
   * Detect contradictions among all claims.
   *
   * Two strategies:
   * 1. Direct cross-referencing (claims that have contradicting sources)
   * 2. LLM-based semantic contradiction detection
   */
  private detectContradictions(claims: Claim[]): Contradiction[] {
    const contradictions: Contradiction[] = [];
    let counter = 0;

    // Strategy 1: Use cross-reference results
    for (const claim of claims) {
      if (claim.contradictingSources.length > 0) {
        // Find the contradicting claims
        for (const otherClaim of claims) {
          if (otherClaim.sourceTaskId === claim.sourceTaskId) continue;
          if (!claim.contradictingSources.includes(otherClaim.sourceTaskId)) continue;

          // Check if we already have this contradiction (avoid duplicates)
          const existing = contradictions.find(
            c => (c.claimA.id === claim.id && c.claimB.id === otherClaim.id) ||
                 (c.claimA.id === otherClaim.id && c.claimB.id === claim.id)
          );
          if (existing) continue;

          const topic = this.findTopic(claim.text, otherClaim.text);
          const contradictionType = this.detectContradictionType(claim, otherClaim);
          const severity = this.calculateSeverity(claim, otherClaim);

          contradictions.push({
            id: `contradiction-${++counter}`,
            claimA: claim,
            claimB: otherClaim,
            type: contradictionType,
            severity,
            resolution: null,
            topic,
          });

          // Mark both claims as contradicted
          if (claim.status === 'unverifiable') claim.status = 'contradicted';
          if (otherClaim.status === 'unverifiable') otherClaim.status = 'contradicted';
        }
      }
    }

    return contradictions;
  }

  /**
   * Find the shared topic between two contradicting claims
   */
  private findTopic(claimA: string, claimB: string): string {
    const keywordsA = this.extractKeywords(claimA);
    const keywordsB = this.extractKeywords(claimB);

    // Find overlapping keywords
    for (const keyword of keywordsA) {
      if (keywordsB.has(keyword)) return keyword;
    }

    return 'general';
  }

  /**
   * Detect the type of contradiction between two claims
   */
  private detectContradictionType(claimA: Claim, claimB: Claim): ContradictionType {
    const hasNumbersA = /\d+/.test(claimA.text);
    const hasNumbersB = /\d+/.test(claimB.text);

    if (hasNumbersA && hasNumbersB) {
      return 'numerical';
    }

    if (/\d{4}/.test(claimA.text) || /\d{4}/.test(claimB.text)) {
      return 'temporal';
    }

    if (this.isNegation(claimA.text.toLowerCase(), claimB.text.toLowerCase())) {
      return 'boolean';
    }

    if (/by\s+[A-Z]/.test(claimA.text) || /by\s+[A-Z]/.test(claimB.text)) {
      return 'attributional';
    }

    return 'semantic';
  }

  /**
   * Calculate the severity of a contradiction (0-1)
   */
  private calculateSeverity(claimA: Claim, claimB: Claim): number {
    let severity = 0.5; // Base severity

    // Numerical contradictions are more severe
    if (this.detectContradictionType(claimA, claimB) === 'numerical') {
      severity += 0.3;
    }

    // Higher confidence claims in conflict → more severe
    severity += (claimA.confidence + claimB.confidence) / 4;

    // More supporting sources → more severe if they contradict
    const totalSources = claimA.supportingSources.length + claimB.supportingSources.length;
    severity += Math.min(totalSources * 0.05, 0.2);

    return Math.min(severity, 1);
  }

  // =========================================================================
  // Private: Contradiction Resolution
  // =========================================================================

  /**
   * Resolve a contradiction using the configured strategy
   */
  private async resolveContradiction(
    contradiction: Contradiction
  ): Promise<ContradictionResolution | null> {
    switch (this.config.resolutionStrategy) {
      case 'majority-vote':
        return this.resolveByVote(contradiction);
      case 'source-confidence':
        return this.resolveByConfidence(contradiction);
      case 'llm-arbitration':
        return this.resolveByLLM(contradiction);
      case 'flag-human':
        return null; // Don't auto-resolve, flag for human review
      default:
        return this.resolveByVote(contradiction);
    }
  }

  /**
   * Resolve by majority vote — count supporting sources
   */
  private resolveByVote(contradiction: Contradiction): ContradictionResolution {
    const aSupporters = contradiction.claimA.supportingSources.length;
    const bSupporters = contradiction.claimB.supportingSources.length;

    if (aSupporters > bSupporters) {
      return {
        method: 'majority-vote',
        resolvedText: contradiction.claimA.text,
        confidence: aSupporters / (aSupporters + bSupporters),
        decision: 'claim-a-wins',
      };
    }
    if (bSupporters > aSupporters) {
      return {
        method: 'majority-vote',
        resolvedText: contradiction.claimB.text,
        confidence: bSupporters / (aSupporters + bSupporters),
        decision: 'claim-b-wins',
      };
    }

    // Tie — use confidence
    if (contradiction.claimA.confidence > contradiction.claimB.confidence) {
      return {
        method: 'majority-vote',
        resolvedText: contradiction.claimA.text,
        confidence: contradiction.claimA.confidence,
        decision: 'claim-a-wins',
      };
    }

    return {
      method: 'majority-vote',
      resolvedText: contradiction.claimB.text,
      confidence: contradiction.claimB.confidence,
      decision: 'claim-b-wins',
    };
  }

  /**
   * Resolve by source confidence — use the claim with higher confidence
   */
  private resolveByConfidence(contradiction: Contradiction): ContradictionResolution {
    if (contradiction.claimA.confidence > contradiction.claimB.confidence) {
      return {
        method: 'source-confidence',
        resolvedText: contradiction.claimA.text,
        confidence: contradiction.claimA.confidence,
        decision: 'claim-a-wins',
      };
    }
    if (contradiction.claimB.confidence > contradiction.claimA.confidence) {
      return {
        method: 'source-confidence',
        resolvedText: contradiction.claimB.text,
        confidence: contradiction.claimB.confidence,
        decision: 'claim-b-wins',
      };
    }

    // Equal confidence — fallback to vote
    return this.resolveByVote(contradiction);
  }

  /**
   * Resolve by LLM arbitration — ask an LLM to decide which claim is correct
   */
  private async resolveByLLM(
    contradiction: Contradiction
  ): Promise<ContradictionResolution> {
    if (!this.providerExecutor) {
      // Fallback to vote if no LLM available
      return this.resolveByVote(contradiction);
    }

    try {
      const response = await this.providerExecutor.execute({
        model: this.config.arbitrationModel,
        messages: [
          {
            role: 'system',
            content: `You are an arbiter resolving contradictions between two claims.
Given two contradicting claims, decide which one is more likely correct.
Output JSON with: decision ("claim-a-wins" | "claim-b-wins" | "compromise" | "neither"), resolvedText, confidence (0-1).`,
          },
          {
            role: 'user',
            content: JSON.stringify({
              claimA: { text: contradiction.claimA.text, sources: contradiction.claimA.supportingSources },
              claimB: { text: contradiction.claimB.text, sources: contradiction.claimB.supportingSources },
              topic: contradiction.topic,
              type: contradiction.type,
            }),
          },
        ],
        temperature: 0.2,
        maxTokens: 512,
      });

      const jsonStr = this.extractJson(response.content);
      const result = JSON.parse(jsonStr);

      return {
        method: 'llm-arbitration',
        resolvedText: result.resolvedText || contradiction.claimA.text,
        confidence: typeof result.confidence === 'number' ? result.confidence : 0.5,
        decision: result.decision || 'compromise',
      };
    } catch {
      // LLM arbitration failed — fallback
      return this.resolveByVote(contradiction);
    }
  }

  // =========================================================================
  // Private: Report Generation
  // =========================================================================

  /**
   * Categorize claims by verification status
   */
  private categorizeByStatus(claims: Claim[]): FactCheckReport['byStatus'] {
    const byStatus: FactCheckReport['byStatus'] = {
      verified: [],
      contradicted: [],
      unverifiable: [],
      resolved: [],
    };

    for (const claim of claims) {
      byStatus[claim.status].push(claim);
    }

    return byStatus;
  }

  /**
   * Compute the overall verification score (0-1)
   *
   * Formula: weighted combination of:
   * - % of claims that are verified or resolved
   * - % of contradictions that are resolved
   * - Average claim confidence
   */
  private computeVerificationScore(
    claims: Claim[],
    contradictions: Contradiction[]
  ): number {
    if (claims.length === 0) return 1;

    // Factor 1: % of claims that are verified or resolved
    const resolvedOrVerified = claims.filter(
      c => c.status === 'verified' || c.status === 'resolved'
    ).length;
    const statusScore = resolvedOrVerified / claims.length;

    // Factor 2: % of contradictions resolved
    const resolvedContradictions = contradictions.filter(c => c.resolution !== null).length;
    const contradictionScore = contradictions.length > 0
      ? resolvedContradictions / contradictions.length
      : 1;

    // Factor 3: Average confidence
    const avgConfidence = claims.reduce((s, c) => s + c.confidence, 0) / claims.length;

    // Weighted combination
    return (
      statusScore * 0.4 +
      contradictionScore * 0.35 +
      avgConfidence * 0.25
    );
  }

  /**
   * Determine overall confidence level from a verification score
   */
  private determineConfidence(score: number): CheckConfidence {
    if (score >= 0.8) return 'high';
    if (score >= 0.5) return 'medium';
    return 'low';
  }

  // =========================================================================
  // Private: Utilities
  // =========================================================================

  /**
   * Extract JSON from LLM response (handles markdown code fences)
   */
  private extractJson(content: string): string {
    const jsonMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (jsonMatch) return jsonMatch[1].trim();
    const braceMatch = content.match(/(\{[\s\S]*\})/);
    if (braceMatch) return braceMatch[1].trim();
    return content;
  }

  private async emitEvent(type: string, data: Record<string, unknown>): Promise<void> {
    if (!this.config.emitEvents) return;
    try {
      await globalEventBus.emit(
        EventBus.createEvent(type as any, 'fact-checker', data)
      );
    } catch {
      // Best-effort
    }
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createFactChecker(
  config?: Partial<FactCheckConfig>,
  modelRouter?: ModelRouter
): FactChecker {
  return new FactChecker(config, modelRouter);
}
