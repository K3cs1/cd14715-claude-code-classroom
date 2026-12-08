/**
 * Code Quality Analyzer Agent Definition
 *
 * Finds security vulnerabilities, performance problems, bug risks and
 * maintainability issues. It has the Skill tool so it can apply Claude Skills
 * such as `javascript-best-practices` (see .claude/skills/).
 */

import type { AgentDefinition } from '@anthropic-ai/claude-agent-sdk';
import { CODE_QUALITY_ANALYZER_PROMPT } from '../prompts/index.js';

export const CODE_QUALITY_ANALYZER_NAME = 'code-quality-analyzer';

export const codeQualityAnalyzer: AgentDefinition = {
  description:
    'Code quality specialist. Use this agent to analyze changed source files in a pull request for security vulnerabilities, ' +
    'performance problems, bug risks, maintainability and best-practice violations. It returns per-file issues with line ' +
    'numbers, severities and a 0-100 quality score as JSON. It applies Claude Skills such as javascript-best-practices.',
  prompt: CODE_QUALITY_ANALYZER_PROMPT,
  // Read-only access: fetch files from GitHub or disk, search, lint local files
  // with the ESLint MCP server, and apply Claude Skills.
  tools: [
    'Skill',
    'Read',
    'Grep',
    'Glob',
    'mcp__github__get_file_contents',
    'mcp__eslint__lint-files',
  ],
  model: 'inherit',
};
