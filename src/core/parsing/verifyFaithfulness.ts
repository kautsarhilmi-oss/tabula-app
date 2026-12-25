import type {
  FaithfulnessReport,
  ScalarValue,
  ToolCallTrace,
  VerifiedClaimItem,
} from '../types';

export interface GroundTruthEntry {
  value: number;
  sourceLabel: string;
}

function addScalarToTruth(
  list: GroundTruthEntry[],
  val: ScalarValue | undefined,
  sourceLabel: string
): void {
  if (val === null || val === undefined || typeof val === 'boolean') {
    return;
  }
  const num = typeof val === 'number' ? val : Number(String(val).replace(/,/g, ''));
  if (!Number.isFinite(num)) {
    return;
  }
  list.push({ value: num, sourceLabel });

  // If value is a ratio in [-1, 1] and non-zero, also register its 0-100 percentage form
  if (Math.abs(num) > 0 && Math.abs(num) <= 1) {
    list.push({ value: num * 100, sourceLabel: `${sourceLabel} (%)` });
    list.push({ value: Math.abs(num) * 100, sourceLabel: `|${sourceLabel}| (%)` });
  }
}

export function collectGroundTruthNumbers(
  traces: ToolCallTrace[]
): GroundTruthEntry[] {
  const entries: GroundTruthEntry[] = [];

  traces.forEach((trace, idx) => {
    const stepTag = `Step ${idx + 1} (${trace.toolName})`;
    const raw = trace.rawResult;

    if (raw.kind === 'inspect_schema') {
      for (const tbl of raw.tables) {
        addScalarToTruth(entries, tbl.rowCount, `${stepTag}: ${tbl.tableName}.rowCount`);
        addScalarToTruth(
          entries,
          tbl.columns.length,
          `${stepTag}: ${tbl.tableName}.columnCount`
        );
        if (typeof tbl.duplicateRowCount === 'number') {
          addScalarToTruth(
            entries,
            tbl.duplicateRowCount,
            `${stepTag}: ${tbl.tableName}.duplicateRowCount`
          );
          addScalarToTruth(
            entries,
            tbl.rowCount - tbl.duplicateRowCount,
            `${stepTag}: ${tbl.tableName}.uniqueRowCount`
          );
          if (tbl.rowCount > 0) {
            addScalarToTruth(
              entries,
              Number(((tbl.duplicateRowCount / tbl.rowCount) * 100).toFixed(2)),
              `${stepTag}: ${tbl.tableName}.duplicatePct`
            );
          }
        }

        const totalMissingCells = tbl.columns.reduce((acc, c) => acc + c.nullCount, 0);
        addScalarToTruth(
          entries,
          totalMissingCells,
          `${stepTag}: ${tbl.tableName}.totalMissingCells`
        );

        const nonNullCols = tbl.columns.filter((c) => c.nullCount === 0).length;
        addScalarToTruth(
          entries,
          nonNullCols,
          `${stepTag}: ${tbl.tableName}.completeColumns`
        );

        const numericSkewCols = tbl.columns.filter(
          (c) =>
            c.mean !== null &&
            typeof c.skewness === 'number' &&
            Number.isFinite(c.skewness)
        );
        if (numericSkewCols.length > 0) {
          const avgAllSkew =
            numericSkewCols.reduce((acc, c) => acc + Math.abs(Number(c.skewness ?? 0)), 0) /
            numericSkewCols.length;
          addScalarToTruth(
            entries,
            Number(avgAllSkew.toFixed(3)),
            `${stepTag}: ${tbl.tableName}.meanAbsSkewness`
          );

          const nonIdSkewCols = numericSkewCols.filter(
            (c) =>
              c.name.toLowerCase() !== 'id' &&
              !c.name.toLowerCase().endsWith('_id') &&
              !c.name.toLowerCase().startsWith('unnamed')
          );
          if (nonIdSkewCols.length > 0) {
            const avgNonIdSkew =
              nonIdSkewCols.reduce((acc, c) => acc + Math.abs(Number(c.skewness ?? 0)), 0) /
              nonIdSkewCols.length;
            addScalarToTruth(
              entries,
              Number(avgNonIdSkew.toFixed(3)),
              `${stepTag}: ${tbl.tableName}.meanAbsSkewnessNonId`
            );
          }
        }

        for (const col of tbl.columns) {
          const prefix = `${stepTag}: ${col.name}`;
          addScalarToTruth(entries, col.nullCount, `${prefix}.nullCount`);
          addScalarToTruth(
            entries,
            tbl.rowCount - col.nullCount,
            `${prefix}.nonNullCount`
          );
          addScalarToTruth(entries, col.distinctCount, `${prefix}.distinctCount`);
          addScalarToTruth(entries, col.mean, `${prefix}.mean`);
          addScalarToTruth(entries, col.median, `${prefix}.median`);
          addScalarToTruth(entries, col.stdDev, `${prefix}.stdDev`);
          addScalarToTruth(entries, col.q25, `${prefix}.q25`);
          addScalarToTruth(entries, col.q75, `${prefix}.q75`);
          addScalarToTruth(entries, col.min, `${prefix}.min`);
          addScalarToTruth(entries, col.max, `${prefix}.max`);
          addScalarToTruth(entries, col.skewness ?? null, `${prefix}.skewness`);
          if (typeof col.skewness === 'number' && Number.isFinite(col.skewness)) {
            addScalarToTruth(
              entries,
              Math.abs(col.skewness),
              `${prefix}.|skewness|`
            );
          }
          addScalarToTruth(entries, col.iqr ?? null, `${prefix}.iqr`);
          addScalarToTruth(
            entries,
            col.shannonEntropy ?? null,
            `${prefix}.shannonEntropy`
          );

          if (typeof col.q25 === 'number' && typeof col.q75 === 'number') {
            addScalarToTruth(entries, col.q75 - col.q25, `${prefix}.IQR`);
          }

          if (col.topCategories) {
            for (const cat of col.topCategories) {
              addScalarToTruth(
                entries,
                cat.count,
                `${prefix}[${String(cat.value)}].count`
              );
              addScalarToTruth(
                entries,
                cat.percentage,
                `${prefix}[${String(cat.value)}].pct`
              );
            }
          }
        }
      }
    } else if (raw.kind === 'run_sql') {
      addScalarToTruth(entries, raw.result.rowCount, `${stepTag}: rowCount`);
      addScalarToTruth(entries, raw.result.returnedRows, `${stepTag}: returnedRows`);

      for (const row of raw.result.rows) {
        for (const [colKey, cellVal] of Object.entries(row)) {
          addScalarToTruth(entries, cellVal, `${stepTag}: ${colKey}`);
        }
      }
    } else if (raw.kind === 'audit_data_quality') {
      const r = raw.report;
      addScalarToTruth(entries, r.totalRows, `${stepTag}: totalRows`);
      addScalarToTruth(entries, r.totalColumns, `${stepTag}: totalColumns`);
      addScalarToTruth(entries, r.duplicateRowCount, `${stepTag}: duplicateRowCount`);
      addScalarToTruth(
        entries,
        r.duplicateRowPercentage,
        `${stepTag}: duplicateRowPercentage`
      );
      addScalarToTruth(entries, r.completeColumnCount, `${stepTag}: completeColumnCount`);
      addScalarToTruth(entries, r.columnsWithNullsCount, `${stepTag}: columnsWithNullsCount`);
      addScalarToTruth(entries, r.constantColumnCount, `${stepTag}: constantColumnCount`);
      addScalarToTruth(
        entries,
        r.columnsWithOutliersCount,
        `${stepTag}: columnsWithOutliersCount`
      );
      addScalarToTruth(entries, r.hygieneScorePercent, `${stepTag}: hygieneScorePercent`);

      for (const c of r.columns) {
        const prefix = `${stepTag}: ${c.columnName}`;
        addScalarToTruth(entries, c.nullCount, `${prefix}.nullCount`);
        addScalarToTruth(entries, c.nullPercentage, `${prefix}.nullPercentage`);
        addScalarToTruth(entries, c.distinctCount, `${prefix}.distinctCount`);
        addScalarToTruth(entries, c.q25, `${prefix}.q25`);
        addScalarToTruth(entries, c.median, `${prefix}.median`);
        addScalarToTruth(entries, c.q75, `${prefix}.q75`);
        addScalarToTruth(entries, c.iqr, `${prefix}.iqr`);
        addScalarToTruth(entries, c.lowerFence, `${prefix}.lowerFence`);
        addScalarToTruth(entries, c.upperFence, `${prefix}.upperFence`);
        addScalarToTruth(entries, c.outlierCount, `${prefix}.outlierCount`);
        addScalarToTruth(entries, c.outlierPercentage, `${prefix}.outlierPercentage`);
      }
    } else if (raw.kind === 'analyze_correlations') {
      addScalarToTruth(
        entries,
        raw.report.correlations.length,
        `${stepTag}: correlationPairsCount`
      );
      for (const item of raw.report.correlations) {
        const prefix = `${stepTag}: corr(${item.featureA}, ${item.featureB})`;
        addScalarToTruth(entries, item.pearsonR, `${prefix}.r`);
        addScalarToTruth(entries, item.absR, `${prefix}.absR`);
        addScalarToTruth(entries, item.sampleSize, `${prefix}.n`);
        addScalarToTruth(
          entries,
          item.spearmanRhoApprox,
          `${prefix}.spearmanRhoApprox`
        );
        if (item.confoundingNote) {
          const subgroupNums = item.confoundingNote.match(/-?\d+\.\d+/g) ?? [];
          for (const sg of subgroupNums) {
            addScalarToTruth(entries, Number(sg), `${prefix}.subgroupR`);
          }
        }
      }
    } else if (raw.kind === 'test_hypothesis') {
      addScalarToTruth(
        entries,
        raw.report.results.length,
        `${stepTag}: testedFeaturesCount`
      );
      addScalarToTruth(
        entries,
        raw.report.results.filter((x) => x.isSignificant).length,
        `${stepTag}: significantFeaturesCount`
      );
      for (const item of raw.report.results) {
        const prefix = `${stepTag}: tTest(${item.featureName})`;
        addScalarToTruth(entries, item.nA, `${prefix}.nA`);
        addScalarToTruth(entries, item.nB, `${prefix}.nB`);
        addScalarToTruth(entries, item.meanA, `${prefix}.meanA`);
        addScalarToTruth(entries, item.meanB, `${prefix}.meanB`);
        addScalarToTruth(entries, item.stdA, `${prefix}.stdA`);
        addScalarToTruth(entries, item.stdB, `${prefix}.stdB`);
        addScalarToTruth(entries, item.meanDiff, `${prefix}.meanDiff`);
        addScalarToTruth(entries, item.medianA, `${prefix}.medianA`);
        addScalarToTruth(entries, item.medianB, `${prefix}.medianB`);
        addScalarToTruth(entries, item.medianDiff, `${prefix}.medianDiff`);
        addScalarToTruth(entries, item.ci95Lower, `${prefix}.ci95Lower`);
        addScalarToTruth(entries, item.ci95Upper, `${prefix}.ci95Upper`);
        addScalarToTruth(entries, item.welchT, `${prefix}.welchT`);
        addScalarToTruth(entries, Math.abs(item.welchT), `${prefix}.|welchT|`);
        addScalarToTruth(entries, item.degreesOfFreedom, `${prefix}.df`);
        addScalarToTruth(entries, item.pValue, `${prefix}.pValue`);
        addScalarToTruth(entries, item.pValueAdjusted, `${prefix}.pValueAdjusted`);
        addScalarToTruth(entries, item.cohensD, `${prefix}.cohensD`);
        addScalarToTruth(entries, item.absCohensD, `${prefix}.|cohensD|`);
      }
    } else if (raw.kind === 'explain_query_plan') {
      addScalarToTruth(
        entries,
        raw.diagnostics.explainLatencyMs,
        `${stepTag}: explainLatencyMs`
      );
      addScalarToTruth(
        entries,
        raw.diagnostics.detectedOperators.length,
        `${stepTag}: operatorCount`
      );
    }
  });

  return entries;
}

function matchesSingleValue(claimed: number, g: number): boolean {
  if (claimed === g) {
    return true;
  }
  if (
    claimed === Math.round(g) ||
    claimed === Number(g.toFixed(1)) ||
    claimed === Number(g.toFixed(2)) ||
    claimed === Number(g.toFixed(3)) ||
    claimed === Number(g.toFixed(4))
  ) {
    return true;
  }
  const adaptiveTol = Math.max(0.015, 0.001 * Math.abs(g));
  return Math.abs(claimed - g) <= adaptiveTol;
}

/**
 * Two-Tier Deterministic Numerical Faithfulness Verifier (Novelty 2):
 * - Tier-1 (Scale-Adaptive Direct Match): Exact value, 0..4 decimal rounding,
 *   hybrid scale-adaptive tolerance |c - g| <= max(0.015, 0.001*|g|), and percentage complement (100 - g).
 * - Tier-2 (First-Order Algebraic Closure): Pairwise difference |g_i - g_j| or sum (g_i + g_j)
 *   across bounded ground-truth scalars within the same execution trace step (< 2ms).
 */
function matchesGroundTruth(
  claimed: number,
  truthList: GroundTruthEntry[]
): string | undefined {
  // Tier-1: Direct scale-adaptive match & percentage complement (100% - g)
  for (const item of truthList) {
    const g = item.value;
    if (matchesSingleValue(claimed, g)) {
      return item.sourceLabel;
    }
    if (g > 0 && g < 100) {
      const complement = 100 - g;
      if (matchesSingleValue(claimed, complement)) {
        return `Derived(100%-g: ${item.sourceLabel})`;
      }
    }
  }

  // Tier-2: First-Order Algebraic Closure (|g_i - g_j| and g_i + g_j) bounded for O(1) < 2ms speed
  const maxAlgebraicCandidates = Math.min(truthList.length, 48);
  for (let i = 0; i < maxAlgebraicCandidates; i += 1) {
    const entryA = truthList[i];
    if (!entryA || entryA.value === 0) continue;
    const stepPrefixA = entryA.sourceLabel.split(':')[0] ?? '';

    for (let j = i + 1; j < maxAlgebraicCandidates; j += 1) {
      const entryB = truthList[j];
      if (!entryB || entryB.value === 0) continue;
      const stepPrefixB = entryB.sourceLabel.split(':')[0] ?? '';
      if (stepPrefixA !== stepPrefixB) continue;

      const diffVal = Math.abs(entryA.value - entryB.value);
      if (diffVal > 0 && matchesSingleValue(claimed, diffVal)) {
        return `Derived(Δ: ${entryA.sourceLabel} - ${entryB.sourceLabel})`;
      }

      const signedDiff = entryA.value - entryB.value;
      if (signedDiff !== 0 && matchesSingleValue(claimed, signedDiff)) {
        return `Derived(Δ: ${entryA.sourceLabel} - ${entryB.sourceLabel})`;
      }

      const sumVal = entryA.value + entryB.value;
      if (matchesSingleValue(claimed, sumVal)) {
        return `Derived(Σ: ${entryA.sourceLabel} + ${entryB.sourceLabel})`;
      }
    }
  }

  return undefined;
}

export function verifyFaithfulness(
  responseContent: string,
  traces: ToolCallTrace[]
): FaithfulnessReport | null {
  if (!responseContent.trim() || traces.length === 0) {
    return null;
  }

  const truthList = collectGroundTruthNumbers(traces);
  if (truthList.length === 0) {
    return null;
  }

  const cleanedText = responseContent
    .replace(/```suggestions[\s\S]*?(?:```|$)/gi, '')
    .replace(/```(?:sql|python|py|r|bash|sh|javascript|js|typescript|ts)[\s\S]*?```/gi, '')
    .replace(/^\s*y-axis\s+(?:"[^"]*"\s+)?-?\d+(?:\.\d+)?\s*-->\s*-?\d+(?:\.\d+)?\s*$/gim, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/\b[01]\s*[–-]\s*5\b/g, '')
    .replace(/\bq(?:25|50|75|90|95|99)\b/gi, '')
    .replace(/\b(?:25|50|75|90|95|99)th\b/gi, '')
    .replace(/\b1\.5\s*(?:[×x*]|\\times)\s*(?:\\text\{)?IQR\}?/gi, '')
    .replace(/\b95%\s*(?:CI|confidence)/gi, '')
    .replace(/\bp\s*[<>=]\s*0\.0(?:5|1|01)\b/gi, '');

  const numberRegex = /(?<![a-zA-Z0-9_])(-?\d{1,3}(?:,\d{3})+(?:\.\d+)?|-?\d+\.\d+|-?\d+)(%?)/g;
  const seenTokens = new Set<string>();
  const claims: VerifiedClaimItem[] = [];

  let match: RegExpExecArray | null = numberRegex.exec(cleanedText);
  while (match !== null) {
    const rawNumStr = match[1] ?? '';
    const pctSign = match[2] ?? '';
    const fullToken = `${rawNumStr}${pctSign}`;
    const numericValue = Number(rawNumStr.replace(/,/g, ''));

    if (Number.isFinite(numericValue)) {
      const isStructuralHundred =
        pctSign === '%' &&
        (numericValue === 100 ||
          numericValue === 95 ||
          numericValue === 25 ||
          numericValue === 50 ||
          numericValue === 75);
      const isTrivialSingleDigit =
        !rawNumStr.includes('.') &&
        pctSign === '' &&
        (numericValue === 0 || numericValue === 1 || numericValue === 2);

      if (!isStructuralHundred && !isTrivialSingleDigit && !seenTokens.has(fullToken)) {
        seenTokens.add(fullToken);
        const sourceLabel = matchesGroundTruth(numericValue, truthList);
        claims.push({
          rawToken: fullToken,
          numericValue,
          verified: Boolean(sourceLabel),
          sourceLabel,
        });
      }
    }

    match = numberRegex.exec(cleanedText);
  }

  if (claims.length === 0) {
    return null;
  }

  const verifiedCount = claims.filter((c) => c.verified).length;
  const algebraicVerifiedCount = claims.filter(
    (c) => c.verified && c.sourceLabel?.startsWith('Derived(')
  ).length;

  // Tier-3: Semantic Polarity & Statistical Significance Contradiction Guard
  const semanticContradictions: string[] = [];
  const sentences = cleanedText
    .split(/[.!?\r\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 8);

  for (const trace of traces) {
    const raw = trace.rawResult;
    if (raw.kind === 'test_hypothesis') {
      for (const item of raw.report.results) {
        if (!item.isSignificant) {
          const featLower = item.featureName.toLowerCase();
          for (const sentence of sentences) {
            const sentLower = sentence.toLowerCase();
            if (
              sentLower.includes(featLower) &&
              /\b(statistically significant|highly significant|signifikan secara statistik|berbeda signifikan)\b/i.test(
                sentLower
              ) &&
              !/\b(not|no|non|insignificant|tidak|bukan|belum)\b/i.test(sentLower)
            ) {
              const msg = `Feature "${item.featureName}" claimed as statistically significant, but BH-adjusted p-value (${item.pValueAdjusted ?? item.pValue}) >= 0.05 (not significant)`;
              if (!semanticContradictions.includes(msg)) {
                semanticContradictions.push(msg);
              }
            }
          }
        }
      }
    } else if (raw.kind === 'analyze_correlations') {
      for (const corr of raw.report.correlations) {
        const featBLower = corr.featureB.toLowerCase();
        for (const sentence of sentences) {
          const sentLower = sentence.toLowerCase();
          if (!sentLower.includes(featBLower)) continue;
          if (
            corr.pearsonR < -0.15 &&
            /\b(positive correlation|positively correlated|korelasi positif|hubungan positif)\b/i.test(
              sentLower
            ) &&
            !/\b(not|no|tidak|bukan)\b/i.test(sentLower)
          ) {
            const msg = `Feature "${corr.featureB}" claimed as positively correlated, but Pearson r = ${corr.pearsonR} is negative`;
            if (!semanticContradictions.includes(msg)) {
              semanticContradictions.push(msg);
            }
          } else if (
            corr.pearsonR > 0.15 &&
            /\b(negative correlation|negatively correlated|korelasi negatif|hubungan negatif)\b/i.test(
              sentLower
            ) &&
            !/\b(not|no|tidak|bukan)\b/i.test(sentLower)
          ) {
            const msg = `Feature "${corr.featureB}" claimed as negatively correlated, but Pearson r = ${corr.pearsonR} is positive`;
            if (!semanticContradictions.includes(msg)) {
              semanticContradictions.push(msg);
            }
          }
        }
      }
    }
  }

  const baseScorePercent = Math.round((verifiedCount / claims.length) * 100);
  const contradictionPenalty = semanticContradictions.length * 15;
  const scorePercent = Math.max(0, baseScorePercent - contradictionPenalty);

  return {
    scorePercent,
    verifiedCount,
    totalClaims: claims.length,
    claims,
    algebraicVerifiedCount,
    semanticContradictions,
  };
}

export function buildFaithfulnessRepairPrompt(
  report: FaithfulnessReport,
  traces: ToolCallTrace[]
): string {
  const unverified = report.claims
    .filter((c) => !c.verified)
    .map((c) => c.rawToken);

  const truthSamples = collectGroundTruthNumbers(traces)
    .slice(0, 60)
    .map((g) => `${g.sourceLabel} = ${g.value}`)
    .join('; ');

  const contradictionSection =
    report.semanticContradictions && report.semanticContradictions.length > 0
      ? `\nSemantic & Statistical Polarity Contradictions Detected:\n- ${report.semanticContradictions.join('\n- ')}\n`
      : '';

  return `DETERMINISTIC FAITHFULNESS VERIFICATION AUDIT TRIGGERED:
Your draft response achieved a grounding score of ${report.scorePercent}% (${report.verifiedCount}/${report.totalClaims} numerical claims verified).
The following numerical tokens in your draft did NOT match the deterministic DuckDB execution outputs: [${unverified.join(', ')}].${contradictionSection}

Verified Ground-Truth Values from DuckDB Execution Traces:
${truthSamples}

Please output the corrected, complete analytical response now:
1. Replace any unverified, misquoted, or approximated numbers with the exact figures from the DuckDB execution traces above.
2. Correct any semantic or statistical significance contradictions noted above so that significance claims and correlation directions strictly match the BH-adjusted p-values and Pearson r signs.
3. Preserve all markdown structure, \`\`\`table blocks, \`\`\`mermaid charts, and the 4 categorized \`\`\`suggestions at the end.
4. Do NOT mention this internal audit prompt in your final output; just deliver the clean, 100% grounded analytical report.`;
}
