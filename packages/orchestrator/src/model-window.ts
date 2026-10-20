/**
 * Model context windows and the adaptive input-token budget.
 *
 * The bug this fixes is easy to
 * ship and hard to notice: the agent loop trims its input to a fixed
 * `agent_input_token_budget` (6000) for *every* model, so a 128K model silently
 * uses 5% of its window while a small local model is the only one that is
 * actually served what it asked for. The fix derives the budget from the
 * model's discovered window when the user has *not* set an explicit cap, and
 * honours an explicit cap exactly.
 *
 * Two contracts are load-bearing and deliberately value-based rather than
 * presence-based:
 *
 *   - The **default value is the "auto" sentinel**. Settings-save paths
 *     materialise every default into config, so a persisted 6000 has to read
 *     as auto, not as a deliberate cap. `budgetIsExplicit` therefore keys off
 *     the *value*, not whether a key exists.
 *   - An **unknown window stays conservative**. If the provider never reported a
 *     context length, we do not scale off a guessed fallback — that is how a
 *     prompt gets silently truncated by the server.
 */

/** Reference default: what a model with no known window gets. */
export const DEFAULT_INPUT_TOKEN_BUDGET = 6000;
/** Fraction of the window the input budget may occupy. */
export const BUDGET_HEADROOM = 0.85;
/** Ceiling for an auto-derived budget, so a 1M model is not sent a pathological prompt. */
export const BUDGET_HARD_MAX = 200_000;

/**
 * Known context windows, by lowercase model-name prefix. Longest prefix wins,
 * so `gpt-4o-mini` and `gpt-4o` can differ. Numbers are the *usable* input
 * window, not the marketing figure.
 */
export const MODEL_CONTEXT_WINDOWS: Record<string, number> = {
  // Hosted
  'gpt-4.1': 1_000_000,
  'gpt-4o': 128_000,
  'gpt-4-turbo': 128_000,
  'gpt-4-32k': 32_768,
  'gpt-4': 8_192,
  'gpt-3.5': 16_385,
  'o1': 200_000,
  'o3': 200_000,
  'o4': 200_000,
  'claude-3-5': 200_000,
  'claude-3-7': 200_000,
  'claude-3': 200_000,
  'claude-2': 100_000,
  'claude': 200_000,
  'gemini-1.5': 1_000_000,
  'gemini-2': 1_000_000,
  'gemini': 1_000_000,
  'mistral-large': 128_000,
  'command-r': 128_000,
  'deepseek-chat': 64_000,
  'deepseek-reasoner': 64_000,
  'deepseek': 64_000,
  'qwen-max': 32_768,

  // Local / self-hosted
  'llama3.1': 131_072,
  'llama-3.1': 131_072,
  'llama3.2': 131_072,
  'llama-3.2': 131_072,
  'llama3': 8_192,
  'llama-3': 8_192,
  'llama2': 4_096,
  'llama': 4_096,
  'qwen2.5': 32_768,
  'qwen2': 32_768,
  'qwen': 32_768,
  'mixtral': 32_768,
  'mistral-nemo': 128_000,
  'mistral': 32_768,
  'codestral': 32_768,
  'gemma2': 8_192,
  'gemma': 8_192,
  'phi-3': 128_000,
  'phi3': 128_000,
  'phi4': 16_384,
  'phi': 4_096,
  'command-r7b': 128_000,
  'yi': 32_768,
  'vicuna': 4_096,
  'nous-hermes': 32_768,
};

export interface ResolveWindowOptions {
  /** Context length reported by the provider/Ollama `/api/show`. 0 = unknown. */
  discovered?: number;
  /** Override the built-in table (tests, or a user-managed catalogue). */
  registry?: Record<string, number>;
}

/**
 * Resolve a model's context window. A discovered value always wins; otherwise
 * the longest matching registry prefix; otherwise 0 (unknown, stay conservative).
 */
export function resolveModelWindow(model: string, options: ResolveWindowOptions = {}): number {
  const discovered = Number(options.discovered ?? 0);
  if (Number.isFinite(discovered) && discovered > 0) return Math.floor(discovered);

  const registry = options.registry ?? MODEL_CONTEXT_WINDOWS;
  const key = (model || '').toLowerCase().replace(/^[^/]*\//, ''); // drop "ollama/" etc.
  let best = 0;
  let bestLength = 0;
  for (const [prefix, length] of Object.entries(registry)) {
    if (key.startsWith(prefix) && prefix.length > bestLength) {
      best = length;
      bestLength = prefix.length;
    }
  }
  return best;
}

/**
 * Whether a configured budget is a deliberate cap. The default is the "auto"
 * sentinel, so only a NON-default positive value counts as explicit — a
 * materialised default must still read as auto.
 */
export function budgetIsExplicit(configured: number, options: { default?: number } = {}): boolean {
  const value = Number(configured) || 0;
  return value > 0 && value !== (options.default ?? DEFAULT_INPUT_TOKEN_BUDGET);
}

export interface InputBudgetInput {
  /** Value read from settings. May be the materialised default. */
  configured: number;
  /** The model's window. 0 when unknown. */
  contextLength: number;
  /** True only when the user set a non-default budget. */
  explicit: boolean;
  default?: number;
  headroom?: number;
  hardMax?: number;
}

/**
 * The effective soft input-token budget.
 *
 * Rules:
 *   - An explicit budget is honoured exactly, clamped to the window only when
 *     the window is known — the user's deliberate choice wins, and `hardMax`
 *     is an auto-budget ceiling only.
 *   - Otherwise (auto) scale to `headroom` of the window, capped at `hardMax`.
 *   - Unknown window (contextLength <= 0) → the conservative default; never
 *     scale off a guessed fallback.
 */
export function computeInputTokenBudget(input: InputBudgetInput): number {
  const configured = Number(input.configured) || 0;
  const contextLength = Number(input.contextLength) || 0;
  const fallback = input.default ?? DEFAULT_INPUT_TOKEN_BUDGET;
  const headroom = input.headroom ?? BUDGET_HEADROOM;
  const hardMax = input.hardMax ?? BUDGET_HARD_MAX;

  if (input.explicit && configured > 0) {
    return contextLength > 0 ? Math.min(configured, contextLength) : configured;
  }
  if (contextLength > 0) {
    const scaled = Math.floor(contextLength * headroom);
    return Math.max(1, Math.min(scaled, hardMax));
  }
  return configured > 0 ? configured : fallback;
}

export interface AdaptBudgetInput {
  model: string;
  /** Budget read from settings (may be the materialised default). */
  configuredBudget: number;
  /** Window reported by the provider, 0 when unknown. */
  discoveredContextLength?: number;
  /** Force the explicit/auto decision instead of deriving it from the value. */
  explicit?: boolean;
  registry?: Record<string, number>;
  default?: number;
  headroom?: number;
  hardMax?: number;
}

export interface AdaptedBudget {
  budget: number;
  contextLength: number;
  explicit: boolean;
  /** 'explicit' | 'window' | 'default' — how the number was derived. */
  source: 'explicit' | 'window' | 'default';
}

/**
 * Resolve the model's window and derive the effective budget in one call — the
 * shape the agent loop actually needs each turn.
 */
export function adaptInputTokenBudget(input: AdaptBudgetInput): AdaptedBudget {
  const contextLength = resolveModelWindow(input.model, {
    ...(input.discoveredContextLength !== undefined ? { discovered: input.discoveredContextLength } : {}),
    ...(input.registry ? { registry: input.registry } : {}),
  });
  const explicit = input.explicit ?? budgetIsExplicit(input.configuredBudget, {
    ...(input.default !== undefined ? { default: input.default } : {}),
  });
  const budget = computeInputTokenBudget({
    configured: input.configuredBudget,
    contextLength,
    explicit,
    ...(input.default !== undefined ? { default: input.default } : {}),
    ...(input.headroom !== undefined ? { headroom: input.headroom } : {}),
    ...(input.hardMax !== undefined ? { hardMax: input.hardMax } : {}),
  });
  const source: AdaptedBudget['source'] = explicit ? 'explicit' : contextLength > 0 ? 'window' : 'default';
  return { budget, contextLength, explicit, source };
}
