/**
 * Sales Opportunity Qualifier - Exercise
 *
 * TODO: Build a multi-agent system that uses specialized subagents
 * for comprehensive sales qualification.
 *
 * Learning objectives:
 * - Define programmatic subagents with AgentDefinition
 * - Implement async generator input mode (streaming pattern)
 * - Use model strings ('sonnet', 'haiku') for agent configuration
 * - Coordinate subagents with the Task tool
 * - Handle structured output from multi-agent workflows
 */

import 'dotenv/config';
import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { query, AgentDefinition } from '@anthropic-ai/claude-agent-sdk';

// -----------------------------------------------------------------------------
// Exported Types (provided - no changes needed)
// -----------------------------------------------------------------------------

export const SalesBriefingSchema = z.object({
  companyProfile: z.object({
    name: z.string(),
    industry: z.string(),
    employeeCount: z.number(),
    estimatedRevenue: z.string(),
    techStack: z.array(z.string()),
    recentNews: z.array(z.string()),
  }),
  competitiveAnalysis: z.object({
    currentSolution: z.string(),
    ourAdvantages: z.array(z.string()),
    theirConcerns: z.array(z.string()),
  }),
  qualification: z.object({
    budget: z.object({
      hasBudget: z.boolean(),
      estimatedBudget: z.number(),
    }),
    authority: z.object({
      contactIsDecisionMaker: z.boolean(),
      decisionMakers: z.array(z.string()),
    }),
    need: z.object({
      painPoints: z.array(z.string()),
      urgency: z.enum(['high', 'medium', 'low']),
    }),
    timeline: z.string(),
    dealSize: z.number(),
    winProbability: z.number().min(0).max(100),
  }),
  recommendation: z.enum(['Pursue', 'Nurture', 'Disqualify']),
  talkingPoints: z.array(z.string()),
});

export type SalesBriefing = z.infer<typeof SalesBriefingSchema>;

export const SalesBriefingJSONSchema = zodToJsonSchema(SalesBriefingSchema, {
  $refStrategy: 'root',
});

// -----------------------------------------------------------------------------
// TODO 1: Implement async generator input mode
// This is the recommended pattern for streaming compatibility
// -----------------------------------------------------------------------------

async function* generateMessages(userMessage: string) {
  yield {
    type: 'user' as const,
    message: { role: 'user' as const, content: userMessage },
    parent_tool_use_id: null,
    session_id: 'sales-qualifier-session',
  };
}

// -----------------------------------------------------------------------------
// TODO 2: Define Subagent Definitions
// Each agent needs: description, prompt, tools, model
// Use model strings: 'sonnet', 'haiku', or 'opus'
// -----------------------------------------------------------------------------

const subagents: Record<string, AgentDefinition> = {
  // TODO: Define "company-researcher" agent
  // - description: "Research specialist that gathers company intelligence"
  // - prompt: Instructions for gathering company size, industry, tech stack, news
  // - tools: ["WebSearch"] (for web research)
  'company-researcher': {
    description: 'Research specialist that gathers company intelligence',
    prompt: `You are a company research specialist.

When asked to research a company, gather:
1. Company size (employees, revenue)
2. Industry and market position
3. Technology stack they use
4. Recent news and developments

IMPORTANT: Use no more than 5 web searches total. Be strategic with your queries.
Focus on information relevant to B2B software sales.`,
    tools: ['WebSearch'],
    model: 'claude-haiku-4-5-20251001',
  },

  // TODO: Define "competitive-analyzer" agent
  // - description: "Analyst that compares prospect's solution to ours"
  // - prompt: Instructions for analyzing competitive position
  // - tools: [] (no tools needed, uses provided context)
  // - model: "haiku" (simpler analysis, lower cost)
  'competitive-analyzer': {
    description: "Analyst that compares prospect's solution to ours",
    prompt: `You are a competitive positioning analyst. Based on company research provided, analyze their current solution and competitive position.

Analyze:
1. What solution or tool are they currently using?
2. What are our competitive advantages over their current solution?
3. What pain points or concerns might they have with their current approach?
4. Where can our solution provide the most value?

Provide a strategic competitive analysis that helps the sales team position our offering effectively.`,
    tools: [], // No tools needed
    model: 'claude-haiku-4-5-20251001',
  },

  // TODO: Define "qualification-scorer" agent
  // - description: "Scorer that assesses BANT criteria and deal probability"
  // - prompt: Instructions for BANT assessment (Budget, Authority, Need, Timeline)
  // - tools: [] (no tools needed)
  // - model: "haiku"
  'qualification-scorer': {
    description: 'Scorer that assesses BANT criteria and deal probability',
    prompt: `You are a sales qualification scorer. Based on company research, competitive analysis, and contact information, assess the sales opportunity using BANT criteria.

Evaluate:
1. Budget: Does the company likely have budget for this solution? Estimate budget range.
2. Authority: Is the contact a decision maker? Who else might need to approve?
3. Need: What are the company's pain points and needs our solution addresses?
4. Timeline: What is the realistic sales timeline?

Also estimate:
- Deal size: Expected contract value
- Win probability: Likelihood of closing this deal (0-100%)
- Overall recommendation: Should we pursue, nurture, or disqualify?

Provide numerical scores and probabilities where possible.`,
    tools: [],
    model: 'claude-haiku-4-5-20251001',
  },
};

// -----------------------------------------------------------------------------
// Main Function
// -----------------------------------------------------------------------------

export interface ContactInfo {
  name: string;
  title: string;
  email: string;
}

export async function qualifyOpportunity(
  companyName: string,
  contactInfo: ContactInfo,
): Promise<SalesBriefing> {
  const orchestratorPrompt = `You are a sales intelligence orchestrator coordinating specialized subagents.

You have access to three subagents via the Task tool:
- company-researcher: Gathers company intelligence
- competitive-analyzer: Analyzes competitive position
- qualification-scorer: Assesses BANT and calculates deal metrics

Do not perform web search yourself, always delegate to the company-researcher subagent for that.

PROSPECT: ${companyName}
CONTACT: ${contactInfo.name}, ${contactInfo.title} (${contactInfo.email})

WORKFLOW:
1. Use company-researcher to research the company
2. Use competitive-analyzer to analyze their competitive position
3. Use qualification-scorer to assess BANT and calculate deal probability

After all agents complete, compile a comprehensive sales briefing with:
- Company profile
- Competitive analysis
- BANT qualification scores
- Deal size and win probability
- Recommendation (Pursue/Nurture/Disqualify)
- 3-4 talking points for the sales rep

Return the briefing as structured JSON.`;

  // TODO 3: Call the query function with:
  // - prompt: Use the async generator (generateMessages)
  // - options:
  //   - allowedTools: ["Task"]
  //   - agents: subagents
  //   - model: "sonnet" (use string, not env var)
  //   - outputFormat: { type: "json_schema", schema: SalesBriefingJSONSchema }
  //   - maxTurns: 15
  //
  // TODO 4: Handle the message stream:
  // - Log Task tool invocations (when block.type === "tool_use" && block.name === "Task")
  // - Return SalesBriefingSchema.parse(message.structured_output) when result is success

  for await (const message of query({
    prompt: generateMessages(orchestratorPrompt),
    options: {
      allowedTools: ['Task'],
      agents: subagents,
      // Note: Using Haiku because Sonnet 4.5 was retired on 2026-11-30
      // Update to "sonnet" or a newer model when Vocareum proxy is updated
      model: 'claude-haiku-4-5-20251001',
      outputFormat: { type: 'json_schema', schema: SalesBriefingJSONSchema },
      maxTurns: 15,
    },
  })) {
    if (message.type === 'assistant') {
      const content = message.message?.content;
      if (Array.isArray(content)) {
        for (const block of content) {
          if (block.type === 'tool_use' && block.name === 'Task') {
            const input = block.input as { description?: string };
            console.log(
              `[Orchestrator] Invoking subagent: ${input.description || 'task'}`,
            );
          }
        }
      }
    } else if (
      message.type === 'result' &&
      message.subtype === 'success' &&
      message.structured_output
    ) {
      return SalesBriefingSchema.parse(message.structured_output);
    } else if (message.type === 'result') {
      throw new Error(`Sales qualification failed: ${message.subtype}`);
    }
  }

  throw new Error('No result received from query');
}
