import { clearQualityAuditCache } from '../profiling/auditQuality';
import { clearProfileCache } from '../profiling/profileTable';
import type { ColumnProfile, DuckDBSession, TableSchema } from '../types';
import { quoteIdent } from './ingestCSV';

export const TABULA_BACKUP_PREFIX = '__tabula_backup_';

export interface CleanedColumnSummary {
  name: string;
  filledCount: number;
  fillDisplayValue: string;
  strategyLabel: string;
}

export interface AutoCleanResult {
  tableName: string;
  previousRows: number;
  newRows: number;
  removedDuplicates: number;
  filledNullCells: number;
  affectedColumns: CleanedColumnSummary[];
}

export function getBackupTableName(tableName: string): string {
  return `${TABULA_BACKUP_PREFIX}${tableName}`;
}

function escapeSqlLiteral(val: string): string {
  return val.replace(/'/g, "''");
}

function isIntegerType(dataType: string): boolean {
  const upper = dataType.toUpperCase();
  return (
    upper.includes('INT') &&
    !upper.includes('INTERVAL') &&
    !upper.includes('POINT')
  );
}

function isFloatingNumericType(dataType: string): boolean {
  const upper = dataType.toUpperCase();
  return (
    upper.includes('DOUBLE') ||
    upper.includes('FLOAT') ||
    upper.includes('DECIMAL') ||
    upper.includes('NUMERIC') ||
    upper.includes('REAL')
  );
}

function isBooleanType(dataType: string): boolean {
  return dataType.toUpperCase().includes('BOOL');
}

function isTemporalType(dataType: string): boolean {
  const upper = dataType.toUpperCase();
  return (
    upper.includes('DATE') ||
    upper.includes('TIME') ||
    upper.includes('TIMESTAMP')
  );
}

function buildImputationExpression(col: ColumnProfile): {
  sqlExpr: string;
  fillDisplayValue: string;
  strategyLabel: string;
} | null {
  const qCol = quoteIdent(col.name);

  if (col.nullCount <= 0) {
    return null;
  }

  if (isIntegerType(col.type)) {
    const rawFallback = col.median ?? col.mean ?? 0;
    const rounded = Math.round(rawFallback);
    return {
      sqlExpr: `COALESCE(${qCol}, CAST(${rounded} AS ${col.type})) AS ${qCol}`,
      fillDisplayValue: String(rounded),
      strategyLabel: col.median !== null ? 'nilai tengah (median)' : 'rata-rata',
    };
  }

  if (isFloatingNumericType(col.type)) {
    const fallback = Number((col.median ?? col.mean ?? 0).toFixed(4));
    return {
      sqlExpr: `COALESCE(${qCol}, CAST(${fallback} AS ${col.type})) AS ${qCol}`,
      fillDisplayValue: String(fallback),
      strategyLabel: col.median !== null ? 'nilai tengah (median)' : 'rata-rata',
    };
  }

  if (isBooleanType(col.type)) {
    const topBool =
      String(col.topCategories?.[0]?.value ?? 'false').toLowerCase() === 'true'
        ? 'TRUE'
        : 'FALSE';
    return {
      sqlExpr: `COALESCE(${qCol}, ${topBool}) AS ${qCol}`,
      fillDisplayValue: topBool === 'TRUE' ? 'true' : 'false',
      strategyLabel: 'nilai terbanyak (modus)',
    };
  }

  if (isTemporalType(col.type)) {
    const fallbackTemporal = col.min ?? col.sample[0] ?? null;
    if (fallbackTemporal !== null && fallbackTemporal !== undefined) {
      const literal = escapeSqlLiteral(String(fallbackTemporal));
      return {
        sqlExpr: `COALESCE(${qCol}, TRY_CAST('${literal}' AS ${col.type})) AS ${qCol}`,
        fillDisplayValue: String(fallbackTemporal),
        strategyLabel: 'tanggal referensi terdekat',
      };
    }
    return null;
  }

  // Default: Categorical / Text (VARCHAR)
  const rawMode = col.topCategories?.[0]?.value;
  const hasValidMode =
    rawMode !== null &&
    rawMode !== undefined &&
    String(rawMode).trim().length > 0;
  const fillText = hasValidMode ? String(rawMode).trim() : 'Tidak Diketahui';
  const escaped = escapeSqlLiteral(fillText);

  return {
    sqlExpr: `COALESCE(NULLIF(TRIM(CAST(${qCol} AS VARCHAR)), ''), '${escaped}') AS ${qCol}`,
    fillDisplayValue: fillText,
    strategyLabel: hasValidMode ? 'kategori terbanyak (modus)' : 'label standar',
  };
}

export async function hasTableCleanBackup(
  session: DuckDBSession,
  tableName: string
): Promise<boolean> {
  const backupName = escapeSqlLiteral(getBackupTableName(tableName));
  const res = await session.conn.query(`
    SELECT COUNT(*)::INTEGER AS cnt
    FROM information_schema.tables
    WHERE table_schema = 'main'
      AND table_name = '${backupName}';
  `);
  const row = res.toArray()[0] as { cnt?: number | bigint } | undefined;
  return Number(row?.cnt ?? 0) > 0;
}

export async function cleanTableAutomatically(
  session: DuckDBSession,
  schema: TableSchema
): Promise<AutoCleanResult> {
  const tableName = schema.tableName;
  const quotedTable = quoteIdent(tableName);
  const quotedBackup = quoteIdent(getBackupTableName(tableName));
  const tempDedupName = `__tabula_dedup_tmp_${Date.now()}`;
  const quotedTempDedup = quoteIdent(tempDedupName);

  // 1. Preserve original raw table in memory if no backup exists yet
  const alreadyBackedUp = await hasTableCleanBackup(session, tableName);
  if (!alreadyBackedUp) {
    await session.conn.query(
      `CREATE TABLE ${quotedBackup} AS SELECT * FROM ${quotedTable};`
    );
  }

  const previousRows = schema.rowCount;

  try {
    // 2. Deduplicate exact duplicate rows into a temporary staging table
    await session.conn.query(
      `CREATE TEMP TABLE ${quotedTempDedup} AS SELECT DISTINCT * FROM ${quotedTable};`
    );

    const dedupCountRes = await session.conn.query(
      `SELECT COUNT(*)::INTEGER AS cnt FROM ${quotedTempDedup};`
    );
    const dedupRow = dedupCountRes.toArray()[0] as
      | { cnt?: number | bigint }
      | undefined;
    const newRows = Number(dedupRow?.cnt ?? previousRows);
    const removedDuplicates = Math.max(0, previousRows - newRows);

    // 3. Measure exact remaining NULL cells on the deduplicated rows & build COALESCE expressions
    const selectProjections: string[] = [];
    const affectedColumns: CleanedColumnSummary[] = [];
    let filledNullCells = 0;

    const candidateNullCols = schema.columns
      .map((col, idx) => ({ col, idx, plan: buildImputationExpression(col) }))
      .filter(
        (
          item
        ): item is {
          col: ColumnProfile;
          idx: number;
          plan: NonNullable<ReturnType<typeof buildImputationExpression>>;
        } => item.plan !== null
      );

    const nullCountsAfterDedup = new Map<string, number>();
    if (candidateNullCols.length > 0) {
      const countExprs = candidateNullCols.map(({ col, idx }) => {
        const qCol = quoteIdent(col.name);
        return `COUNT(*) FILTER (WHERE ${qCol} IS NULL)::INTEGER AS n_${idx}`;
      });
      const nullCheckRes = await session.conn.query(
        `SELECT ${countExprs.join(', ')} FROM ${quotedTempDedup};`
      );
      const nullRow = (nullCheckRes.toArray()[0] ?? {}) as Record<
        string,
        unknown
      >;
      for (const { col, idx } of candidateNullCols) {
        nullCountsAfterDedup.set(col.name, Number(nullRow[`n_${idx}`] ?? 0));
      }
    }

    for (const col of schema.columns) {
      const plan = buildImputationExpression(col);
      const remainingNulls = nullCountsAfterDedup.get(col.name) ?? 0;

      if (plan && remainingNulls > 0) {
        selectProjections.push(plan.sqlExpr);
        filledNullCells += remainingNulls;
        affectedColumns.push({
          name: col.name,
          filledCount: remainingNulls,
          fillDisplayValue: plan.fillDisplayValue,
          strategyLabel: plan.strategyLabel,
        });
      } else {
        selectProjections.push(quoteIdent(col.name));
      }
    }

    // 4. Atomically replace user table with cleaned & deduplicated table
    const projectionSql =
      selectProjections.length > 0 ? selectProjections.join(', ') : '*';
    await session.conn.query(
      `CREATE OR REPLACE TABLE ${quotedTable} AS SELECT ${projectionSql} FROM ${quotedTempDedup};`
    );

    clearProfileCache();
    clearQualityAuditCache();

    return {
      tableName,
      previousRows,
      newRows,
      removedDuplicates,
      filledNullCells,
      affectedColumns,
    };
  } finally {
    await session.conn
      .query(`DROP TABLE IF EXISTS ${quotedTempDedup};`)
      .catch(() => {});
  }
}

export async function restoreTableFromBackup(
  session: DuckDBSession,
  tableName: string
): Promise<boolean> {
  const exists = await hasTableCleanBackup(session, tableName);
  if (!exists) {
    return false;
  }

  const quotedTable = quoteIdent(tableName);
  const quotedBackup = quoteIdent(getBackupTableName(tableName));

  await session.conn.query(
    `CREATE OR REPLACE TABLE ${quotedTable} AS SELECT * FROM ${quotedBackup};`
  );
  await session.conn.query(`DROP TABLE IF EXISTS ${quotedBackup};`);

  clearProfileCache();
  clearQualityAuditCache();
  return true;
}

export async function dropTableCleanBackup(
  session: DuckDBSession,
  tableName: string
): Promise<void> {
  const quotedBackup = quoteIdent(getBackupTableName(tableName));
  await session.conn
    .query(`DROP TABLE IF EXISTS ${quotedBackup};`)
    .catch(() => {});
}
