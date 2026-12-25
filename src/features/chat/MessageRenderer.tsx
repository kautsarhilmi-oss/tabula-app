import React, { Suspense, useMemo } from 'react';
import { extractMermaidBlocks } from '../../core/parsing/extractMermaidBlocks';
import { extractTableBlocks } from '../../core/parsing/extractTableBlocks';
import type { MessageSegment } from '../../core/types';
import { ErrorBoundary } from '../ErrorBoundary';
import { DataTable } from '../render/DataTable';
import { MarkdownText } from '../render/MarkdownText';
import { MermaidFallback } from '../render/MermaidFallback';

const LazyMermaidBlock = React.lazy(() => import('../render/MermaidBlock'));

const SUGGESTIONS_COMPLETE_REGEX = /```suggestions\s*\r?\n([\s\S]*?)```/gi;
const SUGGESTIONS_STREAMING_REGEX = /```suggestions[\s\S]*$/i;

export function extractSuggestionsFromContent(rawContent: string): {
  cleanContent: string;
  suggestions: string[];
} {
  const suggestions: string[] = [];
  const regex = new RegExp(SUGGESTIONS_COMPLETE_REGEX.source, 'gi');
  let match: RegExpExecArray | null = regex.exec(rawContent);

  while (match !== null) {
    const inner = (match[1] ?? '').trim();
    try {
      const parsed: unknown = JSON.parse(inner);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === 'string' && item.trim().length > 0) {
            suggestions.push(item.trim());
          }
        }
      }
    } catch {
      // Ignore incomplete or malformed JSON
    }
    match = regex.exec(rawContent);
  }

  const cleanContent = rawContent
    .replace(SUGGESTIONS_COMPLETE_REGEX, '')
    .replace(SUGGESTIONS_STREAMING_REGEX, '')
    .trim();

  return {
    cleanContent,
    suggestions,
  };
}

export interface ParsedSuggestionItem {
  category: string;
  badgeColor: string;
  badgeBg: string;
  label: string;
  fullPrompt: string;
}

function stripLeadingEmojis(text: string): string {
  return text.replace(/^[^a-zA-Z0-9]+/, '').trim();
}

export function parseSuggestionBadge(rawPrompt: string): ParsedSuggestionItem {
  const match = rawPrompt.match(/^\[([^\]]+)\]\s*(.+)$/);
  const rawCategory = match ? (match[1] ?? 'Langkah Lanjutan').trim() : 'Langkah Lanjutan';
  const category = stripLeadingEmojis(rawCategory) || 'Langkah Lanjutan';
  let label = match ? (match[2] ?? rawPrompt).trim() : rawPrompt.trim();

  const lower = category.toLowerCase();

  if (label === '...' || label === '…' || label.replace(/[.…\s]/g, '').length < 4) {
    const subTopic = category.includes(':')
      ? category.split(':').slice(1).join(':').trim()
      : category;
    if (lower.includes('analyst') || lower.includes('statistik') || lower.includes('uji')) {
      label = `Jalankan analisis statistik mendalam, uji hipotesis Welch's t-test, p-value, Cohen's d, dan ${subTopic} pada tabel ini`;
    } else if (lower.includes('scientist') || lower.includes('prediksi') || lower.includes('model')) {
      label = `Susun rekomendasi model Machine Learning, feature importance, simulasi skor prediksi, dan ${subTopic} pada tabel ini`;
    } else if (lower.includes('engineer') || lower.includes('audit') || lower.includes('skema') || lower.includes('etl')) {
      label = `Jalankan audit kualitas data, deteksi outlier 1.5×IQR, pemeriksaan skema, serta ${subTopic} pada tabel ini`;
    } else {
      label = `Buatkan tabel rekapitulasi, daftar 10 baris prioritas utama, serta ${subTopic} untuk Manager/BOD dari tabel ini`;
    }
  }

  // Role 1: Data Analyst
  if (
    lower.includes('data analyst') ||
    lower.includes('statistik') ||
    lower.includes('hipotesis') ||
    lower.includes('h0') ||
    lower.includes('stat') ||
    lower.includes('hypothesis') ||
    lower.includes('uji')
  ) {
    return {
      category: match ? category : 'Data Analyst: Statistik & Uji H0',
      badgeColor: 'var(--badge-indigo-text)',
      badgeBg: 'var(--badge-indigo-bg)',
      label,
      fullPrompt: label,
    };
  }

  // Role 2: Data Scientist
  if (
    lower.includes('data scientist') ||
    lower.includes('data science') ||
    lower.includes('prediksi') ||
    lower.includes('model') ||
    lower.includes('machine learning') ||
    lower.includes('ml') ||
    lower.includes('python') ||
    lower.includes('kode') ||
    lower.includes('tambah')
  ) {
    return {
      category: match ? category : 'Data Scientist: Model Prediksi',
      badgeColor: 'var(--badge-blue-text)',
      badgeBg: 'var(--badge-blue-bg)',
      label,
      fullPrompt: label,
    };
  }

  // Role 3: Data Engineer
  if (
    lower.includes('data engineer') ||
    lower.includes('etl') ||
    lower.includes('audit') ||
    lower.includes('kualitas') ||
    lower.includes('outlier') ||
    lower.includes('grafik') ||
    lower.includes('quality') ||
    lower.includes('hygiene') ||
    lower.includes('graph') ||
    lower.includes('chart') ||
    lower.includes('visual') ||
    lower.includes('baris') ||
    lower.includes('filter')
  ) {
    return {
      category: match ? category : 'Data Engineer: Audit & Kualitas',
      badgeColor: 'var(--badge-amber-text)',
      badgeBg: 'var(--badge-amber-bg)',
      label,
      fullPrompt: label,
    };
  }

  // Role 4: Admin & Eksekutif
  return {
    category: match ? category : 'Manajemen: Rekap & Laporan',
    badgeColor: 'var(--badge-green-text)',
    badgeBg: 'var(--badge-green-bg)',
    label,
    fullPrompt: label,
  };
}

export interface MessageRendererProps {
  content: string;
}

interface PositionedBlock {
  start: number;
  end: number;
  segment: MessageSegment;
}

export function MessageRenderer({ content }: MessageRendererProps): React.ReactElement {
  const segments = useMemo<MessageSegment[]>(() => {
    const { cleanContent } = extractSuggestionsFromContent(content);
    const mermaidMatches = extractMermaidBlocks(cleanContent);
    const tableMatches = extractTableBlocks(cleanContent);

    const blocks: PositionedBlock[] = [
      ...mermaidMatches.map((m) => ({
        start: m.index,
        end: m.index + m.rawBlock.length,
        segment: { type: 'mermaid' as const, code: m.code },
      })),
      ...tableMatches.map((t) => ({
        start: t.index,
        end: t.index + t.rawBlock.length,
        segment: {
          type: 'table' as const,
          rows: t.rows,
          parseError: t.parseError,
        },
      })),
    ].sort((a, b) => a.start - b.start);

    if (blocks.length === 0) {
      return [{ type: 'markdown', content: cleanContent }];
    }

    const result: MessageSegment[] = [];
    let cursor = 0;

    for (const block of blocks) {
      if (block.start > cursor) {
        const textSlice = cleanContent.slice(cursor, block.start);
        if (textSlice.trim().length > 0) {
          result.push({ type: 'markdown', content: textSlice });
        }
      }
      result.push(block.segment);
      cursor = block.end;
    }

    if (cursor < cleanContent.length) {
      const remaining = cleanContent.slice(cursor);
      if (remaining.trim().length > 0) {
        result.push({ type: 'markdown', content: remaining });
      }
    }

    return result;
  }, [content]);

  return (
    <div>
      {segments.map((seg, idx) => {
        if (seg.type === 'mermaid') {
          return (
            <ErrorBoundary key={idx} compact fallbackTitle="Gagal Merender Grafik">
              <Suspense fallback={<MermaidFallback />}>
                <LazyMermaidBlock code={seg.code} />
              </Suspense>
            </ErrorBoundary>
          );
        }
        if (seg.type === 'table') {
          return (
            <ErrorBoundary key={idx} compact fallbackTitle="Gagal Merender Tabel">
              <DataTable rows={seg.rows} parseError={seg.parseError} />
            </ErrorBoundary>
          );
        }
        return <MarkdownText key={idx} content={seg.content} />;
      })}
    </div>
  );
}
