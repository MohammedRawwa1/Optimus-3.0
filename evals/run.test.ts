import { describe, it, expect } from 'vitest';
import { runScenario, type EvalResult } from './harness.js';
import { SCENARIOS } from './scenarios/index.js';

/**
 * The eval runner. Each scenario is one `it`, so a failure names the exact
 * failure mode and subsystem that regressed. Run with:
 *
 *   pnpm evals
 *
 * which is kept separate from the unit suite (`pnpm test`).
 */
function format(result: EvalResult): string {
  const failed = result.checks.filter((c) => !c.ok);
  const lines = [
    `${result.id} [${result.subsystem}]`,
    `failure mode: ${result.failureMode}`,
    ...(result.error ? [`threw: ${result.error}`] : []),
    ...failed.map((c) => `  ✗ ${c.name}${c.detail ? ` — ${c.detail}` : ''}`),
  ];
  return lines.join('\n');
}

describe('optimus eval corpus', () => {
  it('registers 10 priority scenarios', () => {
    expect(SCENARIOS.length).toBe(10);
    expect(new Set(SCENARIOS.map((s) => s.id)).size).toBe(SCENARIOS.length);
  });

  for (const scenario of SCENARIOS) {
    describe(scenario.subsystem, () => {
      it(`${scenario.id}: ${scenario.failureMode}`, async () => {
        const result = await runScenario(scenario);
        expect(result.passed, format(result)).toBe(true);
      });
    });
  }
});
