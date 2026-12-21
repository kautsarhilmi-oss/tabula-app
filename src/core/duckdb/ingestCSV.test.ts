import * as duckdb from '@duckdb/duckdb-wasm';
import { describe, expect, it, vi } from 'vitest';
import type { DuckDBSession } from '../types';
import { ingestCSV } from './ingestCSV';

describe('ingestCSV', () => {
  it('registers the original file handle and reads TSV with a tab delimiter', async () => {
    const file = new File(['id\tvalue\n1\tA\n'], 'sample.tsv');
    const registerFileHandle = vi.fn(async () => undefined);
    const dropFile = vi.fn(async () => undefined);
    const queries: string[] = [];
    const conn = { query: vi.fn(async (sql: string) => { queries.push(sql); return { toArray: () => [{ cnt: 1 }] }; }) };
    const session = { db: { registerFileHandle, dropFile }, conn } as unknown as DuckDBSession;

    await expect(ingestCSV(session, file)).resolves.toEqual({ tableName: 'sample', rowCount: 1 });
    expect(registerFileHandle).toHaveBeenCalledWith(expect.stringContaining('__upload_'), file, duckdb.DuckDBDataProtocol.BROWSER_FILEREADER, true);
    expect(queries[0]).toContain("delim='\\t'");
    expect(dropFile).toHaveBeenCalledTimes(1);
  });

  it('omits invalid delim=auto for standard CSV files so DuckDB auto-detects commas and semicolons', async () => {
    const file = new File(['id,kota,tagihan\nPLG-1,Jakarta,500\n'], 'data_pelanggan_contoh.csv');
    const registerFileHandle = vi.fn(async () => undefined);
    const dropFile = vi.fn(async () => undefined);
    const queries: string[] = [];
    const conn = {
      query: vi.fn(async (sql: string) => {
        queries.push(sql);
        if (sql.startsWith('DESCRIBE')) {
          return {
            toArray: () => [
              { column_name: 'id' },
              { column_name: 'kota' },
              { column_name: 'tagihan' },
            ],
          };
        }
        return { toArray: () => [{ cnt: 1 }] };
      }),
    };
    const session = { db: { registerFileHandle, dropFile }, conn } as unknown as DuckDBSession;

    await expect(ingestCSV(session, file)).resolves.toEqual({
      tableName: 'data_pelanggan_contoh',
      rowCount: 1,
    });
    expect(queries[0]).not.toContain('delim=auto');
    expect(queries[0]).toContain('read_csv_auto(');
    expect(dropFile).toHaveBeenCalledTimes(1);
  });
});
