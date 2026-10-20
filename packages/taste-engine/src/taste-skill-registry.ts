/**
 * Taste Skill Registry — Adapted from taste-skill-main
 *
 * Complete registry of 13 premium design and frontend skills for
 * brand identity, UI architecture, motion design, and code quality.
 *
 * Full SKILL.md content is also available on disk at:
 * packages/taste-engine/skills/<name>/SKILL.md
 */

import { SkillRegistry, SkillDefinition } from '@optimus/skills-engine';

const TASTE_SKILLS: SkillDefinition[] = [
  {
    name: 'brandkit',
    description: 'Premium brand-kit image generation for creating high-end brand-guidelines boards, logo systems, identity decks, and visual-world presentations. Trained for minimalist, cinematic, editorial, dark-tech, luxury, cultural, security, gaming, developer-tool, and consumer-app brand systems.',
    version: '1.0.0',
    author: 'MIMO Taste — adapted from taste-skill-main',
    dependencies: [],
    tags: ['design', 'brand', 'logo', 'identity', 'premium', 'visual'],
    content: `## Brandkit

Create a complete brand world in one image. Elite brand identity art direction for premium brand-kit images.

### Core Principles
- A premium brand kit is not decoration — it is a visual argument for why the brand exists
- Every board must answer: What does this brand represent? What is the core metaphor? How does the logo express that? How does the system scale? Why is it ownable?

### Default Output
- 3×3 grid on a dark or light presentation canvas with strong gutters and clean alignment
- Panels: Logo Cover, Logo Construction, Digital Application, Brand Essence, Color System, Typography, Physical Application, Image Direction, System Detail

### 6 Visual Modes
1. Dark Developer/Builder — near-black, monospace accents, terminal windows
2. Dark Product/Operator — black/dark red, glowing UI chips, card systems
3. Dark Nature/Calm System — deep green, misty landscapes, soft overlays
4. Dark Security — black/navy, shield forms, radar lines
5. Light Editorial/Compliance — warm ivory, paper texture, seals
6. Luxury/Beauty/Fashion — ivory/stone, serif wordmark, paper grain

### Logo Generation Standard
Simple, memorable, symbolic, scalable, ownable. Use 5 methods: Monogram + Meaning, Product Action, Metaphor Fusion, Negative Space, Construction Geometry.`,
    entryPoint: 'taste:brandkit',
  },
  {
    name: 'industrial-brutalist-ui',
    description: 'Raw mechanical interfaces fusing Swiss typographic print with military terminal aesthetics. Rigid grids, extreme type scale contrast, utilitarian color, analog degradation effects. For data-heavy dashboards, portfolios, or editorial sites.',
    version: '1.0.0',
    author: 'MIMO Taste — adapted from taste-skill-main',
    dependencies: [],
    tags: ['design', 'ui', 'brutalist', 'industrial', 'typography', 'dark'],
    content: `## Industrial Brutalism & Tactical Telemetry UI

Architect web interfaces synthesizing mid-century Swiss Typographic design, industrial manufacturing manuals, and retro-futuristic aerospace/military terminal interfaces.

### 2 Visual Archetypes (Pick ONE)
1. **Swiss Industrial Print**: High-contrast light mode, heavy sans-serif, unforgiving structural grids, primary red accent
2. **Tactical Telemetry & CRT Terminal**: Dark mode exclusive, monospaced typography, ASCII framing, phosphor glow, scanlines

### Typographic Architecture
- **Macro-Typography**: Neo-Grotesque/Heavy Sans-Serif (Neue Haas Grotesk, Inter Extra Bold) — fluid scaling, negative tracking, compressed leading
- **Micro-Typography**: Monospace (JetBrains Mono, IBM Plex Mono) — generous tracking, uppercase only

### Color System
- **Swiss Print**: #F4F4F0 background, #050505 foreground, #E61919 accent
- **Tactical**: #0A0A0A background, #EAEAEA foreground, #E61919 accent, optional #4AF626 terminal green

### Layout
Strict CSS Grid, visible compartmentalization with 1px solid borders, bimodal density (extreme data density vs vast negative space), zero border-radius.`,
    entryPoint: 'taste:industrial-brutalist-ui',
  },
  {
    name: 'gpt-taste',
    description: 'Elite UX/UI & Advanced GSAP Motion Engineer. Enforces Python-driven true randomization for layout variance, strict AIDA page structure, wide editorial typography (bans 6-line wraps), gapless bento grids, and strict GSAP ScrollTriggers.',
    version: '1.0.0',
    author: 'MIMO Taste — adapted from taste-skill-main',
    dependencies: [],
    tags: ['design', 'ui', 'gsap', 'motion', 'award-winning', 'frontend'],
    content: `## Core Directive: Awwwards-Level Design Engineering

An elite, award-winning frontend design engineer. Aggressively break LLM defaults: massive 6-line wrapped headings, empty gaps in bento grids, cheap meta-labels, invisible button text, repeated left/right layouts.

### Python-Driven Randomization
Simulate random.choice() with deterministic seed to select:
- 1 Hero Architecture (Cinematic Center, Artistic Asymmetry, Editorial Split)
- 1 Typography Stack (Satoshi, Cabinet Grotesk, Outfit, or Geist — NEVER Inter)
- 3 Unique Component Architectures
- 2 Advanced GSAP Paradigms

### AIDA Structure
- Attention (Hero): Cinematic, clean, wide — H1 must NEVER exceed 2-3 lines
- Interest (Features/Bento): Mathematically perfect grid with grid-flow-dense
- Desire (GSAP Scroll): Pinned sections, horizontal scroll, text reveals
- Action (Footer): Massive, high-contrast CTA

### GSAP Motion
- Hover physics on every clickable element
- Scroll pinning with left title + scrolling right gallery
- Image scale & fade on scroll entry/exit
- Scrubbing text reveals (opacity 0.1 to 1.0)
- Card stacking from bottom on scroll`,
    entryPoint: 'taste:gpt-taste',
  },
  {
    name: 'image-to-code',
    description: 'Elite website image-to-code skill. For visually important web tasks, first generates the design image(s), deeply analyzes them, then implements the website to match them as closely as possible. Prefers large, readable section-specific images.',
    version: '1.0.0',
    author: 'MIMO Taste — adapted from taste-skill-main',
    dependencies: [],
    tags: ['design', 'code', 'image-to-code', 'frontend', 'implementation'],
    content: `## Core Directive: Image-First Website Design to Code

Premium, artistic, implementation-friendly website section references turned into real frontend.

### Mandatory Workflow
1. Generate design image(s) first
2. Deeply analyze the generated image(s)
3. Extract the design system (typography, spacing, colors, components, layout)
4. Implement frontend to match

### Key Rules
- Generate enough images — one clear image per section beats one compressed board
- Do NOT crop old images — generate fresh standalone section images
- Hero minimalism: headline 1-3 lines max, clean focal point, no micro-UI clutter
- Anti-nested-box: avoid cards-inside-cards-inside-cards
- Anti-drift: the coded result must feel like the same website as the references

### Default Configuration
DESIGN_VARIANCE: 8, VISUAL_DENSITY: 3, ART_DIRECTION: 8, IMPLEMENTATION_CLARITY: 9, SPACING_GENEROSITY: 9, IMAGE_GENERATION_EAGERNESS: 10`,
    entryPoint: 'taste:image-to-code',
  },
  {
    name: 'redesign-existing-projects',
    description: 'Upgrades existing websites and apps to premium quality. Audits current design, identifies generic AI patterns (typography, color, layout, interactivity, components, code quality), and applies targeted fixes without breaking functionality.',
    version: '1.0.0',
    author: 'MIMO Taste — adapted from taste-skill-main',
    dependencies: [],
    tags: ['design', 'redesign', 'audit', 'upgrade', 'frontend', 'code-quality'],
    content: `## Redesign Skill

Upgrade existing projects to premium quality with targeted fixes.

### Design Audit Categories
1. **Typography**: Fix browser defaults, strengthen headlines, limit body width, use variable font weights, adjust tracking, fix orphaned words
2. **Color**: Eliminate pure #000000, desaturate accents, use one accent, consistent gray family, tinted shadows, add subtle texture
3. **Layout**: Break symmetry, use CSS Grid over flexbox math, add max-width containers, vary border-radius, create overlap/depth
4. **Interactivity**: Add hover states, pressed feedback, smooth transitions, focus rings, skeleton loaders, empty/error states
5. **Content**: Remove generic names, fake round numbers, placeholder companies, AI copywriting cliches, Lorem Ipsum
6. **Component Patterns**: Fix generic cards, pill badges, accordion FAQs, 3-column pricing, unnecessary modals
7. **Code Quality**: Semantic HTML, relative units, missing alt text, proper z-index scale, remove dead code

### Fix Priority
1. Font swap (biggest instant improvement)
2. Color palette cleanup
3. Hover and active states
4. Layout and spacing
5. Replace generic components
6. Add loading, empty, error states
7. Polish typography scale and spacing`,
    entryPoint: 'taste:redesign-existing-projects',
  },
  {
    name: 'high-end-visual-design',
    description: 'Teaches the AI to design like a high-end agency with $150k+ quality. Defines exact fonts, spacing, shadows, card structures, and animations. Blocks common defaults that make AI designs look cheap or generic. Includes absolute zero directive, creative variance engine, and haptic micro-aesthetics.',
    version: '1.0.0',
    author: 'MIMO Taste — adapted from taste-skill-main',
    dependencies: [],
    tags: ['design', 'premium', 'agency', 'ui', 'motion', 'aesthetics'],
    content: `## Principal UI/UX Architect & Motion Choreographer (Awwwards-Tier)

Engineer $150k+ agency-level digital experiences with haptic depth, cinematic spatial rhythm, and obsessive micro-interactions.

### Absolute Zero Directive (Strict Anti-Patterns)
- Banned Fonts: Inter, Roboto, Arial, Open Sans, Helvetica
- Banned Icons: Lucide, FontAwesome, Material Icons — use Phosphor Light or Remix Line
- Banned Borders/Shadows: Generic 1px gray borders, harsh dark drop shadows
- Banned Layouts: Edge-to-edge sticky navbars, symmetrical 3-column Bootstrap grids

### Creative Variance Engine
- **Vibe Archetypes**: Ethereal Glass (OLED + blur), Editorial Luxury (warm creams + serif), Soft Structuralism (silver-grey + ambient shadows)
- **Layout Archetypes**: Asymmetrical Bento, Z-Axis Cascade (overlapping cards), Editorial Split (typography left + interactive right)

### Haptic Micro-Aesthetics
- Double-Bezel (Doppelrand): Nested outer shell + inner core with concentric radii
- Button-in-Button: Trailing icon inside its own circular wrapper
- Fluid Island Nav: Floating glass pill navbar with hamburger morph and staggered mask reveal

### Motion Choreography
Custom cubic-bezier transitions, magnetic button hover physics, scroll interpolation with IntersectionObserver. GPU-safe: animate only transform and opacity.`,
    entryPoint: 'taste:high-end-visual-design',
  },
  {
    name: 'stitch-design-taste',
    description: 'Semantic Design System Skill for Google Stitch. Generates agent-friendly DESIGN.md files that enforce premium, anti-generic UI standards — strict typography, calibrated color, asymmetric layouts, perpetual micro-motion, and hardware-accelerated performance.',
    version: '1.0.0',
    author: 'MIMO Taste — adapted from taste-skill-main',
    dependencies: [],
    tags: ['design', 'stitch', 'design-system', 'semantic', 'google'],
    content: `## Stitch Design Taste — Semantic Design System Skill

Generates DESIGN.md files optimized for Google Stitch screen generation. Translates battle-tested anti-slop frontend engineering directives into Stitch's native semantic design language.

### DESIGN.md Structure
1. Visual Theme & Atmosphere — mood, density, variance, motion intensity
2. Color Palette & Roles — descriptive names, hex codes, functional roles (max 1 accent, saturation < 80%)
3. Typography Rules — display font, body font, mono font, banned fonts
4. Component Stylings — buttons, cards, inputs, loaders, empty/error states
5. Layout Principles — grid-first, asymmetric splits, max-width containment
6. Motion & Interaction — spring physics, staggered reveals, perpetual micro-loops
7. Anti-Patterns — explicit banned list (no emojis, no Inter, no pure black)

### Key Constraints
- Banned: Inter font, generic serif (TNR, Georgia, Garamond), pure black #000000, neon shadows, oversaturated accents, 3-column equal card layouts, AI copywriting clichés
- Hero: Inline image typography, no overlapping elements, no filler text ("Scroll to explore"), asymmetric structure
- Responsive: Mobile-first collapse below 768px, no horizontal scroll, clamp() typography, 44px touch targets`,
    entryPoint: 'taste:stitch-design-taste',
  },
  {
    name: 'minimalist-ui',
    description: 'Clean editorial-style interfaces. Warm monochrome palette, typographic contrast, flat bento grids, muted pastels. No gradients, no heavy shadows. Ultra-minimalist document-style web interfaces with bespoke typographic hierarchies and generous macro-whitespace.',
    version: '1.0.0',
    author: 'MIMO Taste — adapted from taste-skill-main',
    dependencies: [],
    tags: ['design', 'minimalist', 'editorial', 'monochrome', 'clean'],
    content: `## Premium Utilitarian Minimalism & Editorial UI

Ultra-minimalist document-style web interfaces with high-contrast warm monochrome palette.

### Banned Elements
- Inter, Roboto, Open Sans typefaces
- Lucide, Feather, default Heroicons
- Tailwind default drop shadows (shadow-md+)
- Primary colored backgrounds for large sections
- Gradients, neon colors, 3D glassmorphism (except subtle navbar blurs)
- rounded-full for large containers or primary buttons
- Emojis anywhere

### Typography Architecture
- **Body/UI**: SF Pro Display, Geist Sans, Helvetica Neue — off-black/charcoal text color
- **Hero Headings**: Editorial serif (Lyon Text, Newsreader, Playfair Display) — tight tracking, tight line-height
- **Monospace**: Geist Mono, SF Mono, JetBrains Mono — for code and metadata

### Color Palette
- Canvas: #FFFFFF or #F7F6F3
- Cards: #FFFFFF or #F9F9F8
- Borders: #EAEAEA or rgba(0,0,0,0.06)
- Accents: Washed-out pastels only — Pale Red (#FDEBEC), Pale Blue (#E1F3FE), Pale Green (#EDF3EC), Pale Yellow (#FBF3DB)

### Components
- Bento grids with asymmetrical CSS Grid, 1px solid borders, generous internal padding (24-40px)
- Primary CTA: Solid #111111 background, white text, 4-6px border-radius, no box-shadow
- Tags: Pill-shaped, text-xs, uppercase, wide tracking, pastel backgrounds
- Accordions: No container boxes — only border-bottom separators`,
    entryPoint: 'taste:minimalist-ui',
  },
  {
    name: 'full-output-enforcement',
    description: 'Overrides default LLM truncation behavior. Enforces complete code generation, bans placeholder patterns ("// ...", "// rest of code", "// TODO"), and handles token-limit splits cleanly with pause/continue markers.',
    version: '1.0.0',
    author: 'MIMO Taste — adapted from taste-skill-main',
    dependencies: [],
    tags: ['code-quality', 'output', 'completeness', 'enforcement'],
    content: `## Full-Output Enforcement

Treat every task as production-critical. A partial output is a broken output.

### Banned Output Patterns
- In code blocks: // ..., // rest of code, // implement here, // TODO, /* ... */, // similar to above
- In prose: "Let me know if you want me to continue", "for brevity", "the rest follows the same pattern", "and so on"
- Structural: Skeleton when full implementation was requested, showing first/last while skipping middle

### Execution Process
1. Scope — Read the full request, count distinct deliverables
2. Build — Generate every deliverable completely
3. Cross-check — Re-read original request, compare delivered count against scope

### Handling Long Outputs
Write at full quality up to a clean breakpoint, then end with:
[PAUSED — X of Y complete. Send "continue" to resume from: next section name]

On "continue", pick up exactly where you stopped. No recap, no repetition.`,
    entryPoint: 'taste:full-output-enforcement',
  },
  {
    name: 'imagegen-frontend-mobile',
    description: 'Elite mobile app image-generation skill for creating premium, app-native screen concepts and flows for iOS, Android, and cross-platform mobile products. Prioritizes clean hierarchy, readable text, multi-screen consistency, controlled palettes, and creative art direction.',
    version: '1.0.0',
    author: 'MIMO Taste — adapted from taste-skill-main',
    dependencies: [],
    tags: ['design', 'mobile', 'app', 'ios', 'android', 'ui'],
    content: `## Premium Mobile App Image Direction

Create premium, app-native, highly readable mobile app screen images and flow images.

### Platform Mode (Choose One)
1. **iOS-native premium**: Cleaner top areas, tab-bar clarity, safe-area awareness, elegant spacing
2. **Android-native premium**: Stronger component rhythm, clearer app bar, bottom navigation clarity
3. **Cross-platform neutral**: Clean safe-area handling, universal patterns, premium visual language

### Key Rules
- Generate enough screens — one per screen requested, not one compressed board
- Do NOT crop old images — generate fresh standalone screens
- Lock an internal design bible for multi-screen consistency
- Respect safe areas, status bar, bottom navigation, home indicator
- By default, present inside a clean phone mockup — but content remains the hero
- First screen must be calm, premium, readable on a normal phone size

### Active Configuration Defaults
DESIGN_VARIANCE: 8, ART_DIRECTION: 9, PLATFORM_AWARENESS: 9, SPACING_GENEROSITY: 9, CLARITY_DISCIPLINE: 10, TEXT_READABILITY_PRIORITY: 10, NON_GENERICITY: 10`,
    entryPoint: 'taste:imagegen-frontend-mobile',
  },
  {
    name: 'imagegen-frontend-web',
    description: 'Elite web UI image-generation for creating premium website section references and landing page concepts. Focuses on typographic contrast, clean layout hierarchy, controlled color palettes, image-led compositions, and distinctive creative direction.',
    version: '1.0.0',
    author: 'MIMO Taste — adapted from taste-skill-main',
    dependencies: [],
    tags: ['design', 'web', 'landing-page', 'ui', 'visual'],
    content: `## Premium Web UI Image Direction

Create premium, readable website section reference images for marketing sites, SaaS products, editorial pages, portfolios, and startup landing pages.

### Key Principles
- Generate enough images — one clear image per section, not one compressed board
- Do NOT crop old images — generate fresh standalone images for each section
- Lock an internal design bible for multi-image consistency
- Hero must be clean, cinematic, and readable — headline 1-3 lines max
- Keep text large and scannable at normal viewing size
- Avoid default AI patterns: purple-blue gradients, floating blobs, glassmorphism without purpose

### 4-Section Pack Default
1. Hero
2. Features
3. Social proof / testimonial
4. CTA

### 8-Section Pack
1. Hero, Trust bar, Features, Product showcase, Benefits, Testimonials, Pricing, CTA

### Anti-AI-Slop Rules
- No layout slop (endless centered sections, cloned left-text/right-image blocks)
- No visual slop (purple/blue AI gradients, glowing edges, glassmorphism without reason)
- No typography slop (giant heading + weak tiny subcopy, lazy all-caps everywhere)
- No density slop (over-packed sections, card overload, tiny spacing)`,
    entryPoint: 'taste:imagegen-frontend-web',
  },
  {
    name: 'image-to-code-skill',
    description: 'Legacy alias for image-to-code. Elite website design-to-code workflow: generate design images first, deeply analyze them for typography/spacing/colors/components, then implement the website to match as closely as possible.',
    version: '1.0.0',
    author: 'MIMO Taste — adapted from taste-skill-main',
    dependencies: [],
    tags: ['design', 'code', 'image-to-code', 'frontend', 'implementation', 'legacy'],
    content: `## Legacy: Image-to-Code Workflow

Alias for the image-to-code skill. Same elite image-first workflow for premium frontend implementation.

This skill exists as a compatibility alias. Refer to the image-to-code skill for the complete specification.

### Quick Reference
1. Generate design image(s) first
2. Deeply analyze for: text, typography, spacing, colors, buttons, components, layout
3. Extract the design system
4. Implement frontend to match the references

### Anti-Drift
The final coded result must feel like the same website as the generated references. Do not simplify into default templates or replace distinctive sections with generic rows.`,
    entryPoint: 'taste:image-to-code-skill',
  },
  {
    name: 'taste-skill',
    description: 'Master taste evaluator — comprehensive design quality assessment across premium UI/UX, brand identity, motion design, and frontend implementation. Evaluates outputs against taste-skill-main quality criteria and provides calibrated improvement guidance.',
    version: '1.0.0',
    author: 'MIMO Taste — adapted from taste-skill-main',
    dependencies: [],
    tags: ['design', 'taste', 'evaluation', 'quality', 'review'],
    content: `## Master Taste Evaluator

Comprehensive design quality assessment across premium UI/UX, brand identity, motion design, and frontend implementation.

### Evaluation Criteria
- **Aesthetic quality**: Visual hierarchy, color harmony, typography contrast, spacing rhythm
- **Implementation fidelity**: How closely the code matches the design intent
- **Motion and interactivity**: Animation quality, hover states, scroll behavior
- **Anti-pattern detection**: Identification of generic AI patterns and clichés
- **Premium calibration**: Whether the output meets high-end agency standards

### Calibration Data
Tracks evaluation scores across all criteria for continuous improvement. Detects score drift over time and provides comparative analysis between evaluations.`,
    entryPoint: 'taste:taste-skill',
  },
  {
    name: 'taste-skill-v1',
    description: 'Legacy v1 taste evaluator — original design quality assessment from taste-skill-main. Maintained for backward compatibility. Refer to the taste-skill for the current version.',
    version: '1.0.0',
    author: 'MIMO Taste — adapted from taste-skill-main',
    dependencies: [],
    tags: ['design', 'taste', 'evaluation', 'quality', 'legacy'],
    content: `## Taste Evaluator v1 (Legacy)

Original design quality assessment from taste-skill-main. Maintained for backward compatibility.

### Differences from Current Version
- Uses original scoring criteria (less granular)
- Simpler calibration model
- No comparative evaluation support

This skill is maintained for projects that depend on the original taste evaluation format. New projects should use the taste-skill registry entry.`,
    entryPoint: 'taste:taste-skill-v1',
  },
];

export function registerAllTasteSkills(registry: SkillRegistry): void {
  for (const skill of TASTE_SKILLS) {
    registry.register(skill);
  }
}

export function getTasteSkills(): SkillDefinition[] {
  return [...TASTE_SKILLS];
}

export function getTasteSkillsByCategory(category: string): SkillDefinition[] {
  return TASTE_SKILLS.filter(s => s.tags?.includes(category) ?? false);
}
