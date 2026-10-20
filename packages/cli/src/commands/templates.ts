/**
 * CLI: agent-templates commands — list, search, and use agent templates
 */

export async function runTemplatesCommand(args: string[]): Promise<void> {
  const sub = args[0] || 'list';

  switch (sub) {
    case 'list': {
      console.log('\n  🧠 Agent Templates — Configurations for 15+ AI platforms\n');
      console.log('  ┌──────────────────────┬──────────────────────────────────────────────────────┐');
      console.log('  │ Template              │ Platform             │ Role                        │');
      console.log('  ├──────────────────────┼──────────────────────────────────────────────────────┤');

      const templates = [
        ['claude-opus', 'Anthropic', 'General reasoning'],
        ['claude-sonnet', 'Anthropic', 'Balanced assistant'],
        ['claude-haiku', 'Anthropic', 'Fast assistant'],
        ['gpt-4', 'OpenAI', 'General reasoning'],
        ['gpt-4o', 'OpenAI', 'Multimodal assistant'],
        ['gemini-ultra', 'Google', 'Multimodal reasoning'],
        ['llama-3', 'Meta', 'Open source assistant'],
        ['mistral-large', 'Mistral', 'Efficient reasoning'],
        ['mimo-senior-engineer', 'MIMO', 'Software engineering'],
        ['mimo-security-analyst', 'MIMO', 'Security analysis'],
        ['mimo-architect', 'MIMO', 'System architecture'],
        ['mimo-devops', 'MIMO', 'DevOps engineering'],
      ];

      for (const [name, platform, role] of templates) {
        console.log(`  │ ${name.padEnd(22)}│ ${platform.padEnd(20)}│ ${role.padEnd(27)}│`);
      }
      console.log('  └──────────────────────┴──────────────────────────────────────────────────────┘\n');
      console.log('  Use: mimo templates info <template-id>');
      console.log('  Use: mimo templates search <query>\n');
      break;
    }

    case 'search': {
      const query = args.slice(1).join(' ');
      if (!query) { console.error('[templates] Usage: mimo templates search <query>'); return; }
      console.log(`\n  🔍 Searching agent templates for: "${query}"\n`);
      console.log('  Use the @optimus/agent-templates package programmatically:\n');
      console.log('  > import { createAgentTemplateRegistry } from "@optimus/agent-templates"');
      console.log('  > const registry = createAgentTemplateRegistry()');
      console.log('  > const results = registry.search("' + query + '")\n');
      break;
    }

    case 'info': {
      const templateId = args[1];
      if (!templateId) { console.error('[templates] Usage: mimo templates info <template-id>'); return; }
      console.log(`\n  📋 Template: ${templateId}\n`);
      console.log('  Use the @optimus/agent-templates package:\n');
      console.log('  > import { createAgentTemplateRegistry } from "@optimus/agent-templates"');
      console.log('  > const registry = createAgentTemplateRegistry()');
      console.log(`  > const tpl = registry.getTemplate("${templateId}")\n`);
      break;
    }

    default:
      console.error(`[templates] Unknown subcommand: ${sub}`);
      console.log('  Available: list, search, info');
  }
}

export function getTemplatesHelp(): string {
  return [
    '  templates    List, search, and use agent templates from 15+ AI platforms',
    '               mimo templates <list|search|info> [id]',
  ].join('\n');
}
