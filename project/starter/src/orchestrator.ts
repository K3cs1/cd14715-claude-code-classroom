import { existsSync } from 'fs';
import { query } from '@anthropic-ai/claude-agent-sdk';
import type { Options, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import {
  ReviewReportSchema,
  ReviewReportJSONSchema,
  type ReviewReport,
} from './types/report-types.js';
import { mcpServersConfig } from './config/mcp.config.js';
import { reviewAgents } from './agents/index.js';
import { buildOrchestratorPrompt } from './prompts/index.js';
import {
  RateLimiter,
  DEFAULT_RATE_LIMITS,
  type RateLimiterConfig,
} from './utils/rate-limiter.js';
import {
  withRetry,
  withTimeout,
  ReviewError,
  ErrorCodes,
  formatError,
} from './utils/error-handler.js';
import { logger } from './utils/logger.js';

/**
 * Orchestrator configuration options
 */
export interface OrchestratorOptions {
  rateLimits?: Partial<RateLimiterConfig>;
  /** Timeout for one complete review attempt (default: 15 minutes) */
  timeoutMs?: number;
  /** Total number of attempts for a review (default: 2) */
  maxRetries?: number;
  /** Maximum agent turns for the orchestrator (default: 50) */
  maxTurns?: number;
  /** Estimated tokens used per review, for the rate limiter (default: 60k) */
  estimatedTokens?: number;
}

/**
 * GitHub MCP tools used by the orchestrator and its subagents (read-only).
 * Tool names follow the pattern mcp__<server>__<tool>.
 */
export const GITHUB_READ_TOOLS = [
  'mcp__github__get_pull_request',
  'mcp__github__get_pull_request_files',
  'mcp__github__get_file_contents',
  'mcp__github__search_code',
] as const;

/**
 * ESLint MCP tools (server `eslint` in mcp.config.ts). `@eslint/mcp` exposes a
 * single tool, `lint-files`, which lints files on the local disk by absolute path.
 */
export const ESLINT_TOOLS = ['mcp__eslint__lint-files'] as const;

/**
 * Built-in SDK tools. Task is the out-of-the-box tool that spawns the
 * subagents; Skill lets agents load Claude Skills from .claude/skills/.
 */
export const BUILTIN_TOOLS = ['Task', 'Skill', 'Read', 'Grep', 'Glob'] as const;

/**
 * Tools that are pre-approved for the whole session: the built-in tools plus
 * the read-only tools of both connected MCP servers (GitHub and ESLint). With
 * permissionMode 'dontAsk', anything missing from this list is denied, so it
 * must cover every tool listed in a subagent's `tools`.
 */
export const ORCHESTRATOR_ALLOWED_TOOLS: string[] = [
  ...BUILTIN_TOOLS,
  ...GITHUB_READ_TOOLS,
  ...ESLINT_TOOLS,
];

const AGENT_VERSIONS: Record<string, string> = Object.fromEntries(
  Object.keys(reviewAgents).map((name) => [name, '1.0.0']),
);

/**
 * Read the model from the environment. Never hardcoded: the same code runs
 * against the Anthropic API and AWS Bedrock, where model IDs differ.
 */
export function getConfiguredModel(): string {
  const model = process.env.ANTHROPIC_MODEL;
  if (!model) {
    throw new ReviewError(
      'ANTHROPIC_MODEL environment variable is required',
      ErrorCodes.INVALID_CONFIG,
    );
  }
  return model;
}

/**
 * Directory the agent runs in. It must contain .claude/skills/ so that the
 * Skill tool can load project skills. Falls back to the current directory
 * when PROJECT_ROOT is unset or does not exist on this machine (for example
 * a WSL path used from native Windows).
 */
export function resolveProjectRoot(): string {
  const configured = process.env.PROJECT_ROOT;
  if (configured && existsSync(configured)) return configured;
  if (configured) {
    logger.warn(
      `PROJECT_ROOT "${configured}" does not exist; using ${process.cwd()} instead`,
    );
  }
  return process.cwd();
}

/**
 * Build the Claude Agent SDK options for a review session.
 */
export function buildQueryOptions(
  abortController?: AbortController,
  maxTurns: number = 50,
): Options {
  return {
    model: getConfiguredModel(),
    // Subagents the orchestrator can invoke through the Task tool
    agents: reviewAgents,
    // External integrations: GitHub (PR data) and ESLint
    mcpServers: mcpServersConfig,
    allowedTools: ORCHESTRATOR_ALLOWED_TOOLS,
    // Unattended CI/CD use: never prompt. Anything not in allowedTools is denied
    // (for example, the write tools of the GitHub MCP server).
    permissionMode: 'dontAsk',
    maxTurns,
    // Structured output: the final result must match ReviewReportSchema
    outputFormat: {
      type: 'json_schema',
      schema: ReviewReportJSONSchema,
    },
    // Load project settings so the .claude/skills/ directory is available
    cwd: resolveProjectRoot(),
    settingSources: ['project'],
    abortController,
    stderr: (data: string) => logger.debug(`[claude-cli] ${data.trim()}`),
  };
}

/**
 * Main Code Review Orchestrator
 * Coordinates subagents to analyze pull requests and generate comprehensive reports
 */
export class CodeReviewOrchestrator {
  private rateLimiter: RateLimiter;
  private timeoutMs: number;
  private maxRetries: number;
  private maxTurns: number;
  private estimatedTokens: number;

  constructor(options: OrchestratorOptions = {}) {
    this.rateLimiter = new RateLimiter(
      options.rateLimits || DEFAULT_RATE_LIMITS,
    );
    this.timeoutMs = options.timeoutMs ?? 15 * 60 * 1000;
    this.maxRetries = options.maxRetries ?? 2;
    this.maxTurns = options.maxTurns ?? 50;
    this.estimatedTokens = options.estimatedTokens ?? 60000;
  }

  /**
   * Review a pull request. The orchestrator agent fetches the PR through the
   * GitHub MCP server, runs the three subagents in parallel and returns a
   * validated ReviewReport.
   * @param owner - Repository owner
   * @param repo - Repository name
   * @param prNumber - Pull request number
   * @returns Complete review report
   */
  async reviewPullRequest(
    owner: string,
    repo: string,
    prNumber: number,
  ): Promise<ReviewReport> {
    const startTime = Date.now();
    logger.info(`Starting review for ${owner}/${repo}#${prNumber}`);

    // Configuration errors are not retryable: fail fast
    getConfiguredModel();

    await this.rateLimiter.acquire(this.estimatedTokens);
    try {
      const report = await withRetry(async () => {
        const abortController = new AbortController();
        try {
          return await withTimeout(
            () => this.runReview(owner, repo, prNumber, abortController),
            this.timeoutMs,
            `Review of ${owner}/${repo}#${prNumber} timed out after ${this.timeoutMs}ms`,
          );
        } catch (error) {
          // Stop the underlying Claude process before the next attempt
          abortController.abort();
          logger.warn(`Review attempt failed: ${formatError(error)}`);
          throw error;
        }
      }, this.maxRetries);

      const finalReport = finalizeReport(
        report,
        owner,
        repo,
        prNumber,
        startTime,
      );
      logger.info(
        `Review complete. Overall score: ${finalReport.summary.overallScore}, ` +
          `files: ${finalReport.summary.totalFiles}, duration: ${finalReport.metadata.duration}ms`,
      );
      return finalReport;
    } finally {
      this.rateLimiter.release();
    }
  }

  /**
   * Run one orchestrator session and return the validated structured output.
   */
  private async runReview(
    owner: string,
    repo: string,
    prNumber: number,
    abortController: AbortController,
  ): Promise<ReviewReport> {
    const result = query({
      prompt: buildOrchestratorPrompt(owner, repo, prNumber),
      options: buildQueryOptions(abortController, this.maxTurns),
    });

    let structuredOutput: unknown;
    for await (const message of result) {
      this.logMessage(message);

      if (message.type !== 'result') continue;

      if (message.subtype !== 'success') {
        throw new ReviewError(
          `Orchestrator finished without a result: ${message.subtype}`,
          message.subtype === 'error_max_structured_output_retries'
            ? ErrorCodes.STRUCTURED_OUTPUT_FAILED
            : ErrorCodes.AGENT_FAILED,
          { subtype: message.subtype, turns: message.num_turns },
        );
      }

      logger.info(
        `Orchestrator finished in ${message.num_turns} turns ` +
          `(cost: $${message.total_cost_usd.toFixed(4)})`,
      );
      structuredOutput = message.structured_output;
    }

    if (structuredOutput === undefined) {
      throw new ReviewError(
        'Orchestrator did not return structured output',
        ErrorCodes.STRUCTURED_OUTPUT_FAILED,
      );
    }

    const parsed = ReviewReportSchema.safeParse(structuredOutput);
    if (!parsed.success) {
      throw new ReviewError(
        `Structured output does not match ReviewReportSchema: ${parsed.error.issues
          .slice(0, 5)
          .map((i) => `${i.path.join('.')}: ${i.message}`)
          .join('; ')}`,
        ErrorCodes.VALIDATION_FAILED,
        { issues: parsed.error.issues },
      );
    }
    return parsed.data;
  }

  /**
   * Log progress: MCP connection status, subagent invocations and tool usage.
   */
  private logMessage(message: SDKMessage): void {
    if (message.type === 'system' && message.subtype === 'init') {
      for (const server of message.mcp_servers) {
        logger.log(
          server.status === 'connected' ? 'info' : 'warn',
          `MCP server "${server.name}": ${server.status}`,
        );
      }
      return;
    }

    if (message.type !== 'assistant') return;

    const source = message.parent_tool_use_id ? 'subagent' : 'orchestrator';
    for (const block of message.message.content) {
      if (block.type !== 'tool_use') continue;
      const input = (block.input ?? {}) as Record<string, unknown>;
      if (block.name === 'Task') {
        logger.info(
          `Task tool: invoking subagent "${String(input.subagent_type)}" - ${String(input.description ?? '')}`,
        );
      } else if (block.name === 'Skill') {
        logger.info(`[${source}] Skill tool: ${JSON.stringify(input)}`);
      } else {
        logger.debug(`[${source}] tool ${block.name}`, { input });
      }
    }
  }
}

/**
 * Alias matching the name used in the Part 1 quick test.
 */
export const Orchestrator = CodeReviewOrchestrator;

/**
 * Apply deterministic values to the model's report: PR identity, timing,
 * agent versions and summary counts computed from the file reviews.
 * The model writes the analysis; the code owns the arithmetic.
 */
export function finalizeReport(
  report: ReviewReport,
  owner: string,
  repo: string,
  prNumber: number,
  startTime: number,
): ReviewReport {
  const fileReviews = report.fileReviews.map((review) => ({
    ...review,
    codeQuality: { ...review.codeQuality, file: review.file },
    testCoverage: { ...review.testCoverage, file: review.file },
    refactorings: { ...review.refactorings, file: review.file },
  }));

  const count = <T>(pick: (r: (typeof fileReviews)[number]) => T[]) =>
    fileReviews.reduce((sum, r) => sum + pick(r).length, 0);

  const overallScore =
    fileReviews.length === 0
      ? 100
      : Math.round(Math.min(100, Math.max(0, report.summary.overallScore)));

  const priorityOrder = { critical: 0, high: 1, medium: 2, low: 3 } as const;
  const recommendations = [...report.recommendations].sort(
    (a, b) => priorityOrder[a.priority] - priorityOrder[b.priority],
  );

  return {
    pullRequest: { owner, repo, number: prNumber },
    fileReviews,
    summary: {
      totalFiles: fileReviews.length,
      overallScore,
      criticalIssues: count((r) =>
        r.codeQuality.issues.filter((i) => i.severity === 'critical'),
      ),
      highPriorityTests: count((r) =>
        r.testCoverage.untestedPaths.filter(
          (p) => p.priority === 'critical' || p.priority === 'high',
        ),
      ),
      refactoringOpportunities: count((r) => r.refactorings.suggestions),
    },
    recommendations,
    metadata: {
      analyzedAt: new Date().toISOString(),
      duration: Date.now() - startTime,
      agentVersions: AGENT_VERSIONS,
    },
  };
}
