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
});
