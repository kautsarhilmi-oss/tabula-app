import mermaid from 'mermaid';
import DOMPurify from 'dompurify';
import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  downloadChartRowsAsCsv,
  downloadChartsAsExcelWorkbook,
  parseMermaidChartToRows,
} from '../../core/parsing/extractMermaidBlocks';

let lastMermaidTheme: 'light' | 'dark' | null = null;

function configureMermaidForTheme(isDark: boolean): void {
  const mode: 'light' | 'dark' = isDark ? 'dark' : 'light';
  if (lastMermaidTheme === mode) {
    return;
  }
  mermaid.initialize({
    startOnLoad: false,
    theme: 'base',
    securityLevel: 'strict',
    fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    flowchart: {
      htmlLabels: false,
      curve: 'basis',
      padding: 16,
      nodeSpacing: 45,
      rankSpacing: 55,
    },
    pie: {
      textPosition: 0.72,
    },
    themeVariables: isDark
      ? {
          darkMode: true,
          background: 'transparent',
          fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
          fontSize: '13px',
          primaryColor: '#1e293b',
          primaryTextColor: '#f1f5f9',
          primaryBorderColor: '#3b82f6',
          secondaryColor: '#0f2942',
          secondaryTextColor: '#f1f5f9',
          secondaryBorderColor: '#0ea5e9',
          tertiaryColor: '#181b22',
          tertiaryTextColor: '#e2e8f0',
          tertiaryBorderColor: '#373c4b',
          lineColor: '#94a3b8',
          textColor: '#f1f5f9',
          mainBkg: '#14161b',
          nodeBorder: '#3b82f6',
          clusterBkg: '#181b22',
          clusterBorder: '#272b36',
          titleColor: '#f8fafc',
          edgeLabelBackground: '#14161b',
          pie1: '#3b82f6',
          pie2: '#14b8a6',
          pie3: '#6366f1',
          pie4: '#f59e0b',
          pie5: '#f43f5e',
          pie6: '#0ea5e9',
          pie7: '#22c55e',
          pie8: '#a855f7',
          pieTitleTextSize: '15px',
          pieTitleTextColor: '#f8fafc',
          pieSectionTextSize: '12px',
          pieSectionTextColor: '#ffffff',
          pieLegendTextSize: '12.5px',
          pieLegendTextColor: '#e2e8f0',
          pieStrokeColor: '#14161b',
          pieStrokeWidth: '2px',
          pieOuterStrokeWidth: '1px',
          pieOuterStrokeColor: '#272b36',
          pieOpacity: '0.95',
          xyChart: {
            backgroundColor: 'transparent',
            titleColor: '#f8fafc',
            xAxisTitleColor: '#cbd5e1',
            xAxisLabelColor: '#e2e8f0',
            xAxisTickColor: '#373c4b',
            xAxisLineColor: '#373c4b',
            yAxisTitleColor: '#cbd5e1',
            yAxisLabelColor: '#e2e8f0',
            yAxisTickColor: '#373c4b',
            yAxisLineColor: '#373c4b',
            plotColorPalette: '#3b82f6,#14b8a6,#6366f1,#f59e0b,#f43f5e,#0ea5e9',
          },
        }
      : {
          darkMode: false,
          background: '#ffffff',
          fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
          fontSize: '13px',
          primaryColor: '#eff6ff',
          primaryTextColor: '#0f172a',
          primaryBorderColor: '#2563eb',
          secondaryColor: '#f0fdf4',
          secondaryTextColor: '#0f172a',
          secondaryBorderColor: '#16a34a',
          tertiaryColor: '#f8fafc',
          tertiaryTextColor: '#1e293b',
          tertiaryBorderColor: '#cbd5e1',
          lineColor: '#64748b',
          textColor: '#0f172a',
          mainBkg: '#ffffff',
          nodeBorder: '#2563eb',
          clusterBkg: '#f8fafc',
          clusterBorder: '#cbd5e1',
          titleColor: '#0f172a',
          edgeLabelBackground: '#ffffff',
          pie1: '#2563eb',
          pie2: '#0d9488',
          pie3: '#4f46e5',
          pie4: '#d97706',
          pie5: '#e11d48',
          pie6: '#0284c7',
          pie7: '#16a34a',
          pie8: '#7c3aed',
          pieTitleTextSize: '15px',
          pieTitleTextColor: '#0f172a',
          pieSectionTextSize: '12px',
          pieSectionTextColor: '#ffffff',
          pieLegendTextSize: '12.5px',
          pieLegendTextColor: '#1e293b',
          pieStrokeColor: '#ffffff',
          pieStrokeWidth: '2px',
          pieOuterStrokeWidth: '1px',
          pieOuterStrokeColor: '#e2e8f0',
          pieOpacity: '0.95',
          xyChart: {
            backgroundColor: '#ffffff',
            titleColor: '#0f172a',
            xAxisTitleColor: '#475569',
            xAxisLabelColor: '#334155',
            xAxisTickColor: '#cbd5e1',
            xAxisLineColor: '#cbd5e1',
            yAxisTitleColor: '#475569',
            yAxisLabelColor: '#334155',
            yAxisTickColor: '#cbd5e1',
            yAxisLineColor: '#cbd5e1',
            plotColorPalette: '#2563eb,#0d9488,#4f46e5,#d97706,#e11d48,#0284c7',
          },
        },
  });
  lastMermaidTheme = mode;
}

export interface MermaidBlockProps {
  code: string;
}

export function MermaidBlock({ code }: MermaidBlockProps): React.ReactElement {
  const rawId = useId();
  const [svgHtml, setSvgHtml] = useState<string>('');
  const [renderError, setRenderError] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number>(100);
  const [showSource, setShowSource] = useState<boolean>(false);
  const [themeMode, setThemeMode] = useState<'light' | 'dark'>(() =>
    document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'
  );

  useEffect(() => {
    const onThemeChange = (e: Event): void => {
      const custom = e as CustomEvent<'light' | 'dark'>;
      setThemeMode(
        custom.detail ??
          (document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light')
      );
    };
    window.addEventListener('tabula-theme-change', onThemeChange);
    return () => window.removeEventListener('tabula-theme-change', onThemeChange);
  }, []);

  useEffect(() => {
    let cancelled = false;
    configureMermaidForTheme(themeMode === 'dark');

    const safeDiagramId = `mermaid_${rawId.replace(/[^a-zA-Z0-9]/g, '')}_${Date.now()}`;

    mermaid
      .render(safeDiagramId, code)
      .then(({ svg }) => {
        if (!cancelled) {
          const purifiedSvg = DOMPurify.sanitize(svg, {
            USE_PROFILES: { svg: true, svgFilters: true },
            FORBID_TAGS: ['foreignObject', 'script', 'iframe', 'object', 'embed'],
            FORBID_ATTR: ['onload', 'onclick'],
          }).replace(/max-width:\s*[^;"]+;?/gi, '');
          setSvgHtml(purifiedSvg);
          setRenderError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          const message = err instanceof Error ? err.message : String(err);
          setRenderError(message);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [code, rawId, themeMode]);

  const parsedChart = useMemo(() => parseMermaidChartToRows(code), [code]);
  const hasTabularChartData = parsedChart.rows.length > 0;

  const handleDownloadSvg = useCallback((): void => {
    if (!svgHtml) {
      return;
    }
    const blob = new Blob([svgHtml], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `grafik-${Date.now()}.svg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, [svgHtml]);

  const handleDownloadPng = useCallback((): void => {
    if (!svgHtml) return;
    const svgBlob = new Blob([svgHtml], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const scale = 2;
      const w = Math.max(680, img.width || 680);
      const h = Math.max(400, img.height || 400);
      const canvas = document.createElement('canvas');
      canvas.width = w * scale;
      canvas.height = h * scale;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = themeMode === 'dark' ? '#14161b' : '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const pngUrl = canvas.toDataURL('image/png');
        const link = document.createElement('a');
        const safeName = parsedChart.title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .slice(0, 36);
        link.href = pngUrl;
        link.download = `grafik_${safeName || Date.now()}.png`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  }, [parsedChart.title, svgHtml]);

  const handleDownloadExcel = useCallback((): void => {
    const safeName = parsedChart.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .slice(0, 36);
    void downloadChartsAsExcelWorkbook([code], `grafik_${safeName || 'chart'}.xlsx`)
      .catch((error: unknown) => setRenderError(error instanceof Error ? error.message : String(error)));
  }, [code, parsedChart.title]);

  const handleDownloadCsv = useCallback((): void => {
    downloadChartRowsAsCsv(code);
  }, [code]);

  if (renderError) {
    return (
      <div
        style={{
          margin: '14px 0',
          borderRadius: '8px',
          backgroundColor: 'var(--bg-card)',
          border: '1px solid var(--border-light)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            padding: '8px 12px',
            backgroundColor: 'var(--bg-muted)',
            borderBottom: '1px solid var(--border-light)',
            fontSize: '11.5px',
            color: 'var(--text-secondary)',
          }}
        >
          Definisi Grafik
        </div>
        <pre
          style={{
            margin: 0,
            padding: '12px',
            color: 'var(--text-secondary)',
            fontSize: '12px',
            whiteSpace: 'pre-wrap',
            overflowX: 'auto',
          }}
        >
          {code}
        </pre>
      </div>
    );
  }

  return (
    <div
      style={{
        margin: '14px 0',
        borderRadius: '8px',
        backgroundColor: 'var(--bg-card)',
        border: '1px solid var(--border-light)',
        overflow: 'hidden',
      }}
    >
      {/* Clean Chart Toolbar */}
      <div
        style={{
          padding: '8px 12px',
          backgroundColor: 'var(--bg-muted)',
          borderBottom: '1px solid var(--border-light)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px',
        }}
      >
        <span
          style={{
            fontSize: '11.5px',
            fontWeight: 600,
            color: 'var(--text-secondary)',
          }}
        >
          Grafik Visual
        </span>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          {!showSource && (
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                backgroundColor: 'var(--bg-card)',
                border: '1px solid var(--border-strong)',
                borderRadius: '5px',
                overflow: 'hidden',
              }}
            >
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(60, z - 15))}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--text-secondary)',
                  padding: '2px 7px',
                  fontSize: '12px',
                  cursor: 'pointer',
                }}
                title="Perkecil"
              >
                −
              </button>
              <button
                type="button"
                onClick={() => setZoom(100)}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--text-primary)',
                  padding: '2px 6px',
                  fontSize: '11px',
                  cursor: 'pointer',
                  minWidth: '40px',
                }}
                title="Ukuran normal"
              >
                {zoom}%
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(180, z + 15))}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--text-secondary)',
                  padding: '2px 7px',
                  fontSize: '12px',
                  cursor: 'pointer',
                }}
                title="Perbesar"
              >
                +
              </button>
            </div>
          )}

          {hasTabularChartData && (
            <>
              <button
                type="button"
                onClick={handleDownloadExcel}
                style={{
                  padding: '3px 9px',
                  borderRadius: '5px',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-card)',
                  color: 'var(--text-primary)',
                  fontSize: '11px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
                title="Unduh data grafik ke Excel (.xlsx)"
              >
                Excel (.xlsx)
              </button>

              <button
                type="button"
                onClick={handleDownloadCsv}
                style={{
                  padding: '3px 9px',
                  borderRadius: '5px',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-card)',
                  color: 'var(--text-secondary)',
                  fontSize: '11px',
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
                title="Unduh data grafik ke CSV (.csv)"
              >
                CSV (.csv)
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleDownloadPng}
            style={{
              padding: '3px 9px',
              borderRadius: '5px',
              border: '1px solid var(--border-strong)',
              backgroundColor: 'var(--bg-card)',
              color: 'var(--text-secondary)',
              fontSize: '11px',
              fontWeight: 500,
              cursor: 'pointer',
            }}
            title="Unduh gambar grafik (.png)"
          >
            PNG
          </button>

          <button
            type="button"
            onClick={handleDownloadSvg}
            style={{
              padding: '3px 9px',
              borderRadius: '5px',
              border: '1px solid var(--border-strong)',
              backgroundColor: 'var(--bg-card)',
              color: 'var(--text-secondary)',
              fontSize: '11px',
              fontWeight: 500,
              cursor: 'pointer',
            }}
            title="Unduh grafik vektor (.svg)"
          >
            SVG
          </button>

          <button
            type="button"
            onClick={() => setShowSource((s) => !s)}
            style={{
              padding: '3px 9px',
              borderRadius: '5px',
              border: '1px solid var(--border-strong)',
              backgroundColor: showSource ? 'var(--bg-subtle)' : 'var(--bg-card)',
              color: 'var(--text-secondary)',
              fontSize: '11px',
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            {showSource ? 'Grafik' : 'Kode'}
          </button>
        </div>
      </div>

      {showSource ? (
        <pre
          style={{
            margin: 0,
            padding: '14px',
            backgroundColor: 'var(--bg-muted)',
            color: 'var(--text-body)',
            fontSize: '12px',
            overflowX: 'auto',
            lineHeight: 1.5,
          }}
        >
          {code}
        </pre>
      ) : (
        <div
          className="mermaid-svg-wrapper"
          style={{
            padding: '20px 16px',
            overflowX: 'auto',
            backgroundColor: 'var(--bg-card)',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            minHeight: '180px',
          }}
        >
          <div
            style={{
              transform: `scale(${zoom / 100})`,
              transformOrigin: 'center center',
              transition: 'transform 0.15s ease',
              display: 'inline-block',
            }}
            dangerouslySetInnerHTML={{ __html: svgHtml }}
          />
        </div>
      )}
    </div>
  );
}

export default MermaidBlock;
