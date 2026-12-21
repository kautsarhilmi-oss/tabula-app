import { describe, expect, it, vi } from 'vitest';
import type { DuckDBSession } from '../types';
import {
  compareTablesByKey,
  extractArrowRowsNormalized,
  formatTemporalScalar,
} from './runSQL';

describe('compareTablesByKey', () => {
  it('rejects a non-unique or missing key before joining rows', async () => {
    const conn = { query: vi.fn(async (sql: string) => ({ toArray: () => sql.startsWith('DESCRIBE') ? [{ column_name: 'id' }, { column_name: 'value' }] : [{ nulls: 1, duplicates: 0 }] })) };
    const session = { conn } as unknown as DuckDBSession;
    await expect(compareTablesByKey({ session, leftTable: 'left_data', rightTable: 'right_data', keyColumn: 'id' })).rejects.toThrow('unik dan tidak kosong');
    expect(conn.query).toHaveBeenCalledTimes(3);
  });
});

describe('extractArrowRowsNormalized temporal formatting', () => {
  it('formats DuckDB-WASM Date32<DAY> (typeId 8) and Timestamp<MICROSECOND> (typeId 10) into readable ISO strings', () => {
    const mockArrowResult = {
      schema: {
        fields: [
          { name: 'id_pelanggan', type: 'Utf8' },
          { name: 'tanggal_daftar', type: { typeId: 8, toString: () => 'Date32<DAY>' } },
          { name: 'waktu_update', type: { typeId: 10, toString: () => 'Timestamp<MICROSECOND>' } },
        ],
      },
      toArray: () => [
        {
          id_pelanggan: 'PLG-1001',
          tanggal_daftar: 1738972800000,
          waktu_update: 1739022312000,
        },
      ],
    };

    const { rows } = extractArrowRowsNormalized(mockArrowResult);
    expect(rows).toEqual([
      {
        id_pelanggan: 'PLG-1001',
        tanggal_daftar: '2025-02-08',
        waktu_update: '2025-02-08 13:45:12',
      },
    ]);
    expect(formatTemporalScalar(1738972800000, 'date')).toBe('2025-02-08');
  });
});
