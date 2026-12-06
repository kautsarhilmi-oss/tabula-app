import { clearQualityAuditCache } from '../profiling/auditQuality';
import { clearProfileCache } from '../profiling/profileTable';
import type { DuckDBSession, TableSchema } from '../types';
import { quoteIdent } from './ingestCSV';

export interface CorrelationPair {
  colA: string;
  colB: string;
  r: number;
  strength: 'Sangat Kuat' | 'Kuat' | 'Sedang';
  direction: 'Searah (+)' | 'Berlawanan (-)';
}

export interface ColumnAnomalyInfo {
  colName: string;
  outlierCount: number;
  lowerBound: number;
  upperBound: number;
}

export interface AdvancedAnalyticsResult {
  correlations: CorrelationPair[];
  anomalies: ColumnAnomalyInfo[];
}

export interface JoinCandidate {
  leftTable: string;
  rightTable: string;
  joinCol: string;
}

export async function computeLocalCorrelationAndAnomalies(
  session: DuckDBSession,
  schema: TableSchema
): Promise<AdvancedAnalyticsResult> {
  const numericCols = schema.columns
    .filter(
      (c) =>
        c.mean !== null &&
        c.q25 !== null &&
        c.q75 !== null &&
        c.name.toLowerCase() !== 'id' &&
        !c.name.toLowerCase().endsWith('_id')
    )
    .slice(0, 6);

  const qTable = quoteIdent(schema.tableName);
  const correlations: CorrelationPair[] = [];
  const anomalies: ColumnAnomalyInfo[] = [];

  // 1. Pairwise Pearson Correlation in 1 vectorized query
  if (numericCols.length >= 2) {
    const corrExprs: string[] = [];
    const pairs: Array<{ a: string; b: string; alias: string }> = [];
    let idx = 0;
    for (let i = 0; i < numericCols.length; i += 1) {
      for (let j = i + 1; j < numericCols.length; j += 1) {
        const a = numericCols[i]!.name;
        const b = numericCols[j]!.name;
        const alias = `c_${idx++}`;
        pairs.push({ a, b, alias });
        corrExprs.push(`CORR(${quoteIdent(a)}, ${quoteIdent(b)})::DOUBLE AS ${alias}`);
      }
    }

    if (corrExprs.length > 0) {
      const res = await session.conn.query(`SELECT ${corrExprs.join(', ')} FROM ${qTable};`);
      const row = (res.toArray()[0] ?? {}) as Record<string, unknown>;
      for (const p of pairs) {
        const raw = Number(row[p.alias]);
        if (Number.isFinite(raw) && Math.abs(raw) >= 0.2) {
          const r = Number(raw.toFixed(3));
          const absR = Math.abs(r);
          correlations.push({
            colA: p.a,
            colB: p.b,
            r,
            strength: absR >= 0.7 ? 'Sangat Kuat' : absR >= 0.45 ? 'Kuat' : 'Sedang',
            direction: r >= 0 ? 'Searah (+)' : 'Berlawanan (-)',
          });
        }
      }
      correlations.sort((x, y) => Math.abs(y.r) - Math.abs(x.r));
    }
  }

  // 2. IQR Anomaly / Outlier detection in 1 vectorized query
  const outlierExprs: string[] = [];
  const boundsList: Array<{
    colName: string;
    lower: number;
    upper: number;
    alias: string;
  }> = [];

  numericCols.forEach((col, i) => {
    const q25 = Number(col.q25);
    const q75 = Number(col.q75);
    const iqr = Math.max(0, q75 - q25);
    if (iqr > 0) {
      const lower = Number((q25 - 1.5 * iqr).toFixed(2));
      const upper = Number((q75 + 1.5 * iqr).toFixed(2));
      const alias = `o_${i}`;
      const qCol = quoteIdent(col.name);
      boundsList.push({ colName: col.name, lower, upper, alias });
      outlierExprs.push(
        `COUNT(*) FILTER (WHERE ${qCol} < ${lower} OR ${qCol} > ${upper})::INTEGER AS ${alias}`
      );
    }
  });

  if (outlierExprs.length > 0) {
    const res = await session.conn.query(`SELECT ${outlierExprs.join(', ')} FROM ${qTable};`);
    const row = (res.toArray()[0] ?? {}) as Record<string, unknown>;
    for (const b of boundsList) {
      const cnt = Number(row[b.alias] ?? 0);
      if (cnt > 0) {
        anomalies.push({
          colName: b.colName,
          outlierCount: cnt,
          lowerBound: b.lower,
          upperBound: b.upper,
        });
      }
    }
    anomalies.sort((a, b) => b.outlierCount - a.outlierCount);
  }

  return {
    correlations: correlations.slice(0, 6),
    anomalies,
  };
}

export function findJoinCandidates(schemas: TableSchema[]): JoinCandidate[] {
  if (schemas.length < 2) {
    return [];
  }
  const left = schemas[0]!;
  const right = schemas[1]!;
  const rightColsMap = new Map<string, string>();
  for (const c of right.columns) {
    rightColsMap.set(c.name.toLowerCase(), c.name);
  }

  const candidates: JoinCandidate[] = [];
  for (const c of left.columns) {
    const match = rightColsMap.get(c.name.toLowerCase());
    if (match) {
      candidates.push({
        leftTable: left.tableName,
        rightTable: right.tableName,
        joinCol: c.name,
      });
    }
  }
  return candidates;
}

export async function executeAutoJoinTables(
  session: DuckDBSession,
  leftTable: string,
  rightTable: string,
  joinCol: string
): Promise<string> {
  const joinedName = `${leftTable}_gabung_${rightTable}`.slice(0, 48);
  const qJoined = quoteIdent(joinedName);
  const qLeft = quoteIdent(leftTable);
  const qRight = quoteIdent(rightTable);
  const qCol = quoteIdent(joinCol);

  await session.conn.query(`
    CREATE OR REPLACE TABLE ${qJoined} AS
    SELECT l.*, r.* EXCLUDE (${qCol})
    FROM ${qLeft} l
    INNER JOIN ${qRight} r
      ON CAST(l.${qCol} AS VARCHAR) = CAST(r.${qCol} AS VARCHAR);
  `);

  clearProfileCache();
  clearQualityAuditCache();
  return joinedName;
}
