import type { DuckDBSession, TableSummaryInfo } from '../types';
import { quoteIdent } from './ingestCSV';

export async function listTables(session: DuckDBSession): Promise<TableSummaryInfo[]> {
  const tablesResult = await session.conn.query(`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'main'
      AND table_type = 'BASE TABLE'
      AND table_name NOT LIKE '__tabula_backup_%'
    ORDER BY table_name;
  `);

  const tableRows = tablesResult.toArray() as Array<{ table_name?: string }>;
  const summaries: TableSummaryInfo[] = [];

  for (const row of tableRows) {
    const tableName = row.table_name;
    if (!tableName) {
      continue;
    }

    const countResult = await session.conn.query(
      `SELECT COUNT(*)::INTEGER AS cnt FROM ${quoteIdent(tableName)};`
    );
    const countRow = countResult.toArray()[0] as { cnt?: number | bigint } | undefined;
    summaries.push({
      tableName,
      rowCount: Number(countRow?.cnt ?? 0),
    });
  }

  return summaries;
}
