import { explainSQL } from '../duckdb/explainSQL';
import { ingestCSV, quoteIdent } from '../duckdb/ingestCSV';
import { ingestExcel } from '../duckdb/ingestExcel';
import { ingestStructuredFile } from '../duckdb/ingestStructured';
import { getRememberedFilesInMemory } from '../duckdb/initDuckDB';
import { listTables } from '../duckdb/listTables';
import { runSQL } from '../duckdb/runSQL';
import { analyzeTableCorrelations } from '../profiling/analyzeCorrelations';
import { auditTableQuality } from '../profiling/auditQuality';
import { profileTable } from '../profiling/profileTable';
import { runHypothesisTests } from '../profiling/testHypothesis';
import type {
  AblationConfig,
  AgentToolResult,
  AnalyzeCorrelationsArgs,
  AuditDataQualityArgs,
  DuckDBSession,
  ExplainQueryPlanArgs,
  InspectSchemaArgs,
  RunSqlArgs,
  TableSchema,
  TestHypothesisArgs,
  ToolCallArgs,
  ToolCallTrace,
  ToolName,
} from '../types';
import type { TraceBuffer } from './trace';

export interface ExecuteToolOptions {
  session: DuckDBSession;
  toolName: ToolName;
  args: ToolCallArgs;
  ablationConfig?: AblationConfig;
  traceBuffer?: TraceBuffer;
  onToolStart?: (toolName: ToolName, args: ToolCallArgs) => void;
  onTrace?: (trace: ToolCallTrace) => void;
}

async function ensureTablesPresent(session: DuckDBSession): Promise<void> {
  const existing = await listTables(session);
  if (existing.length > 0) {
    return;
  }
  const remembered = getRememberedFilesInMemory();
  for (const file of remembered) {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.csv') || lower.endsWith('.tsv')) {
      await ingestCSV(session, file);
    } else if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
      await ingestExcel(session, file);
    } else if (
      lower.endsWith('.parquet') ||
      lower.endsWith('.json') ||
      lower.endsWith('.jsonl') ||
      lower.endsWith('.ndjson')
    ) {
      await ingestStructuredFile(session, file);
    }
  }
}

async function resolveTargetTableName(
  session: DuckDBSession,
  requestedName?: string
): Promise<string> {
  const allTables = await listTables(session);
  if (allTables.length === 0) {
    throw new Error(
      'No tables are currently loaded in DuckDB. Please attach your CSV or Excel file using the + button.'
    );
  }
  if (requestedName) {
    const match = allTables.find(
      (t) => t.tableName.toLowerCase() === requestedName.toLowerCase()
    );
    if (match) {
      return match.tableName;
    }
  }
  return allTables[0]?.tableName ?? '';
}

async function buildSelfHealingSchemaHint(session: DuckDBSession): Promise<string> {
  try {
    const tables = await listTables(session);
    if (tables.length === 0) return '';
    const hints: string[] = [];
    for (const t of tables) {
      const desc = await session.conn.query(`DESCRIBE ${quoteIdent(t.tableName)};`);
      const rows = desc.toArray() as Array<{ column_name?: string; column_type?: string }>;
      const cols = rows
        .map((r) => `"${r.column_name ?? ''}" (${r.column_type ?? ''})`)
        .join(', ');
      hints.push(`Table "${t.tableName}" columns: [${cols}]`);
    }
    return `\nSelf-Healing Hint — Rewrite the SQL using only these exact double-quoted column names:\n${hints.join('\n')}`;
  } catch {
    return '';
  }
}

function stripStatisticalSketchForAblation(schema: TableSchema): TableSchema {
  return {
    ...schema,
    sampleRows: [],
    columns: schema.columns.map((c) => ({
      name: c.name,
      type: c.type,
      nullCount: 0,
      distinctCount: 0,
      mean: null,
      median: null,
      stdDev: null,
      q25: null,
      q75: null,
      min: null,
      max: null,
      sample: [],
    })),
  };
}

export async function executeTool(options: ExecuteToolOptions): Promise<AgentToolResult> {
  const {
    session,
    toolName,
    args,
    ablationConfig,
    traceBuffer,
    onToolStart,
    onTrace,
  } = options;
  onToolStart?.(toolName, args);

  const startTime = performance.now();
  const id = `trace_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const timestamp = new Date().toISOString();

  const useStatisticalSketch = ablationConfig?.statisticalSketching ?? true;
  const useSelfHealing = ablationConfig?.selfHealingSQL ?? true;

  let result: AgentToolResult;
  let isError = false;

  try {
    await ensureTablesPresent(session);

    if (toolName === 'inspect_schema') {
      const schemaArgs = args as InspectSchemaArgs;
      const allTables = await listTables(session);

      if (allTables.length === 0) {
        throw new Error(
          'No tables are currently loaded in DuckDB. Please re-attach your CSV or Excel file using the + button.'
        );
      }

      let targetNames = schemaArgs.tableName
        ? allTables
            .filter((t) => t.tableName.toLowerCase() === schemaArgs.tableName?.toLowerCase())
            .map((t) => t.tableName)
        : allTables.map((t) => t.tableName);

      if (targetNames.length === 0) {
        targetNames = allTables.map((t) => t.tableName);
      }

      const schemas: TableSchema[] = [];
      for (const name of targetNames) {
        const profile = await profileTable(session, name);
        schemas.push(
          useStatisticalSketch ? profile : stripStatisticalSketchForAblation(profile)
        );
      }

      const modeNote = useStatisticalSketch
        ? 'with Statistical Micro-Sketch'
        : 'Ablation Baseline: bare schema only';
      const summary = `Inspected ${schemas
        .map(
          (s) =>
            `${s.tableName} (${s.columns.length} columns, ${s.rowCount.toLocaleString()} rows)`
        )
        .join(', ')} [${modeNote}]`;

      result = {
        kind: 'inspect_schema',
        tables: schemas,
        summary,
      };
    } else if (toolName === 'run_sql') {
      const sqlArgs = args as RunSqlArgs;
      const queryResult = await runSQL(session, sqlArgs.sql);
      const truncNote = queryResult.truncated
        ? ` (showing ${queryResult.returnedRows} of ${queryResult.rowCount} rows)`
        : '';
      const summary = `Returned ${queryResult.returnedRows} row(s)${truncNote}`;

      result = {
        kind: 'run_sql',
        result: queryResult,
        summary,
      };
    } else if (toolName === 'audit_data_quality') {
      const auditArgs = args as AuditDataQualityArgs;
      const targetTable = await resolveTargetTableName(session, auditArgs.tableName);
      const report = await auditTableQuality(session, targetTable);
      const summary = `Data Hygiene Score: ${report.hygieneScorePercent}% • ${report.duplicateRowCount.toLocaleString()} duplicate rows • ${report.columnsWithNullsCount} col(s) with NULLs • ${report.columnsWithOutliersCount} col(s) with IQR outliers`;

      result = {
        kind: 'audit_data_quality',
        report,
        summary,
      };
    } else if (toolName === 'analyze_correlations') {
      const corrArgs = args as AnalyzeCorrelationsArgs;
      const targetTable = await resolveTargetTableName(session, corrArgs.tableName);
      const report = await analyzeTableCorrelations(
        session,
        targetTable,
        corrArgs.targetColumn,
        corrArgs.topK ?? 20
      );
      const topDriver = report.correlations[0];
      const topNote = topDriver
        ? `Top driver: ${topDriver.featureB} (r = ${topDriver.pearsonR})`
        : 'No numeric pairs found';
      const summary = `Computed ${report.correlations.length} Pearson correlation(s) on "${targetTable}" • ${topNote}`;

      result = {
        kind: 'analyze_correlations',
        report,
        summary,
      };
    } else if (toolName === 'test_hypothesis') {
      const hypArgs = args as TestHypothesisArgs;
      const targetTable = await resolveTargetTableName(session, hypArgs.tableName);
      const report = await runHypothesisTests(
        session,
        targetTable,
        hypArgs.groupColumn,
        hypArgs.featureColumn
      );
      const sigCount = report.results.filter((r) => r.isSignificant).length;
      const topItem = report.results[0];
      const topNote = topItem
        ? `Top effect: ${topItem.featureName} (d = ${topItem.cohensD}, t = ${topItem.welchT}, p = ${topItem.pValue})`
        : 'No features tested';
      const summary = `Welch's t-Test on "${report.groupColumn}" (${report.groupAValue} vs ${report.groupBValue}) • ${sigCount}/${report.results.length} significant (p < 0.05) • ${topNote}`;

      result = {
        kind: 'test_hypothesis',
        report,
        summary,
      };
    } else if (toolName === 'explain_query_plan') {
      const explainArgs = args as ExplainQueryPlanArgs;
      const diagnostics = await explainSQL(session, explainArgs.sql);
      const opsText =
        diagnostics.detectedOperators.length > 0
          ? diagnostics.detectedOperators.join(' → ')
          : 'Physical Plan Analyzed';
      const summary = `Execution Plan (${opsText}) in ${diagnostics.explainLatencyMs}ms`;

      result = {
        kind: 'explain_query_plan',
        diagnostics,
        summary,
      };
    } else {
      throw new Error(`Unknown tool: ${String(toolName)}`);
    }
  } catch (err) {
    isError = true;
    const rawMsg = err instanceof Error ? err.message : String(err);
    const schemaHint =
      useSelfHealing && (toolName === 'run_sql' || toolName === 'explain_query_plan')
        ? await buildSelfHealingSchemaHint(session)
        : '';
    const enrichedError = `${rawMsg}${schemaHint}`;

    result = {
      kind: 'error',
      error: enrichedError,
      summary: useSelfHealing
        ? `SQL Error (Self-Healing triggered): ${rawMsg}`
        : `SQL Error (Self-Healing disabled): ${rawMsg}`,
    };
  }

  const durationMs = Math.round(performance.now() - startTime);
  const traceEntry: ToolCallTrace = {
    id,
    timestamp,
    toolName,
    args,
    resultSummary: result.summary,
    durationMs,
    isError,
    rawResult: result,
  };

  traceBuffer?.push(traceEntry);
  onTrace?.(traceEntry);

  return result;
}
