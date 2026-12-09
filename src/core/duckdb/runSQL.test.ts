import { describe, expect, it, vi } from 'vitest';
import type { DuckDBSession } from '../types';
import { compareTablesByKey } from './runSQL';

describe('compareTablesByKey', () => {
  it('rejects a non-unique or missing key before joining rows', async () => {
    const conn = { query: vi.fn(async (sql: string) => ({ toArray: () => sql.startsWith('DESCRIBE') ? [{ column_name: 'id' }, { column_name: 'value' }] : [{ nulls: 1, duplicates: 0 }] })) };
    const session = { conn } as unknown as DuckDBSession;
    await expect(compareTablesByKey({ session, leftTable: 'left_data', rightTable: 'right_data', keyColumn: 'id' })).rejects.toThrow('unik dan tidak kosong');
    expect(conn.query).toHaveBeenCalledTimes(3);
  });
});
