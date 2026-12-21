import { DEFAULT_SAMPLE_ROWS } from '../constants';
import { quoteIdent } from '../duckdb/ingestCSV';
import { formatTemporalScalar, normalizeScalarValue } from '../duckdb/runSQL';
import type {
  CategoryDistributionItem,
  ColumnProfile,
  DuckDBSession,
  ScalarValue,
  TableSchema,
} from '../types';
import { sampleRows } from './sampleRows';

const schemaProfileCache = new Map<string, TableSchema>();

export function clearProfileCache(): void {
  schemaProfileCache.clear();
}

export function getCachedTableSchema(tableName: string): TableSchema | undefined {
  for (const [key, schema] of schemaProfileCache.entries()) {
    if (key.startsWith(`${tableName.toLowerCase()}::`)) {
      return schema;
    }
  }
  return undefined;
}

function isNumericColumnType(dataType: string): boolean {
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

function isTemporalColumnType(dataType: string): boolean {
  const upper = dataType.toUpperCase();
  return (
    upper.includes('DATE') ||
    upper.includes('TIME') ||
    upper.includes('TIMESTAMP')
  );
}

function isPiiOrQuasiIdentifierColumn(
  colName: string,
  isNum: boolean,
  isTemp: boolean,
  distinctCount: number,
  rowCount: number
): boolean {
  if (
    /\b(nik|ktp|ssn|npwp|email|e_mail|phone|telepon|hp|handphone|mobile|telp|password|passwd|secret|token|address|alamat|nama_lengkap|full_name|first_name|last_name|credit_card|card_number|rekening|iban|passport)\b/i.test(
      colName
    )
  ) {
    return true;
  }
  if (!isNum && !isTemp && rowCount >= 20 && distinctCount / rowCount > 0.85) {
    return true;
  }
  return false;
}

function roundTo(val: unknown, decimals = 2): number | null {
  if (val === null || val === undefined) return null;
  const num = Number(val);
  if (!Number.isFinite(num)) return null;
  const factor = Math.pow(10, decimals);
  return Math.round(num * factor) / factor;
}

export async function profileTable(
  session: DuckDBSession,
  tableName: string
): Promise<TableSchema> {
  const quotedTable = quoteIdent(tableName);

  const countResult = await session.conn.query(
    `SELECT COUNT(*)::INTEGER AS cnt FROM ${quotedTable};`
  );
  const countRow = countResult.toArray()[0] as { cnt?: number | bigint } | undefined;
  const rowCount = Number(countRow?.cnt ?? 0);

  const cacheKey = `${tableName.toLowerCase()}::${rowCount}`;
  const cached = schemaProfileCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const descResult = await session.conn.query(`DESCRIBE ${quotedTable};`);
  const descRows = descResult.toArray() as Array<{
    column_name?: string;
    column_type?: string;
  }>;

  const validCols = descRows
    .filter((c): c is { column_name: string; column_type?: string } =>
      Boolean(c.column_name)
    )
    .map((c, idx) => ({
      idx,
      name: c.column_name,
      type: c.column_type ?? 'UNKNOWN',
      isNum: isNumericColumnType(c.column_type ?? ''),
      isTemp: isTemporalColumnType(c.column_type ?? ''),
    }));

  // Single-Pass Vectorized Batch Aggregation across ALL columns in 1 query!
  const selectExpressions: string[] = [];
  for (const col of validCols) {
    const qCol = quoteIdent(col.name);
    const i = col.idx;
    selectExpressions.push(
      `COUNT(*) FILTER (WHERE ${qCol} IS NULL)::INTEGER AS null_${i}`,
      `COUNT(DISTINCT ${qCol})::INTEGER AS dist_${i}`
    );
    if (col.isNum) {
      selectExpressions.push(
        `AVG(${qCol}::DOUBLE) AS mean_${i}`,
        `MEDIAN(${qCol}::DOUBLE) AS med_${i}`,
        `STDDEV_SAMP(${qCol}::DOUBLE) AS std_${i}`,
        `QUANTILE_CONT(${qCol}::DOUBLE, 0.25) AS q25_${i}`,
        `QUANTILE_CONT(${qCol}::DOUBLE, 0.75) AS q75_${i}`,
        `SKEWNESS(${qCol}::DOUBLE) AS skew_${i}`,
        `MIN(${qCol}) AS min_${i}`,
        `MAX(${qCol}) AS max_${i}`
      );
    } else if (col.isTemp) {
      selectExpressions.push(
        `MIN(${qCol}) AS min_${i}`,
        `MAX(${qCol}) AS max_${i}`
      );
    }
  }

  let batchStatsRow: Record<string, unknown> = {};
  if (selectExpressions.length > 0 && rowCount > 0) {
    const batchSql = `SELECT ${selectExpressions.join(', ')} FROM ${quotedTable};`;
    const batchRes = await session.conn.query(batchSql);
    batchStatsRow = (batchRes.toArray()[0] as Record<string, unknown> | undefined) ?? {};
  }

  // Fetch sample preview rows once and reuse for per-column sample values
  const previewRows = await sampleRows(session, tableName, DEFAULT_SAMPLE_ROWS);

  // Batch low-cardinality categorical distributions into a single UNION ALL query
  const lowCardCols = validCols.filter((col) => {
    const dist = Number(batchStatsRow[`dist_${col.idx}`] ?? 0);
    return !col.isNum && !col.isTemp && dist > 0 && dist <= 12 && rowCount > 0;
  });

  const categoryMap = new Map<number, CategoryDistributionItem[]>();
  if (lowCardCols.length > 0) {
    const unionParts = lowCardCols.map((col) => {
      const qCol = quoteIdent(col.name);
      return `
        SELECT
          ${col.idx}::INTEGER AS col_idx,
          ${qCol}::VARCHAR AS val,
          COUNT(*)::INTEGER AS cnt,
          ROUND(COUNT(*) * 100.0 / ${rowCount}, 2) AS pct
        FROM ${quotedTable}
        WHERE ${qCol} IS NOT NULL
        GROUP BY ${qCol}
      `;
    });

    const unionSql = `${unionParts.join(' UNION ALL ')} ORDER BY col_idx ASC, cnt DESC;`;
    const catRes = await session.conn.query(unionSql);
    const catRows = catRes.toArray() as Array<{
      col_idx?: number;
      val?: unknown;
      cnt?: number | bigint;
      pct?: number;
    }>;

    for (const r of catRows) {
      const cIdx = Number(r.col_idx ?? -1);
      const list = categoryMap.get(cIdx) ?? [];
      if (list.length < 12) {
        list.push({
          value: normalizeScalarValue(r.val),
          count: Number(r.cnt ?? 0),
          percentage: Number(r.pct ?? 0),
        });
        categoryMap.set(cIdx, list);
      }
    }
  }

  const columns: ColumnProfile[] = validCols.map((col) => {
    const i = col.idx;
    const nullCount = Number(batchStatsRow[`null_${i}`] ?? 0);
    const distinctCount = Number(batchStatsRow[`dist_${i}`] ?? 0);
    const topCategories = categoryMap.get(i);

    const sampleSet = new Set<ScalarValue>();
    for (const row of previewRows) {
      const v = row[col.name];
      if (v !== null && v !== undefined) {
        sampleSet.add(v);
      }
    }

    const meanVal = col.isNum ? roundTo(batchStatsRow[`mean_${i}`], 2) : null;
    const medianVal = col.isNum ? roundTo(batchStatsRow[`med_${i}`], 2) : null;
    const stdDevVal = col.isNum ? roundTo(batchStatsRow[`std_${i}`], 2) : null;
    const q25Val = col.isNum ? roundTo(batchStatsRow[`q25_${i}`], 2) : null;
    const q75Val = col.isNum ? roundTo(batchStatsRow[`q75_${i}`], 2) : null;
    const iqrVal =
      col.isNum && q25Val !== null && q75Val !== null
        ? roundTo(q75Val - q25Val, 2)
        : null;

    let skewnessVal: number | null = null;
    if (col.isNum) {
      const rawSkew = roundTo(batchStatsRow[`skew_${i}`], 3);
      if (rawSkew !== null) {
        skewnessVal = rawSkew;
      } else if (
        meanVal !== null &&
        medianVal !== null &&
        stdDevVal !== null &&
        stdDevVal > 0
      ) {
        skewnessVal = roundTo((3 * (meanVal - medianVal)) / stdDevVal, 3);
      } else {
        skewnessVal = 0;
      }
    }

    const distributionShape: ColumnProfile['distributionShape'] =
      skewnessVal !== null
        ? Math.abs(skewnessVal) > 1
          ? 'highly_skewed'
          : Math.abs(skewnessVal) > 0.5
            ? 'moderately_skewed'
            : 'symmetric'
        : null;

    let shannonEntropyVal: number | null = null;
    if (topCategories && topCategories.length > 0) {
      const totalCatCount = topCategories.reduce((acc, c) => acc + c.count, 0);
      if (totalCatCount > 0) {
        let rawH = 0;
        for (const cat of topCategories) {
          const p = cat.count / totalCatCount;
          if (p > 0) {
            rawH -= p * Math.log2(p);
          }
        }
        const maxH =
          topCategories.length > 1 ? Math.log2(topCategories.length) : 1;
        shannonEntropyVal = roundTo(
          Math.min(1, Math.max(0, rawH / maxH)),
          3
        );
      }
    }

    const isPiiProtected = isPiiOrQuasiIdentifierColumn(
      col.name,
      col.isNum,
      col.isTemp,
      distinctCount,
      rowCount
    );

    return {
      name: col.name,
      type: col.type,
      nullCount,
      distinctCount,
      mean: meanVal,
      median: medianVal,
      stdDev: stdDevVal,
      q25: q25Val,
      q75: q75Val,
      min: col.isNum
        ? roundTo(batchStatsRow[`min_${i}`], 4)
        : col.isTemp
          ? formatTemporalScalar(
              batchStatsRow[`min_${i}`] ?? null,
              col.type.toUpperCase().includes('TIMESTAMP') ? 'timestamp' : 'date'
            )
          : null,
      max: col.isNum
        ? roundTo(batchStatsRow[`max_${i}`], 4)
        : col.isTemp
          ? formatTemporalScalar(
              batchStatsRow[`max_${i}`] ?? null,
              col.type.toUpperCase().includes('TIMESTAMP') ? 'timestamp' : 'date'
            )
          : null,
      skewness: skewnessVal,
      iqr: iqrVal,
      shannonEntropy: shannonEntropyVal,
      distributionShape,
      isPiiProtected,
      sample: Array.from(sampleSet).slice(0, 5),
      ...(topCategories ? { topCategories } : {}),
    };
  });

  let duplicateRowCount = 0;
  if (rowCount > 0 && rowCount <= 250000) {
    try {
      const uniqRes = await session.conn.query(
        `SELECT COUNT(*)::INTEGER AS uniq_cnt FROM (SELECT DISTINCT * FROM ${quotedTable});`
      );
      const uniqRow = uniqRes.toArray()[0] as { uniq_cnt?: number | bigint } | undefined;
      const uniqCnt = Number(uniqRow?.uniq_cnt ?? rowCount);
      duplicateRowCount = Math.max(0, rowCount - uniqCnt);
    } catch {
      duplicateRowCount = 0;
    }
  }

  const schema: TableSchema = {
    tableName,
    rowCount,
    columnCount: columns.length,
    duplicateRowCount,
    columns,
    sampleRows: previewRows,
  };

  schemaProfileCache.set(cacheKey, schema);
  return schema;
}
