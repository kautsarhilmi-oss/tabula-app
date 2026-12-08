import { SheetWriter } from '@xlsxflow/core';
import { describe, expect, it, vi } from 'vitest';
import type { DuckDBSession } from '../types';
import { ingestExcel } from './ingestExcel';

describe('ingestExcel', () => {
  it('imports worksheets from an XLSX into separate local tables', async () => {
    const workbook = new SheetWriter()
      .addSheet('Sales Data', [['Product', 'Revenue'], ['A', 125], ['B', 250]])
      .addSheet('Regions', [['Region', 'Count'], ['East', 2]])
      .write();
    const file = new File([await new Response(workbook).blob()], 'sample.xlsx');
    const createdTables: string[] = [];
    let currentTable = '';
    const conn = {
      query: vi.fn(async (sql: string) => {
        const table = sql.match(/CREATE OR REPLACE TABLE "([^"]+)"/)?.[1];
        if (table) {
          currentTable = table;
          createdTables.push(table);
        }
        return { toArray: () => [{ cnt: currentTable === 'sales_data' ? 2 : 1 }] };
      }),
    };
    const db = {
      registerFileText: vi.fn(async (_name: string, text: string) => {
        const parsed = JSON.parse(text) as Array<Record<string, unknown>>;
        expect(parsed[0]).toBeDefined();
        expect(Object.keys(parsed[0] ?? {}).length).toBe(2);
      }),
      dropFile: vi.fn(async () => undefined),
    };
    const session = { conn, db } as unknown as DuckDBSession;

    const result = await ingestExcel(session, file);
    expect(result).toEqual([
      { tableName: 'sales_data', rowCount: 2 },
      { tableName: 'regions', rowCount: 1 },
    ]);
    expect(createdTables).toEqual(['sales_data', 'regions']);
    expect(db.dropFile).toHaveBeenCalledTimes(2);
  });
});
