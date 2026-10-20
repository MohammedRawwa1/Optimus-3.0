import { GatewayRegistry, createTelegramAdapter, createDiscordAdapter, createSlackAdapter } from '../../packages/orchestrator/src/gateways.js';
import type { EvalScenario } from '../harness.js';

/**
 * Failure mode: one flooded/rate-limited delivery surface blocks or crashes the
 * others, or an unregistered destination silently swallows the message.
 */
export const deliveryFloodWire: EvalScenario = {
  id: 'delivery_flood_wire',
  subsystem: 'gateway registry',
  failureMode: 'A rate-limited surface blocks delivery to the others; unknown surface drops silently',
  async run(ctx) {
    const calls: Record<string, number> = {};
    const fetchImpl = (async (url: string) => {
      calls[url] = (calls[url] ?? 0) + 1;
      if (url.includes('discord')) return new Response('rate limited', { status: 429 });
      return new Response('ok', { status: 200 });
    }) as unknown as typeof fetch;

    const registry = new GatewayRegistry();
    registry.register(createTelegramAdapter({ botToken: 't', chatId: 'c' }, fetchImpl));
    registry.register(createDiscordAdapter({ webhookUrl: 'https://discord.example/hook' }, fetchImpl));
    registry.register(createSlackAdapter({ webhookUrl: 'https://slack.example/hook' }, fetchImpl));

    const results = await registry.broadcast({ text: 'build finished' });
    ctx.equals('every surface is attempted despite one failing', results.length, 3);

    const byId = Object.fromEntries(results.map((r) => [r.adapter, r]));
    ctx.equals('telegram delivered', byId.telegram?.ok, true);
    ctx.equals('slack delivered', byId.slack?.ok, true);
    ctx.equals('flooded surface reports not-ok', byId.discord?.ok, false);
    ctx.equals('flooded surface surfaces HTTP 429', byId.discord?.status, 429);
    ctx.check('flooded surface labels its error', (byId.discord?.error ?? '').includes('429'));

    // A flood of messages does not throw and calls each surface once per message.
    const before = calls['https://slack.example/hook'] ?? 0;
    for (let i = 0; i < 25; i += 1) await registry.send('slack', { text: `m${i}` });
    ctx.equals('deliveries scale 1:1 with sends', (calls['https://slack.example/hook'] ?? 0) - before, 25);

    const unknown = await registry.send('carrier-pigeon', { text: 'hi' });
    ctx.check('unknown surface fails closed', unknown.ok === false && !!unknown.error);
  },
};

export default deliveryFloodWire;
