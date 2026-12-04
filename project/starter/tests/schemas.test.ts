import { describe, it, expect } from 'vitest';
import { ZodError } from 'zod';
import zodToJsonSchema from 'zod-to-json-schema';
import {
  CodeQualityResultSchema,
  TestCoverageResultSchema,
  RefactoringSuggestionSchema,
  ReviewReportSchema,
  ReviewReportJSONSchema,
  CodeQualityResultJSONSchema,
  TestCoverageResultJSONSchema,
  RefactoringSuggestionJSONSchema,
} from '../src/types/index.js';

/**
 * Unit tests for the Zod schemas that define every structured output
 */

const validCodeQuality = () => ({
  file: 'src/todo.js',
  issues: [
    {
      line: 12,
      severity: 'high' as const,
      category: 'security' as const,
      description: 'User input passed to eval()',
      suggestion: 'Use JSON.parse instead of eval',
    },
  ],
  overallScore: 75,
  summary: 'One high severity issue.',
});

const validTestCoverage = () => ({
  file: 'src/todo.js',
  hasTests: true,
  testFiles: ['src/todo.test.js'],
  untestedPaths: [
    {
      type: 'edge-case' as const,
      location: 'searchTodos (line 20)',
      priority: 'medium' as const,
      reasoning: 'Empty query is not tested',
      suggestedTest: "expect(searchTodos([], '')).toEqual([])",
    },
  ],
  coverageEstimate: 60,
  summary: 'Partially covered.',
});

const validRefactoring = () => ({
  file: 'src/todo.js',
  suggestions: [
    {
      type: 'modernize' as const,
      location: 'addTodo() lines 5-10',
      impact: 'medium' as const,
      description: 'Use const instead of var',
      before: 'var x = 1;',
      after: 'const x = 1;',
      benefits: 'Block scoping, prevents reassignment',
    },
  ],
  summary: 'Minor modernization possible.',
});

const validReport = () => ({
  pullRequest: { owner: 'udacity', repo: 'cd14715-simple-todo-app', number: 2 },
  fileReviews: [
    {
      file: 'src/todo.js',
      codeQuality: validCodeQuality(),
      testCoverage: validTestCoverage(),
      refactorings: validRefactoring(),
    },
  ],
  summary: {
    totalFiles: 1,
    overallScore: 75,
    criticalIssues: 0,
    highPriorityTests: 0,
    refactoringOpportunities: 1,
  },
  recommendations: [
    {
      priority: 'high' as const,
      category: 'security',
      description: 'Remove eval()',
      files: ['src/todo.js'],
    },
  ],
  metadata: {
    analyzedAt: '2026-12-04T10:00:00.000Z',
    duration: 1234,
    agentVersions: { 'code-quality-analyzer': '1.0.0' },
  },
});

describe('CodeQualityResultSchema', () => {
  it('accepts valid data', () => {
    expect(() => CodeQualityResultSchema.parse(validCodeQuality())).not.toThrow();
  });

  it('accepts all severity and category values', () => {
    const severities = ['critical', 'high', 'medium', 'low', 'info'] as const;
    const categories = [
      'security',
      'performance',
      'maintainability',
      'style',
      'bug-risk',
      'best-practice',
    ] as const;
    for (const severity of severities) {
      for (const category of categories) {
        const data = validCodeQuality();
        data.issues[0] = { ...data.issues[0]!, severity, category } as never;
        expect(CodeQualityResultSchema.safeParse(data).success).toBe(true);
      }
    }
  });

  it('accepts an empty issues array', () => {
    expect(() =>
      CodeQualityResultSchema.parse({ ...validCodeQuality(), issues: [] }),
    ).not.toThrow();
  });

  it('accepts boundary scores 0 and 100', () => {
    expect(() =>
      CodeQualityResultSchema.parse({ ...validCodeQuality(), overallScore: 0 }),
    ).not.toThrow();
    expect(() =>
      CodeQualityResultSchema.parse({ ...validCodeQuality(), overallScore: 100 }),
    ).not.toThrow();
  });

  it('rejects scores outside 0-100', () => {
    expect(() =>
      CodeQualityResultSchema.parse({ ...validCodeQuality(), overallScore: -1 }),
    ).toThrow(ZodError);
    expect(() =>
      CodeQualityResultSchema.parse({ ...validCodeQuality(), overallScore: 101 }),
    ).toThrow(ZodError);
  });

  it('rejects an invalid severity enum value', () => {
    const data = validCodeQuality();
    (data.issues[0] as Record<string, unknown>).severity = 'urgent';
    expect(() => CodeQualityResultSchema.parse(data)).toThrow(ZodError);
  });

  it('rejects an invalid category enum value', () => {
    const data = validCodeQuality();
    (data.issues[0] as Record<string, unknown>).category = 'typo';
    expect(() => CodeQualityResultSchema.parse(data)).toThrow(ZodError);
  });

  it('rejects wrong types', () => {
    const data = validCodeQuality();
    (data.issues[0] as Record<string, unknown>).line = '12';
    expect(() => CodeQualityResultSchema.parse(data)).toThrow(ZodError);
    expect(() =>
      CodeQualityResultSchema.parse({ ...validCodeQuality(), overallScore: '90' }),
    ).toThrow(ZodError);
  });

  it('rejects missing required fields', () => {
    const { summary: _summary, ...withoutSummary } = validCodeQuality();
    expect(() => CodeQualityResultSchema.parse(withoutSummary)).toThrow(ZodError);
    const data = validCodeQuality();
    delete (data.issues[0] as Record<string, unknown>).suggestion;
    expect(() => CodeQualityResultSchema.parse(data)).toThrow(ZodError);
  });
});

describe('TestCoverageResultSchema', () => {
  it('accepts valid data', () => {
    expect(() => TestCoverageResultSchema.parse(validTestCoverage())).not.toThrow();
  });

  it('accepts a file without tests and with empty arrays', () => {
    expect(() =>
      TestCoverageResultSchema.parse({
        ...validTestCoverage(),
        hasTests: false,
        testFiles: [],
        untestedPaths: [],
        coverageEstimate: 0,
      }),
    ).not.toThrow();
  });

  it('accepts boundary coverage 0 and 100, rejects 101 and -5', () => {
    for (const coverageEstimate of [0, 100]) {
      expect(
        TestCoverageResultSchema.safeParse({ ...validTestCoverage(), coverageEstimate })
          .success,
      ).toBe(true);
    }
    for (const coverageEstimate of [101, -5]) {
      expect(() =>
        TestCoverageResultSchema.parse({ ...validTestCoverage(), coverageEstimate }),
      ).toThrow(ZodError);
    }
  });

  it('rejects invalid type and priority enum values', () => {
    const badType = validTestCoverage();
    (badType.untestedPaths[0] as Record<string, unknown>).type = 'module';
    expect(() => TestCoverageResultSchema.parse(badType)).toThrow(ZodError);

    const badPriority = validTestCoverage();
    (badPriority.untestedPaths[0] as Record<string, unknown>).priority = 'info';
    expect(() => TestCoverageResultSchema.parse(badPriority)).toThrow(ZodError);
  });

  it('rejects hasTests as a string', () => {
    expect(() =>
      TestCoverageResultSchema.parse({ ...validTestCoverage(), hasTests: 'yes' }),
    ).toThrow(ZodError);
  });

  it('rejects non-string entries in testFiles', () => {
    expect(() =>
      TestCoverageResultSchema.parse({ ...validTestCoverage(), testFiles: [42] }),
    ).toThrow(ZodError);
  });
});

describe('RefactoringSuggestionSchema', () => {
  it('accepts valid data', () => {
    expect(() => RefactoringSuggestionSchema.parse(validRefactoring())).not.toThrow();
  });

  it('accepts an empty suggestions array', () => {
    expect(() =>
      RefactoringSuggestionSchema.parse({ ...validRefactoring(), suggestions: [] }),
    ).not.toThrow();
  });

  it('accepts every refactoring type', () => {
    for (const type of [
      'extract-function',
      'rename',
      'modernize',
      'simplify',
      'pattern-improvement',
    ] as const) {
      const data = validRefactoring();
      data.suggestions[0] = { ...data.suggestions[0]!, type } as never;
      expect(RefactoringSuggestionSchema.safeParse(data).success).toBe(true);
    }
  });

  it('rejects invalid impact and type values', () => {
    const badImpact = validRefactoring();
    (badImpact.suggestions[0] as Record<string, unknown>).impact = 'critical';
    expect(() => RefactoringSuggestionSchema.parse(badImpact)).toThrow(ZodError);

    const badType = validRefactoring();
    (badType.suggestions[0] as Record<string, unknown>).type = 'rewrite';
    expect(() => RefactoringSuggestionSchema.parse(badType)).toThrow(ZodError);
  });

  it('rejects a suggestion without before/after code', () => {
    const data = validRefactoring();
    delete (data.suggestions[0] as Record<string, unknown>).before;
    expect(() => RefactoringSuggestionSchema.parse(data)).toThrow(ZodError);
  });
});

describe('ReviewReportSchema', () => {
  it('accepts a complete valid report', () => {
    expect(() => ReviewReportSchema.parse(validReport())).not.toThrow();
  });

  it('accepts an empty report (no files, no recommendations)', () => {
    const report = {
      ...validReport(),
      fileReviews: [],
      recommendations: [],
      metadata: { analyzedAt: new Date().toISOString(), duration: 0, agentVersions: {} },
    };
    expect(ReviewReportSchema.safeParse(report).success).toBe(true);
  });

  it('rejects a report with missing pullRequest fields', () => {
    const report = { ...validReport(), pullRequest: { owner: 'udacity' } };
    expect(() => ReviewReportSchema.parse(report)).toThrow(ZodError);
  });

  it('rejects an invalid recommendation priority', () => {
    const report = validReport();
    (report.recommendations[0] as Record<string, unknown>).priority = 'info';
    expect(() => ReviewReportSchema.parse(report)).toThrow(ZodError);
  });

  it('rejects an invalid nested file review', () => {
    const report = validReport();
    (report.fileReviews[0]!.codeQuality as Record<string, unknown>).overallScore = 500;
    const result = ReviewReportSchema.safeParse(report);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]!.path).toEqual([
        'fileReviews',
        0,
        'codeQuality',
        'overallScore',
      ]);
    }
  });

  it('rejects non-string agent versions', () => {
    const report = validReport();
    (report.metadata.agentVersions as Record<string, unknown>)['x'] = 1;
    expect(() => ReviewReportSchema.parse(report)).toThrow(ZodError);
  });

  it('rejects a string PR number', () => {
    const report = validReport();
    (report.pullRequest as Record<string, unknown>).number = '2';
    expect(() => ReviewReportSchema.parse(report)).toThrow(ZodError);
  });
});

describe('JSON Schema export', () => {
  type JsonSchema = {
    type?: string;
    required?: string[];
    properties?: Record<string, JsonSchema>;
    items?: JsonSchema;
    enum?: string[];
    minimum?: number;
    maximum?: number;
  };

  it('produces an object schema for ReviewReport with all required properties', () => {
    const schema = ReviewReportJSONSchema as JsonSchema;
    expect(schema.type).toBe('object');
    expect(schema.required).toEqual(
      expect.arrayContaining([
        'pullRequest',
        'fileReviews',
        'summary',
        'recommendations',
        'metadata',
      ]),
    );
    expect(schema.properties?.summary?.required).toEqual(
      expect.arrayContaining([
        'totalFiles',
        'overallScore',
        'criticalIssues',
        'highPriorityTests',
        'refactoringOpportunities',
      ]),
    );
  });

  it('inlines nested subagent schemas (no unresolved definitions)', () => {
    const fileReview = (ReviewReportJSONSchema as JsonSchema).properties?.fileReviews
      ?.items;
    expect(fileReview?.required).toEqual(
      expect.arrayContaining(['file', 'codeQuality', 'testCoverage', 'refactorings']),
    );
    expect(fileReview?.properties?.codeQuality?.type).toBe('object');
    expect(JSON.stringify(ReviewReportJSONSchema)).not.toContain('#/definitions');
  });

  it('marks required fields and enums on the code quality schema', () => {
    const schema = CodeQualityResultJSONSchema as JsonSchema;
    expect(schema.required).toEqual(['file', 'issues', 'overallScore', 'summary']);
    const issue = schema.properties?.issues?.items;
    expect(issue?.required).toEqual(
      expect.arrayContaining(['line', 'severity', 'category', 'description', 'suggestion']),
    );
    expect(issue?.properties?.severity?.enum).toEqual([
      'critical',
      'high',
      'medium',
      'low',
      'info',
    ]);
    expect(schema.properties?.overallScore?.minimum).toBe(0);
    expect(schema.properties?.overallScore?.maximum).toBe(100);
  });

  it('exports test coverage and refactoring JSON schemas', () => {
    expect((TestCoverageResultJSONSchema as JsonSchema).required).toEqual(
      expect.arrayContaining(['hasTests', 'testFiles', 'untestedPaths', 'coverageEstimate']),
    );
    expect((RefactoringSuggestionJSONSchema as JsonSchema).required).toEqual(
      expect.arrayContaining(['file', 'suggestions', 'summary']),
    );
  });

  it('matches a direct zodToJsonSchema conversion with $refStrategy root', () => {
    expect(ReviewReportJSONSchema).toEqual(
      zodToJsonSchema(ReviewReportSchema, { $refStrategy: 'root' }),
    );
  });

  it('is serializable to valid JSON', () => {
    expect(() => JSON.parse(JSON.stringify(ReviewReportJSONSchema))).not.toThrow();
  });
});
