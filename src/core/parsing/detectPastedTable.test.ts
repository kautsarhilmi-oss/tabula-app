import { describe, expect, it } from 'vitest';
import { resolveZeroTableIntent } from '../duckdb/sampleDataset';
import { extractPastedTabularFile } from './detectPastedTable';

describe('Zero-Table Chat Commands & Excel/Sheets Clipboard Table Detection', () => {
  it('detects TSV rows copied directly from Excel or Google Sheets', async () => {
    const tsv = ['nama\tkota\ttagihan', 'Budi\tJakarta\t850000', 'Siti\tBandung\t1250000'].join('\n');
    const detected = extractPastedTabularFile(tsv);
    expect(detected).not.toBeNull();
    expect(detected!.delimiterLabel).toBe('TSV (Excel/Sheets)');
    expect(detected!.rowCountEstimate).toBe(2);
    expect(detected!.columnCount).toBe(3);
    expect(detected!.remainingPrompt).toBe('');
    const csvText = await detected!.file.text();
    expect(csvText).toContain('nama,kota,tagihan');
    expect(csvText).toContain('Budi,Jakarta,850000');
  });

  it('extracts Markdown pipe table while preserving accompanying user prompt', () => {
    const msg = [
      'Tolong analisis tabel cabang berikut:',
      '| cabang | penjualan | target |',
      '| --- | --- | --- |',
      '| Jakarta | 450 | Tercapai |',
      '| Surabaya | 310 | Belum |',
    ].join('\n');
    const detected = extractPastedTabularFile(msg);
    expect(detected).not.toBeNull();
    expect(detected!.rowCountEstimate).toBe(2);
    expect(detected!.remainingPrompt).toContain('Tolong analisis tabel cabang berikut:');
  });

  it('does not misclassify ordinary multi-line natural language questions as tables', () => {
    const prose = 'Halo Tabula,\nApakah sistem ini aman untuk data rahasia rumah sakit?';
    expect(extractPastedTabularFile(prose)).toBeNull();
  });

  it('resolves natural-language zero-table starter commands (sample, supervisor proof, simulation)', async () => {
    const sample = resolveZeroTableIntent('coba dengan data contoh');
    expect(sample?.kind).toBe('sample');
    expect(sample?.file.name).toBe('data_pelanggan_contoh.csv');

    const proof = resolveZeroTableIntent('coba buktikan ke dosen pembimbing');
    expect(proof?.kind).toBe('supervisor_proof');
    expect(proof?.effectivePrompt).toContain('Welch');

    const sim = resolveZeroTableIntent('buatkan data simulasi penjualan 80 baris');
    expect(sim?.kind).toBe('simulation');
    const simText = await sim!.file.text();
    expect(simText.trim().split(/\r?\n/)).toHaveLength(81); // 1 header + 80 rows
  });
});
