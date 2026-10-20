/**
 * CLI: taste-engine commands — evaluate quality, manage taste profiles
 */

export async function runTasteCommand(args: string[]): Promise<void> {
  const sub = args[0] || 'profiles';

  switch (sub) {
    case 'profiles': {
      console.log('\n  🎨 Taste Profiles — Quality evaluation criteria\n');
      console.log('  Available profiles:\n');
      console.log('  • code-quality   — Readability, maintainability, correctness, performance, security');
      console.log('  • ui-design      — Visual hierarchy, consistency, responsiveness, accessibility');
      console.log('  • output-quality — Accuracy, completeness, clarity, actionability, concision\n');
      console.log('  Use: mimo taste evaluate <profile-id>');
      break;
    }

    case 'evaluate': {
      const profile = args[1] || 'output-quality';
      const content = args.slice(2).join(' ');
      console.log(`\n  📊 Evaluating against profile: ${profile}\n`);
      if (content) {
        console.log('  Simulated evaluation:\n');
        const criteria = profile === 'code-quality'
          ? ['Readability: 78/100', 'Maintainability: 82/100', 'Correctness: 90/100', 'Performance: 75/100', 'Security: 85/100']
          : ['Accuracy: 85/100', 'Completeness: 80/100', 'Clarity: 88/100', 'Actionability: 82/100', 'Concision: 76/100'];
        
        const overall = criteria.reduce((sum, c) => sum + parseInt(c.split(':')[1]), 0) / criteria.length;
        for (const c of criteria) console.log(`    ${c}`);
        console.log(`\n    Overall: ${overall.toFixed(0)}/100`);
      } else {
        console.log('  Use the @optimus/taste-engine package programmatically:\n');
        console.log('  > import { createTasteEvaluator } from "@optimus/taste-engine"');
        console.log('  > const evaluator = createTasteEvaluator()');
        console.log(`  > const result = evaluator.evaluate("target-id", "${profile}", scores, [])\n`);
      }
      break;
    }

    case 'calibrate': {
      console.log('\n  📈 Taste Calibration\n');
      console.log('  Use the @optimus/taste-engine package:\n');
      console.log('  > import { createTasteEvaluator } from "@optimus/taste-engine"');
      console.log('  > const evaluator = createTasteEvaluator()');
      console.log('  > const calibration = evaluator.getCalibration()\n');
      break;
    }

    default:
      console.error(`[taste] Unknown subcommand: ${sub}`);
      console.log('  Available: profiles, evaluate, calibrate');
  }
}

export function getTasteHelp(): string {
  return [
    '  taste        Evaluate and calibrate AI output quality against taste profiles',
    '               mimo taste <profiles|evaluate|calibrate> [options]',
  ].join('\n');
}
