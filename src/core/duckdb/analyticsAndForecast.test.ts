import { describe, expect, it, vi } from 'vitest';
import type { DuckDBSession, TableSchema } from '../types';
import {
  computeLocalCorrelationAndAnomalies,
  executeAutoJoinTables,
  findJoinCandidates,
} from './advancedAnalytics';
import {
  runLocalLinearForecast,
  runLocalPivotTable,
  runQuickGroupChart,
} from './quickChartAndForecast';

describe('quickChartAndForecast & advancedAnalytics', () => {
  it('computes 2D cross-tab pivot tables with row totals and sorted headers', async () => {
    const conn = {
      query: vi.fn(async () => ({
        toArray: () => [
          { r_lbl: 'Jakarta', c_lbl: 'Q1', val: 120 },
          { r_lbl: 'Jakarta', c_lbl: 'Q2', val: 180 },
          { r_lbl: 'Surabaya', c_lbl: 'Q1', val: 90 },
        ],
      })),
    };
    const session = { conn } as unknown as DuckDBSession;

    const pivot = await runLocalPivotTable(session, 'sales', 'kota', 'kuartil', 'omzet', 'SUM');
    expect(pivot.rowHeader).toBe('kota');
    expect(pivot.colHeaders).toEqual(['Q1', 'Q2']);
    expect(pivot.rows[0]).toEqual({
      rowLabel: 'Jakarta',
      cells: { Q1: 120, Q2: 180 },
      rowTotal: 300,
    });
  });

  it('computes quick grouped bar chart and linear OLS forecast with trend direction', async () => {
    const conn = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes('REGR_SLOPE')) {
          return {
            toArray: () => [
              { period: '2026-10', val: 100, t: 1, slope: 15, intercept: 85, r2: 0.96 },
              { period: '2026-11', val: 115, t: 2, slope: 15, intercept: 85, r2: 0.96 },
              { period: '2026-12', val: 130, t: 3, slope: 15, intercept: 85, r2: 0.96 },
            ],
          };
        }
        return {
          toArray: () => [
            { label: 'Cabang A', val: 250, cnt: 10 },
            { label: 'Cabang B', val: 125, cnt: 5 },
          ],
        };
      }),
    };
    const session = { conn } as unknown as DuckDBSession;

    const chart = await runQuickGroupChart(session, 'kinerja', 'cabang', 'revenue', 'AVG');
    expect(chart.maxValue).toBe(250);
    expect(chart.items).toHaveLength(2);

    const forecast = await runLocalLinearForecast(session, 'kinerja', 'tanggal', 'revenue', 2);
    expect(forecast).not.toBeNull();
    expect(forecast?.trendLabel).toBe('Naik');
    expect(forecast?.r2).toBe(0.96);
    expect(forecast?.points.filter((p) => p.isForecast)).toEqual([
      { period: '2027-01', value: 145, isForecast: true },
      { period: '2027-02', value: 160, isForecast: true },
    ]);
  });

  it('detects correlations, IQR anomalies, and multi-table JOIN candidates across 3+ tables', async () => {
    const schemas: TableSchema[] = [
      {
        tableName: 'orders',
        rowCount: 100,
        columnCount: 3,
        sampleRows: [],
        columns: [
          {
            name: 'customer_id',
            type: 'VARCHAR',
            nullCount: 0,
            distinctCount: 80,
            mean: null,
            median: null,
            stdDev: null,
            q25: null,
            q75: null,
            min: 'C1',
            max: 'C80',
            sample: ['C1'],
          },
          {
            name: 'amount',
            type: 'DOUBLE',
            nullCount: 0,
            distinctCount: 90,
            mean: 100,
            median: 95,
            stdDev: 20,
            q25: 80,
            q75: 120,
            min: 10,
            max: 500,
            sample: [100],
          },
          {
            name: 'discount',
            type: 'DOUBLE',
            nullCount: 0,
            distinctCount: 30,
            mean: 10,
            median: 8,
            stdDev: 4,
            q25: 5,
            q75: 15,
            min: 0,
            max: 50,
            sample: [10],
          },
        ],
      },
      {
        tableName: 'shipments',
        rowCount: 90,
        columnCount: 1,
        sampleRows: [],
        columns: [
          {
            name: 'shipment_code',
            type: 'VARCHAR',
            nullCount: 0,
            distinctCount: 90,
            mean: null,
            median: null,
            stdDev: null,
            q25: null,
            q75: null,
            min: 'S1',
            max: 'S90',
            sample: ['S1'],
          },
        ],
      },
      {
        tableName: 'customers',
        rowCount: 80,
        columnCount: 1,
        sampleRows: [],
        columns: [
          {
            name: 'Customer_ID',
            type: 'VARCHAR',
            nullCount: 0,
            distinctCount: 80,
            mean: null,
            median: null,
            stdDev: null,
            q25: null,
            q75: null,
            min: 'C1',
            max: 'C80',
            sample: ['C1'],
          },
        ],
      },
    ];

    const candidates = findJoinCandidates(schemas);
    expect(candidates).toEqual([
      {
        leftTable: 'orders',
        rightTable: 'customers',
        joinCol: 'customer_id',
        rightJoinCol: 'Customer_ID',
      },
    ]);

    const queries: string[] = [];
    const conn = {
      query: vi.fn(async (sql: string) => {
        queries.push(sql);
        if (sql.includes('CORR(')) {
          return { toArray: () => [{ c_0: -0.742 }] };
        }
        if (sql.includes('FILTER (WHERE')) {
          return { toArray: () => [{ o_0: 4, o_1: 0 }] };
        }
        return { toArray: () => [] };
      }),
    };
    const session = { conn } as unknown as DuckDBSession;

    const adv = await computeLocalCorrelationAndAnomalies(session, schemas[0]!);
    expect(adv.correlations[0]).toMatchObject({
      colA: 'amount',
      colB: 'discount',
      r: -0.742,
      strength: 'Sangat Kuat',
      direction: 'Berlawanan (-)',
    });
    expect(adv.anomalies).toEqual([
      { colName: 'amount', outlierCount: 4, lowerBound: 20, upperBound: 180 },
    ]);

    const joined = await executeAutoJoinTables(session, 'orders', 'customers', 'customer_id', {
      rightJoinCol: 'user_id',
      joinType: 'LEFT',
    });
    expect(joined).toBe('orders_gabung_customers');
    expect(queries[queries.length - 1]).toContain('LEFT JOIN "customers" r');
    expect(queries[queries.length - 1]).toContain('CAST(l."customer_id" AS VARCHAR) = CAST(r."user_id" AS VARCHAR)');
  });
});
