import { quoteIdent } from '../duckdb/ingestCSV';
import { runSQL } from '../duckdb/runSQL';
import type { ColumnProfile, DuckDBSession, RowObject, TableSchema } from '../types';

export type WidgetType = 'kpi' | 'bar' | 'line' | 'pie' | 'table';
export type AggregationOp = 'COUNT' | 'SUM' | 'AVG' | 'MEDIAN' | 'MIN' | 'MAX';
export type WidgetSpan = 'half' | 'full';

export interface DashboardWidgetConfig {
  id: string;
  title: string;
  type: WidgetType;
  dimensionColumn?: string;
  metricColumn?: string;
  aggregation: AggregationOp;
  limit?: number;
  span?: WidgetSpan;
  accentColor?: string;
  subtitle?: string;
  targetValue?: number;
  targetDirection?: 'higher' | 'lower';
}

export interface WorkspaceBranding {
  companyName: string;
  reportSubtitle: string;
  accentColor: string;
  badgeText: string;
}

export interface DashboardConfig {
  version: 1;
  title: string;
  tableName: string;
  slicerColumns: string[];
  widgets: DashboardWidgetConfig[];
  updatedAt: string;
}

export interface DashboardChartPoint {
  label: string;
  value: number;
}

export interface DashboardWidgetResult {
  widgetId: string;
  kpiValue?: number | null;
  kpiFormatted?: string;
  series?: DashboardChartPoint[];
  tableRows?: RowObject[];
  tableColumns?: string[];
  durationMs: number;
  error?: string;
}

export type ActiveSlicers = Record<string, string[]>;

export const DEFAULT_BRANDING: WorkspaceBranding = {
  companyName: 'Tabula BI',
  reportSubtitle: 'Executive Privacy-Preserving Analytics',
  accentColor: '#2563eb',
  badgeText: '100% Lokal & Terverifikasi',
};

function escapeSqlLiteral(val: string): string {
  return `'${val.replace(/'/g, "''")}'`;
}

export function buildWhereClauseFromSlicers(
  slicers: ActiveSlicers,
  allowedColumns?: Set<string>
): string {
  const predicates: string[] = [];

  for (const [colName, rawValues] of Object.entries(slicers)) {
    if (!colName || !Array.isArray(rawValues) || rawValues.length === 0) {
      continue;
    }
    if (allowedColumns && !allowedColumns.has(colName)) {
      continue;
    }
    const cleaned = rawValues.map((v) => v.trim()).filter((v) => v.length > 0);
    if (cleaned.length === 0) continue;

    const inList = cleaned.map(escapeSqlLiteral).join(', ');
    predicates.push(`CAST(${quoteIdent(colName)} AS VARCHAR) IN (${inList})`);
  }

  return predicates.length > 0 ? `WHERE ${predicates.join(' AND ')}` : '';
}

function isNumericCol(col: ColumnProfile): boolean {
  return (
    col.mean !== null &&
    col.name.toLowerCase() !== 'id' &&
    !col.name.toLowerCase().endsWith('_id') &&
    !col.name.toLowerCase().startsWith('unnamed')
  );
}

function isDateCol(col: ColumnProfile): boolean {
  return (
    /date|timestamp|time/i.test(col.type) ||
    /(tanggal|date|tgl|bulan|month|tahun|year|waktu)/i.test(col.name)
  );
}

function isSlicerCandidate(col: ColumnProfile): boolean {
  return (
    !col.isPiiProtected &&
    Boolean(col.topCategories) &&
    (col.topCategories?.length ?? 0) >= 2 &&
    (col.topCategories?.length ?? 0) <= 15 &&
    col.distinctCount >= 2 &&
    col.distinctCount <= 30
  );
}

export function formatCompactNumber(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return '—';
  }
  const abs = Math.abs(val);
  if (abs >= 1_000_000_000) {
    return `${(val / 1_000_000_000).toLocaleString('id-ID', { maximumFractionDigits: 2 })} M`;
  }
  if (abs >= 1_000_000) {
    return `${(val / 1_000_000).toLocaleString('id-ID', { maximumFractionDigits: 2 })} Jt`;
  }
  if (Number.isInteger(val)) {
    return val.toLocaleString('id-ID');
  }
  return val.toLocaleString('id-ID', { maximumFractionDigits: 2 });
}

export function buildAutoDashboardConfig(schema: TableSchema): DashboardConfig {
  const cols = schema.columns;
  const numericCols = cols.filter(isNumericCol);
  const categoricalCols = cols.filter(isSlicerCandidate);
  const dateCols = cols.filter(isDateCol);

  const primaryNum =
    numericCols.find((c) => /spend|revenue|sales|tagihan|penjualan|total|amount|harga|omzet|nilai|score|skor/i.test(c.name)) ??
    numericCols[0];
  const secondaryNum =
    numericCols.find((c) => c.name !== primaryNum?.name && /satisfaction|kepuasan|delay|respon|risk|ipk|komplain|ticket/i.test(c.name)) ??
    numericCols.find((c) => c.name !== primaryNum?.name);
  const thirdNum = numericCols.find(
    (c) => c.name !== primaryNum?.name && c.name !== secondaryNum?.name
  );

  const primaryCat = categoricalCols[0];
  const secondaryCat = categoricalCols[1] ?? categoricalCols[0];
  const dateCol = dateCols[0];

  const widgets: DashboardWidgetConfig[] = [
    {
      id: 'kpi_total_rows',
      title: 'Total Rekaman',
      type: 'kpi',
      aggregation: 'COUNT',
      subtitle: `Baris aktif pada ${schema.tableName}`,
      accentColor: '#2563eb',
    },
  ];

  if (primaryNum) {
    const preferSum = /spend|revenue|sales|tagihan|penjualan|total|amount|harga|omzet|unit|komplain|ticket/i.test(
      primaryNum.name
    );
    widgets.push({
      id: 'kpi_primary_num',
      title: preferSum ? `Total ${primaryNum.name}` : `Rata-rata ${primaryNum.name}`,
      type: 'kpi',
      metricColumn: primaryNum.name,
      aggregation: preferSum ? 'SUM' : 'AVG',
      subtitle: preferSum ? 'Akumulasi terfilter' : 'Mean aktif',
      accentColor: '#0d9488',
    });
  }

  if (secondaryNum) {
    const isSkewed = secondaryNum.distributionShape === 'highly_skewed';
    widgets.push({
      id: 'kpi_secondary_num',
      title: isSkewed ? `Median ${secondaryNum.name}` : `Rata-rata ${secondaryNum.name}`,
      type: 'kpi',
      metricColumn: secondaryNum.name,
      aggregation: isSkewed ? 'MEDIAN' : 'AVG',
      subtitle: isSkewed ? 'Estimator tahan outlier' : 'Rata-rata aktif',
      accentColor: '#4f46e5',
    });
  }

  if (thirdNum) {
    widgets.push({
      id: 'kpi_third_num',
      title: `Rata-rata ${thirdNum.name}`,
      type: 'kpi',
      metricColumn: thirdNum.name,
      aggregation: 'AVG',
      subtitle: 'Metrik pembanding',
      accentColor: '#d97706',
    });
  }

  if (primaryCat) {
    widgets.push({
      id: 'chart_bar_primary',
      title: primaryNum
        ? `${primaryNum.name} per ${primaryCat.name}`
        : `Distribusi ${primaryCat.name}`,
      type: 'bar',
      dimensionColumn: primaryCat.name,
      metricColumn: primaryNum?.name,
      aggregation: primaryNum ? 'AVG' : 'COUNT',
      limit: 10,
      span: 'half',
    });
  }

  if (secondaryCat) {
    widgets.push({
      id: 'chart_pie_share',
      title: `Proporsi ${secondaryCat.name}`,
      type: 'pie',
      dimensionColumn: secondaryCat.name,
      aggregation: 'COUNT',
      limit: 8,
      span: 'half',
    });
  }

  if (dateCol && primaryNum) {
    widgets.push({
      id: 'chart_line_trend',
      title: `Tren ${primaryNum.name} berdasarkan ${dateCol.name}`,
      type: 'line',
      dimensionColumn: dateCol.name,
      metricColumn: primaryNum.name,
      aggregation: 'AVG',
      limit: 18,
      span: 'full',
    });
  } else if (primaryCat && secondaryNum) {
    widgets.push({
      id: 'chart_bar_secondary',
      title: `Perbandingan ${secondaryNum.name} per ${primaryCat.name}`,
      type: 'bar',
      dimensionColumn: primaryCat.name,
      metricColumn: secondaryNum.name,
      aggregation: 'MEDIAN',
      limit: 10,
      span: 'full',
    });
  }

  widgets.push({
    id: 'table_summary_top',
    title: primaryCat ? `Ringkasan Teratas per ${primaryCat.name}` : `Pratinjau 10 Baris Teratas`,
    type: 'table',
    dimensionColumn: primaryCat?.name,
    metricColumn: primaryNum?.name,
    aggregation: primaryNum ? 'AVG' : 'COUNT',
    limit: 10,
    span: 'full',
  });

  return {
    version: 1,
    title: `Dashboard Eksekutif — ${schema.tableName}`,
    tableName: schema.tableName,
    slicerColumns: categoricalCols.slice(0, 4).map((c) => c.name),
    widgets,
    updatedAt: new Date().toISOString(),
  };
}

function buildMetricSqlExpr(op: AggregationOp, metricColumn?: string): string {
  if (op === 'COUNT' || !metricColumn) {
    return 'COUNT(*)::DOUBLE';
  }
  const qCol = quoteIdent(metricColumn);
  switch (op) {
    case 'SUM':
      return `SUM(TRY_CAST(${qCol} AS DOUBLE))`;
    case 'AVG':
      return `AVG(TRY_CAST(${qCol} AS DOUBLE))`;
    case 'MEDIAN':
      return `MEDIAN(TRY_CAST(${qCol} AS DOUBLE))`;
    case 'MIN':
      return `MIN(TRY_CAST(${qCol} AS DOUBLE))`;
    case 'MAX':
      return `MAX(TRY_CAST(${qCol} AS DOUBLE))`;
    default:
      return 'COUNT(*)::DOUBLE';
  }
}

export async function executeDashboardWidgetQuery(
  session: DuckDBSession,
  tableName: string,
  widget: DashboardWidgetConfig,
  slicers: ActiveSlicers,
  allowedColumns?: Set<string>
): Promise<DashboardWidgetResult> {
  const t0 = performance.now();
  const qTable = quoteIdent(tableName);
  const whereClause = buildWhereClauseFromSlicers(slicers, allowedColumns);

  try {
    if (widget.type === 'kpi') {
      const expr = buildMetricSqlExpr(widget.aggregation, widget.metricColumn);
      const sql = `SELECT ${expr} AS val FROM ${qTable} ${whereClause}`;
      const res = await runSQL(session, sql);
      const rawVal = res.rows[0]?.val;
      const numVal = rawVal === null || rawVal === undefined ? null : Number(rawVal);
      return {
        widgetId: widget.id,
        kpiValue: Number.isFinite(numVal) ? numVal : null,
        kpiFormatted: formatCompactNumber(Number.isFinite(numVal) ? numVal : null),
        durationMs: Math.max(1, Math.round(performance.now() - t0)),
      };
    }

    if (widget.type === 'table') {
      const lim = Math.min(50, Math.max(3, widget.limit ?? 10));
      if (widget.dimensionColumn) {
        const qDim = quoteIdent(widget.dimensionColumn);
        const metricExpr = widget.metricColumn
          ? `, ROUND(${buildMetricSqlExpr(widget.aggregation, widget.metricColumn)}, 2) AS ${quoteIdent(`${widget.aggregation} ${widget.metricColumn}`)}`
          : '';
        const sql = `SELECT COALESCE(CAST(${qDim} AS VARCHAR), '(Kosong)') AS ${qDim}, COUNT(*)::BIGINT AS "Jumlah Baris"${metricExpr} FROM ${qTable} ${whereClause} GROUP BY 1 ORDER BY 2 DESC LIMIT ${lim}`;
        const res = await runSQL(session, sql);
        return {
          widgetId: widget.id,
          tableRows: res.rows,
          tableColumns: Object.keys(res.rows[0] ?? {}),
          durationMs: Math.max(1, Math.round(performance.now() - t0)),
        };
      }
      const sql = `SELECT * FROM ${qTable} ${whereClause} LIMIT ${lim}`;
      const res = await runSQL(session, sql);
      return {
        widgetId: widget.id,
        tableRows: res.rows,
        tableColumns: Object.keys(res.rows[0] ?? {}),
        durationMs: Math.max(1, Math.round(performance.now() - t0)),
      };
    }

    // bar / line / pie
    const dimCol = widget.dimensionColumn;
    if (!dimCol) {
      return {
        widgetId: widget.id,
        series: [],
        durationMs: 1,
        error: 'Kolom dimensi belum dipilih.',
      };
    }
    const qDim = quoteIdent(dimCol);
    const expr = buildMetricSqlExpr(widget.aggregation, widget.metricColumn);
    const lim = Math.min(30, Math.max(2, widget.limit ?? 10));
    const orderSql = widget.type === 'line' ? 'ORDER BY 1 ASC' : 'ORDER BY 2 DESC';

    const dimExpr =
      widget.type === 'line'
        ? `COALESCE(SUBSTR(CAST(${qDim} AS VARCHAR), 1, 7), '(Kosong)')`
        : `COALESCE(CAST(${qDim} AS VARCHAR), '(Kosong)')`;

    const sql = `SELECT ${dimExpr} AS label, ROUND(${expr}, 2) AS val FROM ${qTable} ${whereClause} GROUP BY 1 HAVING val IS NOT NULL ${orderSql} LIMIT ${lim}`;
    const res = await runSQL(session, sql);
    const series: DashboardChartPoint[] = res.rows.map((r) => ({
      label: String(r.label ?? '(Kosong)'),
      value: Number(r.val ?? 0),
    }));

    return {
      widgetId: widget.id,
      series,
      durationMs: Math.max(1, Math.round(performance.now() - t0)),
    };
  } catch (err: unknown) {
    return {
      widgetId: widget.id,
      durationMs: Math.max(1, Math.round(performance.now() - t0)),
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function fetchSlicerDistinctValues(
  session: DuckDBSession,
  tableName: string,
  columnName: string,
  maxValues = 25
): Promise<string[]> {
  try {
    const qTable = quoteIdent(tableName);
    const qCol = quoteIdent(columnName);
    const sql = `SELECT CAST(${qCol} AS VARCHAR) AS v, COUNT(*) AS c FROM ${qTable} WHERE ${qCol} IS NOT NULL GROUP BY 1 ORDER BY c DESC LIMIT ${maxValues}`;
    const res = await runSQL(session, sql);
    return res.rows
      .map((r) => String(r.v ?? '').trim())
      .filter((s) => s.length > 0);
  } catch {
    return [];
  }
}

export function exportDashboardTemplateJson(
  config: DashboardConfig,
  branding: WorkspaceBranding
): string {
  return JSON.stringify({ format: 'tabula-bi-template', version: 1, branding, dashboard: config }, null, 2);
}

export function parseDashboardTemplateJson(
  rawJson: string
): { dashboard: DashboardConfig; branding?: WorkspaceBranding } | null {
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    const candidate = (parsed.dashboard ?? parsed) as Partial<DashboardConfig>;
    if (
      !candidate ||
      typeof candidate.title !== 'string' ||
      !Array.isArray(candidate.widgets)
    ) {
      return null;
    }
    const dashboard: DashboardConfig = {
      version: 1,
      title: candidate.title,
      tableName: typeof candidate.tableName === 'string' ? candidate.tableName : '',
      slicerColumns: Array.isArray(candidate.slicerColumns)
        ? candidate.slicerColumns.filter((c): c is string => typeof c === 'string')
        : [],
      widgets: candidate.widgets.filter(
        (w): w is DashboardWidgetConfig =>
          Boolean(w) && typeof w.id === 'string' && typeof w.title === 'string' && typeof w.type === 'string'
      ),
      updatedAt: new Date().toISOString(),
    };
    const branding =
      parsed.branding && typeof parsed.branding === 'object'
        ? { ...DEFAULT_BRANDING, ...(parsed.branding as Partial<WorkspaceBranding>) }
        : undefined;
    return { dashboard, branding };
  } catch {
    return null;
  }
}

function escapeHtml(raw: string): string {
  return raw.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      case "'":
        return '&#39;';
      default:
        return ch;
    }
  });
}

export function buildBrandedDashboardPrintHtml(params: {
  config: DashboardConfig;
  results: Record<string, DashboardWidgetResult>;
  slicers: ActiveSlicers;
  branding: WorkspaceBranding;
}): string {
  const { config, results, slicers, branding } = params;
  const accent = branding.accentColor || '#2563eb';
  const activeFilterSummary = Object.entries(slicers)
    .filter(([, vals]) => vals.length > 0)
    .map(([col, vals]) => `${col}: ${vals.join(', ')}`)
    .join(' · ');

  const kpiWidgets = config.widgets.filter((w) => w.type === 'kpi');
  const otherWidgets = config.widgets.filter((w) => w.type !== 'kpi');

  const kpiHtml = kpiWidgets
    .map((w) => {
      const res = results[w.id];
      return `<div class="kpi-card" style="border-top:3px solid ${escapeHtml(w.accentColor || accent)}">
        <div class="kpi-label">${escapeHtml(w.title)}</div>
        <div class="kpi-value">${escapeHtml(res?.kpiFormatted ?? '—')}</div>
        ${w.subtitle ? `<div class="kpi-sub">${escapeHtml(w.subtitle)}</div>` : ''}
      </div>`;
    })
    .join('');

  const visualsHtml = otherWidgets
    .map((w) => {
      const res = results[w.id];
      if (w.type === 'table' && res?.tableRows && res.tableColumns) {
        const th = res.tableColumns.map((c) => `<th>${escapeHtml(c)}</th>`).join('');
        const tr = res.tableRows
          .map(
            (r) =>
              `<tr>${res.tableColumns!
                .map((c) => `<td>${escapeHtml(String(r[c] ?? '—'))}</td>`)
                .join('')}</tr>`
          )
          .join('');
        return `<section class="panel full"><h3>${escapeHtml(w.title)}</h3><table><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></section>`;
      }

      const series = res?.series ?? [];
      const maxVal = Math.max(...series.map((s) => Math.abs(s.value)), 1);
      const bars = series
        .map((pt) => {
          const pct = Math.max(2, Math.round((Math.abs(pt.value) / maxVal) * 100));
          return `<div class="bar-row">
            <span class="bar-lbl">${escapeHtml(pt.label)}</span>
            <div class="bar-track"><div class="bar-fill" style="width:${pct}%;background:${escapeHtml(accent)}"></div></div>
            <span class="bar-val">${escapeHtml(formatCompactNumber(pt.value))}</span>
          </div>`;
        })
        .join('');
      return `<section class="panel ${w.span === 'full' ? 'full' : ''}"><h3>${escapeHtml(w.title)}</h3>${bars || '<p class="muted">Tidak ada data pada filter ini.</p>'}</section>`;
    })
    .join('');

  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(branding.companyName)} — ${escapeHtml(config.title)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; background: #f8fafc; margin: 0; padding: 20px; }
    .wrap { max-width: 980px; margin: 0 auto; background: #fff; padding: 26px; border-radius: 12px; border: 1px solid #e2e8f0; }
    .toolbar { max-width: 980px; margin: 0 auto 12px; display: flex; justify-content: space-between; align-items: center; }
    .btn { background: ${escapeHtml(accent)}; color: #fff; border: none; padding: 8px 16px; border-radius: 7px; font-weight: 600; cursor: pointer; }
    header { border-bottom: 2px solid ${escapeHtml(accent)}; padding-bottom: 14px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; flex-wrap: wrap; }
    .company { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: ${escapeHtml(accent)}; }
    h1 { margin: 4px 0 4px; font-size: 21px; }
    .meta { font-size: 12px; color: #475569; }
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin-bottom: 20px; }
    .kpi-card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; }
    .kpi-label { font-size: 11.5px; color: #475569; font-weight: 600; }
    .kpi-value { font-size: 22px; font-weight: 700; margin-top: 4px; color: #0f172a; }
    .kpi-sub { font-size: 11px; color: #64748b; margin-top: 2px; }
    .viz-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 14px; }
    .panel { border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; page-break-inside: avoid; }
    .panel.full { grid-column: 1 / -1; }
    h3 { margin: 0 0 10px; font-size: 14px; color: #0f172a; }
    .bar-row { display: grid; grid-template-columns: 140px 1fr 72px; align-items: center; gap: 8px; margin-bottom: 7px; font-size: 12px; }
    .bar-lbl { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #334155; }
    .bar-track { height: 10px; background: #e2e8f0; border-radius: 999px; overflow: hidden; }
    .bar-fill { height: 100%; border-radius: 999px; }
    .bar-val { text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { text-align: left; padding: 7px 9px; border-bottom: 1px solid #e2e8f0; }
    th { background: #f1f5f9; font-weight: 600; }
    .muted { color: #64748b; font-size: 12px; }
    @media print { .no-print { display: none !important; } body { background: #fff; padding: 0; } .wrap { border: none; padding: 0; } }
  </style>
</head>
<body>
  <div class="toolbar no-print">
    <span class="meta">${escapeHtml(branding.badgeText)}</span>
    <button class="btn" onclick="window.print()">Cetak / Simpan PDF Dashboard</button>
  </div>
  <div class="wrap">
    <header>
      <div>
        <div class="company">${escapeHtml(branding.companyName)} · ${escapeHtml(branding.reportSubtitle)}</div>
        <h1>${escapeHtml(config.title)}</h1>
        <div class="meta">Tabel: <strong>${escapeHtml(config.tableName)}</strong>${activeFilterSummary ? ` · Filter Aktif: ${escapeHtml(activeFilterSummary)}` : ' · Semua Data'}</div>
      </div>
      <div class="meta">${escapeHtml(new Date().toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short' }))}</div>
    </header>
    <div class="kpi-grid">${kpiHtml}</div>
    <div class="viz-grid">${visualsHtml}</div>
  </div>
</body>
</html>`;
}
