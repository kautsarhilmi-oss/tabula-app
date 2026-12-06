import { clearQualityAuditCache } from '../profiling/auditQuality';
import { clearProfileCache } from '../profiling/profileTable';
import type { DuckDBSession } from '../types';
import { getBackupTableName, hasTableCleanBackup } from './cleanTable';
import { quoteIdent } from './ingestCSV';

export interface DerivedColumnSpec {
  name: string;
  sqlExpression: string;
}

export interface AddColumnsResult {
  ok: boolean;
  tableName: string;
  addedColumns: string[];
  replacedColumns: string[];
  rowCount: number;
  sampleRows: Array<Record<string, unknown>>;
  message: string;
}

export interface DerivedColumnAuditEntry {
  tableName: string;
  columnName: string;
  sqlExpression: string;
  appliedAt: string;
}

const derivedColumnAuditLog: DerivedColumnAuditEntry[] = [];

export function getDerivedColumnAuditLog(tableName?: string): DerivedColumnAuditEntry[] {
  if (!tableName) return [...derivedColumnAuditLog];
  return derivedColumnAuditLog.filter(
    (entry) => entry.tableName.toLowerCase() === tableName.toLowerCase()
  );
}

export function clearDerivedColumnAuditLog(): void {
  derivedColumnAuditLog.length = 0;
}

const SAFE_COLUMN_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;
const FORBIDDEN_EXPR =
  /;|--|\/\*|\b(DROP|ATTACH|DETACH|COPY|EXPORT|IMPORT|INSTALL|LOAD|INSERT|UPDATE|DELETE|ALTER|CREATE|TRUNCATE|PRAGMA|CALL)\b/i;

/**
 * Materializes derived columns (e.g. CASE WHEN categorization) into a user table.
 * The original table is snapshotted once into the undo backup so the user can
 * restore it with the existing "Kembalikan Semula" button.
 */
export async function addDerivedColumns(
  session: DuckDBSession,
  tableName: string,
  columns: DerivedColumnSpec[]
): Promise<AddColumnsResult> {
  if (columns.length === 0) {
    throw new Error('Tidak ada kolom yang diminta untuk ditambahkan.');
  }

  for (const col of columns) {
    if (!SAFE_COLUMN_NAME.test(col.name)) {
      throw new Error(
        `Nama kolom "${col.name}" tidak valid. Gunakan huruf, angka, dan garis bawah saja.`
      );
    }
    if (!col.sqlExpression.trim() || FORBIDDEN_EXPR.test(col.sqlExpression)) {
      throw new Error(
        `Ekspresi untuk kolom "${col.name}" tidak diizinkan. Gunakan ekspresi SELECT biasa (mis. CASE WHEN ... END).`
      );
    }
  }

  const qTable = quoteIdent(tableName);
  const descRes = await session.conn.query(`DESCRIBE ${qTable};`);
  const existing = new Set(
    (descRes.toArray() as Array<{ column_name?: string }>)
      .map((r) => r.column_name?.toLowerCase())
      .filter((n): n is string => Boolean(n))
  );

  const replaceParts: string[] = [];
  const addParts: string[] = [];
  const replacedColumns: string[] = [];
  const addedColumns: string[] = [];

  for (const col of columns) {
    const expr = `(${col.sqlExpression}) AS ${quoteIdent(col.name)}`;
    if (existing.has(col.name.toLowerCase())) {
      replaceParts.push(expr);
      replacedColumns.push(col.name);
    } else {
      addParts.push(expr);
      addedColumns.push(col.name);
    }
  }

  // Validate the projection first (no side effects) so a bad expression never touches data
  const starPart = replaceParts.length > 0 ? `* REPLACE (${replaceParts.join(', ')})` : '*';
  const projection = [starPart, ...addParts].join(', ');
  await session.conn.query(`SELECT ${projection} FROM ${qTable} LIMIT 1;`);

  if (!(await hasTableCleanBackup(session, tableName))) {
    await session.conn.query(
      `CREATE TABLE ${quoteIdent(getBackupTableName(tableName))} AS SELECT * FROM ${qTable};`
    );
  }

  await session.conn.query(
    `CREATE OR REPLACE TABLE ${qTable} AS SELECT ${projection} FROM ${qTable};`
  );

  clearProfileCache();
  clearQualityAuditCache();

  const appliedAt = new Date().toLocaleString('id-ID');
  for (const col of columns) {
    const existingIdx = derivedColumnAuditLog.findIndex(
      (e) =>
        e.tableName.toLowerCase() === tableName.toLowerCase() &&
        e.columnName.toLowerCase() === col.name.toLowerCase()
    );
    const entry: DerivedColumnAuditEntry = {
      tableName,
      columnName: col.name,
      sqlExpression: col.sqlExpression,
      appliedAt,
    };
    if (existingIdx >= 0) {
      derivedColumnAuditLog[existingIdx] = entry;
    } else {
      derivedColumnAuditLog.push(entry);
    }
  }

  const countRes = await session.conn.query(`SELECT COUNT(*)::INTEGER AS cnt FROM ${qTable};`);
  const rowCount = Number((countRes.toArray()[0] as { cnt?: number } | undefined)?.cnt ?? 0);

  const touched = [...addedColumns, ...replacedColumns].map((c) => quoteIdent(c)).join(', ');
  const sampleRes = await session.conn.query(`SELECT ${touched} FROM ${qTable} LIMIT 5;`);
  const sampleRows = (sampleRes.toArray() as Array<Record<string, unknown>>).map((r) => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(r)) {
      out[k] = typeof v === 'bigint' ? Number(v) : v;
    }
    return out;
  });

  return {
    ok: true,
    tableName,
    addedColumns,
    replacedColumns,
    rowCount,
    sampleRows,
    message: `Kolom berhasil disimpan permanen ke tabel ${tableName}. Unduhan Excel/CSV berikutnya sudah memuat kolom ini. Pengguna dapat membatalkan lewat tombol "Kembalikan Semula".`,
  };
}
