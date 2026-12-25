import { describe, expect, it, vi } from 'vitest';
import type { DuckDBSession } from '../types';
import { ingestStructuredFile } from './ingestStructured';

describe('ingestStructuredFile', () => {
  it('ingests Apache Parquet files via read_parquet and cleans up virtual file handle', async () => {
    const executedSql: string[] = [];
    const conn = {
      query: vi.fn(async (sql: string) => {
        executedSql.push(sql);
        return { toArray: () => [{ cnt: 42 }] };
      }),
    };
    const db = {
      registerFileHandle: vi.fn(async () => undefined),
      dropFile: vi.fn(async () => undefined),
    };
    const session = { conn, db } as unknown as DuckDBSession;
    const file = new File([new Uint8Array([80, 65, 82, 49])], 'warehouse_sales.parquet');

    const res = await ingestStructuredFile(session, file);

    expect(res).toEqual({ tableName: 'warehouse_sales', rowCount: 42 });
    expect(db.registerFileHandle).toHaveBeenCalledTimes(1);
    expect(executedSql[0]).toContain('read_parquet(');
    expect(executedSql[0]).toContain('CREATE OR REPLACE TABLE "warehouse_sales"');
    expect(db.dropFile).toHaveBeenCalledTimes(1);
  });

  it('ingests JSON and NDJSON files via read_json_auto with custom table override', async () => {
    const executedSql: string[] = [];
    const conn = {
      query: vi.fn(async (sql: string) => {
        executedSql.push(sql);
        return { toArray: () => [{ cnt: 15 }] };
      }),
    };
    const db = {
      registerFileHandle: vi.fn(async () => undefined),
      dropFile: vi.fn(async () => undefined),
    };
    const session = { conn, db } as unknown as DuckDBSession;
    const file = new File(['{"id":1}\n{"id":2}\n'], 'events.ndjson');

    const res = await ingestStructuredFile(session, file, 'custom_events');

    expect(res).toEqual({ tableName: 'custom_events', rowCount: 15 });
    expect(executedSql[0]).toContain('read_json_auto(');
    expect(executedSql[0]).toContain('"custom_events"');
    expect(db.dropFile).toHaveBeenCalledTimes(1);
  });

  it('rejects unsupported file extensions cleanly', async () => {
    const session = { conn: {}, db: {} } as unknown as DuckDBSession;
    const file = new File(['hello'], 'notes.txt');

    await expect(ingestStructuredFile(session, file)).rejects.toThrow(/Format terstruktur tidak dikenali/i);
  });
});
