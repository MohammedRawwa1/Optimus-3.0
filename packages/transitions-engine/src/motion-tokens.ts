/**
 * Motion Tokens — Adapted from transitions.dev-main/refine/server/motion-tokens.mjs
 *
 * The transitions.dev motion-token vocabulary. Defines standard durations,
 * scales, blurs, distances, and easing curves for UI transitions.
 * Provides deterministic refinement by snapping values to nearest tokens.
 */

import { EventBus, globalEventBus } from '@optimus/core';

// =============================================================================
// Token Definitions
// =============================================================================

export interface DurationToken {
  ms: number;
  name: string;
  usage: string;
}

export interface ScaleToken {
  v: number;
  name: string;
  usage: string;
}

export interface BlurToken {
  px: number;
  name: string;
  usage: string;
}

export interface DistanceToken {
  px: number;
  name: string;
  usage: string;
}

export interface TimingSuggestion {
  id: string;
  kind: 'duration' | 'easing' | 'scale' | 'blur' | 'distance' | 'replace';
  property: string;
  member?: string | null;
  title: string;
  from: string;
  to: string;
  patch: Record<string, unknown>;
  reason: string;
  reference?: string;
}

export interface TransitionTiming {
  property: string;
  durationMs: number;
  delayMs?: number;
  easing?: string;
  scale?: number;
  blur?: number;
  translate?: number;
  varName?: string;
  translateVarName?: string;
  hint?: string;
  member?: string;
}

export const DURATION_TOKENS: DurationToken[] = [
  { ms: 40, name: 'Stagger', usage: 'per-item stagger offset' },
  { ms: 80, name: 'Micro', usage: 'tooltip delay, shake segment, large stagger' },
  { ms: 150, name: 'Quick', usage: 'modal close, dropdown close, text swap, tooltip appear' },
  { ms: 250, name: 'Fast', usage: 'icon swap, dropdown open, modal open, tabs sliding, page slide' },
  { ms: 350, name: 'Medium', usage: 'panel close, toast close' },
  { ms: 400, name: 'Slow', usage: 'panel open, skeleton content reveal, input clear' },
  { ms: 500, name: 'Very slow', usage: 'emphasis, badge appear, text reveal, success check' },
];

export const SCALE_TOKENS: ScaleToken[] = [
  { v: 0.96, name: 'Large', usage: 'modal open / close' },
  { v: 0.97, name: 'Medium', usage: 'dropdown open' },
  { v: 0.98, name: 'Small', usage: 'tooltip open' },
  { v: 0.99, name: 'Tiny', usage: 'dropdown close' },
];

export const BLUR_TOKENS: BlurToken[] = [
  { px: 2, name: 'Small', usage: 'panel reveal, icon swap, text swap, skeleton reveal, number pop-in' },
  { px: 3, name: 'Medium', usage: 'page slide, text reveal' },
  { px: 8, name: 'Large', usage: 'success check open' },
];

export const DISTANCE_TOKENS: DistanceToken[] = [
  { px: 4, name: 'Micro', usage: 'text swap' },
  { px: 6, name: 'Small', usage: 'error shake (small segment)' },
  { px: 8, name: 'Base', usage: 'badge diagonal reveal, page slide, error shake (large segment)' },
  { px: 12, name: 'Medium', usage: 'text reveal' },
  { px: 30, name: 'Large', usage: 'check badge appear' },
];

/** The transitions.dev default ease-out */
export const SMOOTH_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)';

/** Token easings that are already on-grid and should be left alone */
const TOKEN_EASINGS = new Set([
  SMOOTH_OUT.replace(/\s+/g, '').toLowerCase(),
  'ease-in-out',
  'ease-out',
  'linear',
  'cubic-bezier(0.34,1.36,0.64,1)',
  'cubic-bezier(0.34,3.85,0.64,1)',
]);

// =============================================================================
// Nearest Token Lookups
// =============================================================================

function nearestDuration(ms: number): { token: DurationToken; delta: number } {
  let best = DURATION_TOKENS[0];
  let bestDelta = Infinity;
  for (const t of DURATION_TOKENS) {
    const d = Math.abs(t.ms - ms);
    if (d < bestDelta) { bestDelta = d; best = t; }
  }
  return { token: best, delta: bestDelta };
}

function nearestScale(v: number): { token: ScaleToken; delta: number } {
  let best = SCALE_TOKENS[0];
  let bestDelta = Infinity;
  for (const t of SCALE_TOKENS) {
    const d = Math.abs(t.v - v);
    if (d < bestDelta) { bestDelta = d; best = t; }
  }
  return { token: best, delta: bestDelta };
}

function nearestBlur(px: number): { token: BlurToken; delta: number } {
  let best = BLUR_TOKENS[0];
  let bestDelta = Infinity;
  for (const t of BLUR_TOKENS) {
    const d = Math.abs(t.px - px);
    if (d < bestDelta) { bestDelta = d; best = t; }
  }
  return { token: best, delta: bestDelta };
}

function nearestDistance(px: number): { token: DistanceToken; delta: number } {
  let best = DISTANCE_TOKENS[0];
  let bestDelta = Infinity;
  for (const t of DISTANCE_TOKENS) {
    const d = Math.abs(t.px - px);
    if (d < bestDelta) { bestDelta = d; best = t; }
  }
  return { token: best, delta: bestDelta };
}

// =============================================================================
// Usage-aware Token Picking
// =============================================================================

function norm(s: string): string {
  return String(s || '').toLowerCase();
}

function pickScaleByUsage(hint: string): ScaleToken | null {
  const h = norm(hint);
  if (!h) return null;
  const isClose = /clos/.test(h);
  if (/\bmodal\b|\bdialog\b|\blightbox\b/.test(h)) return SCALE_TOKENS.find(t => t.v === 0.96) || null;
  if (/\btooltip\b|\btip\b|\bpopover\b/.test(h)) return SCALE_TOKENS.find(t => t.v === 0.98) || null;
  if (/\bdropdown\b|drop-down|\bmenu\b|\bselect\b|\bcombobox\b|\bcaret\b/.test(h))
    return SCALE_TOKENS.find(t => t.v === (isClose ? 0.99 : 0.97)) || null;
  return null;
}

function pickBlurByUsage(hint: string): BlurToken | null {
  const h = norm(hint);
  if (!h) return null;
  if (/success|check/.test(h)) return BLUR_TOKENS.find(t => t.px === 8) || null;
  if (/\bpage\b|\bslide\b/.test(h)) return BLUR_TOKENS.find(t => t.px === 3) || null;
  if (/text/.test(h) && /reveal/.test(h)) return BLUR_TOKENS.find(t => t.px === 3) || null;
  if (/panel|icon|swap|skeleton|number|digit|reveal/.test(h)) return BLUR_TOKENS.find(t => t.px === 2) || null;
  return null;
}

function pickDistanceByUsage(hint: string): DistanceToken | null {
  const h = norm(hint);
  if (!h) return null;
  if (/success|check|badge.*appear|appear.*badge/.test(h)) return DISTANCE_TOKENS.find(t => t.px === 30) || null;
  if (/text/.test(h) && /reveal/.test(h)) return DISTANCE_TOKENS.find(t => t.px === 12) || null;
  if (/\bpage\b|\bslide\b|\bbadge\b|\bnotification\b/.test(h)) return DISTANCE_TOKENS.find(t => t.px === 8) || null;
  if (/shake|error|invalid/.test(h)) return DISTANCE_TOKENS.find(t => t.px === 6) || null;
  if (/text/.test(h) && /swap/.test(h)) return DISTANCE_TOKENS.find(t => t.px === 4) || null;
  return null;
}

function shouldRefineEasing(easing: string | undefined): boolean {
  const n = String(easing || '').replace(/\s+/g, '').toLowerCase();
  if (!n) return false;
  if (TOKEN_EASINGS.has(n)) return false;
  return n === 'ease' || n === 'ease-in' || n.startsWith('cubic-bezier') || n.startsWith('linear(');
}

// =============================================================================
// Refine Engine
// =============================================================================

/**
 * Produce token-alignment suggestions for a list of property timings.
 * Mirrors the deterministic refine behavior from transitions.dev.
 */
export function refineTimings(
  timings: TransitionTiming[],
  ctx?: { label?: string; selector?: string; phase?: string }
): TimingSuggestion[] {
  const suggestions: TimingSuggestion[] = [];
  if (!Array.isArray(timings)) return suggestions;

  const c = ctx || {};
  const blurByMember = new Map<string, { member: string | null; hint: string; sawBlur: boolean; varName: string | null }>();

  for (const t of timings) {
    const prop = t.property || 'all';
    const hint = [c.label, c.selector, c.phase, t.hint, t.property, t.member].filter(Boolean).join(' ');
    const memberKey = t.member || '__all__';

    if (!blurByMember.has(memberKey)) {
      blurByMember.set(memberKey, { member: t.member || null, hint, sawBlur: false, varName: null });
    }
    const bm = blurByMember.get(memberKey)!;
    bm.hint = [bm.hint, hint].filter(Boolean).join(' ');
    if (t.varName && (!bm.varName || prop === 'filter')) bm.varName = t.varName;

    // Duration → nearest token
    if (Number.isFinite(t.durationMs)) {
      const { token, delta } = nearestDuration(t.durationMs);
      if (delta > 10) {
        suggestions.push({
          id: `${prop}-duration`,
          kind: 'duration',
          property: prop,
          member: t.member || null,
          title: `Duration → ${token.name}`,
          from: `${t.durationMs}ms`,
          to: `${token.ms}ms`,
          patch: { property: prop, durationMs: token.ms, ...(t.member ? { member: t.member } : {}) },
          reason: `${token.name} (${token.ms}ms) is the closest motion token — used for ${token.usage}. ${t.durationMs}ms is off-grid.`,
        });
      }
    }

    // Easing → smooth ease out
    if (shouldRefineEasing(t.easing)) {
      suggestions.push({
        id: `${prop}-easing`,
        kind: 'easing',
        property: prop,
        member: t.member || null,
        title: 'Easing → Smooth ease out',
        from: t.easing!,
        to: SMOOTH_OUT,
        patch: { property: prop, easing: SMOOTH_OUT, ...(t.member ? { member: t.member } : {}) },
        reason: `"${t.easing}" is a generic curve. The transitions.dev standard ease-out reads more intentional on opens, closes, slides, and resizes.`,
      });
    }

    // Scale
    if (Number.isFinite(t.scale) && Math.abs(t.scale! - 1) > 1e-4) {
      const usageToken = pickScaleByUsage(hint);
      const { token: near, delta } = nearestScale(t.scale!);
      const token = usageToken || near;
      if (token && (usageToken || delta > 5e-3) && Math.abs(token.v - t.scale!) > 1e-4) {
        suggestions.push({
          id: `${prop}-scale`,
          kind: 'scale',
          property: prop,
          member: t.member || null,
          title: `Scale → ${token.name}`,
          from: String(t.scale),
          to: String(token.v),
          patch: { property: prop, scale: token.v, ...(t.varName ? { varName: t.varName } : {}), ...(t.member ? { member: t.member } : {}) },
          reason: `${token.name} (${token.v}) is the transitions.dev scale token for ${token.usage}. ${t.scale} is ${usageToken ? 'off the usage token' : 'off-grid'}.`,
        });
      }
    }

    // Blur
    if (Number.isFinite(t.blur) && t.blur! > 1e-4) {
      bm.sawBlur = true;
      const usageToken = pickBlurByUsage(hint);
      const { token: near, delta } = nearestBlur(t.blur!);
      const token = usageToken || near;
      if (token && (usageToken || delta > 0.5) && Math.abs(token.px - t.blur!) > 1e-4) {
        suggestions.push({
          id: `${prop}-blur`,
          kind: 'blur',
          property: prop,
          member: t.member || null,
          title: `Blur → ${token.name}`,
          from: `${t.blur}px`,
          to: `${token.px}px`,
          patch: { property: prop, blur: token.px, ...(t.varName ? { varName: t.varName } : {}), ...(t.member ? { member: t.member } : {}) },
          reason: `${token.name} (${token.px}px) is the transitions.dev blur token for ${token.usage}. ${t.blur}px is ${usageToken ? 'off the usage token' : 'off-grid'}.`,
        });
      }
    }

    // Translate distance
    if (Number.isFinite(t.translate) && Math.abs(t.translate!) > 1e-4) {
      const dist = Math.abs(t.translate!);
      const usageToken = pickDistanceByUsage(hint);
      const { token: near, delta } = nearestDistance(dist);
      const token = usageToken || near;
      if (token && (usageToken || delta > 1) && Math.abs(token.px - dist) > 1e-4) {
        suggestions.push({
          id: `${prop}-distance`,
          kind: 'distance',
          property: prop,
          member: t.member || null,
          title: `Distance → ${token.name}`,
          from: `${dist}px`,
          to: `${token.px}px`,
          patch: { property: prop, translate: token.px, ...(t.translateVarName ? { translateVarName: t.translateVarName } : {}), ...(t.member ? { member: t.member } : {}) },
          reason: `${token.name} (${token.px}px) is the transitions.dev distance token for ${token.usage}. ${dist}px is ${usageToken ? 'off the usage token' : 'off-grid'}.`,
        });
      }
    }
  }

  // Missing-blur detection
  for (const [, info] of blurByMember) {
    if (info.sawBlur) continue;
    const token = pickBlurByUsage(info.hint);
    if (!token) continue;
    suggestions.push({
      id: `${info.member || '__all__'}-blur-add`,
      kind: 'blur',
      property: 'filter',
      member: info.member,
      title: `Blur → ${token.name}`,
      from: '0px',
      to: `${token.px}px`,
      patch: { property: 'filter', blur: token.px, ...(info.varName ? { varName: info.varName } : {}), ...(info.member ? { member: info.member } : {}) },
      reason: `${token.name} (${token.px}px) is the transitions.dev blur token for ${token.usage}. This transition currently has no blur.`,
    });
  }

  return suggestions;
}

/**
 * Infer the usage type from a label or selector string.
 */
export function inferUsage(label: string = '', selector: string = ''): string {
  const s = `${label} ${selector}`.toLowerCase();
  if (/modal|dialog/.test(s)) return 'modal';
  if (/dropdown|menu|popover/.test(s)) return 'dropdown';
  if (/tooltip/.test(s)) return 'tooltip';
  if (/badge|notification/.test(s)) return 'badge';
  if (/accordion|collapse/.test(s)) return 'accordion';
  if (/panel|drawer|sidebar/.test(s)) return 'panel';
  if (/toast/.test(s)) return 'toast';
  if (/tab/.test(s)) return 'tabs';
  if (/shake|error|invalid/.test(s)) return 'shake';
  if (/skeleton|shimmer/.test(s)) return 'skeleton';
  if (/icon/.test(s)) return 'icon';
  if (/resize|width|height|size/.test(s)) return 'resize';
  if (/color|background|theme/.test(s)) return 'color';
  if (/opacity|fade/.test(s)) return 'fade';
  if (/transform|slide|translate/.test(s)) return 'slide';
  return 'generic';
}

/**
 * Get token stats
 */
export function getTokenStats(): { durations: number; scales: number; blurs: number; distances: number } {
  return {
    durations: DURATION_TOKENS.length,
    scales: SCALE_TOKENS.length,
    blurs: BLUR_TOKENS.length,
    distances: DISTANCE_TOKENS.length,
  };
}
