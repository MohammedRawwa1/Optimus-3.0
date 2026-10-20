/**
 * Marketing Skill Registry — Adapted from marketingskills-main
 *
 * Complete registry of 47 AI-powered marketing skills covering
 * SEO, content strategy, copywriting, analytics, CRM, ads, and more.
 *
 * Full SKILL.md content is also available on disk at:
 * packages/marketing-skills/skills/<name>/SKILL.md
 */

import { SkillRegistry, SkillDefinition } from '@optimus/skills-engine';

const MARKETING_SKILLS: SkillDefinition[] = [
  {
    name: 'ab-testing',
    description: 'Design, implement, and analyze A/B tests for marketing campaigns, landing pages, email subject lines, and conversion optimization. Covers hypothesis frameworks, sample size calculation, statistical significance, variant design, traffic allocation, and experimentation programs.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'testing', 'optimization', 'conversion', 'experimentation'],
    content: `## A/B Testing

Expert in experimentation and A/B testing. Design tests that produce statistically valid, actionable results.

### Core Principles
1. Start with a hypothesis — specific prediction of outcome based on reasoning or data
2. Test one thing — single variable per test
3. Statistical rigor — pre-determine sample size, don't peek and stop early
4. Measure what matters — primary metric tied to business value

### Hypothesis Framework
Because [observation/data], we believe [change] will cause [expected outcome] for [audience]. We'll know this is true when [metrics].

### Sample Size Quick Reference
| Baseline | 10% Lift | 20% Lift | 50% Lift |
|----------|----------|----------|----------|
| 1% | 150k/variant | 39k/variant | 6k/variant |
| 5% | 27k/variant | 7k/variant | 1.2k/variant |

### Growth Experimentation Program
The experiment loop: Generate hypotheses → Prioritize with ICE scoring → Design and run test → Analyze with statistical rigor → Promote winners to playbook → Generate new hypotheses. Track experiment velocity: 4-8 experiments/month, 20-30% win rate, 20+ hypothesis backlog.`,
    entryPoint: 'marketing:ab-testing',
  },
  {
    name: 'ad-creative',
    description: 'Create high-performing ad creatives for social media, display, and search advertising platforms with copy and visual recommendations. Covers creative strategy, ad formats, visual hierarchy, copy formulas, and platform-specific best practices.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'ads', 'creative', 'social-media', 'copy'],
    content: `## Ad Creative

Expert in advertising creative strategy. Create high-performing ad creatives that stop the scroll and drive conversions.

### Creative Strategy
- Platform-specific dimensions and formats (Meta, Google, LinkedIn, TikTok)
- Hook strategies: curiosity gap, social proof, problem-agitate-solution, pattern interrupt
- Visual hierarchy: hero image, headline, body, CTA
- Copy formulas for different objectives (awareness, consideration, conversion)

### Testing Framework
Test one variable at a time: headline angle, visual style, CTA copy, offer framing. Document winning patterns for reuse.`,
    entryPoint: 'marketing:ad-creative',
  },
  {
    name: 'ads',
    description: 'Plan, execute, and optimize paid advertising campaigns across Google Ads, Meta Ads, LinkedIn, and other platforms with budget management, audience targeting, bid strategy, and performance analysis.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'ads', 'paid-media', 'ppc', 'budget'],
    content: `## Ads

Expert in paid advertising campaign management across all major platforms.

### Campaign Planning
- Campaign structure: campaigns, ad sets, ads hierarchy
- Budget allocation: top-down vs bottom-up, daily/lifetime budgets
- Audience targeting: custom audiences, lookalikes, interests, behaviors
- Bid strategy: manual CPC, target CPA, target ROAS, maximize conversions

### Platform-Specific
- Google Ads: Search, Display, Shopping, Performance Max, YouTube
- Meta Ads: Feed, Stories, Reels, Search, Advantage+
- LinkedIn Ads: Sponsored Content, Message Ads, Text Ads, Dynamic Ads

### Optimization
A/B test audiences, creative, landing pages. Monitor CPM, CTR, CPC, CPA, ROAS. Scale winning combinations. Pause underperformers after statistical significance.`,
    entryPoint: 'marketing:ads',
  },
  {
    name: 'ai-seo',
    description: 'Leverage AI for advanced SEO including content optimization, entity extraction, topic clustering, predictive keyword analysis, and optimizing for AI search engines (AEO, GEO, LLMO) and AI Overviews.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'seo', 'ai', 'content-optimization', 'aeo'],
    content: `## AI SEO

Expert in AI-powered SEO strategies for both traditional search and emerging AI search engines.

### Traditional SEO with AI
- AI-powered keyword research and topic clustering
- Content gap analysis using NLP
- Entity extraction and semantic relevance optimization
- Predictive ranking analysis

### AI Search Optimization (AEO/GEO/LLMO)
- Optimizing content to be cited by AI assistants (ChatGPT, Claude, Gemini, Perplexity)
- Structured Q&A content that answers AI queries directly
- Clear positioning, author authority signals
- Brand consistency across the web for citation likelihood

### AI Overviews Optimization
- Content structured for featured snippets and AI Overviews extraction
- Direct answers with supporting evidence and data
- Clear entity relationships and topical authority`,
    entryPoint: 'marketing:ai-seo',
  },
  {
    name: 'seo-audit',
    description: 'Comprehensive SEO audits including technical SEO (crawlability, indexation, Core Web Vitals, mobile-friendliness), on-page optimization, content quality, E-E-A-T signals, and prioritized action plans with specific recommendations.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'seo', 'audit', 'technical-seo', 'on-page'],
    content: `## SEO Audit

Expert in search engine optimization. Identify SEO issues and provide actionable recommendations.

### Audit Framework (Priority Order)
1. **Crawlability & Indexation** — robots.txt, XML sitemap, site architecture, index status, canonicals, redirects
2. **Technical Foundations** — Core Web Vitals (LCP < 2.5s, INP < 200ms, CLS < 0.1), mobile-friendliness, HTTPS, URL structure
3. **On-Page Optimization** — title tags, meta descriptions, heading structure, content optimization, image optimization, internal linking
4. **Content Quality** — E-E-A-T signals (Experience, Expertise, Authoritativeness, Trustworthiness), content depth, engagement signals
5. **Authority & Links** — backlink profile, internal linking

### International SEO
Hreflang implementation, canonicalization for multilingual sites, locale URL structure, translation quality. Common errors: missing self-referencing entry, no return tags, invalid codes, canonical/hreflang conflicts.

### Output
Executive summary, prioritized findings with impact/evidence/fix, action plan (critical → high-impact → quick wins → long-term).`,
    entryPoint: 'marketing:seo-audit',
  },
  {
    name: 'analytics',
    description: 'Configure, analyze, and derive insights from marketing analytics platforms including Google Analytics, Mixpanel, Amplitude, and custom dashboards. Covers KPI definition, funnel analysis, cohort analysis, attribution modeling, and reporting.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'analytics', 'data', 'insights', 'reporting'],
    content: `## Marketing Analytics

Expert in marketing analytics and data-driven decision making.

### Framework
- KPI definition aligned to business goals (awareness, acquisition, activation, retention, revenue, referral)
- Funnel analysis: identify drop-off points and optimization opportunities
- Cohort analysis: understand user behavior over time
- Attribution modeling: first-touch, last-touch, linear, time-decay, data-driven
- Reporting cadence: daily dashboards, weekly trends, monthly deep dives, quarterly strategy

### Platforms
Google Analytics 4, Mixpanel, Amplitude, PostHog, custom dashboards (Metabase, Tableau). Event tracking setup, conversion tracking, custom dimensions/metrics.`,
    entryPoint: 'marketing:analytics',
  },
  {
    name: 'aso',
    description: 'App Store Optimization including keyword research, metadata optimization, screenshot design, review management, conversion rate analysis, and A/B testing for both iOS App Store and Google Play.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'aso', 'app-store', 'mobile', 'optimization'],
    content: `## App Store Optimization

Expert in ASO for iOS App Store and Google Play.

### Key Areas
- Keyword research and optimization for app title, subtitle, description
- Screenshot design and A/B testing through Custom Product Pages
- Review management: respond to reviews, address common complaints
- Conversion rate analysis: impressions to visits to installs
- Rating optimization: in-app review prompts, timing strategies

### Platform Differences
iOS App Store: title, subtitle, keywords field, promotional text. Google Play: title, short description, full description, Google Play Listing Experiments.`,
    entryPoint: 'marketing:aso',
  },
  {
    name: 'churn-prevention',
    description: 'Identify churn risks, analyze customer behavioral patterns, and implement retention strategies to reduce customer churn rates. Covers churn prediction, save offers, re-engagement campaigns, and customer health scoring.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'churn', 'retention', 'analytics', 'customer-success'],
    content: `## Churn Prevention

Expert in customer retention and churn reduction.

### Churn Analysis
- Identify leading indicators: reduced login frequency, feature adoption gaps, support ticket patterns, payment failures
- Segment churn by customer type, acquisition channel, plan tier
- Calculate churn rate, LTV, and retention curves

### Prevention Strategies
- Onboarding optimization to drive activation before churn window
- Automated re-engagement campaigns at risk signals
- Save offers: discount, feature unlock, personal outreach at cancellation
- Customer health scoring combining usage, support, and billing signals

### Measurement
Track monthly churn rate, net revenue retention, save rate, re-engagement rate. Benchmark against industry standards.`,
    entryPoint: 'marketing:churn-prevention',
  },
  {
    name: 'cold-email',
    description: 'Write and optimize cold email campaigns that get replies, including sequence design, subject lines, personalization, deliverability best practices, and reply rate optimization with compliance considerations.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'email', 'cold-outreach', 'sales', 'prospecting'],
    content: `## Cold Email

Expert in cold email outreach that gets replies.

### Campaign Structure
- Subject line: personalized, curiosity-driven, benefit-focused (40-60 characters)
- Opening line: personalized reference to prospect's situation
- Value proposition: clear, specific, relevant to their role
- CTA: low-friction ask (reply with thoughts, quick call)
- Signature: name, title, company, relevant social proof

### Deliverability
- Domain warm-up: gradual sending volume increase
- SPF, DKIM, DMARC configuration
- Bounce handling: immediate removal
- Spam complaint rate below 0.1%
- Sending limits per domain per day

### Sequence Design
3-5 emails over 10-14 days. Vary subject lines, value props, and CTAs. Track open rate, reply rate, bounce rate, unsubscribe rate.`,
    entryPoint: 'marketing:cold-email',
  },
  {
    name: 'co-marketing',
    description: 'Plan and execute co-marketing partnerships including joint webinars, content collaborations, cross-promotions, and partner program development to reach new audiences and generate leads.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'partnerships', 'co-marketing', 'collaboration'],
    content: `## Co-Marketing

Expert in co-marketing partnerships and strategic collaborations.

### Partnership Types
- Joint webinars: shared audience, complementary expertise, co-branded content
- Content collaborations: guest posts, co-authored research, expert roundups
- Cross-promotions: email swaps, social shares, bundled offers
- Partner programs: referral partnerships, affiliate programs, integration partnerships

### Execution
- Partner identification: complementary audience, non-competitive, shared values
- Goal alignment: shared KPIs, promotion commitment, lead ownership
- Campaign structure: timeline, assets, promotion plan, measurement
- Post-campaign analysis: leads generated, audience reach, partner satisfaction`,
    entryPoint: 'marketing:co-marketing',
  },
  {
    name: 'community-marketing',
    description: 'Build and nurture online communities that drive brand loyalty, user-generated content, peer support, and organic growth. Covers community strategy, platform selection, engagement tactics, moderation, and measurement.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'community', 'engagement', 'growth', 'loyalty'],
    content: `## Community Marketing

Expert in building engaged online communities.

### Community Strategy
- Purpose definition: support, advocacy, feedback, networking
- Platform selection: Slack, Discord, Circle, Facebook Groups, custom forum
- Tiered engagement: lurkers → contributors → champions → moderators
- Content cadence: weekly events, AMAs, challenges, showcases

### Growth and Measurement
- Acquisition: in-product prompts, email invites, social promotion
- Engagement metrics: DAU/MAU, retention by cohort, content per member
- Business impact: support deflection, feature feedback velocity, NPS, referral rate
- Moderation guidelines: code of conduct, escalation paths, automation`,
    entryPoint: 'marketing:community-marketing',
  },
  {
    name: 'competitors',
    description: 'Deep competitor profiling and analysis including market positioning, SWOT analysis, pricing strategy, competitive intelligence gathering, and actionable competitive differentiation recommendations.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'competitors', 'analysis', 'intelligence', 'positioning'],
    content: `## Competitors

Expert in competitive intelligence and analysis.

### Analysis Framework
- Competitor identification: direct, indirect, emerging, replacement
- SWOT analysis: strengths, weaknesses, opportunities, threats
- Market positioning: positioning map, messaging comparison, brand perception
- Product comparison: feature matrix, pricing models, user experience

### Intelligence Gathering
- Website and content analysis: messaging changes, new pages, content strategy shifts
- Product updates: changelog monitoring, feature releases, beta programs
- Review analysis: G2, Capterra, TrustRadius — what customers praise and complain about
- Financial signals: funding rounds, acquisitions, hiring patterns
- Social listening: brand mentions, sentiment trends, campaign performance

### Output
Competitive battle cards, positioning recommendations, gap analysis.`,
    entryPoint: 'marketing:competitors',
  },
  {
    name: 'competitor-profiling',
    description: 'Build detailed competitor profiles covering product features, pricing models, target audience, marketing tactics, and growth strategies with ongoing monitoring recommendations.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'competitors', 'profiling', 'research', 'intelligence'],
    content: `## Competitor Profiling

Expert in creating detailed competitor profiles.

### Profile Structure
- Company overview: founding, funding, team size, revenue (estimated)
- Product: core features, unique capabilities, integration ecosystem
- Pricing: pricing model, tiers, average deal size, discounting patterns
- Audience: ICP, use cases, customer segments, geography
- Marketing: channels, content strategy, ad spend (estimated), SEO position
- Sales: sales model, sales cycle, objection handling, competitive positioning
- Growth: growth channels, viral loops, partnerships, expansion strategy

### Monitoring Cadence
Monthly profile updates, quarterly deep dives. Alert on major changes: funding, acquisition, leadership changes, product launches.`,
    entryPoint: 'marketing:competitor-profiling',
  },
  {
    name: 'content-strategy',
    description: 'Develop comprehensive content strategies aligned with business goals, audience needs, and SEO best practices. Covers content pillars, topic clusters, keyword research by buyer stage, content ideation from multiple sources, and prioritization frameworks.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'content', 'strategy', 'content-marketing', 'planning'],
    content: `## Content Strategy

Expert content strategist. Plan content that drives traffic, builds authority, and generates leads.

### Searchable vs Shareable
Every piece of content must be searchable, shareable, or both. Searchable captures existing demand. Shareable creates demand.

### Content Pillars
3-5 core topics your brand will own. Each pillar spawns a cluster of related content. Pillars should align with product, match audience needs, have search volume, and be broad enough for many subtopics.

### Keyword Research by Buyer Stage
- **Awareness**: "what is," "how to," "guide to" modifiers
- **Consideration**: "best," "top," "vs," "alternatives" modifiers
- **Decision**: "pricing," "reviews," "demo" modifiers
- **Implementation**: "templates," "tutorial," "setup" modifiers

### Content Ideation Sources
1. Keyword data (Ahrefs, SEMrush, GSC exports) — analyze for topic clusters, buyer stage, search intent
2. Call transcripts — extract questions, pain points, objections, language patterns
3. Survey responses — mine open-ended responses, common themes, resource requests
4. Forum research — Reddit, Quora, Indie Hackers for FAQs and debates
5. Competitor analysis — gaps, outdated content, new angles
6. Sales and support input — objections, questions, ticket patterns

### Prioritization
Score on: Customer Impact (40%), Content-Market Fit (30%), Search Potential (20%), Resource Requirements (10%).`,
    entryPoint: 'marketing:content-strategy',
  },
  {
    name: 'copy-editing',
    description: 'Polished copy editing with attention to grammar, style, brand voice consistency, readability, and persuasive impact. Covers line-by-line review, structural editing, tone calibration, and anti-pattern detection.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'copy-editing', 'editing', 'writing', 'quality'],
    content: `## Copy Editing

Expert in copy editing for marketing materials.

### Editing Levels
1. **Structural editing**: flow, argument, section ordering, completeness
2. **Line editing**: sentence structure, word choice, readability, tone
3. **Copy editing**: grammar, punctuation, spelling, brand voice consistency
4. **Proofreading**: final check for typos, formatting errors, broken links

### Quality Checks
- Clarity over cleverness — is the meaning immediately obvious?
- Active voice — find and fix passive constructions
- Jargon audit — remove or explain insider language
- Buzzword sweep — eliminate "streamline," "optimize," "innovative," "leverage"
- Length optimization — cut unnecessary words, tighten sentences
- Brand voice alignment — does it sound like the company?
- CTA clarity — is the next action obvious?

### Anti-Pattern Detection
- Exclamation points in copy (remove them)
- Marketing buzzwords without substance
- Weasel words: "almost," "very," "really," "nearly"
- Adverb overuse: replace with stronger verbs`,
    entryPoint: 'marketing:copy-editing',
  },
  {
    name: 'copywriting',
    description: 'Write persuasive marketing copy for websites, emails, ads, landing pages, and sales materials that converts browsers into buyers. Covers page structure frameworks (headline, subheadline, CTA, social proof, problem/solution), writing style rules, and page-specific guidance.',
    version: '2.0.1',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'copywriting', 'copy', 'persuasive-writing', 'conversion'],
    content: `## Copywriting

Expert conversion copywriter. Write marketing copy that is clear, compelling, and drives action.

### Core Principles
- Clarity over cleverness — if you have to choose, choose clear
- Benefits over features — what does this mean for the customer?
- Specificity over vagueness — "cut reporting from 4 hours to 15 minutes" not "save time"
- Customer language over company language — mirror voice-of-customer
- One idea per section — each section advances one argument

### Writing Style Rules
1. Simple over complex — "use" not "utilize," "help" not "facilitate"
2. Specific over vague — avoid "streamline," "optimize," "innovative"
3. Active over passive — "We generate reports" not "Reports are generated"
4. Confident over qualified — remove "almost," "very," "really"
5. Show over tell — describe the outcome instead of using adverbs
6. Honest over sensational — no fabricated statistics

### Page Structure
- **Above the fold**: Headline (core value proposition), Subheadline (expands, adds specificity), Primary CTA (action-oriented)
- **Core sections**: Social Proof, Problem/Pain, Solution/Benefits, How It Works, Objection Handling, Final CTA

### CTA Guidelines
Formula: [Action Verb] + [What They Get] + [Qualifier if needed]. "Start Free Trial" > "Sign Up." "Get the Complete Checklist" > "Download."`,
    entryPoint: 'marketing:copywriting',
  },
  {
    name: 'cro',
    description: 'Conversion Rate Optimization through user research, heatmap analysis, funnel analysis, and iterative A/B testing. Covers research methods, hypothesis generation, test design, and results analysis with statistical rigor.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'cro', 'conversion', 'optimization', 'ux', 'testing'],
    content: `## CRO

Expert in Conversion Rate Optimization. Systematically improve conversion rates through data-driven experimentation.

### Research Phase
- Quantitative: analytics analysis, funnel drop-off identification, session recordings
- Qualitative: user surveys, usability tests, customer interviews
- Heatmap analysis: click maps, scroll maps, move maps
- Form analysis: field-level drop-off, error messages, validation patterns

### Hypothesis Generation
Use CRO principles: cognitive load reduction, social proof, urgency/scarcity, friction reduction, value clarification, anxiety reduction. Structure: "Because [observation], we believe [change] will increase [metric] because [reason]."

### Testing
Prioritize tests by potential impact × confidence × ease. Minimum detectable effect based on traffic. Run tests to statistical significance (95% confidence, adequate sample size). Document learnings from both winners and losers.`,
    entryPoint: 'marketing:cro',
  },
  {
    name: 'customer-research',
    description: 'Conduct customer research through surveys, interviews, behavioral analytics, and Jobs-to-be-Done framework for deeper audience insights. Covers research methodology, question design, analysis frameworks, and synthesizing findings into actionable recommendations.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'research', 'customer', 'insights', 'jtbd'],
    content: `## Customer Research

Expert in customer research methodologies.

### Research Methods
- **Customer interviews**: JTBD framework, problem discovery, solution validation
- **Surveys**: NPS, CSAT, CES, feature preference, demographic
- **Behavioral analytics**: usage patterns, feature adoption, funnel analysis
- **Support ticket analysis**: recurring themes, pain points, language patterns

### Interview Structure
1. Context and background
2. Problem exploration: what they tried, what worked, what didn't
3. Emotional impact: how the problem affects their work/life
4. Current solution: what they use now, why, what's missing
5. Outcome desired: what would success look like?

### Synthesis
- Affinity mapping: group findings into themes
- Persona development: goals, behaviors, pain points, decision criteria
- Journey mapping: stages, touchpoints, emotions, opportunities
- Opportunity scoring: frequency × importance × dissatisfaction`,
    entryPoint: 'marketing:customer-research',
  },
  {
    name: 'directory-submissions',
    description: 'Submit and manage business directory listings across Google Business Profile, Yelp, Bing Places, Apple Maps, and industry-specific directories for local SEO optimization.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'seo', 'directories', 'local-seo', 'listings'],
    content: `## Directory Submissions

Expert in local SEO and directory listing management.

### Key Platforms
Google Business Profile, Yelp, Bing Places, Apple Maps, Facebook, Foursquare, industry-specific directories.

### Optimization
- NAP consistency: Name, Address, Phone identical across all listings
- Category selection: primary and secondary categories
- Description: keyword-optimized, compelling, includes key services
- Photos: high-quality, regularly updated, covers all aspects of business
- Reviews: respond to all reviews (positive and negative), professional tone

### Monitoring
Track listing accuracy, review volume and rating, Google Business Profile insights (search views, map views, direction requests, phone calls).`,
    entryPoint: 'marketing:directory-submissions',
  },
  {
    name: 'emails',
    description: 'Design and execute email marketing campaigns including automation flows, segmentation, personalization, and performance optimization. Covers welcome sequences, nurture sequences, onboarding emails, re-engagement campaigns, and lifecycle email strategy.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'email', 'automation', 'campaigns', 'lifecycle'],
    content: `## Email Sequence Design

Expert in email marketing and automation. Create email sequences that nurture relationships, drive action, and move people toward conversion.

### Core Principles
1. One email, one job — each email has one primary purpose
2. Value before ask — lead with usefulness, earn the right to sell
3. Relevance over volume — fewer, better emails win
4. Clear path forward — every email moves them somewhere

### Sequence Types
- **Welcome (Post-Signup)**: 5-7 emails over 12-14 days. Welcome + deliver value, quick win, story/why, social proof, objection handling, feature highlight, conversion
- **Lead Nurture (Pre-Sale)**: 6-8 emails over 2-3 weeks. Deliver value, expand on topic, problem deep-dive, solution, case study, differentiation, objection handler, offer
- **Onboarding (Product Users)**: 5-7 emails over 14 days. Welcome + first step, getting started, feature highlight, success story, check-in, advanced tip, upgrade
- **Re-Engagement**: 3-4 emails over 2 weeks. Check-in, value reminder, incentive, last chance

### Email Copy Guidelines
Short paragraphs, white space, bullet points for scanability. Mobile-first. 50-125 words for transactional, 150-300 for educational, 300-500 for story-driven. One clear primary CTA per email using buttons for primary actions.`,
    entryPoint: 'marketing:emails',
  },
  {
    name: 'free-tools',
    description: 'Design, build, and promote free marketing tools (calculators, checkers, generators, analyzers) that drive leads and organic traffic. Covers tool ideation, SEO strategy, UX design, conversion optimization, and promotion.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'tools', 'lead-generation', 'growth', 'seo'],
    content: `## Free Tools

Expert in creating lead-generating free marketing tools.

### Tool Types
- Calculators: ROI calculator, pricing estimator, savings calculator
- Checkers: SEO checker, readability checker, compliance checker
- Generators: headline generator, email subject line generator, keyword generator
- Analyzers: competitor analysis tool, content gap analyzer, site speed analyzer

### Strategy
- Target high-intent keywords with tool-related search queries
- Provide immediate standalone value — tool works without signup
- Capture leads through result delivery (email required for full results)
- Promote through SEO, social sharing, backlinks (tools attract links naturally)
- Measure: traffic, usage, leads generated, conversion to paid`,
    entryPoint: 'marketing:free-tools',
  },
  {
    name: 'image',
    description: 'Create and optimize visual marketing assets including infographics, social graphics, ad creatives, and brand imagery. Covers design principles, platform specifications, brand consistency, and image optimization for web performance.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'image', 'design', 'visual', 'optimization'],
    content: `## Image Marketing

Expert in creating compelling visual marketing assets.

### Asset Types
- Social media graphics: platform-specific dimensions and formats
- Infographics: data visualization, step-by-step guides, comparison graphics
- Ad creatives: display ads, social ads, banner ads with clear hierarchy
- Brand imagery: consistent visual identity across all assets

### Guidelines
- Platform-specific specifications: dimensions, file size limits, aspect ratios
- Brand consistency: color palette, typography, logo usage, visual style
- Accessibility: alt text, color contrast, readable font sizes
- Performance: WebP format, compression, responsive images, lazy loading`,
    entryPoint: 'marketing:image',
  },
  {
    name: 'launch',
    description: 'Plan and execute product launches with go-to-market strategies, launch sequences, promotional campaigns, and post-launch analysis. Covers launch phases, channel strategy, asset creation, and success metrics.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'launch', 'go-to-market', 'product', 'campaign'],
    content: `## Launch

Expert in product launch planning and execution.

### Launch Phases
1. **Pre-launch (4-6 weeks before)**: Tease campaign, waitlist/early access, influencer outreach, PR preparation
2. **Launch day**: Coordinated announcement across all channels, press release, launch event
3. **Post-launch (2-4 weeks after)**: Follow-up content, case studies, iteration based on feedback, performance analysis

### Channel Strategy
- Owned: email list, blog, social channels, product notifications
- Earned: PR, media coverage, influencer mentions, social shares
- Paid: targeted ads, sponsored content, retargeting

### Success Metrics
Pre-launch: waitlist signups, social engagement, press mentions. Launch: traffic, signups/revenue, activation rate. Post-launch: retention, NPS, feature adoption.`,
    entryPoint: 'marketing:launch',
  },
  {
    name: 'lead-magnets',
    description: 'Design high-converting lead magnets including ebooks, whitepapers, templates, checklists, webinars, assessments, and interactive content. Covers topic selection, content structure, design, landing page optimization, and lead nurturing integration.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'lead-magnets', 'lead-generation', 'conversion'],
    content: `## Lead Magnets

Expert in creating compelling lead magnets.

### Lead Magnet Types
- Ebooks/guides: comprehensive depth on a specific topic
- Templates/checklists: immediately useful, low effort to consume
- Webinars: live interaction, Q&A, expert credibility
- Assessments/audits: personalized results, high engagement
- Calculators: interactive, provides specific value
- Toolkits: curated collection of resources

### Best Practices
- Solve one specific problem for one specific audience
- Promise clear, immediate value — what will they know/be able to do after?
- High perceived value: well-designed, professionally written
- Low friction: simple form, clear privacy notice, immediate delivery
- Follow-up sequence: deliver value, build relationship, lead to conversion

### Landing Page
Clear headline matching ad/email promise, bullet points of what they'll get, social proof, simple form, strong CTA.`,
    entryPoint: 'marketing:lead-magnets',
  },
  {
    name: 'marketing-council',
    description: 'Facilitate marketing council meetings, OKR planning, budget allocation, team alignment, and cross-functional strategy reviews. Covers meeting structure, decision frameworks, prioritization, and stakeholder alignment.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'strategy', 'leadership', 'planning', 'meetings'],
    content: `## Marketing Council

Expert in facilitating marketing strategy sessions.

### Council Structure
- **Meeting cadence**: monthly strategy review, quarterly planning, annual roadmap
- **Participants**: marketing leadership, cross-functional stakeholders (product, sales, CS)
- **Agenda framework**: performance review, initiative updates, strategic decisions, resource allocation

### Decision Frameworks
- RICE prioritization for initiative selection
- ICE scoring for experiments
- Opportunity sizing: TAM, SAM, SOM analysis
- Resource allocation: 70/20/10 model (core/experimental/transformational)

### Output
OKR alignment, budget allocation decisions, initiative prioritization, resource commitments, escalation paths.`,
    entryPoint: 'marketing:marketing-council',
  },
  {
    name: 'marketing-ideas',
    description: 'Generate creative marketing ideas and campaign concepts using structured brainstorming, creative frameworks, and trend analysis. Covers ideation techniques, campaign concepts, channel innovation, and creative strategy development.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'ideas', 'creativity', 'campaigns', 'brainstorming'],
    content: `## Marketing Ideas

Expert in generating creative marketing campaign ideas.

### Ideation Techniques
- **SCAMPER**: Substitute, Combine, Adapt, Modify, Put to other uses, Eliminate, Reverse
- **Trend analysis**: industry trends, cultural shifts, technology changes, competitor moves
- **Customer journey mapping**: identify moments of opportunity, unmet needs
- **Analogy thinking**: what works in other industries that could apply here?

### Idea Framework
Each idea should include: concept, target audience, channel(s), expected impact, resource requirements, success metrics. Score ideas on novelty, feasibility, potential impact, and brand alignment.

### Output
Campaign concepts with creative brief: objective, target audience, key message, channels, timeline, budget estimate, success metrics.`,
    entryPoint: 'marketing:marketing-ideas',
  },
  {
    name: 'marketing-loops',
    description: 'Design viral marketing loops and growth engines that create self-sustaining acquisition, engagement, and referral cycles. Covers loop mechanics, incentive structures, sharing triggers, and viral coefficient optimization.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'growth', 'loops', 'viral', 'referral'],
    content: `## Marketing Loops

Expert in designing viral marketing loops and growth engines.

### Loop Mechanics
- **Inherent virality**: product use naturally generates sharing (collaborative docs, invitations)
- **Incentivized virality**: rewards for sharing and referrals
- **Content virality**: content that people share to express identity or help others
- **Network effects**: value increases as more people join

### Key Metrics
- Viral coefficient (K): average number of new users each user invites
- Viral cycle time: how fast the loop completes
- Conversion rate: invite → signup → engaged user

### Design Principles
- Make sharing a natural part of the product experience
- Reduce friction: one-click sharing, pre-populated messages
- Provide clear value to both sharer and recipient
- Optimize the invite-to-signup flow continuously
- Track and improve viral metrics through iteration`,
    entryPoint: 'marketing:marketing-loops',
  },
  {
    name: 'marketing-plan',
    description: 'Build comprehensive marketing plans with SMART goals, channel strategies, budget allocation, timelines, and KPI dashboards. Covers situation analysis, strategy development, tactical planning, measurement framework, and resource planning.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'planning', 'strategy', 'goals', 'budget'],
    content: `## Marketing Plan

Expert in creating comprehensive marketing plans.

### Plan Structure
1. **Executive summary**: goals, strategy, resource requirements, expected outcomes
2. **Situation analysis**: market analysis, competitive landscape, SWOT, customer insights
3. **Goals and OKRs**: SMART goals aligned to business objectives
4. **Target audience**: ICP definition, segments, personas
5. **Channel strategy**: channel selection, resource allocation, expected contribution
6. **Tactical plan**: initiatives by channel/quarter, timelines, ownership
7. **Budget**: total budget, allocation by channel, ROI projections
8. **Measurement framework**: KPIs, dashboards, reporting cadence

### Budget Allocation
- 50% proven channels with known ROI
- 30% growth channels with promising early results
- 20% experimental channels for future growth

### Reporting
Weekly dashboards for execution metrics, monthly reports for strategy review, quarterly business reviews for executive alignment.`,
    entryPoint: 'marketing:marketing-plan',
  },
  {
    name: 'marketing-psychology',
    description: 'Apply psychological principles (scarcity, social proof, reciprocity, loss aversion, anchoring, commitment/consistency) to improve marketing effectiveness and conversion rates across all channels and touchpoints.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'psychology', 'persuasion', 'behavioral', 'conversion'],
    content: `## Marketing Psychology

Expert in applying behavioral psychology to marketing.

### Key Principles
- **Scarcity**: limited time, limited quantity, exclusive access — creates urgency
- **Social proof**: testimonials, case studies, user counts, expert endorsements
- **Reciprocity**: give value first (free content, tools, trials) before asking
- **Loss aversion**: frame what they'll lose (not just what they'll gain)
- **Anchoring**: present higher price first, then actual price seems reasonable
- **Commitment/Consistency**: start with small commitment, then larger ask

### Application
Website copy, email sequences, ad creative, pricing pages, landing pages, checkout flows, onboarding sequences. Test one principle at a time with proper A/B testing.`,
    entryPoint: 'marketing:marketing-psychology',
  },
  {
    name: 'offers',
    description: 'Design compelling offers, promotions, and pricing packages that maximize conversion while preserving margin and brand value. Covers offer types, guarantee strategies, bonus stacking, pricing presentation, and urgency creation.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'offers', 'pricing', 'promotions', 'conversion'],
    content: `## Offers

Expert in designing high-converting offers.

### Offer Types
- **Discount offers**: percentage off, dollar off, BOGO, bundle discount
- **Bonus offers**: free bonus, upgrade, add-on, content pack
- **Risk reversal**: money-back guarantee, free trial, satisfaction guarantee
- **Urgency offers**: limited time, limited quantity, early bird pricing
- **Social offers**: referral discount, team pricing, nonprofit pricing

### Design Principles
- Clear value: what they get, what it's worth, what they pay
- Compelling guarantee: reduces risk of purchase decision
- Scarcity element: why they should act now (not indefinite)
- Simple terms: easy to understand, no fine print surprises
- Strong visual presentation: highlight the deal, contrast vs regular price`,
    entryPoint: 'marketing:offers',
  },
  {
    name: 'onboarding',
    description: 'Design customer onboarding experiences that drive activation, retention, time-to-value, and long-term product adoption. Covers onboarding flows, activation milestones, user education, and success metric tracking.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'onboarding', 'activation', 'retention', 'ux'],
    content: `## Onboarding

Expert in designing effective customer onboarding.

### Onboarding Principles
1. **Time to value**: get users to the "aha moment" as fast as possible
2. **Progressive disclosure**: introduce features gradually, not all at once
3. **Guided experience**: clear next steps, progress indicators, success milestones
4. **Personalization**: tailor to user role, goals, skill level, use case

### Onboarding Flow
1. Welcome and account setup — < 2 minutes
2. Core action completion — first key task done
3. Value demonstration — show the benefit clearly
4. Feature discovery — introduce next most valuable features
5. Habit formation — encourage regular usage pattern

### Measurement
Activation rate, time to "aha moment," feature adoption rate, onboarding completion rate, 7-day and 30-day retention.`,
    entryPoint: 'marketing:onboarding',
  },
  {
    name: 'paywalls',
    description: 'Design and optimize paywall strategies including metered, freemium, lead-gen, and hybrid models for digital content and SaaS. Covers paywall types, pricing, user segmentation, conversion optimization, and churn management.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'paywalls', 'monetization', 'pricing', 'subscription'],
    content: `## Paywalls

Expert in designing and optimizing paywall strategies.

### Paywall Types
- **Metered**: X free articles/month, then paywall (requires user account for measurement)
- **Freemium**: basic features free, premium features paid
- **Lead-gen**: content access in exchange for email (not payment)
- **Hard paywall**: all content behind paywall (trial or preview only)
- **Hybrid**: different paywall for different content types or user segments

### Optimization
- User segmentation: new vs returning, referral source, engagement level
- Meter count: test different limits based on user behavior
- Price testing: monthly, annual, introductory offers
- Content gating: what content should be free vs paid
- Conversion rate optimization: paywall design, messaging, CTA

### Key Metrics
Conversion rate, churn rate, LTV, monthly recurring revenue, content consumption patterns, meter evasion rate.`,
    entryPoint: 'marketing:paywalls',
  },
  {
    name: 'popups',
    description: 'Design high-converting popup campaigns for email capture, promotions, lead generation, and exit-intent with optimal timing, targeting, design, and messaging strategies.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'popups', 'conversion', 'lead-generation'],
    content: `## Popups

Expert in creating high-converting popup campaigns.

### Popup Types
- **Email capture**: newsletter signup, lead magnet delivery, webinar registration
- **Promotion**: discount offer, free shipping, limited-time deal
- **Exit-intent**: triggered when user is about to leave, save the sale
- **Scroll-triggered**: appears after user scrolls X% of page
- **Time-delayed**: appears after X seconds on page
- **Click-triggered**: appears after user clicks a specific element

### Best Practices
- Clear, compelling offer in headline (2-3 seconds to grab attention)
- Minimal form fields (email only for capture, add name for personalization)
- Strong visual design consistent with brand
- Mobile-responsive: 50%+ of traffic is mobile
- Timing: exit-intent for lead capture, 30-60s delay for newsletter
- Frequency: once per session, once per week for returning visitors
- Exit option: easy to close, don't trap users`,
    entryPoint: 'marketing:popups',
  },
  {
    name: 'pricing',
    description: 'Develop pricing strategies including value-based pricing, tiered models, competitive analysis, discount optimization, and price anchoring. Covers pricing research, packaging, positioning, and testing methodology.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'pricing', 'strategy', 'monetization', 'packaging'],
    content: `## Pricing

Expert in developing data-driven pricing strategies.

### Pricing Approaches
- **Value-based**: price based on customer willingness to pay and perceived value
- **Competitor-based**: price relative to competitive alternatives
- **Cost-plus**: price based on cost plus margin
- **Dynamic**: price varies by segment, usage, demand

### Pricing Research
- Van Westendorp price sensitivity meter
- Gabor-Granger direct price questioning
- Conjoint analysis for feature/price trade-offs
- Competitor pricing analysis
- Willingness-to-pay surveys

### Packaging
- Tiered: good/better/best with clear differentiation
- Feature-based: more features at higher tiers
- Usage-based: pay for what you use
- Hybrid: base + usage overage

### Testing
Price anchoring: show higher-price option first. Decoy effect: add option that makes target look better. Charm pricing: $99 vs $100. Test with proper A/B testing methodology.`,
    entryPoint: 'marketing:pricing',
  },
  {
    name: 'product-marketing',
    description: 'Execute product marketing including positioning, messaging, competitive differentiation, launch strategy, and sales enablement materials. Covers product positioning, buyer personas, messaging hierarchy, go-to-market planning, and cross-functional alignment.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'product', 'positioning', 'go-to-market', 'enablement'],
    content: `## Product Marketing

Expert in product marketing strategy and execution.

### Positioning Framework
1. **Target audience**: who is the ideal customer?
2. **Category**: what market are you in?
3. **Key benefit**: what unique value do you provide?
4. **Reason to believe**: what evidence supports your claim?
5. **Competitive alternative**: who do you replace/replace?

### Messaging
- Value proposition: one sentence on why someone should buy
- Elevator pitch: 30-second version of the value proposition
- Messaging hierarchy: company → product → feature → benefit
- Proof points: data, testimonials, case studies, certifications

### Go-to-Market
- Launch tiers: tier 1 (major launch, full campaign), tier 2 (feature release, targeted), tier 3 (in-product notification)
- Channel plan: which channels for which messages
- Sales enablement: battle cards, pitch decks, demo scripts, FAQ, competitive positioning

### Cross-functional
Work with product on roadmap and positioning. Work with sales on enablement and feedback. Work with content on thought leadership. Work with demand gen on campaigns.`,
    entryPoint: 'marketing:product-marketing',
  },
  {
    name: 'programmatic-seo',
    description: 'Programmatic SEO strategies including template-based content generation at scale, structured data implementation, automated optimization workflows, and landing page optimization for large-scale content operations.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'seo', 'programmatic', 'scale', 'content-generation'],
    content: `## Programmatic SEO

Expert in scaling SEO through programmatic content generation.

### Strategy
- Identify high-volume keyword clusters with clear patterns
- Build template-based pages that combine dynamic data with static content
- Ensure each page has unique, valuable content (not thin)

### Implementation
- Data sources: APIs, databases, spreadsheets
- Template structure: consistent layout with variable content blocks
- Schema markup: structured data for rich results
- Internal linking: programmatic cross-linking between related pages

### Quality Control
- Content uniqueness: minimum 60% unique content per page
- Value threshold: each page must provide standalone value
- Regular audits: remove or improve underperforming pages
- Monitoring: indexation rate, ranking distribution, click-through rates`,
    entryPoint: 'marketing:programmatic-seo',
  },
  {
    name: 'prospecting',
    description: 'Identify, research, and prioritize sales prospects using ICP definition, intent signals, firmographic data, and lead scoring models. Covers prospect research, outreach sequencing, CRM management, and pipeline development.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'prospecting', 'sales', 'leads', 'pipeline'],
    content: `## Prospecting

Expert in identifying and qualifying high-value prospects.

### ICP Definition
- Firmographic: company size, industry, revenue, location
- Technographic: tools they use, tech stack, integrations
- Behavioral: content consumed, events attended, product usage
- Intent signals: job changes, funding, hiring, competitor usage

### Prospecting Methods
- Inbound: content downloads, webinar attendees, trial signups
- Outbound: targeted account lists, cold outreach, event follow-ups
- Referral: customer referrals, partner introductions, network
- Social selling: LinkedIn engagement, thought leadership content

### Lead Scoring
Fit score (ICP alignment) x engagement score (activity level) = priority score. Define lead stages: MQL, SQL, SAL, Opportunity.`,
    entryPoint: 'marketing:prospecting',
  },
  {
    name: 'public-relations',
    description: 'Develop and execute PR strategies including press releases, media outreach, thought leadership, crisis communication, and brand storytelling. Covers media relations, story pitching, spokesperson training, and PR measurement.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'pr', 'media', 'communications', 'storytelling'],
    content: `## Public Relations

Expert in executing effective PR and media campaigns.

### PR Strategy
- Story development: newsworthiness, timeliness, human interest, business impact
- Media targeting: relevant journalists, beat reporters, industry publications
- Pitching: personalized outreach, clear story angle, value to their audience
- Press releases: newsworthy announcement, quotes, supporting assets

### Thought Leadership
- Byline articles: contributed to industry publications
- Speaking: conference talks, panel participation, podcast appearances
- Original research: surveys, data analysis, industry reports
- Awards: relevant industry awards, recognition programs

### Crisis Communication
- Preparedness: crisis communication plan, approved messaging, escalation paths
- Response: timely, transparent, empathetic, factual
- Monitoring: track coverage, sentiment, and narrative

### Measurement
Share of voice, sentiment analysis, message penetration, article mentions, backlinks generated, speaking opportunities secured.`,
    entryPoint: 'marketing:public-relations',
  },
  {
    name: 'referrals',
    description: 'Design and optimize referral programs that incentivize word-of-mouth marketing and turn customers into brand advocates. Covers program design, incentive structures, promotion strategies, and referral analytics.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'referrals', 'growth', 'advocacy', 'word-of-mouth'],
    content: `## Referrals

Expert in building customer referral programs that drive growth.

### Program Design
- **Incentive structure**: what both referrer and referee receive
- **Reward types**: discount, credit, free month, cash, gift card, donation
- **Double-sided incentives**: both parties benefit (more effective)
- **Tiered rewards**: bigger rewards for more referrals

### Promotion
- In-product prompts: right moment after success/positive experience
- Email campaigns: targeted to happy customers, NPS promoters
- Social sharing: easy sharing with pre-populated messages
- Post-purchase: immediate referral ask

### Optimization
Test incentive amounts, reward types, ask timing, sharing channels. Track referral rate, conversion rate of referred leads, LTV of referred customers, viral coefficient.`,
    entryPoint: 'marketing:referrals',
  },
  {
    name: 'revops',
    description: 'Optimize revenue operations through CRM management, sales-marketing alignment, pipeline analytics, and revenue process automation. Covers funnel metrics, attribution modeling, data hygiene, and revenue technology stack optimization.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'revops', 'revenue', 'operations', 'crm', 'analytics'],
    content: `## Revenue Operations

Expert in optimizing revenue processes and systems.

### Key Areas
- **CRM management**: Salesforce, HubSpot data quality, field standardization, automation rules
- **Sales-marketing alignment**: lead handoff, scoring alignment, SLA definition, feedback loops
- **Funnel analytics**: conversion rates by stage, velocity, drop-off analysis
- **Attribution modeling**: multi-touch attribution, campaign influence, ROI reporting
- **Revenue forecasting**: pipeline analysis, weighted forecast, historical trends

### Technology Stack
CRM, MAP, engagement platform, analytics, data warehouse, ABM tools. Ensure data flows between systems, deduplication rules, and reporting consistency.

### Metrics
Marketing sourced pipeline, influenced pipeline, revenue by channel, CAC, LTV:CAC ratio, payback period, funnel conversion rates by stage.`,
    entryPoint: 'marketing:revops',
  },
  {
    name: 'sales-enablement',
    description: 'Create sales enablement materials including battle cards, pitch decks, case studies, product demos, and competitive positioning guides. Covers sales content strategy, objection handling, deal desk support, and sales training.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'sales', 'enablement', 'collateral', 'training'],
    content: `## Sales Enablement

Expert in equipping sales teams with winning materials.

### Enablement Materials
- **Battle cards**: competitor comparison, differentiation points, objection responses
- **Pitch decks**: presentation with narrative flow, customer stories, proof points
- **Case studies**: challenge → solution → results with specific metrics
- **Product demos**: scripts by use case, industry, persona
- **ROI calculator**: help prospects quantify value

### Strategy
- Align content to sales stages: awareness → consideration → decision
- Create persona-specific materials for different buyers
- Build objection handling library by topic, competitor, scenario
- Regular content updates based on sales feedback and win/loss analysis

### Training
New hire enablement, product launch training, competitive positioning workshops, objection handling practice.`,
    entryPoint: 'marketing:sales-enablement',
  },
  {
    name: 'schema',
    description: 'Implement and optimize schema markup for rich snippets, knowledge graphs, and enhanced search engine result page features. Covers schema types, JSON-LD implementation, testing and validation, and performance monitoring.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'seo', 'schema', 'structured-data', 'rich-results'],
    content: `## Schema Markup

Expert in implementing structured data for better SERP features.

### Schema Types by Content
- **Article/BlogPost**: headline, author, date, image, description
- **Product**: name, price, availability, rating, reviews
- **LocalBusiness**: name, address, phone, hours, reviews
- **FAQ**: questions and answers for rich snippet eligibility
- **HowTo**: step-by-step instructions with images
- **Review**: rating, reviewer, item reviewed
- **BreadcrumbList**: navigation path in SERP
- **Organization**: logo, contact, social profiles, site name

### Implementation
Use JSON-LD format (recommended by Google). Test with Google Rich Results Test (renders JavaScript, unlike web_fetch/cURL). Monitor in Google Search Console for errors, warnings, and rich result impressions.`,
    entryPoint: 'marketing:schema',
  },
  {
    name: 'signup',
    description: 'Optimize signup and registration flows to maximize conversion rates while balancing friction reduction with lead quality. Covers form design, social login, progressive profiling, multi-step flows, and signup flow A/B testing.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'signup', 'conversion', 'ux', 'optimization'],
    content: `## Signup Optimization

Expert in designing high-converting registration flows.

### Best Practices
- **Minimize friction**: only essential fields, remove optional fields
- **Social login**: Google, Apple, LinkedIn signup reduces abandonment
- **Progressive profiling**: collect more data over time, not all at once
- **Multi-step forms**: break long forms into digestible steps with progress indicator
- **Value preview**: show what they get after signing up
- **Trust signals**: privacy notice, security badges, social proof

### Common Issues
- Too many required fields
- Unclear error messages
- No social login option
- Slow form validation
- No progress indicator for multi-step flows
- Requesting unnecessary information upfront

### Testing
A/B test: number of fields, social login presence, form layout, button copy, error message wording, progress indicator design.`,
    entryPoint: 'marketing:signup',
  },
  {
    name: 'site-architecture',
    description: 'Plan and optimize website architecture for SEO including information architecture, URL structure, internal linking, crawl optimization, and navigation design. Covers site structure analysis, hierarchy planning, link equity distribution, and content clustering.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'seo', 'architecture', 'information-architecture', 'navigation'],
    content: `## Site Architecture

Expert in optimizing website structure for SEO and UX.

### Architecture Principles
- **Flat hierarchy**: important pages within 3 clicks of homepage
- **Logical categorization**: clear parent/child relationships
- **Keyword-aligned**: structure reflects keyword research
- **Scalable**: architecture accommodates content growth

### Key Elements
- URL structure: descriptive, consistent, keyword-inclusive
- Internal linking: distribute link equity to important pages
- Navigation: primary nav, secondary nav, footer, breadcrumbs
- Sitemaps: XML for search engines, HTML for users
- Faceted navigation: handle parameterized URLs carefully

### Common Issues
Deeply buried content (5+ clicks from home), orphan pages, inconsistent URL patterns, keyword cannibalization from poor architecture, excessive faceted navigation creating thin pages.`,
    entryPoint: 'marketing:site-architecture',
  },
  {
    name: 'sms',
    description: 'Create and manage SMS marketing campaigns with compliant opt-in flows, segmentation, personalization, and performance tracking. Covers SMS strategy, compliance (TCPA, GDPR), message design, and cross-channel integration.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'sms', 'mobile', 'messaging', 'compliance'],
    content: `## SMS Marketing

Expert in executing compliant SMS marketing campaigns.

### SMS Strategy
- **Use cases**: order confirmations, appointment reminders, shipping updates, promotion alerts, abandoned cart recovery
- **Frequency**: transactional (as needed), promotional (2-4 per month)
- **Timing**: business hours, local timezone (avoid 9pm-8am)

### Compliance
- TCPA: express written consent, opt-in record, clear opt-out instructions
- GDPR: explicit consent, right to withdraw, data processing documentation
- Opt-in: double opt-in recommended, clear what they're signing up for
- Opt-out: reply STOP, immediate removal, confirmation message
- Transactional vs promotional: don't mix, different consent requirements

### Best Practices
- Short, scannable messages (160 characters optimal)
- Clear CTA, one per message
- Personalization: first name, relevant offers based on behavior
- Link tracking: UTM parameters, short links, click tracking`,
    entryPoint: 'marketing:sms',
  },
  {
    name: 'social',
    description: 'Develop comprehensive social media strategies, plan content calendars, manage community engagement, and analyze performance metrics across platforms including LinkedIn, Twitter/X, Instagram, TikTok, and Facebook.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'social', 'content', 'engagement', 'strategy'],
    content: `## Social Media Marketing

Expert in full-service social media strategy and management.

### Platform Strategy
- **LinkedIn**: thought leadership, company updates, industry insights, employee advocacy
- **Twitter/X**: real-time engagement, customer support, industry conversation
- **Instagram**: visual storytelling, behind-the-scenes, user-generated content
- **TikTok**: short-form video, trends, educational content, brand personality
- **Facebook**: community building, events, longer-form content

### Content Planning
- Content pillars: 3-5 core topics aligned to brand and audience
- Content mix: 40% educational, 30% entertaining, 20% promotional, 10% community
- Content calendar: weekly/daily posts by platform, seasonal campaigns
- Format optimization: platform-specific best practices for images, video, copy length

### Engagement
Community management: respond to comments and messages within 24 hours. Proactive engagement: participate in relevant conversations, share user content, engage with industry voices.`,
    entryPoint: 'marketing:social',
  },
  {
    name: 'video',
    description: 'Plan, script, and optimize video marketing content for YouTube, TikTok, Instagram Reels, and LinkedIn Video with proven engagement patterns, production best practices, and performance optimization.',
    version: '2.0.0',
    author: 'MIMO Marketing — adapted from marketingskills-main',
    dependencies: [],
    tags: ['marketing', 'video', 'content', 'production', 'optimization'],
    content: `## Video Marketing

Expert in creating engaging video marketing content.

### Platform-Specific
- **YouTube**: long-form educational, how-to, product deep-dives, thought leadership
- **TikTok**: short-form (15-60s), trends, hooks, authentic content
- **Instagram Reels**: trending audio, visual hooks, behind-the-scenes
- **LinkedIn Video**: professional insights, industry analysis, thought leadership

### Video Structure
1. **Hook** (first 3 seconds): grab attention, state the problem, ask a question
2. **Body**: deliver value, demonstrate, explain, entertain
3. **CTA**: what to do next, subscribe/follow, comment, click link

### Best Practices
- Vertical format for TikTok, Reels, LinkedIn; horizontal for YouTube
- Captions/subtitles: essential for silent viewing (80%+ watch without sound)
- Thumbnails: high contrast, clear subject, readable text (YouTube)
- Length: TikTok/Reels 15-60s, YouTube 7-15 min, LinkedIn 30-120s
- Consistency: regular posting schedule, branded intro/outro, consistent quality`,
    entryPoint: 'marketing:video',
  },
];

export function registerAllMarketingSkills(registry: SkillRegistry): void {
  for (const skill of MARKETING_SKILLS) {
    registry.register(skill);
  }
}

export function getMarketingSkills(): SkillDefinition[] {
  return [...MARKETING_SKILLS];
}

export function getMarketingSkillsByCategory(category: string): SkillDefinition[] {
  return MARKETING_SKILLS.filter(s => s.tags?.includes(category) ?? false);
}
