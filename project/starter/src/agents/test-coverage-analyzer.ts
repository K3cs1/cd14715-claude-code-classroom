/**
 * Test Coverage Analyzer Agent Definition
 *
 * Estimates test coverage by comparing source files with their test files,
 * and proposes concrete missing test cases.
 */

import type { AgentDefinition } from '@anthropic-ai/claude-agent-sdk';
import { TEST_COVERAGE_ANALYZER_PROMPT } from '../prompts/index.js';

export const TEST_COVERAGE_ANALYZER_NAME = 'test-coverage-analyzer';

export const testCoverageAnalyzer: AgentDefinition = {
  description:
    'Test coverage specialist. Use this agent to evaluate how well the files changed in a pull request are tested. It finds ' +
    'related test files, estimates coverage, and lists untested functions, branches and edge cases with concrete, ' +
    'ready-to-write test suggestions as JSON.',
  prompt: TEST_COVERAGE_ANALYZER_PROMPT,
  // Read-only access: fetch source and test files, list directories, search the repo
  // for tests, and apply Claude Skills (for example testing conventions).
  tools: [
    'Skill',
    'Read',
    'Grep',
    'Glob',
    'mcp__github__get_file_contents',
    'mcp__github__search_code',
  ],
  model: 'inherit',
};
