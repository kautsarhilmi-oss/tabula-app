import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  describePrepStep,
  exportPrepRecipeJson,
  parsePrepRecipeJson,
  runDataPrepPipeline,
  type DataPrepExecutionReport,
  type DataPrepStep,
  type PrepStepKind,
} from '../../core/studio/powerQueryEngine';
import {
  formatPValueApa,
  runLocalDescriptiveAndNormality,
  runLocalLinearRegression,
  runLocalOneWayAnova,
  runLocalWelchTTest,
  type DescriptiveNormalityResult,
  type LinearRegressionResult,
  type OneWayAnovaResult,
  type WelchTTestResult,
} from '../../core/studio/statsLab';
import { useLanguage } from '../LanguageProvider';
import { useSession } from '../SessionProvider';

type StudioTab = 'stats' | 'prep';
type StatTestKind = 'descriptives' | 'ttest' | 'anova' | 'regression';

export function DataStudio(): React.ReactElement {
  const { lang } = useLanguage();
  const {
    dbSession,
    isDbReady,
    tables,
    tableSchemas,
    uploadFile,
    loadSampleDataset,
    refreshTablesFromDb,
    downloadTableCsv,
    isUploading,
  } = useSession();

  const [activeTab, setActiveTab] = useState<StudioTab>('stats');
  const [selectedTable, setSelectedTable] = useState<string>('');
  const [toast, setToast] = useState<string | null>(null);

  // Stats Lab (SPSS alternative) state
  const [statKind, setStatKind] = useState<StatTestKind>('ttest');
  const [groupCol, setGroupCol] = useState<string>('');
  const [metricCol, setMetricCol] = useState<string>('');
  const [xCol, setXCol] = useState<string>('');
  const [groupA, setGroupA] = useState<string>('');
  const [groupB, setGroupB] = useState<string>('');
  const [isRunningStat, setIsRunningStat] = useState<boolean>(false);
  const [statError, setStatError] = useState<string | null>(null);
  const [statResult, setStatResult] = useState<
    DescriptiveNormalityResult | WelchTTestResult | OneWayAnovaResult | LinearRegressionResult | null
  >(null);
  const [predictX, setPredictX] = useState<string>('');

  // Data Prep (Power Query alternative) state
  const [prepSteps, setPrepSteps] = useState<DataPrepStep[]>([]);
  const [draftKind, setDraftKind] = useState<PrepStepKind>('fill_null');
  const [draftCol, setDraftCol] = useState<string>('');
  const [draftSecondCol, setDraftSecondCol] = useState<string>('');
  const [draftFillStrategy, setDraftFillStrategy] = useState<'MEDIAN' | 'MEAN' | 'ZERO' | 'CUSTOM'>('MEDIAN');
  const [draftCustomVal, setDraftCustomVal] = useState<string>('');
  const [draftFilterOp, setDraftFilterOp] = useState<'equals' | 'not_equals' | 'contains' | 'gt' | 'lt'>('equals');
  const [draftFilterVal, setDraftFilterVal] = useState<string>('');
  const [draftCaseMode, setDraftCaseMode] = useState<'UPPER' | 'LOWER'>('UPPER');
  const [draftDelimiter, setDraftDelimiter] = useState<string>(' ');
  const [draftMathOp, setDraftMathOp] = useState<'+' | '-' | '*' | '/'>('-');
  const [draftNewCol, setDraftNewCol] = useState<string>('kolom_baru');
  const [isRunningPrep, setIsRunningPrep] = useState<boolean>(false);
  const [prepError, setPrepError] = useState<string | null>(null);
  const [prepReport, setPrepReport] = useState<DataPrepExecutionReport | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recipeInputRef = useRef<HTMLInputElement | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 3500);
  }, []);

  useEffect(() => {
    if (tables.length === 0) {
      setSelectedTable('');
      return;
    }
    if (!selectedTable || !tables.some((t) => t.tableName === selectedTable)) {
      setSelectedTable(tables[0]!.tableName);
    }
  }, [selectedTable, tables]);

  const activeSchema = useMemo(
    () => tableSchemas.find((s) => s.tableName === selectedTable) ?? tableSchemas[0] ?? null,
    [selectedTable, tableSchemas]
  );

  const numericCols = useMemo(
    () => (activeSchema ? activeSchema.columns.filter((c) => c.mean !== null) : []),
    [activeSchema]
  );

  const categoricalCols = useMemo(
    () =>
      activeSchema
        ? activeSchema.columns.filter(
            (c) => (c.topCategories?.length ?? 0) >= 2 && (c.distinctCount ?? 0) <= 50
          )
        : [],
    [activeSchema]
  );

  // Sync sensible defaults when schema changes
  useEffect(() => {
    if (!activeSchema) return;
    const firstCat = categoricalCols[0]?.name ?? activeSchema.columns[0]?.name ?? '';
    const firstNum = numericCols[0]?.name ?? activeSchema.columns[0]?.name ?? '';
    const secondNum = numericCols[1]?.name ?? firstNum;

    setGroupCol((prev) =>
      activeSchema.columns.some((c) => c.name === prev) ? prev : firstCat
    );
    setMetricCol((prev) =>
      numericCols.some((c) => c.name === prev) ? prev : firstNum
    );
    setXCol((prev) =>
      numericCols.some((c) => c.name === prev) ? prev : secondNum
    );
    setDraftCol((prev) =>
      activeSchema.columns.some((c) => c.name === prev) ? prev : firstNum
    );
    setDraftSecondCol((prev) =>
      numericCols.some((c) => c.name === prev) ? prev : secondNum
    );
  }, [activeSchema, categoricalCols, numericCols]);

  const activeGroupValues = useMemo(() => {
    const col = activeSchema?.columns.find((c) => c.name === groupCol);
    return (col?.topCategories ?? []).map((c) => String(c.value));
  }, [activeSchema, groupCol]);

  useEffect(() => {
    if (activeGroupValues.length >= 2) {
      setGroupA((prev) => (activeGroupValues.includes(prev) ? prev : activeGroupValues[0]!));
      setGroupB((prev) =>
        activeGroupValues.includes(prev) && prev !== activeGroupValues[0]
          ? prev
          : activeGroupValues[1]!
      );
    }
  }, [activeGroupValues]);

  const handleRunStatTest = useCallback(async () => {
    if (!dbSession || !activeSchema) return;
    setIsRunningStat(true);
    setStatError(null);
    try {
      if (statKind === 'descriptives') {
        const res = await runLocalDescriptiveAndNormality(
          dbSession,
          activeSchema.tableName,
          numericCols.map((c) => c.name),
          lang
        );
        setStatResult(res);
      } else if (statKind === 'ttest') {
        if (!groupCol || !metricCol || !groupA || !groupB || groupA === groupB) {
          throw new Error(
            lang === 'en'
              ? 'Please select a group column, 2 distinct groups, and a numeric metric.'
              : 'Pilih kolom grup, 2 kelompok berbeda, dan 1 kolom angka terlebih dahulu.'
          );
        }
        const res = await runLocalWelchTTest(
          dbSession,
          activeSchema.tableName,
          groupCol,
          metricCol,
          groupA,
          groupB,
          lang
        );
        setStatResult(res);
      } else if (statKind === 'anova') {
        if (!groupCol || !metricCol) {
          throw new Error(
            lang === 'en'
              ? 'Please select a group column and a numeric metric.'
              : 'Pilih kolom grup dan kolom angka terlebih dahulu.'
          );
        }
        const res = await runLocalOneWayAnova(
          dbSession,
          activeSchema.tableName,
          groupCol,
          metricCol,
          lang
        );
        setStatResult(res);
      } else {
        if (!xCol || !metricCol || xCol === metricCol) {
          throw new Error(
            lang === 'en'
              ? 'Please select two different numeric columns (Predictor X and Target Y).'
              : 'Pilih dua kolom angka yang berbeda (Variabel X dan Variabel Y).'
          );
        }
        const res = await runLocalLinearRegression(
          dbSession,
          activeSchema.tableName,
          xCol,
          metricCol,
          lang
        );
        setStatResult(res);
      }
    } catch (err: unknown) {
      setStatError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsRunningStat(false);
    }
  }, [activeSchema, dbSession, groupA, groupB, groupCol, lang, metricCol, numericCols, statKind, xCol]);

  const handleCopyApa = useCallback(async () => {
    if (!statResult) return;
    const text = `${statResult.interpretation}\n\n(${statResult.apaText})`;
    try {
      await navigator.clipboard.writeText(text);
      notify(
        lang === 'en'
          ? 'APA-7 summary copied to clipboard!'
          : 'Paragraf hasil APA-7 siap tempel Bab 4 berhasil disalin!'
      );
    } catch {
      notify(lang === 'en' ? 'Copy failed.' : 'Gagal menyalin teks.');
    }
  }, [lang, notify, statResult]);

  const handleQuickAddStep = useCallback((kind: 'trim_whitespace' | 'deduplicate') => {
    setPrepSteps((prev) => [
      ...prev,
      {
        id: `step_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        kind,
      },
    ]);
  }, []);

  const handleAddConfiguredStep = useCallback(() => {
    const id = `step_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const step: DataPrepStep = {
      id,
      kind: draftKind,
      column: draftCol || undefined,
      secondColumn: draftKind === 'derive_math' ? draftSecondCol : undefined,
      fillStrategy: draftKind === 'fill_null' ? draftFillStrategy : undefined,
      customValue: draftKind === 'fill_null' ? draftCustomVal : undefined,
      filterOp: draftKind === 'filter_rows' ? draftFilterOp : undefined,
      filterValue: draftKind === 'filter_rows' ? draftFilterVal : undefined,
      caseMode: draftKind === 'text_case' ? draftCaseMode : undefined,
      delimiter: draftKind === 'split_column' ? draftDelimiter : undefined,
      mathOp: draftKind === 'derive_math' ? draftMathOp : undefined,
      newColumnName: draftKind === 'derive_math' ? draftNewCol.trim() || 'kolom_baru' : undefined,
    };
    setPrepSteps((prev) => [...prev, step]);
  }, [
    draftCaseMode,
    draftCol,
    draftCustomVal,
    draftDelimiter,
    draftFillStrategy,
    draftFilterOp,
    draftFilterVal,
    draftKind,
    draftMathOp,
    draftNewCol,
    draftSecondCol,
  ]);

  const handleRunPrepPipeline = useCallback(async () => {
    if (!dbSession || !activeSchema || prepSteps.length === 0) return;
    setIsRunningPrep(true);
    setPrepError(null);
    try {
      const report = await runDataPrepPipeline({
        session: dbSession,
        sourceSchema: activeSchema,
        steps: prepSteps,
      });
      await refreshTablesFromDb();
      setPrepReport(report);
      notify(
        lang === 'en'
          ? `Clean table "${report.outputTableName}" created (${report.rowsAfter} rows).`
          : `Tabel bersih "${report.outputTableName}" berhasil dibuat (${report.rowsAfter} baris).`
      );
    } catch (err: unknown) {
      setPrepError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsRunningPrep(false);
    }
  }, [activeSchema, dbSession, lang, notify, prepSteps, refreshTablesFromDb]);

  const handleExportRecipe = useCallback(() => {
    if (prepSteps.length === 0) return;
    const json = exportPrepRecipeJson(
      `Resep ${activeSchema?.tableName ?? 'Tabula'}`,
      prepSteps
    );
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `resep-prep-${(activeSchema?.tableName ?? 'tabula').slice(0, 24)}.tabula-recipe.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify(
      lang === 'en'
        ? 'Reusable Data Prep recipe exported!'
        : 'Resep pembersihan (.tabula-recipe.json) berhasil disimpan!'
    );
  }, [activeSchema?.tableName, lang, notify, prepSteps]);

  const handleImportRecipe = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      const parsed = parsePrepRecipeJson(await file.text());
      if (!parsed) {
        notify(
          lang === 'en'
            ? 'Invalid recipe file format.'
            : 'Format file resep tidak valid.'
        );
        return;
      }
      setPrepSteps(parsed.steps);
      notify(
        lang === 'en'
          ? `Loaded ${parsed.steps.length} step(s) from "${parsed.name}".`
          : `Memuat ${parsed.steps.length} langkah dari "${parsed.name}".`
      );
    },
    [lang, notify]
  );

  const predictedY = useMemo(() => {
    if (!statResult || statResult.kind !== 'regression') return null;
    const val = Number(predictX);
    if (!predictX.trim() || !Number.isFinite(val)) return null;
    return statResult.intercept + statResult.slope * val;
  }, [predictX, statResult]);

  return (
    <div
      style={{
        flex: 1,
        minHeight: 0,
        overflowY: 'auto',
        backgroundColor: 'var(--bg-app)',
        padding: '16px',
      }}
    >
      <div style={{ maxWidth: '1080px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,.tsv,.xlsx,.xls,.parquet,.json,.jsonl,.ndjson"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void uploadFile(f, false);
          }}
        />
        <input
          ref={recipeInputRef}
          type="file"
          accept=".json"
          style={{ display: 'none' }}
          onChange={(e) => void handleImportRecipe(e)}
        />

        {/* Clean Top Studio Header */}
        <div
          style={{
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border-light)',
            borderTop: '3px solid #0d9488',
            borderRadius: '10px',
            padding: '14px 16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <div>
            <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#0d9488' }}>
              {lang === 'en' ? '100% Local · Zero Raw-Row Exposure' : '100% Lokal di Browser · Tanpa Install SPSS / Excel'}
            </div>
            <div style={{ fontSize: '17px', fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px' }}>
              {lang === 'en' ? 'Tabula Stats Lab & Data Prep Studio' : 'Lab Statistik (SPSS) & Data Prep (Power Query)'}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {tables.length > 0 && (
              <select
                aria-label={lang === 'en' ? 'Select table' : 'Pilih tabel'}
                value={selectedTable}
                onChange={(e) => setSelectedTable(e.target.value)}
                style={{
                  height: '32px',
                  padding: '0 10px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-muted)',
                  color: 'var(--text-primary)',
                  fontSize: '12px',
                }}
              >
                {tables.map((t) => (
                  <option key={t.tableName} value={t.tableName}>
                    {t.tableName} ({t.rowCount.toLocaleString()} {lang === 'en' ? 'rows' : 'baris'})
                  </option>
                ))}
              </select>
            )}

            <div
              style={{
                display: 'inline-flex',
                gap: '2px',
                padding: '3px',
                borderRadius: '8px',
                backgroundColor: 'var(--bg-subtle)',
                border: '1px solid var(--border-light)',
              }}
            >
              <button
                type="button"
                onClick={() => setActiveTab('stats')}
                style={{
                  padding: '5px 12px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: activeTab === 'stats' ? 'var(--bg-card)' : 'transparent',
                  color: activeTab === 'stats' ? '#0d9488' : 'var(--text-muted)',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {lang === 'en' ? 'Stats Lab (SPSS)' : 'Lab Statistik'}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('prep')}
                style={{
                  padding: '5px 12px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: activeTab === 'prep' ? 'var(--bg-card)' : 'transparent',
                  color: activeTab === 'prep' ? '#2563eb' : 'var(--text-muted)',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {lang === 'en' ? 'Data Prep (Power Query)' : 'Data Prep'}
              </button>
            </div>
          </div>
        </div>

        {toast && (
          <div
            style={{
              padding: '8px 12px',
              borderRadius: '8px',
              backgroundColor: 'var(--badge-blue-bg)',
              color: 'var(--badge-blue-text)',
              fontSize: '12px',
              fontWeight: 500,
            }}
          >
            {toast}
          </div>
        )}

        {!activeSchema ? (
          <div
            style={{
              backgroundColor: 'var(--bg-card)',
              border: '1px solid var(--border-light)',
              borderRadius: '10px',
              padding: '36px 20px',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '12px',
            }}
          >
            <div style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
              {lang === 'en'
                ? 'Load a dataset to launch Stats Lab & Data Prep'
                : 'Muat data untuk menjalankan Lab Statistik & Data Prep'}
            </div>
            <div style={{ fontSize: '13px', color: 'var(--text-muted)', maxWidth: '500px', lineHeight: 1.55 }}>
              {lang === 'en'
                ? 'Run Welch t-tests, One-Way ANOVA, Linear Regression (APA-7 ready), or clean messy spreadsheets with reusable Power Query pipelines — 100% offline in your browser.'
                : 'Jalankan uji t-test, ANOVA, Regresi Linear (siap tempel Bab 4 APA-7), atau rapikan file Excel berantakan dengan resep Power Query berulang — 100% lokal di browser.'}
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'center', marginTop: '4px' }}>
              <button
                type="button"
                disabled={!isDbReady || isUploading}
                onClick={() => fileInputRef.current?.click()}
                style={{
                  padding: '9px 16px',
                  borderRadius: '7px',
                  border: 'none',
                  backgroundColor: '#0d9488',
                  color: '#ffffff',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {lang === 'en' ? 'Choose Data File' : 'Pilih File Data'}
              </button>
              <button
                type="button"
                disabled={!isDbReady || isUploading}
                onClick={() => void loadSampleDataset()}
                style={{
                  padding: '9px 16px',
                  borderRadius: '7px',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-card)',
                  color: 'var(--text-primary)',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {lang === 'en' ? 'Try with Sample Data (1-Click)' : 'Coba dengan Data Contoh (1-Klik)'}
              </button>
            </div>
          </div>
        ) : activeTab === 'stats' ? (
          /* ===================== LAB STATISTIK (SPSS ALTERNATIVE) ===================== */
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div
              style={{
                backgroundColor: 'var(--bg-card)',
                border: '1px solid var(--border-light)',
                borderRadius: '10px',
                padding: '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              {/* Test Type Selector */}
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {(
                  [
                    {
                      id: 'descriptives',
                      idLabel: 'Deskriptif & Cek Normalitas',
                      enLabel: 'Descriptives & Normality',
                    },
                    {
                      id: 'ttest',
                      idLabel: 'Uji Beda 2 Grup (Welch t-test)',
                      enLabel: "2-Group Difference (Welch's t-test)",
                    },
                    {
                      id: 'anova',
                      idLabel: 'Uji Beda >2 Grup (One-Way ANOVA)',
                      enLabel: 'Multi-Group (One-Way ANOVA)',
                    },
                    {
                      id: 'regression',
                      idLabel: 'Korelasi & Regresi Linear',
                      enLabel: 'Correlation & Linear Regression',
                    },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setStatKind(item.id);
                      setStatResult(null);
                      setStatError(null);
                    }}
                    style={{
                      padding: '7px 12px',
                      borderRadius: '7px',
                      border: statKind === item.id ? '1px solid #0d9488' : '1px solid var(--border-strong)',
                      backgroundColor: statKind === item.id ? 'rgba(13, 148, 136, 0.12)' : 'var(--bg-muted)',
                      color: statKind === item.id ? '#0f766e' : 'var(--text-secondary)',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {lang === 'en' ? item.enLabel : item.idLabel}
                  </button>
                ))}
              </div>

              {/* Parameter Grid */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px', alignItems: 'end' }}>
                {statKind === 'descriptives' ? (
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)', gridColumn: 'span 2', lineHeight: 1.5 }}>
                    {lang === 'en'
                      ? `Will compute N, Mean, SD, Median, Q1–Q3, Skewness, Kurtosis, and Jarque-Bera Normality across ${Math.min(numericCols.length, 8)} numeric column(s).`
                      : `Akan menghitung N, Mean, SD, Median, Min–Max, Q1–Q3, Skewness, Kurtosis, dan Uji Normalitas Jarque-Bera pada ${Math.min(numericCols.length, 8)} kolom angka.`}
                  </div>
                ) : statKind !== 'regression' ? (
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                    {lang === 'en' ? 'Grouping Variable (Category)' : 'Variabel Kelompok (Kategori)'}
                    <select
                      value={groupCol}
                      onChange={(e) => setGroupCol(e.target.value)}
                      style={{ padding: '7px 9px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)' }}
                    >
                      {(categoricalCols.length > 0 ? categoricalCols : activeSchema.columns).map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                    {lang === 'en' ? 'Independent Variable (X)' : 'Variabel Bebas / Prediktor (X)'}
                    <select
                      value={xCol}
                      onChange={(e) => setXCol(e.target.value)}
                      style={{ padding: '7px 9px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)' }}
                    >
                      {numericCols.map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {statKind !== 'descriptives' && (
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                    {statKind === 'regression'
                      ? lang === 'en'
                        ? 'Dependent Variable (Y)'
                        : 'Variabel Terikat / Target (Y)'
                      : lang === 'en'
                        ? 'Numeric Outcome Metric'
                        : 'Variabel Angka yang Diuji'}
                    <select
                      value={metricCol}
                      onChange={(e) => setMetricCol(e.target.value)}
                      style={{ padding: '7px 9px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)' }}
                    >
                      {numericCols.map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {statKind === 'ttest' && activeGroupValues.length >= 2 && (
                  <>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                      {lang === 'en' ? 'Group A' : 'Kelompok A'}
                      <select
                        value={groupA}
                        onChange={(e) => setGroupA(e.target.value)}
                        style={{ padding: '7px 9px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)' }}
                      >
                        {activeGroupValues.map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                      {lang === 'en' ? 'Group B' : 'Kelompok B'}
                      <select
                        value={groupB}
                        onChange={(e) => setGroupB(e.target.value)}
                        style={{ padding: '7px 9px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)' }}
                      >
                        {activeGroupValues.map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                )}

                <button
                  type="button"
                  disabled={isRunningStat || numericCols.length === 0}
                  onClick={() => void handleRunStatTest()}
                  style={{
                    height: '35px',
                    padding: '0 16px',
                    borderRadius: '7px',
                    border: 'none',
                    backgroundColor: '#0d9488',
                    color: '#ffffff',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: isRunningStat ? 'wait' : 'pointer',
                  }}
                >
                  {isRunningStat
                    ? lang === 'en'
                      ? 'Computing...'
                      : 'Menghitung...'
                    : lang === 'en'
                      ? 'Run Statistical Test'
                      : 'Jalankan Uji Statistik'}
                </button>
              </div>

              {statError && (
                <div style={{ padding: '8px 12px', borderRadius: '6px', backgroundColor: 'var(--badge-red-bg)', color: 'var(--badge-red-text)', fontSize: '12px' }}>
                  {statError}
                </div>
              )}
            </div>

            {/* Statistical Result Output Card */}
            {statResult && (
              <div
                style={{
                  backgroundColor: 'var(--bg-card)',
                  border: '1px solid var(--border-light)',
                  borderRadius: '10px',
                  padding: '18px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '14px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span
                      style={{
                        padding: '3px 10px',
                        borderRadius: '999px',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        backgroundColor: statResult.significant
                          ? 'var(--badge-green-bg)'
                          : 'var(--badge-amber-bg)',
                        color: statResult.significant
                          ? 'var(--badge-green-text)'
                          : 'var(--badge-amber-text)',
                      }}
                    >
                      {statResult.kind === 'descriptives'
                        ? statResult.significant
                          ? lang === 'en'
                            ? 'All Variables Normal (Parametric OK)'
                            : 'Semua Variabel Normal (Parametrik OK)'
                          : lang === 'en'
                            ? 'Some Variables Non-Normal / Skewed'
                            : 'Sebagian Variabel Tidak Normal / Menceng'
                        : statResult.significant
                          ? lang === 'en'
                            ? 'Statistically Significant (p < .05)'
                            : 'Signifikan Secara Statistik (p < 0,05)'
                          : lang === 'en'
                            ? 'Not Statistically Significant (p ≥ .05)'
                            : 'Tidak Signifikan (p ≥ 0,05)'}
                    </span>
                    <code style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                      {statResult.apaText}
                    </code>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyApa()}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '6px',
                      border: '1px solid #0d9488',
                      backgroundColor: 'var(--bg-card)',
                      color: '#0d9488',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {lang === 'en' ? 'Copy APA-7 Summary' : 'Salin Narasi APA Bab 4'}
                  </button>
                </div>

                {/* Plain-language APA Interpretation */}
                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--bg-muted)',
                    borderLeft: '3px solid #0d9488',
                    fontSize: '13px',
                    lineHeight: 1.6,
                    color: 'var(--text-primary)',
                  }}
                >
                  {statResult.interpretation}
                </div>

                {/* Detailed Metrics Table */}
                {statResult.kind === 'descriptives' && (
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                      <thead>
                        <tr style={{ borderBottom: '1px solid var(--border-strong)', textAlign: 'left', color: 'var(--text-muted)' }}>
                          <th style={{ padding: '7px 8px' }}>{lang === 'en' ? 'Variable' : 'Variabel'}</th>
                          <th style={{ padding: '7px 8px' }}>N</th>
                          <th style={{ padding: '7px 8px' }}>Mean</th>
                          <th style={{ padding: '7px 8px' }}>SD</th>
                          <th style={{ padding: '7px 8px' }}>Median</th>
                          <th style={{ padding: '7px 8px' }}>Min – Max</th>
                          <th style={{ padding: '7px 8px' }}>Skew</th>
                          <th style={{ padding: '7px 8px' }}>JB p</th>
                          <th style={{ padding: '7px 8px' }}>{lang === 'en' ? 'Recommendation' : 'Rekomendasi'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {statResult.rows.map((r) => (
                          <tr key={r.column} style={{ borderBottom: '1px solid var(--border-light)' }}>
                            <td style={{ padding: '7px 8px', fontWeight: 600 }}>{r.column}</td>
                            <td style={{ padding: '7px 8px' }}>{r.n}</td>
                            <td style={{ padding: '7px 8px' }}>{r.mean.toFixed(2)}</td>
                            <td style={{ padding: '7px 8px' }}>{r.sd.toFixed(2)}</td>
                            <td style={{ padding: '7px 8px' }}>{r.median.toFixed(2)}</td>
                            <td style={{ padding: '7px 8px', whiteSpace: 'nowrap' }}>
                              {r.min.toFixed(1)} – {r.max.toFixed(1)}
                            </td>
                            <td style={{ padding: '7px 8px' }}>{r.skewness.toFixed(2)}</td>
                            <td style={{ padding: '7px 8px', whiteSpace: 'nowrap' }}>
                              {formatPValueApa(r.jbPValue)}
                            </td>
                            <td style={{ padding: '7px 8px' }}>
                              <span
                                style={{
                                  padding: '2px 7px',
                                  borderRadius: '999px',
                                  fontSize: '11px',
                                  fontWeight: 600,
                                  backgroundColor: r.isNormal ? 'var(--badge-green-bg)' : 'var(--badge-amber-bg)',
                                  color: r.isNormal ? 'var(--badge-green-text)' : 'var(--badge-amber-text)',
                                }}
                              >
                                {r.recommendation}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {statResult.kind === 'ttest' && (
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
                      <thead>
                        <tr style={{ borderBottom: '1px solid var(--border-strong)', textAlign: 'left', color: 'var(--text-muted)' }}>
                          <th style={{ padding: '7px 8px' }}>{statResult.groupCol}</th>
                          <th style={{ padding: '7px 8px' }}>n</th>
                          <th style={{ padding: '7px 8px' }}>Mean (M)</th>
                          <th style={{ padding: '7px 8px' }}>SD</th>
                          <th style={{ padding: '7px 8px' }}>Median</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[statResult.groupA, statResult.groupB].map((g) => (
                          <tr key={g.group} style={{ borderBottom: '1px solid var(--border-light)' }}>
                            <td style={{ padding: '7px 8px', fontWeight: 600 }}>{g.group}</td>
                            <td style={{ padding: '7px 8px' }}>{g.n}</td>
                            <td style={{ padding: '7px 8px' }}>{g.mean.toFixed(3)}</td>
                            <td style={{ padding: '7px 8px' }}>{g.sd.toFixed(3)}</td>
                            <td style={{ padding: '7px 8px' }}>{g.median.toFixed(3)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {statResult.kind === 'anova' && (
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
                      <thead>
                        <tr style={{ borderBottom: '1px solid var(--border-strong)', textAlign: 'left', color: 'var(--text-muted)' }}>
                          <th style={{ padding: '7px 8px' }}>{statResult.groupCol}</th>
                          <th style={{ padding: '7px 8px' }}>n</th>
                          <th style={{ padding: '7px 8px' }}>Mean (M)</th>
                          <th style={{ padding: '7px 8px' }}>SD</th>
                        </tr>
                      </thead>
                      <tbody>
                        {statResult.groups.map((g) => (
                          <tr key={g.group} style={{ borderBottom: '1px solid var(--border-light)' }}>
                            <td style={{ padding: '7px 8px', fontWeight: 600 }}>{g.group}</td>
                            <td style={{ padding: '7px 8px' }}>{g.n}</td>
                            <td style={{ padding: '7px 8px' }}>{g.mean.toFixed(3)}</td>
                            <td style={{ padding: '7px 8px' }}>{g.sd.toFixed(3)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {statResult.kind === 'regression' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
                      <div style={{ padding: '10px 12px', borderRadius: '8px', backgroundColor: 'var(--bg-muted)' }}>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Pearson r</div>
                        <div style={{ fontSize: '18px', fontWeight: 700 }}>{statResult.pearsonR.toFixed(3)}</div>
                      </div>
                      <div style={{ padding: '10px 12px', borderRadius: '8px', backgroundColor: 'var(--bg-muted)' }}>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>R² (Determinasi)</div>
                        <div style={{ fontSize: '18px', fontWeight: 700 }}>{(statResult.rSquared * 100).toFixed(1)}%</div>
                      </div>
                      <div style={{ padding: '10px 12px', borderRadius: '8px', backgroundColor: 'var(--bg-muted)' }}>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>p-value</div>
                        <div style={{ fontSize: '18px', fontWeight: 700 }}>{formatPValueApa(statResult.pValue)}</div>
                      </div>
                      <div style={{ padding: '10px 12px', borderRadius: '8px', backgroundColor: 'var(--bg-muted)' }}>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>N</div>
                        <div style={{ fontSize: '18px', fontWeight: 700 }}>{statResult.n.toLocaleString()}</div>
                      </div>
                    </div>

                    <div
                      style={{
                        padding: '12px 14px',
                        borderRadius: '8px',
                        border: '1px solid var(--border-light)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ fontSize: '12.5px' }}>
                        <strong>{lang === 'en' ? 'Model Equation:' : 'Persamaan Regresi:'}</strong>{' '}
                        <code>{statResult.equation}</code>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <input
                          type="number"
                          value={predictX}
                          onChange={(e) => setPredictX(e.target.value)}
                          placeholder={
                            lang === 'en' ? `Predict for ${statResult.xCol}...` : `Simulasi nilai ${statResult.xCol}...`
                          }
                          style={{
                            width: '170px',
                            padding: '6px 9px',
                            borderRadius: '6px',
                            border: '1px solid var(--border-strong)',
                            backgroundColor: 'var(--bg-muted)',
                            color: 'var(--text-primary)',
                            fontSize: '12px',
                          }}
                        />
                        {predictedY !== null && (
                          <span style={{ fontSize: '12.5px', fontWeight: 700, color: '#0d9488' }}>
                            → {statResult.yCol} ≈ {predictedY.toFixed(2)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          /* ===================== DATA PREP (POWER QUERY ALTERNATIVE) ===================== */
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '14px', alignItems: 'start' }}>
            {/* Left: Pipeline Builder */}
            <div
              style={{
                backgroundColor: 'var(--bg-card)',
                border: '1px solid var(--border-light)',
                borderRadius: '10px',
                padding: '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {lang === 'en' ? '1. Add Transformation Steps' : '1. Susun Langkah Pembersihan'}
                </div>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    type="button"
                    onClick={() => handleQuickAddStep('trim_whitespace')}
                    style={{ padding: '4px 9px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)', fontSize: '11.5px', cursor: 'pointer' }}
                  >
                    + {lang === 'en' ? 'Trim Spaces' : 'Rapikan Spasi'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickAddStep('deduplicate')}
                    style={{ padding: '4px 9px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)', fontSize: '11.5px', cursor: 'pointer' }}
                  >
                    + {lang === 'en' ? 'Deduplicate' : 'Hapus Duplikat'}
                  </button>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px' }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                  {lang === 'en' ? 'Operation' : 'Jenis Langkah'}
                  <select
                    value={draftKind}
                    onChange={(e) => setDraftKind(e.target.value as PrepStepKind)}
                    style={{ padding: '7px 8px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)', fontSize: '12px' }}
                  >
                    <option value="fill_null">{lang === 'en' ? 'Fill Empty Cells' : 'Isi Sel Kosong'}</option>
                    <option value="drop_nulls">{lang === 'en' ? 'Drop Empty Rows' : 'Hapus Baris Kosong'}</option>
                    <option value="filter_rows">{lang === 'en' ? 'Filter Rows' : 'Saring Baris (Filter)'}</option>
                    <option value="text_case">{lang === 'en' ? 'Text UPPER/lower' : 'Ubah Huruf Besar/Kecil'}</option>
                    <option value="split_column">{lang === 'en' ? 'Split Column' : 'Pisah Kolom Teks'}</option>
                    <option value="derive_math">{lang === 'en' ? 'Calculate New Column' : 'Hitung Kolom Baru'}</option>
                  </select>
                </label>

                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                  {lang === 'en' ? 'Target Column' : 'Kolom Target'}
                  <select
                    value={draftCol}
                    onChange={(e) => setDraftCol(e.target.value)}
                    style={{ padding: '7px 8px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)', fontSize: '12px' }}
                  >
                    {activeSchema.columns.map((c) => (
                      <option key={c.name} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>

                {draftKind === 'fill_null' && (
                  <>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                      {lang === 'en' ? 'Fill With' : 'Metode Isi'}
                      <select
                        value={draftFillStrategy}
                        onChange={(e) => setDraftFillStrategy(e.target.value as 'MEDIAN' | 'MEAN' | 'ZERO' | 'CUSTOM')}
                        style={{ padding: '7px 8px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)', fontSize: '12px' }}
                      >
                        <option value="MEDIAN">MEDIAN</option>
                        <option value="MEAN">MEAN</option>
                        <option value="ZERO">0</option>
                        <option value="CUSTOM">{lang === 'en' ? 'Custom Value' : 'Nilai Manual'}</option>
                      </select>
                    </label>
                    {draftFillStrategy === 'CUSTOM' && (
                      <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                        {lang === 'en' ? 'Value' : 'Nilai Pengganti'}
                        <input
                          value={draftCustomVal}
                          onChange={(e) => setDraftCustomVal(e.target.value)}
                          style={{ padding: '7px 8px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)', fontSize: '12px' }}
                        />
                      </label>
                    )}
                  </>
                )}

                {draftKind === 'filter_rows' && (
                  <>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                      Operator
                      <select
                        value={draftFilterOp}
                        onChange={(e) => setDraftFilterOp(e.target.value as 'equals' | 'not_equals' | 'contains' | 'gt' | 'lt')}
                        style={{ padding: '7px 8px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)', fontSize: '12px' }}
                      >
                        <option value="equals">=</option>
                        <option value="not_equals">≠</option>
                        <option value="contains">{lang === 'en' ? 'contains' : 'mengandung'}</option>
                        <option value="gt">&gt;</option>
                        <option value="lt">&lt;</option>
                      </select>
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                      {lang === 'en' ? 'Value' : 'Nilai'}
                      <input
                        value={draftFilterVal}
                        onChange={(e) => setDraftFilterVal(e.target.value)}
                        style={{ padding: '7px 8px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)', fontSize: '12px' }}
                      />
                    </label>
                  </>
                )}

                {draftKind === 'text_case' && (
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                    Mode
                    <select
                      value={draftCaseMode}
                      onChange={(e) => setDraftCaseMode(e.target.value as 'UPPER' | 'LOWER')}
                      style={{ padding: '7px 8px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)', fontSize: '12px' }}
                    >
                      <option value="UPPER">UPPERCASE</option>
                      <option value="LOWER">lowercase</option>
                    </select>
                  </label>
                )}

                {draftKind === 'split_column' && (
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                    {lang === 'en' ? 'Delimiter' : 'Karakter Pemisah'}
                    <input
                      value={draftDelimiter}
                      onChange={(e) => setDraftDelimiter(e.target.value)}
                      placeholder=" , - /"
                      style={{ padding: '7px 8px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)', fontSize: '12px' }}
                    />
                  </label>
                )}

                {draftKind === 'derive_math' && (
                  <>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                      Operator
                      <select
                        value={draftMathOp}
                        onChange={(e) => setDraftMathOp(e.target.value as '+' | '-' | '*' | '/')}
                        style={{ padding: '7px 8px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)', fontSize: '12px' }}
                      >
                        <option value="-">- (Kurang)</option>
                        <option value="+">+ (Tambah)</option>
                        <option value="*">× (Kali)</option>
                        <option value="/">÷ (Bagi)</option>
                      </select>
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                      {lang === 'en' ? 'Second Column' : 'Kolom ke-2'}
                      <select
                        value={draftSecondCol}
                        onChange={(e) => setDraftSecondCol(e.target.value)}
                        style={{ padding: '7px 8px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)', fontSize: '12px' }}
                      >
                        {numericCols.map((c) => (
                          <option key={c.name} value={c.name}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                      {lang === 'en' ? 'New Column Name' : 'Nama Kolom Baru'}
                      <input
                        value={draftNewCol}
                        onChange={(e) => setDraftNewCol(e.target.value)}
                        style={{ padding: '7px 8px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)', fontSize: '12px' }}
                      />
                    </label>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={handleAddConfiguredStep}
                style={{
                  padding: '8px 12px',
                  borderRadius: '7px',
                  border: '1px solid #2563eb',
                  backgroundColor: 'var(--bg-card)',
                  color: '#2563eb',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  alignSelf: 'flex-start',
                }}
              >
                + {lang === 'en' ? 'Add Step to Pipeline' : 'Tambah ke Urutan Pipeline'}
              </button>
            </div>

            {/* Right: Active Pipeline Steps & Execution */}
            <div
              style={{
                backgroundColor: 'var(--bg-card)',
                border: '1px solid var(--border-light)',
                borderRadius: '10px',
                padding: '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {lang === 'en' ? `2. Applied Steps (${prepSteps.length})` : `2. Resep Pipeline (${prepSteps.length} Langkah)`}
                </div>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    type="button"
                    disabled={prepSteps.length === 0}
                    onClick={handleExportRecipe}
                    style={{ padding: '4px 9px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-card)', color: 'var(--text-secondary)', fontSize: '11.5px', cursor: prepSteps.length === 0 ? 'not-allowed' : 'pointer', opacity: prepSteps.length === 0 ? 0.5 : 1 }}
                  >
                    {lang === 'en' ? 'Save Recipe' : 'Simpan Resep'}
                  </button>
                  <button
                    type="button"
                    onClick={() => recipeInputRef.current?.click()}
                    style={{ padding: '4px 9px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-card)', color: 'var(--text-secondary)', fontSize: '11.5px', cursor: 'pointer' }}
                  >
                    {lang === 'en' ? 'Load Recipe' : 'Muat Resep'}
                  </button>
                </div>
              </div>

              {prepSteps.length === 0 ? (
                <div style={{ padding: '18px 12px', borderRadius: '8px', border: '1px dashed var(--border-strong)', color: 'var(--text-muted)', fontSize: '12px', textAlign: 'center' }}>
                  {lang === 'en'
                    ? 'Add steps on the left (or load a saved .tabula-recipe.json) to build a repeatable cleaning pipeline.'
                    : 'Tambahkan langkah di sebelah kiri (atau muat file resep) untuk membuat alur pembersihan otomatis.'}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {prepSteps.map((step, idx) => (
                    <div
                      key={step.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        padding: '8px 10px',
                        borderRadius: '6px',
                        backgroundColor: 'var(--bg-muted)',
                        border: '1px solid var(--border-light)',
                        fontSize: '12px',
                      }}
                    >
                      <span>
                        <strong>#{idx + 1}</strong> {describePrepStep(step, lang)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPrepSteps((prev) => prev.filter((s) => s.id !== step.id))}
                        style={{ border: 'none', background: 'transparent', color: 'var(--badge-red-text)', fontSize: '13px', cursor: 'pointer' }}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <button
                type="button"
                disabled={isRunningPrep || prepSteps.length === 0}
                onClick={() => void handleRunPrepPipeline()}
                style={{
                  padding: '9px 14px',
                  borderRadius: '7px',
                  border: 'none',
                  backgroundColor: '#2563eb',
                  color: '#ffffff',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  cursor: isRunningPrep || prepSteps.length === 0 ? 'not-allowed' : 'pointer',
                  opacity: prepSteps.length === 0 ? 0.55 : 1,
                }}
              >
                {isRunningPrep
                  ? lang === 'en'
                    ? 'Running Pipeline...'
                    : 'Menjalankan Pipeline...'
                  : lang === 'en'
                    ? 'Run Pipeline → Create Clean Table'
                    : 'Jalankan Pipeline → Buat Tabel Bersih'}
              </button>

              {prepError && (
                <div style={{ padding: '8px 10px', borderRadius: '6px', backgroundColor: 'var(--badge-red-bg)', color: 'var(--badge-red-text)', fontSize: '12px' }}>
                  {prepError}
                </div>
              )}

              {prepReport && (
                <div
                  style={{
                    padding: '12px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--badge-green-bg)',
                    border: '1px solid var(--badge-green-border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                    fontSize: '12px',
                  }}
                >
                  <div style={{ fontWeight: 700, color: 'var(--badge-green-text)' }}>
                    {lang === 'en' ? 'Clean Table Ready:' : 'Tabel Bersih Siap:'}{' '}
                    <code>{prepReport.outputTableName}</code>
                  </div>
                  <div style={{ color: 'var(--text-secondary)' }}>
                    {lang === 'en' ? 'Rows:' : 'Baris:'} {prepReport.rowsBefore.toLocaleString()} →{' '}
                    <strong>{prepReport.rowsAfter.toLocaleString()}</strong> ·{' '}
                    {lang === 'en' ? 'Columns:' : 'Kolom:'} {prepReport.colsBefore} →{' '}
                    <strong>{prepReport.colsAfter}</strong>
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => void downloadTableCsv(prepReport.outputTableName)}
                      style={{ padding: '5px 10px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '11.5px', fontWeight: 600, cursor: 'pointer' }}
                    >
                      {lang === 'en' ? 'Download Clean CSV' : 'Unduh CSV Bersih'}
                    </button>
                    <button
                      type="button"
                      onClick={() => window.dispatchEvent(new CustomEvent('tabula-open-bi'))}
                      style={{ padding: '5px 10px', borderRadius: '6px', border: 'none', backgroundColor: '#2563eb', color: '#ffffff', fontSize: '11.5px', fontWeight: 600, cursor: 'pointer' }}
                    >
                      {lang === 'en' ? 'Open in BI Dashboard' : 'Buka di Dashboard BI'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default DataStudio;
