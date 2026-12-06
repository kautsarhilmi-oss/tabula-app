import { tool, type ToolSet } from 'ai';
import { z } from 'zod';
import type {
  AblationConfig,
  AgentToolResult,
  DuckDBSession,
  ToolCallArgs,
  ToolCallTrace,
  ToolName,
} from '../types';
import { addDerivedColumns } from '../duckdb/addColumns';
import { executeTool } from './executeTool';
import type { TraceBuffer } from './trace';

export interface CreateAgentToolsOptions {
  session: DuckDBSession;
  ablationConfig?: AblationConfig;
  traceBuffer?: TraceBuffer;
  onToolStart?: (toolName: ToolName, args: ToolCallArgs) => void;
  onTrace?: (trace: ToolCallTrace) => void;
}

const inspectSchemaParameters = z.object({
  tableName: z
    .string()
    .optional()
    .describe('Optional specific table name to inspect. Omit to inspect all loaded tables.'),
});

const runSqlParameters = z.object({
  sql: z
    .string()
    .min(1)
    .describe('DuckDB SQL query to execute. Must only reference verified table and column names.'),
});

const auditDataQualityParameters = z.object({
  tableName: z
    .string()
    .optional()
    .describe('Optional table name to audit for missing values, duplicate rows, constant columns, and 1.5*IQR outliers.'),
});

const analyzeCorrelationsParameters = z.object({
  tableName: z
    .string()
    .optional()
    .describe('Optional table name to analyze.'),
  targetColumn: z
    .string()
    .optional()
    .describe('Optional target/outcome column name (numeric or binary categorical, e.g. satisfaction, churn, outcome) to rank feature correlations against.'),
  topK: z
    .number()
    .int()
    .min(1)
    .max(40)
    .optional()
    .describe('Maximum number of ranked correlation pairs to return (default 20).'),
});

const testHypothesisParameters = z.object({
  tableName: z
    .string()
    .optional()
    .describe('Optional table name to run statistical hypothesis tests on.'),
  groupColumn: z
    .string()
    .optional()
    .describe('Optional categorical/binary grouping column (e.g. satisfaction, Class, Type of Travel, churn) whose two primary groups will be compared.'),
  featureColumn: z
    .string()
    .optional()
    .describe('Optional specific numeric feature column to test. Omit to test and rank all numeric features by Cohen\'s d effect size.'),
});

const explainQueryPlanParameters = z.object({
  sql: z
    .string()
    .min(1)
    .describe('Read-only DuckDB SQL query to inspect with EXPLAIN physical execution plan diagnostics.'),
});

const addColumnsParameters = z.object({
  tableName: z.string().min(1).describe('Exact name of the table to modify.'),
  columns: z
    .array(
      z.object({
        name: z
          .string()
          .min(1)
          .describe('New column name (letters, digits, underscore only), e.g. kategori_satisfaction_score.'),
        sqlExpression: z
          .string()
          .min(1)
          .describe('DuckDB scalar SQL expression computed per row, e.g. CASE WHEN "satisfaction_score" >= 7 THEN \'Tinggi\' ELSE \'Rendah\' END. No semicolons, no subquery DDL.'),
      })
    )
    .min(1)
    .max(10),
});

export function createAgentTools(options: CreateAgentToolsOptions): ToolSet {
  const { session, ablationConfig, traceBuffer, onToolStart, onTrace } = options;

  return {
    add_columns: tool({
      description:
        'PERMANENTLY add (or overwrite) derived columns in a user table, e.g. categorization with CASE WHEN. Use this whenever the user asks to add/create/insert a column into their table. The original table is backed up automatically so the user can undo. Never claim a column was added unless this tool returned ok=true.',
      inputSchema: addColumnsParameters,
      execute: async (args) => {
        try {
          return await addDerivedColumns(session, args.tableName, args.columns);
        } catch (err: unknown) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          };
        }
      },
    }),

    inspect_schema: tool({
      description:
        'Inspect the schema of loaded DuckDB tables. Returns column names, data types, sample rows, and per-column statistical micro-sketches (null count, distinct count, mean, median, stdDev, q25, q75, min/max, and top category shares). Call this before writing SQL.',
      inputSchema: inspectSchemaParameters,
      execute: async (args): Promise<AgentToolResult> => {
        return executeTool({
          session,
          toolName: 'inspect_schema',
          args,
          ablationConfig,
          traceBuffer,
          onToolStart,
          onTrace,
        });
      },
    }),

    run_sql: tool({
      description:
        'Execute a read-only DuckDB SQL query against the in-memory tables and return up to 200 rows as JSON along with a total row-count summary.',
      inputSchema: runSqlParameters,
      execute: async (args): Promise<AgentToolResult> => {
        return executeTool({
          session,
          toolName: 'run_sql',
          args,
          ablationConfig,
          traceBuffer,
          onToolStart,
          onTrace,
        });
      },
    }),

    audit_data_quality: tool({
      description:
        'Run a comprehensive Data Quality & Hygiene Audit on a table. Computes exact duplicate row counts, per-column missing value (NULL) percentages, constant/zero-variance columns, Tukey 1.5*IQR outlier fences (q25, median, q75, IQR, lower/upper fences, exact outlier row counts & percentages), and an overall Data Hygiene Score (0-100%).',
      inputSchema: auditDataQualityParameters,
      execute: async (args): Promise<AgentToolResult> => {
        return executeTool({
          session,
          toolName: 'audit_data_quality',
          args,
          ablationConfig,
          traceBuffer,
          onToolStart,
          onTrace,
        });
      },
    }),

    analyze_correlations: tool({
      description:
        'Run Statistical Feature Driver & Pearson Correlation Discovery (CORR(y, x)) across numeric features or against a target outcome column (automatically encodes binary categorical targets such as satisfaction/churn to 1.0/0.0). Returns ranked correlation coefficients (r), |r| strength, direction, and sample size.',
      inputSchema: analyzeCorrelationsParameters,
      execute: async (args): Promise<AgentToolResult> => {
        return executeTool({
          session,
          toolName: 'analyze_correlations',
          args,
          ablationConfig,
          traceBuffer,
          onToolStart,
          onTrace,
        });
      },
    }),

    test_hypothesis: tool({
      description:
        'Run deterministic Welch\'s Two-Sample t-Test, Welch-Satterthwaite degrees of freedom (df), two-tailed p-value, 95% Confidence Interval (CI95%), and Cohen\'s d Standardized Effect Size comparing numeric features across two groups of a categorical/target column.',
      inputSchema: testHypothesisParameters,
      execute: async (args): Promise<AgentToolResult> => {
        return executeTool({
          session,
          toolName: 'test_hypothesis',
          args,
          ablationConfig,
          traceBuffer,
          onToolStart,
          onTrace,
        });
      },
    }),

    explain_query_plan: tool({
      description:
        'Run DuckDB EXPLAIN query execution plan diagnostics on a SQL query. Returns the physical execution operator tree (SEQ_SCAN, HASH_GROUP_BY, PROJECTION, FILTER, etc.), scanned tables, and plan compilation latency.',
      inputSchema: explainQueryPlanParameters,
      execute: async (args): Promise<AgentToolResult> => {
        return executeTool({
          session,
          toolName: 'explain_query_plan',
          args,
          ablationConfig,
          traceBuffer,
          onToolStart,
          onTrace,
        });
      },
    }),
  };
}
