import type { DuckDBSession, TableSchema } from '../types';
import { quoteIdent, sanitizeIdentifier } from '../duckdb/ingestCSV';
import { clearProfileCache } from '../profiling/profileTable';
import { clearQualityAuditCache } from '../profiling/auditQuality';

export type PrepStepKind =
  | 'trim_whitespace'
  | 'deduplicate'
  | 'drop_nulls'
  | 'fill_null'
  | 'filter_rows'
  | 'text_case'
  | 'split_column'
  | 'derive_math';

export interface DataPrepStep {
  id: string;
  kind: PrepStepKind;
  column?: string;
  secondColumn?: string;
  fillStrategy?: 'MEDIAN' | 'MEAN' | 'ZERO' | 'CUSTOM';
  customValue?: string;
  filterOp?: 'equals' | 'not_equals' | 'contains' | 'gt' | 'lt';
  filterValue?: string;
  caseMode?: 'UPPER' | 'LOWER';
  delimiter?: string;
  mathOp?: '+' | '-' | '*' | '/';
  newColumnName?: string;
}

export interface DataPrepRecipePayload {
  format: 'tabula-prep-recipe';
  version: 1;
  name: string;
  createdAt: string;
  steps: DataPrepStep[];
}

export interface DataPrepExecutionReport {
  outputTableName: string;
  rowsBefore: number;
  rowsAfter: number;
  colsBefore: number;
  colsAfter: number;
  appliedStepCount: number;
}

function escapeSqlLiteral(val: string): string {
  return val.replace(/'/g, "''");
}

export function describePrepStep(step: DataPrepStep, lang: 'id' | 'en' = 'id'): string {
  switch (step.kind) {
    case 'trim_whitespace':
      return lang === 'en'
        ? `Trim extra spaces (${step.column || 'all text columns'})`
        : `Rapikan spasi berlebih (${step.column || 'semua kolom teks'})`;
    case 'deduplicate':
      return lang === 'en' ? 'Remove exact duplicate rows' : 'Hapus baris duplikat persis';
    case 'drop_nulls':
      return lang === 'en'
        ? `Drop rows with empty "${step.column}"`
        : `Hapus baris kosong pada "${step.column}"`;
    case 'fill_null':
      return lang === 'en'
        ? `Fill empty "${step.column}" using ${step.fillStrategy === 'CUSTOM' ? `"${step.customValue ?? ''}"` : step.fillStrategy}`
        : `Isi kosong "${step.column}" dengan ${step.fillStrategy === 'CUSTOM' ? `"${step.customValue ?? ''}"` : step.fillStrategy}`;
    case 'filter_rows':
      return lang === 'en'
        ? `Filter "${step.column}" ${step.filterOp} "${step.filterValue ?? ''}"`
        : `Saring "${step.column}" ${step.filterOp} "${step.filterValue ?? ''}"`;
    case 'text_case':
      return lang === 'en'
        ? `Convert "${step.column}" to ${step.caseMode}`
        : `Ubah huruf "${step.column}" jadi ${step.caseMode}`;
    case 'split_column':
      return lang === 'en'
        ? `Split "${step.column}" by "${step.delimiter || ' '}"`
        : `Pisah kolom "${step.column}" dengan pemisah "${step.delimiter || ' '}"`;
    case 'derive_math':
      return lang === 'en'
        ? `New column "${step.newColumnName}" = ${step.column} ${step.mathOp} ${step.secondColumn}`
        : `Kolom baru "${step.newColumnName}" = ${step.column} ${step.mathOp} ${step.secondColumn}`;
  }
}

export function buildPrepStepSql(
  tableName: string,
  step: DataPrepStep,
  columns: Array<{ name: string; type: string }>
): string {
  const qTable = quoteIdent(tableName);

  switch (step.kind) {
    case 'deduplicate':
      return `CREATE OR REPLACE TABLE ${qTable} AS SELECT DISTINCT * FROM ${qTable};`;

    case 'trim_whitespace': {
      const targetCols = step.column
        ? [step.column]
        : columns
            .filter((c) => /varchar|text|string|char/i.test(c.type))
            .map((c) => c.name);
      if (targetCols.length === 0) {
        return `SELECT 1;`;
      }
      const replacements = targetCols
        .map((c) => `TRIM(CAST(${quoteIdent(c)} AS VARCHAR)) AS ${quoteIdent(c)}`)
        .join(', ');
      return `CREATE OR REPLACE TABLE ${qTable} AS SELECT * REPLACE (${replacements}) FROM ${qTable};`;
    }

    case 'drop_nulls': {
      if (!step.column) return 'SELECT 1;';
      const qCol = quoteIdent(step.column);
      return `CREATE OR REPLACE TABLE ${qTable} AS SELECT * FROM ${qTable} WHERE ${qCol} IS NOT NULL AND TRIM(CAST(${qCol} AS VARCHAR)) <> '';`;
    }

    case 'fill_null': {
      if (!step.column) return 'SELECT 1;';
      const qCol = quoteIdent(step.column);
      const strategy = step.fillStrategy ?? 'MEDIAN';
      if (strategy === 'MEDIAN' || strategy === 'MEAN') {
        const fn = strategy === 'MEDIAN' ? 'MEDIAN' : 'AVG';
        return `CREATE OR REPLACE TABLE ${qTable} AS SELECT * REPLACE (COALESCE(TRY_CAST(${qCol} AS DOUBLE), (SELECT ${fn}(TRY_CAST(${qCol} AS DOUBLE)) FROM ${qTable})) AS ${qCol}) FROM ${qTable};`;
      }
      if (strategy === 'ZERO') {
        return `CREATE OR REPLACE TABLE ${qTable} AS SELECT * REPLACE (COALESCE(TRY_CAST(${qCol} AS DOUBLE), 0) AS ${qCol}) FROM ${qTable};`;
      }
      const val = escapeSqlLiteral(step.customValue ?? '');
      return `CREATE OR REPLACE TABLE ${qTable} AS SELECT * REPLACE (COALESCE(NULLIF(TRIM(CAST(${qCol} AS VARCHAR)), ''), '${val}') AS ${qCol}) FROM ${qTable};`;
    }

    case 'filter_rows': {
      if (!step.column) return 'SELECT 1;';
      const qCol = quoteIdent(step.column);
      const rawVal = step.filterValue ?? '';
      const escVal = escapeSqlLiteral(rawVal);
      const numVal = Number(rawVal);
      const op = step.filterOp ?? 'equals';
      if (op === 'equals') {
        return `CREATE OR REPLACE TABLE ${qTable} AS SELECT * FROM ${qTable} WHERE LOWER(TRIM(CAST(${qCol} AS VARCHAR))) = LOWER('${escVal}');`;
      }
      if (op === 'not_equals') {
        return `CREATE OR REPLACE TABLE ${qTable} AS SELECT * FROM ${qTable} WHERE LOWER(TRIM(CAST(${qCol} AS VARCHAR))) <> LOWER('${escVal}');`;
      }
      if (op === 'contains') {
        return `CREATE OR REPLACE TABLE ${qTable} AS SELECT * FROM ${qTable} WHERE LOWER(CAST(${qCol} AS VARCHAR)) LIKE LOWER('%${escVal}%');`;
      }
      if ((op === 'gt' || op === 'lt') && Number.isFinite(numVal)) {
        const sym = op === 'gt' ? '>' : '<';
        return `CREATE OR REPLACE TABLE ${qTable} AS SELECT * FROM ${qTable} WHERE TRY_CAST(${qCol} AS DOUBLE) ${sym} ${numVal};`;
      }
      return 'SELECT 1;';
    }

    case 'text_case': {
      if (!step.column) return 'SELECT 1;';
      const qCol = quoteIdent(step.column);
      const fn = step.caseMode === 'LOWER' ? 'LOWER' : 'UPPER';
      return `CREATE OR REPLACE TABLE ${qTable} AS SELECT * REPLACE (${fn}(CAST(${qCol} AS VARCHAR)) AS ${qCol}) FROM ${qTable};`;
    }

    case 'split_column': {
      if (!step.column) return 'SELECT 1;';
      const qCol = quoteIdent(step.column);
      const delim = escapeSqlLiteral(step.delimiter || ' ');
      const base = sanitizeIdentifier(step.column);
      const col1 = quoteIdent(`${base}_bagian1`);
      const col2 = quoteIdent(`${base}_bagian2`);
      return `CREATE OR REPLACE TABLE ${qTable} AS SELECT *, SPLIT_PART(CAST(${qCol} AS VARCHAR), '${delim}', 1) AS ${col1}, SPLIT_PART(CAST(${qCol} AS VARCHAR), '${delim}', 2) AS ${col2} FROM ${qTable};`;
    }

    case 'derive_math': {
      if (!step.column || !step.secondColumn || !step.newColumnName) return 'SELECT 1;';
      const qA = quoteIdent(step.column);
      const qB = quoteIdent(step.secondColumn);
      const qOut = quoteIdent(sanitizeIdentifier(step.newColumnName));
      const op = step.mathOp ?? '-';
      const expr =
        op === '/'
          ? `CASE WHEN TRY_CAST(${qB} AS DOUBLE) = 0 THEN NULL ELSE TRY_CAST(${qA} AS DOUBLE) / NULLIF(TRY_CAST(${qB} AS DOUBLE), 0) END`
          : `TRY_CAST(${qA} AS DOUBLE) ${op} TRY_CAST(${qB} AS DOUBLE)`;
      return `CREATE OR REPLACE TABLE ${qTable} AS SELECT *, ${expr} AS ${qOut} FROM ${qTable};`;
    }
  }
}

export function exportPrepRecipeJson(name: string, steps: DataPrepStep[]): string {
  const payload: DataPrepRecipePayload = {
    format: 'tabula-prep-recipe',
    version: 1,
    name: name.trim() || 'Resep Pembersihan Tabula',
    createdAt: new Date().toISOString(),
    steps,
  };
  return JSON.stringify(payload, null, 2);
}

export function parsePrepRecipeJson(jsonText: string): DataPrepRecipePayload | null {
  try {
    const parsed = JSON.parse(jsonText) as Partial<DataPrepRecipePayload> | null;
    if (
      !parsed ||
      parsed.format !== 'tabula-prep-recipe' ||
      parsed.version !== 1 ||
      !Array.isArray(parsed.steps)
    ) {
      return null;
    }
    return {
      format: 'tabula-prep-recipe',
      version: 1,
      name: typeof parsed.name === 'string' ? parsed.name : 'Resep Impor',
      createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : new Date().toISOString(),
      steps: parsed.steps.filter((s): s is DataPrepStep => Boolean(s && typeof s.kind === 'string')),
    };
  } catch {
    return null;
  }
}

export async function runDataPrepPipeline(params: {
  session: DuckDBSession;
  sourceSchema: TableSchema;
  steps: DataPrepStep[];
  outputTableName?: string;
}): Promise<DataPrepExecutionReport> {
  const { session, sourceSchema, steps } = params;
  const baseOut =
    params.outputTableName?.trim() || `${sourceSchema.tableName}_prep`;
  const outName = sanitizeIdentifier(baseOut).slice(0, 52);
  const qSrc = quoteIdent(sourceSchema.tableName);
  const qOut = quoteIdent(outName);

  // Clone source into non-destructive working copy
  await session.conn.query(`CREATE OR REPLACE TABLE ${qOut} AS SELECT * FROM ${qSrc};`);

  let currentColumns = sourceSchema.columns.map((c) => ({ name: c.name, type: c.type }));
  let appliedStepCount = 0;

  for (const step of steps) {
    const sql = buildPrepStepSql(outName, step, currentColumns);
    if (sql !== 'SELECT 1;') {
      await session.conn.query(sql);
      appliedStepCount += 1;
      // Refresh column metadata if step added new columns
      if (step.kind === 'split_column' || step.kind === 'derive_math') {
        const desc = await session.conn.query(`DESCRIBE ${qOut};`);
        const rows = desc.toArray() as Array<Record<string, unknown>>;
        currentColumns = rows.map((r) => ({
          name: String(r.column_name ?? ''),
          type: String(r.column_type ?? 'VARCHAR'),
        }));
      }
    }
  }

  const countArrow = await session.conn.query(`SELECT COUNT(*) AS cnt FROM ${qOut};`);
  const countRow = (countArrow.toArray() as Array<Record<string, unknown>>)[0];
  const rowsAfter = Number(countRow?.cnt ?? 0);

  clearProfileCache();
  clearQualityAuditCache();

  return {
    outputTableName: outName,
    rowsBefore: sourceSchema.rowCount,
    rowsAfter,
    colsBefore: sourceSchema.columnCount,
    colsAfter: currentColumns.length,
    appliedStepCount,
  };
}
