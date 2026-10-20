/**
 * Refine Agent — Adapted from transitions.dev-main/refine/server
 *
 * UI transition refinement agent. Scans CSS transitions, infers usage,
 * applies motion token corrections, and recommends transitions.dev recipes.
 */

import { EventBus, globalEventBus } from '@optimus/core';
import { refineTimings, inferUsage, TransitionTiming, TimingSuggestion, DURATION_TOKENS, SCALE_TOKENS, BLUR_TOKENS, DISTANCE_TOKENS, SMOOTH_OUT } from './motion-tokens.js';

// =============================================================================
// Types
// =============================================================================

export interface RefineRequest {
  kind?: 'scan' | 'apply' | 'small' | 'replace' | 'both';
  refineType?: 'small' | 'replace' | 'both';
  label?: string;
  selector?: string;
  timings?: TransitionTiming[];
  phases?: { phase: string; timings?: TransitionTiming[] }[];
  raw?: { selector?: string; label?: string; cssRules?: string[]; timings?: TransitionTiming[] }[];
  component?: string;
  changes?: { property: string; from?: Record<string, unknown>; to?: Record<string, unknown> }[];
  url?: string;
  scope?: 'single' | 'all';
  transitions?: { transitionId: string; label?: string; selector?: string; timings?: TransitionTiming[]; phases?: { phase: string }[] }[];
}

export interface ScanResult {
  groups: TransitionGroup[];
  summary: string;
}

export interface TransitionGroup {
  id: string;
  label: string;
  component: string | null;
  phases: TransitionPhase[];
}

export interface TransitionPhase {
  id: string;
  phase: string;
  label: string;
  members: TransitionMember[];
}

export interface TransitionMember {
  id: string;
  label: string;
  selector: string;
  toState?: string;
  propertyTimings: TransitionTiming[];
}

export interface RefineResult {
  suggestions: TimingSuggestion[];
  summary: string;
}

export interface ApplyResult {
  applied: boolean;
  summary: string;
}

// =============================================================================
// Recipe Definitions
// =============================================================================

interface Recipe {
  id: string;
  file: string;
  title: string;
  match: RegExp;
}

const RECIPES: Recipe[] = [
  { id: 'card-resize', file: '01-card-resize.md', title: 'Card resize', match: /resize|width|height|size/ },
  { id: 'number-pop-in', file: '02-number-pop-in.md', title: 'Number pop-in', match: /number|digit|count/ },
  { id: 'notification-badge', file: '03-notification-badge.md', title: 'Notification badge', match: /badge|notification/ },
  { id: 'text-states-swap', file: '04-text-states-swap.md', title: 'Text states swap', match: /text.*swap|label.*change/ },
  { id: 'menu-dropdown', file: '05-menu-dropdown.md', title: 'Menu dropdown', match: /dropdown|menu|popover/ },
  { id: 'modal', file: '06-modal.md', title: 'Modal open/close', match: /modal|dialog/ },
  { id: 'panel-reveal', file: '07-panel-reveal.md', title: 'Panel reveal', match: /panel|drawer|sidebar/ },
  { id: 'page-slide', file: '08-page-side-by-side.md', title: 'Page side-by-side', match: /page.*slide|slide.*page/ },
  { id: 'icon-swap', file: '09-icon-swap.md', title: 'Icon swap', match: /icon/ },
  { id: 'success-check', file: '10-success-check.md', title: 'Success check', match: /success|checkmark|celebration/ },
  { id: 'avatar-hover', file: '11-avatar-group-hover.md', title: 'Avatar group hover', match: /avatar|hover.*stack/ },
  { id: 'error-shake', file: '12-error-state-shake.md', title: 'Error shake', match: /shake|error|invalid/ },
  { id: 'input-clear', file: '13-input-clear-dissolve.md', title: 'Input clear dissolve', match: /input.*clear|field.*clear/ },
  { id: 'skeleton-reveal', file: '14-skeleton-reveal.md', title: 'Skeleton loader', match: /skeleton|shimmer|loading/ },
  { id: 'shimmer-text', file: '15-shimmer-text.md', title: 'Shimmer text', match: /shimmer.*text|thinking.*text/ },
  { id: 'tabs-sliding', file: '16-tabs-sliding.md', title: 'Tabs sliding', match: /tab/ },
  { id: 'tooltip', file: '17-tooltip.md', title: 'Tooltip', match: /tooltip/ },
  { id: 'texts-reveal', file: '18-texts-reveal.md', title: 'Texts reveal', match: /text.*reveal|stagger.*reveal/ },
  { id: 'card-tilt', file: '19-card-tilt.md', title: 'Card hover tilt', match: /card.*tilt|3d.*tilt|hover.*tilt/ },
  { id: 'plus-menu-morph', file: '20-plus-menu-morph.md', title: 'Plus to menu morph', match: /morph|plus.*menu|circular.*trigger/ },
  { id: 'accordion', file: '21-accordion.md', title: 'Accordion', match: /accordion|collapse/ },
];

// =============================================================================
// Scanner
// =============================================================================

function parseTransitionDecl(text: string): TransitionTiming[] {
  const out: TransitionTiming[] = [];
  const re = /([\w-]+)\s+(\d+(?:\.\d+)?)(ms|s)(?:\s+([\w().,-]+))?(?:\s+(\d+(?:\.\d+)?)(ms|s))?/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    let ms = parseFloat(m[2]);
    if (m[3] === 's') ms *= 1000;
    let delay = 0;
    if (m[5]) {
      delay = parseFloat(m[5]);
      if (m[6] === 's') delay *= 1000;
    }
    out.push({
      property: m[1],
      durationMs: Math.round(ms),
      delayMs: Math.round(delay),
      easing: m[4] || 'ease',
    });
  }
  return out;
}

function slug(s: string): string {
  return String(s || 'item')
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase() || 'item';
}

function detectPhase(selector: string): string | null {
  const s = String(selector || '').toLowerCase();
  if (/closing|close|hide|exit|leave/.test(s)) return 'close';
  if (/open|show|enter|visible|is-active/.test(s)) return 'open';
  return null;
}

/**
 * Scan raw CSS rules and group them into components with phases
 */
export function scanTransitions(request: RefineRequest): ScanResult {
  const raw = request.raw || [];
  const groupMap = new Map<string, {
    id: string;
    label: string;
    component: string | null;
    phases: Map<string, TransitionPhase>;
  }>();

  for (const entry of raw) {
    const sel = entry.selector || entry.label || 'unknown';
    const baseKey = sel.split(/[\s>+~]/).pop()?.replace(/^[.#]/, '') || slug(entry.label || '');
    const groupId = slug(baseKey.split('-')[0] || baseKey);
    const groupLabel = groupId.charAt(0).toUpperCase() + groupId.slice(1);

    if (!groupMap.has(groupId)) {
      groupMap.set(groupId, {
        id: groupId,
        label: groupLabel,
        component: request.url || null,
        phases: new Map(),
      });
    }
    const group = groupMap.get(groupId)!;
    const rules = entry.cssRules || [];
    const currentTimings = entry.timings || [];

    if (rules.length) {
      for (const rule of rules) {
        const phaseHint = detectPhase(rule) || 'open';
        const phaseId = `${groupId}:${phaseHint}`;
        if (!group.phases.has(phaseId)) {
          group.phases.set(phaseId, {
            id: phaseId,
            phase: phaseHint,
            label: phaseHint === 'close' ? 'Close' : 'Open',
            members: [],
          });
        }
        const timings = parseTransitionDecl(rule);
        const memberTimings = timings.length ? timings : currentTimings;
        group.phases.get(phaseId)!.members.push({
          id: slug(entry.label || sel),
          label: entry.label || sel,
          selector: sel,
          toState: phaseHint === 'close' ? '.is-closing' : '.is-open',
          propertyTimings: memberTimings.map(t => ({ ...t })),
        });
      }
    } else {
      const phaseId = `${groupId}:open`;
      if (!group.phases.has(phaseId)) {
        group.phases.set(phaseId, {
          id: phaseId,
          phase: 'open',
          label: 'Open',
          members: [],
        });
      }
      group.phases.get(phaseId)!.members.push({
        id: slug(entry.label || sel),
        label: entry.label || sel,
        selector: sel,
        propertyTimings: currentTimings.map(t => ({ ...t })),
      });
    }
  }

  const groups: TransitionGroup[] = [...groupMap.values()].map(g => ({
    id: g.id,
    label: g.label,
    component: g.component,
    phases: [...g.phases.values()],
  }));

  globalEventBus.emit(
    EventBus.createEvent('system:info', 'refine-agent', {
      action: 'scan',
      groupCount: groups.length,
      summary: groups.length ? `Grouped into ${groups.length} component(s)` : 'Could not group transitions',
    })
  );

  return {
    groups,
    summary: groups.length ? `Grouped into ${groups.length} component(s).` : 'Could not group transitions.',
  };
}

// =============================================================================
// Small Refine (Token tweaks)
// =============================================================================

/**
 * Small refine — propose motion-token tweaks only
 */
export function smallRefine(request: RefineRequest): RefineResult {
  const usage = inferUsage(request.label, request.selector);
  const timings = request.timings || [];
  const suggestions = refineTimings(timings, { label: request.label, selector: request.selector });

  return {
    suggestions,
    summary: suggestions.length
      ? `Nudged ${suggestions.length} value(s) toward motion tokens.`
      : 'Already aligned to motion tokens.',
  };
}

// =============================================================================
// Replace Refine (Recipe selection)
// =============================================================================

function pickRecipe(request: RefineRequest): Recipe | null {
  const s = `${request.label || ''} ${request.selector || ''}`.toLowerCase();
  for (const r of RECIPES) {
    if (r.match.test(s)) return r;
  }
  return null;
}

/**
 * Replace refine — propose a whole-transition replacement recipe
 */
export function replaceRefine(request: RefineRequest): RefineResult {
  const recipe = pickRecipe(request);
  if (!recipe) {
    return { suggestions: [], summary: 'No matching transitions.dev recipe for this usage.' };
  }

  const prop = request.timings?.[0]?.property || 'all';
  const phases = Array.isArray(request.phases) ? request.phases.filter(p => p?.phase) : [];
  const hasOpenClose = phases.some(p => p.phase === 'open') && phases.some(p => p.phase === 'close');

  const basePatch: Record<string, unknown> = {
    property: prop,
    durationMs: 250,
    easing: SMOOTH_OUT,
  };

  const suggestion: TimingSuggestion = {
    id: `replace-${recipe.id}`,
    kind: 'replace',
    property: prop,
    title: `Replace with ${recipe.title}`,
    from: 'hand-rolled transition',
    to: `transitions.dev · ${recipe.title}`,
    patch: basePatch,
    reference: `recipes/${recipe.file}`,
    reason: `Usage matches ${recipe.title}. See ${recipe.file} for full structure.`,
  };

  if (hasOpenClose) {
    (suggestion as any).patches = [
      { ...basePatch, durationMs: 250, phase: 'open' },
      { ...basePatch, durationMs: 150, phase: 'close', easing: SMOOTH_OUT },
    ];
  }

  return {
    suggestions: [suggestion],
    summary: `Suggested ${recipe.title} recipe.`,
  };
}

// =============================================================================
// Both Refine (Token tweaks + recipe)
// =============================================================================

/**
 * Both refine — produce both token tweaks and recipe suggestions
 */
export function bothRefine(request: RefineRequest): RefineResult {
  const tokenSuggestions = refineTimings(request.timings || [], { label: request.label, selector: request.selector });
  const recipeResult = replaceRefine(request);

  const allSuggestions = [
    ...tokenSuggestions,
    ...recipeResult.suggestions,
  ];

  return {
    suggestions: allSuggestions,
    summary: [
      tokenSuggestions.length ? `${tokenSuggestions.length} token tweak(s)` : '',
      recipeResult.suggestions.length ? `${recipeResult.suggestions.length} recipe(s)` : '',
    ].filter(Boolean).join(' + ') || 'No refinements needed.',
  };
}

// =============================================================================
// Main Refine Dispatcher
// =============================================================================

/**
 * Main refine entry point — dispatches to the correct refine strategy
 */
export function refine(request: RefineRequest): RefineResult {
  const kind = request.refineType || request.kind || 'small';

  globalEventBus.emit(
    EventBus.createEvent('system:info', 'refine-agent', {
      action: 'refine',
      kind,
      label: request.label,
      selector: request.selector,
    })
  );

  switch (kind) {
    case 'replace':
      return replaceRefine(request);
    case 'both':
      return bothRefine(request);
    case 'scan':
      return { suggestions: [], summary: 'Use scanTransitions() for scanning.' };
    default:
      return smallRefine(request);
  }
}

/**
 * Get available recipes
 */
export function getRecipes(): Recipe[] {
  return [...RECIPES];
}
