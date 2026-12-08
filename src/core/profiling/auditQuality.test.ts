import { describe, expect, it, vi } from 'vitest';
import { auditTableQuality, clearQualityAuditCache } from './auditQuality';
import type { DuckDBSession } from '../types';

function result(rows: Record<string, unknown>[]) {
  return { toArray: () => rows };
}

function makeSession(query: (sql: string) => Record<string, unknown>[]) {
  const conn = { query: vi.fn(async (sql: string) => result(query(sql))) };
  return { conn } as unknown as DuckDBSession;
}

describe('auditTableQuality', () => {
  it('reports nulls, duplicates, constants and outliers for numeric columns', async () => {
    clearQualityAuditCache();
    const session = makeSession((sql) => {
      if (sql.includes('distinct_rows')) return [{ total_rows: 4, distinct_rows: 3 }];
      if (sql.startsWith('DESCRIBE')) return [
        { column_name: 'score', column_type: 'DOUBLE' },
        { column_name: 'group', column_type: 'VARCHAR' },
      ];
      if (sql.includes('QUANTILE_CONT')) return [{
        null_0: 1, dist_0: 3, q25_0: 1, med_0: 2, q75_0: 3,
        null_1: 0, dist_1: 2,
      }];
      if (sql.includes('out_0')) return [{ out_0: 1 }];
      throw new Error(`Unexpected SQL: ${sql}`);
    });

    const report = await auditTableQuality(session, 'scores');
    expect(report.totalRows).toBe(4);
    expect(report.duplicateRowCount).toBe(1);
    expect(report.columns[0]).toMatchObject({
      columnName: 'score', nullCount: 1, distinctCount: 3,
      q25: 1, median: 2, q75: 3, lowerFence: -2, upperFence: 6, outlierCount: 1,
    });
    expect(report.columns[1]?.isConstant).toBe(false);
    expect(report.hygieneScorePercent).toBeGreaterThanOrEqual(0);
    expect(report.hygieneScorePercent).toBeLessThanOrEqual(100);
  });

  it('handles an empty table without issuing invalid aggregate SQL', async () => {
    clearQualityAuditCache();
    const session = makeSession((sql) => {
      if (sql.includes('distinct_rows')) return [{ total_rows: 0, distinct_rows: 0 }];
      if (sql.startsWith('DESCRIBE')) return [{ column_name: 'value', column_type: 'DOUBLE' }];
      throw new Error(`Unexpected SQL: ${sql}`);
    });

    const report = await auditTableQuality(session, 'empty');
    expect(report.totalRows).toBe(0);
    expect(report.duplicateRowPercentage).toBe(0);
    expect(report.columns[0]).toMatchObject({ nullCount: 0, q25: null, outlierCount: 0 });
  });
});
