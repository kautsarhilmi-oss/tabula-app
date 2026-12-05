import { quoteIdent } from '../duckdb/ingestCSV';
import type {
  DuckDBSession,
  HypothesisTestFeatureItem,
  HypothesisTestReport,
} from '../types';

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

function normalTwoTailedPValue(absZ: number): number {
  if (!Number.isFinite(absZ) || absZ <= 0) return 1;
  if (absZ > 12) return 0;
  const x = absZ / Math.SQRT2;
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const p = 0.3275911;
  const t = 1.0 / (1.0 + p * x);
  const y =
    1.0 -
    (((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t) * Math.exp(-x * x);
  const pVal = Math.max(0, Math.min(1, 1.0 - y));
  return Number(pVal.toFixed(6));
}

function classifyEffectSize(absD: number): HypothesisTestFeatureItem['effectSizeLabel'] {
  if (absD >= 0.8) return 'large';
  if (absD >= 0.5) return 'medium';
  if (absD >= 0.2) return 'small';
  return 'negligible';
}

export async function runHypothesisTests(
  session: DuckDBSession,
  tableName: string,
  requestedGroupCol?: string,
  requestedFeatureCol?: string
): Promise<HypothesisTestReport> {
  const quotedTable = quoteIdent(tableName);

  const descRes = await session.conn.query(`DESCRIBE ${quotedTable};`);
  const descRows = descRes.toArray() as Array<{
    column_name?: string;
    column_type?: string;
  }>;

  const numericCols: string[] = [];
  const candidateGroupCols: string[] = [];

  for (const r of descRows) {
    const cName = r.column_name;
    const cType = r.column_type ?? 'UNKNOWN';
    if (!cName) continue;
    if (
      isNumericType(cType) &&
      cName.toLowerCase() !== 'id' &&
      !cName.toLowerCase().endsWith('_id')
    ) {
      numericCols.push(cName);
    } else if (!isNumericType(cType)) {
      candidateGroupCols.push(cName);
    }
  }

  const groupCol = requestedGroupCol
    ? descRows.find(
        (r) => r.column_name?.toLowerCase() === requestedGroupCol.toLowerCase()
      )?.column_name
    : candidateGroupCols.find((c) =>
        /satisfaction|target|churn|outcome|label|class|type|gender|status/i.test(c)
      ) ?? candidateGroupCols[0];

  if (!groupCol) {
    throw new Error(
      `No categorical/grouping column found in "${tableName}" for two-sample hypothesis testing.`
    );
  }

  const qGroup = quoteIdent(groupCol);
  const topGroupsSql = `
    SELECT ${qGroup}::VARCHAR AS grp, COUNT(*)::INTEGER AS cnt
    FROM ${quotedTable}
    WHERE ${qGroup} IS NOT NULL
    GROUP BY ${qGroup}
    ORDER BY cnt DESC
    LIMIT 2;
  `;
  const topGroupsRes = await session.conn.query(topGroupsSql);
  const topGroups = topGroupsRes.toArray() as Array<{
    grp?: string;
    cnt?: number | bigint;
  }>;

  if (topGroups.length < 2) {
    throw new Error(
      `Grouping column "${groupCol}" has fewer than 2 distinct non-null groups.`
    );
  }

  const groupAValue = String(topGroups[0]?.grp ?? 'Group A');
  const groupBValue = String(topGroups[1]?.grp ?? 'Group B');
  const safeA = groupAValue.replace(/'/g, "''");
  const safeB = groupBValue.replace(/'/g, "''");

  const featuresToTest = requestedFeatureCol
    ? numericCols.filter(
        (c) => c.toLowerCase() === requestedFeatureCol.toLowerCase()
      )
    : numericCols.slice(0, 18);

  const targetFeatures =
    featuresToTest.length > 0 ? featuresToTest : numericCols.slice(0, 18);

  // Single-Pass Vectorized Batch Query across all numeric features
  const selectExprs = targetFeatures.flatMap((feat, idx) => {
    const qFeat = quoteIdent(feat);
    return [
      `COUNT(*) FILTER (WHERE ${qGroup}::VARCHAR = '${safeA}' AND ${qFeat} IS NOT NULL)::INTEGER AS na_${idx}`,
      `AVG(${qFeat}::DOUBLE) FILTER (WHERE ${qGroup}::VARCHAR = '${safeA}') AS ma_${idx}`,
      `STDDEV_SAMP(${qFeat}::DOUBLE) FILTER (WHERE ${qGroup}::VARCHAR = '${safeA}') AS sa_${idx}`,
      `MEDIAN(${qFeat}::DOUBLE) FILTER (WHERE ${qGroup}::VARCHAR = '${safeA}') AS meda_${idx}`,
      `COUNT(*) FILTER (WHERE ${qGroup}::VARCHAR = '${safeB}' AND ${qFeat} IS NOT NULL)::INTEGER AS nb_${idx}`,
      `AVG(${qFeat}::DOUBLE) FILTER (WHERE ${qGroup}::VARCHAR = '${safeB}') AS mb_${idx}`,
      `STDDEV_SAMP(${qFeat}::DOUBLE) FILTER (WHERE ${qGroup}::VARCHAR = '${safeB}') AS sb_${idx}`,
      `MEDIAN(${qFeat}::DOUBLE) FILTER (WHERE ${qGroup}::VARCHAR = '${safeB}') AS medb_${idx}`,
      `SKEWNESS(${qFeat}::DOUBLE) AS skew_${idx}`,
    ];
  });

  let batchRow: Record<string, unknown> = {};
  if (selectExprs.length > 0) {
    const res = await session.conn.query(
      `SELECT ${selectExprs.join(', ')} FROM ${quotedTable};`
    );
    batchRow = (res.toArray()[0] as Record<string, unknown> | undefined) ?? {};
  }

  const results: HypothesisTestFeatureItem[] = [];

  targetFeatures.forEach((feat, idx) => {
    const nA = Number(batchRow[`na_${idx}`] ?? 0);
    const nB = Number(batchRow[`nb_${idx}`] ?? 0);
    const meanA = Number(batchRow[`ma_${idx}`] ?? 0);
    const meanB = Number(batchRow[`mb_${idx}`] ?? 0);
    const stdA = Number(batchRow[`sa_${idx}`] ?? 0);
    const stdB = Number(batchRow[`sb_${idx}`] ?? 0);
    const rawMedA = batchRow[`meda_${idx}`];
    const rawMedB = batchRow[`medb_${idx}`];
    const medianA = Number(
      Number(rawMedA !== null && rawMedA !== undefined ? rawMedA : meanA).toFixed(2)
    );
    const medianB = Number(
      Number(rawMedB !== null && rawMedB !== undefined ? rawMedB : meanB).toFixed(2)
    );
    const medianDiff = Number((medianA - medianB).toFixed(2));
    const rawSkew = Number(batchRow[`skew_${idx}`] ?? 0);
    const isSkewed = Number.isFinite(rawSkew) && Math.abs(rawSkew) > 1;

    if (nA < 2 || nB < 2 || (!stdA && !stdB)) {
      return;
    }

    const varA = stdA * stdA;
    const varB = stdB * stdB;
    const seSqA = varA / nA;
    const seSqB = varB / nB;
    const seDiff = Math.sqrt(seSqA + seSqB);
    if (seDiff <= 0 || !Number.isFinite(seDiff)) {
      return;
    }

    const meanDiff = meanA - meanB;
    const welchT = meanDiff / seDiff;

    const dfNum = Math.pow(seSqA + seSqB, 2);
    const dfDen =
      Math.pow(seSqA, 2) / Math.max(1, nA - 1) +
      Math.pow(seSqB, 2) / Math.max(1, nB - 1);
    const df = dfDen > 0 ? dfNum / dfDen : nA + nB - 2;

    const pooledVar =
      ((nA - 1) * varA + (nB - 1) * varB) / Math.max(1, nA + nB - 2);
    const pooledStd = Math.sqrt(Math.max(1e-12, pooledVar));
    const cohensD = meanDiff / pooledStd;
    const absCohensD = Math.abs(cohensD);

    const pValue = normalTwoTailedPValue(Math.abs(welchT));
    const ci95Lower = meanDiff - 1.96 * seDiff;
    const ci95Upper = meanDiff + 1.96 * seDiff;

    results.push({
      featureName: feat,
      groupAName: groupAValue,
      groupBName: groupBValue,
      nA,
      nB,
      meanA: Number(meanA.toFixed(2)),
      meanB: Number(meanB.toFixed(2)),
      stdA: Number(stdA.toFixed(2)),
      stdB: Number(stdB.toFixed(2)),
      meanDiff: Number(meanDiff.toFixed(2)),
      medianA,
      medianB,
      medianDiff,
      ci95Lower: Number(ci95Lower.toFixed(2)),
      ci95Upper: Number(ci95Upper.toFixed(2)),
      welchT: Number(welchT.toFixed(2)),
      degreesOfFreedom: Math.round(df),
      pValue,
      pValueAdjusted: pValue,
      isSignificant: pValue < 0.05,
      cohensD: Number(cohensD.toFixed(3)),
      absCohensD: Number(absCohensD.toFixed(3)),
      effectSizeLabel: classifyEffectSize(absCohensD),
      recommendedTest: isSkewed
        ? 'Welch-t + Quantile Shift (Skew-Robust)'
        : 'Welch-t (Parametric)',
    });
  });

  // Benjamini-Hochberg False Discovery Rate (FDR) Control across m simultaneous tests:
  // Order p_(1) <= p_(2) <= ... <= p_(m) and compute q_(k) = min_{j >= k} min(1, (m / j) * p_(j))
  const m = results.length;
  if (m > 0) {
    const sortedIndices = results
      .map((_, i) => i)
      .sort((iA, iB) => (results[iA]?.pValue ?? 1) - (results[iB]?.pValue ?? 1));

    let runningMinQ = 1.0;
    for (let rankIdx = m - 1; rankIdx >= 0; rankIdx -= 1) {
      const origIdx = sortedIndices[rankIdx];
      const item = origIdx !== undefined ? results[origIdx] : undefined;
      if (!item) continue;
      const rank = rankIdx + 1;
      const rawQ = Math.min(1.0, (m / rank) * item.pValue);
      runningMinQ = Math.min(runningMinQ, rawQ);
      const adjustedQ = Number(runningMinQ.toFixed(6));
      item.pValueAdjusted = adjustedQ;
      item.isSignificant = adjustedQ < 0.05;
    }
  }

  results.sort((a, b) => b.absCohensD - a.absCohensD);

  return {
    tableName,
    groupColumn: groupCol,
    groupAValue,
    groupBValue,
    results,
  };
}
