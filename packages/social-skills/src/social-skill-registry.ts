/**
 * Social Skill Registry — Adapted from social-media-skills-main
 *
 * Complete registry of 17 AI-powered social media skills for
 * content creation, analytics, voice building, and engagement.
 *
 * Full SKILL.md content is also available on disk at:
 * packages/social-skills/skills/<name>/SKILL.md
 */

import { SkillRegistry, SkillDefinition } from '@optimus/skills-engine';

const SOCIAL_SKILLS: SkillDefinition[] = [
  {
    name: 'analytics-dashboard',
    description: 'Turn a LinkedIn Analytics export into an interactive dark-themed React dashboard plus a written strategic analysis with 5 data-backed content recommendations. Reads every sheet, builds charts for engagement trend, follower growth, post performance scatter, day-of-week heatmap, and audience breakdown.',
    version: '1.0.0',
    author: 'MIMO Social — adapted from social-media-skills-main',
    dependencies: [],
    tags: ['social', 'analytics', 'dashboard', 'linkedin', 'metrics', 'performance'],
    content: `## Analytics Dashboard

Build an interactive dark-themed React dashboard with Recharts visualizations. Parse the LinkedIn Analytics export (xlsx) covering DISCOVERY, ENGAGEMENT, TOP POSTS, FOLLOWERS, and DEMOGRAPHICS sheets.

### Dashboard Panels
- **Headline metrics**: Total impressions, reach, followers, average daily metrics, engagement rate
- **Engagement trend**: Line chart with daily impressions and engagements, top spike markers
- **Follower growth**: Area chart with 7-day moving average
- **Post performance scatter**: 4-quadrant analysis (Stars, Viral but shallow, Niche gold, Underperformers)
- **Day-of-week heatmap**: Average impressions and engagements by day
- **Audience breakdown**: Job titles, industries, seniority, locations

### Strategic Analysis
- Performance summary with trajectory and benchmark comparison
- Top post pattern analysis
- Audience-content fit assessment
- Growth velocity with 30/60/90 day projections
- Day and timing strategy
- 5 specific data-backed content recommendations`,
    entryPoint: 'social:analytics-dashboard',
  },
  {
    name: 'content-matrix',
    description: 'Generate 32+ LinkedIn post ideas in a single table by pairing the user\'s content pillars with 8 proven content formats. Based on the Justin Welsh content matrix. Pulls from about-me.md and voice.md when available.',
    version: '1.0.0',
    author: 'MIMO Social — adapted from social-media-skills-main',
    dependencies: [],
    tags: ['social', 'content', 'planning', 'linkedin', 'strategy', 'matrix'],
    content: `## Content Matrix

Generate a markdown table with X axis (8 content formats: Actionable, Motivational, Analytical, Contrarian, Observation, X vs Y, Present vs Future, Listicle) and Y axis (the user's 3-5 content pillars).

### Format Definitions
- **Actionable**: Ultra-specific how-to teaching one thing
- **Motivational**: Inspirational story of someone extraordinary in the niche
- **Analytical**: Breakdown of why something works
- **Contrarian**: Go against common advice and back it up
- **Observation**: An underdiscussed trend the user has noticed
- **X vs Y**: Compare two entities
- **Present vs Future**: Current state vs a specific prediction
- **Listicle**: Resources, tips, mistakes, lessons, or steps

Each cell contains one specific, concrete post idea. Minimum 3 pillars, maximum 5. Every cell must be specific to that pillar AND that format.`,
    entryPoint: 'social:content-matrix',
  },
  {
    name: 'gemini-carousel',
    description: 'Generate a branded slide-by-slide LinkedIn carousel using Gemini. Takes source content, builds a design brief, waits for approval, then outputs per-slide image generation prompts. 1080x1350 vertical format.',
    version: '1.0.0',
    author: 'MIMO Social — adapted from social-media-skills-main',
    dependencies: [],
    tags: ['social', 'carousel', 'linkedin', 'gemini', 'content', 'design'],
    content: `## Gemini Carousel

Generate branded LinkedIn carousels with Gemini image generation.

### Process
1. Gather source content and brand style preferences
2. Build a slide-by-slide design brief (cover, body slides, CTA slide)
3. Wait for user approval before generating
4. Output per-slide Gemini image generation prompts (1080x1350 each)

### Per-Slide Prompt Structure
Act as an expert graphic designer. Create a LinkedIn carousel slide at 1080x1350 pixels (4:5 aspect ratio). Includes brand style (colors, typography, aesthetic), content (headline max 8 words, body max 15 words, visual suggestion), layout instructions, and consistency constraints.

### Rules
- Always gate on user approval before generating
- 1080x1350 pixels per slide, max 15 words body text per slide
- Cover and CTA slides visually distinct from body slides
- If brand-kit.md exists, use its exact hex codes`,
    entryPoint: 'social:gemini-carousel',
  },
  {
    name: 'gemini-infographic',
    description: 'Generate the hand-drawn whiteboard infographic prompt that pulled 480k impressions. Takes source content and returns a complete Gemini image generation prompt with a structured brief for creating viral LinkedIn infographics.',
    version: '1.0.0',
    author: 'MIMO Social — adapted from social-media-skills-main',
    dependencies: [],
    tags: ['social', 'infographic', 'gemini', 'linkedin', 'design', 'whiteboard'],
    content: `## Gemini Infographic

Generate hand-drawn whiteboard-style infographic prompts for Gemini.

### Process
1. Get the source content (post, newsletter, blog, research notes)
2. Build a brief with title, subtitle, core structure, key points, visual suggestions, footer CTA
3. Wait for user approval
4. Output the full Gemini image generation prompt

### Prompt Structure
Generate a single image of a physical, hand-drawn infographic on a large whiteboard or notebook page. All elements must look hand-created with colored marker pens — slightly imperfect lines, ink texture, handwritten text. No digital fonts. 1080x1350 pixel output.

### Rules
- 1080x1350 output is non-negotiable
- Footer CTA always includes recycle symbol and "Repost"
- Keep bullets under 10 words for legibility
- Always wait for user approval of the brief first`,
    entryPoint: 'social:gemini-infographic',
  },
  {
    name: 'graphic-designer',
    description: 'Create LinkedIn post graphics. Decides between an HTML/CSS structured graphic or an AI-generated infographic based on the post content. Supports whiteboard infographic and branded infographic styles with Gemini prompts.',
    version: '1.0.0',
    author: 'MIMO Social — adapted from social-media-skills-main',
    dependencies: [],
    tags: ['social', 'design', 'graphics', 'linkedin', 'visual', 'html'],
    content: `## Graphic Designer

Create LinkedIn post graphics. Choose between:

### Path A: HTML/CSS Structured Graphic
- 1200 x 1400 pixels, dark background with high contrast text
- Clean sans-serif font (Inter, system-ui)
- Single self-contained HTML file with inline CSS
- Extract core framework from post — distil into headline, key points, footer

### Path B: Image Generation Prompt
- **Whiteboard infographic**: Hand-drawn marker style on notebook page
- **Branded infographic**: Clean, flat, modern design using brand colors

### Rules
- Always read the post before designing — the graphic must recap post content
- Extract and distil post content, don't copy the full post text
- Whiteboard style: always imperfect hand-drawn marker look
- Branded style: always clean, flat, modern with brand colors`,
    entryPoint: 'social:graphic-designer',
  },
  {
    name: 'hook-generator',
    description: 'Generate 6 clickbait-style LinkedIn hook variations for any topic. Two-line hooks built on the formula: a 40-char opening line, a 40-char bold contrast line. Includes digits, "How I" or "I" statements, and metrics.',
    version: '1.0.0',
    author: 'MIMO Social — adapted from social-media-skills-main',
    dependencies: [],
    tags: ['social', 'hooks', 'engagement', 'linkedin', 'copywriting'],
    content: `## Hook Generator

Generate 6 clickbait-style LinkedIn hook variations.

### Hook Structure
- **Line 1 (Opening)**: 40 characters max. No questions. States something unexpected, specific, or punchy.
- **Line 2 (Contrast)**: 40 characters max. Contradicts, reframes, or undercuts the opening.

### 6 Variation Types
1. **Number-led**: Lead with a specific number or metric
2. **Contrarian**: State a belief then flip it
3. **Personal transformation**: Before vs after with a digit
4. **Authority steal**: Reference a name, tool, or brand
5. **Admission**: Confess a mistake or loss
6. **Future shock**: A prediction or "X is about to change"

### Rules
- 40 characters maximum per line. Count them.
- No questions in the opening line
- Prefer digits over spelled numbers
- Never hedge — a weak hook is worse than no hook`,
    entryPoint: 'social:hook-generator',
  },
  {
    name: 'newsletter-voice',
    description: 'Build newsletter writing instructions inside a Cowork project. Produces newsletter-voice.md by analysing 2-3 newsletter samples or selecting from 6 archetypes tuned to the user\'s voice.md profile. Requires voice.md and about-me.md to be set up first.',
    version: '1.0.0',
    author: 'MIMO Social — adapted from social-media-skills-main',
    dependencies: ['voice-builder'],
    tags: ['social', 'newsletter', 'voice', 'email', 'brand', 'writing'],
    content: `## Newsletter Voice

Build newsletter-voice.md — a single file Claude references when drafting newsletters.

### Prerequisites
Requires voice.md and about-me.md in the project root. Run voice-builder first.

### Mode A: Sample-Based Analysis
Analyse 2-3 past newsletter issues for: opening formula, section structure, data philosophy, formatting patterns, length, voice markers, absence signals. Produce a structured newsletter-voice.md file.

### Mode B: Archetype Selection
Pick from 6 archetypes (Data Tutorial, Contrarian Essay, Case Study Teardown, Curated Digest, Personal Essay, Interview/Profile) tuned to the user's voice.md.

### newsletter-voice.md Structure
Source, Audience and purpose, Voice principles, Opening formula, Section flow, Data and evidence, Formatting rules, Closing and signoff, What this never does, Length targets.

Kept under 1,200 words. References voice.md without duplicating it.`,
    entryPoint: 'social:newsletter-voice',
  },
  {
    name: 'niche-research',
    description: 'Surface the 20 most relevant stories in a niche from the last 7 days. Drives the browser to scroll Reddit, X, and run Google searches with verified publish dates. Requires Claude for Chrome or Playwright MCP for live browsing.',
    version: '1.0.0',
    author: 'MIMO Social — adapted from social-media-skills-main',
    dependencies: [],
    tags: ['social', 'research', 'niche', 'trends', 'content'],
    content: `## Niche Research

Surface the 20 most relevant stories in a niche from the last 7 days.

### Sources
1. **Reddit**: Scroll home feed, r/popular, and niche-specific subreddits — verify posted timestamps
2. **X (Twitter)**: Scroll For You feed, open full threads — check post timestamps
3. **Google web search**: Run niche-specific searches with "Past week" filter

### Output
Markdown table with columns: Theme / Emerging Story, Platforms, Key Communities, Representative Links, Attention Signals, What's Being Debated, Why It Matters, Shareable Angle.

### Rules
- Never invent links, metrics, or dates
- Exclude anything older than 7 days without exception
- Verify every publish date before including an item
- Table only — no commentary, no summary paragraph`,
    entryPoint: 'social:niche-research',
  },
  {
    name: 'pinned-comment',
    description: 'Write LinkedIn pinned comments AND image generation prompts in the signature style. Uses a specific 4-line comment structure with image-first approach: the image carries the joke, the comment captions it. Includes 5 test checks before delivery.',
    version: '1.0.0',
    author: 'MIMO Social — adapted from social-media-skills-main',
    dependencies: [],
    tags: ['social', 'engagement', 'comments', 'linkedin', 'humor'],
    content: `## LinkedIn Pinned Comment + Image Prompt

### Core Insight
The image carries the joke. The comment captions the image.
If the comment makes sense without the image, the comment is doing too much work.

### Process
1. Find the admission — one sentence confession the post hides
2. Build the image first — one clear visual gag, played completely straight
3. Caption with the 4-line comment

### 4-Line Structure
- 📌 Line 1: Describe the absurd thing as normal fact
- Line 2: Flip status downward
- Line 3: A sad flex, the smallest possible win
- Line 4: Resigned acceptance, no punchline reach

### 5 Pre-Send Tests
1. Image gag test: Can you describe it in 5 words?
2. Caption test: Does line 1 caption the image as fact?
3. Loser test: Is the author the lower-status figure in every line?
4. Reach test: Does line 4 try too hard? Resigned beats clever.
5. Boring-on-its-own test: Boring alone means the image is doing the heavy lifting.`,
    entryPoint: 'social:pinned-comment',
  },
  {
    name: 'post-formatter',
    description: 'Turn a topic into a ready-to-publish LinkedIn post using PAS, AIDA, BAB, STAR, or SLAY frameworks. 200 to 250 words, 20 lines max, mobile-formatted with blank lines between sentences. Grade 6 reading level.',
    version: '1.0.0',
    author: 'MIMO Social — adapted from social-media-skills-main',
    dependencies: [],
    tags: ['social', 'formatting', 'posts', 'linkedin', 'frameworks'],
    content: `## Post Formatter

Turn a topic into a structured LinkedIn post using a chosen framework.

### Frameworks
- **PAS**: Problem → Agitation → Solution
- **AIDA**: Attention → Interest → Desire → Action
- **BAB**: Before → After → Bridge
- **STAR**: Situation → Task → Action → Result
- **SLAY**: Story → Lesson → Actionable advice → You

### Global Rules
- Maximum 20 lines, 200-250 words total
- Blank line after every line
- Most lines: one sentence, 55 characters or fewer
- Grade 6 words — zero adverbs, zero jargon, zero fluff
- Rule of Three: max two trios per post
- Vary sentence starts

### Structure
- Line 1 (Hook): Bold, 50 characters or fewer
- Line 2 (Twist/Contrast): 50 characters or fewer
- Lines 3-18 (Core): The chosen framework
- Lines 19-20 (Wrap and CTA): Lock the lesson`,
    entryPoint: 'social:post-formatter',
  },
  {
    name: 'post-scorer',
    description: 'Score a LinkedIn post using real performance data. Pulls the user\'s own post history via Apify (or uses cached data) to identify what actually performs, then scores the draft against those patterns. 5 criteria scored 1-10 with specific fixes backed by data.',
    version: '1.0.0',
    author: 'MIMO Social — adapted from social-media-skills-main',
    dependencies: [],
    tags: ['social', 'scoring', 'analytics', 'linkedin', 'performance'],
    content: `## Post Scorer

Score a LinkedIn post against real performance data.

### 5 Scoring Criteria (1-10 each)
1. **Hook strength**: Compares to hook types in top 10% of user's posts
2. **Voice match**: Matches tone, rhythm, sentence length from voice.md
3. **Value density**: Matches value pattern of top-performing posts
4. **Structure and format**: Matches line break and paragraph rhythm of top posts
5. **Publish readiness**: Reads like the user, not unedited AI output

### Data Sources (in priority order)
1. User's own LinkedIn history (via Apify scrape)
2. Charlie Hills benchmarks (1,872 avg engagement, 500 posts analysed)
3. Generic best practices (least accurate)

### Output Format
Scorecard in a code block with: Data source, Posts analysed, Top 10% avg engagement, Per-criterion scores, Total, Verdict, Top performer comparison, 3 specific fixes.

Every fix must reference the user's actual data — not "improve the hook" but "your top 10% posts use number-led hooks (42% of hits). This uses a question hook (12% of hits). Lead with the stat instead."`,
    entryPoint: 'social:post-scorer',
  },
  {
    name: 'post-writer',
    description: 'Write LinkedIn posts that match the user\'s voice system. Researches the topic, presents 3 angle options, then drafts using the chosen framework and voice.md rules. Requires about-me.md and voice.md to be set up.',
    version: '1.0.0',
    author: 'MIMO Social — adapted from social-media-skills-main',
    dependencies: ['voice-builder'],
    tags: ['social', 'content', 'writing', 'linkedin', 'voice'],
    content: `## Post Writer

Write LinkedIn posts in the user's established voice.

### Process
1. Check for about-me.md and voice.md — require both
2. Gather inputs: topic (context dump, topic idea, or AI-suggested topics based on voice files)
3. Research: find data points, contrarian takes, real examples, misconceptions
4. Present 3 angle options with descriptions for the user to choose
5. Present framework options (PAS, How-to list, Story to lesson, Contrarian take)
6. Write the draft following voice.md rules and absence patterns

### Rules
- Read voice.md for tone, rhythm, hook style, CTA style, and absence patterns
- Read about-me.md for audience and topic context
- Return the finished post in a code block
- No meta-commentary, no preamble
- Offer graphic-designer and post-scorer follow-ups`,
    entryPoint: 'social:post-writer',
  },
  {
    name: 'profile-optimizer',
    description: 'Optimize social media profiles for discoverability, credibility, and conversion with bio optimization, link strategy, and content alignment.',
    version: '1.0.0',
    author: 'MIMO Social',
    dependencies: [],
    tags: ['social', 'profile', 'optimization', 'bio'],
    content: '## Profile Optimizer\nOptimize social profiles for maximum impact. Covers headline, about section, featured content, link strategy, and content alignment with brand voice.',
    entryPoint: 'social:profile-optimizer',
  },
  {
    name: 'quote-post',
    description: 'Design and write quote posts for social media with typography, visual design, attribution, and formatting optimized for engagement and sharing.',
    version: '1.0.0',
    author: 'MIMO Social',
    dependencies: [],
    tags: ['social', 'quotes', 'design', 'engagement'],
    content: '## Quote Post\nDesign impactful quote graphics for social media. Includes typography selection, background treatment, attribution formatting, and platform-specific sizing.',
    entryPoint: 'social:quote-post',
  },
  {
    name: 'reels-scripting',
    description: 'Write engaging short-form video scripts for Reels, TikTok, and Shorts with hooks, pacing, visual storytelling, and viral patterns.',
    version: '1.0.0',
    author: 'MIMO Social',
    dependencies: [],
    tags: ['social', 'video', 'reels', 'tiktok', 'scripts'],
    content: '## Reels Scripting\nWrite viral short-form video scripts. Includes hook strategies, visual transition cues, audio syncing notes, pacing guidelines, and CTA placement.',
    entryPoint: 'social:reels-scripting',
  },
  {
    name: 'voice-builder',
    description: 'Develop and maintain a consistent brand voice across all social media channels with tone guidelines, vocabulary, and content templates.',
    version: '1.0.0',
    author: 'MIMO Social',
    dependencies: [],
    tags: ['social', 'voice', 'brand', 'tone'],
    content: '## Voice Builder\nCraft and maintain a consistent brand voice. Produces about-me.md and voice.md files covering personality, tone, rhythm, vocabulary, hooks, CTAs, and absence patterns.',
    entryPoint: 'social:voice-builder',
  },
  {
    name: 'youtube-thumbnail',
    description: 'Design eye-catching YouTube thumbnails that increase click-through rates with optimal composition, text overlay, color psychology, and branding.',
    version: '1.0.0',
    author: 'MIMO Social',
    dependencies: [],
    tags: ['social', 'youtube', 'thumbnails', 'design'],
    content: '## YouTube Thumbnail\nDesign click-optimized video thumbnails. Covers composition rules, text overlay best practices, color psychology, face expression guidance, and A/B testing strategy.',
    entryPoint: 'social:youtube-thumbnail',
  },
];

export function registerAllSocialSkills(registry: SkillRegistry): void {
  for (const skill of SOCIAL_SKILLS) {
    registry.register(skill);
  }
}

export function getSocialSkills(): SkillDefinition[] {
  return [...SOCIAL_SKILLS];
}

export function getSocialSkillsByPlatform(platform: string): SkillDefinition[] {
  return SOCIAL_SKILLS.filter(s => s.tags?.includes(platform) ?? false);
}
