import * as duckdb from '@duckdb/duckdb-wasm';
import type { DuckDBSession, TableSummaryInfo } from '../types';

export function sanitizeIdentifier(rawName: string): string {
  const withoutExt = rawName.replace(/\.[^/.]+$/, '');
  const cleaned = withoutExt
    .trim()
    .replace(/[^a-zA-Z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();

  if (!cleaned) {
    return 'dataset';
  }
  if (/^[0-9]/.test(cleaned)) {
    return `t_${cleaned}`;
  }
  return cleaned;
}

export function quoteIdent(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

export async function ingestCSV(
  session: DuckDBSession,
  file: File,
  tableNameOverride?: string
): Promise<TableSummaryInfo> {
  const tableName = tableNameOverride ?? sanitizeIdentifier(file.name);
  const virtualFileName = `__upload_${Date.now()}_${file.name}`;
  // File-backed registration avoids holding an additional full-size ArrayBuffer
  // copy while DuckDB ingests large CSV/TSV files.
  await session.db.registerFileHandle(
    virtualFileName,
    file,
    duckdb.DuckDBDataProtocol.BROWSER_FILEREADER,
    true
  );

  try {
    const escapedVirtualFile = virtualFileName.replace(/'/g, "''");
    const delimClause = /\.tsv$/i.test(file.name) ? ", delim='\\t'" : '';
    const createSql = `CREATE OR REPLACE TABLE ${quoteIdent(tableName)} AS SELECT * FROM read_csv_auto('${escapedVirtualFile}', header=true${delimClause}, sample_size=-1);`;
    await session.conn.query(createSql);

    // Safety fallback: if a CSV had unusual quoting/BOM that caused auto-detect to keep
    // all comma- or semicolon-separated headers inside a single VARCHAR column, re-ingest
    // with the explicit delimiter detected from the single header name.
    const descResult = await session.conn.query(`DESCRIBE ${quoteIdent(tableName)};`);
    const descRows = descResult.toArray() as Array<{ column_name?: string }>;
    if (descRows.length === 1 && typeof descRows[0]?.column_name === 'string') {
      const onlyHeader = descRows[0].column_name;
      const commaCount = (onlyHeader.match(/,/g) ?? []).length;
      const semiCount = (onlyHeader.match(/;/g) ?? []).length;
      if (commaCount >= 2 || semiCount >= 2) {
        const fallbackDelim = semiCount > commaCount ? ';' : ',';
        await session.conn.query(
          `CREATE OR REPLACE TABLE ${quoteIdent(tableName)} AS SELECT * FROM read_csv('${escapedVirtualFile}', header=true, delim='${fallbackDelim}', auto_detect=true, sample_size=-1);`
        );
      }
    }

    const countResult = await session.conn.query(
      `SELECT COUNT(*)::INTEGER AS cnt FROM ${quoteIdent(tableName)};`
    );
    const firstRow = countResult.toArray()[0] as { cnt?: number | bigint } | undefined;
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
