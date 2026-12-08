# Enterprise Multi-Agent Code Review Orchestrator

Build a production-ready multi-agent system that automates code review using the Claude Agent SDK.

## Project Overview

This system uses multiple specialized AI agents working together to provide comprehensive code reviews:

- **Main Orchestrator** - Coordinates the review process and aggregates results
- **Code Quality Analyzer** - Identifies code smells, anti-patterns, and best practice violations
- **Test Coverage Analyzer** - Evaluates test completeness and suggests missing test cases
- **Refactoring Suggester** - Recommends architectural improvements and refactoring opportunities

## Architecture

```text
main.ts (CLI: argument + environment validation, report files)
  └── CodeReviewOrchestrator (src/orchestrator.ts)
        rate limiter → retry with exponential backoff → timeout
        └── query() from the Claude Agent SDK
              ├── MCP servers: github (PR data), eslint        (src/config/mcp.config.ts)
              ├── allowedTools: Task, Skill, Read, Grep, Glob,
              │                 read-only GitHub tools, mcp__eslint__lint-files
              ├── outputFormat: JSON schema generated from ReviewReportSchema (Zod)
              └── agents (run in parallel through the Task tool, all with Skill):
                    ├── code-quality-analyzer   (+ ESLint MCP lint-files)
                    ├── test-coverage-analyzer
                    └── refactoring-suggester
        → structured_output → ReviewReportSchema.safeParse → summary counts recomputed
```

1. The orchestrator agent fetches the PR with `mcp__github__get_pull_request` and `mcp__github__get_pull_request_files`.
2. It invokes the three subagents in parallel, one Task call each. Each subagent fetches file contents itself with `mcp__github__get_file_contents` and returns one JSON object per file.
3. The orchestrator aggregates the results into the `ReviewReport` structured output. The application checks it with Zod, then recomputes the counts and timing deterministically.

Key files:

| Path | Purpose |
|------|---------|
| `src/config/mcp.config.ts` | GitHub (`@modelcontextprotocol/server-github`) and ESLint (`@eslint/mcp`) MCP servers, launched with `npx` over stdio |
| `src/agents/` | The three `AgentDefinition`s, with least-privilege tool lists |
| `src/prompts/` | Orchestrator and subagent prompts |
| `src/orchestrator.ts` | SDK `query()` configuration, progress logging, validation |
| `src/utils/error-handler.ts` | `withRetry` (exponential backoff and jitter), `withTimeout` (`Promise.race`) |
| `src/utils/rate-limiter.ts` | Sliding-window limiter for requests, tokens and concurrency |
| `tests/` | Schema, utility and orchestrator unit tests (the SDK is mocked) |
| `reports/` | Generated reports (`<owner>_<repo>_<pr>.{md,html,json}`) |

## Getting Started

### Prerequisites

- Node.js 18+
- Anthropic API access (provided in Vocareum workspace) or [your own API key](https://console.anthropic.com/)
- [GitHub Personal Access Token](https://github.com/settings/tokens) (recommended - scopes: `repo`, `read:org`)

### Installation

**In Vocareum Workspace (Recommended):**

Your workspace comes pre-configured with Anthropic API credentials.

```bash
# Install dependencies from repository root (uses npm workspaces)
cd /voc/work/cd14715-claude-code-classroom
npm install

# Navigate to project and configure
cd project/starter
cp .env.example .env
```

**Local Setup:**

```bash
# Clone the repository
git clone https://github.com/udacity/cd14715-claude-code-classroom.git
cd cd14715-claude-code-classroom/project/starter

# Install dependencies
npm install

# Configure environment
cp .env.example .env
```

### Configuration

Edit `.env` with your settings:

**In Vocareum Workspace:**
```bash
# API credentials are already in your environment - don't add them here

# Model Configuration (REQUIRED)
ANTHROPIC_MODEL=claude-sonnet-5-5

# Project root (REQUIRED)
PROJECT_ROOT=/voc/work/cd14715-claude-code-classroom/project/starter

# GitHub Token (RECOMMENDED for higher rate limits)
# GITHUB_TOKEN=ghp_your-token-here

# Logging level (optional)
LOG_LEVEL=info
```

**Local Setup with Your Own API Key:**
```bash
# Your Anthropic API key
ANTHROPIC_API_KEY=sk-ant-your-key-here

# Model Configuration (REQUIRED)
ANTHROPIC_MODEL=claude-sonnet-5-5

# Project root (REQUIRED - update to your path)
PROJECT_ROOT=/absolute/path/to/project/starter

# GitHub Token (RECOMMENDED)
# GITHUB_TOKEN=ghp_your-token-here

# Logging level (optional)
LOG_LEVEL=info
```

### Running

```bash
# Development mode
npm run dev -- <owner> <repo> <pr-number>

# Production build
npm run build
npm start -- <owner> <repo> <pr-number>

# Example: the three submission PRs
npm run dev -- udacity cd14715-simple-todo-app 1
npm run dev -- udacity cd14715-simple-todo-app 2
npm run dev -- udacity cd14715-simple-todo-app 3
```

Each run writes `reports/<owner>_<repo>_<pr>.md`, `.html` and `.json`. Logs go to the console and to `logs/combined.log` / `logs/error.log`. Set `LOG_LEVEL=debug` to see every tool call.

A review takes about 1-5 minutes. It is retried once (2 attempts in total) if it fails or its structured output does not pass Zod validation, and each attempt times out after 15 minutes.

### Troubleshooting

- **`PROJECT_ROOT ... does not exist`**: the path in `.env` is not valid on this machine (for example a WSL `/mnt/c/...` path used from Windows). The orchestrator falls back to the current directory, so run the command from `project/starter`.
- **Running from inside a Claude Code session**: unset every `CLAUDE*` environment variable first, for example `env $(env | cut -d= -f1 | grep '^CLAUDE' | sed 's/^/-u /') npm run dev -- ...`. Otherwise the SDK's Claude process inherits the session and authenticates with your Claude login instead of `ANTHROPIC_API_KEY`, which fails with `This key was not found` and ends in `error_max_turns`.
- **`model ... was not found. It was retired`**: set `ANTHROPIC_MODEL` to a current model, such as `claude-sonnet-5-5`.
- **AWS Bedrock**: set `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and `AWS_REGION`, and use a Bedrock model ID in `ANTHROPIC_MODEL`. `CLAUDE_CODE_USE_BEDROCK=1` is set automatically.

### Testing

```bash
# Run all tests
npm test

# Run specific test
npm test -- schemas.test.ts

# Watch mode
npm test -- --watch
```

## Key Technologies

- **Claude Agent SDK** - Multi-agent orchestration framework
- **Model Context Protocol (MCP)** - External data integration
- **Zod** - Schema validation and type safety
- **TypeScript** - Type-safe development
- **Vitest** - Testing framework
- **Winston** - Structured logging

## Success Criteria

Your implementation is complete when:

- [x] TypeScript compiles without errors: `npm run build`
- [x] All tests pass: `npm test`
- [x] Can review a real PR: `npm start owner repo pr-number`
- [x] Generates reports in at least one format (MD, HTML, JSON)
- [x] Rate limiting prevents API throttling (Optional)
- [x] Errors are handled gracefully (Recommended)

## Resources

- [Claude Agent SDK](https://github.com/anthropics/claude-agent-sdk)
- [Model Context Protocol](https://modelcontextprotocol.io/)
- [Anthropic API Docs](https://docs.anthropic.com/)
- [Zod Documentation](https://zod.dev/)

## Packaging for submission

`.env` holds real credentials and is git-ignored. Never zip the working folder directly. Build the archive from Git instead, which only contains tracked files:

```bash
# from the repository root
git archive --format=zip -o submission.zip HEAD project/starter
```

Then check that the archive has no `.env` file: `unzip -l submission.zip | grep "\.env$"` should print nothing.

Good luck!
