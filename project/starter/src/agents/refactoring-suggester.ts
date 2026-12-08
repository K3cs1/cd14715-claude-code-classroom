/**
 * Refactoring Suggester Agent Definition
 *
 * Suggests behavior-preserving structural improvements and modernizations,
 * each with before and after code examples.
 */

import type { AgentDefinition } from '@anthropic-ai/claude-agent-sdk';
import { REFACTORING_SUGGESTER_PROMPT } from '../prompts/index.js';

export const REFACTORING_SUGGESTER_NAME = 'refactoring-suggester';

export const refactoringSuggester: AgentDefinition = {
  description:
    'Refactoring specialist. Use this agent to find behavior-preserving refactoring opportunities in the files changed in a ' +
    'pull request: extract function, rename, modernize (ES2015+ / async-await), simplify, and design-pattern improvements. ' +
    'It returns per-file suggestions with before and after code examples as JSON.',
  prompt: REFACTORING_SUGGESTER_PROMPT,
  // Read-only access to code, plus Claude Skills (for example javascript-best-practices).
  tools: ['Skill', 'Read', 'Grep', 'Glob', 'mcp__github__get_file_contents'],
  model: 'inherit',
};
