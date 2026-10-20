/**
 * CLI: marketing-skills commands — list and use 47 marketing skills
 */

export async function runMarketingCommand(args: string[]): Promise<void> {
  const sub = args[0] || 'list';

  switch (sub) {
    case 'list': {
      const skills = [
        'ab-testing', 'ad-creative', 'ads', 'ai-seo', 'analytics', 'aso',
        'churn-prevention', 'cold-email', 'co-marketing', 'community-marketing',
        'competitor-profiling', 'competitors', 'content-strategy', 'copy-editing',
        'copywriting', 'cro', 'customer-research', 'directory-submissions',
        'emails', 'free-tools', 'image', 'launch', 'lead-magnets',
        'marketing-council', 'marketing-ideas', 'marketing-loops', 'marketing-plan',
        'marketing-psychology', 'offers', 'onboarding', 'paywalls', 'popups',
        'pricing', 'product-marketing', 'programmatic-seo', 'prospecting',
        'public-relations', 'referrals', 'revops', 'sales-enablement', 'schema',
        'seo-audit', 'signup', 'site-architecture', 'sms', 'social', 'video',
      ];

      console.log(`\n  📢 Marketing Skills — ${skills.length} total\n`);
      
      // Print in columns
      for (let i = 0; i < skills.length; i += 4) {
        const row = skills.slice(i, i + 4);
        console.log('   ' + row.map(s => s.padEnd(22)).join(''));
      }
      
      console.log('\n  Use: mimo marketing info <skill-name>');
      console.log('  Use: mimo marketing search <query>\n');
      break;
    }

    case 'info': {
      const skillName = args[1];
      if (!skillName) { console.error('[marketing] Usage: mimo marketing info <skill-name>'); return; }
      console.log(`\n  📋 Marketing Skill: ${skillName}\n`);
      console.log('  Use the @optimus/marketing-skills package:\n');
      console.log('  > import { getMarketingSkills, registerAllMarketingSkills } from "@optimus/marketing-skills"');
      console.log('  > const skills = getMarketingSkills()\n');
      break;
    }

    case 'search': {
      const query = args.slice(1).join(' ');
      if (!query) { console.error('[marketing] Usage: mimo marketing search <query>'); return; }
      console.log(`\n  🔍 Searching marketing skills for: "${query}"\n`);
      console.log('  > import { registerAllMarketingSkills } from "@optimus/marketing-skills"');
      console.log('  > import { createSkillRegistry } from "@optimus/skills-engine"');
      console.log('  > const registry = createSkillRegistry()');
      console.log('  > registerAllMarketingSkills(registry)');
      console.log(`  > const results = registry.search("${query}")\n`);
      break;
    }

    default:
      console.error(`[marketing] Unknown subcommand: ${sub}`);
      console.log('  Available: list, info, search');
  }
}

export function getMarketingHelp(): string {
  return [
    '  marketing    List and use 47 AI-powered marketing skills (SEO, content, ads, email, etc.)',
    '               mimo marketing <list|info|search> [name]',
  ].join('\n');
}
