import { quoteIdent } from '../duckdb/ingestCSV';
import type {
  ColumnQualityAudit,
  DataQualityAuditReport,
  DuckDBSession,
} from '../types';

const qualityAuditCache = new Map<string, DataQualityAuditReport>();

export function clearQualityAuditCache(): void {
  qualityAuditCache.clear();
}

function isNumericType(dataType: string): boolean {
  const upper = dataType.toUpperCase();
  return (
    upper.includes('INT') ||
    upper.includes('DOUBLE') ||
    upper.includes('FLOAT') ||
    upper.includes('DECIMAL') ||
    upper.includes('NUMERIC') ||
    upper.includes('REAL') ||
    upper.includes('HUGEINT')
  );
}

function roundNum(val: unknown, decimals = 2): number | null {
  if (val === null || val === undefined) return null;
  const num = Number(val);
  if (!Number.isFinite(num)) return null;
  const factor = Math.pow(10, decimals);
  return Math.round(num * factor) / factor;
}

export async function auditTableQuality(
  session: DuckDBSession,
  tableName: string
): Promise<DataQualityAuditReport> {
  const quotedTable = quoteIdent(tableName);

  // 1. Total rows & exact duplicate row count
  const rowStatsSql = `
    SELECT
      (SELECT COUNT(*)::INTEGER FROM ${quotedTable}) AS total_rows,
      (SELECT COUNT(*)::INTEGER FROM (SELECT DISTINCT * FROM ${quotedTable})) AS distinct_rows;
  `;
  const rowStatsRes = await session.conn.query(rowStatsSql);
  const rowStats = rowStatsRes.toArray()[0] as
    | { total_rows?: number | bigint; distinct_rows?: number | bigint }
    | undefined;

  const totalRows = Number(rowStats?.total_rows ?? 0);
  const distinctRows = Number(rowStats?.distinct_rows ?? totalRows);
  const cacheKey = `${tableName.toLowerCase()}::${totalRows}::${distinctRows}`;
  const cached = qualityAuditCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const duplicateRowCount = Math.max(0, totalRows - distinctRows);
  const duplicateRowPercentage =
    totalRows > 0 ? Number(((duplicateRowCount / totalRows) * 100).toFixed(2)) : 0;

  // 2. Describe columns
  const descRes = await session.conn.query(`DESCRIBE ${quotedTable};`);
  const descRows = descRes.toArray() as Array<{
    column_name?: string;
    column_type?: string;
  }>;

  const cols = descRows
    .filter((c): c is { column_name: string; column_type?: string } =>
      Boolean(c.column_name)
    )
    .map((c, idx) => ({
      idx,
      name: c.column_name,
      type: c.column_type ?? 'UNKNOWN',
      isNum: isNumericType(c.column_type ?? ''),
    }));

  // Pass 1: Single vectorized query for all columns' null counts, distinct counts & quartiles
  const statsExprs: string[] = [];
  for (const col of cols) {
    const qCol = quoteIdent(col.name);
    const i = col.idx;
    statsExprs.push(
      `COUNT(*) FILTER (WHERE ${qCol} IS NULL)::INTEGER AS null_${i}`,
      `COUNT(DISTINCT ${qCol})::INTEGER AS dist_${i}`
    );
    if (col.isNum) {
      statsExprs.push(
        `QUANTILE_CONT(${qCol}::DOUBLE, 0.25) AS q25_${i}`,
        `MEDIAN(${qCol}::DOUBLE) AS med_${i}`,
        `QUANTILE_CONT(${qCol}::DOUBLE, 0.75) AS q75_${i}`
      );
    }
  }

  let statsRow: Record<string, unknown> = {};
  if (statsExprs.length > 0 && totalRows > 0) {
    const statsRes = await session.conn.query(
      `SELECT ${statsExprs.join(', ')} FROM ${quotedTable};`
    );
    statsRow = (statsRes.toArray()[0] as Record<string, unknown> | undefined) ?? {};
  }

  // Compute fences in JS and build a single vectorized Pass 2 query for all outlier counts
  const fencesMap = new Map<
    number,
    {
      q25: number;
      med: number;
      q75: number;
      iqr: number;
      lowerFence: number;
      upperFence: number;
    }
  >();
  const outlierExprs: string[] = [];

  for (const col of cols) {
    if (!col.isNum || totalRows === 0) continue;
    const i = col.idx;
    const q25 = roundNum(statsRow[`q25_${i}`], 2);
    const med = roundNum(statsRow[`med_${i}`], 2);
    const q75 = roundNum(statsRow[`q75_${i}`], 2);
    if (q25 === null || q75 === null || med === null) continue;

    const iqr = Number((q75 - q25).toFixed(2));
    const lowerFence = Number((q25 - 1.5 * iqr).toFixed(2));
    const upperFence = Number((q75 + 1.5 * iqr).toFixed(2));
    fencesMap.set(i, { q25, med, q75, iqr, lowerFence, upperFence });

    const qCol = quoteIdent(col.name);
    outlierExprs.push(
      `COUNT(*) FILTER (WHERE ${qCol} IS NOT NULL AND (${qCol}::DOUBLE < ${lowerFence} OR ${qCol}::DOUBLE > ${upperFence}))::INTEGER AS out_${i}`
    );
  }

  let outlierRow: Record<string, unknown> = {};
  if (outlierExprs.length > 0 && totalRows > 0) {
    const outRes = await session.conn.query(
      `SELECT ${outlierExprs.join(', ')} FROM ${quotedTable};`
    );
    outlierRow = (outRes.toArray()[0] as Record<string, unknown> | undefined) ?? {};
  }

  const columnAudits: ColumnQualityAudit[] = cols.map((col) => {
    const i = col.idx;
    const nullCount = Number(statsRow[`null_${i}`] ?? 0);
    const distinctCount = Number(statsRow[`dist_${i}`] ?? 0);
    const nullPercentage =
      totalRows > 0 ? Number(((nullCount / totalRows) * 100).toFixed(2)) : 0;
    const fence = fencesMap.get(i);
    const outlierCount = fence ? Number(outlierRow[`out_${i}`] ?? 0) : 0;
    const outlierPercentage =
      totalRows > 0 && fence
        ? Number(((outlierCount / totalRows) * 100).toFixed(2))
        : 0;

    return {
      columnName: col.name,
      dataType: col.type,
      nullCount,
      nullPercentage,
      distinctCount,
      isConstant: distinctCount <= 1 && totalRows > 1,
      q25: fence?.q25 ?? null,
      median: fence?.med ?? null,
      q75: fence?.q75 ?? null,
      iqr: fence?.iqr ?? null,
      lowerFence: fence?.lowerFence ?? null,
      upperFence: fence?.upperFence ?? null,
      outlierCount,
      outlierPercentage,
    };
  });

  const totalColumns = columnAudits.length;
  const completeColumnCount = columnAudits.filter((c) => c.nullCount === 0).length;
  const columnsWithNullsCount = totalColumns - completeColumnCount;
  const constantColumnCount = columnAudits.filter((c) => c.isConstant).length;
  const columnsWithOutliersCount = columnAudits.filter((c) => c.outlierCount > 0).length;

  const avgNullPct =
    totalColumns > 0
      ? columnAudits.reduce((acc, c) => acc + c.nullPercentage, 0) / totalColumns
      : 0;
  const completenessScore = Math.max(0, 100 - avgNullPct);
  const uniquenessScore = Math.max(0, 100 - duplicateRowPercentage);
  const nonConstantScore =
    totalColumns > 0
      ? ((totalColumns - constantColumnCount) / totalColumns) * 100
      : 100;

  const hygieneScorePercent = Number(
    (0.5 * completenessScore + 0.3 * uniquenessScore + 0.2 * nonConstantScore).toFixed(2)
  );

  const report: DataQualityAuditReport = {
    tableName,
    totalRows,
    totalColumns,
    duplicateRowCount,
    duplicateRowPercentage,
    completeColumnCount,
    columnsWithNullsCount,
    constantColumnCount,
    columnsWithOutliersCount,
    hygieneScorePercent,
    columns: columnAudits,
  };

  qualityAuditCache.set(cacheKey, report);
  return report;
}
