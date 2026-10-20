/**
 * GodMode Skill — Engineering Skills Pipeline
 *
 * A comprehensive engineering skill that provides problem-solving,
 * code generation, debugging, testing, and deployment capabilities.
 *
 * Inspired by the godmode CLI tool patterns for AI-assisted development.
 */

export {
  analyzeProblem,
  generateCode,
  debugIssue,
  generateTestPlan,
  planDeployment,
  runEngineeringPipeline,
} from './pipeline.js';

export type {
  ProblemAnalysis,
  CodeGenerationRequest,
  CodeGenerationResult,
  DebugAnalysis,
  GodModeTestPlan,
  DeploymentPlan,
  PipelineConfig,
  PipelineResult,
  PipelinePhase,
} from './pipeline.js';
