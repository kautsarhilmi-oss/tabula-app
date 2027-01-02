import { describe, expect, it } from 'vitest';
import {
  buildDashboardSmartNarrative,
  evaluateKpiTarget,
} from '../bi/smartNarrative';
import type { DashboardConfig } from '../bi/dashboardEngine';
import {
  buildPrepStepSql,
  describePrepStep,
  exportPrepRecipeJson,
  parsePrepRecipeJson,
} from './powerQueryEngine';
import {
  computeDescriptiveAndNormalityFromValues,
  computeOneWayAnovaFromGroups,
  computeSimpleRegressionFromPairs,
  computeWelchTTestFromSamples,
} from './statsLab';

describe('Tabula Studio Engines (Stats Lab SPSS, Power Query Prep, Smart Narrative BI)', () => {
  it('computes accurate Welch t-test, One-Way ANOVA, and Simple Linear Regression with APA-7 output', () => {
    const tRes = computeWelchTTestFromSamples({
      metricCol: 'skor_ujian',
      groupCol: 'metode',
      groupA: { group: 'Baru', n: 30, mean: 86.5, sd: 5.2, median: 87 },
      groupB: { group: 'Lama', n: 30, mean: 74.0, sd: 6.1, median: 74 },
      lang: 'id',
    });
    expect(tRes.significant).toBe(true);
    expect(tRes.pValue).toBeLessThan(0.001);
    expect(tRes.cohensD).toBeGreaterThan(1.5);
    expect(tRes.apaText).toContain('p < .001');
    expect(tRes.interpretation).toContain('signifikan secara statistik');

    const anovaRes = computeOneWayAnovaFromGroups({
      metricCol: 'omzet',
      groupCol: 'cabang',
      groups: [
        { group: 'Jakarta', n: 20, mean: 500, sd: 40 },
        { group: 'Bandung', n: 20, mean: 350, sd: 35 },
        { group: 'Medan', n: 20, mean: 220, sd: 30 },
      ],
      lang: 'en',
    });
    expect(anovaRes.significant).toBe(true);
    expect(anovaRes.pValue).toBeLessThan(0.001);
    expect(anovaRes.etaSquared).toBeGreaterThan(0.8);
    expect(anovaRes.apaText).toContain('F(2, 57)');
    expect(anovaRes.interpretation).toContain('statistically significant');

    const regRes = computeSimpleRegressionFromPairs({
      xCol: 'jam_belajar',
      yCol: 'nilai',
      pairs: [
        { x: 1, y: 52 },
        { x: 2, y: 61 },
        { x: 3, y: 71 },
        { x: 4, y: 80 },
        { x: 5, y: 91 },
      ],
      lang: 'id',
    });
    expect(regRes.significant).toBe(true);
    expect(regRes.pearsonR).toBeGreaterThan(0.99);
    expect(regRes.rSquared).toBeGreaterThan(0.99);
    expect(regRes.slope).toBeCloseTo(9.7, 1);
    expect(regRes.equation).toContain('nilai =');
  });

  it('generates safe DuckDB Power Query SQL steps and round-trips reusable .tabula-recipe.json files', () => {
    const cols = [
      { name: 'nama', type: 'VARCHAR' },
      { name: 'omzet', type: 'DOUBLE' },
      { name: 'biaya', type: 'DOUBLE' },
    ];

    expect(buildPrepStepSql('sales', { id: 's1', kind: 'deduplicate' }, cols)).toContain('SELECT DISTINCT *');
    expect(buildPrepStepSql('sales', { id: 's2', kind: 'trim_whitespace' }, cols)).toContain('TRIM(CAST("nama" AS VARCHAR))');
    expect(
      buildPrepStepSql(
        'sales',
        { id: 's3', kind: 'derive_math', column: 'omzet', secondColumn: 'biaya', mathOp: '-', newColumnName: 'laba' },
        cols
      )
    ).toContain('AS "laba"');

    const steps = [
      { id: 's1', kind: 'trim_whitespace' as const },
      { id: 's2', kind: 'deduplicate' as const },
      { id: 's3', kind: 'fill_null' as const, column: 'omzet', fillStrategy: 'MEDIAN' as const },
    ];
    expect(describePrepStep(steps[0]!, 'en')).toContain('Trim');

    const json = exportPrepRecipeJson('Resep Bulanan', steps);
    const parsed = parsePrepRecipeJson(json);
    expect(parsed?.name).toBe('Resep Bulanan');
    expect(parsed?.steps).toHaveLength(3);
    expect(parsePrepRecipeJson('{"bad":true}')).toBeNull();
  });

  it('evaluates KPI targets (Green/Amber/Red) and generates BI Smart Narrative insights', () => {
    const config: DashboardConfig = {
      version: 1,
      title: 'Dashboard Penjualan',
      tableName: 'sales',
      slicerColumns: ['kota'],
      updatedAt: '2026-12-27T00:00:00Z',
      widgets: [
        { id: 'k1', title: 'Total Omzet', type: 'kpi', aggregation: 'SUM', metricColumn: 'omzet', targetValue: 1000 },
        { id: 'b1', title: 'Omzet per Kota', type: 'bar', dimensionColumn: 'kota', metricColumn: 'omzet', aggregation: 'SUM' },
        { id: 'l1', title: 'Tren Bulanan', type: 'line', dimensionColumn: 'bulan', metricColumn: 'omzet', aggregation: 'SUM' },
      ],
    };

    expect(evaluateKpiTarget(config.widgets[0]!, 1100, 'id')?.status).toBe('on_track');
    expect(evaluateKpiTarget(config.widgets[0]!, 900, 'id')?.status).toBe('watch');
    expect(evaluateKpiTarget(config.widgets[0]!, 600, 'id')?.status).toBe('alert');

    const narrative = buildDashboardSmartNarrative({
      config,
      slicers: {},
      lang: 'id',
      results: {
        k1: { widgetId: 'k1', kpiValue: 600, kpiFormatted: '600', durationMs: 2 },
        b1: {
          widgetId: 'b1',
          series: [
            { label: 'Jakarta', value: 420 },
            { label: 'Surabaya', value: 180 },
          ],
          durationMs: 3,
        },
        l1: {
          widgetId: 'l1',
          series: [
            { label: '2025-01', value: 200 },
            { label: '2025-02', value: 400 },
          ],
          durationMs: 3,
        },
      },
    });
    expect(narrative.alertCount).toBe(1);
    expect(narrative.bullets.length).toBeGreaterThanOrEqual(3);
    expect(narrative.bullets[0]).toContain('Peringatan');
    expect(narrative.bullets[1]).toContain('Jakarta');
    expect(narrative.bullets[2]).toContain('naik');
  });

  it('computes Descriptive Statistics and Jarque-Bera Normality check for normal and skewed distributions', () => {
    const symmetricNormal = computeDescriptiveAndNormalityFromValues({
      column: 'nilai_ujian',
      values: [68, 71, 73, 75, 76, 77, 78, 79, 80, 81, 82, 84, 86, 89],
      lang: 'id',
    });
    expect(symmetricNormal.n).toBe(14);
    expect(symmetricNormal.isNormal).toBe(true);
    expect(symmetricNormal.jbPValue).toBeGreaterThanOrEqual(0.05);
    expect(symmetricNormal.recommendation).toContain('Parametrik OK');

    const heavilySkewed = computeDescriptiveAndNormalityFromValues({
      column: 'pendapatan',
      values: [10, 11, 12, 12, 13, 14, 15, 16, 17, 18, 20, 22, 25, 450],
      lang: 'en',
    });
    expect(heavilySkewed.isNormal).toBe(false);
    expect(heavilySkewed.skewness).toBeGreaterThan(2);
    expect(heavilySkewed.jbPValue).toBeLessThan(0.001);
    expect(heavilySkewed.recommendation).toContain('Non-Normal');
  });
});
