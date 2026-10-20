/**
 * Q-Learning Router — Reinforcement Learning Agent Routing
 *
 * Adapted from ruflo-main/v3/@claude-flow/cli/src/ruvector/q-learning-router.ts.
 * Uses reinforcement learning to optimize task routing decisions based on
 * historical performance. Features LRU caching, exponential epsilon decay,
 * prioritized experience replay, and feature-hashed state representation.
 */

// ============================================================================
// Types
// ============================================================================

export interface QLearningRouterConfig {
  /** Learning rate — default 0.1 */
  learningRate: number;
  /** Discount factor — default 0.99 */
  gamma: number;
  /** Initial exploration rate — default 1.0 */
  explorationInitial: number;
  /** Final exploration rate — default 0.01 */
  explorationFinal: number;
  /** Exploration decay steps — default 10000 */
  explorationDecay: number;
  /** Decay type — default 'exponential' */
  explorationDecayType: 'linear' | 'exponential' | 'cosine';
  /** Maximum states in Q-table — default 10000 */
  maxStates: number;
  /** Number of routes/actions — default 8 */
  numActions: number;
  /** Replay buffer size — default 1000 */
  replayBufferSize: number;
  /** Mini-batch size for replay — default 32 */
  replayBatchSize: number;
  /** Enable experience replay — default true */
  enableReplay: boolean;
  /** Route cache size — default 256 */
  cacheSize: number;
  /** Cache TTL in ms — default 300000 (5 min) */
  cacheTTL: number;
  /** State space dimensionality — default 64 */
  stateSpaceDim: number;
}

export interface RouteDecision {
  route: string;
  confidence: number;
  qValues: number[];
  explored: boolean;
  alternatives: Array<{ route: string; score: number }>;
}

interface QEntry {
  qValues: Float32Array;
  visits: number;
  lastUpdate: number;
}

interface Experience {
  stateKey: string;
  actionIdx: number;
  reward: number;
  nextStateKey: string | null;
  priority: number;
}

interface CacheEntry {
  decision: RouteDecision;
  timestamp: number;
  hits: number;
}

// ============================================================================
// Constants
// ============================================================================

const ROUTE_NAMES = [
  'coordinator',
  'alpha',
  'beta',
  'gamma',
  'delta',
  'epsilon',
  'zeta',
  'eta',
];

const FEATURE_KEYWORDS = [
  'implement', 'code', 'write', 'create', 'build', 'develop',
  'test', 'spec', 'coverage', 'unit', 'integration', 'e2e',
  'review', 'check', 'audit', 'analyze', 'inspect',
  'architect', 'design', 'structure', 'pattern', 'system',
  'research', 'investigate', 'explore', 'find', 'search',
  'optimize', 'performance', 'speed', 'memory', 'improve',
  'debug', 'fix', 'bug', 'error', 'issue', 'problem',
  'document', 'docs', 'readme', 'comment', 'explain',
];

const DEFAULT_CONFIG: QLearningRouterConfig = {
  learningRate: 0.1,
  gamma: 0.99,
  explorationInitial: 1.0,
  explorationFinal: 0.01,
  explorationDecay: 10000,
  explorationDecayType: 'exponential',
  maxStates: 10000,
  numActions: 8,
  replayBufferSize: 1000,
  replayBatchSize: 32,
  enableReplay: true,
  cacheSize: 256,
  cacheTTL: 300000,
  stateSpaceDim: 64,
};

// ============================================================================
// Q-Learning Router
// ============================================================================

export class QLearningRouter {
  private config: QLearningRouterConfig;
  private qTable: Map<string, QEntry> = new Map();
  private epsilon: number;
  private stepCount = 0;
  private updateCount = 0;
  private avgTDError = 0;

  // Experience replay buffer
  private replayBuffer: Experience[] = [];
  private replayBufferIdx = 0;
  private totalExperiences = 0;

  // LRU route cache
  private routeCache: Map<string, CacheEntry> = new Map();
  private cacheOrder: string[] = [];
  private cacheHits = 0;
  private cacheMisses = 0;

  // Feature hash cache
  private featureHashCache: Map<string, Float32Array> = new Map();

  constructor(config?: Partial<QLearningRouterConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.epsilon = this.config.explorationInitial;
  }

  /**
   * Route a task based on context. Uses LRU cache for repeated patterns.
   */
  route(taskContext: string, explore = true): RouteDecision {
    const stateKey = this.hashStateOptimized(taskContext);

    // Check cache (exploitation only)
    if (!explore) {
      const cached = this.getCached(stateKey);
      if (cached) {
        this.cacheHits++;
        return cached;
      }
      this.cacheMisses++;
    }

    const shouldExplore = explore && Math.random() < this.epsilon;
    let actionIdx: number;
    let qValues: number[];

    if (shouldExplore) {
      actionIdx = Math.floor(Math.random() * this.config.numActions);
      qValues = this.getQValues(stateKey);
    } else {
      qValues = this.getQValues(stateKey);
      actionIdx = this.argmax(qValues);
    }

    const confidence = this.softmaxConfidence(qValues, actionIdx);
    const alternatives = ROUTE_NAMES.map((route, idx) => ({ route, score: qValues[idx] }))
      .sort((a, b) => b.score - a.score)
      .slice(1, 4);

    const decision: RouteDecision = {
      route: ROUTE_NAMES[actionIdx] || 'coordinator',
      confidence,
      qValues,
      explored: shouldExplore,
      alternatives,
    };

    if (!shouldExplore) {
      this.cacheRoute(stateKey, decision);
    }

    return decision;
  }

  /**
   * Update Q-values based on feedback with experience replay.
   */
  update(taskContext: string, action: string, reward: number, nextContext?: string): number {
    const stateKey = this.hashStateOptimized(taskContext);
    const actionIdx = ROUTE_NAMES.indexOf(action);
    if (actionIdx === -1) return 0;

    const nextStateKey = nextContext ? this.hashStateOptimized(nextContext) : null;

    // Store in replay buffer
    if (this.config.enableReplay) {
      this.replayBuffer.push({
        stateKey,
        actionIdx,
        reward,
        nextStateKey,
        priority: Math.abs(reward) + 0.1,
      });
      if (this.replayBuffer.length > this.config.replayBufferSize) {
        this.replayBuffer.shift();
      }
      this.totalExperiences++;
    }

    // Direct update
    const tdError = this.updateQValue(stateKey, actionIdx, reward, nextStateKey);
    this.invalidateCacheEntry(stateKey);

    // Experience replay
    if (this.config.enableReplay && this.replayBuffer.length >= this.config.replayBatchSize) {
      this.experienceReplay();
    }

    // Decay epsilon
    this.stepCount++;
    this.epsilon = this.calculateEpsilon();

    // Prune Q-table
    if (this.qTable.size > this.config.maxStates) {
      this.pruneQTable();
    }

    this.updateCount++;
    this.avgTDError =
      (this.avgTDError * (this.updateCount - 1) + Math.abs(tdError)) / this.updateCount;

    if (this.updateCount % 50 === 0) {
      this.invalidateCache();
    }

    return tdError;
  }

  /** Get router statistics */
  getStats(): Record<string, number> {
    const cacheHitRate =
      this.cacheHits + this.cacheMisses > 0
        ? this.cacheHits / (this.cacheHits + this.cacheMisses)
        : 0;
    return {
      updateCount: this.updateCount,
      qTableSize: this.qTable.size,
      epsilon: this.epsilon,
      avgTDError: this.avgTDError,
      stepCount: this.stepCount,
      cacheSize: this.routeCache.size,
      cacheHits: this.cacheHits,
      cacheMisses: this.cacheMisses,
      cacheHitRate,
      replayBufferSize: this.replayBuffer.length,
      totalExperiences: this.totalExperiences,
      featureHashCacheSize: this.featureHashCache.size,
    };
  }

  /** Reset all learned data */
  reset(): void {
    this.qTable.clear();
    this.epsilon = this.config.explorationInitial;
    this.stepCount = 0;
    this.updateCount = 0;
    this.avgTDError = 0;
    this.replayBuffer = [];
    this.replayBufferIdx = 0;
    this.totalExperiences = 0;
    this.routeCache.clear();
    this.cacheOrder = [];
    this.cacheHits = 0;
    this.cacheMisses = 0;
    this.featureHashCache.clear();
  }

  /** Export Q-table for persistence */
  export(): Record<string, { qValues: number[]; visits: number }> {
    const result: Record<string, { qValues: number[]; visits: number }> = {};
    for (const [key, entry] of this.qTable) {
      result[key] = { qValues: Array.from(entry.qValues), visits: entry.visits };
    }
    return result;
  }

  /** Import Q-table from persistence */
  import(data: Record<string, { qValues: number[]; visits: number }>): void {
    this.qTable.clear();
    for (const [key, entry] of Object.entries(data)) {
      this.qTable.set(key, {
        qValues: new Float32Array(entry.qValues),
        visits: entry.visits,
        lastUpdate: Date.now(),
      });
    }
  }

  /** Public state-key encoder for testing */
  getStateKey(context: string): string {
    return this.hashStateOptimized(context);
  }

  // ============================================================================
  // Private
  // ============================================================================

  private updateQValue(
    stateKey: string,
    actionIdx: number,
    reward: number,
    nextStateKey: string | null
  ): number {
    const entry = this.getOrCreateEntry(stateKey);
    const currentQ = entry.qValues[actionIdx];
    let targetQ: number;

    if (nextStateKey) {
      const nextQValues = this.getQValues(nextStateKey);
      targetQ = reward + this.config.gamma * Math.max(...nextQValues);
    } else {
      targetQ = reward;
    }

    const tdError = targetQ - currentQ;
    entry.qValues[actionIdx] += this.config.learningRate * tdError;
    entry.visits++;
    entry.lastUpdate = Date.now();

    return tdError;
  }

  private experienceReplay(): void {
    const batch = this.samplePrioritizedBatch(this.config.replayBatchSize);
    for (const exp of batch) {
      const tdError = this.updateQValue(exp.stateKey, exp.actionIdx, exp.reward, exp.nextStateKey);
      exp.priority = Math.abs(tdError) + 0.01;
    }
  }

  private samplePrioritizedBatch(batchSize: number): Experience[] {
    const totalPriority = this.replayBuffer.reduce((sum, exp) => sum + exp.priority, 0);
    const batch: Experience[] = [];
    const selected = new Set<number>();

    while (batch.length < batchSize && selected.size < this.replayBuffer.length) {
      let threshold = Math.random() * totalPriority;
      let cumSum = 0;
      for (let i = 0; i < this.replayBuffer.length; i++) {
        if (selected.has(i)) continue;
        cumSum += this.replayBuffer[i].priority;
        if (cumSum >= threshold) {
          batch.push(this.replayBuffer[i]);
          selected.add(i);
          break;
        }
      }
    }
    return batch;
  }

  private calculateEpsilon(): number {
    const { explorationInitial, explorationFinal, explorationDecay, explorationDecayType } =
      this.config;
    const progress = Math.min(this.stepCount / explorationDecay, 1.0);

    switch (explorationDecayType) {
      case 'linear':
        return explorationFinal + (explorationInitial - explorationFinal) * (1 - progress);
      case 'exponential': {
        const decayRate =
          -Math.log(explorationFinal / (explorationInitial + 1e-8)) / explorationDecay;
        return (
          explorationFinal +
          (explorationInitial - explorationFinal) * Math.exp(-decayRate * this.stepCount)
        );
      }
      case 'cosine':
        return (
          explorationFinal +
          (explorationInitial - explorationFinal) * 0.5 * (1 + Math.cos(Math.PI * progress))
        );
      default:
        return Math.max(explorationFinal, explorationInitial - this.stepCount / explorationDecay);
    }
  }

  private getCached(stateKey: string): RouteDecision | null {
    const entry = this.routeCache.get(stateKey);
    if (!entry) return null;
    if (Date.now() - entry.timestamp > this.config.cacheTTL) {
      this.routeCache.delete(stateKey);
      this.cacheOrder = this.cacheOrder.filter((k) => k !== stateKey);
      return null;
    }
    this.cacheOrder = this.cacheOrder.filter((k) => k !== stateKey);
    this.cacheOrder.push(stateKey);
    entry.hits++;
    return entry.decision;
  }

  private cacheRoute(stateKey: string, decision: RouteDecision): void {
    while (this.routeCache.size >= this.config.cacheSize && this.cacheOrder.length > 0) {
      const oldest = this.cacheOrder.shift();
      if (oldest) this.routeCache.delete(oldest);
    }
    this.routeCache.set(stateKey, { decision, timestamp: Date.now(), hits: 0 });
    this.cacheOrder.push(stateKey);
  }

  private invalidateCache(): void {
    this.routeCache.clear();
    this.cacheOrder = [];
  }

  private invalidateCacheEntry(stateKey: string): void {
    if (this.routeCache.delete(stateKey)) {
      this.cacheOrder = this.cacheOrder.filter((k) => k !== stateKey);
    }
  }

  private hashStateOptimized(context: string): string {
    if (this.featureHashCache.has(context)) {
      return this.featureVectorToKey(this.featureHashCache.get(context)!);
    }
    const features = this.extractFeatures(context);
    if (this.featureHashCache.size < 1000) {
      this.featureHashCache.set(context, features);
    }
    return this.featureVectorToKey(features);
  }

  private extractFeatures(context: string): Float32Array {
    const features = new Float32Array(this.config.stateSpaceDim);
    const lower = context.toLowerCase();
    const words = lower.split(/\s+/);

    // Keywords (features 0-31)
    for (let i = 0; i < FEATURE_KEYWORDS.length && i < 32; i++) {
      if (lower.includes(FEATURE_KEYWORDS[i])) features[i] = 1.0;
    }

    // Length buckets (features 32-39)
    const lenBucket = Math.min(Math.floor(context.length / 50), 7);
    features[32 + lenBucket] = 1.0;

    // Word count buckets (features 40-47)
    const wordBucket = Math.min(Math.floor(words.length / 5), 7);
    features[40 + wordBucket] = 1.0;

    // Extension hints (features 48-55)
    const exts = ['.ts', '.js', '.py', '.go', '.rs', '.md', '.json', '.tsx'];
    for (let i = 0; i < exts.length; i++) {
      if (lower.includes(exts[i])) features[48 + i] = 1.0;
    }

    // N-gram hash (features 56-63)
    for (let i = 0; i < words.length - 1 && i < 8; i++) {
      const bigram = `${words[i]}_${words[i + 1]}`;
      const hash = this.murmurhash3(bigram) % 8;
      features[56 + hash] += 0.25;
    }

    // Normalize
    let norm = 0;
    for (let i = 0; i < features.length; i++) norm += features[i] * features[i];
    norm = Math.sqrt(norm) || 1;
    for (let i = 0; i < features.length; i++) features[i] /= norm;

    return features;
  }

  private featureVectorToKey(features: Float32Array): string {
    // Quantize features into 4-bit groups, then FNV-1a hash
    const quantized: number[] = [];
    for (let i = 0; i < features.length; i += 4) {
      let bucket = 0;
      for (let j = 0; j < 4 && i + j < features.length; j++) {
        if (features[i + j] > 0.25) bucket |= 1 << j;
      }
      quantized.push(bucket);
    }
    let hash = 0x811c9dc5 | 0;
    for (let i = 0; i < quantized.length; i++) {
      hash ^= quantized[i] & 0xff;
      hash = Math.imul(hash, 0x01000193);
    }
    return `fstate_${(hash >>> 0).toString(36)}`;
  }

  private murmurhash3(str: string): number {
    let h1 = 0xdeadbeef;
    const c1 = 0xcc9e2d51;
    const c2 = 0x1b873593;
    for (let i = 0; i < str.length; i++) {
      let k1 = str.charCodeAt(i);
      k1 = Math.imul(k1, c1);
      k1 = (k1 << 15) | (k1 >>> 17);
      k1 = Math.imul(k1, c2);
      h1 ^= k1;
      h1 = (h1 << 13) | (h1 >>> 19);
      h1 = Math.imul(h1, 5) + 0xe6546b64;
    }
    h1 ^= str.length;
    h1 ^= h1 >>> 16;
    h1 = Math.imul(h1, 0x85ebca6b);
    h1 ^= h1 >>> 13;
    h1 = Math.imul(h1, 0xc2b2ae35);
    h1 ^= h1 >>> 16;
    return h1 >>> 0;
  }

  private getQValues(stateKey: string): number[] {
    const entry = this.qTable.get(stateKey);
    if (!entry) return new Array(this.config.numActions).fill(0);
    return Array.from(entry.qValues);
  }

  private getOrCreateEntry(stateKey: string): QEntry {
    let entry = this.qTable.get(stateKey);
    if (!entry) {
      entry = {
        qValues: new Float32Array(this.config.numActions),
        visits: 0,
        lastUpdate: Date.now(),
      };
      this.qTable.set(stateKey, entry);
    }
    return entry;
  }

  private argmax(values: number[]): number {
    let maxIdx = 0;
    let maxVal = values[0];
    for (let i = 1; i < values.length; i++) {
      if (values[i] > maxVal) {
        maxVal = values[i];
        maxIdx = i;
      }
    }
    return maxIdx;
  }

  private softmaxConfidence(qValues: number[], actionIdx: number): number {
    const maxQ = Math.max(...qValues);
    const expValues = qValues.map((q) => Math.exp(q - maxQ));
    const sumExp = expValues.reduce((a, b) => a + b, 0);
    return expValues[actionIdx] / sumExp;
  }

  private pruneQTable(): void {
    const entries = Array.from(this.qTable.entries()).sort(
      (a, b) => a[1].lastUpdate - b[1].lastUpdate
    );
    const toRemove = entries.length - Math.floor(this.config.maxStates * 0.8);
    for (let i = 0; i < toRemove; i++) {
      this.qTable.delete(entries[i][0]);
    }
  }
}

// Factory
export function createQLearningRouter(config?: Partial<QLearningRouterConfig>): QLearningRouter {
  return new QLearningRouter(config);
}
