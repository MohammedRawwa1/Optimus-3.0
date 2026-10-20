/**
 * CLI: social-skills commands — list and use 17 social media skills
 */

export async function runSocialCommand(args: string[]): Promise<void> {
  const sub = args[0] || 'list';

  switch (sub) {
    case 'list': {
      const skills = [
        'analytics-dashboard', 'content-matrix', 'gemini-carousel',
        'gemini-infographic', 'graphic-designer', 'hook-generator',
        'newsletter-voice', 'niche-research', 'pinned-comment',
        'post-formatter', 'post-scorer', 'post-writer', 'profile-optimizer',
        'quote-post', 'reels-scripting', 'voice-builder', 'youtube-thumbnail',
      ];

      console.log(`\n  📱 Social Media Skills — ${skills.length} total\n`);
      
      for (let i = 0; i < skills.length; i += 3) {
        const row = skills.slice(i, i + 3);
        console.log('   ' + row.map(s => s.padEnd(22)).join(''));
      }
      
      console.log('\n  Use: mimo social info <skill-name>\n');
      break;
    }

    case 'info': {
      const skillName = args[1];
      if (!skillName) { console.error('[social] Usage: mimo social info <skill-name>'); return; }
      console.log(`\n  📋 Social Skill: ${skillName}\n`);
      console.log('  Use the @optimus/social-skills package:\n');
      console.log('  > import { getSocialSkills, registerAllSocialSkills } from "@optimus/social-skills"');
      console.log('  > const skills = getSocialSkills()\n');
      break;
    }

    default:
      console.error(`[social] Unknown subcommand: ${sub}`);
      console.log('  Available: list, info');
  }
}

export function getSocialHelp(): string {
  return [
    '  social       List and use 17 social media skills (content, analytics, design)',
    '               mimo social <list|info> [name]',
  ].join('\n');
}
