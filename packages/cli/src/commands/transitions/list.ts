/**
 * CLI: transitions list — List available transition recipes
 *
 * Adapted from transitions.dev-main CLI tooling.
 * Uses getRecipes() from @optimus/transitions-engine as single source of truth.
 */

import { getRecipes } from '@optimus/transitions-engine';

const RECIPE_DESCRIPTIONS: Record<string, string> = {
  'card-resize': 'Smooth width/height changes on layout state change',
  'number-pop-in': 'Animated number/digit updates',
  'notification-badge': 'Small dot/badge appears on trigger',
  'text-states-swap': 'Text content cross-fade in place',
  'menu-dropdown': 'Anchored surface grows from trigger',
  'modal': 'Centered dialog scales up/down',
  'panel-reveal': 'Surface slides in with cross-blur',
  'page-slide': 'Slide between views',
  'icon-swap': 'Cross-fade icons in same slot',
  'success-check': 'Checkmark celebration animation',
  'avatar-hover': 'Hover lift in horizontal stack',
  'error-shake': 'Invalid-input shake animation',
  'input-clear': 'Clearing text field animation',
  'skeleton-reveal': 'Placeholder pulses then swaps to content',
  'shimmer-text': 'In-progress/text shimmer',
  'tabs-sliding': 'Moving highlight across options',
  'tooltip': 'Delayed fade+scale in, instant out',
  'texts-reveal': 'Staggered blurred rise of text lines',
  'card-tilt': '3D tilt toward pointer',
  'plus-menu-morph': 'Circular trigger becomes menu surface',
  'accordion': 'Collapsible body grows/shrinks',
};

export const TRANSITIONS_COMMANDS = {
  list: {
    description: 'List all available transitions.dev UI transition recipes',
    usage: 'mimo transitions list',
    handler: async (_args?: Record<string, unknown>) => {
      const engineRecipes = getRecipes();

      const output = [''];
      output.push('┌────────────────────────┬─────────────────────────────────────────────┐');
      output.push('│ Recipe                 │ Description                                 │');
      output.push('├────────────────────────┼─────────────────────────────────────────────┤');

      for (const r of engineRecipes) {
        const name = r.id.padEnd(23);
        const desc = RECIPE_DESCRIPTIONS[r.id] || r.title;
        output.push(`│ ${name}│ ${desc.padEnd(43)} │`);
      }

      output.push('└────────────────────────┴─────────────────────────────────────────────┘');
      output.push(`\n  ${engineRecipes.length} transitions.dev recipes available`);
      output.push('  Use: mimo transitions apply <recipe> --selector ".my-element"');

      return output.join('\n');
    },
  },

  apply: {
    description: 'Apply a transitions.dev recipe to CSS',
    usage: 'mimo transitions apply <recipe-name> [--selector ".class"]',
    handler: async (args: Record<string, unknown>) => {
      const recipeName = (args._ as string[])?.[0] || (args.recipe as string) || 'card-resize';
      const selector = (args.selector as string) || '.t-transition';

      return [
        `\n  Applying transition: ${recipeName}`,
        `  Selector: ${selector}`,
        '',
        '  To add this transition to your project:',
        '',
        `  1. Add class "${selector.replace(/^[.#]/, '')}" to your HTML element`,
        '  2. Add the CSS from the transitions.dev recipe documentation',
        '  3. Toggle a state class (.is-open, .is-active) to trigger',
        '',
        '  For full recipe details, visit: https://transitions.dev',
        '',
        '  Or use the @optimus/transitions-engine package:',
        '  > import { refineTimings } from "@optimus/transitions-engine"',
        '',
      ].join('\n');
    },
  },

  refine: {
    description: 'Run the refine agent to optimize CSS transitions',
    usage: 'mimo transitions refine [--selector ".class"]',
    handler: async (args: Record<string, unknown>) => {
      const selector = (args.selector as string) || '*';
      return [
        '\n  Running transitions.dev refine agent...',
        `  Scanning: ${selector}`,
        '',
        '  The refine agent analyzes CSS transitions and suggests:',
        '  • Motion token alignment (durations, easing)',
        '  • Recipe replacements (replace hand-rolled with transitions.dev)',
        '  • Missing blur/scale/distance detection',
        '',
        '  Use the @optimus/transitions-engine programmatic API for full control:',
        '  > import { scanTransitions, smallRefine, replaceRefine } from "@optimus/transitions-engine"',
        '',
      ].join('\n');
    },
  },
};

export function getTransitionsHelp(): string {
  return [
    '\n  🎬 transitions — UI animation recipes from transitions.dev',
    '',
    '  Commands:',
    '    list         List all available transition recipes',
    '    apply        Apply a transition recipe to your CSS',
    '    refine       Run the refine agent to optimize transitions',
    '',
    '  Examples:',
    '    mimo transitions list',
    '    mimo transitions apply modal',
    '    mimo transitions refine --selector ".my-component"',
    '',
  ].join('\n');
}
