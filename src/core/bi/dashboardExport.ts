import type { TableSchema } from '../types';
import {
  formatCompactNumber,
  type ActiveSlicers,
  type DashboardConfig,
  type DashboardWidgetResult,
  type WorkspaceBranding,
} from './dashboardEngine';

export function buildWhatsAppKpiSummary(params: {
  config: DashboardConfig;
  results: Record<string, DashboardWidgetResult>;
  slicers: ActiveSlicers;
  branding: WorkspaceBranding;
  shareUrl?: string;
}): string {
  const { config, results, slicers, branding, shareUrl } = params;
  const activeFilterEntries = Object.entries(slicers).filter(([, vals]) => vals.length > 0);
  const filterLine =
    activeFilterEntries.length > 0
      ? `Filter Aktif: ${activeFilterEntries.map(([k, v]) => `${k} (${v.join(', ')})`).join(' | ')}`
      : 'Filter Aktif: Semua Data';

  const lines: string[] = [
    `*${config.title}*`,
    `${branding.companyName} — ${branding.reportSubtitle}`,
    filterLine,
    '',
  ];

  const kpiWidgets = config.widgets.filter((w) => w.type === 'kpi');
  if (kpiWidgets.length > 0) {
    lines.push('*Ringkasan KPI Utama:*');
    for (const w of kpiWidgets) {
      const res = results[w.id];
      const val = res?.kpiFormatted ?? '-';
      lines.push(`• ${w.title}: *${val}*`);
    }
    lines.push('');
  }

  const chartWidgets = config.widgets.filter((w) => w.type !== 'kpi' && w.type !== 'table').slice(0, 3);
  for (const w of chartWidgets) {
    const res = results[w.id];
    const series = res?.series ?? [];
    if (series.length === 0) continue;
    lines.push(`*${w.title} (Top 3):*`);
    for (const pt of series.slice(0, 3)) {
      lines.push(`  - ${pt.label}: ${formatCompactNumber(pt.value)}`);
    }
    lines.push('');
  }

  if (shareUrl && shareUrl.length <= 1600) {
    lines.push(`Lihat snapshot dashboard: ${shareUrl}`);
  }
  lines.push(`_Dibuat lokal dengan Tabula BI (${branding.companyName})_`);
  return lines.join('\n').trim();
}

export function buildWhatsAppShareUrl(summaryText: string): string {
  return `https://wa.me/?text=${encodeURIComponent(summaryText)}`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let clipped = text;
  while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  return `${clipped}…`;
}

export async function renderDashboardToPngBlob(params: {
  config: DashboardConfig;
  results: Record<string, DashboardWidgetResult>;
  slicers: ActiveSlicers;
  branding: WorkspaceBranding;
}): Promise<Blob> {
  const { config, results, slicers, branding } = params;
  const accent = branding.accentColor || '#0f766e';
  const kpiWidgets = config.widgets.filter((w) => w.type === 'kpi');
  const visualWidgets = config.widgets.filter((w) => w.type !== 'kpi');

  const width = 1280;
  const pad = 36;
  const headerH = 112;
  const kpiRows = kpiWidgets.length > 0 ? Math.ceil(kpiWidgets.length / 4) : 0;
  const kpiBlockH = kpiRows > 0 ? kpiRows * 106 + (kpiRows - 1) * 14 + 20 : 0;
  const chartRows = visualWidgets.length > 0 ? Math.ceil(visualWidgets.length / 2) : 0;
  const chartCardH = 264;
  const chartBlockH = chartRows > 0 ? chartRows * chartCardH + (chartRows - 1) * 18 + 16 : 0;
  const footerH = 44;
  const totalHeight = Math.max(460, pad + headerH + kpiBlockH + chartBlockH + footerH + pad);

  const dpr = 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * dpr;
  canvas.height = totalHeight * dpr;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D tidak tersedia di peramban ini.');
  }
  ctx.scale(dpr, dpr);

  // Background
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, width, totalHeight);

  // Header Card
  const contentW = width - pad * 2;
  drawRoundedRect(ctx, pad, pad, contentW, headerH - 12, 14);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Accent top strip
  ctx.fillStyle = accent;
  drawRoundedRect(ctx, pad, pad, contentW, 6, 4);
  ctx.fill();

  ctx.fillStyle = accent;
  ctx.font = '700 12px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
  ctx.fillText(`${branding.companyName.toUpperCase()}  •  ${branding.reportSubtitle.toUpperCase()}`, pad + 22, pad + 32);

  ctx.fillStyle = '#0f172a';
  ctx.font = '700 24px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
  ctx.fillText(truncateText(ctx, config.title, contentW - 240), pad + 22, pad + 64);

  const activeFilters = Object.entries(slicers)
    .filter(([, vals]) => vals.length > 0)
    .map(([k, v]) => `${k}: ${v.join(', ')}`);
  const filterSubtitle =
    activeFilters.length > 0 ? `Filter Aktif: ${activeFilters.join(' | ')}` : 'Filter: Semua Data';

  ctx.fillStyle = '#64748b';
  ctx.font = '500 12px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
  ctx.fillText(truncateText(ctx, filterSubtitle, contentW - 260), pad + 22, pad + 86);

  const dateStr = new Date().toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  ctx.textAlign = 'right';
  ctx.fillStyle = '#64748b';
  ctx.fillText(`Dicetak: ${dateStr}`, pad + contentW - 22, pad + 32);
  ctx.textAlign = 'left';

  let cursorY = pad + headerH + 6;

  // KPI Cards
  if (kpiWidgets.length > 0) {
    const cols = Math.min(4, kpiWidgets.length);
    const gap = 14;
    const cardW = (contentW - gap * (cols - 1)) / cols;
    kpiWidgets.forEach((w, idx) => {
      const row = Math.floor(idx / 4);
      const col = idx % 4;
      const x = pad + col * (cardW + gap);
      const y = cursorY + row * (106 + gap);
      const res = results[w.id];

      drawRoundedRect(ctx, x, y, cardW, 102, 12);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#64748b';
      ctx.font = '600 12px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
      ctx.fillText(truncateText(ctx, w.title, cardW - 32), x + 16, y + 30);

      ctx.fillStyle = '#0f172a';
      ctx.font = '700 30px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
      ctx.fillText(truncateText(ctx, res?.kpiFormatted ?? '-', cardW - 32), x + 16, y + 72);

      ctx.fillStyle = accent;
      ctx.fillRect(x + 16, y + 86, 36, 3);
    });
    cursorY += kpiBlockH;
  }

  // Visual Chart Cards (2 columns)
  if (visualWidgets.length > 0) {
    const gap = 18;
    const cardW = (contentW - gap) / 2;
    const palette = [accent, '#2563eb', '#0d9488', '#4f46e5', '#d97706', '#e11d48'];

    visualWidgets.forEach((w, idx) => {
      const row = Math.floor(idx / 2);
      const col = idx % 2;
      const x = pad + col * (cardW + gap);
      const y = cursorY + row * (chartCardH + gap);
      const res = results[w.id];

      drawRoundedRect(ctx, x, y, cardW, chartCardH, 12);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#0f172a';
      ctx.font = '700 14px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
      ctx.fillText(truncateText(ctx, w.title, cardW - 36), x + 18, y + 30);

      const series = res?.series ?? [];
      if (w.type === 'line' && series.length >= 2) {
        const plotX = x + 22;
        const plotY = y + 54;
        const plotW = cardW - 44;
        const plotH = chartCardH - 96;
        const vals = series.map((s) => s.value);
        const minV = Math.min(...vals);
        const maxV = Math.max(...vals);
        const span = maxV - minV || 1;

        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(plotX, plotY + plotH);
        ctx.lineTo(plotX + plotW, plotY + plotH);
        ctx.stroke();

        ctx.strokeStyle = accent;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        series.forEach((pt, i) => {
          const px = plotX + (i / (series.length - 1)) * plotW;
          const py = plotY + plotH - ((pt.value - minV) / span) * (plotH - 12);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();

        ctx.fillStyle = '#64748b';
        ctx.font = '500 11px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
        ctx.fillText(truncateText(ctx, series[0]?.label ?? '', 120), plotX, plotY + plotH + 20);
        ctx.textAlign = 'right';
        ctx.fillText(
          truncateText(ctx, series[series.length - 1]?.label ?? '', 120),
          plotX + plotW,
          plotY + plotH + 20
        );
        ctx.textAlign = 'left';
      } else if (series.length > 0) {
        const items = series.slice(0, 6);
        const maxVal = Math.max(...items.map((s) => Math.abs(s.value)), 1);
        const labelW = 136;
        const valW = 64;
        const barMaxW = cardW - 36 - labelW - valW - 18;
        items.forEach((pt, i) => {
          const rowY = y + 54 + i * 32;
          ctx.fillStyle = '#334155';
          ctx.font = '500 12px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
          ctx.fillText(truncateText(ctx, pt.label, labelW - 8), x + 18, rowY + 14);

          const trackX = x + 18 + labelW;
          drawRoundedRect(ctx, trackX, rowY + 3, barMaxW, 14, 7);
          ctx.fillStyle = '#f1f5f9';
          ctx.fill();

          const barW = Math.max(8, (Math.abs(pt.value) / maxVal) * barMaxW);
          drawRoundedRect(ctx, trackX, rowY + 3, barW, 14, 7);
          ctx.fillStyle = w.type === 'pie' ? palette[i % palette.length]! : accent;
          ctx.fill();

          ctx.fillStyle = '#0f172a';
          ctx.font = '600 12px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
          ctx.textAlign = 'right';
          ctx.fillText(formatCompactNumber(pt.value), x + cardW - 18, rowY + 14);
          ctx.textAlign = 'left';
        });
      } else if (res?.tableRows && res.tableRows.length > 0) {
        const cols = (res.tableColumns ?? []).slice(0, 4);
        const rows = res.tableRows.slice(0, 5);
        const colW = (cardW - 36) / Math.max(cols.length, 1);
        ctx.fillStyle = '#64748b';
        ctx.font = '700 11px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
        cols.forEach((c, ci) => {
          ctx.fillText(truncateText(ctx, c, colW - 8), x + 18 + ci * colW, y + 58);
        });
        ctx.fillStyle = '#1e293b';
        ctx.font = '500 11.5px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
        rows.forEach((r, ri) => {
          const ry = y + 84 + ri * 30;
          cols.forEach((c, ci) => {
            ctx.fillText(truncateText(ctx, String(r[c] ?? '-'), colW - 8), x + 18 + ci * colW, ry);
          });
        });
      } else {
        ctx.fillStyle = '#94a3b8';
        ctx.font = '500 12px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
        ctx.fillText('Tidak ada data untuk filter ini.', x + 18, y + 70);
      }
    });
    cursorY += chartBlockH;
  }

  // Footer
  ctx.fillStyle = '#64748b';
  ctx.font = '500 11.5px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
  ctx.fillText(`${branding.companyName} — Tabula Enterprise BI (Zero Raw-Row Exposure)`, pad, totalHeight - 22);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Gagal merender PNG dari Canvas.'));
    }, 'image/png');
  });
}

/**
 * Generates a realistic companion lookup CSV matching the active table's best categorical column
 * so users can immediately test or demonstrate Visual Multi-Table Join in 1 click.
 */
export function buildCompanionLookupCsvFile(schema: TableSchema): {
  file: File;
  keyColumn: string;
} | null {
  const catCol = schema.columns.find(
    (c) => (c.topCategories?.length ?? 0) >= 2 && (c.distinctCount ?? 0) <= 40
  );
  if (!catCol || !catCol.topCategories || catCol.topCategories.length === 0) {
    return null;
  }

  const keyName = catCol.name;
  const headers = [keyName, 'target_bulanan_juta', 'pic_penanggung_jawab', 'prioritas_wilayah'];
  const managers = ['Rina Pratama', 'Budi Santoso', 'Dewi Lestari', 'Andi Wijaya', 'Siti Rahma', 'Hendra Kusuma'];
  const tiers = ['Tier 1 (Utama)', 'Tier 2 (Tumbuh)', 'Tier 3 (Ekspansi)'];

  const rows = catCol.topCategories.map((cat, idx) => {
    const cleanVal = String(cat.value).replace(/,/g, ' ');
    const target = 250 + ((idx * 135) % 420);
    const pic = managers[idx % managers.length] ?? 'Tim Operasional';
    const tier = tiers[idx % tiers.length] ?? 'Tier 1 (Utama)';
    return [cleanVal, String(target), pic, tier].join(',');
  });

  const csv = [headers.join(','), ...rows].join('\r\n');
  const fileName = `target_referensi_${keyName.toLowerCase().replace(/[^a-z0-9_]/g, '_')}.csv`;
  return {
    file: new File([csv], fileName, { type: 'text/csv' }),
    keyColumn: keyName,
  };
}
