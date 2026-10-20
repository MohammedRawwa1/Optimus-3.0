/**
 * CLI-Hub Skill — Agent-Native CLI Generator
 *
 * Inspired by CLI-Anything's 7-phase pipeline.
 * Generates agent-native CLIs from any code repository.
 */

export {
  generateHarness,
  refineHarness,
  validateHarness,
  getPipelineSummary,
  analyzeRepository,
  designArchitecture,
  generateImplementationFiles,
  planTests,
  generateTests,
  generateDocumentation,
  createPublishConfig,
} from './harness-generator.js';

export type {
  RepoAnalysis,
  CLIArchitecture,
  CommandGroup,
  Command,
  ArgDef,
  FlagDef,
  StateModel,
  TestPlan,
  TestFile,
  WorkflowScenario,
  Documentation,
  PublishConfig,
  HarnessResult,
  PhaseResult,
} from './harness-generator.js';
