import { DEFAULT_SAMPLE_ROWS } from '../constants';
import { quoteIdent } from '../duckdb/ingestCSV';
import { runSQL } from '../duckdb/runSQL';
import type { DuckDBSession, RowObject } from '../types';

export async function sampleRows(
  session: DuckDBSession,
  tableName: string,
  limit: number = DEFAULT_SAMPLE_ROWS
): Promise<RowObject[]> {
  const safeLimit = Math.max(1, Math.min(limit, 50));
  const sql = `SELECT * FROM ${quoteIdent(tableName)} LIMIT ${safeLimit};`;
  const result = await runSQL(session, sql, safeLimit);
  return result.rows;
}
