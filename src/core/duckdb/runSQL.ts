import { MAX_SQL_ROWS } from '../constants';
import { clearQualityAuditCache } from '../profiling/auditQuality';
import { clearProfileCache } from '../profiling/profileTable';
import type { DuckDBSession, RowObject, ScalarValue, SqlQueryResult } from '../types';

const FORBIDDEN_SQL_PREFIX = /^\s*(?:ATTACH|DETACH|COPY|EXPORT|IMPORT|INSTALL|LOAD)\b/i;
const MUTATING_SQL_PREFIX = /^\s*(?:CREATE|ALTER|UPDATE|INSERT|DELETE|DROP|REPLACE|TRUNCATE)\b/i;

export function validateReadOnlySQL(sql: string): void {
  const withoutComments = sql
    .replace(/--.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .trim();

  if (!withoutComments) {
    throw new Error('SQL query cannot be empty.');
  }

  const statements = withoutComments
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  for (const stmt of statements) {
    if (FORBIDDEN_SQL_PREFIX.test(stmt)) {
      throw new Error(
        'SQL Guardrail Blocked: External file/extension commands (ATTACH, COPY, EXPORT, INSTALL, LOAD) are not permitted.'
      );
    }
  }
}

export function normalizeScalarValue(value: unknown): ScalarValue {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'string' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : String(value);
  }
  if (typeof value === 'bigint') {
    const asNumber = Number(value);
    return Number.isSafeInteger(asNumber) ? asNumber : value.toString();
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (value instanceof Uint8Array) {
    return `[Uint8Array(${value.byteLength})]`;
  }
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value, (_k, v: unknown) =>
        typeof v === 'bigint' ? v.toString() : v
      );
    } catch {
      return String(value);
    }
  }
  return String(value);
}

export async function runSQL(
  session: DuckDBSession,
  sql: string,
  maxRows: number = MAX_SQL_ROWS
): Promise<SqlQueryResult> {
  const cleanedSql = sql.trim();
  validateReadOnlySQL(cleanedSql);

  const isMutating = cleanedSql
    .split(';')
    .some((stmt) => MUTATING_SQL_PREFIX.test(stmt.trim()));

  const arrowResult = await session.conn.query(cleanedSql);

  if (isMutating) {
    clearProfileCache();
    clearQualityAuditCache();
  }

  const rawObjects = arrowResult.toArray() as Array<Record<string, unknown>>;
  const totalRowCount = rawObjects.length;
  const sliced = rawObjects.slice(0, maxRows);

  const rows: RowObject[] = sliced.map((record) => {
    const plain: RowObject = {};
    const keys = Object.keys(record);
    for (const key of keys) {
      plain[key] = normalizeScalarValue(record[key]);
    }
    return plain;
  });

  return {
    sql: cleanedSql,
    rows,
    rowCount: totalRowCount,
    returnedRows: rows.length,
    truncated: totalRowCount > maxRows,
  };
}
