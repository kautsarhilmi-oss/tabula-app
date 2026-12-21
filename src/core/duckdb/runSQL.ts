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

export function formatTemporalScalar(
  rawVal: unknown,
  temporalKind: 'date' | 'timestamp'
): ScalarValue {
  if (rawVal === null || rawVal === undefined) {
    return null;
  }
  if (rawVal instanceof Date) {
    if (Number.isNaN(rawVal.getTime())) {
      return String(rawVal);
    }
    return temporalKind === 'date'
      ? rawVal.toISOString().slice(0, 10)
      : rawVal.toISOString().replace('T', ' ').slice(0, 19);
  }
  if (typeof rawVal === 'string') {
    const trimmed = rawVal.trim();
    if (/^-?\d{10,17}$/.test(trimmed)) {
      const parsedNum = Number(trimmed);
      if (Number.isFinite(parsedNum)) {
        const epochMs =
          Math.abs(parsedNum) > 1e14 ? Math.round(parsedNum / 1000) : parsedNum;
        const d = new Date(epochMs);
        if (!Number.isNaN(d.getTime())) {
          return temporalKind === 'date'
            ? d.toISOString().slice(0, 10)
            : d.toISOString().replace('T', ' ').slice(0, 19);
        }
      }
    }
    return trimmed;
  }
  const numVal = typeof rawVal === 'bigint' ? Number(rawVal) : rawVal;
  if (typeof numVal === 'number' && Number.isFinite(numVal)) {
    const epochMs =
      Math.abs(numVal) > 1e14
        ? Math.round(numVal / 1000)
        : Math.abs(numVal) > 0 && Math.abs(numVal) < 200_000 && Number.isInteger(numVal)
          ? numVal * 86_400_000
          : numVal;
    const d = new Date(epochMs);
    if (!Number.isNaN(d.getTime())) {
      return temporalKind === 'date'
        ? d.toISOString().slice(0, 10)
        : d.toISOString().replace('T', ' ').slice(0, 19);
    }
  }
  return normalizeScalarValue(rawVal);
}

export function extractArrowRowsNormalized(
  arrowResult: {
    toArray(): unknown[];
    schema?: { fields?: Array<{ name: string; type: unknown }> };
  },
  maxRows?: number
): { rows: RowObject[]; totalRowCount: number } {
  const temporalKindByCol = new Map<string, 'date' | 'timestamp'>();
  const fields = arrowResult.schema?.fields ?? [];
  for (const field of fields) {
    const typeObj = field.type as { typeId?: number } | null | undefined;
    const typeId = typeObj?.typeId;
    const typeStr = String(field.type ?? '');
    // Apache Arrow Type.Date === 8 ('Date32<DAY>' / 'Date64<MILLISECOND>'), Type.Timestamp === 10
    if (typeId === 8 || /^Date(?:32|64|\b|<|_)/i.test(typeStr)) {
      temporalKindByCol.set(field.name, 'date');
    } else if (typeId === 10 || /^Timestamp/i.test(typeStr)) {
      temporalKindByCol.set(field.name, 'timestamp');
    }
  }

  const rawObjects = arrowResult.toArray() as Array<Record<string, unknown>>;
  const totalRowCount = rawObjects.length;
  const sliced = maxRows !== undefined ? rawObjects.slice(0, maxRows) : rawObjects;

  const rows: RowObject[] = sliced.map((record) => {
    const plain: RowObject = {};
    for (const key of Object.keys(record)) {
      const rawVal = record[key];
      const temporalKind = temporalKindByCol.get(key);
      if (temporalKind && rawVal !== null && rawVal !== undefined) {
        plain[key] = formatTemporalScalar(rawVal, temporalKind);
        continue;
      }
      plain[key] = normalizeScalarValue(rawVal);
    }
    return plain;
  });

  return { rows, totalRowCount };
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

  const { rows, totalRowCount } = extractArrowRowsNormalized(arrowResult, maxRows);

  return {
    sql: cleanedSql,
    rows,
    rowCount: totalRowCount,
    returnedRows: rows.length,
    truncated: totalRowCount > maxRows,
  };
}

export async function compareTablesByKey(params: {
  session: DuckDBSession;
  leftTable: string;
  rightTable: string;
  keyColumn: string;
}): Promise<SqlQueryResult> {
  const { session, leftTable, rightTable, keyColumn } = params;
  const available = await Promise.all([leftTable, rightTable].map(async (table) => {
    const result = await session.conn.query(`DESCRIBE SELECT * FROM ${quoteTable(table)};`);
    return (result.toArray() as Array<{ column_name?: string }>).map((column) => column.column_name ?? '');
  }));
  if (!available[0]?.includes(keyColumn) || !available[1]?.includes(keyColumn)) throw new Error(`Kolom kunci "${keyColumn}" harus tersedia di kedua tabel.`);
  const quote = (value: string): string => `"${value.replace(/"/g, '""')}"`;
  const lTable = quote(leftTable); const rTable = quote(rightTable); const key = quote(keyColumn);
  for (const table of [leftTable, rightTable]) {
    const keyStats = await session.conn.query(`SELECT COUNT(*) FILTER (WHERE ${key} IS NULL) AS nulls, COUNT(*) - COUNT(DISTINCT ${key}) FILTER (WHERE ${key} IS NOT NULL) AS duplicates FROM ${quote(table)};`);
    const [stats] = keyStats.toArray() as Array<{ nulls?: number | bigint; duplicates?: number | bigint }>;
    if (Number(stats?.nulls ?? 0) > 0 || Number(stats?.duplicates ?? 0) > 0) {
      throw new Error(`Kolom kunci "${keyColumn}" pada tabel "${table}" harus unik dan tidak kosong agar perbandingan tidak menggandakan baris.`);
    }
  }
  const leftCols = available[0] ?? []; const rightCols = available[1] ?? [];
  const common = leftCols.filter((name) => name !== keyColumn && rightCols.includes(name));
  const fields = common.flatMap((name) => [
    `l.${quote(name)} AS ${quote(`left_${name}`)}`,
    `r.${quote(name)} AS ${quote(`right_${name}`)}`,
    `CASE WHEN l.${quote(name)} IS NOT DISTINCT FROM r.${quote(name)} THEN FALSE ELSE TRUE END AS ${quote(`changed_${name}`)}`,
  ]);
  const sql = `SELECT COALESCE(l.${key}, r.${key}) AS ${quote(keyColumn)}, CASE WHEN l.${key} IS NULL THEN 'only_right' WHEN r.${key} IS NULL THEN 'only_left' WHEN ${common.length ? common.map((name) => `l.${quote(name)} IS DISTINCT FROM r.${quote(name)}`).join(' OR ') : 'FALSE'} THEN 'changed' ELSE 'same' END AS _comparison_status${fields.length ? `, ${fields.join(', ')}` : ''} FROM ${lTable} l FULL OUTER JOIN ${rTable} r ON l.${key} = r.${key} LIMIT 200;`;
  return runSQL(session, sql, 200);
}

function quoteTable(table: string): string { return `"${table.replace(/"/g, '""')}"`; }
