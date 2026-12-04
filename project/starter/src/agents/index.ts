/**
 * Subagent exports
 */

import type { AgentDefinition } from '@anthropic-ai/claude-agent-sdk';
import {
  codeQualityAnalyzer,
  CODE_QUALITY_ANALYZER_NAME,
} from './code-quality-analyzer.js';
import {
  testCoverageAnalyzer,
  TEST_COVERAGE_ANALYZER_NAME,
} from './test-coverage-analyzer.js';
import {
  refactoringSuggester,
  REFACTORING_SUGGESTER_NAME,
} from './refactoring-suggester.js';

export {
  codeQualityAnalyzer,
  testCoverageAnalyzer,
  refactoringSuggester,
  CODE_QUALITY_ANALYZER_NAME,
  TEST_COVERAGE_ANALYZER_NAME,
  REFACTORING_SUGGESTER_NAME,
};

/**
 * All subagents keyed by the name the orchestrator uses to invoke them.
 * These names must match the agent names used in the orchestrator prompt.
 */
export const reviewAgents: Record<string, AgentDefinition> = {
  [CODE_QUALITY_ANALYZER_NAME]: codeQualityAnalyzer,
  [TEST_COVERAGE_ANALYZER_NAME]: testCoverageAnalyzer,
  [REFACTORING_SUGGESTER_NAME]: refactoringSuggester,
};
