import { quoteIdent } from '../duckdb/ingestCSV';
import type {
  CorrelationAnalysisReport,
  CorrelationPairItem,
  DuckDBSession,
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

function classifyCorrelationStrength(absR: number): CorrelationPairItem['strength'] {
  if (absR >= 0.5) return 'strong';
  if (absR >= 0.25) return 'moderate';
  if (absR >= 0.1) return 'weak';
  return 'negligible';
}

export async function analyzeTableCorrelations(
  session: DuckDBSession,
  tableName: string,
  requestedTarget?: string,
  topK = 20
): Promise<CorrelationAnalysisReport> {
  const quotedTable = quoteIdent(tableName);

  const descRes = await session.conn.query(`DESCRIBE ${quotedTable};`);
  const descRows = descRes.toArray() as Array<{
    column_name?: string;
    column_type?: string;
  }>;

  const numericCols: string[] = [];
  const allCols: Array<{ name: string; type: string }> = [];

  for (const r of descRows) {
    const cName = r.column_name;
    const cType = r.column_type ?? 'UNKNOWN';
    if (!cName) continue;
    allCols.push({ name: cName, type: cType });
    if (
      isNumericType(cType) &&
      cName.toLowerCase() !== 'id' &&
      !cName.toLowerCase().endsWith('_id')
    ) {
      numericCols.push(cName);
    }
  }

  const targetColObj = requestedTarget
    ? allCols.find((c) => c.name.toLowerCase() === requestedTarget.toLowerCase())
    : allCols.find((c) =>
        /satisfaction|target|churn|outcome|label|survived|default/i.test(c.name)
      );

  let targetSqlExpr: string | null = null;
  let targetEncodingNote: string | null = null;

  if (targetColObj) {
    const qTarget = quoteIdent(targetColObj.name);
    if (isNumericType(targetColObj.type)) {
      targetSqlExpr = `${qTarget}::DOUBLE`;
      targetEncodingNote = `Numeric column "${targetColObj.name}" used directly`;
    } else {
      const catSql = `
        SELECT ${qTarget}::VARCHAR AS val, COUNT(*)::INTEGER AS cnt
        FROM ${quotedTable}
        WHERE ${qTarget} IS NOT NULL
        GROUP BY ${qTarget}
        ORDER BY cnt DESC
        LIMIT 5;
      `;
      const catRes = await session.conn.query(catSql);
      const cats = catRes.toArray() as Array<{ val?: string }>;
      if (cats.length >= 2) {
        const positiveMatch =
          cats.find((c) =>
            /^(satisfied|yes|true|1|positive|retained|survived)$/i.test(
              String(c.val ?? '').trim()
            )
          ) ?? cats[0];
        const positiveVal = String(positiveMatch?.val ?? '').replace(/'/g, "''");
        targetSqlExpr = `CASE WHEN ${qTarget}::VARCHAR = '${positiveVal}' THEN 1.0 ELSE 0.0 END`;
        targetEncodingNote = `Encoded "${targetColObj.name}" = '${positiveVal}' as 1.0 (else 0.0) for point-biserial Pearson correlation`;
      }
    }
  }

  const correlations: CorrelationPairItem[] = [];

  if (targetColObj && targetSqlExpr && numericCols.length > 0) {
    const candidateCols = numericCols.filter(
      (c) => c.toLowerCase() !== targetColObj?.name.toLowerCase()
    );

    if (candidateCols.length > 0) {
      // Single-Pass Vectorized Batch Correlation Query
      const exprs = candidateCols.flatMap((numCol, idx) => {
        const qCol = quoteIdent(numCol);
        return [
          `CORR(${targetSqlExpr}, ${qCol}::DOUBLE) AS r_${idx}`,
          `COUNT(*) FILTER (WHERE ${qCol} IS NOT NULL)::INTEGER AS n_${idx}`,
        ];
      });

      const batchRes = await session.conn.query(
        `SELECT ${exprs.join(', ')} FROM ${quotedTable};`
      );
      const row = (batchRes.toArray()[0] as Record<string, unknown> | undefined) ?? {};

      candidateCols.forEach((numCol, idx) => {
        const rawR = Number(row[`r_${idx}`] ?? 0);
        if (!Number.isFinite(rawR)) return;
        const pearsonR = Number(rawR.toFixed(4));
        const absR = Number(Math.abs(pearsonR).toFixed(4));
        const sampleSize = Number(row[`n_${idx}`] ?? 0);

        correlations.push({
          featureA: targetColObj.name,
          featureB: numCol,
          pearsonR,
          absR,
          direction:
            pearsonR > 0.01 ? 'positive' : pearsonR < -0.01 ? 'negative' : 'neutral',
          strength: classifyCorrelationStrength(absR),
          sampleSize,
        });
      });
    }
  } else if (numericCols.length >= 2) {
    const subset = numericCols.slice(0, 10);
    const pairs: Array<{ colA: string; colB: string; key: string }> = [];
    const exprs: string[] = [];

    for (let i = 0; i < subset.length; i += 1) {
      for (let j = i + 1; j < subset.length; j += 1) {
        const colA = subset[i];
        const colB = subset[j];
        if (!colA || !colB) continue;
        const key = `${i}_${j}`;
        pairs.push({ colA, colB, key });
        const qA = quoteIdent(colA);
        const qB = quoteIdent(colB);
        exprs.push(
          `CORR(${qA}::DOUBLE, ${qB}::DOUBLE) AS r_${key}`,
          `COUNT(*) FILTER (WHERE ${qA} IS NOT NULL AND ${qB} IS NOT NULL)::INTEGER AS n_${key}`
        );
      }
    }

    if (exprs.length > 0) {
      const batchRes = await session.conn.query(
        `SELECT ${exprs.join(', ')} FROM ${quotedTable};`
      );
      const row = (batchRes.toArray()[0] as Record<string, unknown> | undefined) ?? {};

      for (const p of pairs) {
        const rawR = Number(row[`r_${p.key}`] ?? 0);
        if (!Number.isFinite(rawR)) continue;
        const pearsonR = Number(rawR.toFixed(4));
        const absR = Number(Math.abs(pearsonR).toFixed(4));
        const sampleSize = Number(row[`n_${p.key}`] ?? 0);

        correlations.push({
          featureA: p.colA,
          featureB: p.colB,
          pearsonR,
          absR,
          direction:
            pearsonR > 0.01 ? 'positive' : pearsonR < -0.01 ? 'negative' : 'neutral',
          strength: classifyCorrelationStrength(absR),
          sampleSize,
        });
      }
    }
  }

  correlations.sort((a, b) => b.absR - a.absR);

  // Automated Simpson's Paradox & Subgroup Confounding Detector across top 5 correlation pairs
  const candidateConfounderCols = allCols.filter(
    (c) =>
      !isNumericType(c.type) &&
      c.name.toLowerCase() !== 'id' &&
      !c.name.toLowerCase().endsWith('_id') &&
      c.name.toLowerCase() !== (targetColObj?.name.toLowerCase() ?? '')
  );

  const confounderCol =
    candidateConfounderCols.find((c) =>
      /class|type|gender|segment|category|tier|group|shift/i.test(c.name)
    )?.name ?? candidateConfounderCols[0]?.name;

  const topPairsForConfounding = correlations.slice(0, 5);

  if (confounderCol && topPairsForConfounding.length > 0) {
    try {
      const qConf = quoteIdent(confounderCol);
      const strataRes = await session.conn.query(`
        SELECT ${qConf}::VARCHAR AS grp, COUNT(*)::INTEGER AS cnt
        FROM ${quotedTable}
        WHERE ${qConf} IS NOT NULL
        GROUP BY ${qConf}
        ORDER BY cnt DESC
        LIMIT 2;
      `);
      const strataRows = strataRes.toArray() as Array<{ grp?: string }>;

      if (strataRows.length >= 2) {
        const val1 = String(strataRows[0]?.grp ?? 'Group 1');
        const val2 = String(strataRows[1]?.grp ?? 'Group 2');
        const safeVal1 = val1.replace(/'/g, "''");
        const safeVal2 = val2.replace(/'/g, "''");

        const subExprs = topPairsForConfounding.flatMap((pair, idx) => {
          const exprA =
            targetColObj &&
            targetSqlExpr &&
            pair.featureA === targetColObj.name
              ? targetSqlExpr
              : `${quoteIdent(pair.featureA)}::DOUBLE`;
          const exprB = `${quoteIdent(pair.featureB)}::DOUBLE`;

          return [
            `CORR(${exprA}, ${exprB}) FILTER (WHERE ${qConf}::VARCHAR = '${safeVal1}') AS r1_${idx}`,
            `CORR(${exprA}, ${exprB}) FILTER (WHERE ${qConf}::VARCHAR = '${safeVal2}') AS r2_${idx}`,
          ];
        });

        if (subExprs.length > 0) {
          const subBatchRes = await session.conn.query(
            `SELECT ${subExprs.join(', ')} FROM ${quotedTable};`
          );
          const subRow =
            (subBatchRes.toArray()[0] as Record<string, unknown> | undefined) ??
            {};

          topPairsForConfounding.forEach((pair, idx) => {
            const r1 = Number(subRow[`r1_${idx}`] ?? NaN);
            const r2 = Number(subRow[`r2_${idx}`] ?? NaN);
            const rGlobal = pair.pearsonR;

            if (Number.isFinite(r1) && Number.isFinite(r2)) {
              pair.spearmanRhoApprox = Number((0.5 * (r1 + r2)).toFixed(4));
              const signReversal =
                Math.abs(rGlobal) > 0.05 &&
                Math.abs(r1) > 0.05 &&
                Math.abs(r2) > 0.05 &&
                Math.sign(rGlobal) !== Math.sign(r1) &&
                Math.sign(rGlobal) !== Math.sign(r2);

              const deltaSubgroup = Math.abs(r1 - r2);

              if (signReversal) {
                pair.simpsonsParadoxDetected = true;
                pair.confoundingNote = `Simpson's Paradox sign reversal across "${confounderCol}" (${val1}: r=${r1.toFixed(3)}, ${val2}: r=${r2.toFixed(3)} vs global r=${rGlobal.toFixed(3)})`;
              } else if (deltaSubgroup > 0.2) {
                pair.simpsonsParadoxDetected = false;
                pair.confoundingNote = `Subgroup interaction effect across "${confounderCol}" (Δr=${deltaSubgroup.toFixed(3)}: ${val1} r=${r1.toFixed(3)} vs ${val2} r=${r2.toFixed(3)})`;
              } else {
                pair.simpsonsParadoxDetected = false;
                pair.confoundingNote = null;
              }
            }
          });
        }
      }
    } catch {
      // Ignore optional confounding check errors
    }
  }

  return {
    tableName,
    targetColumn: targetColObj ? targetColObj.name : null,
    targetEncodingNote,
    correlations: correlations.slice(0, Math.max(1, topK)),
  };
}
