/**
 * @/api/tasks/metrics — Fetch real task metrics from orchestrator
 *
 * Proxies to the Fastify API server at localhost:3100 if available,
 * otherwise returns error with guidance to start the orchestrator server.
 *
 * GET /api/tasks/metrics
 *
 * Response:
 * {
 *   running: number,
 *   completed: number,
 *   failed: number,
 *   queued: number,
 *   source: 'orchestrator' | 'error'
 * }
 */

import { NextResponse } from 'next/server';

const ORCHESTRATOR_API = process.env.ORCHESTRATOR_URL || 'http://localhost:3100';

export async function GET(): Promise<NextResponse> {
  try {
    // Try to fetch real metrics from the Fastify orchestrator API
    const res = await fetch(`${ORCHESTRATOR_API}/api/v1/health`, {
      signal: AbortSignal.timeout?.(3000) ?? AbortSignal.timeout(3000),
    });

    if (!res.ok) {
      throw new Error(`Orchestrator returned ${res.status}`);
    }

    const healthData = await res.json();

    // Fetch task list from orchestrator to compute real metrics
    const tasksRes = await fetch(`${ORCHESTRATOR_API}/api/v1/tasks`, {
      signal: AbortSignal.timeout?.(3000) ?? AbortSignal.timeout(3000),
    });

    if (tasksRes.ok) {
      const tasksData = await tasksRes.json();
      const tasks = tasksData?.data?.tasks || [];

      const running = tasks.filter((t: any) => t.status === 'running' || t.status === 'in_progress').length;
      const completed = tasks.filter((t: any) => t.status === 'completed' || t.status === 'done').length;
      const failed = tasks.filter((t: any) => t.status === 'failed' || t.status === 'error').length;
      const queued = tasks.filter((t: any) => t.status === 'pending' || t.status === 'queued').length;

      return NextResponse.json({
        running,
        completed,
        failed,
        queued,
        source: 'orchestrator',
      });
    }

    // Health check worked but tasks endpoint failed — still show orchestrator is alive
    return NextResponse.json({
      running: 0,
      completed: 0,
      failed: 0,
      queued: 0,
      source: 'orchestrator',
      note: 'Orchestrator is running but no tasks data available',
    });
  } catch {
    // Orchestrator not running — return error with setup guidance
    return NextResponse.json({
      error: true,
      message: 'Orchestrator API not available. Start the orchestrator with: pnpm --filter @optimus/api dev:start',
      running: 0,
      completed: 0,
      failed: 0,
      queued: 0,
      source: 'error',
    });
  }
}
