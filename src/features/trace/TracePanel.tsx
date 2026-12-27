import React, { useMemo } from 'react';
import {
  buildBenchmarkRows,
  formatAblationConfigLabel,
  type BenchmarkTurnRow,
} from '../../core/agent/trace';
import { useLanguage } from '../LanguageProvider';
import { useSession } from '../SessionProvider';

export interface TracePanelProps {
  isOpen?: boolean;
  onClose?: () => void;
}

interface ModelAggregateStats {
  modelLabel: string;
  turns: number;
  avgFaithfulness: string;
  firstTryPassRate: string;
  selfHealedTotal: number;
  autoCorrectedTotal: number;
  avgDuckdbMs: number;
  avgLlmMs: number;
  avgPrivacyPct: string;
}

function computeModelAggregate(
  modelId: string,
  modelLabel: string,
  rows: BenchmarkTurnRow[]
): ModelAggregateStats {
  const subset = rows.filter((r) => r.modelId === modelId);
  if (subset.length === 0) {
    return {
      modelLabel,
      turns: 0,
      avgFaithfulness: '—',
      firstTryPassRate: '—',
      selfHealedTotal: 0,
      autoCorrectedTotal: 0,
      avgDuckdbMs: 0,
      avgLlmMs: 0,
      avgPrivacyPct: '—',
    };
  }

  const avgFaith =
    subset.reduce((acc, r) => acc + r.faithfulnessPercent, 0) / subset.length;
  const firstTryCount = subset.filter(
    (r) => r.executionStatus === 'First-Try Pass' || r.executionStatus === 'Schema-Only'
  ).length;
  const firstTryRate = (firstTryCount / subset.length) * 100;
  const selfHealed = subset.reduce((acc, r) => acc + r.selfHealedRetries, 0);
  const autoCorrected = subset.filter((r) => r.faithfulnessAutoCorrected).length;
  const avgDuck = Math.round(
    subset.reduce((acc, r) => acc + r.duckdbLatencyMs, 0) / subset.length
  );
  const avgLlm = Math.round(
    subset.reduce((acc, r) => acc + r.llmLatencyMs, 0) / subset.length
  );
  const avgPriv =
    subset.reduce((acc, r) => acc + r.privacyReductionPercent, 0) / subset.length;

  return {
    modelLabel,
    turns: subset.length,
    avgFaithfulness: `${avgFaith.toFixed(1)}%`,
    firstTryPassRate: `${firstTryRate.toFixed(1)}%`,
    selfHealedTotal: selfHealed,
    autoCorrectedTotal: autoCorrected,
    avgDuckdbMs: avgDuck,
    avgLlmMs: avgLlm,
    avgPrivacyPct: `${avgPriv.toFixed(3)}%`,
  };
}

export function TracePanel({
  isOpen = false,
  onClose,
}: TracePanelProps): React.ReactElement | null {
  const { lang } = useLanguage();
  const {
    messages,
    tables,
    isStreaming,
    isRunningBenchmarkSuite,
    benchmarkProgressLabel,
    ablationConfig,
    setAblationConfig,
    runAutomatedBenchmarkSuite,
    abortGeneration,
    exportBenchmarkCsv,
    exportTraceJson,
    exportReproducibleMarkdown,
    exportReproducibleDoc,
    exportResultsPdf,
  } = useSession();

  const benchmarkRows = useMemo(
    () => buildBenchmarkRows(messages),
    [messages]
  );

  const modelStats = useMemo(() => {
    return [
      computeModelAggregate('deepseek-v4-flash', lang === 'en' ? 'Fast Mode' : 'Mode Cepat', benchmarkRows),
      computeModelAggregate('deepseek-v4-pro', lang === 'en' ? 'Deep Mode' : 'Mode Lengkap', benchmarkRows),
    ];
  }, [benchmarkRows, lang]);

  if (!isOpen) {
    return null;
  }

  const isFullFramework =
    ablationConfig.statisticalSketching &&
    ablationConfig.selfHealingSQL &&
    ablationConfig.closedLoopFaithfulness;

  const canRunBenchmark = tables.length > 0 && !isStreaming && !isRunningBenchmarkSuite;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.45)',
        zIndex: 120,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '1080px',
          maxHeight: '88vh',
          backgroundColor: 'var(--bg-card)',
          border: '1px solid var(--border-strong)',
          borderRadius: '10px',
          boxShadow: '0 20px 40px rgba(15, 23, 42, 0.18)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Clean Modal Header */}
        <div
          style={{
            padding: '14px 20px',
            borderBottom: '1px solid var(--border-light)',
            backgroundColor: 'var(--bg-muted)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <div>
            <div style={{ fontSize: '15px', fontWeight: 600, color: 'var(--text-primary)' }}>
              {lang === 'en'
                ? 'System Performance, Privacy & Accuracy Audit'
                : 'Audit Performa, Keamanan Privasi & Akurasi Sistem'}
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
              {lang === 'en'
                ? 'Real-time local DuckDB-WASM latency, numeric faithfulness verification, and Zero Raw-Row privacy telemetry'
                : 'Pemantauan kecepatan database lokal (DuckDB-WASM), tingkat kecocokan angka, dan rasio perlindungan privasi data'}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
            {isRunningBenchmarkSuite ? (
              <button
                type="button"
                onClick={abortGeneration}
                style={{
                  padding: '6px 12px',
                  borderRadius: '6px',
                  border: '1px solid var(--badge-red-border)',
                  backgroundColor: 'var(--badge-red-bg)',
                  color: 'var(--badge-red-text)',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {lang === 'en'
                  ? `Stop Benchmark (${benchmarkProgressLabel ?? 'Running...'})`
                  : `Hentikan Uji (${benchmarkProgressLabel ?? 'Berjalan...'})`}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  void runAutomatedBenchmarkSuite();
                }}
                disabled={!canRunBenchmark}
                style={{
                  padding: '6px 12px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: canRunBenchmark ? '#2563eb' : 'var(--bg-subtle)',
                  color: canRunBenchmark ? '#ffffff' : 'var(--text-muted)',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: canRunBenchmark ? 'pointer' : 'not-allowed',
                }}
                title={
                  tables.length === 0
                    ? lang === 'en'
                      ? 'Upload a CSV/Excel file first'
                      : 'Unggah berkas CSV/Excel terlebih dahulu'
                    : lang === 'en'
                      ? 'Run 5 standardized analytics tests automatically'
                      : 'Jalankan 5 pengujian analisis standar secara otomatis'
                }
              >
                {lang === 'en' ? 'Run 5-Scenario Benchmark' : 'Jalankan Uji 5 Analisis Standar'}
              </button>
            )}

            <button
              type="button"
              onClick={exportResultsPdf}
              disabled={benchmarkRows.length === 0}
              style={{
                padding: '6px 11px',
                borderRadius: '6px',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-card)',
                color: benchmarkRows.length === 0 ? 'var(--text-muted)' : 'var(--text-primary)',
                fontSize: '12px',
                fontWeight: 600,
                cursor: benchmarkRows.length === 0 ? 'not-allowed' : 'pointer',
              }}
              title={
                lang === 'en'
                  ? 'Print or save verified PDF report with SVG charts'
                  : 'Cetak / simpan PDF lengkap beserta grafik SVG yang terverifikasi'
              }
            >
              {lang === 'en' ? 'Export PDF + Charts' : 'Cetak PDF + Grafik'}
            </button>

            <button
              type="button"
              onClick={exportBenchmarkCsv}
              disabled={benchmarkRows.length === 0}
              style={{
                padding: '6px 11px',
                borderRadius: '6px',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-card)',
                color: benchmarkRows.length === 0 ? 'var(--text-muted)' : 'var(--text-primary)',
                fontSize: '12px',
                fontWeight: 500,
                cursor: benchmarkRows.length === 0 ? 'not-allowed' : 'pointer',
              }}
            >
              {lang === 'en' ? 'Metrics (.csv)' : 'Unduh Metrik (.csv)'}
            </button>

            <button
              type="button"
              onClick={exportReproducibleMarkdown}
              disabled={benchmarkRows.length === 0}
              style={{
                padding: '6px 11px',
                borderRadius: '6px',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-card)',
                color: benchmarkRows.length === 0 ? 'var(--text-muted)' : 'var(--text-secondary)',
                fontSize: '12px',
                fontWeight: 500,
                cursor: benchmarkRows.length === 0 ? 'not-allowed' : 'pointer',
              }}
            >
              {lang === 'en' ? 'Transcript (.md)' : 'Unduh Riwayat (.md)'}
            </button>

            <button
              type="button"
              onClick={exportReproducibleDoc}
              disabled={benchmarkRows.length === 0}
              style={{
                padding: '6px 11px', borderRadius: '6px',
                border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-card)',
                color: benchmarkRows.length === 0 ? 'var(--text-muted)' : 'var(--text-secondary)',
                fontSize: '12px', fontWeight: 500,
                cursor: benchmarkRows.length === 0 ? 'not-allowed' : 'pointer',
              }}
            >
              {lang === 'en' ? 'Report (.doc)' : 'Unduh Laporan (.doc)'}
            </button>

            <button
              type="button"
              onClick={exportTraceJson}
              disabled={benchmarkRows.length === 0}
              style={{
                padding: '6px 11px',
                borderRadius: '6px',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-card)',
                color: benchmarkRows.length === 0 ? 'var(--text-muted)' : 'var(--text-secondary)',
                fontSize: '12px',
                fontWeight: 500,
                cursor: benchmarkRows.length === 0 ? 'not-allowed' : 'pointer',
              }}
            >
              Log Sistem (.json)
            </button>

            <button
              type="button"
              onClick={onClose}
              style={{
                padding: '6px 10px',
                borderRadius: '6px',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-card)',
                color: 'var(--text-muted)',
                fontSize: '12px',
                cursor: 'pointer',
              }}
            >
              ×
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div
          style={{
            padding: '18px 20px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '20px',
          }}
        >
          {/* Section 0: Engine Guardrails & Privacy Controls */}
          <div
            style={{
              padding: '14px 16px',
              borderRadius: '8px',
              border: '1px solid var(--border-light)',
              backgroundColor: 'var(--bg-muted)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '10px',
                marginBottom: '12px',
              }}
            >
              <div>
                <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
                  Pengaturan Fitur Mesin Analitik & Proteksi Privasi —{' '}
                  <span style={{ color: isFullFramework ? 'var(--badge-green-text)' : 'var(--badge-amber-text)' }}>
                    {formatAblationConfigLabel(ablationConfig)}
                  </span>
                </div>
                <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                  Aktifkan atau nonaktifkan modul pengaman privasi dan verifikasi angka di bawah ini untuk membandingkan kinerja sistem.
                </div>
              </div>

              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  type="button"
                  onClick={() =>
                    setAblationConfig({
                      statisticalSketching: true,
                      selfHealingSQL: true,
                      closedLoopFaithfulness: true,
                    })
                  }
                  style={{
                    padding: '5px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--badge-green-border)',
                    backgroundColor: isFullFramework ? 'var(--badge-green-bg)' : 'var(--bg-card)',
                    color: 'var(--badge-green-text)',
                    fontSize: '11.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Mode Proteksi & Verifikasi Penuh
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setAblationConfig({
                      statisticalSketching: false,
                      selfHealingSQL: false,
                      closedLoopFaithfulness: false,
                    })
                  }
                  style={{
                    padding: '5px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-strong)',
                    backgroundColor:
                      !ablationConfig.statisticalSketching &&
                      !ablationConfig.selfHealingSQL &&
                      !ablationConfig.closedLoopFaithfulness
                        ? 'var(--bg-subtle)'
                        : 'var(--bg-card)',
                    color: 'var(--text-secondary)',
                    fontSize: '11.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Mode Standar (Tanpa Verifikasi)
                </button>
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                gap: '10px',
              }}
            >
              <label
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '8px',
                  padding: '10px 12px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-light)',
                  backgroundColor: 'var(--bg-card)',
                  cursor: 'pointer',
                  fontSize: '11.5px',
                }}
              >
                <input
                  type="checkbox"
                  checked={ablationConfig.statisticalSketching}
                  onChange={(e) =>
                    setAblationConfig((prev) => ({
                      ...prev,
                      statisticalSketching: e.target.checked,
                    }))
                  }
                  style={{ marginTop: '2px' }}
                />
                <div>
                  <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                    Ringkasan Statistik Lokal (Zero-Row Privacy)
                  </div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '11px', marginTop: '2px' }}>
                    Mengekstrak profil statistik di browser tanpa mengirim baris data mentah keluar perangkat.
                  </div>
                </div>
              </label>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '8px',
                  padding: '10px 12px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-light)',
                  backgroundColor: 'var(--bg-card)',
                  cursor: 'pointer',
                  fontSize: '11.5px',
                }}
              >
                <input
                  type="checkbox"
                  checked={ablationConfig.closedLoopFaithfulness}
                  onChange={(e) =>
                    setAblationConfig((prev) => ({
                      ...prev,
                      closedLoopFaithfulness: e.target.checked,
                    }))
                  }
                  style={{ marginTop: '2px' }}
                />
                <div>
                  <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                    Verifikasi & Koreksi Angka Otomatis
                  </div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '11px', marginTop: '2px' }}>
                    Memeriksa kecocokan setiap angka laporan terhadap hasil database DuckDB secara otomatis.
                  </div>
                </div>
              </label>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '8px',
                  padding: '10px 12px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-light)',
                  backgroundColor: 'var(--bg-card)',
                  cursor: 'pointer',
                  fontSize: '11.5px',
                }}
              >
                <input
                  type="checkbox"
                  checked={ablationConfig.selfHealingSQL}
                  onChange={(e) =>
                    setAblationConfig((prev) => ({
                      ...prev,
                      selfHealingSQL: e.target.checked,
                    }))
                  }
                  style={{ marginTop: '2px' }}
                />
                <div>
                  <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                    Perbaikan Kueri SQL Otomatis
                  </div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '11px', marginTop: '2px' }}>
                    Memperbaiki kueri SQL secara otomatis apabila terjadi kesalahan sintaks atau nama kolom.
                  </div>
                </div>
              </label>
            </div>
          </div>

          {/* Section 1: Summary Table */}
          <div>
            <div
              style={{
                fontSize: '12px',
                fontWeight: 600,
                color: 'var(--text-secondary)',
                marginBottom: '8px',
              }}
            >
              1. Ringkasan Performa & Akurasi Sistem
            </div>
            <div
              style={{
                borderRadius: '8px',
                border: '1px solid var(--border-light)',
                overflowX: 'auto',
              }}
            >
              <table
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  fontSize: '12px',
                  textAlign: 'left',
                }}
              >
                <thead>
                  <tr style={{ backgroundColor: 'var(--bg-muted)', borderBottom: '1px solid var(--border-light)' }}>
                    <th style={{ padding: '9px 12px', color: 'var(--text-secondary)' }}>Mode Analisis</th>
                    <th style={{ padding: '9px 12px', color: 'var(--text-secondary)' }}>Jumlah Kueri</th>
                    <th style={{ padding: '9px 12px', color: 'var(--text-secondary)' }}>Rata-rata Akurasi Angka</th>
                    <th style={{ padding: '9px 12px', color: 'var(--text-secondary)' }}>Sukses Langsung</th>
                    <th style={{ padding: '9px 12px', color: 'var(--text-secondary)' }}>SQL Diperbaiki</th>
                    <th style={{ padding: '9px 12px', color: 'var(--text-secondary)' }}>Koreksi Angka</th>
                    <th style={{ padding: '9px 12px', color: 'var(--text-secondary)' }}>Waktu DB Lokal</th>
                    <th style={{ padding: '9px 12px', color: 'var(--text-secondary)' }}>Waktu Sintesis</th>
                    <th style={{ padding: '9px 12px', color: 'var(--text-secondary)' }}>Proteksi Privasi</th>
                  </tr>
                </thead>
                <tbody>
                  {modelStats.map((stat) => (
                    <tr
                      key={stat.modelLabel}
                      style={{ borderTop: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-card)' }}
                    >
                      <td style={{ padding: '9px 12px', fontWeight: 600, color: 'var(--text-primary)' }}>
                        {stat.modelLabel}
                      </td>
                      <td style={{ padding: '9px 12px', color: 'var(--text-secondary)' }}>{stat.turns}</td>
                      <td style={{ padding: '9px 12px', color: 'var(--badge-green-text)', fontWeight: 600 }}>
                        {stat.avgFaithfulness}
                      </td>
                      <td style={{ padding: '9px 12px', color: 'var(--badge-blue-text)' }}>
                        {stat.firstTryPassRate}
                      </td>
                      <td style={{ padding: '9px 12px', color: 'var(--text-secondary)' }}>
                        {stat.selfHealedTotal}
                      </td>
                      <td style={{ padding: '9px 12px', color: 'var(--badge-amber-text)' }}>
                        {stat.autoCorrectedTotal}
                      </td>
                      <td style={{ padding: '9px 12px', color: 'var(--text-secondary)' }}>
                        {stat.turns > 0 ? `${stat.avgDuckdbMs} ms` : '—'}
                      </td>
                      <td style={{ padding: '9px 12px', color: 'var(--text-secondary)' }}>
                        {stat.turns > 0 ? `${stat.avgLlmMs} ms` : '—'}
                      </td>
                      <td style={{ padding: '9px 12px', color: 'var(--badge-blue-text)', fontWeight: 500 }}>
                        {stat.avgPrivacyPct}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section 2: Per-Query Log */}
          <div>
            <div
              style={{
                fontSize: '12px',
                fontWeight: 600,
                color: 'var(--text-secondary)',
                marginBottom: '8px',
              }}
            >
              2. Riwayat Audit Per Analisis ({benchmarkRows.length} pertanyaan)
            </div>
            {benchmarkRows.length === 0 ? (
              <div
                style={{
                  padding: '24px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-light)',
                  backgroundColor: 'var(--bg-muted)',
                  color: 'var(--text-muted)',
                  fontSize: '12.5px',
                  textAlign: 'center',
                }}
              >
                Klik <strong>Jalankan Uji 5 Analisis Standar</strong> di atas atau ajukan pertanyaan pada lembar kerja untuk menampilkan riwayat audit.
              </div>
            ) : (
              <div
                style={{
                  borderRadius: '8px',
                  border: '1px solid var(--border-light)',
                  overflowX: 'auto',
                }}
              >
                <table
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    fontSize: '12px',
                    textAlign: 'left',
                  }}
                >
                  <thead>
                    <tr style={{ backgroundColor: 'var(--bg-muted)', borderBottom: '1px solid var(--border-light)' }}>
                      <th style={{ padding: '8px 10px', color: 'var(--text-secondary)' }}>No</th>
                      <th style={{ padding: '8px 10px', color: 'var(--text-secondary)' }}>Mode</th>
                      <th style={{ padding: '8px 10px', color: 'var(--text-secondary)' }}>Konfigurasi</th>
                      <th style={{ padding: '8px 10px', color: 'var(--text-secondary)' }}>Tahapan Kueri</th>
                      <th style={{ padding: '8px 10px', color: 'var(--text-secondary)' }}>Pertanyaan</th>
                      <th style={{ padding: '8px 10px', color: 'var(--text-secondary)' }}>Status SQL</th>
                      <th style={{ padding: '8px 10px', color: 'var(--text-secondary)' }}>DB Lokal / Sintesis</th>
                      <th style={{ padding: '8px 10px', color: 'var(--text-secondary)' }}>Akurasi Angka</th>
                    </tr>
                  </thead>
                  <tbody>
                    {benchmarkRows.map((row) => (
                      <tr
                        key={row.turnIndex}
                        style={{
                          borderTop: '1px solid var(--border-subtle)',
                          backgroundColor: 'var(--bg-card)',
                        }}
                      >
                        <td style={{ padding: '8px 10px', color: 'var(--text-muted)' }}>
                          {row.turnIndex}
                        </td>
                        <td style={{ padding: '8px 10px', color: 'var(--text-primary)', fontWeight: 500 }}>
                          {row.modelId === 'deepseek-v4-flash' ? 'Cepat' : 'Lengkap'}
                        </td>
                        <td style={{ padding: '8px 10px', color: 'var(--text-secondary)' }}>
                          {row.ablationMode}
                        </td>
                        <td
                          style={{
                            padding: '8px 10px',
                            color: 'var(--text-secondary)',
                            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                            fontSize: '11px',
                          }}
                        >
                          {row.toolsUsed}
                        </td>
                        <td
                          style={{
                            padding: '8px 10px',
                            color: 'var(--text-primary)',
                            maxWidth: '220px',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                          title={row.question}
                        >
                          {row.question}
                        </td>
                        <td style={{ padding: '8px 10px', color: 'var(--badge-blue-text)' }}>
                          {row.executionStatus}
                        </td>
                        <td style={{ padding: '8px 10px', color: 'var(--text-secondary)' }}>
                          {row.duckdbLatencyMs} ms / {row.llmLatencyMs} ms
                        </td>
                        <td style={{ padding: '8px 10px', color: 'var(--badge-green-text)', fontWeight: 600 }}>
                          {row.faithfulnessAutoCorrected
                            ? `${row.preCorrectionFaithfulnessPercent}% → ${row.faithfulnessPercent}%`
                            : `${row.faithfulnessPercent}%`}{' '}
                          ({row.verifiedClaims}/{row.totalClaims})
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
