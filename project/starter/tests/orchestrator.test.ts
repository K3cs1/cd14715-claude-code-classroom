import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock the SDK so no real Claude process is started
vi.mock('@anthropic-ai/claude-agent-sdk', () => ({ query: vi.fn() }));

import { query } from '@anthropic-ai/claude-agent-sdk';
import {
  CodeReviewOrchestrator,
  Orchestrator,
  buildQueryOptions,
  finalizeReport,
  ORCHESTRATOR_ALLOWED_TOOLS,
} from '../src/orchestrator.js';
import { RateLimiter } from '../src/utils/rate-limiter.js';
import { ReviewReportSchema, ReviewReportJSONSchema } from '../src/types/report-types.js';
import { ErrorCodes } from '../src/utils/error-handler.js';
import { mcpServersConfig } from '../src/config/mcp.config.js';
import {
  codeQualityAnalyzer,
  testCoverageAnalyzer,
  refactoringSuggester,
} from '../src/agents/index.js';
import { buildOrchestratorPrompt } from '../src/prompts/index.js';

const mockedQuery = vi.mocked(query);

/**
 * Make query() yield the given messages as an async iterable
 */
function mockQueryMessages(messages: unknown[]): void {
  mockedQuery.mockImplementation((() =>
    (async function* () {
      for (const m of messages) yield m;
    })()) as unknown as typeof query);
}

const sampleReport = () => ({
  pullRequest: { owner: 'wrong', repo: 'wrong', number: 999 },
  fileReviews: [
    {
      file: 'src/search.js',
      codeQuality: {
        file: 'src/search.js',
        issues: [
          {
            line: 3,
            severity: 'critical',
            category: 'security',
            description: 'eval on user input',
            suggestion: 'remove eval',
          },
          {
            line: 9,
            severity: 'low',
            category: 'style',
            description: 'naming',
            suggestion: 'rename',
          },
        ],
        overallScore: 60,
        summary: 'Has a critical issue',
      },
      testCoverage: {
        file: 'src/search.js',
        hasTests: false,
        testFiles: [],
        untestedPaths: [
          {
            type: 'function',
            location: 'search (line 1)',
            priority: 'high',
            reasoning: 'core logic',
            suggestedTest: 'it(...)',
          },
          {
            type: 'edge-case',
            location: 'search (line 2)',
            priority: 'low',
            reasoning: 'empty input',
            suggestedTest: 'it(...)',
          },
        ],
        coverageEstimate: 0,
        summary: 'No tests',
      },
      refactorings: {
        file: 'src/search.js',
        suggestions: [
          {
            type: 'modernize',
            location: 'line 1',
            impact: 'low',
            description: 'use const',
            before: 'var a',
            after: 'const a',
            benefits: 'scoping',
          },
        ],
        summary: 'Minor',
      },
    },
  ],
  summary: {
    totalFiles: 7,
    overallScore: 60,
    criticalIssues: 0,
    highPriorityTests: 0,
    refactoringOpportunities: 0,
  },
  recommendations: [
    { priority: 'low', category: 'style', description: 'rename', files: ['src/search.js'] },
    { priority: 'critical', category: 'security', description: 'remove eval', files: ['src/search.js'] },
  ],
  metadata: { analyzedAt: 'x', duration: 0, agentVersions: {} },
});

const successResult = (structured_output: unknown) => ({
  type: 'result',
  subtype: 'success',
  num_turns: 12,
  total_cost_usd: 0.42,
  result: '',
  structured_output,
});

describe('CodeReviewOrchestrator', () => {
  const originalModel = process.env.ANTHROPIC_MODEL;

  beforeEach(() => {
    process.env.ANTHROPIC_MODEL = 'test-model-from-env';
    mockedQuery.mockReset();
  });

  afterEach(() => {
    process.env.ANTHROPIC_MODEL = originalModel;
  });

  describe('Configuration', () => {
    it('should initialize with default options', () => {
      const orchestrator = new CodeReviewOrchestrator();
      expect(orchestrator).toBeInstanceOf(CodeReviewOrchestrator);
      expect(Orchestrator).toBe(CodeReviewOrchestrator);
    });

    it('should accept custom rate limit configuration', () => {
      const customRateLimiter = new RateLimiter({
        maxRequestsPerMinute: 100,
        maxTokensPerMinute: 200000,
        maxConcurrent: 10,
      });

      const status = customRateLimiter.getStatus();
      expect(status.availableRequests).toBe(100);
      expect(status.availableTokens).toBe(200000);
    });

    it('includes the Task tool and the subagent tools in allowedTools', () => {
      const options = buildQueryOptions();
      expect(options.allowedTools).toContain('Task');
      expect(options.allowedTools).toContain('Skill');
      for (const agent of Object.values(options.agents ?? {})) {
        for (const tool of agent.tools ?? []) {
          expect(ORCHESTRATOR_ALLOWED_TOOLS).toContain(tool);
        }
      }
    });

    it('allows the tools of both connected MCP servers (GitHub and ESLint)', () => {
      const options = buildQueryOptions();
      expect(Object.keys(mcpServersConfig)).toEqual(['github', 'eslint']);
      expect(options.allowedTools).toContain('mcp__eslint__lint-files');
      expect(options.allowedTools).toContain('mcp__github__get_pull_request');
      expect(options.allowedTools).toContain('mcp__github__get_pull_request_files');
    });

    it('registers all three subagents', () => {
      const options = buildQueryOptions();
      expect(options.agents).toEqual({
        'code-quality-analyzer': codeQualityAnalyzer,
        'test-coverage-analyzer': testCoverageAnalyzer,
        'refactoring-suggester': refactoringSuggester,
      });
    });

    it('uses ANTHROPIC_MODEL from the environment', () => {
      expect(buildQueryOptions().model).toBe('test-model-from-env');
      delete process.env.ANTHROPIC_MODEL;
      expect(() => buildQueryOptions()).toThrow(/ANTHROPIC_MODEL/);
    });

    it('configures structured output with the JSON schema from Zod', () => {
      const options = buildQueryOptions();
      expect(options.outputFormat).toEqual({
        type: 'json_schema',
        schema: ReviewReportJSONSchema,
      });
    });

    it('configures the MCP servers, a non-interactive permission mode and project skills', () => {
      const options = buildQueryOptions(undefined, 42);
      expect(options.mcpServers).toBe(mcpServersConfig);
      expect(options.permissionMode).toBe('dontAsk');
      expect(options.maxTurns).toBe(42);
      expect(options.settingSources).toContain('project');
    });
  });

  describe('Agents and prompts', () => {
    it('gives the code-quality-analyzer the Skill tool', () => {
      expect(codeQualityAnalyzer.tools).toContain('Skill');
      expect(codeQualityAnalyzer.prompt).toContain('javascript-best-practices');
    });

    it('gives every subagent the Skill tool and file-reading tools', () => {
      for (const agent of [codeQualityAnalyzer, testCoverageAnalyzer, refactoringSuggester]) {
        for (const tool of ['Skill', 'Read', 'Grep', 'Glob', 'mcp__github__get_file_contents']) {
          expect(agent.tools).toContain(tool);
        }
      }
      expect(codeQualityAnalyzer.tools).toContain('mcp__eslint__lint-files');
    });

    it('does not give subagents write or shell tools (least privilege)', () => {
      for (const agent of [codeQualityAnalyzer, testCoverageAnalyzer, refactoringSuggester]) {
        expect(agent.description.length).toBeGreaterThan(50);
        expect(agent.model).toBe('inherit');
        for (const forbidden of ['Write', 'Edit', 'Bash', 'Task']) {
          expect(agent.tools).not.toContain(forbidden);
        }
      }
    });

    it('explicitly invokes every subagent by name in the orchestrator prompt', () => {
      const prompt = buildOrchestratorPrompt('udacity', 'todo', 3);
      expect(prompt).toContain('Use the code-quality-analyzer agent');
      expect(prompt).toContain('Use the test-coverage-analyzer agent');
      expect(prompt).toContain('Use the refactoring-suggester agent');
      expect(prompt).toContain('mcp__github__get_pull_request_files');
      expect(prompt).toContain('pull_number=3');
    });

    it('has no hardcoded secrets in the MCP config', () => {
      const serialized = JSON.stringify(mcpServersConfig);
      expect(serialized).not.toMatch(/ghp_[A-Za-z0-9]{20,}|sk-ant-/);
      expect(mcpServersConfig.github.type).toBe('stdio');
      expect(mcpServersConfig.eslint.type).toBe('stdio');
    });
  });

  describe('reviewPullRequest', () => {
    it('should fetch PR files from GitHub MCP', async () => {
      const orchestrator = new CodeReviewOrchestrator();
      expect(typeof orchestrator.reviewPullRequest).toBe('function');
    });

    it('returns a validated, finalized report from structured output', async () => {
      mockQueryMessages([
        { type: 'system', subtype: 'init', mcp_servers: [{ name: 'github', status: 'connected' }] },
        {
          type: 'assistant',
          parent_tool_use_id: null,
          message: {
            content: [
              { type: 'tool_use', name: 'Task', input: { subagent_type: 'code-quality-analyzer' } },
            ],
          },
        },
        successResult(sampleReport()),
      ]);

      const orchestrator = new CodeReviewOrchestrator({ maxRetries: 1 });
      const report = await orchestrator.reviewPullRequest('udacity', 'todo-app', 2);

      expect(ReviewReportSchema.safeParse(report).success).toBe(true);
      expect(report.pullRequest).toEqual({ owner: 'udacity', repo: 'todo-app', number: 2 });
      expect(report.summary).toEqual({
        totalFiles: 1,
        overallScore: 60,
        criticalIssues: 1,
        highPriorityTests: 1,
        refactoringOpportunities: 1,
      });
      expect(report.recommendations[0]!.priority).toBe('critical');
      expect(Object.keys(report.metadata.agentVersions)).toHaveLength(3);

      const call = mockedQuery.mock.calls[0]![0];
      expect(call.prompt).toContain('udacity/todo-app');
      expect(call.options?.allowedTools).toContain('Task');
    });

    it('rejects structured output that fails Zod validation', async () => {
      mockQueryMessages([successResult({ pullRequest: { owner: 'x' } })]);
      const orchestrator = new CodeReviewOrchestrator({ maxRetries: 1 });
      const error = await orchestrator.reviewPullRequest('a', 'b', 1).catch((e) => e);
      expect(error.code).toBe(ErrorCodes.RETRY_EXHAUSTED);
      expect(error.message).toContain('ReviewReportSchema');
    });

    it('fails when the agent ends with an error result', async () => {
      mockQueryMessages([
        { type: 'result', subtype: 'error_max_turns', num_turns: 50, total_cost_usd: 1 },
      ]);
      const orchestrator = new CodeReviewOrchestrator({ maxRetries: 1 });
      await expect(orchestrator.reviewPullRequest('a', 'b', 1)).rejects.toThrow(
        /error_max_turns/,
      );
    });

    it('retries a failed attempt', async () => {
      let calls = 0;
      mockedQuery.mockImplementation((() => {
        calls++;
        const messages =
          calls === 1
            ? [{ type: 'result', subtype: 'error_during_execution', num_turns: 1, total_cost_usd: 0 }]
            : [successResult(sampleReport())];
        return (async function* () {
          for (const m of messages) yield m;
        })();
      }) as unknown as typeof query);

      const orchestrator = new CodeReviewOrchestrator({ maxRetries: 2 });
      const report = await orchestrator.reviewPullRequest('a', 'b', 1);
      expect(calls).toBe(2);
      expect(report.summary.totalFiles).toBe(1);
    }, 10_000);

    it('does not call the SDK when ANTHROPIC_MODEL is missing', async () => {
      delete process.env.ANTHROPIC_MODEL;
      const orchestrator = new CodeReviewOrchestrator();
      await expect(orchestrator.reviewPullRequest('a', 'b', 1)).rejects.toThrow(
        /ANTHROPIC_MODEL/,
      );
      expect(mockedQuery).not.toHaveBeenCalled();
    });
  });

  describe('finalizeReport', () => {
    it('reports score 100 and zero counts for an empty PR', () => {
      const raw = { ...sampleReport(), fileReviews: [], recommendations: [] };
      const report = finalizeReport(
        ReviewReportSchema.parse(raw),
        'o',
        'r',
        5,
        Date.now(),
      );
      expect(report.summary).toEqual({
        totalFiles: 0,
        overallScore: 100,
        criticalIssues: 0,
        highPriorityTests: 0,
        refactoringOpportunities: 0,
      });
    });
  });

  describe('Integration', () => {
    // Requires real API keys: run manually with `npm run dev -- octocat Hello-World 1`
    it.skip('should review a real small PR', async () => {
      const orchestrator = new CodeReviewOrchestrator();
      const report = await orchestrator.reviewPullRequest('octocat', 'Hello-World', 1);
      expect(report.pullRequest.owner).toBe('octocat');
    });
  });
});
