/**
 * Transitions.dev Skill Registration — Adapted from transitions.dev-main
 *
 * 27+ UI component transition recipes for CSS animations.
 * Covers card resize, modals, dropdowns, tooltips, accordions, tabs, and more.
 */

import { SkillRegistry, SkillDefinition } from '../../skill-registry.js';

const TRANSITIONS_DEV_SKILL: SkillDefinition = {
  name: 'transitions-dev',
  description: 'Apply transitions.dev UI animation recipes — professional CSS transitions for modals, dropdowns, tooltips, panels, accordions, tabs, skeletons, icon swaps, text reveals, error shakes, success checks, card tilts, plus-menu morphs, avatar hovers, input clears, shimmer text, and more. Use whenever building UI with animations.',
  version: '1.0.0',
  author: 'MIMO 2.6 (from transitions.dev)',
  dependencies: [],
  tags: ['css', 'transitions', 'animations', 'ui', 'motion', 'ux', 'frontend'],
  content: `## Transitions.dev Skill
Apply professional UI transitions from the transitions.dev library:

### Core Transitions
- **Card resize** — Smooth width/height changes on layout state changes
- **Number pop-in** — Animated number/digit updates
- **Notification badge** — Small dot/badge appears on trigger
- **Text states swap** — Text content changes in place with cross-fade
- **Menu dropdown** — Anchored surface grows from trigger
- **Modal open/close** — Centered dialog scales up, soft scale-down on close
- **Panel reveal** — Surface slides in with cross-blur
- **Icon swap** — Two icons cross-fade in same slot
- **Success check** — Checkmark celebration with fade+rotate+bob+stroke-draw
- **Error shake** — Invalid-input shake animation
- **Skeleton reveal** — Placeholder pulses then swaps to real content
- **Shimmer text** — In-progress/text shimmer animation
- **Tabs sliding** — Moving highlight across segmented options
- **Tooltip open/close** — Delayed fade+scale in, instant out
- **Accordion expand** — Collapsible body grows/shrinks in height
- **Card hover tilt** — 3D tilt toward pointer

### Motion Tokens
Use the transitions.dev motion token vocabulary:
- Durations: Stagger (40ms), Micro (80ms), Quick (150ms), Fast (250ms), Medium (350ms), Slow (400ms), Very slow (500ms)
- Easing: Smooth ease-out: cubic-bezier(0.22, 1, 0.36, 1)
- Scales: Large (0.96), Medium (0.97), Small (0.98), Tiny (0.99)
- Blur: Small (2px), Medium (3px), Large (8px)
- Distances: Micro (4px), Small (6px), Base (8px), Medium (12px), Large (30px)`,
  entryPoint: 'transitions-dev:apply',
};

const TRANSITIONS_POLISH_SKILL: SkillDefinition = {
  name: 'transitions-polish',
  description: 'Advanced CSS transition polish rules — open/close asymmetry, hover in/out patterns, stagger and delay rules, and distance guidance for refining UI animations to transitions.dev quality standards.',
  version: '1.0.0',
  author: 'MIMO 2.6 (from transitions.dev)',
  dependencies: [],
  tags: ['css', 'transitions', 'polish', 'refinement', 'animation', 'motion'],
  content: `## Transitions Polish Skill
Advanced animation refinement rules:

### Open/Close Asymmetry
- Opens should be slower (250ms), closes faster (150ms)
- This creates a sense of purpose — entrances feel deliberate, exits feel responsive

### Hover In/Out
- Hover in: 150ms (quick, feels responsive)
- Hover out: 250ms (slower, feels smooth when leaving)
- Tooltip hover: 300ms delay before showing (avoids flicker)

### Stagger & Delay
- List items: 40ms stagger per item
- Grid items: 80ms stagger
- Sequential reveals: 150ms between groups

### Distance Guidance
- Small moves (<10px): 150ms
- Medium moves (10-50px): 250ms
- Large moves (>50px): 400ms`,
  entryPoint: 'transitions-polish:refine',
};

export function registerTransitionsDevSkill(registry: SkillRegistry): void {
  registry.register(TRANSITIONS_DEV_SKILL);
  registry.register(TRANSITIONS_POLISH_SKILL);
}

export { TRANSITIONS_DEV_SKILL, TRANSITIONS_POLISH_SKILL };
