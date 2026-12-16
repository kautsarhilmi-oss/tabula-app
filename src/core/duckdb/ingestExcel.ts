import type { DuckDBSession, ScalarValue, TableSummaryInfo } from '../types';
import { quoteIdent, sanitizeIdentifier } from './ingestCSV';

const EXCEL_BATCH_CHUNK_ROWS = 12_000;

function yieldToBrowserMainThread(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

export async function ingestExcel(
  session: DuckDBSession,
  file: File,
  tablePrefix = '',
  onProgress?: (label: string) => void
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

    const totalRows = normalizedRows.length;
    for (let offset = 0; offset < totalRows; offset += EXCEL_BATCH_CHUNK_ROWS) {
      const end = Math.min(totalRows, offset + EXCEL_BATCH_CHUNK_ROWS);
      const chunk = normalizedRows.slice(offset, end);
      const pct = Math.min(100, Math.round((end / totalRows) * 100));
      onProgress?.(`Memuat ${sheetName} (${pct}%)...`);

      const virtualJsonFile = `__sheet_${Date.now()}_${offset}_${baseTableName}.json`;
      const jsonPayload = JSON.stringify(chunk);
      await session.db.registerFileText(virtualJsonFile, jsonPayload);
      try {
        const escapedFile = virtualJsonFile.replace(/'/g, "''");
        if (offset === 0) {
          await session.conn.query(
            `CREATE OR REPLACE TABLE ${quoteIdent(baseTableName)} AS SELECT * FROM read_json_auto('${escapedFile}');`
          );
        } else {
          await session.conn.query(
            `INSERT INTO ${quoteIdent(baseTableName)} SELECT * FROM read_json_auto('${escapedFile}');`
          );
        }
      } finally {
        try {
          await session.db.dropFile(virtualJsonFile);
        } catch {
          // Ignore cleanup failure
        }
      }

      if (end < totalRows) {
        await yieldToBrowserMainThread();
      }
    }

    const countRes = await session.conn.query(
      `SELECT COUNT(*)::INTEGER AS cnt FROM ${quoteIdent(baseTableName)};`
    );
    const firstRow = countRes.toArray()[0] as { cnt?: number | bigint } | undefined;
    const rowCount = Number(firstRow?.cnt ?? normalizedRows.length);

    summaries.push({
      tableName: baseTableName,
      rowCount,
    });
  }

  return summaries;
  } finally {
    await fileReader.close();
  }
}
