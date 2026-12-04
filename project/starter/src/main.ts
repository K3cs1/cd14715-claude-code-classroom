import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import { CodeReviewOrchestrator } from './orchestrator.js';
import { ReportGenerator } from './utils/report-generator.js';
import { formatError, isReviewError } from './utils/error-handler.js';
import { logger } from './utils/logger.js';

// Load environment variables
dotenv.config();

const USAGE = 'Usage: npm run dev -- <owner> <repo> <pr-number>';

function fail(lines: string[]): never {
  for (const line of lines) console.error(line);
  process.exit(1);
}

/**
 * Parse and validate command line arguments
 * process.argv = ['node', 'main.js', 'owner', 'repo', '123']
 */
function parseArgs(argv: string[]): {
  owner: string;
  repo: string;
  prNumber: number;
} {
  const [owner, repo, prStr] = argv.slice(2);

  if (!owner || !repo || !prStr) {
    fail([
      '❌ Error: missing arguments',
      USAGE,
      'Example: npm run dev -- udacity cd14715-simple-todo-app 1',
    ]);
  }

  // Reject values like "12abc" or "1.5" that parseInt would partly accept
  const prNumber = parseInt(prStr, 10);
  if (!/^\d+$/.test(prStr) || isNaN(prNumber) || prNumber <= 0) {
    fail([
      `❌ Error: PR number must be a positive integer (got "${prStr}")`,
      USAGE,
    ]);
  }

  return { owner, repo, prNumber };
}

/**
 * Validate authentication: Anthropic API key OR AWS Bedrock credentials
 */
function validateAuthentication(): void {
  const hasAnthropicKey = !!process.env.ANTHROPIC_API_KEY;
  const hasAwsCredentials = !!(
    process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY
  );

  if (hasAnthropicKey) {
    console.log('🔐 Using Anthropic API authentication');
    return;
  }

  if (hasAwsCredentials) {
    if (!process.env.AWS_REGION) {
      fail([
        '❌ Error: AWS_REGION is required when using AWS Bedrock authentication',
        'Example: AWS_REGION=us-east-1',
      ]);
    }
    // Tell the Claude Agent SDK to route requests through Bedrock
    process.env.CLAUDE_CODE_USE_BEDROCK ??= '1';
    console.log(
      `🔐 Using AWS Bedrock authentication (region: ${process.env.AWS_REGION})`,
    );
    return;
  }

  fail([
    '❌ Error: authentication is not configured. Set ONE of the following in .env:',
    '  - ANTHROPIC_API_KEY=sk-ant-...                      (Anthropic API)',
    '  - AWS_ACCESS_KEY_ID + AWS_SECRET_ACCESS_KEY + AWS_REGION   (AWS Bedrock)',
  ]);
}

/**
 * Validate that the model is configured
 */
function validateModel(): void {
  if (!process.env.ANTHROPIC_MODEL) {
    fail([
      '❌ Error: the ANTHROPIC_MODEL environment variable is required',
      'Examples:',
      '  - Anthropic API: ANTHROPIC_MODEL=claude-sonnet-5-5',
      '  - AWS Bedrock:   ANTHROPIC_MODEL=us.anthropic.claude-sonnet-5-5-v1:0',
    ]);
  }
  console.log(`🤖 Model: ${process.env.ANTHROPIC_MODEL}`);
}

/**
 * Main entry point for the Claude Multi-Agent Code Review System
 * Usage: npm run dev -- <owner> <repo> <pr-number>
 */
async function main(): Promise<void> {
  const { owner, repo, prNumber } = parseArgs(process.argv);
  validateAuthentication();
  validateModel();

  if (!process.env.GITHUB_TOKEN) {
    console.warn(
      '⚠️  GITHUB_TOKEN is not set. GitHub API rate limits are low without a token.',
    );
  }

  console.log(`📋 Reviewing PR #${prNumber} in ${owner}/${repo}`);

  try {
    const orchestrator = new CodeReviewOrchestrator();
    const report = await orchestrator.reviewPullRequest(owner, repo, prNumber);

    // Generate formatted reports
    const reportGenerator = new ReportGenerator();
    const reportsDir = path.join(process.cwd(), 'reports');
    fs.mkdirSync(reportsDir, { recursive: true });

    const baseFilename = `${owner}_${repo}_${prNumber}`;
    const outputs: Array<[string, string, string]> = [
      ['📄 Markdown', 'md', reportGenerator.generateMarkdownReport(report)],
      ['🌐 HTML', 'html', reportGenerator.generateHTMLReport(report)],
      ['📦 JSON', 'json', reportGenerator.generateJSONReport(report)],
    ];

    for (const [label, ext, content] of outputs) {
      const file = path.join(reportsDir, `${baseFilename}.${ext}`);
      fs.writeFileSync(file, content, 'utf-8');
      console.log(`${label} report saved to reports/${baseFilename}.${ext}`);
    }

    console.log(
      `✅ Review complete! Score: ${report.summary.overallScore}/100, ` +
        `${report.summary.totalFiles} files, ${report.summary.criticalIssues} critical issues`,
    );
  } catch (error) {
    logger.error('Review failed', {
      error: formatError(error),
      ...(isReviewError(error) ? { code: error.code } : {}),
    });
    console.error(`❌ Review failed: ${formatError(error)}`);
    console.error('See logs/error.log for details.');
    process.exitCode = 1;
  }
}

main();
