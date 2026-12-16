import { describe, expect, it } from 'vitest';
import type { ToolCallTrace } from '../types';
import {
  buildFaithfulnessRepairPrompt,
  collectGroundTruthNumbers,
  verifyFaithfulness,
} from './verifyFaithfulness';

function makeSchemaTrace(): ToolCallTrace {
  return {
    id: 'trace_schema_1',
    timestamp: '2026-12-16T00:00:00Z',
    toolName: 'inspect_schema',
    args: {},
    resultSummary: 'Schema inspected',
    durationMs: 2,
    isError: false,
    rawResult: {
      kind: 'inspect_schema',
      summary: 'Schema inspected',
      tables: [
        {
          tableName: 'data_uji_tesis',
          rowCount: 1250,
          columnCount: 4,
          duplicateRowCount: 50,
          sampleRows: [],
          columns: [
            {
              name: 'email',
              type: 'VARCHAR',
              nullCount: 0,
              distinctCount: 1200,
              mean: null,
              median: null,
              stdDev: null,
              q25: null,
              q75: null,
              min: null,
              max: null,
              sample: [],
              isPiiProtected: true,
            },
            {
              name: 'satisfaction_score',
              type: 'DOUBLE',
              nullCount: 15,
              distinctCount: 90,
              mean: 6.42,
              median: 6.8,
              stdDev: 1.5,
              q25: 5.2,
              q75: 7.7,
              iqr: 2.5,
              min: 1.2,
              max: 9.8,
              skewness: -0.45,
              distributionShape: 'symmetric',
              sample: [6.8, 7.1],
            },
          ],
        },
      ],
    },
  };
}

describe('Novelty 2: 3-Tier Closed-Loop Numerical Verification (verifyFaithfulness)', () => {
  it('verifies Tier-1 exact SQL numbers and Tier-2 derived algebraic differences/percentages', () => {
    const trace = makeSchemaTrace();
    const groundTruth = collectGroundTruthNumbers([trace]);
    expect(groundTruth.some((g) => g.value === 1250)).toBe(true);
    expect(groundTruth.some((g) => g.value === 1200)).toBe(true); // uniqueRowCount = 1250 - 50

    // 1,250 (Tier-1), 50 (Tier-1), 1,200 (Tier-1/2), 6.42 (Tier-1), 6.8 (Tier-1), 2.5 (IQR = 7.7 - 5.2)
    const report = verifyFaithfulness(
      'Tabel data_uji_tesis memiliki 1,250 baris total dengan 50 baris duplikat (menyisakan 1,200 baris unik). Rata-rata kepuasan tercatat 6.42 dengan median 6.8 dan rentang antarkuartil 2.5.',
      [trace]
    );

    expect(report).not.toBeNull();
    expect(report!.scorePercent).toBe(100);
    expect(report!.verifiedCount).toBe(report!.totalClaims);
    expect(report!.semanticContradictions ?? []).toHaveLength(0);
  });

  it('flags hallucinated numbers and generates a deterministic Closed-Loop repair prompt', () => {
    const trace = makeSchemaTrace();
    const report = verifyFaithfulness(
      'Dari 1,250 baris data, rata-rata skor kepuasan mencapai 8.99 dengan 333 duplikat.',
      [trace]
    );

    expect(report).not.toBeNull();
    expect(report!.verifiedCount).toBe(1); // 1,250 verified; 8.99 and 333 hallucinated
    expect(report!.totalClaims).toBe(3);
    expect(report!.scorePercent).toBe(33);

    const repairPrompt = buildFaithfulnessRepairPrompt(report!, [trace]);
    expect(repairPrompt).toContain('8.99');
    expect(repairPrompt).toContain('333');
    expect(repairPrompt).toContain('6.42');
  });

  it('detects Tier-3 semantic significance and correlation polarity contradictions', () => {
    const hypTrace: ToolCallTrace = {
      id: 'trace_hyp_1',
      timestamp: '2026-12-16T00:00:00Z',
      toolName: 'test_hypothesis',
      args: { tableName: 'data_uji_tesis', groupColumn: 'churn_status' },
      resultSummary: 'Hypothesis tested',
      durationMs: 4,
      isError: false,
      rawResult: {
        kind: 'test_hypothesis',
        summary: 'Hypothesis tested',
        report: {
          tableName: 'data_uji_tesis',
          groupColumn: 'churn_status',
          groupAValue: 'Active',
          groupBValue: 'Churn',
          results: [
            {
              featureName: 'random_noise_index',
              groupAName: 'Active',
              groupBName: 'Churn',
              nA: 600,
              nB: 600,
              meanA: 50.1,
              meanB: 49.9,
              stdA: 10,
              stdB: 10,
              meanDiff: 0.2,
              ci95Lower: -0.9,
              ci95Upper: 1.3,
              welchT: 0.35,
              degreesOfFreedom: 1198,
              pValue: 0.72,
              pValueAdjusted: 0.72,
              isSignificant: false,
              cohensD: 0.02,
              absCohensD: 0.02,
              effectSizeLabel: 'negligible',
            },
          ],
        },
      },
    };

    const corrTrace: ToolCallTrace = {
      id: 'trace_corr_1',
      timestamp: '2026-12-16T00:00:00Z',
      toolName: 'analyze_correlations',
      args: { tableName: 'data_uji_tesis' },
      resultSummary: 'Correlations computed',
      durationMs: 3,
      isError: false,
      rawResult: {
        kind: 'analyze_correlations',
        summary: 'Correlations computed',
        report: {
          tableName: 'data_uji_tesis',
          targetColumn: null,
          targetEncodingNote: null,
          correlations: [
            {
              featureA: 'satisfaction_score',
              featureB: 'response_time_ms',
              pearsonR: -0.68,
              absR: 0.68,
              strength: 'strong',
              direction: 'negative',
              sampleSize: 1200,
            },
          ],
        },
      },
    };

    const report = verifyFaithfulness(
      'Dari 1,200 sampel, fitur random_noise_index berbeda signifikan secara statistik antar kelompok. Selain itu response_time_ms memiliki korelasi positif terhadap kepuasan.',
      [hypTrace, corrTrace]
    );

    expect(report).not.toBeNull();
    expect(report!.semanticContradictions?.length).toBe(2);
    expect(report!.scorePercent).toBeLessThan(100);
  });
});
