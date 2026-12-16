import { describe, expect, it, vi } from 'vitest';
import {
  classifyPromptIntentKey,
  dedupeSuggestionPrompts,
} from '../agent/suggestionIntent';
import { formatPrewarmedSchemas } from '../agent/systemPrompt';
import type { DuckDBSession } from '../types';
import { clearProfileCache, profileTable } from './profileTable';
import { runHypothesisTests } from './testHypothesis';

describe('Novelty 1: Zero-Row Privacy & Automated PII Redaction', () => {
  it('detects PII/high-cardinality columns in profileTable and redacts raw values in formatPrewarmedSchemas', async () => {
    clearProfileCache();
    const conn = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes('SELECT COUNT(*)::INTEGER AS cnt')) {
          return { toArray: () => [{ cnt: 100 }] };
        }
        if (sql.startsWith('DESCRIBE')) {
          return {
            toArray: () => [
              { column_name: 'email_nasabah', column_type: 'VARCHAR' },
              { column_name: 'tagihan_bulanan', column_type: 'DOUBLE' },
            ],
          };
        }
        if (sql.includes('null_0') && sql.includes('dist_0')) {
          return {
            toArray: () => [
              {
                null_0: 0,
                dist_0: 98,
                min_0: 'alice@secret.co.id',
                max_0: 'zack@secret.co.id',
                null_1: 2,
                dist_1: 65,
                mean_1: 450.5,
                std_1: 120.2,
                skew_1: 1.45,
                q25_1: 300,
                med_1: 410,
                q75_1: 550,
                min_1: 150,
                max_1: 1900,
              },
            ],
          };
        }
        if (sql.includes('SELECT DISTINCT *')) {
          return { toArray: () => [{ uniq_cnt: 96 }] };
        }
        if (sql.includes('LIMIT 5')) {
          return {
            toArray: () => [
              { email_nasabah: 'alice@secret.co.id', tagihan_bulanan: 410 },
            ],
          };
        }
        return { toArray: () => [] };
      }),
    };

    const session: DuckDBSession = {
      db: {} as DuckDBSession['db'],
      conn: conn as unknown as DuckDBSession['conn'],
      worker: {} as Worker,
    };
    const schema = await profileTable(session, 'pelanggan');

    expect(schema.duplicateRowCount).toBe(4);
    const emailCol = schema.columns.find((c) => c.name === 'email_nasabah');
    const billCol = schema.columns.find((c) => c.name === 'tagihan_bulanan');
    expect(emailCol?.isPiiProtected).toBe(true);
    expect(billCol?.isPiiProtected).toBe(false);
    expect(billCol?.distributionShape).toBe('highly_skewed');

    const llmSketch = formatPrewarmedSchemas([schema], true);
    expect(llmSketch).toContain('PII_QUASI_IDENTIFIER_REDACTED_IN_BROWSER');
    expect(llmSketch).not.toContain('alice@secret.co.id');
    expect(llmSketch).not.toContain('zack@secret.co.id');
    expect(llmSketch).toContain('median=410');
  });
});

describe('Novelty 3: Vectorized Welch t-Test, Benjamini-Hochberg FDR & Suggestion Intent Deduplication', () => {
  it('computes Welch t-statistic, Cohen d, and Benjamini-Hochberg adjusted q-values cleanly', async () => {
    const conn = {
      query: vi.fn(async (sql: string) => {
        if (sql.startsWith('DESCRIBE')) {
          return {
            toArray: () => [
              { column_name: 'churn_status', column_type: 'VARCHAR' },
              { column_name: 'response_time', column_type: 'DOUBLE' },
              { column_name: 'noise_col', column_type: 'DOUBLE' },
            ],
          };
        }
        if (sql.includes('GROUP BY')) {
          return {
            toArray: () => [
              { grp: 'Aktif', cnt: 500 },
              { grp: 'Berhenti', cnt: 300 },
            ],
          };
        }
        return {
          toArray: () => [
            {
              na_0: 500,
              ma_0: 15.0,
              sa_0: 5.0,
              meda_0: 14.5,
              nb_0: 300,
              mb_0: 35.0,
              sb_0: 8.0,
              medb_0: 34.0,
              skew_0: 1.35,
              na_1: 500,
              ma_1: 50.0,
              sa_1: 10.0,
              meda_1: 50.0,
              nb_1: 300,
              mb_1: 50.2,
              sb_1: 10.1,
              medb_1: 50.1,
              skew_1: 0.05,
            },
          ],
        };
      }),
    };

    const session: DuckDBSession = {
      db: {} as DuckDBSession['db'],
      conn: conn as unknown as DuckDBSession['conn'],
      worker: {} as Worker,
    };
    const report = await runHypothesisTests(session, 'data_uji');

    expect(report.results).toHaveLength(2);
    const strong = report.results.find((r) => r.featureName === 'response_time')!;
    const noise = report.results.find((r) => r.featureName === 'noise_col')!;

    expect(strong.isSignificant).toBe(true);
    expect(strong.effectSizeLabel).toBe('large');
    expect(strong.recommendedTest).toContain('Skew-Robust');

    expect(noise.isSignificant).toBe(false);
    expect((noise.pValueAdjusted ?? 1)).toBeGreaterThanOrEqual(noise.pValue);
  });

  it('filters duplicate follow-up suggestion intents across conversation history', () => {
    const history = [
      '[Rekomendasi Model Prediksi] Evaluasi matriks pemilihan algoritma prediksi terbaik pada data_uji',
    ];
    const candidates = [
      '[Data Scientist] Simulasikan segmentasi skor prediksi dan matriks pemilihan algoritma Machine Learning',
      '[Cek Kualitas & Outlier] Audit kebersihan data dan outlier 1.5×IQR pada data_uji',
      '[Audit Data] Periksa baris ganda, sel kosong, dan kualitas data pada data_uji',
      '[Cari Faktor Penentu] Analisis korelasi Pearson antar kolom utama',
    ];

    const deduped = dedupeSuggestionPrompts(candidates, 4, history);
    expect(deduped).toHaveLength(2);
    expect(classifyPromptIntentKey(deduped[0]!)).toBe('audit_quality');
    expect(classifyPromptIntentKey(deduped[1]!)).toBe('correlations');
  });
});
