import { describe, expect, it } from 'vitest';
import {
  buildCleanReportDocumentHtml,
  formatCleanPlainTextSummary,
  humanizeLatexMath,
  renderAssistantMarkdownToCleanHtml,
} from './formatCleanReportHtml';
import type { ChatMessage } from '../types';

describe('formatCleanReportHtml (PDF & Word Executive Report Formatter)', () => {
  it('converts LaTeX math into clean readable symbols without raw backslashes or dollar signs', () => {
    const out = humanizeLatexMath(
      'Metode Pagar Kuartil ($1.5 \\times \\text{IQR}$) dengan $|\\text{skewness}| = 3.116$ dan $O(N \\cdot \\text{bins})$ pada $H_0$.'
    );
    expect(out).toContain('1.5 × IQR');
    expect(out).toContain('|skewness| = 3.116');
    expect(out).toContain('O(N · bins)');
    expect(out).toContain('H₀');
    expect(out).not.toContain('\\text');
    expect(out).not.toContain('$');
  });

  it('renders ```table JSON blocks as real HTML tables, renders ```mermaid as inline SVG, and strips ```suggestions', () => {
    const md = [
      '### 1. Matriks Perbandingan Algoritma',
      '- **Model Utama**: **CatBoost** untuk kolom `status_langganan`.',
      '```table',
      JSON.stringify([
        { Algoritma: 'XGBoost', Kecocokan: '96%', Skor: 0.96 },
        { Algoritma: 'Random Forest', Kecocokan: '91%', Skor: 0.91 },
      ]),
      '```',
      '```mermaid',
      'xychart-beta',
      '  title "Perbandingan Skor"',
      '  x-axis ["XGBoost", "RF"]',
      '  y-axis "Skor" 0 --> 1',
      '  bar [0.96, 0.91]',
      '```',
      '```suggestions',
      '["Saran 1", "Saran 2"]',
      '```',
    ].join('\n');

    const html = renderAssistantMarkdownToCleanHtml(md);
    expect(html).toContain('<table class="data-table">');
    expect(html).toContain('<th>Algoritma</th>');
    expect(html).toContain('<td>XGBoost</td>');
    expect(html).toContain('<svg');
    expect(html).not.toContain('```table');
    expect(html).not.toContain('Saran 1');
  });

  it('builds a complete standalone HTML report document ready for PDF printing', () => {
    const messages: ChatMessage[] = [
      {
        id: 'u1',
        role: 'user',
        content: 'Analisis kualitas data pelanggan',
        createdAt: '2026-12-25T00:00:00Z',
      },
      {
        id: 'a1',
        role: 'assistant',
        content: 'Ditemukan **50 baris duplikat** pada tabel `pelanggan`.\n```table\n[{"Metrik":"Duplikat","Jumlah":50}]\n```',
        createdAt: '2026-12-25T00:00:01Z',
      },
    ];

    const doc = buildCleanReportDocumentHtml({
      messages,
      datasetName: 'data_pelanggan_contoh.csv',
      datasetSizeBytes: 24576,
    });

    expect(doc).toContain('<!doctype html>');
    expect(doc).toContain('Laporan Hasil Analisis Data');
    expect(doc).toContain('data_pelanggan_contoh.csv');
    expect(doc).toContain('<table class="data-table">');
    expect(doc).not.toContain('```table');
  });

  it('formats clean WhatsApp/email plain-text summaries without raw JSON, Mermaid, or LaTeX syntax', () => {
    const raw = [
      '> **Inti Temuan:** Ditemukan **50 baris duplikat** pada `pelanggan` ($1.5 \\times \\text{IQR}$).',
      '```table',
      '[{"Metrik":"Duplikat","Jumlah":50}]',
      '```',
      '```mermaid',
      'pie showData',
      '  "A" : 10',
      '```',
    ].join('\n');

    const text = formatCleanPlainTextSummary(raw);
    expect(text).toContain('Inti Temuan: Ditemukan 50 baris duplikat pada pelanggan (1.5 × IQR).');
    expect(text).toContain('• Metrik: Duplikat | Jumlah: 50');
    expect(text).not.toContain('```');
    expect(text).not.toContain('pie showData');
    expect(text).not.toContain('\\text');
  });
});
