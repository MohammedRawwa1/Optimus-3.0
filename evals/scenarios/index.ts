import type { EvalScenario } from '../harness.js';

import { approvalDenyDispatch } from './approval_deny_dispatch.js';
import { authPoolControls } from './auth_pool_controls.js';
import { compaction } from './compaction.js';
import { browserUse } from './browser_use.js';
import { codebaseNavigability } from './codebase_navigability.js';
import { cronTimeoutForkRace } from './cron_timeout_fork_race.js';
import { delegationGroupSchema } from './delegation_group_schema.js';
import { dashboardAuth } from './dashboard_auth.js';
import { deliveryFloodWire } from './delivery_flood_wire.js';
import { auxiliaryResourceExhausted } from './auxiliary_resource_exhausted.js';

/** The 10 priority failure modes mined from `hermes-agent-main/evals/`. */
export const SCENARIOS: EvalScenario[] = [
  approvalDenyDispatch,
  authPoolControls,
  compaction,
  browserUse,
  codebaseNavigability,
  cronTimeoutForkRace,
  delegationGroupSchema,
  dashboardAuth,
  deliveryFloodWire,
  auxiliaryResourceExhausted,
];

export {
  approvalDenyDispatch,
  authPoolControls,
  compaction,
  browserUse,
  codebaseNavigability,
  cronTimeoutForkRace,
  delegationGroupSchema,
  dashboardAuth,
  deliveryFloodWire,
  auxiliaryResourceExhausted,
};
