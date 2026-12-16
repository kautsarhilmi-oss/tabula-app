import * as duckdb from '@duckdb/duckdb-wasm';
import type { DuckDBSession, TableSummaryInfo } from '../types';
import { quoteIdent, sanitizeIdentifier } from './ingestCSV';

/**
 * Native DuckDB-WASM ingestion for Data Engineering & Data Warehouse formats:
 * - Apache Parquet (.parquet) via read_parquet(...)
 * - JSON / NDJSON (.json, .jsonl, .ndjson) via read_json_auto(...)
 */
export async function ingestStructuredFile(
  session: DuckDBSession,
  file: File,
  tableNameOverride?: string
): Promise<TableSummaryInfo> {
  const lower = file.name.toLowerCase();
  const isParquet = lower.endsWith('.parquet');
  const isJson =
    lower.endsWith('.json') || lower.endsWith('.jsonl') || lower.endsWith('.ndjson');

  if (!isParquet && !isJson) {
    throw new Error('Format terstruktur tidak dikenali. Gunakan berkas .parquet atau .json/.ndjson.');
  }

  const tableName = tableNameOverride ?? sanitizeIdentifier(file.name);
  const virtualFileName = `__upload_${Date.now()}_${file.name}`;

  await session.db.registerFileHandle(
    virtualFileName,
    file,
    duckdb.DuckDBDataProtocol.BROWSER_FILEREADER,
    true
  );

  try {
    const escaped = virtualFileName.replace(/'/g, "''");
    const readerExpr = isParquet
      ? `read_parquet('${escaped}')`
      : `read_json_auto('${escaped}')`;

    await session.conn.query(
      `CREATE OR REPLACE TABLE ${quoteIdent(tableName)} AS SELECT * FROM ${readerExpr};`
    );

    const countRes = await session.conn.query(
      `SELECT COUNT(*)::INTEGER AS cnt FROM ${quoteIdent(tableName)};`
    );
    const firstRow = countRes.toArray()[0] as { cnt?: number | bigint } | undefined;
    const rowCount = Number(firstRow?.cnt ?? 0);

    return {
      tableName,
      rowCount,
    };
  } finally {
    try {
      await session.db.dropFile(virtualFileName);
    } catch {
      // Ignore virtual file cleanup error
    }
  }
}
