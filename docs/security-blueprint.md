# Optimus 3.0 — Security Blueprint

> **Version:** 0.1.0-alpha  
> **Coverage:** Sandboxing · RBAC · Secrets · Audit · Approval Gates · Isolation

---

## 1. Security Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────┐
│                        SECURITY LAYER                                │
│                                                                      │
│  ┌─────────────────┐  ┌────────────────┐  ┌──────────────────────┐  │
│  │  Authentication  │  │  Authorization │  │  Audit & Logging     │  │
│  │  - API Key Auth  │  │  - RBAC Roles  │  │  - EventBus History  │  │
│  │  - JWT Tokens    │  │  - Permissions │  │  - Trace Spans       │  │
│  │  - Tenant Scope  │  │  - Capability  │  │  - Structured Logs   │  │
│  └────────┬─────────┘  └──────┬─────────┘  └──────────┬───────────┘  │
│           │                   │                        │              │
│  ┌────────┴───────────────────┴────────────────────────┴──────────┐  │
│  │                     APPROVAL GATES                              │  │
│  │  ┌─────────────┐ ┌─────────────┐ ┌────────────┐ ┌──────────┐  │  │
│  │  │ Sensitive   │ │ Budget      │ │ Tenant     │ │ System   │  │  │
│  │  │ Operations  │ │ Exceedance  │ │ Management │ │ Config   │  │  │
│  │  └─────────────┘ └─────────────┘ └────────────┘ └──────────┘  │  │
│  └────────────────────────────────────────────────────────────────┘  │
│                                                                      │
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │                    SANDBOX EXECUTION                             │  │
│  │  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────────────┐  │  │
│  │  │ Resource │ │Path      │ │Network   │ │ Timeout          │  │  │
│  │  │ Limits   │ │Restrict  │ │Permission│ │ Enforcement      │  │  │
│  │  └──────────┘ └──────────┘ └──────────┘ └──────────────────┘  │  │
│  └────────────────────────────────────────────────────────────────┘  │
│                                                                      │
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │                    SECRET MANAGEMENT                             │  │
│  │  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────────────┐  │  │
│  │  │Env Vars  │ │Tenant    │ │ Rotation │ │ Scan (agent-     │  │  │
│  │  │Only      │ │Scoped    │ │ Policy   │ │ delta built-in)  │  │  │
│  │  └──────────┘ └──────────┘ └──────────┘ └──────────────────┘  │  │
│  └────────────────────────────────────────────────────────────────┘  │
│                                                                      │
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │                    TENANT ISOLATION                              │  │
│  │  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────────────┐  │  │
│  │  │Namespace │ │Resource  │ │ Creds    │ │ Data Separation  │  │  │
│  │  │ Prefix   │ │Scoping   │ │Isolation │ │ Enforcement      │  │  │
│  │  └──────────┘ └──────────┘ └──────────┘ └──────────────────┘  │  │
│  └────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────┘
```

---

## 2. Authentication

### 2.1 API Key Authentication

All Optimus 3.0 API requests require authentication via the `x-api-key` header.

```typescript
// Authentication middleware
async function authenticate(request: FastifyRequest): Promise<Tenant | null> {
  const apiKey = request.headers['x-api-key'];
  if (!apiKey || typeof apiKey !== 'string') {
    return null;
  }
  return tenantManager.validateApiKey(apiKey);
}

// Usage in route
app.post('/api/v1/tasks', async (request, reply) => {
  const tenant = await authenticate(request);
  if (!tenant) {
    return reply.status(401).send({ error: 'Invalid API key' });
  }
  // Proceed with tenant context
});
```

### 2.2 Key Generation & Rotation

```typescript
// Generate cryptographically secure API key
function generateApiKey(length: number = 32): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let key = '';
  for (let i = 0; i < length; i++) {
    key += chars[bytes[i] % chars.length];
  }
  return `mimo_${key}`;
}

// Auto-rotation: keys expire after 90 days
const KEY_EXPIRY_DAYS = 90;
```

### 2.3 Rate Limiting

```typescript
// Rate limit configuration
const rateLimitConfig = {
  max: 100,                    // Max requests per window
  timeWindow: 60000,           // 1 minute window
  keyGenerator: (request) => {
    return request.headers['x-api-key'] || request.ip;
  },
  errorResponseBuilder: () => ({
    statusCode: 429,
    error: 'Too Many Requests',
    message: 'Rate limit exceeded. Try again in 60 seconds.',
  }),
};
```

---

## 3. Authorization (RBAC)

### 3.1 Roles & Permissions

```yaml
Roles:
  admin:
    - tenant:manage
    - budget:manage
    - config:read
    - config:write
    - agents:spawn
    - agents:kill
    - tasks:create
    - tasks:cancel
    - memory:read
    - memory:write
    - system:admin

  developer:
    - agents:spawn
    - tasks:create
    - tasks:cancel
    - memory:read
    - memory:write
    - config:read
    - logs:read

  viewer:
    - agents:list
    - tasks:list
    - tasks:read
    - memory:read
    - metrics:read
    - logs:read

  agent:
    - tasks:read
    - tasks:write
    - memory:read
    - memory:write
    - tools:execute
```

### 3.2 Permission Check

```typescript
function checkPermission(role: string, permission: string): boolean {
  const permissions = ROLE_PERMISSIONS[role];
  if (!permissions) return false;
  return permissions.includes(permission) || permissions.includes('*');
}

// Middleware
function requirePermission(permission: string) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const tenant = request.tenant;
    if (!checkPermission(tenant.role, permission)) {
      return reply.status(403).send({ error: 'Insufficient permissions' });
    }
  };
}
```

---

## 4. Sandbox Execution

### 4.1 Sandbox Configuration

```typescript
const sandboxConfig = {
  maxMemory: 512,           // MB
  maxCpu: 50,               // Percent
  maxTime: 30000,           // ms
  maxOutputSize: 1024,      // KB
  allowedPaths: ['.'],      // Filesystem access
  permissions: ['read', 'execute'],  // Default: no network, no write
};
```

### 4.2 Permission Gates

| Permission | Default | Description |
|-----------|---------|-------------|
| `read` | ✅ Allowed | Read files in allowed paths |
| `write` | ❌ Blocked | Write files to allowed paths |
| `execute` | ✅ Allowed | Execute commands in sandbox |
| `network` | ❌ Blocked | Make network requests |
| `env` | ❌ Blocked | Read environment variables (excludes API keys) |

### 4.3 Execution Flow

```typescript
async function sandboxedExec(agent: Agent, command: string): Promise<SandboxResult> {
  // 1. Check agent permissions
  if (!agent.hasPermission('execute')) {
    return { error: 'Execute permission denied' };
  }

  // 2. Create sandbox with resource limits
  const sandbox = await sandboxManager.create({
    maxMemory: 512,
    maxTime: 30000,
    allowedPaths: [agent.workspace],
    permissions: agent.permissions,
  });

  // 3. Execute with timeout
  const result = await sandboxManager.exec(sandbox.id, command, {
    timeout: 30000,
    maxOutput: 1024 * 1024,
  });

  // 4. Verify output size
  if (result.output.length > 1024 * 1024) {
    return { error: 'Output exceeds size limit' };
  }

  return result;
}
```

---

## 5. Secrets Management

### 5.1 Policy

```
1. ALL API keys come from environment variables — NEVER from code, config files, or databases.
2. Keys are NEVER included in log messages, error responses, or stack traces.
3. Tenant credentials are stored in-memory only — NEVER persisted to disk.
4. agent-delta scans codebases for hardcoded secrets as a built-in capability.
5. API keys expire after 90 days and must be rotated.
6. Each tenant has independent, isolated credentials.
```

### 5.2 Environment Variable Convention

```bash
# Provider API keys follow {PROVIDER}_API_KEY convention
ANTHROPIC_API_KEY=sk-ant-...
OPENAI_API_KEY=sk-...
DEEPSEEK_API_KEY=sk-...

# Local providers need no keys
OLLAMA_BASE_URL=http://localhost:11434
LM_STUDIO_BASE_URL=http://localhost:1234/v1
```

### 5.3 Secret Scanner (agent-delta)

Agent-delta's `secret-detection` capability scans for:
- API keys (`sk-*`, `pk-*`, `api-*`)
- Private keys (`-----BEGIN.*PRIVATE KEY-----`)
- JWT tokens (encoded JWTs in code)
- Database connection strings
- AWS access keys
- OAuth tokens
- Generic secrets (password, secret, token in code)

---

## 6. Audit Logging

### 6.1 Audit Event Format

```typescript
interface AuditEvent {
  id: string;
  timestamp: string;       // ISO 8601
  actor: {
    type: 'agent' | 'user' | 'system';
    id: string;
    role?: string;
  };
  action: {
    verb: string;           // 'create' | 'read' | 'update' | 'delete' | 'execute'
    object: string;         // 'task' | 'agent' | 'memory' | 'config' | 'budget'
    objectId?: string;
  };
  resource: string;         // Full resource identifier
  outcome: 'success' | 'failure' | 'blocked';
  tenantId: string;
  correlationId: string;    // For tracing related events
  details?: Record<string, unknown>;  // Context-specific data (sanitized)
}
```

### 6.2 What Gets Logged

| Category | Events Logged |
|----------|---------------|
| **Authentication** | Login attempts, API key validation, role changes |
| **Task Operations** | Create, assign, execute, complete, cancel, fail |
| **Agent Operations** | Spawn, kill, status change, capability registration |
| **Memory Operations** | Store, retrieve, delete, clear |
| **Cost Operations** | Budget creation, modification, alerts triggered |
| **Tenant Operations** | Provision, suspend, reactivate, decommission, plan change |
| **Configuration** | Any config change (user, plan, limits) |
| **Security Events** | Permission denied, rate limit exceeded, invalid key |

### 6.3 What NEVER Gets Logged

- Raw API keys or credentials
- Complete message payloads (metadata only)
- Sensitive user content (task input/output is metadata-only)
- Passwords or tokens in plaintext

---

## 7. Approval Gates

### 7.1 Sensitive Operations Requiring Approval

| Operation | Risk Level | Action |
|-----------|-----------|--------|
| Delete tenant | HIGH | Requires admin approval |
| Modify budget rules | HIGH | Requires admin approval |
| Change system config | HIGH | Requires admin approval |
| Access other tenant data | CRITICAL | Requires super-admin approval |
| Execute raw shell commands | MEDIUM | Requires developer approval |
| Modify RBAC roles | HIGH | Requires admin approval |
| Deploy code changes | MEDIUM | Requires code review + CI pass |

### 7.2 Approval Flow

```typescript
async function requireApproval(
  operation: string,
  actor: string,
  requiredRole: string,
): Promise<boolean> {
  // 1. Check if approval is needed
  if (!APPROVAL_REQUIRED[operation]) {
    return true;
  }

  // 2. Check if actor has role
  const role = await getActorRole(actor);
  if (role === requiredRole || role === 'super-admin') {
    return true;
  }

  // 3. Request approval via channel
  const approvalEvent = await requestHumanApproval({
    operation,
    actor,
    channel: 'admin-team',   // Slack, Discord, or email
    timeout: 300000,         // 5 minutes
  });

  // 4. Wait for approval
  return approvalEvent.decision === 'approved';
}
```

---

## 8. Tenant Isolation

### 8.1 Namespace Isolation

Each tenant gets a unique namespace prefix:
```
tnt-<slug>:agent:agent-beta     # Agent in tenant's namespace
tnt-<slug>:task:t-001           # Task in tenant's namespace
tnt-<slug>:memory:vector-001    # Memory in tenant's namespace
```

### 8.2 Resource Isolation

```typescript
function belongsToTenant(tenantId: string, namespacedId: string): boolean {
  const tenant = tenants.get(tenantId);
  if (!tenant) return false;
  return namespacedId.startsWith(`${tenant.namespace}:`);
}

// Enforced on every resource access
function authorizeAccess(tenantId: string, resourceId: string): boolean {
  // Super-admins can access everything
  if (isSuperAdmin(tenantId)) return true;

  // Standard isolation check
  return belongsToTenant(tenantId, resourceId);
}
```

### 8.3 Plan-Based Limits

| Limit | Free | Pro | Enterprise |
|-------|------|-----|------------|
| Max agents | 3 | 20 | 200 |
| Max tasks | 50 | 500 | 10,000 |
| Max memory entries | 100 | 5,000 | 100,000 |
| Max concurrent calls | 2 | 10 | 100 |
| Max tokens/day | 500K | 5M | 50M |
| Max cost/month | $5 | $50 | $500 |
| Max storage | 0.5 GB | 5 GB | 100 GB |

---

## 9. Network Security

### 9.1 Default Restrictions

| Direction | Default | Configuration |
|-----------|---------|---------------|
| Inbound | API gateway only (port 3100) | OPTIMUS_PORT |
| Outbound | LLM providers only | Allowed domains list |
| Agent ↔ Agent | Same-process only | Localhost |
| Agent → External | Disabled | Requires network permission |

### 9.2 TLS Configuration

```env
OPTIMUS_TLS_ENABLED=true
OPTIMUS_TLS_CERT_PATH=/etc/ssl/certs/mimo.crt
OPTIMUS_TLS_KEY_PATH=/etc/ssl/private/mimo.key
```

### 9.3 CORS Configuration

```typescript
const corsOptions = {
  origin: process.env.ALLOWED_ORIGINS?.split(',') || ['http://localhost:3000'],
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
  allowedHeaders: ['Content-Type', 'x-api-key', 'Authorization'],
  maxAge: 86400,
};
```

---

## 10. Incident Response

### 10.1 Security Event Escalation

| Severity | Response Time | Escalation |
|----------|--------------|------------|
| **Info** | Logged | No action needed |
| **Warning** | < 1 hour | Notify admin channel |
| **Critical** | < 15 minutes | Notify on-call, halt non-essential tasks |
| **Emergency** | < 5 minutes | Full system halt, notify all admins |

### 10.2 Incident Response Procedure

```yaml
1. Detect:
   - Alert rule fires (e.g., HighErrorRate, BudgetExceeded)
   - Agent-delta reports security finding
   - Rate limit threshold breached

2. Triage (agent-delta + on-call):
   - Classify severity
   - Determine affected scope
   - Begin incident log

3. Contain:
   - Suspend affected tenant(s)
   - Rotate compromised API keys
   - Block malicious IPs
   - Halt non-essential agent tasks

4. Investigate:
   - Review audit logs
   - Trace correlation IDs
   - Analyze EventBus history
   - Review sandbox execution logs

5. Remediate:
   - Apply security patches
   - Update permission rules
   - Revoke compromised credentials
   - Deploy fixes

6. Postmortem:
   - Document timeline
   - Identify root cause
   - Update security rules
   - Improve detection
```

---

## 11. Security Checklist

### 11.1 Pre-Deployment

- [ ] All API keys configured via environment variables (not code)
- [ ] TLS certificates installed and configured
- [ ] Rate limiting enabled and configured
- [ ] CORS origins restricted to known domains
- [ ] Sandbox execution limits configured
- [ ] Audit logging enabled
- [ ] RBAC roles configured for all users
- [ ] Default tenant plan limits set
- [ ] API key rotation policy configured (90 days)
- [ ] Backup strategy in place
- [ ] Monitoring alerts configured
- [ ] Approval gates enabled for sensitive operations

### 11.2 Regular Audits

- [ ] Rotate all API keys (every 90 days)
- [ ] Review audit logs for suspicious activity (weekly)
- [ ] Run dependency vulnerability scan (weekly)
- [ ] Review tenant usage and plan limits (monthly)
- [ ] Test backup restoration (monthly)
- [ ] Review access control permissions (quarterly)
- [ ] Penetration test system endpoints (quarterly)
- [ ] Update security documentation (quarterly)

---

*End of Security Blueprint — Optimus 3.0 v0.1.0-alpha*
