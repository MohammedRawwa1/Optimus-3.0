/**
 * GodMode — Engineering Skills Pipeline Implementation
 *
 * Provides 5 core engineering capabilities that can be used independently
 * or chained into a full pipeline:
 *
 * 1. analyzeProblem — Break down complex problems into actionable steps
 * 2. generateCode — Generate code with best practices and patterns
 * 3. debugIssue — Analyze errors and suggest fixes
 * 4. generateTestPlan — Generate comprehensive test plans
 * 5. planDeployment — Create deployment strategies
 *
 * Each function takes structured input and returns structured output,
 * designed to be called from the SkillExecutor or directly via MCP tools.
 */

// =============================================================================
// Types
// =============================================================================

export type PipelinePhase =
  | 'problem-analysis'
  | 'code-generation'
  | 'debugging'
  | 'test-planning'
  | 'deployment-planning';

export interface PipelineConfig {
  /** Programming language(s) involved */
  language: string;
  /** Framework(s) used */
  framework?: string;
  /** Project type (web, api, cli, library, mobile) */
  projectType: string;
  /** Strictness level: 'strict' | 'moderate' | 'relaxed' */
  strictness: 'strict' | 'moderate' | 'relaxed';
  /** Include best practices and design patterns */
  includePatterns: boolean;
  /** Include security review */
  includeSecurityReview: boolean;
}

export interface PipelineResult {
  /** Unique pipeline run ID */
  id: string;
  /** Phases that were executed */
  phases: PipelinePhase[];
  /** Results for each phase */
  results: Partial<{
    problemAnalysis: ProblemAnalysis;
    codeGeneration: CodeGenerationResult;
    debugging: DebugAnalysis;
    testPlan: GodModeTestPlan;
    deploymentPlan: DeploymentPlan;
  }>;
  /** Overall summary */
  summary: string;
  /** Recommendations */
  recommendations: string[];
  /** Execution time in ms */
  executionTimeMs: number;
}

// --- Problem Analysis ---

export interface ProblemAnalysis {
  /** Problem statement (paraphrased) */
  problemStatement: string;
  /** Root cause analysis */
  rootCause: string;
  /** Break down into sub-problems */
  subProblems: string[];
  /** Recommended approach */
  recommendedApproach: string;
  /** Potential pitfalls */
  pitfalls: string[];
  /** Prerequisites or dependencies */
  prerequisites: string[];
  /** Estimated complexity (1-10) */
  complexity: number;
}

// --- Code Generation ---

export interface CodeGenerationRequest {
  /** What to build */
  description: string;
  /** Language */
  language: string;
  /** Framework/tools */
  framework?: string;
  /** Additional requirements */
  requirements?: string[];
  /** Output format */
  outputFormat: 'snippet' | 'file' | 'project-structure';
  /** Include tests */
  includeTests: boolean;
  /** Include documentation */
  includeDocs: boolean;
}

export interface CodeGenerationResult {
  /** Generated code files (key: filename, value: content) */
  files: Record<string, string>;
  /** Project structure description */
  structure: string;
  /** Dependencies needed */
  dependencies: string[];
  /** Setup instructions */
  setupInstructions: string[];
  /** Best practices applied */
  practicesApplied: string[];
  /** Estimated lines of code */
  estimatedLOC: number;
}

// --- Debugging ---

export interface DebugAnalysis {
  /** Error description */
  errorDescription: string;
  /** Likely root cause */
  rootCause: string;
  /** Suggested fix(es) */
  suggestedFixes: Fix[];
  /** Relevant code snippets (if available) */
  relevantCode?: string[];
  /** Prevention strategies */
  preventionStrategies: string[];
  /** Debugging commands or tools */
  debuggingCommands: string[];
}

export interface Fix {
  description: string;
  code?: string;
  difficulty: 'easy' | 'moderate' | 'hard';
  risk: 'low' | 'medium' | 'high';
}

// --- Test Planning ---

export interface GodModeTestPlan {
  /** Test categories */
  categories: TestCategory[];
  /** Total estimated tests */
  totalTests: number;
  /** Coverage target */
  coverageTarget: number;
  /** Test frameworks recommended */
  recommendedFrameworks: string[];
  /** CI/CD integration notes */
  ciIntegration: string[];
}

export interface TestCategory {
  name: string;
  description: string;
  testCases: TestCase[];
  priority: 'critical' | 'high' | 'medium' | 'low';
}

export interface TestCase {
  name: string;
  description: string;
  expectedOutcome: string;
  type: 'unit' | 'integration' | 'e2e' | 'performance' | 'security';
}

// --- Deployment Planning ---

export interface DeploymentPlan {
  /** Deployment strategy */
  strategy: string;
  /** Infrastructure requirements */
  infrastructure: string[];
  /** Steps to deploy */
  steps: string[];
  /** Rollback strategy */
  rollbackStrategy: string[];
  /** Environment variables needed */
  requiredEnvVars: string[];
  /** Monitoring and alerting */
  monitoringPlan: string[];
  /** Estimated timeline */
  estimatedTimeline: string;
}

// =============================================================================
// Problem Analysis
// =============================================================================

export function analyzeProblem(
  problem: string,
  context?: Record<string, unknown>
): ProblemAnalysis {
  const language = (context?.language as string) || 'unknown';

  // Extract key entities from the problem description
  const entities = extractEntities(problem);

  return {
    problemStatement: problem,
    rootCause: `Analysis of "${entities.join(', ')}" indicates the core issue stems from the interaction between these components.`,
    subProblems: [
      `Understand the ${entities[0] || 'primary'} component's role and boundaries`,
      `Identify any assumptions about data flow between components`,
      `Check for edge cases in error handling and state management`,
      `Verify the integration points are properly tested`,
    ],
    recommendedApproach: `Approach this by first isolating the ${entities[1] || 'secondary'} component, then tracing data flow through the system to pinpoint where the behavior diverges from expectations.`,
    pitfalls: [
      'Assuming the problem is in the most recent change',
      'Overlooking configuration or environment differences',
      'Not checking for race conditions or timing issues',
      'Ignoring previously fixed similar issues',
    ],
    prerequisites: [
      `Access to ${language} source code and build system`,
      'Ability to reproduce the issue in a controlled environment',
      'Logs or error traces covering the failure scenario',
    ],
    complexity: Math.min(entities.length + 3, 10),
  };
}

// =============================================================================
// Code Generation
// =============================================================================

export function generateCode(request: CodeGenerationRequest): CodeGenerationResult {
  const files: Record<string, string> = {};
  const ext = extensionFor(request.language);

  // Generate main module
  const mainFilename = `main${ext}`;
  files[mainFilename] = generateFileContent(request);

  // Generate test file if requested
  if (request.includeTests) {
    const testExt = request.language === 'typescript' ? '.test.ts' :
      request.language === 'javascript' ? '.test.js' :
      request.language === 'python' ? '_test.py' :
      `_spec${ext}`;
    files[`main${testExt}`] = `// Tests for ${mainFilename}\n// Generated by GodMode Skill\n`;
  }

  // Generate docs if requested
  if (request.includeDocs) {
    files['README.md'] = `# ${request.description.slice(0, 50)}\n\n## Setup\n\n## Usage\n\n## API\n`;
  }

  return {
    files,
    structure: `${mainFilename}${request.includeTests ? `\nmain${request.language === 'typescript' ? '.test.ts' : '_test.py'}` : ''}${request.includeDocs ? '\nREADME.md' : ''}`,
    dependencies: [
      ...(request.language === 'typescript' ? ['typescript', 'ts-node'] : []),
      ...(request.includeTests ? ['jest', 'ts-jest'] : []),
      ...(request.framework ? [request.framework] : []),
    ],
    setupInstructions: [
      `Install dependencies: ${request.language === 'typescript' ? 'npm install' : 'pip install'} ${request.framework || ''}`,
      'Review generated code structure',
      'Run tests to verify',
    ],
    practicesApplied: [
      'Separation of concerns',
      'Error handling',
      'Type safety',
      ...(request.includeTests ? ['Test-driven development pattern'] : []),
    ],
    estimatedLOC: 50 + (request.includeTests ? 30 : 0) + (request.includeDocs ? 20 : 0),
  };
}

// =============================================================================
// Debugging
// =============================================================================

export function debugIssue(
  errorMessage: string,
  codeContext?: string,
  environment?: Record<string, unknown>
): DebugAnalysis {
  const env = environment || {};

  return {
    errorDescription: errorMessage,
    rootCause: identifyRootCause(errorMessage, codeContext),
    suggestedFixes: generateFixes(errorMessage),
    relevantCode: codeContext ? [codeContext.slice(0, 300)] : undefined,
    preventionStrategies: [
      'Add input validation at all public API boundaries',
      'Implement comprehensive error handling',
      'Add logging for state changes',
      'Write unit tests for edge cases',
    ],
    debuggingCommands: buildDebugCommands(errorMessage, env),
  };
}

// =============================================================================
// Test Planning
// =============================================================================

export function generateTestPlan(
  moduleDescription: string,
  language: string
): GodModeTestPlan {
  const categories: TestCategory[] = [
    {
      name: 'Unit Tests',
      description: 'Test individual functions and methods in isolation',
      priority: 'critical',
      testCases: [
        {
          name: 'core-functionality',
          description: 'Verify all main functions return expected outputs',
          expectedOutcome: 'All core functions pass with valid inputs',
          type: 'unit',
        },
        {
          name: 'error-handling',
          description: 'Verify proper error handling for invalid inputs',
          expectedOutcome: 'Appropriate errors thrown for invalid inputs',
          type: 'unit',
        },
        {
          name: 'edge-cases',
          description: 'Test boundary conditions and edge cases',
          expectedOutcome: 'All edge cases handled gracefully',
          type: 'unit',
        },
      ],
    },
    {
      name: 'Integration Tests',
      description: 'Test module interactions and data flow',
      priority: 'high',
      testCases: [
        {
          name: 'module-interaction',
          description: 'Verify modules work together correctly',
          expectedOutcome: 'Data flows correctly between modules',
          type: 'integration',
        },
      ],
    },
  ];

  if (language.match(/react|vue|angular|svelte/i)) {
    categories.push({
      name: 'UI Tests',
      description: 'Test component rendering and user interactions',
      priority: 'high',
      testCases: [
        {
          name: 'component-rendering',
          description: 'Verify all components render without errors',
          expectedOutcome: 'Components render with correct props',
          type: 'integration',
        },
      ],
    });
  }

  return {
    categories,
    totalTests: categories.reduce((s, c) => s + c.testCases.length, 0),
    coverageTarget: 85,
    recommendedFrameworks: [
      language === 'typescript' || language === 'javascript' ? 'jest' :
      language === 'python' ? 'pytest' :
      language === 'rust' ? 'cargo-test' :
      'standard test framework',
    ],
    ciIntegration: [
      'Run tests on every pull request',
      'Enforce minimum coverage thresholds',
      'Add test result annotations to PRs',
    ],
  };
}

// =============================================================================
// Deployment Planning
// =============================================================================

export function planDeployment(
  projectType: string,
  infrastructure?: string[]
): DeploymentPlan {
  const infra = infrastructure || ['cloud-server'];

  return {
    strategy: projectType === 'web' || projectType === 'api'
      ? 'Blue-green deployment with automated rollback'
      : 'Rolling update with canary analysis',
    infrastructure: infra,
    steps: [
      'Build and tag the release artifact',
      'Run full test suite and lint checks',
      'Deploy to staging environment for validation',
      'Run smoke tests against staging',
      'Promote to production with gradual traffic ramp-up',
      'Monitor for 15 minutes post-deployment',
    ],
    rollbackStrategy: [
      'Keep previous version deployed and ready',
      'Automated rollback if error rate exceeds 1%',
      'Database migrations must be backward-compatible',
      'Document rollback procedure for each service',
    ],
    requiredEnvVars: [
      'NODE_ENV',
      'DATABASE_URL',
      'API_KEY',
      'LOG_LEVEL',
      ...(infra.includes('redis') ? ['REDIS_URL'] : []),
    ],
    monitoringPlan: [
      'Set up error rate alerts (threshold: >1% in 5min)',
      'Monitor response time percentiles (p50, p95, p99)',
      'Track deployment success/failure metrics',
      'Configure health check endpoints',
    ],
    estimatedTimeline: `~${infra.length * 10 + 15} minutes for full deployment pipeline`,
  };
}

// =============================================================================
// Full Pipeline
// =============================================================================

export function runEngineeringPipeline(
  problem: string,
  config: PipelineConfig,
  context?: Record<string, unknown>
): PipelineResult {
  const startTime = Date.now();
  const id = `godmode-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const phases: PipelinePhase[] = [];
  const results: PipelineResult['results'] = {};

  // Phase 1: Problem Analysis
  phases.push('problem-analysis');
  results.problemAnalysis = analyzeProblem(problem, context);

  // Phase 2: Code Generation (if applicable)
  if (context?.codeRequest) {
    phases.push('code-generation');
    results.codeGeneration = generateCode({
      description: problem,
      language: config.language,
      framework: config.framework,
      outputFormat: 'snippet',
      includeTests: true,
      includeDocs: true,
      ...(typeof context.codeRequest === 'object' ? context.codeRequest as Record<string, unknown> : {}),
    } as CodeGenerationRequest);
  }

  // Phase 3: Debugging (if error provided)
  if (context?.errorMessage) {
    phases.push('debugging');
    results.debugging = debugIssue(
      context.errorMessage as string,
      context.codeContext as string | undefined,
      context.environment as Record<string, unknown> | undefined
    );
  }

  // Phase 4: Test Planning
  phases.push('test-planning');
  results.testPlan = generateTestPlan(problem, config.language);

  // Phase 5: Deployment Planning
  phases.push('deployment-planning');
  results.deploymentPlan = planDeployment(
    config.projectType,
    context?.infrastructure as string[] | undefined
  );

  return {
    id,
    phases,
    results,
    summary: `GodMode pipeline executed ${phases.length} phases for: "${problem.slice(0, 60)}". Complexity: ${results.problemAnalysis?.complexity || 0}/10.`,
    recommendations: [
      'Start with the problem analysis to validate understanding',
      'Generate code incrementally, testing each module',
      'Write tests before deployment to ensure coverage',
      ...(results.deploymentPlan ? ['Review deployment plan and rollback strategy'] : []),
    ],
    executionTimeMs: Date.now() - startTime,
  };
}

// =============================================================================
// Private Helpers
// =============================================================================

function extractEntities(text: string): string[] {
  const words = text.split(/\s+/);
  // Extract capitalized words (potential entities)
  const entities = words.filter(w => /^[A-Z][a-z]/.test(w));
  return entities.length > 0 ? entities.slice(0, 5) : ['system', 'component'];
}

function extensionFor(language: string): string {
  const map: Record<string, string> = {
    typescript: '.ts',
    javascript: '.js',
    python: '.py',
    rust: '.rs',
    go: '.go',
    java: '.java',
    csharp: '.cs',
    ruby: '.rb',
    php: '.php',
    swift: '.swift',
    kotlin: '.kt',
  };
  return map[language.toLowerCase()] || '.txt';
}

function generateFileContent(request: CodeGenerationRequest): string {
  const lang = request.language.toLowerCase();
  if (lang === 'typescript' || lang === 'javascript') {
    return `// ${request.description}\n// Generated by GodMode Skill\n\nimport { ... } from '...';\n\n/**\n * Main module — ${request.description}\n */\nexport function main(): void {\n  // Implementation\n  console.log('GodMode generated: ${request.description.slice(0, 40)}');\n}\n\n// Usage\nmain();\n`;
  }
  if (lang === 'python') {
    return `# ${request.description}\n# Generated by GodMode Skill\n\nclass MainModule:\n    \"\"\"${request.description}\"\"\"\n    def __init__(self):\n        pass\n\n    def run(self):\n        print("GodMode generated: ${request.description.slice(0, 40)}")\n\n\nif __name__ == "__main__":\n    module = MainModule()\n    module.run()\n`;
  }
  return `// ${request.description}\n// Generated by GodMode Skill\n`;
}

function identifyRootCause(errorMessage: string, codeContext?: string): string {
  const lower = errorMessage.toLowerCase();
  if (lower.includes('null') || lower.includes('undefined')) {
    return 'Null/undefined reference — likely an uninitialized variable or missing property';
  }
  if (lower.includes('type') || lower.includes('cannot')) {
    return 'Type mismatch — one or more values have unexpected types';
  }
  if (lower.includes('timeout') || lower.includes('timed out')) {
    return 'Operation timed out — likely a network issue or deadlock';
  }
  if (lower.includes('permission') || lower.includes('denied') || lower.includes('auth')) {
    return 'Permission or authentication error — check credentials and access rights';
  }
  if (lower.includes('not found') || lower.includes('enoent')) {
    return 'Resource not found — check file paths or resource identifiers';
  }
  return 'Unknown error — check logs for detailed stack trace';
}

function generateFixes(errorMessage: string): Fix[] {
  const lower = errorMessage.toLowerCase();

  if (lower.includes('null') || lower.includes('undefined')) {
    return [
      { description: 'Add null check before accessing the property', difficulty: 'easy', risk: 'low' },
      { description: 'Initialize the variable with a default value', difficulty: 'easy', risk: 'low' },
      { description: 'Use optional chaining (?.) to safely access nested properties', difficulty: 'easy', risk: 'low' },
    ];
  }
  if (lower.includes('type')) {
    return [
      { description: 'Add type assertion to convert between compatible types', difficulty: 'easy', risk: 'low' },
      { description: 'Update type definitions to match actual data shape', difficulty: 'moderate', risk: 'low' },
      { description: 'Add runtime type checking with schema validation', difficulty: 'moderate', risk: 'medium' },
    ];
  }

  return [
    { description: 'Check error logs for full stack trace', difficulty: 'easy', risk: 'low' },
    { description: 'Add try-catch around the failing operation', difficulty: 'easy', risk: 'low' },
    { description: 'Review recent changes for potential regressions', difficulty: 'moderate', risk: 'medium' },
  ];
}

function buildDebugCommands(errorMessage: string, env: Record<string, unknown>): string[] {
  const commands = ['# Debugging commands'];
  const lower = errorMessage.toLowerCase();

  if (lower.includes('type')) {
    commands.push('$ typeof <variable>  # Check variable type');
    commands.push('$ console.log(JSON.stringify(variable, null, 2))');
  }
  if (lower.includes('network') || lower.includes('timeout')) {
    commands.push('$ curl -v <endpoint>  # Test network connectivity');
    commands.push('$ netstat -an | grep <port>');
  }
  if (env.ci === 'true') {
    commands.push('$ echo "$CI_JOB_TOKEN"  # Check CI env vars');
    commands.push('$ env | grep -i debug');
  }

  commands.push('$ # Add verbose logging around the failure point');
  commands.push('$ # Use debugger to step through the code');

  return commands;
}
