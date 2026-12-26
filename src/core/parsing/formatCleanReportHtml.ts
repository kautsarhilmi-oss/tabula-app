import { verifyFaithfulness } from './verifyFaithfulness';
import { renderChartSvgMarkup } from './extractMermaidBlocks';
import type { ChatMessage, TableSchema } from '../types';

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

/**
 * Converts inline LaTeX math ($...$) into clean human-readable typography
 * so business users never see raw \text{}, \times, or $ delimiters in PDF/Word reports.
 */
export function humanizeLatexMath(input: string): string {
  const cleanFormula = (expr: string): string => {
    return expr
      .replace(/\\text\{([^}]*)\}/g, '$1')
      .replace(/\\mathrm\{([^}]*)\}/g, '$1')
      .replace(/\\mathbf\{([^}]*)\}/g, '$1')
      .replace(/\\times\b/g, '×')
      .replace(/\\cdot\b/g, '·')
      .replace(/\\le(?:q)?\b/g, '≤')
      .replace(/\\ge(?:q)?\b/g, '≥')
      .replace(/\\neq\b/g, '≠')
      .replace(/\\approx\b/g, '≈')
      .replace(/\\pm\b/g, '±')
      .replace(/\\Rightarrow\b/g, '⇒')
      .replace(/\\rightarrow\b/g, '→')
      .replace(/\\Delta\b/g, 'Δ')
      .replace(/\\Sigma\b/g, 'Σ')
      .replace(/\\mu\b/g, 'μ')
      .replace(/\\sigma\b/g, 'σ')
      .replace(/\\alpha\b/g, 'α')
      .replace(/\\beta\b/g, 'β')
      .replace(/\\gamma_1\b/g, 'γ₁')
      .replace(/\\gamma\b/g, 'γ')
      .replace(/\bH_0\b/g, 'H₀')
      .replace(/\bH_1\b/g, 'H₁')
      .replace(/\bQ_1\b/g, 'Q₁')
      .replace(/\bQ_2\b/g, 'Q₂')
      .replace(/\bQ_3\b/g, 'Q₃')
      .replace(/\bn_A\b/g, 'n(A)')
      .replace(/\bn_B\b/g, 'n(B)')
      .replace(/_\{([^}]*)\}/g, ' ($1)')
      .replace(/\^\{([^}]*)\}/g, '^$1')
      .replace(/\\%/g, '%')
      .replace(/\\([_|{}])/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();
  };

  return input
    .replace(/\$\$([\s\S]+?)\$\$/g, (_m, inner: string) => cleanFormula(inner))
    .replace(/\$([^$\n]+?)\$/g, (_m, inner: string) => cleanFormula(inner));
}

/**
 * Produces clean, human-readable plain text ready to paste directly into
 * WhatsApp, Slack, or email without raw JSON ```table blocks, Mermaid code,
 * or raw Markdown/LaTeX syntax.
 */
export function formatCleanPlainTextSummary(markdown: string): string {
  const withoutBlocks = markdown
    .replace(/```suggestions[\s\S]*?(?:```|$)/gi, '')
    .replace(/```mermaid[\s\S]*?```/gi, '')
    .replace(/```(?:sql|python|py)[\s\S]*?```/gi, '')
    .replace(/```table\s*\n([\s\S]*?)```/gi, (_m, rawJson: string) => {
      try {
        const parsed = JSON.parse(rawJson.trim()) as unknown;
        if (!Array.isArray(parsed) || parsed.length === 0) return '';
        const rows = parsed
          .filter(
            (item): item is Record<string, unknown> =>
              Boolean(item) && typeof item === 'object' && !Array.isArray(item)
          )
          .slice(0, 6);
        if (rows.length === 0) return '';
        return rows
          .map((row) => {
            const entries = Object.entries(row)
              .slice(0, 4)
              .map(([k, v]) => `${k}: ${v === null || v === undefined ? '-' : String(v)}`);
            return `• ${entries.join(' | ')}`;
          })
          .join('\n');
      } catch {
        return '';
      }
    });

  return humanizeLatexMath(withoutBlocks)
    .replace(/^#{1,4}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/^---+\s*$/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function formatInlineMarkdown(rawLine: string): string {
  const withReadableMath = humanizeLatexMath(rawLine);

  // Tokenize inline `code` spans first so markdown emphasis inside column names (e.g. `customer_id`) stays intact
  const codeTokens: string[] = [];
  const tokenized = withReadableMath.replace(/`([^`]+)`/g, (_m, codeInner: string) => {
    const idx = codeTokens.length;
    codeTokens.push(`<code class="inline-code">${escapeHtml(codeInner)}</code>`);
    return `@@CODETOK_${idx}@@`;
  });

  let html = escapeHtml(tokenized)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*\n]+)\*/g, '<em>$1</em>');

  html = html.replace(/@@CODETOK_(\d+)@@/g, (_m, idxStr: string) => {
    return codeTokens[Number(idxStr)] ?? '';
  });

  return html;
}

function renderJsonTableHtml(rawJson: string): string {
  try {
    const parsed = JSON.parse(rawJson.trim()) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return '';
    }
    const rows = parsed.filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === 'object' && !Array.isArray(item)
    );
    if (rows.length === 0) return '';

    const columns: string[] = [];
    for (const row of rows) {
      for (const key of Object.keys(row)) {
        if (!columns.includes(key)) {
          columns.push(key);
        }
      }
    }
    if (columns.length === 0) return '';

    const headerCells = columns
      .map((col) => `<th>${escapeHtml(col)}</th>`)
      .join('');

    const bodyRows = rows
      .map((row) => {
        const cells = columns
          .map((col) => {
            const val = row[col];
            if (val === null || val === undefined || val === '') {
              return `<td class="muted-cell">—</td>`;
            }
            if (typeof val === 'number') {
              const formatted = Number.isInteger(val)
                ? val.toLocaleString('id-ID')
                : val.toLocaleString('id-ID', { maximumFractionDigits: 4 });
              return `<td class="num-cell">${escapeHtml(formatted)}</td>`;
            }
            return `<td>${formatInlineMarkdown(String(val))}</td>`;
          })
          .join('');
        return `<tr>${cells}</tr>`;
      })
      .join('');

    return `<div class="table-wrap"><table class="data-table"><thead><tr>${headerCells}</tr></thead><tbody>${bodyRows}</tbody></table></div>`;
  } catch {
    return '';
  }
}

function renderPipeTableHtml(lines: string[]): string {
  const parseCells = (line: string): string[] =>
    line
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((c) => c.trim());

  if (lines.length < 2) return '';
  const headers = parseCells(lines[0] ?? '');
  if (headers.length === 0) return '';

  const dataLines = lines.slice(1).filter((l) => !/^[\s|:-]+$/.test(l));
  const thHtml = headers.map((h) => `<th>${formatInlineMarkdown(h)}</th>`).join('');
  const trHtml = dataLines
    .map((line) => {
      const cells = parseCells(line);
      return `<tr>${headers
        .map((_, idx) => `<td>${formatInlineMarkdown(cells[idx] ?? '')}</td>`)
        .join('')}</tr>`;
    })
    .join('');

  return `<div class="table-wrap"><table class="data-table"><thead><tr>${thHtml}</tr></thead><tbody>${trHtml}</tbody></table></div>`;
}

function convertProseChunkToHtml(chunk: string): string {
  const lines = chunk.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i] ?? '';
    const trimmed = raw.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    if (/^---+$/.test(trimmed) || /^\*\*\*+$/.test(trimmed)) {
      out.push('<hr class="section-divider" />');
      i += 1;
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = Math.min(4, (headingMatch[1]?.length ?? 2) + 1);
      out.push(`<h${level} class="sec-heading">${formatInlineMarkdown(headingMatch[2] ?? '')}</h${level}>`);
      i += 1;
      continue;
    }

    // GFM Pipe Table
    if (
      trimmed.startsWith('|') &&
      i + 1 < lines.length &&
      /^[\s|:-]+$/.test((lines[i + 1] ?? '').trim())
    ) {
      const tableLines: string[] = [];
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('|')) {
        tableLines.push(lines[i] ?? '');
        i += 1;
      }
      out.push(renderPipeTableHtml(tableLines));
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('>')) {
        quoteLines.push((lines[i] ?? '').trim().replace(/^>\s?/, ''));
        i += 1;
      }
      out.push(
        `<blockquote class="callout">${quoteLines.map(formatInlineMarkdown).join('<br />')}</blockquote>`
      );
      continue;
    }

    // Ordered or unordered list (supports nested sub-bullets cleanly)
    if (/^(?:\d+\.|[-*•])\s+/.test(trimmed)) {
      const isOrdered = /^\d+\.\s+/.test(trimmed);
      const tag = isOrdered ? 'ol' : 'ul';
      const items: string[] = [];

      while (i < lines.length) {
        const curRaw = lines[i] ?? '';
        const curTrim = curRaw.trim();
        if (!curTrim) break;
        const topOrdered = /^\d+\.\s+(.+)$/.exec(curTrim);
        const topBullet = /^[-*•]\s+(.+)$/.exec(curTrim);
        const isIndentedSub = /^\s{2,}[-*•]\s+(.+)$/.exec(curRaw);

        if (isIndentedSub && items.length > 0) {
          const prev = items.pop() ?? '';
          items.push(`${prev}<div class="sub-bullet">• ${formatInlineMarkdown(isIndentedSub[1] ?? '')}</div>`);
          i += 1;
        } else if (isOrdered && topOrdered) {
          items.push(formatInlineMarkdown(topOrdered[1] ?? ''));
          i += 1;
        } else if (!isOrdered && topBullet) {
          items.push(formatInlineMarkdown(topBullet[1] ?? ''));
          i += 1;
        } else {
          break;
        }
      }

      out.push(`<${tag} class="clean-list">${items.map((it) => `<li>${it}</li>`).join('')}</${tag}>`);
      continue;
    }

    // Standard paragraph
    const paraLines: string[] = [];
    while (i < lines.length) {
      const curTrim = (lines[i] ?? '').trim();
      if (
        !curTrim ||
        /^---+$/.test(curTrim) ||
        /^#{1,4}\s+/.test(curTrim) ||
        curTrim.startsWith('|') ||
        curTrim.startsWith('>') ||
        /^(?:\d+\.|[-*•])\s+/.test(curTrim)
      ) {
        break;
      }
      paraLines.push(formatInlineMarkdown(curTrim));
      i += 1;
    }
    if (paraLines.length > 0) {
      out.push(`<p>${paraLines.join(' ')}</p>`);
    }
  }

  return out.join('\n');
}

export function renderAssistantMarkdownToCleanHtml(markdown: string): string {
  const withoutSuggestions = markdown
    .replace(/```suggestions[\s\S]*?(?:```|$)/gi, '')
    .trim();

  const fenceRegex = /```([a-zA-Z0-9_-]*)\s*\n([\s\S]*?)```/g;
  const parts: string[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null = fenceRegex.exec(withoutSuggestions);

  while (match !== null) {
    if (match.index > lastIndex) {
      parts.push(convertProseChunkToHtml(withoutSuggestions.slice(lastIndex, match.index)));
    }

    const lang = (match[1] ?? '').toLowerCase();
    const blockBody = match[2] ?? '';

    if (lang === 'table') {
      parts.push(renderJsonTableHtml(blockBody));
    } else if (lang === 'mermaid') {
      const svg = renderChartSvgMarkup(blockBody);
      if (svg) {
        parts.push(`<figure class="chart-card">${svg}</figure>`);
      }
    } else if (lang === 'sql' || lang === 'python' || lang === 'py') {
      const label = lang === 'sql' ? 'Lampiran Kueri SQL' : 'Lampiran Skrip Python';
      parts.push(
        `<details class="code-details" open><summary>${label}</summary><pre class="code-block"><code>${escapeHtml(
          blockBody.trim()
        )}</code></pre></details>`
      );
    } else if (blockBody.trim()) {
      parts.push(`<pre class="code-block"><code>${escapeHtml(blockBody.trim())}</code></pre>`);
    }

    lastIndex = match.index + match[0].length;
    match = fenceRegex.exec(withoutSuggestions);
  }

  if (lastIndex < withoutSuggestions.length) {
    parts.push(convertProseChunkToHtml(withoutSuggestions.slice(lastIndex)));
  }

  return parts.filter(Boolean).join('\n');
}

export interface CleanDocumentReportParams {
  messages: ChatMessage[];
  datasetName: string;
  datasetSizeBytes: number;
  tableSchemas?: TableSchema[];
  includePrintToolbar?: boolean;
}

export function buildCleanReportDocumentHtml(params: CleanDocumentReportParams): string {
  const {
    messages,
    datasetName,
    datasetSizeBytes,
    tableSchemas = [],
    includePrintToolbar = true,
  } = params;

  const formattedDate = new Date().toLocaleString('id-ID', {
    dateStyle: 'long',
    timeStyle: 'short',
  });
  const totalRows = tableSchemas.reduce((acc, s) => acc + s.rowCount, 0);
  const totalCols = tableSchemas.reduce((acc, s) => acc + s.columns.length, 0);
  const sizeKb = datasetSizeBytes > 0 ? `${(datasetSizeBytes / 1024).toFixed(1)} KB` : '';

  const turnCards: string[] = [];
  let turnIndex = 0;

  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i];
    if (!msg || msg.role !== 'assistant' || msg.isStreaming || !msg.content.trim()) {
      continue;
    }
    turnIndex += 1;
    const prevUser = i > 0 && messages[i - 1]?.role === 'user' ? messages[i - 1] : undefined;
    const rawQuestion = prevUser ? prevUser.content.trim() : 'Ringkasan Analisis Data';
    const cleanQuestion = rawQuestion.replace(/^\[[^\]]+\]\s*/, '');
    const faithfulness = verifyFaithfulness(msg.content, msg.traces ?? []);
    const verifiedBadge = faithfulness
      ? `<span class="verified-pill">✓ Terverifikasi ${faithfulness.scorePercent}% (${faithfulness.verifiedCount}/${faithfulness.totalClaims} angka sesuai database)</span>`
      : `<span class="verified-pill">✓ Diproses 100% Lokal di Browser</span>`;

    const bodyHtml = renderAssistantMarkdownToCleanHtml(msg.content);

    turnCards.push(`
      <section class="analysis-section">
        <div class="question-header">
          <div class="question-meta">Bagian ${turnIndex} ${verifiedBadge}</div>
          <h2 class="question-title">${escapeHtml(cleanQuestion)}</h2>
        </div>
        <div class="answer-body">
          ${bodyHtml}
        </div>
      </section>
    `);
  }

  let emptySchemaFallback = '';
  if (turnCards.length === 0 && tableSchemas.length > 0) {
    const summaryRows = tableSchemas.flatMap((schema) =>
      schema.columns.map((c) => ({
        Tabel: schema.tableName,
        Kolom: c.name,
        Tipe: c.type,
        'Sel Kosong': c.nullCount,
        'Nilai Unik': c.distinctCount,
        'Rata-rata': c.mean ?? '—',
        Median: c.median ?? '—',
      }))
    );
    emptySchemaFallback = `
      <section class="analysis-section">
        <div class="question-header">
          <div class="question-meta">Profil Dataset</div>
          <h2 class="question-title">Ringkasan Struktur & Statistik Kolom</h2>
        </div>
        <div class="answer-body">
          ${renderJsonTableHtml(JSON.stringify(summaryRows))}
        </div>
      </section>
    `;
  } else if (turnCards.length === 0) {
    emptySchemaFallback = `
      <section class="analysis-section">
        <p>Belum ada hasil percakapan analisis untuk dicetak. Silakan ajukan pertanyaan analisis terlebih dahulu.</p>
      </section>
    `;
  }

  const datasetMetaItems = [
    `<span><strong>Berkas Data:</strong> ${escapeHtml(datasetName)}</span>`,
    totalRows > 0 ? `<span><strong>Ukuran Tabel:</strong> ${totalRows.toLocaleString('id-ID')} baris × ${totalCols} kolom</span>` : '',
    sizeKb ? `<span><strong>Ukuran File:</strong> ${escapeHtml(sizeKb)}</span>` : '',
    `<span><strong>Tanggal Cetak:</strong> ${escapeHtml(formattedDate)}</span>`,
  ]
    .filter(Boolean)
    .join(' · ');

  const toolbarHtml = includePrintToolbar
    ? `<div class="no-print toolbar">
        <div class="toolbar-info">Pratinjau Laporan Siap Cetak / Simpan PDF</div>
        <button type="button" class="print-btn" onclick="window.print()">Cetak / Simpan sebagai PDF</button>
      </div>`
    : '';

  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Laporan Analisis Data — ${escapeHtml(datasetName)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      font-size: 13.5px;
      line-height: 1.65;
      color: #1e293b;
      background: #f8fafc;
      margin: 0;
      padding: 20px 14px 48px;
    }
    .report-container {
      max-width: 920px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 28px 28px 36px;
      box-shadow: 0 2px 10px rgba(15, 23, 42, 0.04);
    }
    .toolbar {
      max-width: 920px;
      margin: 0 auto 14px;
      padding: 10px 16px;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }
    .toolbar-info {
      font-size: 13px;
      font-weight: 600;
      color: #334155;
    }
    .print-btn {
      padding: 8px 16px;
      border-radius: 7px;
      border: none;
      background: #2563eb;
      color: #ffffff;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .report-header {
      border-bottom: 2px solid #e2e8f0;
      padding-bottom: 16px;
      margin-bottom: 24px;
    }
    .brand-tag {
      display: inline-block;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #2563eb;
      background: #eff6ff;
      padding: 3px 9px;
      border-radius: 999px;
      margin-bottom: 8px;
    }
    .report-title {
      margin: 0 0 8px 0;
      font-size: 22px;
      font-weight: 700;
      color: #0f172a;
      line-height: 1.3;
    }
    .report-meta {
      font-size: 12.5px;
      color: #475569;
      line-height: 1.6;
    }
    .analysis-section {
      margin-bottom: 28px;
      padding-bottom: 22px;
      border-bottom: 1px solid #e2e8f0;
    }
    .analysis-section:last-child {
      border-bottom: none;
      margin-bottom: 0;
      padding-bottom: 0;
    }
    .question-header {
      background: #f8fafc;
      border-left: 4px solid #2563eb;
      padding: 10px 14px;
      border-radius: 0 8px 8px 0;
      margin-bottom: 16px;
    }
    .question-meta {
      font-size: 11.5px;
      font-weight: 600;
      color: #475569;
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      margin-bottom: 4px;
    }
    .verified-pill {
      display: inline-block;
      background: #dcfce7;
      color: #166534;
      padding: 1px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
    }
    .question-title {
      margin: 0;
      font-size: 16px;
      font-weight: 700;
      color: #0f172a;
    }
    .sec-heading {
      margin: 18px 0 8px;
      color: #0f172a;
      font-weight: 700;
      line-height: 1.35;
    }
    h3.sec-heading { font-size: 15px; }
    h4.sec-heading { font-size: 14px; }
    p { margin: 8px 0 10px; }
    .clean-list {
      margin: 8px 0 12px;
      padding-left: 20px;
    }
    .clean-list li {
      margin-bottom: 6px;
    }
    .sub-bullet {
      margin-top: 4px;
      padding-left: 10px;
      color: #334155;
      font-size: 13px;
    }
    .inline-code {
      background: #f1f5f9;
      color: #0f172a;
      padding: 1px 5px;
      border-radius: 4px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12px;
    }
    .section-divider {
      border: none;
      border-top: 1px solid #e2e8f0;
      margin: 16px 0;
    }
    .callout {
      margin: 10px 0;
      padding: 10px 14px;
      background: #f8fafc;
      border-left: 3px solid #64748b;
      color: #334155;
      border-radius: 0 6px 6px 0;
    }
    .table-wrap {
      width: 100%;
      overflow-x: auto;
      margin: 12px 0 16px;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
    }
    .data-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12.5px;
    }
    .data-table th {
      background: #f1f5f9;
      color: #0f172a;
      font-weight: 700;
      text-align: left;
      padding: 9px 11px;
      border-bottom: 1px solid #cbd5e1;
    }
    .data-table td {
      padding: 8px 11px;
      border-bottom: 1px solid #e2e8f0;
      vertical-align: top;
    }
    .data-table tbody tr:nth-child(even) {
      background: #f8fafc;
    }
    .data-table tbody tr:last-child td {
      border-bottom: none;
    }
    .num-cell {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .muted-cell {
      color: #94a3b8;
      text-align: center;
    }
    .chart-card {
      margin: 14px 0 18px;
      padding: 14px;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      background: #ffffff;
      page-break-inside: avoid;
    }
    .code-details {
      margin: 12px 0;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      background: #f8fafc;
      padding: 8px 12px;
    }
    .code-details summary {
      cursor: pointer;
      font-weight: 600;
      font-size: 12.5px;
      color: #334155;
    }
    .code-block {
      margin: 8px 0 2px;
      padding: 10px;
      background: #0f172a;
      color: #f8fafc;
      border-radius: 6px;
      overflow-x: auto;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 11.5px;
      line-height: 1.5;
      white-space: pre-wrap;
    }
    @media (max-width: 640px) {
      .report-container { padding: 18px 14px 24px; }
      .report-title { font-size: 18px; }
    }
    @media print {
      body { background: #ffffff; padding: 0; font-size: 11.5pt; }
      .no-print { display: none !important; }
      .report-container { border: none; box-shadow: none; padding: 0; max-width: 100%; }
      .table-wrap { overflow: visible; }
      .data-table { font-size: 9.5pt; }
      .question-header, .chart-card, tr { page-break-inside: avoid; }
    }
  </style>
</head>
<body>
  ${toolbarHtml}
  <main class="report-container">
    <header class="report-header">
      <div class="brand-tag">Tabula · Laporan Analisis Terverifikasi</div>
      <h1 class="report-title">Laporan Hasil Analisis Data</h1>
      <div class="report-meta">${datasetMetaItems}</div>
    </header>
    ${turnCards.join('\n') || emptySchemaFallback}
  </main>
</body>
</html>`;
}
