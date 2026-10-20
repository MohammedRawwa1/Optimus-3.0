import { pruneToolResults, microCompact, estimateMessageTokens } from '../../packages/orchestrator/src/compaction.js';
import type { LLMMessage } from '../../packages/orchestrator/src/providers.js';
import type { EvalScenario } from '../harness.js';

/**
 * Failure mode: repeated or oversized tool observations overflow the context
 * window, so the agent forgets the task or the provider rejects the request.
 */
export const compaction: EvalScenario = {
  id: 'compaction',
  subsystem: 'compaction',
  failureMode: 'Unbounded tool observations overflow the context window',
  async run(ctx) {
    const big = (n: number) => 'x'.repeat(n);
    const messages: LLMMessage[] = [
      { role: 'user', content: 'read the config' },
      { role: 'tool', content: big(5_000) },            // old + oversized → elided
      { role: 'assistant', content: 'reading again' },
      { role: 'tool', content: big(5_000) },            // duplicate + old → deduped
      { role: 'tool', content: 'recent-small' },         // protected
      { role: 'tool', content: 'recent-small' },         // protected (kept verbatim)
    ];

    const pruned = pruneToolResults(messages, { keepRecentToolResults: 2 });

    ctx.check('duplicate tool results are deduped', pruned.deduped >= 1, `deduped=${pruned.deduped}`);
    ctx.check('oversized old results are elided', pruned.elided >= 1, `elided=${pruned.elided}`);
    ctx.check('tokens are actually saved', pruned.savedTokens > 0, `saved=${pruned.savedTokens}`);
    ctx.check(
      'most recent results stay verbatim',
      pruned.messages[4].content === 'recent-small' && pruned.messages[5].content === 'recent-small',
    );
    ctx.check(
      'the input array is not mutated',
      messages[1].content.length === 5_000,
    );
    ctx.check(
      'pruning reduces total tokens',
      estimateMessageTokens(pruned.messages) < estimateMessageTokens(messages),
    );

    const micro = microCompact(messages, { keepRecentToolResults: 1, maxToolResultChars: 100 });
    ctx.check('micro compaction elides too', micro.elided >= 1 && micro.savedTokens > 0);
  },
};

export default compaction;
