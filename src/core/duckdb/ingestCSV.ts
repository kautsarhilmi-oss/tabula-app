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
  const buffer = new Uint8Array(await file.arrayBuffer());

  await session.db.registerFileBuffer(virtualFileName, buffer);

  try {
    const escapedVirtualFile = virtualFileName.replace(/'/g, "''");
    const createSql = `CREATE OR REPLACE TABLE ${quoteIdent(tableName)} AS SELECT * FROM read_csv_auto('${escapedVirtualFile}', header=true);`;
    await session.conn.query(createSql);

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
