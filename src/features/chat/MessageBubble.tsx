import React, { useCallback, useMemo, useRef, useState } from 'react';
import { formatPrewarmedSchemas } from '../../core/agent/systemPrompt';
import { formatAblationConfigLabel } from '../../core/agent/trace';
import { dedupeSuggestionPrompts } from '../../core/agent/suggestionIntent';
import {
  downloadChartsAsExcelWorkbook,
  extractMermaidBlocks,
} from '../../core/parsing/extractMermaidBlocks';
import { formatCleanPlainTextSummary } from '../../core/parsing/formatCleanReportHtml';
import { verifyFaithfulness } from '../../core/parsing/verifyFaithfulness';
import type { ChatMessage } from '../../core/types';
import { useLanguage } from '../LanguageProvider';
import { TraceEntry } from '../trace/TraceEntry';
import { useSession } from '../SessionProvider';
import {
  extractSuggestionsFromContent,
  MessageRenderer,
  parseSuggestionBadge,
} from './MessageRenderer';

export interface MessageBubbleProps {
  message: ChatMessage;
  fallbackSuggestions?: string[];
  onSelectSuggestion?: (prompt: string) => void;
  canInteract?: boolean;
}

function formatBytesCompact(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function MessageBubble({
  message,
  fallbackSuggestions = [],
  onSelectSuggestion,
  canInteract = true,
}: MessageBubbleProps): React.ReactElement {
  const { lang } = useLanguage();
  const isUser = message.role === 'user';
  const { messages, tables, tableSchemas, downloadTableCsv, downloadTableWithChartsExcel } =
    useSession();
  const [copied, setCopied] = useState<boolean>(false);
  const [processOpen, setProcessOpen] = useState<boolean>(false);
  const [faithfulnessOpen, setFaithfulnessOpen] = useState<boolean>(false);
  const [telemetryOpen, setTelemetryOpen] = useState<boolean>(false);
  const [forensicSketchOpen, setForensicSketchOpen] = useState<boolean>(false);
  const printableContentRef = useRef<HTMLDivElement | null>(null);

  const { cleanContent, suggestions: parsedSuggestions } = useMemo(
    () => extractSuggestionsFromContent(message.content),
    [message.content]
  );

  const mermaidChartCodes = useMemo(
    () => extractMermaidBlocks(cleanContent).map((m) => m.code),
    [cleanContent]
  );

  const priorUserPrompts = useMemo<string[]>(() => {
    const idx = messages.findIndex((m) => m.id === message.id);
    const slice = idx >= 0 ? messages.slice(0, idx + 1) : messages;
    return slice.filter((m) => m.role === 'user').map((m) => m.content);
  }, [message.id, messages]);

  const activeSuggestions = useMemo<string[]>(() => {
    const source =
      parsedSuggestions.length > 0 ? parsedSuggestions : fallbackSuggestions;
    return dedupeSuggestionPrompts(source, 4, priorUserPrompts);
  }, [fallbackSuggestions, parsedSuggestions, priorUserPrompts]);

  const traceList = message.traces ?? [];
  const telemetry = message.telemetry;

  const faithfulnessReport = useMemo(() => {
    if (isUser || message.isStreaming || !cleanContent || traceList.length === 0) {
      return null;
    }
    return verifyFaithfulness(cleanContent, traceList);
  }, [cleanContent, isUser, message.isStreaming, traceList]);

  const handleCopy = useCallback((): void => {
    if (!cleanContent) return;
    const summaryText = formatCleanPlainTextSummary(cleanContent);
    void navigator.clipboard.writeText(summaryText || cleanContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }, [cleanContent]);

  const handleSavePdf = useCallback((): void => {
    if (!printableContentRef.current) return;
    const primaryTable = tables[0]?.tableName ?? tableSchemas[0]?.tableName ?? 'Dataset';
    const totalRows = tables[0]?.rowCount ?? tableSchemas[0]?.rowCount ?? 0;
    const totalCols = tableSchemas[0]?.columnCount ?? tableSchemas[0]?.columns.length ?? 0;

    // Clone rendered content and strip interactive controls so only clean text, full tables & SVG charts print
    const clone = printableContentRef.current.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('button, input').forEach((el) => el.remove());

    const nowFormatted = new Date().toLocaleString('id-ID', {
      dateStyle: 'long',
      timeStyle: 'short',
    });
    const accuracyInfo = faithfulnessReport
      ? `Akurasi Angka Terverifikasi: ${faithfulnessReport.scorePercent}%`
      : 'Diproses 100% Lokal di Perangkat';

    const printHtml = `<!doctype html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Laporan Analisis - ${primaryTable}</title>
  <style>
    :root {
      --bg-app: #ffffff;
      --bg-card: #ffffff;
      --bg-subtle: #f1f5f9;
      --bg-muted: #f8fafc;
      --border-subtle: #e2e8f0;
      --border-light: #cbd5e1;
      --border-strong: #94a3b8;
      --text-primary: #0f172a;
      --text-body: #1e293b;
      --text-secondary: #334155;
      --text-muted: #64748b;
    }
    @page {
      size: A4;
      margin: 15mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      margin: 0;
      padding: 0;
      font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #0f172a;
      background: #ffffff;
      font-size: 12.5px;
      line-height: 1.6;
    }
    .pdf-header {
      border-bottom: 2px solid #2563eb;
      padding-bottom: 10px;
      margin-bottom: 18px;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 12px;
    }
    .pdf-brand {
      font-size: 18px;
      font-weight: 700;
      color: #0f172a;
      margin: 0 0 3px 0;
    }
    .pdf-sub {
      font-size: 11.5px;
      color: #475569;
      margin: 0;
    }
    .pdf-meta {
      text-align: right;
      font-size: 11px;
      color: #475569;
    }
    h1, h2, h3, h4 {
      color: #0f172a !important;
      margin: 14px 0 6px 0;
      page-break-after: avoid;
    }
    p, li {
      color: #1e293b !important;
    }
    div {
      max-height: none !important;
      overflow: visible !important;
    }
    table {
      width: 100% !important;
      border-collapse: collapse !important;
      margin: 10px 0 !important;
      font-size: 11px !important;
      page-break-inside: auto;
    }
    tr {
      page-break-inside: avoid;
      background: #ffffff !important;
    }
    th {
      background: #f1f5f9 !important;
      color: #0f172a !important;
      border: 1px solid #cbd5e1 !important;
      padding: 6px 8px !important;
      font-weight: 600 !important;
    }
    td {
      color: #1e293b !important;
      border: 1px solid #e2e8f0 !important;
      padding: 6px 8px !important;
    }
    pre, code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      background: #f8fafc !important;
      color: #0f172a !important;
    }
    pre {
      border: 1px solid #cbd5e1 !important;
      border-radius: 6px;
      padding: 10px !important;
      white-space: pre-wrap !important;
      word-break: break-word !important;
    }
    svg {
      max-width: 100% !important;
      height: auto !important;
      background: #ffffff !important;
    }
    svg text {
      fill: #0f172a !important;
    }
  </style>
</head>
<body>
  <div class="pdf-header">
    <div>
      <div class="pdf-brand">Laporan Analisis Data — Tabula</div>
      <div class="pdf-sub">Sumber Tabel: <strong>${primaryTable}</strong> (${totalRows.toLocaleString()} baris · ${totalCols} kolom)</div>
    </div>
    <div class="pdf-meta">
      <div>${nowFormatted}</div>
      <div>${accuracyInfo}</div>
    </div>
  </div>
  <div class="pdf-content">${clone.innerHTML}</div>
</body>
</html>`;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      return;
    }
    doc.open();
    doc.write(printHtml);
    doc.close();

    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => {
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }, 1500);
    }, 250);
  }, [faithfulnessReport, tableSchemas, tables]);

  if (isUser) {
    return (
      <div
        style={{
          display: 'flex',
          justifyContent: 'flex-end',
          marginBottom: '16px',
        }}
      >
        <div
          style={{
            maxWidth: '78%',
            padding: '10px 14px',
            borderRadius: '10px',
            backgroundColor: 'var(--user-bubble-bg)',
            border: '1px solid var(--user-bubble-border)',
            color: 'var(--user-bubble-text)',
            fontSize: '13.5px',
            fontWeight: 500,
            lineHeight: 1.5,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          }}
        >
          {message.content}
        </div>
      </div>
    );
  }

  const hasProcess = traceList.length > 0 || Boolean(message.activeToolStatus);
  const totalMs = telemetry?.duckdbLatencyMs ?? traceList.reduce((acc, t) => acc + t.durationMs, 0);
  const modelLabel =
    (telemetry?.modelId ?? message.modelId) === 'deepseek-v4-flash'
      ? 'Cepat'
      : 'Lengkap';

  const showFollowUps =
    !message.isStreaming &&
    !message.error &&
    cleanContent.length > 0 &&
    activeSuggestions.length > 0 &&
    Boolean(onSelectSuggestion);

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        marginBottom: '22px',
      }}
    >
      <div
        style={{
          width: '100%',
          padding: '16px 20px',
          borderRadius: '10px',
          backgroundColor: 'var(--bg-card)',
          border: '1px solid var(--border-light)',
          boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
        }}
      >
        {/* Clean Minimalist Report Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
            paddingBottom: '10px',
            marginBottom: '12px',
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span
              style={{
                fontSize: '12.5px',
                fontWeight: 600,
                color: 'var(--text-primary)',
              }}
            >
              Hasil Analisis
            </span>

            {/* Numerical Verification Trigger */}
            {faithfulnessReport && (
              <button
                type="button"
                onClick={() => setFaithfulnessOpen((prev) => !prev)}
                title="Klik untuk melihat rincian kecocokan setiap angka terhadap database"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '2px 8px',
                  borderRadius: '4px',
                  border: `1px solid ${
                    faithfulnessReport.scorePercent >= 90 ? 'var(--badge-green-border)' : 'var(--badge-amber-border)'
                  }`,
                  backgroundColor:
                    faithfulnessReport.scorePercent >= 90 ? 'var(--badge-green-bg)' : 'var(--badge-amber-bg)',
                  color: faithfulnessReport.scorePercent >= 90 ? 'var(--badge-green-text)' : 'var(--badge-amber-text)',
                  fontSize: '11px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <span>
                  {telemetry?.faithfulnessAutoCorrected
                    ? `Akurasi Angka ${faithfulnessReport.scorePercent}% (Dikoreksi)`
                    : `Akurasi Angka ${faithfulnessReport.scorePercent}%`}
                </span>
              </button>
            )}

            {/* Local Privacy & Speed Trigger */}
            {telemetry && !message.isStreaming && (
              <button
                type="button"
                onClick={() => setTelemetryOpen((prev) => !prev)}
                title="Klik untuk melihat rincian privasi lokal & kecepatan pemrosesan"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '2px 8px',
                  borderRadius: '4px',
                  border: '1px solid var(--border-light)',
                  backgroundColor: 'var(--bg-muted)',
                  color: 'var(--text-secondary)',
                  fontSize: '11px',
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                <span>Diproses Lokal</span>
                <span style={{ color: 'var(--border-strong)' }}>·</span>
                <span>{(telemetry.totalLatencyMs / 1000).toFixed(1)} dtk</span>
              </button>
            )}

            {telemetry && telemetry.selfHealedCount > 0 && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  padding: '2px 8px',
                  borderRadius: '4px',
                  border: '1px solid var(--border-light)',
                  backgroundColor: 'var(--bg-muted)',
                  color: 'var(--text-secondary)',
                  fontSize: '11px',
                  fontWeight: 500,
                }}
              >
                SQL Diperbaiki Otomatis ({telemetry.selfHealedCount})
              </span>
            )}
          </div>

          {cleanContent && !message.isStreaming && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={handleSavePdf}
                title="Cetak atau simpan laporan hasil analisis, tabel, dan grafik sebagai PDF"
                style={{
                  border: '1px solid #2563eb',
                  backgroundColor: '#2563eb',
                  color: '#ffffff',
                  fontSize: '11.5px',
                  fontWeight: 600,
                  borderRadius: '5px',
                  cursor: 'pointer',
                  padding: '3px 10px',
                }}
              >
                Simpan PDF
              </button>

              <button
                type="button"
                onClick={handleCopy}
                style={{
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-card)',
                  color: copied ? 'var(--badge-green-text)' : 'var(--text-secondary)',
                  fontSize: '11.5px',
                  fontWeight: 500,
                  borderRadius: '5px',
                  cursor: 'pointer',
                  padding: '3px 9px',
                }}
              >
                {copied ? 'Tersalin ✓' : 'Salin Ringkasan'}
              </button>
            </div>
          )}
        </div>

        {/* Collapsible Privacy & Offloading Inspector Panel */}
        {telemetry && telemetryOpen && (
          <div
            style={{
              marginBottom: '14px',
              padding: '12px 14px',
              borderRadius: '8px',
              border: '1px solid var(--border-strong)',
              backgroundColor: 'var(--bg-muted)',
              fontSize: '11.5px',
              color: 'var(--text-secondary)',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '8px',
                borderBottom: '1px solid var(--border-light)',
                paddingBottom: '7px',
              }}
            >
              <span style={{ color: 'var(--text-primary)', fontWeight: 600, fontSize: '12px' }}>
                Rincian Keamanan Privasi Lokal & Pembagian Beban Komputasi
              </span>
              {telemetry.provenanceHash && (
                <span
                  style={{
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                    fontSize: '10.5px',
                    padding: '2px 7px',
                    borderRadius: '4px',
                    backgroundColor: 'var(--bg-card)',
                    border: '1px solid var(--border-light)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  Kode Audit: 0x{telemetry.provenanceHash}
                </span>
              )}
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                gap: '10px',
              }}
            >
              <div
                style={{
                  padding: '9px 11px',
                  borderRadius: '6px',
                  backgroundColor: 'var(--bg-card)',
                  border: '1px solid var(--border-light)',
                }}
              >
                <div style={{ color: 'var(--text-primary)', fontWeight: 600, marginBottom: '4px' }}>
                  1. Proteksi Privasi Data (Zero Raw-Row)
                </div>
                <div>
                  Ukuran Tabel di Memori Lokal:{' '}
                  <strong>{formatBytesCompact(telemetry.rawDatasetBytes)}</strong> (
                  {(tables[0]?.rowCount ?? 0).toLocaleString()} baris)
                </div>
                <div>
                  Ringkasan Statistik ke Layanan Bahasa:{' '}
                  <strong>{formatBytesCompact(telemetry.llmPayloadBytes)}</strong> (
                  <strong style={{ color: 'var(--badge-green-text)' }}>0 baris mentah</strong>)
                </div>
                <div>
                  Rasio Data Tetap Lokal:{' '}
                  <strong style={{ color: 'var(--badge-blue-text)' }}>
                    {telemetry.privacyReductionPercent}% terproteksi
                  </strong>
                </div>
              </div>

              <div
                style={{
                  padding: '9px 11px',
                  borderRadius: '6px',
                  backgroundColor: 'var(--bg-card)',
                  border: '1px solid var(--border-light)',
                }}
              >
                <div style={{ color: 'var(--text-primary)', fontWeight: 600, marginBottom: '4px' }}>
                  2. Pembagian Beban Komputasi Hibrida
                </div>
                <div>
                  Database Lokal (DuckDB-WASM):{' '}
                  <strong>{telemetry.duckdbLatencyMs} ms</strong> (pemindaian & statistik)
                </div>
                <div>
                  Sintesis Bahasa ({modelLabel}):{' '}
                  <strong>{telemetry.llmLatencyMs} ms</strong> (narasi)
                </div>
                <div>
                  Efisiensi Token:{' '}
                  <strong style={{ color: 'var(--badge-green-text)' }}>
                    ~{Math.max(120, Math.round(telemetry.llmPayloadBytes / 4)).toLocaleString()} token
                  </strong>{' '}
                  (vs ~{Math.max(500, Math.round(telemetry.rawDatasetBytes / 4)).toLocaleString()}{' '}
                  tanpa database lokal)
                </div>
              </div>

              <div
                style={{
                  padding: '9px 11px',
                  borderRadius: '6px',
                  backgroundColor: 'var(--bg-card)',
                  border: '1px solid var(--border-light)',
                }}
              >
                <div style={{ color: 'var(--text-primary)', fontWeight: 600, marginBottom: '4px' }}>
                  3. Status Eksekusi & Keamanan Kolom
                </div>
                <div>
                  Konfigurasi:{' '}
                  <strong style={{ color: 'var(--text-primary)' }}>
                    {formatAblationConfigLabel(telemetry.ablationConfig)}
                  </strong>
                </div>
                <div>
                  Kueri Database: <strong>{telemetry.sqlQueryCount}</strong> (Diperbaiki:{' '}
                  <strong>{telemetry.selfHealedCount}</strong>)
                </div>
                <div>
                  Penyaringan Identitas Sensitif (PII):{' '}
                  <strong style={{ color: 'var(--badge-green-text)' }}>Aktif di Browser</strong>
                </div>
                {tableSchemas[0] && (
                  <div style={{ marginTop: '3px', fontSize: '10.5px', color: 'var(--text-muted)' }}>
                    {(() => {
                      const piiCols = tableSchemas[0].columns
                        .filter((c) => c.isPiiProtected)
                        .map((c) => c.name);
                      return piiCols.length > 0
                        ? `Kolom disensor otomatis (${piiCols.length}): ${piiCols.join(', ')} (metode: deteksi pola identitas & rasio nilai unik >85%).`
                        : 'Tidak ditemukan kolom identitas pribadi berisiko tinggi.';
                    })()}
                  </div>
                )}
              </div>
            </div>

            {tableSchemas.length > 0 && (
              <div>
                <button
                  type="button"
                  onClick={() => setForensicSketchOpen((prev) => !prev)}
                  style={{
                    border: '1px solid var(--border-strong)',
                    backgroundColor: 'var(--bg-card)',
                    color: 'var(--text-secondary)',
                    fontSize: '11px',
                    fontWeight: 500,
                    padding: '4px 10px',
                    borderRadius: '5px',
                    cursor: 'pointer',
                  }}
                >
                  {forensicSketchOpen
                    ? 'Sembunyikan Bukti Payload Sketsa Statistik ▲'
                    : 'Lihat Bukti Teks Sketsa Statistik yang Dikirim (0 Baris Mentah) ▼'}
                </button>

                {forensicSketchOpen && (
                  <pre
                    style={{
                      marginTop: '8px',
                      padding: '10px',
                      borderRadius: '6px',
                      backgroundColor: 'var(--bg-card)',
                      border: '1px solid var(--border-light)',
                      color: 'var(--text-secondary)',
                      fontSize: '11px',
                      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                      overflowX: 'auto',
                      maxHeight: '165px',
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    {formatPrewarmedSchemas(
                      tableSchemas,
                      telemetry.ablationConfig?.statisticalSketching ?? true
                    )}
                  </pre>
                )}
              </div>
            )}
          </div>
        )}

        {/* Collapsible 3-Tier Numerical Verification Audit Panel */}
        {faithfulnessReport && faithfulnessOpen && (
          <div
            style={{
              marginBottom: '14px',
              padding: '12px 14px',
              borderRadius: '8px',
              border: '1px solid var(--border-strong)',
              backgroundColor: 'var(--bg-muted)',
              display: 'flex',
              flexDirection: 'column',
              gap: '9px',
            }}
          >
            <div
              style={{
                fontSize: '12px',
                fontWeight: 600,
                color: 'var(--text-primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '8px',
                borderBottom: '1px solid var(--border-light)',
                paddingBottom: '7px',
              }}
            >
              <span>
                Rincian Verifikasi Angka Otomatis terhadap Database Lokal (DuckDB)
              </span>
              <span style={{ color: 'var(--badge-green-text)' }}>
                {faithfulnessReport.verifiedCount} dari {faithfulnessReport.totalClaims} angka cocok (
                {faithfulnessReport.scorePercent}%)
              </span>
            </div>

            <div
              style={{
                padding: '8px 10px',
                borderRadius: '6px',
                backgroundColor: 'var(--bg-card)',
                border: '1px solid var(--border-light)',
                fontSize: '11px',
                color: 'var(--text-secondary)',
                lineHeight: 1.45,
              }}
            >
              {telemetry?.faithfulnessAutoCorrected ? (
                <>
                  <strong style={{ color: 'var(--text-primary)' }}>
                    Mengapa tertulis "(Dikoreksi)"?
                  </strong>{' '}
                  Pada draf awal AI, kecocokan angka tercatat{' '}
                  <strong>{telemetry.preCorrectionFaithfulnessPercent ?? 0}%</strong>. Sistem
                  menjalankan <em>Closed-Loop Numerical Repair</em> untuk mencocokkan ulang dan
                  mengoreksi angka yang meleset langsung ke hasil perhitungan SQL tabel asli hingga
                  mencapai <strong>{faithfulnessReport.scorePercent}%</strong>.
                </>
              ) : (
                <>
                  <strong style={{ color: 'var(--text-primary)' }}>
                    Metode Verifikasi 3-Tingkat:
                  </strong>{' '}
                  Setiap angka pada laporan dicocokkan otomatis terhadap hasil kueri SQL tabel asli
                  (Tier-1), turunan selisih/persentase (Tier-2), dan kesesuaian arah statistik
                  (Tier-3) untuk mencegah halusinasi angka.
                </>
              )}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '7px', fontSize: '11px' }}>
              <span
                style={{
                  padding: '2px 8px',
                  borderRadius: '4px',
                  backgroundColor: 'var(--badge-green-bg)',
                  border: '1px solid var(--badge-green-border)',
                  color: 'var(--badge-green-text)',
                  fontWeight: 600,
                }}
              >
                Tier-1 Cocok Langsung SQL:{' '}
                {faithfulnessReport.verifiedCount -
                  (faithfulnessReport.algebraicVerifiedCount ?? 0)}
              </span>

              <span
                style={{
                  padding: '2px 8px',
                  borderRadius: '4px',
                  backgroundColor: 'var(--badge-blue-bg)',
                  border: '1px solid var(--badge-blue-border)',
                  color: 'var(--badge-blue-text)',
                  fontWeight: 600,
                }}
              >
                Tier-2 Hitungan Selisih / Persentase:{' '}
                {faithfulnessReport.algebraicVerifiedCount ?? 0}
              </span>

              <span
                style={{
                  padding: '2px 8px',
                  borderRadius: '4px',
                  backgroundColor:
                    (faithfulnessReport.semanticContradictions?.length ?? 0) === 0
                      ? 'var(--bg-card)'
                      : 'var(--badge-red-bg)',
                  border: `1px solid ${
                    (faithfulnessReport.semanticContradictions?.length ?? 0) === 0
                      ? 'var(--border-light)'
                      : 'var(--badge-red-border)'
                  }`,
                  color:
                    (faithfulnessReport.semanticContradictions?.length ?? 0) === 0
                      ? 'var(--text-secondary)'
                      : 'var(--badge-red-text)',
                  fontWeight: 600,
                }}
              >
                Tier-3 Kesesuaian Arah & Signifikansi:{' '}
                {faithfulnessReport.semanticContradictions?.length ?? 0} Kontradiksi
              </span>

              <span
                style={{
                  padding: '2px 8px',
                  borderRadius: '4px',
                  backgroundColor: 'var(--badge-amber-bg)',
                  border: '1px solid var(--badge-amber-border)',
                  color: 'var(--badge-amber-text)',
                  fontWeight: 600,
                }}
              >
                Kontekstual / Belum Terverifikasi:{' '}
                {faithfulnessReport.totalClaims - faithfulnessReport.verifiedCount}
              </span>
            </div>

            {faithfulnessReport.semanticContradictions &&
              faithfulnessReport.semanticContradictions.length > 0 && (
                <div
                  style={{
                    padding: '6px 10px',
                    borderRadius: '6px',
                    backgroundColor: 'var(--badge-red-bg)',
                    border: '1px solid var(--badge-red-border)',
                    color: 'var(--badge-red-text)',
                    fontSize: '11px',
                  }}
                >
                  Catatan Tier-3: {faithfulnessReport.semanticContradictions.join(' | ')}
                </div>
              )}

            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '6px',
                maxHeight: '165px',
                overflowY: 'auto',
              }}
            >
              {faithfulnessReport.claims.map((claim, idx) => {
                const isAlgebraic =
                  claim.verified && claim.sourceLabel?.startsWith('Derived(');
                return (
                  <span
                    key={idx}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '3px 8px',
                      borderRadius: '5px',
                      backgroundColor: 'var(--bg-card)',
                      border: `1px solid ${
                        !claim.verified
                          ? 'var(--badge-amber-border)'
                          : isAlgebraic
                            ? 'var(--badge-blue-border)'
                            : 'var(--badge-green-border)'
                      }`,
                      fontSize: '11px',
                      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                    }}
                  >
                    <span
                      style={{
                        fontSize: '9.5px',
                        fontWeight: 700,
                        padding: '1px 4px',
                        borderRadius: '3px',
                        backgroundColor: !claim.verified
                          ? 'var(--badge-amber-bg)'
                          : isAlgebraic
                            ? 'var(--badge-blue-bg)'
                            : 'var(--badge-green-bg)',
                        color: !claim.verified
                          ? 'var(--badge-amber-text)'
                          : isAlgebraic
                            ? 'var(--badge-blue-text)'
                            : 'var(--badge-green-text)',
                      }}
                    >
                      {!claim.verified ? 'LAINNYA' : isAlgebraic ? 'T2-SELISIH' : 'T1-SQL'}
                    </span>
                    <strong style={{ color: 'var(--text-primary)' }}>{claim.rawToken}</strong>
                    <span style={{ color: 'var(--text-muted)', fontSize: '10px' }}>
                      {claim.verified
                        ? `← ${claim.sourceLabel ?? 'SQL'}`
                        : 'kontekstual'}
                    </span>
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {/* Clean Collapsible SQL Execution Process */}
        {hasProcess && (
          <div
            style={{
              marginBottom: cleanContent ? '14px' : '4px',
              borderRadius: '8px',
              border: '1px solid var(--border-light)',
              backgroundColor: 'var(--bg-muted)',
              overflow: 'hidden',
            }}
          >
            <button
              type="button"
              onClick={() => setProcessOpen((prev) => !prev)}
              style={{
                width: '100%',
                padding: '7px 12px',
                border: 'none',
                backgroundColor: 'var(--bg-muted)',
                color: 'var(--text-secondary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                cursor: 'pointer',
                fontSize: '12px',
                textAlign: 'left',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span
                  style={{
                    width: '7px',
                    height: '7px',
                    borderRadius: '999px',
                    backgroundColor: message.activeToolStatus ? '#2563eb' : '#16a34a',
                    animation: message.activeToolStatus ? 'pulse-dot 1s infinite ease-in-out' : 'none',
                    flexShrink: 0,
                  }}
                />
                <span style={{ fontWeight: 500 }}>
                  {message.activeToolStatus
                    ? message.activeToolStatus
                    : `Rincian Kueri Database (${traceList.length} langkah selesai)`}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {totalMs > 0 && (
                  <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>
                    {totalMs} ms
                  </span>
                )}
                <span style={{ color: 'var(--text-secondary)', fontSize: '11px', fontWeight: 500 }}>
                  {processOpen ? 'Tutup ▲' : 'Lihat SQL ▼'}
                </span>
              </div>
            </button>

            {processOpen && (
              <div
                style={{
                  padding: '10px 10px 2px 10px',
                  borderTop: '1px solid var(--border-light)',
                  backgroundColor: 'var(--bg-card)',
                }}
              >
                {traceList.length === 0 ? (
                  <div
                    style={{
                      fontSize: '12px',
                      color: 'var(--text-muted)',
                      padding: '4px 6px 10px 6px',
                    }}
                  >
                    Sedang memproses data...
                  </div>
                ) : (
                  traceList.map((trace, idx) => (
                    <TraceEntry key={trace.id} trace={trace} index={idx} />
                  ))
                )}
              </div>
            )}
          </div>
        )}

        {/* Main Analytical Content */}
        {cleanContent ? (
          <div ref={printableContentRef}>
            <MessageRenderer content={message.content} />
          </div>
        ) : null}

        {/* Clean File Export Card when charts or modified tables exist */}
        {!message.isStreaming &&
          tables.length > 0 &&
          !/Ingin (?:langsung menambahkan|menyimpan) kolom/i.test(cleanContent) &&
          (mermaidChartCodes.length > 0 ||
            traceList.some(
              (t) =>
                t.toolName === 'run_sql' &&
                /\b(create|alter|update|insert)\b/i.test(
                  String((t.args as { sql?: string })?.sql ?? '')
                )
            ) ||
            /\b(berhasil ditambahkan|telah ditambahkan|berhasil disimpan|siap diunduh)\b/i.test(
              cleanContent
            )) && (
            <div
              style={{
                marginTop: '16px',
                padding: '12px 14px',
                borderRadius: '8px',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-muted)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <span
                  style={{
                    fontSize: '12.5px',
                    fontWeight: 600,
                    color: 'var(--text-primary)',
                  }}
                >
                  {mermaidChartCodes.length > 0
                    ? `Unduh Hasil Tabel, Grafik & Catatan Metode (${tables[0]?.tableName})`
                    : `Unduh Tabel Aktif & Catatan Metode (${tables[0]?.tableName})`}
                </span>
                <span style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                  <strong>Excel (.xlsx)</strong> menyertakan lembar{' '}
                  <code>Catatan_Metode_Audit</code>
                  {mermaidChartCodes.length > 0 ? ` + ${mermaidChartCodes.length} grafik` : ''}, sedangkan{' '}
                  <strong>CSV (.csv)</strong> hanya berisi 1 tabel teks mentah ({tables[0]?.rowCount.toLocaleString()} baris).
                </span>
              </div>

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {tables.map((t) => (
                  <React.Fragment key={t.tableName}>
                    <button
                      type="button"
                      onClick={() => {
                        void downloadTableWithChartsExcel(t.tableName, mermaidChartCodes);
                      }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        padding: '6px 12px',
                        borderRadius: '6px',
                        border: 'none',
                        backgroundColor: '#2563eb',
                        color: '#ffffff',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Unduh Excel + Audit (.xlsx)
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        void downloadTableCsv(t.tableName);
                      }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        padding: '6px 12px',
                        borderRadius: '6px',
                        border: '1px solid var(--border-strong)',
                        backgroundColor: 'var(--bg-card)',
                        color: 'var(--text-secondary)',
                        fontSize: '12px',
                        fontWeight: 500,
                        cursor: 'pointer',
                      }}
                    >
                      Unduh Data Mentah (.csv)
                    </button>
                  </React.Fragment>
                ))}

                {mermaidChartCodes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      void downloadChartsAsExcelWorkbook(
                        mermaidChartCodes,
                        `ringkasan_grafik_${tables[0]?.tableName ?? 'data'}.xlsx`
                      ).catch((error: unknown) => window.alert(`Gagal menyiapkan Excel: ${error instanceof Error ? error.message : String(error)}`));
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      padding: '6px 12px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-strong)',
                      backgroundColor: 'var(--bg-card)',
                      color: 'var(--text-secondary)',
                      fontSize: '12px',
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    Excel Khusus Grafik
                  </button>
                )}
              </div>
            </div>
          )}

        {message.error && (
          <div
            style={{
              marginTop: '10px',
              padding: '12px 14px',
              borderRadius: '8px',
              backgroundColor: 'var(--badge-amber-bg)',
              border: '1px solid var(--badge-amber-border)',
              color: 'var(--text-primary)',
              fontSize: '12.5px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ fontWeight: 600, color: 'var(--badge-amber-text)' }}>
              {lang === 'en'
                ? 'AI Assistant is temporarily unavailable — your local analytics still work 100%.'
                : 'Asisten AI sedang tidak tersedia / mencapai batas — analisis lokal Anda tetap aktif 100%.'}
            </div>
            <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              {lang === 'en'
                ? 'You can continue exploring KPIs, interactive charts, and SQL queries locally in your browser without waiting for the AI API:'
                : 'Anda tetap bisa membuat grafik interaktif, filter KPI, dan menjalankan kueri SQL secara lokal di browser tanpa menunggu API AI:'}
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent('tabula-open-bi'))}
                style={{
                  padding: '6px 11px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: '#2563eb',
                  color: '#ffffff',
                  fontSize: '11.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {lang === 'en' ? 'Open BI Dashboard (No AI)' : 'Buka Dashboard BI (Tanpa AI)'}
              </button>
              {tables.length > 0 && (
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent('tabula-open-sql'))}
                  style={{
                    padding: '6px 11px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-strong)',
                    backgroundColor: 'var(--bg-card)',
                    color: 'var(--text-primary)',
                    fontSize: '11.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {lang === 'en' ? 'Open Local SQL Console' : 'Buka Konsol SQL Lokal'}
                </button>
              )}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', wordBreak: 'break-word' }}>
              {lang === 'en' ? 'Technical detail: ' : 'Detail teknis: '}
              {message.error}
            </div>
          </div>
        )}

        {/* Clean Follow-Up Analysis Cards */}
        {showFollowUps && (
          <div
            style={{
              marginTop: '18px',
              paddingTop: '14px',
              borderTop: '1px solid var(--border-light)',
            }}
          >
            <div
              style={{
                fontSize: '11.5px',
                fontWeight: 600,
                color: 'var(--text-muted)',
                marginBottom: '8px',
              }}
            >
              Analisis Lanjutan:
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                gap: '8px',
              }}
            >
              {activeSuggestions.map((promptText, idx) => {
                const item = parseSuggestionBadge(promptText);
                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={!canInteract}
                    onClick={() => {
                      if (canInteract && onSelectSuggestion) {
                        onSelectSuggestion(item.fullPrompt);
                      }
                    }}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      gap: '5px',
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-light)',
                      backgroundColor: 'var(--bg-muted)',
                      color: 'var(--text-primary)',
                      fontSize: '12px',
                      textAlign: 'left',
                      cursor: canInteract ? 'pointer' : 'not-allowed',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        width: '100%',
                      }}
                    >
                      <span
                        style={{
                          padding: '2px 6px',
                          borderRadius: '4px',
                          backgroundColor: item.badgeBg,
                          color: item.badgeColor,
                          fontSize: '10.5px',
                          fontWeight: 600,
                        }}
                      >
                        {item.category}
                      </span>
                      <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>→</span>
                    </div>
                    <span style={{ lineHeight: 1.4, color: 'var(--text-secondary)' }}>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
