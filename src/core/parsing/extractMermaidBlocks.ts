import type { MermaidBlockMatch } from '../types';

export interface ParsedChartExportRow {
  Judul_Grafik: string;
  Tipe_Grafik: string;
  Kategori: string;
  Nilai: number;
  Persentase_Pct: number;
  Visual_Bar_Excel: string;
}

export interface ParsedMermaidChartData {
  title: string;
  chartType: string;
  rows: ParsedChartExportRow[];
}

export type ExcelExportCell = string | number | boolean | Date | null | { value: string | number | boolean | Date | null; formula?: string };

export interface ExcelExportSheet {
  name: string;
  rows: ExcelExportCell[][];
  columnWidths?: number[];
}

export function normalizeExcelSheetName(rawName: string, existing: string[] = []): string {
  const base = rawName.replace(/[:\\/?*\[\]]/g, '_').replace(/^'+|'+$/g, '').slice(0, 31) || 'Sheet';
  let candidate = base;
  let suffix = 2;
  while (existing.includes(candidate)) {
    const tail = `_${suffix++}`;
    candidate = `${base.slice(0, 31 - tail.length)}${tail}`;
  }
  return candidate;
}

export async function createExcelWorkbookBlob(sheets: ExcelExportSheet[], fileName: string): Promise<Blob> {
  const { SheetWriter } = await import('@xlsxflow/core');
  const writer = new SheetWriter({ properties: { creator: 'Tabula', title: fileName } });
  const usedNames: string[] = [];
  for (const sheet of sheets) {
    const name = normalizeExcelSheetName(sheet.name, usedNames);
    usedNames.push(name);
    writer.addSheet(name, sheet.rows, {
      columnWidths: sheet.columnWidths,
      freezePanes: { row: 1, col: 0 },
    });
  }
  return new Response(writer.write()).blob();
}

export async function downloadExcelWorkbook(sheets: ExcelExportSheet[], fileName: string): Promise<void> {
  const blob = await createExcelWorkbookBlob(sheets, fileName);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function objectRowsToExcelRows(rows: Array<Record<string, unknown>>): { headers: string[]; rows: ExcelExportCell[][] } {
  const headers = Object.keys(rows[0] ?? {});
  const values = rows.map((row) => headers.map((header): ExcelExportCell => {
    const value = row[header];
    if (value === null || value === undefined) return null;
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || value instanceof Date) return value;
    return String(value);
  }));
  return { headers, rows: [headers, ...values] };
}

function buildVisualBar(value: number, maxVal: number, pct: number): string {
  const safeMax = maxVal > 0 ? maxVal : 1;
  const ratio = Math.max(0, Math.min(1, Math.abs(value) / safeMax));
  const filledCount = Math.round(ratio * 18);
  const emptyCount = Math.max(0, 18 - filledCount);
  const barStr = `${'█'.repeat(filledCount)}${'░'.repeat(emptyCount)}`;
  return `${barStr} (${pct.toFixed(1)}%)`;
}

export function parseMermaidChartToRows(code: string): ParsedMermaidChartData {
  const lines = code
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let title = 'Grafik Analisis Data';
  for (const line of lines) {
    const titleMatch = line.match(/^title\s+"([^"]+)"/i) ?? line.match(/^title\s+(.+)$/i);
    if (titleMatch && titleMatch[1]) {
      title = titleMatch[1].replace(/^"|"$/g, '').trim();
      break;
    }
  }

  // Case 1: xychart-beta (Bar / Line chart)
  if (/^xychart/i.test(code) || /\bx-axis\s*\[/i.test(code)) {
    const xMatch = code.match(/x-axis\s*\[([\s\S]*?)\]/i);
    const barMatch = code.match(/\bbar\s*\[([\s\S]*?)\]/i);
    const lineMatch = code.match(/\bline\s*\[([\s\S]*?)\]/i);
    const dataRaw = barMatch?.[1] ?? lineMatch?.[1] ?? '';
    const chartType = barMatch ? 'Bar Chart' : lineMatch ? 'Line Chart' : 'XY Chart';

    const categories: string[] = [];
    if (xMatch && xMatch[1]) {
      const catRegex = /"([^"]+)"|([^,\s[\]]+)/g;
      let cm: RegExpExecArray | null = catRegex.exec(xMatch[1]);
      while (cm !== null) {
        const val = (cm[1] ?? cm[2] ?? '').trim();
        if (val) categories.push(val);
        cm = catRegex.exec(xMatch[1]);
      }
    }

    const values: number[] = dataRaw
      .split(',')
      .map((v) => Number(v.trim().replace(/,/g, '')))
      .filter((n) => Number.isFinite(n));

    const totalAbs = values.reduce((acc, v) => acc + Math.abs(v), 0);
    const maxAbs = values.reduce((acc, v) => Math.max(acc, Math.abs(v)), 0);

    const rows: ParsedChartExportRow[] = values.map((val, idx) => {
      const cat = categories[idx] ?? `Item ${idx + 1}`;
      const pct = totalAbs > 0 ? Number(((Math.abs(val) / totalAbs) * 100).toFixed(2)) : 0;
      return {
        Judul_Grafik: title,
        Tipe_Grafik: chartType,
        Kategori: cat,
        Nilai: val,
        Persentase_Pct: pct,
        Visual_Bar_Excel: buildVisualBar(val, maxAbs, pct),
      };
    });

    return { title, chartType, rows };
  }

  // Case 2: Pie Chart
  if (/^pie\b/i.test(code)) {
    const rawSlices: Array<{ label: string; value: number }> = [];
    for (const line of lines) {
      const sliceMatch = line.match(/^"([^"]+)"\s*:\s*([-+]?[\d,]+(?:\.\d+)?)/);
      if (sliceMatch) {
        const label = (sliceMatch[1] ?? '').trim();
        const val = Number((sliceMatch[2] ?? '0').replace(/,/g, ''));
        if (Number.isFinite(val)) {
          rawSlices.push({ label, value: val });
        }
      }
    }

    const total = rawSlices.reduce((acc, s) => acc + Math.abs(s.value), 0);
    const maxVal = rawSlices.reduce((acc, s) => Math.max(acc, Math.abs(s.value)), 0);

    const rows: ParsedChartExportRow[] = rawSlices.map((s) => {
      const pct = total > 0 ? Number(((Math.abs(s.value) / total) * 100).toFixed(2)) : 0;
      return {
        Judul_Grafik: title,
        Tipe_Grafik: 'Pie Chart',
        Kategori: s.label,
        Nilai: s.value,
        Persentase_Pct: pct,
        Visual_Bar_Excel: buildVisualBar(s.value, maxVal, pct),
      };
    });

    return { title, chartType: 'Pie Chart', rows };
  }

  return { title, chartType: 'Diagram', rows: [] };
}

export function downloadChartRowsAsCsv(code: string): void {
  const parsed = parseMermaidChartToRows(code);
  if (parsed.rows.length === 0) return;

  const headers = [
    'Judul_Grafik',
    'Tipe_Grafik',
    'Kategori',
    'Nilai',
    'Persentase_Pct',
    'Visual_Bar_Excel',
  ];
  const escapeCell = (val: string | number): string => {
    const str = String(val);
    return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };

  const csvLines = [
    headers.join(','),
    ...parsed.rows.map((r) =>
      [
        r.Judul_Grafik,
        r.Tipe_Grafik,
        r.Kategori,
        r.Nilai,
        r.Persentase_Pct,
        r.Visual_Bar_Excel,
      ]
        .map(escapeCell)
        .join(',')
    ),
  ];

  // Add UTF-8 BOM so Microsoft Excel opens Unicode bar characters cleanly
  const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const safeName = parsed.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `data_grafik_${safeName || 'chart'}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function downloadChartsAsExcelWorkbook(
  codes: string[],
  customFileName?: string,
  fullDatasetRows?: Array<Record<string, unknown>>,
  datasetTableName?: string,
  auditNotesRows?: Array<Record<string, unknown>>
): Promise<void> {
  const sheets: ExcelExportSheet[] = [];
  const usedSheetNames: string[] = [];
  const addSheet = (rawName: string, rows: ExcelExportCell[][], columnWidths?: number[]): string => {
    const name = normalizeExcelSheetName(rawName, usedSheetNames);
    usedSheetNames.push(name);
    sheets.push({ name, rows, columnWidths });
    return name;
  };

  // If full dataset rows are provided, add Sheet 1: Full Dataset with auto-sized columns
  if (fullDatasetRows && fullDatasetRows.length > 0) {
    const dataset = objectRowsToExcelRows(fullDatasetRows);
    const headers = dataset.headers;
    const sampleForWidth = fullDatasetRows.slice(0, 60);
    const columnWidths = headers.map((h) => {
      let maxLen = h.length;
      for (const r of sampleForWidth) {
        const cellStr = r[h] === null || r[h] === undefined ? '' : String(r[h]);
        if (cellStr.length > maxLen) {
          maxLen = cellStr.length;
        }
      }
      return { wch: Math.min(38, Math.max(12, maxLen + 3)) };
    });
    const sheetTitle = addSheet(`Data_${(datasetTableName ?? 'Tabel').slice(0, 24)}`, dataset.rows, columnWidths.map((column) => column.wch));

    const numericColumns = headers.filter((header) =>
      sampleForWidth.some((row) => typeof row[header] === 'number' && Number.isFinite(row[header] as number))
    );
    const summaryRows: ExcelExportCell[][] = [
      ['Ringkasan Eksekutif', 'Nilai'],
      ['Dataset', datasetTableName ?? 'Tabel'],
      ['Jumlah baris', { value: null, formula: `=ROWS('${sheetTitle.replace(/'/g, "''")}'!A2:A${fullDatasetRows.length + 1})` }],
      ['Jumlah kolom', headers.length],
      [],
      ['Kolom numerik', 'Jumlah (SUM)', 'Rata-rata (AVERAGE)', 'Minimum', 'Maksimum'],
    ];
    for (const header of numericColumns) {
      const colIndex = headers.indexOf(header);
      const colLetter = excelColumnName(colIndex);
      const range = `'${sheetTitle.replace(/'/g, "''")}'!${colLetter}2:${colLetter}${fullDatasetRows.length + 1}`;
      summaryRows.push([
        header,
        { value: null, formula: `=SUM(${range})` },
        { value: null, formula: `=AVERAGE(${range})` },
        { value: null, formula: `=MIN(${range})` },
        { value: null, formula: `=MAX(${range})` },
      ]);
    }
    addSheet('Ringkasan_Eksekutif', summaryRows, [28, 20, 24, 18, 18]);
  }

  // Sheet 2: Methodological & Data Audit Trail (for Manager / Thesis Accountability)
  if (auditNotesRows && auditNotesRows.length > 0) {
    const audit = objectRowsToExcelRows(auditNotesRows);
    addSheet('Catatan_Metode_Audit', audit.rows, [28, 28, 74]);
  }

  // Collect all chart rows into a consolidated Chart Sheet + individual Chart Sheets
  const allChartRows: ParsedChartExportRow[] = [];
  codes.forEach((code) => {
    const parsed = parseMermaidChartToRows(code);
    for (const r of parsed.rows) {
      allChartRows.push(r);
    }
  });

  if (allChartRows.length > 0) {
    const chart = objectRowsToExcelRows(allChartRows as unknown as Array<Record<string, unknown>>);
    addSheet('Grafik_&_Bar_Chart', chart.rows, [34, 14, 28, 16, 16, 32]);
  }

  if (sheets.length === 0) {
    return;
  }

  const outFileName =
    customFileName ??
    (datasetTableName
      ? `${datasetTableName}_beserta_grafik.xlsx`
      : `data_grafik_chart_${Date.now()}.xlsx`);
  await downloadExcelWorkbook(sheets, outFileName);
}

export function excelColumnName(index: number): string {
  let value = index + 1;
  let name = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    value = Math.floor((value - 1) / 26);
  }
  return name;
}

const ANY_FENCED_BLOCK_REGEX = /```([a-zA-Z0-9_-]*[^\r\n]*)\r?\n([\s\S]*?)```/g;

function normalizeMermaidCode(fenceHeader: string, rawBody: string): string | null {
  const headerTrim = fenceHeader.trim();
  const headerLower = headerTrim.toLowerCase();
  let code = rawBody.trim();
  if (!code) {
    return null;
  }

  // Never treat table, suggestions, sql, python, json, bash, etc. as Mermaid
  if (
    /^(table|suggestions|sql|python|py|json|js|ts|typescript|javascript|bash|sh|csv|text|txt|r)\b/i.test(
      headerLower
    )
  ) {
    return null;
  }

  const isExplicitMermaidFence = headerLower === 'mermaid';
  const isXyChartFence =
    headerLower.startsWith('xychart-beta') || headerLower.startsWith('xychart');
  const isPieFence = headerLower.startsWith('pie');
  const isFlowchartFence =
    headerLower.startsWith('flowchart') ||
    headerLower.startsWith('graph') ||
    headerLower.startsWith('sequencediagram') ||
    headerLower.startsWith('statediagram');

  // If the LLM put the Mermaid diagram type on the ``` fence line (e.g. ```xychart-beta or ```pie showData)
  if (isXyChartFence && !/^xychart/i.test(code)) {
    code = `xychart-beta\n${code}`;
  } else if (isPieFence && !/^pie\b/i.test(code)) {
    code = `pie showData\n${code}`;
  } else if (isFlowchartFence && !/^(flowchart|graph|sequenceDiagram|stateDiagram)/i.test(code)) {
    code = `${headerTrim}\n${code}`;
  }

  // Auto-detect missing diagram header when body starts directly with `title "..."` or `x-axis`
  const looksLikeXyChartBody =
    /\bx-axis\s*\[/i.test(code) && /\b(bar|line)\s*\[/i.test(code);
  const looksLikePieBody =
    /^\s*(?:title\s+"[^"]+"\s*\r?\n\s*)?"[^"]+"\s*:\s*[\d.,]+/im.test(code) &&
    !looksLikeXyChartBody;

  if (!/^(xychart-beta|xychart|pie|flowchart|graph|sequenceDiagram|stateDiagram|classDiagram|erDiagram)\b/i.test(code)) {
    if (looksLikeXyChartBody) {
      code = `xychart-beta\n${code}`;
    } else if (looksLikePieBody) {
      code = `pie showData\n${code}`;
    } else if (!isExplicitMermaidFence) {
      return null;
    }
  }

  if (
    !isExplicitMermaidFence &&
    !isXyChartFence &&
    !isPieFence &&
    !isFlowchartFence &&
    !looksLikeXyChartBody &&
    !looksLikePieBody
  ) {
    return null;
  }

  // Normalize `xychart` -> `xychart-beta`
  code = code.replace(/^xychart(?!-beta)\b/i, 'xychart-beta');

  // Sanitize thousands separators inside pie values: `"Label" : 29,677` -> `"Label" : 29677`
  if (/^pie\b/i.test(code)) {
    code = code
      .split(/\r?\n/)
      .map((line) => {
        const pieSliceMatch = line.match(/^(\s*"[^"]+"\s*:\s*)([\d,]+(?:\.\d+)?)\s*$/);
        if (pieSliceMatch) {
          const prefix = pieSliceMatch[1] ?? '';
          const numClean = (pieSliceMatch[2] ?? '').replace(/,/g, '');
          return `${prefix}${numClean}`;
        }
        return line;
      })
      .join('\n');
  }

  return code;
}

export function extractMermaidBlocks(markdown: string): MermaidBlockMatch[] {
  const matches: MermaidBlockMatch[] = [];
  const regex = new RegExp(ANY_FENCED_BLOCK_REGEX.source, 'g');
  let match: RegExpExecArray | null = regex.exec(markdown);

  while (match !== null) {
    const rawBlock = match[0] ?? '';
    const fenceHeader = match[1] ?? '';
    const rawBody = match[2] ?? '';
    const normalizedCode = normalizeMermaidCode(fenceHeader, rawBody);

    if (normalizedCode) {
      matches.push({
        index: match.index,
        code: normalizedCode,
        rawBlock,
      });
    }
    match = regex.exec(markdown);
  }

  return matches;
}
