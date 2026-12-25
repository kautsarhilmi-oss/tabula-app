import { describe, expect, it, vi } from 'vitest';
import type { DuckDBSession, TableSchema } from '../types';
import { executeTool } from './executeTool';
import {
  buildContextualFollowUpSuggestions,
  detectIndonesianLanguage,
  ensureFollowUpSuggestionsBlock,
  runDeterministicLocalSynthesis,
} from './localSynthesis';
import { createTraceBuffer } from './trace';

const SAMPLE_SCHEMA: TableSchema = {
  tableName: 'kinerja_cabang',
  rowCount: 120,
  columnCount: 3,
  duplicateRowCount: 0,
  sampleRows: [],
  columns: [
    {
      name: 'wilayah',
      type: 'VARCHAR',
      nullCount: 0,
      distinctCount: 2,
      mean: null,
      median: null,
      stdDev: null,
      q25: null,
      q75: null,
      min: 'Barat',
      max: 'Timur',
      sample: ['Barat', 'Timur'],
      topCategories: [
        { value: 'Barat', count: 70, percentage: 58.33 },
        { value: 'Timur', count: 50, percentage: 41.67 },
      ],
    },
    {
      name: 'omzet_juta',
      type: 'DOUBLE',
      nullCount: 0,
      distinctCount: 110,
      mean: 450.25,
      median: 440.0,
      stdDev: 65.5,
      q25: 390,
      q75: 510,
      min: 250,
      max: 680,
      sample: [450.25],
    },
    {
      name: 'satisfaction',
      type: 'VARCHAR',
      nullCount: 0,
      distinctCount: 2,
      mean: null,
      median: null,
      stdDev: null,
      q25: null,
      q75: null,
      min: 'Puas',
      max: 'Tidak Puas',
      sample: ['Puas'],
      topCategories: [
        { value: 'Puas', count: 84, percentage: 70 },
        { value: 'Tidak Puas', count: 36, percentage: 30 },
      ],
    },
  ],
};

describe('executeTool & localSynthesis', () => {
  it('enriches SQL errors with Self-Healing schema hints when selfHealingSQL is enabled, and omits when disabled', async () => {
    const conn = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes('information_schema.tables')) {
          return { toArray: () => [{ table_name: 'kinerja_cabang' }] };
        }
        if (sql.includes('SELECT COUNT(*)::INTEGER')) {
          return { toArray: () => [{ cnt: 120 }] };
        }
        if (sql.startsWith('DESCRIBE')) {
          return {
            toArray: () => [
              { column_name: 'wilayah', column_type: 'VARCHAR' },
              { column_name: 'omzet_juta', column_type: 'DOUBLE' },
            ],
          };
        }
        throw new Error('Binder Error: Referenced column "omzet_salah" not found');
      }),
    };
    const session = { conn, db: {} } as unknown as DuckDBSession;
    const traceBuffer = createTraceBuffer();

    const healed = await executeTool({
      session,
      toolName: 'run_sql',
      args: { sql: 'SELECT omzet_salah FROM kinerja_cabang' },
      ablationConfig: {
        statisticalSketching: true,
        selfHealingSQL: true,
        closedLoopFaithfulness: true,
      },
      traceBuffer,
    });

    expect(healed.kind).toBe('error');
    if (healed.kind === 'error') {
      expect(healed.error).toContain('Self-Healing Hint');
      expect(healed.error).toContain('"omzet_juta" (DOUBLE)');
    }
    expect(traceBuffer.list()).toHaveLength(1);

    const unhealed = await executeTool({
      session,
      toolName: 'run_sql',
      args: { sql: 'SELECT omzet_salah FROM kinerja_cabang' },
      ablationConfig: {
        statisticalSketching: true,
        selfHealingSQL: false,
        closedLoopFaithfulness: true,
      },
    });
    expect(unhealed.kind).toBe('error');
    if (unhealed.kind === 'error') {
      expect(unhealed.error).not.toContain('Self-Healing Hint');
    }
  });

  it('detects Indonesian prompts, deduplicates follow-up suggestions, and synthesizes local responses', async () => {
    expect(detectIndonesianLanguage('Tolong buatkan ringkasan data ini untuk manajer')).toBe(true);
    expect(detectIndonesianLanguage('Show top 10 highest rows by revenue')).toBe(false);

    const suggestions = buildContextualFollowUpSuggestions(
      [SAMPLE_SCHEMA],
      'Audit kebersihan data dan outlier 1.5×IQR pada kinerja_cabang'
    );
    expect(suggestions.length).toBeGreaterThan(0);
    expect(suggestions.some((s) => s.includes('[Cek Kualitas & Outlier]'))).toBe(false);

    const wrapped = ensureFollowUpSuggestionsBlock('Hasil analisis singkat.', [SAMPLE_SCHEMA], 'halo');
    expect(wrapped).toContain('```suggestions');

    const conn = {
      query: vi.fn(async () => ({
        schema: {
          fields: [
            { name: 'wilayah', typeId: 5 },
            { name: 'omzet_juta', typeId: 3 },
          ],
        },
        toArray: () => [
          { wilayah: 'Barat', omzet_juta: 680 },
          { wilayah: 'Timur', omzet_juta: 610 },
        ],
      })),
    };
    const session = { conn, db: {} } as unknown as DuckDBSession;

    const greeting = await runDeterministicLocalSynthesis({
      session,
      schemas: [SAMPLE_SCHEMA],
      userPrompt: 'halo',
      previousUserPrompts: [],
      turnTraces: [],
    });
    expect(greeting).toContain('kinerja_cabang');
    expect(greeting).toContain('120 baris');

    const topRows = await runDeterministicLocalSynthesis({
      session,
      schemas: [SAMPLE_SCHEMA],
      userPrompt: 'Tampilkan 10 baris nilai tertinggi berdasarkan omzet_juta',
      previousUserPrompts: [],
      turnTraces: [],
    });
    expect(topRows).toContain('```table');
    expect(topRows).toContain('680');
  });
});
