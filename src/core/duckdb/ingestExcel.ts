import type { DuckDBSession, ScalarValue, TableSummaryInfo } from '../types';
import { quoteIdent, sanitizeIdentifier } from './ingestCSV';

export async function ingestExcel(
  session: DuckDBSession,
  file: File,
  tablePrefix = ''
): Promise<TableSummaryInfo[]> {
  const maxUploadBytes = 512 * 1024 * 1024;
  if (file.size > maxUploadBytes) {
    throw new Error('Berkas Excel terlalu besar. Batas impor saat ini 512 MB; penggunaan memori browser tetap bergantung pada perangkat.');
  }
  const { createBlobReader, SheetReader, sheetToJson } = await import('@xlsxflow/core');
  const reader = new SheetReader();
  const fileReader = createBlobReader(file);
  try {
  const workbook = await reader.readWorkbook(fileReader, { maxUncompressedBytes: maxUploadBytes });
  const summaries: TableSummaryInfo[] = [];
  const usedNames = new Set<string>();

  for (const { name: sheetName } of workbook.sheets) {
    const parsedRows = await reader.parse(fileReader, {
      sheetName,
      maxUncompressedBytes: maxUploadBytes,
    });
    const rawRows = await sheetToJson<Record<string, ScalarValue | Date>>(parsedRows);

    const normalizedRows: Record<string, ScalarValue>[] = rawRows.map((row) => {
      const normalized: Record<string, ScalarValue> = {};
      for (const [key, val] of Object.entries(row)) {
        const cleanKey = key.trim() || 'column';
        if (val instanceof Date) {
          normalized[cleanKey] = val.toISOString();
        } else if (
          typeof val === 'string' ||
          typeof val === 'number' ||
          typeof val === 'boolean' ||
          val === null
        ) {
          normalized[cleanKey] = val;
        } else {
          normalized[cleanKey] = val !== undefined ? String(val) : null;
        }
      }
      return normalized;
    });

    let baseTableName = sanitizeIdentifier(`${tablePrefix}${sheetName}`);
    if (usedNames.has(baseTableName)) {
      let suffix = 2;
      while (usedNames.has(`${baseTableName}_${suffix}`)) {
        suffix += 1;
      }
      baseTableName = `${baseTableName}_${suffix}`;
    }
    usedNames.add(baseTableName);

    if (normalizedRows.length === 0) {
      await session.conn.query(
        `CREATE OR REPLACE TABLE ${quoteIdent(baseTableName)} (empty_sheet VARCHAR);`
      );
      await session.conn.query(`DELETE FROM ${quoteIdent(baseTableName)};`);
      summaries.push({ tableName: baseTableName, rowCount: 0 });
      continue;
    }

    const virtualJsonFile = `__sheet_${Date.now()}_${baseTableName}.json`;
    const jsonPayload = JSON.stringify(normalizedRows);

    await session.db.registerFileText(virtualJsonFile, jsonPayload);
    try {
      const escapedFile = virtualJsonFile.replace(/'/g, "''");
      await session.conn.query(
        `CREATE OR REPLACE TABLE ${quoteIdent(baseTableName)} AS SELECT * FROM read_json_auto('${escapedFile}');`
      );

      const countRes = await session.conn.query(
        `SELECT COUNT(*)::INTEGER AS cnt FROM ${quoteIdent(baseTableName)};`
      );
      const firstRow = countRes.toArray()[0] as { cnt?: number | bigint } | undefined;
      const rowCount = Number(firstRow?.cnt ?? normalizedRows.length);

      summaries.push({
        tableName: baseTableName,
        rowCount,
      });
    } finally {
      try {
        await session.db.dropFile(virtualJsonFile);
      } catch {
        // Ignore cleanup failure
      }
    }
  }

  return summaries;
  } finally {
    await fileReader.close();
  }
}
