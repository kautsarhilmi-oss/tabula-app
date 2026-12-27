import { describe, expect, it, vi } from 'vitest';
import { isSafePublicHttpsUrl } from '../../../api/connector.js';
import type { DuckDBSession, TableSchema } from '../types';
import {
  extractRecordsFromJsonPayload,
  normalizeGoogleSheetsCsvUrl,
  validateReadOnlyConnectorSql,
} from './connectors';
import {
  buildCompanionLookupCsvFile,
  buildWhatsAppKpiSummary,
  buildWhatsAppShareUrl,
} from './dashboardExport';
import { INDUSTRY_BI_PRESETS } from './industryPresets';
import {
  buildAutoDashboardConfig,
  buildBrandedDashboardPrintHtml,
  buildWhereClauseFromSlicers,
  DEFAULT_BRANDING,
  executeDashboardWidgetQuery,
  exportDashboardTemplateJson,
  parseDashboardTemplateJson,
} from './dashboardEngine';
import {
  arrayBufferToBase64,
  base64ToArrayBuffer,
  createNewSessionId,
  deriveSessionTitle,
  parseHistoryBackupJson,
} from '../session/historyStore';
import {
  createWorkspaceProfile,
  decodeShareableDashboardHash,
  encodeShareableDashboardHash,
} from './workspaces';

function makeMockSalesSchema(): TableSchema {
  return {
    tableName: 'sales_bi',
    rowCount: 4,
    columnCount: 5,
    sampleRows: [],
    columns: [
      {
        name: 'tanggal',
        type: 'DATE',
        nullCount: 0,
        distinctCount: 4,
        mean: null,
        median: null,
        stdDev: null,
        q25: null,
        q75: null,
        min: '2025-01-10',
        max: '2025-02-18',
        sample: [],
      },
      {
        name: 'kota',
        type: 'VARCHAR',
        nullCount: 0,
        distinctCount: 3,
        mean: null,
        median: null,
        stdDev: null,
        q25: null,
        q75: null,
        min: null,
        max: null,
        sample: [],
        topCategories: [
          { value: 'Jakarta', count: 2, percentage: 50 },
          { value: 'Surabaya', count: 1, percentage: 25 },
          { value: 'Bandung', count: 1, percentage: 25 },
        ],
      },
      {
        name: 'segmen',
        type: 'VARCHAR',
        nullCount: 0,
        distinctCount: 2,
        mean: null,
        median: null,
        stdDev: null,
        q25: null,
        q75: null,
        min: null,
        max: null,
        sample: [],
        topCategories: [
          { value: 'Korporasi', count: 2, percentage: 50 },
          { value: 'UMKM', count: 2, percentage: 50 },
        ],
      },
      {
        name: 'total_penjualan',
        type: 'DOUBLE',
        nullCount: 0,
        distinctCount: 4,
        mean: 735,
        median: 715,
        stdDev: 422,
        q25: 415,
        q75: 1035,
        min: 310,
        max: 1200,
        sample: [],
      },
      {
        name: 'skor_kepuasan',
        type: 'DOUBLE',
        nullCount: 0,
        distinctCount: 4,
        mean: 7.875,
        median: 7.75,
        stdDev: 1.0,
        q25: 7.3,
        q75: 8.3,
        min: 6.8,
        max: 9.2,
        sample: [],
      },
    ],
  };
}

describe('Enterprise BI Modules 1-3 (Dashboard Engine, Connectors, Workspaces)', () => {
  it('auto-builds a dashboard, executes KPI/Chart queries with global slicers, and exports white-label PDF HTML', async () => {
    const schema = makeMockSalesSchema();
    const config = buildAutoDashboardConfig(schema);
    expect(config.widgets.some((w) => w.type === 'kpi')).toBe(true);
    expect(config.widgets.some((w) => w.type === 'bar')).toBe(true);
    expect(config.widgets.some((w) => w.type === 'line')).toBe(true);
    expect(config.slicerColumns).toContain('kota');

    // Global slicer SQL safety
    const whereSql = buildWhereClauseFromSlicers({ kota: ['Jakarta'] });
    expect(whereSql).toContain(`CAST("kota" AS VARCHAR) IN ('Jakarta')`);

    const executedSql: string[] = [];
    const session = {
      conn: {
        query: vi.fn(async (sql: string) => {
          executedSql.push(sql);
          const isFiltered = sql.includes("'Jakarta'");
          return {
            toArray: () => [{ val: isFiltered ? 2 : 4 }],
          };
        }),
      },
    } as unknown as DuckDBSession;

    const kpiTotal = config.widgets[0]!;
    const unfiltered = await executeDashboardWidgetQuery(session, 'sales_bi', kpiTotal, {});
    expect(unfiltered.kpiValue).toBe(4);

    const filtered = await executeDashboardWidgetQuery(session, 'sales_bi', kpiTotal, {
      kota: ['Jakarta'],
    });
    expect(filtered.kpiValue).toBe(2);
    expect(executedSql[1]).toContain(`WHERE CAST("kota" AS VARCHAR) IN ('Jakarta')`);

    // Template JSON roundtrip
    const exportedJson = exportDashboardTemplateJson(config, {
      ...DEFAULT_BRANDING,
      companyName: 'PT Nusantara Data',
    });
    const parsed = parseDashboardTemplateJson(exportedJson);
    expect(parsed?.dashboard.title).toBe(config.title);
    expect(parsed?.branding?.companyName).toBe('PT Nusantara Data');

    // White-label branded PDF HTML
    const printHtml = buildBrandedDashboardPrintHtml({
      config,
      results: { [kpiTotal.id]: filtered },
      slicers: { kota: ['Jakarta'] },
      branding: { ...DEFAULT_BRANDING, companyName: 'PT Nusantara Data', accentColor: '#0d9488' },
    });
    expect(printHtml).toContain('PT Nusantara Data');
    expect(printHtml).toContain('kota: Jakarta');
  });

  it('enforces read-only SQL and SSRF public HTTPS validation for live connectors', () => {
    expect(validateReadOnlyConnectorSql('SELECT * FROM orders LIMIT 100').valid).toBe(true);
    expect(validateReadOnlyConnectorSql('WITH cte AS (SELECT 1) SELECT * FROM cte').valid).toBe(true);
    expect(validateReadOnlyConnectorSql('DELETE FROM orders').valid).toBe(false);
    expect(validateReadOnlyConnectorSql('SELECT 1; DROP TABLE users').valid).toBe(false);

    expect(isSafePublicHttpsUrl('https://api.example.com/v1/sales')).toBe(true);
    expect(isSafePublicHttpsUrl('http://api.example.com/v1/sales')).toBe(false);
    expect(isSafePublicHttpsUrl('https://127.0.0.1/admin')).toBe(false);
    expect(isSafePublicHttpsUrl('https://169.254.169.254/latest/meta-data/')).toBe(false);
    expect(isSafePublicHttpsUrl('https://localhost:5432')).toBe(false);

    const records = extractRecordsFromJsonPayload(
      { data: { items: [{ id: 1, meta: { city: 'Jakarta' }, total: 500 }] } },
      'data.items'
    );
    expect(records).toHaveLength(1);
    expect(records[0]?.meta_city).toBe('Jakarta');
  });

  it('creates workspaces and round-trips privacy-safe read-only shareable dashboard hashes', () => {
    const ws = createWorkspaceProfile({
      name: 'Divisi Keuangan',
      division: 'Finance',
      role: 'editor',
      branding: { companyName: 'Bank Nusantara', accentColor: '#0f766e' },
    });
    expect(ws.role).toBe('editor');
    expect(ws.branding.companyName).toBe('Bank Nusantara');

    const hash = encodeShareableDashboardHash({
      version: 1,
      sharedAt: '2026-12-26T00:00:00Z',
      workspaceName: ws.name,
      branding: ws.branding,
      dashboard: {
        version: 1,
        title: 'Laporan Bulanan',
        tableName: 'keuangan',
        slicerColumns: ['cabang'],
        widgets: [{ id: 'w1', title: 'Total Baris', type: 'kpi', aggregation: 'COUNT' }],
        updatedAt: '2026-12-26T00:00:00Z',
      },
      slicers: { cabang: ['Jakarta'] },
      snapshotResults: {
        w1: { widgetId: 'w1', kpiValue: 260, kpiFormatted: '260', durationMs: 3 },
      },
    });

    expect(hash.startsWith('#share=')).toBe(true);
    const decoded = decodeShareableDashboardHash(hash);
    expect(decoded?.branding.companyName).toBe('Bank Nusantara');
    expect(decoded?.slicers.cabang).toEqual(['Jakarta']);
    expect(decoded?.snapshotResults.w1?.kpiFormatted).toBe('260');
  });

  it('normalizes Google Sheets sharing URLs to CSV export URLs and builds all 4 industry BI presets', async () => {
    expect(
      normalizeGoogleSheetsCsvUrl('https://docs.google.com/spreadsheets/d/1AbC_dEf-123/edit#gid=45678')
    ).toBe('https://docs.google.com/spreadsheets/d/1AbC_dEf-123/export?format=csv&gid=45678');

    expect(
      normalizeGoogleSheetsCsvUrl('https://docs.google.com/spreadsheets/d/1AbC_dEf-123/view?usp=sharing')
    ).toBe('https://docs.google.com/spreadsheets/d/1AbC_dEf-123/export?format=csv');

    expect(normalizeGoogleSheetsCsvUrl('https://example.com/not-a-sheet')).toBeNull();

    expect(INDUSTRY_BI_PRESETS).toHaveLength(4);
    for (const preset of INDUSTRY_BI_PRESETS) {
      const file = preset.buildFile();
      expect(file.name.endsWith('.csv')).toBe(true);
      const text = await file.text();
      const lines = text.trim().split(/\r?\n/);
      expect(lines.length).toBeGreaterThan(20);
      expect(lines[0]?.split(',').length).toBeGreaterThanOrEqual(4);
    }
  });

  it('formats WhatsApp KPI summary and builds companion lookup table for 1-click Visual Join', async () => {
    const schema = makeMockSalesSchema();
    const config = buildAutoDashboardConfig(schema);
    const kpiId = config.widgets[0]!.id;
    const summary = buildWhatsAppKpiSummary({
      config,
      results: {
        [kpiId]: { widgetId: kpiId, kpiValue: 4, kpiFormatted: '4', durationMs: 2 },
      },
      slicers: { kota: ['Jakarta'] },
      branding: { ...DEFAULT_BRANDING, companyName: 'PT Nusantara Data' },
    });
    expect(summary).toContain('*');
    expect(summary).toContain('PT Nusantara Data');
    expect(summary).toContain('kota (Jakarta)');
    expect(buildWhatsAppShareUrl(summary)).toContain('https://wa.me/?text=');

    const companion = buildCompanionLookupCsvFile(schema);
    expect(companion).not.toBeNull();
    expect(companion?.keyColumn).toBe('kota');
    const csvText = await companion!.file.text();
    expect(csvText).toContain('kota,target_bulanan_juta,pic_penanggung_jawab,prioritas_wilayah');
    expect(csvText).toContain('Jakarta');
  });

  it('derives clean titles and unique IDs for local multi-session chat history', () => {
    const id1 = createNewSessionId();
    const id2 = createNewSessionId();
    expect(id1).not.toBe(id2);
    expect(id1.startsWith('sess_')).toBe(true);

    expect(
      deriveSessionTitle({
        messages: [
          {
            id: 'm1',
            role: 'user',
            content: 'Bandingkan omzet Jakarta dan Surabaya bulan ini',
            createdAt: '2026-12-27T00:00:00Z',
          },
        ],
        uploadMetadata: null,
        fileNames: ['sales.csv'],
      })
    ).toBe('Bandingkan omzet Jakarta dan Surabaya bulan ini');

    expect(
      deriveSessionTitle({
        messages: [],
        uploadMetadata: null,
        fileNames: ['laporan_keuangan_q4.xlsx'],
      })
    ).toBe('laporan_keuangan_q4.xlsx');

    // Portable .tabula.json backup base64 & payload validation
    const sampleBytes = new TextEncoder().encode('kota,omzet\nJakarta,1200\n').buffer;
    const b64 = arrayBufferToBase64(sampleBytes);
    const decodedText = new TextDecoder().decode(base64ToArrayBuffer(b64));
    expect(decodedText).toBe('kota,omzet\nJakarta,1200\n');

    const backupJson = JSON.stringify({
      format: 'tabula-history-backup',
      version: 1,
      exportedAt: '2026-12-27T00:00:00Z',
      sessions: [
        {
          record: {
            id: id1,
            title: 'Demo Sidang',
            createdAt: '2026-12-27T00:00:00Z',
            updatedAt: '2026-12-27T00:00:00Z',
            messages: [],
            notes: '',
            uploadMetadata: null,
            fileNames: ['sales.csv'],
            messageCount: 0,
            previewText: '',
          },
          files: [{ name: 'sales.csv', type: 'text/csv', lastModified: 1, base64: b64 }],
        },
      ],
    });
    const parsed = parseHistoryBackupJson(backupJson);
    expect(parsed?.sessions).toHaveLength(1);
    expect(parsed?.sessions[0]?.record.title).toBe('Demo Sidang');
    expect(parseHistoryBackupJson('{"format":"invalid"}')).toBeNull();
  });
});
