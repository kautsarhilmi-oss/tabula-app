import DOMPurify from 'dompurify';
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  downloadChartRowsAsCsv,
  downloadChartsAsExcelWorkbook,
  parseMermaidChartToRows,
} from '../../core/parsing/extractMermaidBlocks';

const CHART_PALETTE = [
  '#2563eb',
  '#0d9488',
  '#4f46e5',
  '#d97706',
  '#e11d48',
  '#0284c7',
  '#16a34a',
  '#7c3aed',
];

type InteractiveChartKind = 'bar' | 'line' | 'pie';

let lastMermaidTheme: 'light' | 'dark' | null = null;

async function renderWithLazyMermaid(
  safeDiagramId: string,
  code: string,
  isDark: boolean
): Promise<string> {
  const mermaidMod = await import('mermaid');
  const mermaid = mermaidMod.default;
  const mode: 'light' | 'dark' = isDark ? 'dark' : 'light';
  if (lastMermaidTheme !== mode) {
    mermaid.initialize({
      startOnLoad: false,
      theme: isDark ? 'dark' : 'default',
      securityLevel: 'strict',
      fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      flowchart: {
        htmlLabels: false,
        curve: 'basis',
        padding: 16,
      },
    });
    lastMermaidTheme = mode;
  }
  const { svg } = await mermaid.render(safeDiagramId, code);
  return DOMPurify.sanitize(svg, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ['foreignObject', 'script', 'iframe', 'object', 'embed'],
    FORBID_ATTR: ['onload', 'onclick'],
  }).replace(/max-width:\s*[^;"]+;?/gi, '');
}

export interface MermaidBlockProps {
  code: string;
}

export function MermaidBlock({ code }: MermaidBlockProps): React.ReactElement {
  const rawId = useId();
  const nativeSvgRef = useRef<SVGSVGElement | null>(null);
  const [svgHtml, setSvgHtml] = useState<string>('');
  const [renderError, setRenderError] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number>(100);
  const [showSource, setShowSource] = useState<boolean>(false);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [themeMode, setThemeMode] = useState<'light' | 'dark'>(() =>
    document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'
  );

  const parsedChart = useMemo(() => parseMermaidChartToRows(code), [code]);
  const hasTabularChartData = parsedChart.rows.length > 0;

  const defaultKind: InteractiveChartKind = useMemo(() => {
    const t = parsedChart.chartType.toLowerCase();
    if (t.includes('pie')) return 'pie';
    if (t.includes('line')) return 'line';
    return 'bar';
  }, [parsedChart.chartType]);

  const [chartKind, setChartKind] = useState<InteractiveChartKind>(defaultKind);
  useEffect(() => {
    setChartKind(defaultKind);
  }, [defaultKind]);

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

  // Only load the 3.16 MB Mermaid bundle for non-chart diagrams (flowcharts, ER, sequence)
  useEffect(() => {
    if (hasTabularChartData) {
      setRenderError(null);
      return;
    }
    let cancelled = false;
    const safeDiagramId = `mermaid_${rawId.replace(/[^a-zA-Z0-9]/g, '')}_${Date.now()}`;
    renderWithLazyMermaid(safeDiagramId, code, themeMode === 'dark')
      .then((purified) => {
        if (!cancelled) {
          setSvgHtml(purified);
          setRenderError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setRenderError(err instanceof Error ? err.message : String(err));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [code, hasTabularChartData, rawId, themeMode]);

  const getCurrentSvgMarkup = useCallback((): string => {
    if (hasTabularChartData && nativeSvgRef.current) {
      const clone = nativeSvgRef.current.cloneNode(true) as SVGSVGElement;
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      return new XMLSerializer().serializeToString(clone);
    }
    return svgHtml;
  }, [hasTabularChartData, svgHtml]);

  const handleDownloadSvg = useCallback((): void => {
    const markup = getCurrentSvgMarkup();
    if (!markup) return;
    const blob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `grafik-${Date.now()}.svg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, [getCurrentSvgMarkup]);

  const handleDownloadPng = useCallback((): void => {
    const markup = getCurrentSvgMarkup();
    if (!markup) return;
    const svgBlob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const scale = 2;
      const w = Math.max(720, img.width || 720);
      const h = Math.max(380, img.height || 380);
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
  }, [getCurrentSvgMarkup, parsedChart.title, themeMode]);

  const handleDownloadExcel = useCallback((): void => {
    const safeName = parsedChart.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .slice(0, 36);
    void downloadChartsAsExcelWorkbook([code], `grafik_${safeName || 'chart'}.xlsx`).catch(
      (error: unknown) => setRenderError(error instanceof Error ? error.message : String(error))
    );
  }, [code, parsedChart.title]);

  const handleDownloadCsv = useCallback((): void => {
    downloadChartRowsAsCsv(code);
  }, [code]);

  if (renderError && !hasTabularChartData) {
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

  const isDark = themeMode === 'dark';
  const textPrimary = isDark ? '#f8fafc' : '#0f172a';
  const textSecondary = isDark ? '#cbd5e1' : '#334155';
  const textMuted = isDark ? '#94a3b8' : '#64748b';
  const gridStroke = isDark ? '#272b36' : '#e2e8f0';
  const bgSurface = isDark ? '#14161b' : '#ffffff';

  const rows = parsedChart.rows;
  const maxAbsVal = Math.max(
    1,
    ...rows.map((r) => (Number.isFinite(r.Nilai) ? Math.abs(r.Nilai) : 0))
  );
  const hoveredItem = hoveredIdx !== null ? rows[hoveredIdx] ?? null : null;

  const renderNativeSvgChart = (): React.ReactElement => {
    const svgW = 700;
    const svgH = chartKind === 'pie' ? 320 : 340;
    const padLeft = 64;
    const padRight = 28;
    const padTop = 52;
    const padBottom = 68;
    const plotW = svgW - padLeft - padRight;
    const plotH = svgH - padTop - padBottom;

    if (chartKind === 'pie') {
      const total = Math.max(
        0.0001,
        rows.reduce((acc, r) => acc + Math.max(0, r.Nilai), 0)
      );
      const cx = 195;
      const cy = 175;
      const outerR = 96;
      const innerR = 50;
      let startAngle = -Math.PI / 2;

      return (
        <svg
          ref={nativeSvgRef}
          viewBox={`0 0 ${svgW} ${svgH}`}
          width="100%"
          style={{ maxWidth: '700px', height: 'auto', display: 'block' }}
        >
          <rect width={svgW} height={svgH} fill={bgSurface} rx="8" />
          <text
            x={24}
            y={30}
            fill={textPrimary}
            fontSize="14"
            fontWeight="700"
            fontFamily="Inter, system-ui, sans-serif"
          >
            {parsedChart.title}
          </text>
          {rows.map((r, idx) => {
            const val = Math.max(0, r.Nilai);
            const angle = (val / total) * Math.PI * 2;
            const endAngle = startAngle + angle;
            const largeArc = angle > Math.PI ? 1 : 0;
            const x1 = cx + outerR * Math.cos(startAngle);
            const y1 = cy + outerR * Math.sin(startAngle);
            const x2 = cx + outerR * Math.cos(endAngle);
            const y2 = cy + outerR * Math.sin(endAngle);
            const ix1 = cx + innerR * Math.cos(endAngle);
            const iy1 = cy + innerR * Math.sin(endAngle);
            const ix2 = cx + innerR * Math.cos(startAngle);
            const iy2 = cy + innerR * Math.sin(startAngle);
            startAngle = endAngle;
            const color = CHART_PALETTE[idx % CHART_PALETTE.length]!;
            const d =
              rows.length === 1
                ? `M ${cx} ${cy - outerR} A ${outerR} ${outerR} 0 1 1 ${cx - 0.01} ${cy - outerR} Z`
                : `M ${x1} ${y1} A ${outerR} ${outerR} 0 ${largeArc} 1 ${x2} ${y2} L ${ix1} ${iy1} A ${innerR} ${innerR} 0 ${largeArc} 0 ${ix2} ${iy2} Z`;
            return (
              <path
                key={r.Kategori + idx}
                d={d}
                fill={color}
                stroke={bgSurface}
                strokeWidth={2}
                opacity={hoveredIdx === null || hoveredIdx === idx ? 1 : 0.45}
                style={{ cursor: 'pointer', transition: 'opacity 0.15s' }}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              />
            );
          })}
          {rows.slice(0, 8).map((r, idx) => {
            const color = CHART_PALETTE[idx % CHART_PALETTE.length]!;
            const ly = 74 + idx * 28;
            return (
              <g
                key={`leg_${idx}`}
                style={{ cursor: 'pointer' }}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              >
                <rect x={335} y={ly - 10} width={12} height={12} rx={3} fill={color} />
                <text
                  x={354}
                  y={ly}
                  fill={hoveredIdx === idx ? textPrimary : textSecondary}
                  fontSize="12"
                  fontWeight={hoveredIdx === idx ? '700' : '500'}
                  fontFamily="Inter, system-ui, sans-serif"
                >
                  {r.Kategori.slice(0, 26)} — {r.Nilai.toLocaleString()} ({r.Persentase_Pct}%)
                </text>
              </g>
            );
          })}
        </svg>
      );
    }

    const ticks = [0, 0.25, 0.5, 0.75, 1];
    const stepX = plotW / Math.max(1, rows.length);
    const barW = Math.min(54, Math.max(14, stepX * 0.58));

    const points = rows.map((r, idx) => {
      const cx = padLeft + stepX * idx + stepX / 2;
      const ratio = Math.max(0, Math.min(1, Math.abs(r.Nilai) / maxAbsVal));
      const cy = padTop + plotH - ratio * plotH;
      return { cx, cy, ratio, row: r, idx };
    });

    const linePath = points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.cx.toFixed(1)} ${p.cy.toFixed(1)}`)
      .join(' ');

    return (
      <svg
        ref={nativeSvgRef}
        viewBox={`0 0 ${svgW} ${svgH}`}
        width="100%"
        style={{ maxWidth: '700px', height: 'auto', display: 'block' }}
      >
        <rect width={svgW} height={svgH} fill={bgSurface} rx="8" />
        <text
          x={padLeft}
          y={28}
          fill={textPrimary}
          fontSize="14"
          fontWeight="700"
          fontFamily="Inter, system-ui, sans-serif"
        >
          {parsedChart.title}
        </text>

        {ticks.map((t) => {
          const y = padTop + plotH - t * plotH;
          const val = Number((maxAbsVal * t).toFixed(maxAbsVal >= 10 ? 0 : 2));
          return (
            <g key={t}>
              <line
                x1={padLeft}
                y1={y}
                x2={svgW - padRight}
                y2={y}
                stroke={gridStroke}
                strokeDasharray={t === 0 ? undefined : '3 3'}
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                fill={textMuted}
                fontSize="10.5"
                fontFamily="Inter, system-ui, sans-serif"
              >
                {val.toLocaleString()}
              </text>
            </g>
          );
        })}

        {chartKind === 'bar' &&
          points.map((p) => {
            const h = Math.max(3, p.ratio * plotH);
            const x = p.cx - barW / 2;
            const y = padTop + plotH - h;
            const color = CHART_PALETTE[p.idx % CHART_PALETTE.length]!;
            const isHovered = hoveredIdx === p.idx;
            return (
              <g
                key={p.idx}
                style={{ cursor: 'pointer' }}
                onMouseEnter={() => setHoveredIdx(p.idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              >
                <rect
                  x={x}
                  y={y}
                  width={barW}
                  height={h}
                  rx={4}
                  fill={color}
                  opacity={hoveredIdx === null || isHovered ? 0.94 : 0.45}
                />
                <text
                  x={p.cx}
                  y={y - 6}
                  textAnchor="middle"
                  fill={isHovered ? textPrimary : textSecondary}
                  fontSize="10.5"
                  fontWeight={isHovered ? '700' : '600'}
                  fontFamily="Inter, system-ui, sans-serif"
                >
                  {p.row.Nilai.toLocaleString()}
                </text>
              </g>
            );
          })}

        {chartKind === 'line' && (
          <>
            <path d={linePath} fill="none" stroke="#2563eb" strokeWidth={2.75} />
            {points.map((p) => {
              const isHovered = hoveredIdx === p.idx;
              return (
                <g
                  key={p.idx}
                  style={{ cursor: 'pointer' }}
                  onMouseEnter={() => setHoveredIdx(p.idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                >
                  <circle
                    cx={p.cx}
                    cy={p.cy}
                    r={isHovered ? 6.5 : 4.5}
                    fill="#2563eb"
                    stroke={bgSurface}
                    strokeWidth={2}
                  />
                  <text
                    x={p.cx}
                    y={p.cy - 10}
                    textAnchor="middle"
                    fill={textSecondary}
                    fontSize="10.5"
                    fontWeight="600"
                    fontFamily="Inter, system-ui, sans-serif"
                  >
                    {p.row.Nilai.toLocaleString()}
                  </text>
                </g>
              );
            })}
          </>
        )}

        {points.map((p) => {
          const shortLabel =
            p.row.Kategori.length > 14 ? `${p.row.Kategori.slice(0, 13)}…` : p.row.Kategori;
          return (
            <text
              key={`lbl_${p.idx}`}
              x={p.cx}
              y={padTop + plotH + 20}
              textAnchor="middle"
              fill={hoveredIdx === p.idx ? textPrimary : textSecondary}
              fontSize="11"
              fontWeight={hoveredIdx === p.idx ? '700' : '500'}
              fontFamily="Inter, system-ui, sans-serif"
            >
              {shortLabel}
            </text>
          );
        })}
      </svg>
    );
  };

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
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span
            style={{
              fontSize: '11.5px',
              fontWeight: 600,
              color: 'var(--text-secondary)',
            }}
          >
            Grafik Interaktif
          </span>
          {hasTabularChartData && !showSource && (
            <div
              style={{
                display: 'inline-flex',
                borderRadius: '5px',
                border: '1px solid var(--border-strong)',
                overflow: 'hidden',
                backgroundColor: 'var(--bg-card)',
              }}
            >
              {(
                [
                  ['bar', 'Batang'],
                  ['line', 'Garis'],
                  ['pie', 'Proporsi'],
                ] as const
              ).map(([kind, label]) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setChartKind(kind)}
                  style={{
                    border: 'none',
                    padding: '2px 8px',
                    fontSize: '11px',
                    fontWeight: chartKind === kind ? 600 : 500,
                    backgroundColor: chartKind === kind ? '#2563eb' : 'transparent',
                    color: chartKind === kind ? '#ffffff' : 'var(--text-secondary)',
                    cursor: 'pointer',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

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
              color: 'var(--text-primary)',
              fontSize: '11px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
            title="Unduh gambar grafik resolusi tinggi (.png)"
          >
            Unduh PNG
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

      {hasTabularChartData && hoveredItem && !showSource && (
        <div
          style={{
            padding: '6px 14px',
            backgroundColor: 'var(--badge-blue-bg)',
            borderBottom: '1px solid var(--border-light)',
            color: 'var(--badge-blue-text)',
            fontSize: '11.5px',
            display: 'flex',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
          }}
        >
          <span>
            <strong>{hoveredItem.Kategori}</strong>
          </span>
          <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
            Nilai: {hoveredItem.Nilai.toLocaleString()} · Proporsi: {hoveredItem.Persentase_Pct}%
          </span>
        </div>
      )}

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
            padding: '16px',
            overflowX: 'auto',
            backgroundColor: 'var(--bg-card)',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            minHeight: '180px',
          }}
        >
          {hasTabularChartData ? (
            <div
              style={{
                width: '100%',
                display: 'flex',
                justifyContent: 'center',
                transform: `scale(${zoom / 100})`,
                transformOrigin: 'center center',
                transition: 'transform 0.15s ease',
              }}
            >
              {renderNativeSvgChart()}
            </div>
          ) : (
            <div
              style={{
                transform: `scale(${zoom / 100})`,
                transformOrigin: 'center center',
                transition: 'transform 0.15s ease',
                display: 'inline-block',
              }}
              dangerouslySetInnerHTML={{ __html: svgHtml }}
            />
          )}
        </div>
      )}
    </div>
  );
}

export default MermaidBlock;
