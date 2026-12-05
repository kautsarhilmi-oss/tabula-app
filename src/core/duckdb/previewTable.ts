import type { ColumnProfile, DuckDBSession, RowObject } from '../types';
import { quoteIdent } from './ingestCSV';
import { normalizeScalarValue } from './runSQL';

export interface PreviewTableResult {
  rows: RowObject[];
  totalMatched: number;
}

export async function fetchTablePreviewPage(params: {
  session: DuckDBSession;
  tableName: string;
  columns: ColumnProfile[];
  limit: number;
  offset: number;
  searchQuery?: string;
  sortColumn?: string | null;
  sortDirection?: 'asc' | 'desc';
}): Promise<PreviewTableResult> {
  const {
    session,
    tableName,
    columns,
    limit,
    offset,
    searchQuery = '',
    sortColumn = null,
    sortDirection = 'asc',
  } = params;

  const quotedTable = quoteIdent(tableName);
  const trimmedSearch = searchQuery.trim();

  let whereClause = '';
  if (trimmedSearch.length > 0 && columns.length > 0) {
    const escaped = trimmedSearch.replace(/'/g, "''");
    const conditions = columns.map(
      (c) => `CAST(${quoteIdent(c.name)} AS VARCHAR) ILIKE '%${escaped}%'`
    );
    whereClause = `WHERE ${conditions.join(' OR ')}`;
  }

  let orderClause = '';
  if (sortColumn && columns.some((c) => c.name === sortColumn)) {
    const dir = sortDirection === 'desc' ? 'DESC' : 'ASC';
    orderClause = `ORDER BY ${quoteIdent(sortColumn)} ${dir} NULLS LAST`;
  }

  const countSql = `SELECT COUNT(*)::INTEGER AS cnt FROM ${quotedTable} ${whereClause};`;
  const countRes = await session.conn.query(countSql);
  const countRow = countRes.toArray()[0] as { cnt?: number | bigint } | undefined;
  const totalMatched = Number(countRow?.cnt ?? 0);

  const dataSql = `SELECT * FROM ${quotedTable} ${whereClause} ${orderClause} LIMIT ${Math.max(
    1,
    limit
  )} OFFSET ${Math.max(0, offset)};`;
  const arrowRes = await session.conn.query(dataSql);
  const rawObjects = arrowRes.toArray() as Array<Record<string, unknown>>;

  const rows: RowObject[] = rawObjects.map((rec) => {
    const plain: RowObject = {};
    for (const key of Object.keys(rec)) {
      plain[key] = normalizeScalarValue(rec[key]);
    }
    return plain;
  });

  return { rows, totalMatched };
}
