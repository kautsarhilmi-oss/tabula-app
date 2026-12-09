import type * as duckdb from '@duckdb/duckdb-wasm';

export type ScalarValue = string | number | boolean | null;

export type RowObject = Record<string, ScalarValue>;

export interface CategoryDistributionItem {
  value: ScalarValue;
  count: number;
  percentage: number;
}

export interface ColumnProfile {
  name: string;
  type: string;
  nullCount: number;
  distinctCount: number;
  mean: number | null;
  median: number | null;
  stdDev: number | null;
  q25: ScalarValue;
  q75: ScalarValue;
  min: ScalarValue;
  max: ScalarValue;
  skewness?: number | null;
  iqr?: number | null;
  shannonEntropy?: number | null;
  distributionShape?: 'symmetric' | 'moderately_skewed' | 'highly_skewed' | null;
  isPiiProtected?: boolean;
  sample: ScalarValue[];
  topCategories?: CategoryDistributionItem[];
}

export interface TableSchema {
  tableName: string;
  rowCount: number;
  columnCount: number;
  duplicateRowCount?: number;
  columns: ColumnProfile[];
  sampleRows: RowObject[];
}

export interface SqlQueryResult {
  sql: string;
  rows: RowObject[];
  rowCount: number;
  returnedRows: number;
  truncated: boolean;
}

export interface ColumnQualityAudit {
  columnName: string;
  dataType: string;
  nullCount: number;
  nullPercentage: number;
  distinctCount: number;
  isConstant: boolean;
  q25: number | null;
  median: number | null;
  q75: number | null;
  iqr: number | null;
  lowerFence: number | null;
  upperFence: number | null;
  outlierCount: number;
  outlierPercentage: number;
}

export interface DataQualityAuditReport {
  tableName: string;
  totalRows: number;
  totalColumns: number;
  duplicateRowCount: number;
  duplicateRowPercentage: number;
  completeColumnCount: number;
  columnsWithNullsCount: number;
  constantColumnCount: number;
  columnsWithOutliersCount: number;
  hygieneScorePercent: number;
  columns: ColumnQualityAudit[];
}

export interface CorrelationPairItem {
  featureA: string;
  featureB: string;
  pearsonR: number;
  absR: number;
  direction: 'positive' | 'negative' | 'neutral';
  strength: 'strong' | 'moderate' | 'weak' | 'negligible';
  sampleSize: number;
  spearmanRhoApprox?: number;
  confoundingNote?: string | null;
  simpsonsParadoxDetected?: boolean;
}

export interface CorrelationAnalysisReport {
  tableName: string;
  targetColumn: string | null;
  targetEncodingNote: string | null;
  correlations: CorrelationPairItem[];
}

export interface HypothesisTestFeatureItem {
  featureName: string;
  groupAName: string;
  groupBName: string;
  nA: number;
  nB: number;
  meanA: number;
  meanB: number;
  stdA: number;
  stdB: number;
  meanDiff: number;
  medianA?: number;
  medianB?: number;
  medianDiff?: number;
  ci95Lower: number;
  ci95Upper: number;
  welchT: number;
  degreesOfFreedom: number;
  pValue: number;
  pValueAdjusted?: number;
  isSignificant: boolean;
  cohensD: number;
  absCohensD: number;
  effectSizeLabel: 'large' | 'medium' | 'small' | 'negligible';
  recommendedTest?: 'Welch-t (Parametric)' | 'Welch-t + Quantile Shift (Skew-Robust)';
}

export interface HypothesisTestReport {
  tableName: string;
  groupColumn: string;
  groupAValue: string;
  groupBValue: string;
  results: HypothesisTestFeatureItem[];
}

export interface QueryPlanDiagnostics {
  sql: string;
  planText: string;
  detectedOperators: string[];
  estimatedScanTables: string[];
  explainLatencyMs: number;
}

export type ToolName =
  | 'inspect_schema'
  | 'run_sql'
  | 'audit_data_quality'
  | 'analyze_correlations'
  | 'test_hypothesis'
  | 'explain_query_plan';

export interface InspectSchemaArgs {
  tableName?: string;
}

export interface RunSqlArgs {
  sql: string;
}

export interface AuditDataQualityArgs {
  tableName?: string;
}

export interface AnalyzeCorrelationsArgs {
  tableName?: string;
  targetColumn?: string;
  topK?: number;
}

export interface TestHypothesisArgs {
  tableName?: string;
  groupColumn?: string;
  featureColumn?: string;
}

export interface ExplainQueryPlanArgs {
  sql: string;
}

export type ToolCallArgs =
  | InspectSchemaArgs
  | RunSqlArgs
  | AuditDataQualityArgs
  | AnalyzeCorrelationsArgs
  | TestHypothesisArgs
  | ExplainQueryPlanArgs
  | Record<string, ScalarValue | undefined>;

export interface InspectSchemaToolResult {
  kind: 'inspect_schema';
  tables: TableSchema[];
  summary: string;
}

export interface RunSqlToolResult {
  kind: 'run_sql';
  result: SqlQueryResult;
  summary: string;
}

export interface AuditDataQualityToolResult {
  kind: 'audit_data_quality';
  report: DataQualityAuditReport;
  summary: string;
}

export interface AnalyzeCorrelationsToolResult {
  kind: 'analyze_correlations';
  report: CorrelationAnalysisReport;
  summary: string;
}

export interface TestHypothesisToolResult {
  kind: 'test_hypothesis';
  report: HypothesisTestReport;
  summary: string;
}

export interface ExplainQueryPlanToolResult {
  kind: 'explain_query_plan';
  diagnostics: QueryPlanDiagnostics;
  summary: string;
}

export interface ErrorToolResult {
  kind: 'error';
  error: string;
  summary: string;
}

export type AgentToolResult =
  | InspectSchemaToolResult
  | RunSqlToolResult
  | AuditDataQualityToolResult
  | AnalyzeCorrelationsToolResult
  | TestHypothesisToolResult
  | ExplainQueryPlanToolResult
  | ErrorToolResult;

export interface ToolCallTrace {
  id: string;
  timestamp: string;
  toolName: ToolName;
  args: ToolCallArgs;
  resultSummary: string;
  durationMs: number;
  isError: boolean;
  rawResult: AgentToolResult;
}

export type ChatRole = 'user' | 'assistant';

export interface AblationConfig {
  statisticalSketching: boolean;
  selfHealingSQL: boolean;
  closedLoopFaithfulness: boolean;
}

export interface TurnTelemetry {
  modelId: string;
  totalLatencyMs: number;
  duckdbLatencyMs: number;
  llmLatencyMs: number;
  rawDatasetBytes: number;
  llmPayloadBytes: number;
  privacyReductionPercent: number;
  sqlQueryCount: number;
  sqlErrorCount: number;
  selfHealedCount: number;
  ablationConfig?: AblationConfig;
  faithfulnessAutoCorrected?: boolean;
  preCorrectionFaithfulnessPercent?: number;
  provenanceHash?: string;
}

export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  createdAt: string;
  modelId?: string;
  isStreaming?: boolean;
  activeToolStatus?: string;
  traces?: ToolCallTrace[];
  telemetry?: TurnTelemetry;
  error?: string;
}

export interface DuckDBSession {
  db: duckdb.AsyncDuckDB;
  conn: duckdb.AsyncDuckDBConnection;
  worker: Worker;
}

export interface TableSummaryInfo {
  tableName: string;
  rowCount: number;
}

export interface UploadMetadata {
  fileName: string;
  fileSize: number;
  sha256: string;
  uploadedAt: string;
  tables: TableSummaryInfo[];
  sources?: Array<{ name: string; url: string; fetchedAt: string; sha256: string }>;
}

export interface SessionSnapshot {
  version: 1;
  savedAt: string;
  messages: ChatMessage[];
  notes: string;
  uploadMetadata: UploadMetadata | null;
}

export interface MermaidBlockMatch {
  index: number;
  code: string;
  rawBlock: string;
}

export interface TableBlockMatch {
  index: number;
  rows: RowObject[];
  rawBlock: string;
  parseError?: string;
}

export type MessageSegment =
  | { type: 'markdown'; content: string }
  | { type: 'mermaid'; code: string }
  | { type: 'table'; rows: RowObject[]; parseError?: string };

export interface VerifiedClaimItem {
  rawToken: string;
  numericValue: number;
  verified: boolean;
  sourceLabel?: string;
}

export interface FaithfulnessReport {
  scorePercent: number;
  verifiedCount: number;
  totalClaims: number;
  claims: VerifiedClaimItem[];
  algebraicVerifiedCount?: number;
  semanticContradictions?: string[];
}

export type AgentStreamEvent =
  | { type: 'tool-start'; toolName: ToolName; args: ToolCallArgs }
  | { type: 'tool-call'; trace: ToolCallTrace }
  | { type: 'text-delta'; textDelta: string }
  | { type: 'faithfulness-repair'; preScorePercent: number; unverifiedCount: number }
  | { type: 'text-replace'; fullText: string; preScorePercent: number }
  | {
      type: 'finish';
      fullText: string;
      faithfulnessAutoCorrected?: boolean;
      preCorrectionFaithfulnessPercent?: number;
    }
  | { type: 'error'; error: string };
