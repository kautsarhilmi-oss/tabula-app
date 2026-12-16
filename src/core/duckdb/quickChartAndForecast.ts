import type { DuckDBSession } from '../types';
import { quoteIdent } from './ingestCSV';

export interface QuickChartBarItem {
  label: string;
  value: number;
  count: number;
}

export interface QuickChartResult {
  items: QuickChartBarItem[];
  maxValue: number;
}

export interface ForecastPoint {
  period: string;
  value: number;
  isForecast: boolean;
}

export interface LocalForecastResult {
  points: ForecastPoint[];
  slope: number;
  r2: number;
  trendLabel: 'Naik' | 'Turun' | 'Stabil';
}

export interface LocalPivotTableResult {
  rowHeader: string;
  colHeaders: string[];
  rows: Array<{
    rowLabel: string;
    cells: Record<string, number>;
    rowTotal: number;
  }>;
}

export async function runLocalPivotTable(
  session: DuckDBSession,
  tableName: string,
  rowCol: string,
  colCol: string,
  metricCol: string,
  agg: 'SUM' | 'AVG' | 'COUNT'
): Promise<LocalPivotTableResult> {
  const qTable = quoteIdent(tableName);
  const qRow = quoteIdent(rowCol);
  const qCol = quoteIdent(colCol);
  const qMetric = quoteIdent(metricCol);

  const aggExpr =
    agg === 'COUNT'
      ? 'COUNT(*)::DOUBLE'
      : agg === 'SUM'
        ? `COALESCE(SUM(${qMetric}), 0)::DOUBLE`
        : `COALESCE(AVG(${qMetric}), 0)::DOUBLE`;

  const sql = `
    SELECT
      COALESCE(NULLIF(TRIM(CAST(${qRow} AS VARCHAR)), ''), '(kosong)') AS r_lbl,
      COALESCE(NULLIF(TRIM(CAST(${qCol} AS VARCHAR)), ''), '(kosong)') AS c_lbl,
      ROUND(${aggExpr}, 2)::DOUBLE AS val
    FROM ${qTable}
    GROUP BY 1, 2
    ORDER BY 3 DESC
    LIMIT 180;
  `;

  const res = await session.conn.query(sql);
  const raw = res.toArray() as Array<{ r_lbl?: unknown; c_lbl?: unknown; val?: unknown }>;

  const colTotals = new Map<string, number>();
  const rowTotals = new Map<string, number>();
  const matrix = new Map<string, Map<string, number>>();

  for (const item of raw) {
    const rKey = String(item.r_lbl ?? '(kosong)');
    const cKey = String(item.c_lbl ?? '(kosong)');
    const v = Number(item.val ?? 0);
    colTotals.set(cKey, (colTotals.get(cKey) ?? 0) + Math.abs(v));
    rowTotals.set(rKey, (rowTotals.get(rKey) ?? 0) + v);
    let inner = matrix.get(rKey);
    if (!inner) {
      inner = new Map<string, number>();
      matrix.set(rKey, inner);
    }
    inner.set(cKey, v);
  }

  const colHeaders = [...colTotals.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([c]) => c);

  const topRows = [...rowTotals.entries()]
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .slice(0, 12);

  const rows = topRows.map(([rowLabel]) => {
    const inner = matrix.get(rowLabel);
    const cells: Record<string, number> = {};
    let sumAcross = 0;
    for (const c of colHeaders) {
      const val = Number((inner?.get(c) ?? 0).toFixed(2));
      cells[c] = val;
      sumAcross += val;
    }
    return {
      rowLabel,
      cells,
      rowTotal: Number(sumAcross.toFixed(2)),
    };
  });

  return {
    rowHeader: rowCol,
    colHeaders,
    rows,
  };
}

export async function runQuickGroupChart(
  session: DuckDBSession,
  tableName: string,
  groupCol: string,
  metricCol: string,
  agg: 'AVG' | 'SUM'
): Promise<QuickChartResult> {
  const qTable = quoteIdent(tableName);
  const qGroup = quoteIdent(groupCol);
  const qMetric = quoteIdent(metricCol);
  const aggExpr = agg === 'SUM' ? `SUM(${qMetric})` : `AVG(${qMetric})`;

  const sql = `
    SELECT
      COALESCE(NULLIF(TRIM(CAST(${qGroup} AS VARCHAR)), ''), '(kosong)') AS label,
      ROUND(COALESCE(${aggExpr}, 0), 2)::DOUBLE AS val,
      COUNT(*)::INTEGER AS cnt
    FROM ${qTable}
    GROUP BY 1
    ORDER BY val DESC
    LIMIT 8;
  `;

  const res = await session.conn.query(sql);
  const rows = res.toArray() as Array<{
    label?: unknown;
    val?: unknown;
    cnt?: unknown;
  }>;

  const items: QuickChartBarItem[] = rows.map((r) => ({
    label: String(r.label ?? '(kosong)'),
    value: Number(r.val ?? 0),
    count: Number(r.cnt ?? 0),
  }));

  const maxValue = items.reduce(
    (max, item) => (Math.abs(item.value) > max ? Math.abs(item.value) : max),
    0
  );

  return {
    items,
    maxValue: maxValue > 0 ? maxValue : 1,
  };
}

export async function runLocalLinearForecast(
  session: DuckDBSession,
  tableName: string,
  dateCol: string,
  metricCol: string,
  periodsAhead = 3
): Promise<LocalForecastResult | null> {
  const qTable = quoteIdent(tableName);
  const qDate = quoteIdent(dateCol);
  const qMetric = quoteIdent(metricCol);

  const histSql = `
    WITH monthly AS (
      SELECT
        STRFTIME(DATE_TRUNC('month', TRY_CAST(${qDate} AS DATE)), '%Y-%m') AS period,
        ROUND(AVG(${qMetric}), 2)::DOUBLE AS val
      FROM ${qTable}
      WHERE TRY_CAST(${qDate} AS DATE) IS NOT NULL
        AND ${qMetric} IS NOT NULL
      GROUP BY 1
      ORDER BY 1 ASC
    ),
    numbered AS (
      SELECT
        period,
        val,
        ROW_NUMBER() OVER (ORDER BY period ASC)::DOUBLE AS t
      FROM monthly
    )
    SELECT
      period,
      val,
      t,
      REGR_SLOPE(val, t) OVER () AS slope,
      REGR_INTERCEPT(val, t) OVER () AS intercept,
      REGR_R2(val, t) OVER () AS r2
    FROM numbered
    ORDER BY t ASC;
  `;

  const res = await session.conn.query(histSql);
  const rows = res.toArray() as Array<{
    period?: unknown;
    val?: unknown;
    t?: unknown;
    slope?: unknown;
    intercept?: unknown;
    r2?: unknown;
  }>;

  if (rows.length < 2) {
    return null;
  }

  const recentRows = rows.slice(-8);
  const lastRow = rows[rows.length - 1]!;
  const lastT = Number(lastRow.t ?? rows.length);
  const slope = Number(lastRow.slope ?? 0);
  const intercept = Number(lastRow.intercept ?? 0);
  const r2Raw = Number(lastRow.r2 ?? 0);
  const r2 = Number.isFinite(r2Raw) ? Math.max(0, Math.min(1, Number(r2Raw.toFixed(3)))) : 0;

  const points: ForecastPoint[] = recentRows.map((r) => ({
    period: String(r.period ?? ''),
    value: Number(r.val ?? 0),
    isForecast: false,
  }));

  const lastPeriodStr = String(lastRow.period ?? '');
  const [yrStr, moStr] = lastPeriodStr.split('-');
  let year = Number(yrStr ?? 2025);
  let month = Number(moStr ?? 1);

  for (let step = 1; step <= periodsAhead; step += 1) {
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
    const nextPeriod = `${year}-${String(month).padStart(2, '0')}`;
    const predicted = Number((intercept + slope * (lastT + step)).toFixed(2));
    points.push({
      period: nextPeriod,
      value: Math.max(0, predicted),
      isForecast: true,
    });
  }

  const trendLabel: 'Naik' | 'Turun' | 'Stabil' =
    slope > 0.05 ? 'Naik' : slope < -0.05 ? 'Turun' : 'Stabil';

  return {
    points,
    slope: Number(slope.toFixed(2)),
    r2,
    trendLabel,
  };
}
