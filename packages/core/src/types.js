// =============================================================================
// Core Types for MIMO 2.5
// =============================================================================
// --- Error Types ---
export class MimoError extends Error {
    code;
    details;
    constructor(message, code, details) {
        super(message);
        this.code = code;
        this.details = details;
        this.name = 'MimoError';
    }
}
export class AgentError extends MimoError {
    agentId;
    constructor(message, agentId, details) {
        super(message, 'AGENT_ERROR', details);
        this.agentId = agentId;
        this.name = 'AgentError';
    }
}
export class TaskError extends MimoError {
    taskId;
    constructor(message, taskId, details) {
        super(message, 'TASK_ERROR', details);
        this.taskId = taskId;
        this.name = 'TaskError';
    }
}
export class SkillError extends MimoError {
    skillName;
    constructor(message, skillName, details) {
        super(message, 'SKILL_ERROR', details);
        this.skillName = skillName;
        this.name = 'SkillError';
    }
}
// --- Provider Error Types ---
export class ProviderError extends MimoError {
    providerId;
    constructor(message, providerId, details) {
        super(message, 'PROVIDER_ERROR', details);
        this.providerId = providerId;
        this.name = 'ProviderError';
    }
}
export class AuthenticationError extends ProviderError {
    constructor(providerId, message = 'Authentication failed') {
        super(message, providerId, { code: 'AUTH_FAILED' });
        this.name = 'AuthenticationError';
    }
}
export class RateLimitError extends ProviderError {
    constructor(providerId, message = 'Rate limit exceeded') {
        super(message, providerId, { code: 'RATE_LIMITED' });
        this.name = 'RateLimitError';
    }
}
export class ModelNotFoundError extends ProviderError {
    constructor(providerId, modelId) {
        super(`Model not found: ${modelId} on ${providerId}`, providerId, { code: 'MODEL_NOT_FOUND', modelId });
        this.name = 'ModelNotFoundError';
    }
}
export function success(value) {
    return { success: true, value };
}
export function failure(error) {
    return { success: false, error };
}
// --- Version Info ---
export const OPTIMUS_VERSION = {
    major: 0,
    minor: 1,
    patch: 0,
    prerelease: 'alpha',
    full: '0.1.0-alpha',
    buildDate: new Date().toISOString(),
};
export const OPTIMUS_INFO = {
    name: 'mimo-2.5',
    version: OPTIMUS_VERSION.full,
    description: 'Next-Generation Multi-Agent Orchestration Framework',
    components: [
        '@optimus/core',
        '@optimus/orchestrator',
        '@optimus/skills-engine',
        '@optimus/workflow-engine',
        '@optimus/mcp',
        '@optimus/second-brain',
        '@optimus/graph-reasoning',
        '@optimus/prompt-engine',
        '@optimus/plugin-system',
        '@optimus/cli',
        '@optimus/ui',
    ],
};
//# sourceMappingURL=types.js.map