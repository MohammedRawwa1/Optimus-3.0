/**
 * Token Budget Manager — Token counting and budget enforcement
 *
 * Adapted from free-claude-code-main/api/handlers/token_count.py.
 * Provides token estimation, budget tracking, and enforcement
 * for LLM calls across the agent framework.
 */

// =============================================================================
// Types
// =============================================================================

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface BudgetConfig {
  maxTokensPerMinute: number;
  maxTokensPerHour: number;
  maxTokensPerDay: number;
  warnThreshold: number;  // 0.0 - 1.0, triggers warning at this usage level
}

export interface BudgetState {
  currentMinute: number;
  currentHour: number;
  currentDay: number;
  minuteStart: number;
  hourStart: number;
  dayStart: number;
  totalAllTime: number;
  warnings: string[];
}

const DEFAULT_BUDGET: BudgetConfig = {
  maxTokensPerMinute: 100000,
  maxTokensPerHour: 2000000,
  maxTokensPerDay: 10000000,
  warnThreshold: 0.8,
};

// Rough estimation: ~4 chars per token for English text
const CHARS_PER_TOKEN = 4;

// =============================================================================
// Token Counter
// =============================================================================

export class TokenCounter {
  private state: BudgetState;
  private config: BudgetConfig;
  private usageHistory: TokenUsage[] = [];
  private maxHistory: number;

  constructor(config?: Partial<BudgetConfig>, maxHistory = 1000) {
    this.config = { ...DEFAULT_BUDGET, ...config };
    this.maxHistory = maxHistory;
    const now = Date.now();
    this.state = {
      currentMinute: 0,
      currentHour: 0,
      currentDay: 0,
      minuteStart: now,
      hourStart: now,
      dayStart: now,
      totalAllTime: 0,
      warnings: [],
    };
  }

  /**
   * Estimate token count from text
   */
  estimateTokens(text: string): number {
    if (!text) return 0;
    return Math.ceil(text.length / CHARS_PER_TOKEN);
  }

  /**
   * Estimate tokens for a message list
   */
  estimateMessagesTokens(messages: Array<{ role: string; content: string }>): number {
    let total = 0;
    for (const msg of messages) {
      // Base overhead per message (~4 tokens for role + formatting)
      total += 4;
      total += this.estimateTokens(msg.content);
    }
    // Add ~2 tokens for the overall request formatting
    return total + 2;
  }

  /**
   * Record token usage and check budgets
   */
  recordUsage(usage: TokenUsage): BudgetState {
    this.usageHistory.push(usage);
    if (this.usageHistory.length > this.maxHistory) this.usageHistory.shift();

    const now = Date.now();
    this.state.totalAllTime += usage.totalTokens;

    // Reset rolling windows
    if (now - this.state.minuteStart > 60000) {
      this.state.currentMinute = 0;
      this.state.minuteStart = now;
    }
    if (now - this.state.hourStart > 3600000) {
      this.state.currentHour = 0;
      this.state.hourStart = now;
    }
    if (now - this.state.dayStart > 86400000) {
      this.state.currentDay = 0;
      this.state.dayStart = now;
    }

    this.state.currentMinute += usage.totalTokens;
    this.state.currentHour += usage.totalTokens;
    this.state.currentDay += usage.totalTokens;

    // Check thresholds and issue warnings
    this.state.warnings = [];
    const minuteRatio = this.state.currentMinute / this.config.maxTokensPerMinute;
    const hourRatio = this.state.currentHour / this.config.maxTokensPerHour;
    const dayRatio = this.state.currentDay / this.config.maxTokensPerDay;

    if (minuteRatio > this.config.warnThreshold) {
      this.state.warnings.push(`Minute budget ${(minuteRatio * 100).toFixed(0)}% used`);
    }
    if (hourRatio > this.config.warnThreshold) {
      this.state.warnings.push(`Hour budget ${(hourRatio * 100).toFixed(0)}% used`);
    }
    if (dayRatio > this.config.warnThreshold) {
      this.state.warnings.push(`Day budget ${(dayRatio * 100).toFixed(0)}% used`);
    }

    return { ...this.state };
  }

  /**
   * Check if we can use tokens without exceeding budget
   */
  canUseTokens(estimatedTokens: number): { allowed: boolean; reason?: string } {
    const wouldBe = {
      minute: this.state.currentMinute + estimatedTokens,
      hour: this.state.currentHour + estimatedTokens,
      day: this.state.currentDay + estimatedTokens,
    };

    if (wouldBe.minute > this.config.maxTokensPerMinute) {
      return { allowed: false, reason: 'Exceeds per-minute token budget' };
    }
    if (wouldBe.hour > this.config.maxTokensPerHour) {
      return { allowed: false, reason: 'Exceeds per-hour token budget' };
    }
    if (wouldBe.day > this.config.maxTokensPerDay) {
      return { allowed: false, reason: 'Exceeds per-day token budget' };
    }

    return { allowed: true };
  }

  /**
   * Get current budget state
   */
  getState(): BudgetState {
    return { ...this.state };
  }

  /**
   * Get usage history
   */
  getHistory(): TokenUsage[] {
    return [...this.usageHistory];
  }

  /**
   * Get budget config
   */
  getConfig(): BudgetConfig {
    return { ...this.config };
  }

  /**
   * Reset budget counters
   */
  reset(): void {
    const now = Date.now();
    this.state.currentMinute = 0;
    this.state.currentHour = 0;
    this.state.currentDay = 0;
    this.state.minuteStart = now;
    this.state.hourStart = now;
    this.state.dayStart = now;
    this.state.warnings = [];
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createTokenCounter(config?: Partial<BudgetConfig>): TokenCounter {
  return new TokenCounter(config);
}
