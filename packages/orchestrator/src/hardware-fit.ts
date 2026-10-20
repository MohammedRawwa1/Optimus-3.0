/**
 * Hardware Fit — rank models against the machine that will host them.
 *
 * Estimate the VRAM a model needs for
 * a given quantization, then filter and order candidate models by what actually
 * fits. The estimate is deliberately conservative and transparent — weights +
 * a fixed runtime overhead + a KV-cache term proportional to context length —
 * rather than a black box.
 */

export interface HardwareInfo {
  /** Usable GPU VRAM in GB (0 for CPU-only). */
  vramGb: number;
  /** System RAM in GB. */
  ramGb: number;
  gpuCount?: number;
}

export interface ModelSpec {
  id: string;
  /** Parameter count in billions. */
  paramsB: number;
  /** Quantization label, e.g. fp16, int8, q4_k_m. Default fp16. */
  quant?: string;
  /** Catalog value for required VRAM in GB; overrides the estimate when set. */
  vramGb?: number;
  contextLen?: number;
}

/** Bits per weight for common quantization labels. */
export function bitsPerParam(quant?: string): number {
  const q = (quant ?? 'fp16').toLowerCase();
  if (q === 'fp32') return 32;
  if (q === 'fp16' || q === 'bf16' || q === 'half') return 16;
  if (q === 'int8' || q === 'q8' || q === 'q8_0') return 8;
  if (q === 'q6' || q === 'q6_k') return 6;
  if (q === 'q5' || q === 'q5_k_m' || q === 'q5_k_s') return 5;
  if (q === 'q4' || q === 'q4_k_m' || q === 'q4_k_s' || q === 'awq' || q === 'gptq') return 4;
  return 16;
}

/** Estimated VRAM (GB) required to serve a model at a quantization. */
export function estimateVramGb(model: ModelSpec): number {
  if (typeof model.vramGb === 'number') return model.vramGb;
  const weights = (model.paramsB * bitsPerParam(model.quant)) / 8;
  const overhead = 1; // runtime + activations
  const kvCache = ((model.contextLen ?? 4096) / 8192) * (model.paramsB >= 30 ? 2 : 0.75);
  return Math.round((weights + overhead + kvCache) * 10) / 10;
}

export interface RankedModel {
  model: ModelSpec;
  requiredVramGb: number;
  fits: boolean;
  /** Higher is better among models that fit; -1 when it does not fit. */
  score: number;
  reason?: string;
}

export interface RankOptions {
  /** Reserve this much VRAM for other processes. Default 1 GB. */
  reserveVramGb?: number;
  /** Allow CPU inference using RAM when VRAM is insufficient. Default false. */
  allowCpuOffload?: boolean;
}

/**
 * Rank models for a host: fitting models first (largest first), then the rest
 * with the reason they do not fit. Deterministic.
 */
export function rankModels(models: ModelSpec[], hardware: HardwareInfo, options: RankOptions = {}): RankedModel[] {
  const reserve = options.reserveVramGb ?? 1;
  const availableVram = hardware.vramGb - reserve;

  const ranked: RankedModel[] = models.map((model) => {
    const required = estimateVramGb(model);
    const fitsVram = required <= availableVram;
    if (fitsVram) {
      return { model, requiredVramGb: required, fits: true, score: model.paramsB };
    }
    if (options.allowCpuOffload && required <= hardware.ramGb - 2) {
      return { model, requiredVramGb: required, fits: true, score: model.paramsB * 0.5, reason: 'CPU offload (slower)' };
    }
    return {
      model,
      requiredVramGb: required,
      fits: false,
      score: -1,
      reason: `needs ~${required} GB VRAM, ${Math.max(0, Math.round(availableVram * 10) / 10)} GB available`,
    };
  });

  return ranked.sort((a, b) => b.score - a.score || a.requiredVramGb - b.requiredVramGb);
}

/** The best-fitting model, if any. */
export function bestFit(models: ModelSpec[], hardware: HardwareInfo, options?: RankOptions): ModelSpec | undefined {
  const first = rankModels(models, hardware, options).find((r) => r.fits);
  return first?.model;
}

/**
 * Quantization preference, best quality first. `recommendServe` picks the
 * highest-quality quantization of the best-fitting model that actually fits.
 */
export const QUANT_PREFERENCE = ['fp16', 'int8', 'q8_0', 'q6_k', 'q5_k_m', 'q4_k_m'] as const;

export interface ServeRecommendation {
  model: ModelSpec;
  quant: string;
  requiredVramGb: number;
  fits: boolean;
  reason?: string;
}

/**
 * Recommend what to serve on this host: the best-fitting model at the highest
 * quantization that fits. Returns `undefined` when nothing fits — callers fail
 * closed rather than serving a model that will OOM.
 */
export function recommendServe(
  models: ModelSpec[],
  hardware: HardwareInfo,
  options: RankOptions = {},
): ServeRecommendation | undefined {
  const ranked = rankModels(models, hardware, options);
  const reserve = options.reserveVramGb ?? 1;
  const availableVram = hardware.vramGb - reserve;

  for (const r of ranked) {
    if (!r.fits) continue;
    for (const quant of QUANT_PREFERENCE) {
      const candidate: ModelSpec = { ...r.model, quant };
      const vram = estimateVramGb(candidate);
      if (vram <= availableVram) {
        return { model: candidate, quant, requiredVramGb: vram, fits: true };
      }
    }
    // No quantization fits VRAM. Honour CPU offload when allowed and it fits RAM.
    if (options.allowCpuOffload) {
      const quant = 'q4_k_m';
      const candidate: ModelSpec = { ...r.model, quant };
      const vram = estimateVramGb(candidate);
      return { model: candidate, quant, requiredVramGb: vram, fits: true, reason: 'CPU offload (slower)' };
    }
  }

  return undefined;
}
