import { describe, expect, it, vi } from 'vitest';
import type { DuckDBSession, TableSchema } from '../types';
import {
  addDerivedColumns,
  clearDerivedColumnAuditLog,
  getDerivedColumnAuditLog,
} from './addColumns';
import {
  cleanTableAutomatically,
  restoreTableFromBackup,
} from './cleanTable';

describe('cleanTableAutomatically & addDerivedColumns', () => {
  it('deduplicates rows, imputes numeric medians & categorical modes, and restores backup cleanly', async () => {
    const executedSql: string[] = [];
    let backupCreated = false;
    const conn = {
      query: vi.fn(async (sql: string) => {
        executedSql.push(sql);
        if (sql.includes('information_schema.tables')) {
          return { toArray: () => [{ cnt: backupCreated ? 1 : 0 }] };
        }
        if (sql.includes('CREATE TABLE "__tabula_backup_')) {
          backupCreated = true;
          return { toArray: () => [] };
        }
        if (sql.includes('SELECT COUNT(*)::INTEGER AS cnt FROM "__tabula_dedup_tmp_')) {
          return { toArray: () => [{ cnt: 95 }] };
        }
        if (sql.includes('FILTER (WHERE')) {
          return { toArray: () => [{ n_0: 3, n_1: 2 }] };
        }
        return { toArray: () => [] };
      }),
    };
    const session = { conn } as unknown as DuckDBSession;
    const schema: TableSchema = {
      tableName: 'transaksi',
      rowCount: 100,
      columnCount: 2,
      sampleRows: [],
      columns: [
        {
          name: 'nilai_belanja',
          type: 'DOUBLE',
          nullCount: 4,
          distinctCount: 60,
          mean: 250,
          median: 210.5,
          stdDev: 40,
          q25: 180,
          q75: 290,
          min: 50,
          max: 900,
          sample: [210.5],
        },
        {
          name: 'segmen',
          type: 'VARCHAR',
          nullCount: 2,
          distinctCount: 3,
          mean: null,
          median: null,
          stdDev: null,
          q25: null,
          q75: null,
          min: 'Retail',
          max: 'VIP',
          sample: ['Retail'],
          topCategories: [{ value: 'Retail', count: 70, percentage: 70 }],
        },
      ],
    };

    const cleanRes = await cleanTableAutomatically(session, schema);
    expect(cleanRes.removedDuplicates).toBe(5);
    expect(cleanRes.filledNullCells).toBe(5);
    expect(cleanRes.affectedColumns).toEqual([
      {
        name: 'nilai_belanja',
        filledCount: 3,
        fillDisplayValue: '210.5',
        strategyLabel: 'nilai tengah (median)',
      },
      {
        name: 'segmen',
        filledCount: 2,
        fillDisplayValue: 'Retail',
        strategyLabel: 'kategori terbanyak (modus)',
      },
    ]);

    const restored = await restoreTableFromBackup(session, 'transaksi');
    expect(restored).toBe(true);
    expect(executedSql.some((q) => q.includes('DROP TABLE IF EXISTS "__tabula_backup_transaksi"'))).toBe(true);
  });

  it('validates SQL expressions in addDerivedColumns, blocks DDL/DML injection, and logs audit trail', async () => {
    clearDerivedColumnAuditLog();
    const conn = {
      query: vi.fn(async (sql: string) => {
        if (sql.startsWith('DESCRIBE')) {
          return { toArray: () => [{ column_name: 'skor' }] };
        }
        if (sql.includes('information_schema.tables')) {
          return { toArray: () => [{ cnt: 0 }] };
        }
        if (sql.includes('SELECT COUNT(*)::INTEGER')) {
          return { toArray: () => [{ cnt: 10 }] };
        }
        return {
          schema: { fields: [{ name: 'kategori_skor', typeId: 5 }] },
          toArray: () => [{ kategori_skor: 'Tinggi' }],
        };
      }),
    };
    const session = { conn } as unknown as DuckDBSession;

    await expect(
      addDerivedColumns(session, 'uji', [{ name: 'bad-name!', sqlExpression: '1+1' }])
    ).rejects.toThrow(/tidak valid/i);

    await expect(
      addDerivedColumns(session, 'uji', [{ name: 'hack', sqlExpression: '1; DROP TABLE uji' }])
    ).rejects.toThrow(/tidak diizinkan/i);

    const added = await addDerivedColumns(session, 'uji', [
      { name: 'kategori_skor', sqlExpression: "CASE WHEN skor >= 80 THEN 'Tinggi' ELSE 'Rendah' END" },
    ]);
    expect(added.ok).toBe(true);
    expect(added.addedColumns).toEqual(['kategori_skor']);
    expect(getDerivedColumnAuditLog('uji')).toHaveLength(1);
  });
});
