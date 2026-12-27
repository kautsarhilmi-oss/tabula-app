import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildSchemaBasedSuggestions } from '../../core/agent/systemPrompt';
import { fetchTablePreviewPage } from '../../core/duckdb/previewTable';
import {
  computeLocalCorrelationAndAnomalies,
  findJoinCandidates,
  type AdvancedAnalyticsResult,
  type SqlJoinType,
} from '../../core/duckdb/advancedAnalytics';
import {
  runLocalLinearForecast,
  runLocalPivotTable,
  runQuickGroupChart,
  type LocalForecastResult,
  type LocalPivotTableResult,
  type QuickChartResult,
} from '../../core/duckdb/quickChartAndForecast';
import { downloadExcelWorkbook } from '../../core/parsing/extractMermaidBlocks';
import { compareTablesByKey, runSQL } from '../../core/duckdb/runSQL';
import type { RowObject, RunSqlArgs } from '../../core/types';
import { useLanguage } from '../LanguageProvider';
import { useSession } from '../SessionProvider';
import { ChatInput } from './ChatInput';
import { MessageBubble } from './MessageBubble';
import { parseSuggestionBadge } from './MessageRenderer';
import { rememberUploadedFileHandle } from '../../core/duckdb/initDuckDB';

const PREVIEW_PAGE_SIZE = 50;

export function ChatPanel(): React.ReactElement {
  const { lang, t } = useLanguage();
  const {
    dbSession,
    messages,
    traces,
    sendMessage,
    abortGeneration,
    isStreaming,
    isDbReady,
    isUploading,
    tables,
    tableSchemas,
    uploadFile,
    appendUploadFile,
    importPublicCsv,
    isCleaningTable,
    canUndoClean,
    lastCleanResult,
    autoCleanActiveTable,
    undoAutoCleanTable,
    joinTablesInDb,
    downloadTableCsv,
    downloadTableParquet,
    downloadTableWithChartsExcel,
    sessionNotes,
    setSessionNotes,
    savedSessionLabel,
    restoreSession,
    purgeSavedSession,
  } = useSession();

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const emptyFileInputRef = useRef<HTMLInputElement | null>(null);
  const isNearBottomRef = useRef<boolean>(true);
  const prevMessageCountRef = useRef<number>(0);
  const [showScrollToBottom, setShowScrollToBottom] = useState<boolean>(false);
  const [isDraggingPage, setIsDraggingPage] = useState<boolean>(false);
  const [showSchemaExplorer, setShowSchemaExplorer] = useState<boolean>(false);
  const [showDataPreview, setShowDataPreview] = useState<boolean>(false);
  const [showSqlConsole, setShowSqlConsole] = useState<boolean>(false);
  const [showAdvancedAnalytics, setShowAdvancedAnalytics] = useState<boolean>(false);
  const [showAutoCharts, setShowAutoCharts] = useState<boolean>(true);
  const [advancedData, setAdvancedData] = useState<AdvancedAnalyticsResult | null>(null);
  const [columnSearch, setColumnSearch] = useState<string>('');

  // Guided Multi-Table JOIN Builder state
  const [joinLeftTable, setJoinLeftTable] = useState<string>('');
  const [joinRightTable, setJoinRightTable] = useState<string>('');
  const [joinLeftCol, setJoinLeftCol] = useState<string>('');
  const [joinRightCol, setJoinRightCol] = useState<string>('');
  const [joinType, setJoinType] = useState<SqlJoinType>('INNER');

  // Direct SQL Console state (for DBA / Data Engineer)
  const [sqlInput, setSqlInput] = useState<string>('');
  const [sqlOutputRows, setSqlOutputRows] = useState<RowObject[]>([]);
  const [sqlOutputCols, setSqlOutputCols] = useState<string[]>([]);
  const [sqlExecMs, setSqlExecMs] = useState<number | null>(null);
  const [sqlErrorMsg, setSqlErrorMsg] = useState<string | null>(null);
  const [isRunningSql, setIsRunningSql] = useState<boolean>(false);
  const [manualSqlHistory, setManualSqlHistory] = useState<string[]>([]);

  // Quick Chart Builder, Pivot Table & Local Forecasting state (Zero-LLM)
  const [quickToolTab, setQuickToolTab] = useState<'chart' | 'pivot' | 'forecast'>('chart');
  const [quickGroupCol, setQuickGroupCol] = useState<string>('');
  const [quickMetricCol, setQuickMetricCol] = useState<string>('');
  const [quickAgg, setQuickAgg] = useState<'AVG' | 'SUM'>('AVG');
  const [quickChartData, setQuickChartData] = useState<QuickChartResult | null>(null);
  const [pivotRowCol, setPivotRowCol] = useState<string>('');
  const [pivotColCol, setPivotColCol] = useState<string>('');
  const [pivotMetricCol, setPivotMetricCol] = useState<string>('');
  const [pivotAgg, setPivotAgg] = useState<'SUM' | 'AVG' | 'COUNT'>('SUM');
  const [pivotData, setPivotData] = useState<LocalPivotTableResult | null>(null);
  const [forecastDateCol, setForecastDateCol] = useState<string>('');
  const [forecastMetricCol, setForecastMetricCol] = useState<string>('');
  const [forecastData, setForecastData] = useState<LocalForecastResult | null>(null);

  // Excel-like live data preview state
  const [previewRows, setPreviewRows] = useState<RowObject[]>([]);
  const [previewTotalMatched, setPreviewTotalMatched] = useState<number>(0);
  const [previewPage, setPreviewPage] = useState<number>(0);
  const [previewSearch, setPreviewSearch] = useState<string>('');
  const [previewSortCol, setPreviewSortCol] = useState<string | null>(null);
  const [previewSortDir, setPreviewSortDir] = useState<'asc' | 'desc'>('asc');
  const [isPreviewLoading, setIsPreviewLoading] = useState<boolean>(false);
  const [compareTables, setCompareTables] = useState<[string, string]>(['', '']);
  const [compareKey, setCompareKey] = useState<string>('');
  const [compareRows, setCompareRows] = useState<RowObject[]>([]);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogRows, setCatalogRows] = useState<Array<{ name: string; category: string; url: string; description: string }>>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [showWorkspaceTools, setShowWorkspaceTools] = useState(false);

  useEffect(() => {
    const onOpenSql = (): void => {
      setShowSqlConsole(true);
      scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    };
    window.addEventListener('tabula-open-sql', onOpenSql);
    return () => window.removeEventListener('tabula-open-sql', onOpenSql);
  }, []);
  const [restoreNotice, setRestoreNotice] = useState('');

  const schemaSuggestions = useMemo<string[]>(
    () => buildSchemaBasedSuggestions(tableSchemas),
    [tableSchemas]
  );

  const primarySchema = tableSchemas[0];

  useEffect(() => {
    if (!tables.length) return;
    setCompareTables((previous) => [previous[0] && tables.some((table) => table.tableName === previous[0]) ? previous[0] : tables[0]!.tableName,
      previous[1] && tables.some((table) => table.tableName === previous[1]) ? previous[1] : tables[1]?.tableName ?? tables[0]!.tableName]);
  }, [tables]);

  const runTableComparison = useCallback(async (): Promise<void> => {
    if (!dbSession || !compareTables[0] || !compareTables[1] || !compareKey) return;
    setCompareError(null);
    try {
      const result = await compareTablesByKey({ session: dbSession, leftTable: compareTables[0], rightTable: compareTables[1], keyColumn: compareKey });
      setCompareRows(result.rows);
    } catch (error) { setCompareRows([]); setCompareError(error instanceof Error ? error.message : String(error)); }
  }, [dbSession, compareTables, compareKey]);

  const restoreLocalWorkspace = useCallback(async (): Promise<void> => {
    const restored = await restoreSession();
    setRestoreNotice(restored ? 'Riwayat, catatan, dan berkas tersimpan di IndexedDB berhasil dipulihkan ke sesi lokal.' : 'Belum ada riwayat sesi tersimpan pada perangkat ini.');
  }, [restoreSession]);

  const pickRecoverableFile = useCallback(async (): Promise<void> => {
    const picker = (window as Window & { showOpenFilePicker?: (options?: unknown) => Promise<FileSystemFileHandle[]> }).showOpenFilePicker;
    if (!picker) { setRestoreNotice('Pemulihan via File System Access memerlukan Chrome/Edge, namun berkas unggahan biasa sudah otomatis disimpan di IndexedDB.'); return; }
    try {
      const [handle] = await picker({ multiple: false });
      if (!handle) return;
      const file = await handle.getFile();
      rememberUploadedFileHandle(handle);
      await uploadFile(file, tables.length > 0);
      setRestoreNotice(`Berkas ${file.name} dimuat dan disiapkan untuk pemulihan sesi selama izinnya tetap aktif.`);
    } catch (error) { setRestoreNotice(error instanceof Error ? error.message : String(error)); }
  }, [uploadFile, tables.length]);

  const joinCandidates = useMemo(
    () => findJoinCandidates(tableSchemas),
    [tableSchemas]
  );

  useEffect(() => {
    if (tableSchemas.length < 2) return;
    const firstCandidate = joinCandidates[0];
    const defaultLeft = firstCandidate?.leftTable ?? tableSchemas[0]!.tableName;
    const defaultRight = firstCandidate?.rightTable ?? tableSchemas[1]!.tableName;
    setJoinLeftTable((prev) =>
      prev && tableSchemas.some((s) => s.tableName === prev) ? prev : defaultLeft
    );
    setJoinRightTable((prev) =>
      prev && tableSchemas.some((s) => s.tableName === prev) && prev !== defaultLeft
        ? prev
        : defaultRight
    );
  }, [joinCandidates, tableSchemas]);

  useEffect(() => {
    const leftSchema = tableSchemas.find((s) => s.tableName === joinLeftTable);
    const rightSchema = tableSchemas.find((s) => s.tableName === joinRightTable);
    if (!leftSchema || !rightSchema) return;
    const matched = joinCandidates.find(
      (c) =>
        (c.leftTable === leftSchema.tableName && c.rightTable === rightSchema.tableName) ||
        (c.leftTable === rightSchema.tableName && c.rightTable === leftSchema.tableName)
    );
    setJoinLeftCol((prev) =>
      prev && leftSchema.columns.some((c) => c.name === prev)
        ? prev
        : matched?.leftTable === leftSchema.tableName
          ? matched.joinCol
          : (matched?.rightJoinCol ?? leftSchema.columns[0]?.name ?? '')
    );
    setJoinRightCol((prev) =>
      prev && rightSchema.columns.some((c) => c.name === prev)
        ? prev
        : matched?.rightTable === rightSchema.tableName
          ? (matched.rightJoinCol ?? matched.joinCol)
          : (matched?.joinCol ?? rightSchema.columns[0]?.name ?? '')
    );
  }, [joinCandidates, joinLeftTable, joinRightTable, tableSchemas]);

  const sqlQueryHistory = useMemo(() => {
    const seen = new Set<string>();
    const items: Array<{ sql: string; source: 'Agent' | 'Manual'; durationMs?: number }> = [];
    for (const sql of manualSqlHistory) {
      const trimmed = sql.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        items.push({ sql: trimmed, source: 'Manual' });
      }
    }
    for (let i = traces.length - 1; i >= 0; i -= 1) {
      const tr = traces[i]!;
      if (tr.toolName === 'run_sql') {
        const sql = ((tr.args as RunSqlArgs)?.sql ?? '').trim();
        if (sql && !seen.has(sql)) {
          seen.add(sql);
          items.push({ sql, source: 'Agent', durationMs: tr.durationMs });
        }
      }
    }
    return items.slice(0, 12);
  }, [manualSqlHistory, traces]);

  const publicCatalog = useMemo(
    () =>
      [
        {
          name: 'Ekonomi & Demografi Global (Gapminder)',
          category: 'Global · Ekonomi & Sosial',
          url: 'https://raw.githubusercontent.com/plotly/datasets/master/gapminderDataFiveYear.csv',
          description: 'PDB per kapita, angka harapan hidup, dan populasi lintas negara & tahun (1.704 baris CSV langsung).',
        },
        {
          name: 'Our World in Data: Indikator Energi Global',
          category: 'Global · Energi',
          url: 'https://raw.githubusercontent.com/owid/energy-data/master/owid-energy-codebook.csv',
          description: 'Kamus & referensi indikator energi global resmi (berkas CSV langsung mendukung CORS).',
        },
        {
          name: 'Our World in Data: Emisi CO₂ & Iklim',
          category: 'Global · Lingkungan',
          url: 'https://raw.githubusercontent.com/owid/co2-data/master/owid-co2-codebook.csv',
          description: 'Kamus & metadata indikator emisi CO₂ global per sektor dan sumber (berkas CSV langsung).',
        },
      ].filter((item) =>
        `${item.name} ${item.category} ${item.description}`
          .toLowerCase()
          .includes(catalogQuery.toLowerCase())
      ),
    [catalogQuery]
  );

  const loadPublicCatalog = useCallback(async (): Promise<void> => {
    setCatalogLoading(true);
    try {
      const found: typeof catalogRows = [];
      for (const item of publicCatalog.slice(0, 3)) {
        const response = await fetch(item.url, { method: 'HEAD', mode: 'cors' });
        found.push({ ...item, description: `${item.description} · ${response.ok ? 'tautan aktif' : `HTTP ${response.status}`}` });
      }
      setCatalogRows(found);
    } catch {
      setCatalogRows(publicCatalog.map((item) => ({ ...item, description: `${item.description} · pratinjau koneksi tidak tersedia` })));
    } finally { setCatalogLoading(false); }
  }, [publicCatalog]);

  useEffect(() => {
    if (!showAdvancedAnalytics || !dbSession || !primarySchema) {
      return;
    }
    let cancelled = false;
    computeLocalCorrelationAndAnomalies(dbSession, primarySchema)
      .then((res) => {
        if (!cancelled) setAdvancedData(res);
      })
      .catch(() => {
        if (!cancelled) setAdvancedData(null);
      });
    return () => {
      cancelled = true;
    };
  }, [showAdvancedAnalytics, dbSession, primarySchema]);

  const { quickCategoryCols, quickNumericCols, quickDateCols } = useMemo(() => {
    if (!primarySchema) {
      return { quickCategoryCols: [], quickNumericCols: [], quickDateCols: [] };
    }
    const catCols = primarySchema.columns.filter(
      (c) => c.topCategories && c.topCategories.length >= 2
    );
    const numCols = primarySchema.columns.filter(
      (c) =>
        c.mean !== null &&
        c.name.toLowerCase() !== 'id' &&
        !c.name.toLowerCase().endsWith('_id')
    );
    const dateCols = primarySchema.columns.filter(
      (c) =>
        /DATE|TIME|TIMESTAMP/i.test(c.type) ||
        /tanggal|date|bulan|month|tahun|year|waktu|periode/i.test(c.name)
    );
    return { quickCategoryCols: catCols, quickNumericCols: numCols, quickDateCols: dateCols };
  }, [primarySchema]);

  useEffect(() => {
    if (!primarySchema) return;
    if (quickCategoryCols.length > 0 && !quickCategoryCols.some((c) => c.name === quickGroupCol)) {
      setQuickGroupCol(quickCategoryCols[0]!.name);
    }
    if (quickNumericCols.length > 0 && !quickNumericCols.some((c) => c.name === quickMetricCol)) {
      setQuickMetricCol(quickNumericCols[0]!.name);
    }
    if (quickDateCols.length > 0 && !quickDateCols.some((c) => c.name === forecastDateCol)) {
      setForecastDateCol(quickDateCols[0]!.name);
    }
    if (quickNumericCols.length > 0 && !quickNumericCols.some((c) => c.name === forecastMetricCol)) {
      setForecastMetricCol(quickNumericCols[0]!.name);
    }
    if (quickCategoryCols.length > 0 && !quickCategoryCols.some((c) => c.name === pivotRowCol)) {
      setPivotRowCol(quickCategoryCols[0]!.name);
    }
    if (quickCategoryCols.length >= 2 && !quickCategoryCols.some((c) => c.name === pivotColCol)) {
      setPivotColCol(quickCategoryCols[1]!.name);
    } else if (quickCategoryCols.length === 1 && !pivotColCol) {
      setPivotColCol(quickCategoryCols[0]!.name);
    }
    if (quickNumericCols.length > 0 && !quickNumericCols.some((c) => c.name === pivotMetricCol)) {
      setPivotMetricCol(quickNumericCols[0]!.name);
    }
  }, [
    primarySchema,
    quickCategoryCols,
    quickNumericCols,
    quickDateCols,
    quickGroupCol,
    quickMetricCol,
    forecastDateCol,
    forecastMetricCol,
    pivotRowCol,
    pivotColCol,
    pivotMetricCol,
  ]);

  useEffect(() => {
    if (
      !showAutoCharts ||
      quickToolTab !== 'pivot' ||
      !dbSession ||
      !primarySchema ||
      !pivotRowCol ||
      !pivotColCol ||
      !pivotMetricCol
    ) {
      return;
    }
    let cancelled = false;
    runLocalPivotTable(
      dbSession,
      primarySchema.tableName,
      pivotRowCol,
      pivotColCol,
      pivotMetricCol,
      pivotAgg
    )
      .then((res) => {
        if (!cancelled) setPivotData(res);
      })
      .catch(() => {
        if (!cancelled) setPivotData(null);
      });
    return () => {
      cancelled = true;
    };
  }, [
    showAutoCharts,
    quickToolTab,
    dbSession,
    primarySchema,
    pivotRowCol,
    pivotColCol,
    pivotMetricCol,
    pivotAgg,
  ]);

  useEffect(() => {
    if (!showAutoCharts || !dbSession || !primarySchema || !quickGroupCol || !quickMetricCol) {
      return;
    }
    let cancelled = false;
    runQuickGroupChart(dbSession, primarySchema.tableName, quickGroupCol, quickMetricCol, quickAgg)
      .then((res) => {
        if (!cancelled) setQuickChartData(res);
      })
      .catch(() => {
        if (!cancelled) setQuickChartData(null);
      });
    return () => {
      cancelled = true;
    };
  }, [showAutoCharts, dbSession, primarySchema, quickGroupCol, quickMetricCol, quickAgg]);

  useEffect(() => {
    if (!showAutoCharts || !dbSession || !primarySchema || !forecastDateCol || !forecastMetricCol) {
      setForecastData(null);
      return;
    }
    let cancelled = false;
    runLocalLinearForecast(dbSession, primarySchema.tableName, forecastDateCol, forecastMetricCol, 3)
      .then((res) => {
        if (!cancelled) setForecastData(res);
      })
      .catch(() => {
        if (!cancelled) setForecastData(null);
      });
    return () => {
      cancelled = true;
    };
  }, [showAutoCharts, dbSession, primarySchema, forecastDateCol, forecastMetricCol]);

  const autoChartsData = useMemo(() => {
    if (!primarySchema || primarySchema.columns.length === 0) {
      return null;
    }

    const categoricalCharts = primarySchema.columns
      .filter((c) => c.topCategories && c.topCategories.length >= 2)
      .slice(0, 2)
      .map((c) => ({
        title: `Sebaran ${c.name}`,
        subtitle: `${c.distinctCount.toLocaleString()} kategori unik`,
        items: (c.topCategories ?? []).slice(0, 5).map((cat) => ({
          label: String(cat.value),
          count: cat.count,
          pct: cat.percentage,
        })),
      }));

    const numericCols = primarySchema.columns
      .filter(
        (c) =>
          c.mean !== null &&
          c.median !== null &&
          c.name.toLowerCase() !== 'id' &&
          !c.name.toLowerCase().endsWith('_id')
      )
      .slice(0, 4);

    return {
      categoricalCharts,
      numericCols,
    };
  }, [primarySchema]);

  const intelligenceBrief = useMemo(() => {
    if (!primarySchema || primarySchema.columns.length === 0) {
      return null;
    }

    const totalRows = primarySchema.rowCount;
    const totalCols = primarySchema.columns.length;
    const nullCols = primarySchema.columns.filter((c) => c.nullCount > 0);
    const completeColsCount = totalCols - nullCols.length;
    const totalCells = Math.max(1, totalRows * totalCols);
    const totalNullCells = nullCols.reduce((acc, c) => acc + c.nullCount, 0);
    const completenessPct = Number(
      (((totalCells - totalNullCells) / totalCells) * 100).toFixed(2)
    );

    const skewedCols = primarySchema.columns.filter((c) => {
      if (
        c.mean === null ||
        c.median === null ||
        c.stdDev === null ||
        c.stdDev <= 0 ||
        c.name.toLowerCase() === 'id' ||
        c.name.toLowerCase().endsWith('_id')
      ) {
        return false;
      }
      const skewRatio = Math.abs(c.mean - c.median) / c.stdDev;
      return skewRatio >= 0.32;
    });

    const targetCol =
      primarySchema.columns.find((c) =>
        /satisfaction|target|churn|outcome|label|status|survived|default/i.test(
          c.name
        )
      ) ??
      primarySchema.columns.find(
        (c) =>
          c.topCategories &&
          c.topCategories.length >= 2 &&
          c.topCategories.length <= 5
      );

    return {
      tableName: primarySchema.tableName,
      totalRows,
      totalCols,
      duplicateRowCount: primarySchema.duplicateRowCount ?? 0,
      totalNullCells,
      completeColsCount,
      completenessPct,
      nullCols,
      skewedCols,
      targetCol,
    };
  }, [primarySchema]);

  const filteredColumns = useMemo(() => {
    if (!primarySchema) return [];
    const q = columnSearch.trim().toLowerCase();
    if (!q) return primarySchema.columns;
    return primarySchema.columns.filter(
      (c) =>
        c.name.toLowerCase().includes(q) || c.type.toLowerCase().includes(q)
    );
  }, [columnSearch, primarySchema]);

  // Reset pagination when table or search changes
  useEffect(() => {
    setPreviewPage(0);
  }, [primarySchema?.tableName, previewSearch, previewSortCol, previewSortDir]);

  // Fetch paginated rows from DuckDB whenever Lihat Isi Tabel is open
  useEffect(() => {
    if (!showDataPreview || !dbSession || !primarySchema) {
      return;
    }

    let cancelled = false;
    setIsPreviewLoading(true);

    fetchTablePreviewPage({
      session: dbSession,
      tableName: primarySchema.tableName,
      columns: primarySchema.columns,
      limit: PREVIEW_PAGE_SIZE,
      offset: previewPage * PREVIEW_PAGE_SIZE,
      searchQuery: previewSearch,
      sortColumn: previewSortCol,
      sortDirection: previewSortDir,
    })
      .then((res) => {
        if (!cancelled) {
          setPreviewRows(res.rows);
          setPreviewTotalMatched(res.totalMatched);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPreviewRows(primarySchema.sampleRows);
          setPreviewTotalMatched(primarySchema.rowCount);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsPreviewLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    dbSession,
    primarySchema,
    primarySchema?.rowCount,
    previewPage,
    previewSearch,
    previewSortCol,
    previewSortDir,
    showDataPreview,
  ]);

  const handleTogglePreviewSort = useCallback(
    (colName: string): void => {
      if (previewSortCol === colName) {
        setPreviewSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
      } else {
        setPreviewSortCol(colName);
        setPreviewSortDir('asc');
      }
    },
    [previewSortCol]
  );

  const handleScroll = useCallback((): void => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom <= 100;
    isNearBottomRef.current = nearBottom;
    setShowScrollToBottom(!nearBottom && messages.length > 0);
  }, [messages.length]);

  const scrollToBottom = useCallback((): void => {
    const el = scrollContainerRef.current;
    if (!el) return;
    isNearBottomRef.current = true;
    setShowScrollToBottom(false);
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const isNewTurn = messages.length > prevMessageCountRef.current;
    prevMessageCountRef.current = messages.length;

    if (isNewTurn) {
      if (isNearBottomRef.current) {
        el.scrollTop = el.scrollHeight;
      }
      return;
    }

    if (isNearBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  const handleDrop = useCallback(
    async (e: React.DragEvent<HTMLDivElement>): Promise<void> => {
      e.preventDefault();
      e.stopPropagation();
      setIsDraggingPage(false);
      if (!isDbReady) {
        return;
      }
      const files = e.dataTransfer.files;
      if (!files || files.length === 0) {
        return;
      }
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        if (file) {
          await (i === 0 ? uploadFile(file) : appendUploadFile(file));
        }
      }
    },
    [appendUploadFile, isDbReady, uploadFile]
  );

  const canChat = isDbReady && !isUploading;

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingPage(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) {
          setIsDraggingPage(false);
        }
      }}
      onDrop={(e) => {
        void handleDrop(e);
      }}
      style={{
        flex: 1,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        position: 'relative',
        overflow: 'hidden',
        backgroundColor: 'var(--bg-app)',
      }}
    >
      {isDraggingPage && (
        <div
          style={{
            position: 'absolute',
            inset: '16px',
            borderRadius: '10px',
            border: '2px dashed #2563eb',
            backgroundColor: 'rgba(255, 255, 255, 0.92)',
            zIndex: 30,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          <div style={{ fontSize: '15px', fontWeight: 600, color: 'var(--badge-blue-text)' }}>
            Lepaskan berkas CSV atau Excel di sini untuk mulai menganalisis
          </div>
        </div>
      )}

      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          padding: '24px 20px 32px 20px',
        }}
      >
        <div style={{ maxWidth: '840px', margin: '0 auto' }}>
          {tables.length > 0 && (
            <section
              style={{
                marginBottom: 16,
                padding: '12px 16px',
                borderRadius: 10,
                border: '1px solid var(--border-light)',
                backgroundColor: 'var(--bg-card)',
              }}
            >
              <button
                type="button"
                onClick={() => {
                  const next = !showWorkspaceTools;
                  setShowWorkspaceTools(next);
                  if (next && catalogRows.length === 0) void loadPublicCatalog();
                }}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  border: 0,
                  padding: 0,
                  background: 'transparent',
                  color: 'var(--text-primary)',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <span>Alat Perbandingan Tabel, Katalog Data Publik & Catatan Sesi</span>
                <span style={{ fontSize: '11.5px', color: 'var(--text-secondary)', fontWeight: 500 }}>
                  {showWorkspaceTools ? 'Tutup ▲' : 'Buka Alat ▼'}
                </span>
              </button>
              {showWorkspaceTools && (
                <div
                  style={{
                    display: 'grid',
                    gap: 14,
                    marginTop: 12,
                    paddingTop: 12,
                    borderTop: '1px solid var(--border-light)',
                  }}
                >
                  <div>
                    <strong style={{ fontSize: 12, color: 'var(--text-primary)' }}>
                      Bandingkan Dua Tabel Berdasarkan Kolom Kunci Unik
                    </strong>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 7 }}>
                      {[0, 1].map((slot) => (
                        <select
                          key={slot}
                          aria-label={`Tabel pembanding ${slot + 1}`}
                          value={compareTables[slot] ?? ''}
                          onChange={(event) =>
                            setCompareTables((previous) =>
                              slot === 0
                                ? [event.target.value, previous[1]]
                                : [previous[0], event.target.value]
                            )
                          }
                          style={{
                            padding: '5px 8px',
                            maxWidth: 195,
                            borderRadius: 6,
                            border: '1px solid var(--border-strong)',
                            backgroundColor: 'var(--bg-card)',
                            color: 'var(--text-primary)',
                            fontSize: '12px',
                          }}
                        >
                          {tables.map((table) => (
                            <option key={table.tableName} value={table.tableName}>
                              {table.tableName}
                            </option>
                          ))}
                        </select>
                      ))}
                      <input
                        aria-label="Nama kolom kunci pembanding"
                        value={compareKey}
                        onChange={(event) => setCompareKey(event.target.value)}
                        placeholder={
                          joinCandidates[0]?.joinCol
                            ? `Kolom kunci (mis. ${joinCandidates[0].joinCol})`
                            : 'Nama kolom kunci unik...'
                        }
                        style={{
                          padding: '5px 9px',
                          borderRadius: 6,
                          border: '1px solid var(--border-strong)',
                          backgroundColor: 'var(--bg-card)',
                          color: 'var(--text-primary)',
                          fontSize: '12px',
                          outline: 'none',
                        }}
                      />
                      <button
                        type="button"
                        disabled={!compareKey || !dbSession}
                        onClick={() => void runTableComparison()}
                        style={{
                          padding: '5px 12px',
                          color: '#ffffff',
                          backgroundColor: '#2563eb',
                          border: '1px solid #2563eb',
                          borderRadius: 6,
                          fontSize: '12px',
                          fontWeight: 600,
                          cursor: !compareKey || !dbSession ? 'not-allowed' : 'pointer',
                          opacity: !compareKey || !dbSession ? 0.65 : 1,
                        }}
                      >
                        Bandingkan
                      </button>
                    </div>
                    {compareError && (
                      <div
                        role="alert"
                        style={{ color: 'var(--badge-red-text)', fontSize: 12, marginTop: 6 }}
                      >
                        {compareError}
                      </div>
                    )}
                    {compareRows.length > 0 && (
                      <div style={{ overflowX: 'auto', marginTop: 8, fontSize: 11.5 }}>
                        <div style={{ marginBottom: 6, color: 'var(--text-secondary)' }}>
                          {Object.entries(
                            compareRows.reduce<Record<string, number>>((counts, row) => {
                              const status = String(row._comparison_status ?? 'unknown');
                              counts[status] = (counts[status] ?? 0) + 1;
                              return counts;
                            }, {})
                          ).map(([status, count]) => (
                            <span
                              key={status}
                              style={{
                                marginRight: 8,
                                padding: '2px 7px',
                                borderRadius: 4,
                                backgroundColor: 'var(--bg-muted)',
                                border: '1px solid var(--border-light)',
                                fontWeight: 600,
                              }}
                            >
                              {status}: {count}
                            </span>
                          ))}
                        </div>
                        <div
                          style={{
                            maxHeight: 210,
                            overflow: 'auto',
                            borderRadius: 6,
                            border: '1px solid var(--border-light)',
                          }}
                        >
                          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                            <thead>
                              <tr style={{ backgroundColor: 'var(--bg-muted)' }}>
                                {Object.keys(compareRows[0]!).map((key) => (
                                  <th
                                    key={key}
                                    style={{
                                      padding: '6px 8px',
                                      textAlign: 'left',
                                      color: 'var(--text-secondary)',
                                      borderBottom: '1px solid var(--border-light)',
                                      whiteSpace: 'nowrap',
                                    }}
                                  >
                                    {key}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {compareRows.map((row, index) => (
                                <tr
                                  key={index}
                                  style={{ borderTop: '1px solid var(--border-subtle)' }}
                                >
                                  {Object.values(row).map((value, cell) => (
                                    <td
                                      key={cell}
                                      style={{
                                        padding: '5px 8px',
                                        color: 'var(--text-body)',
                                        whiteSpace: 'nowrap',
                                      }}
                                    >
                                      {String(value ?? '')}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        <small style={{ display: 'block', marginTop: 4, color: 'var(--text-muted)' }}>
                          Perbandingan menampilkan maks. 200 baris pertama; pastikan kolom kunci unik untuk perbandingan satu-banding-satu.
                        </small>
                      </div>
                    )}
                  </div>

                  <div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: 8,
                        marginBottom: 6,
                      }}
                    >
                      <strong style={{ fontSize: 12, color: 'var(--text-primary)' }}>
                        Katalog Dataset Publik Pilihan
                      </strong>
                      <input
                        aria-label="Cari katalog dataset"
                        value={catalogQuery}
                        onChange={(event) => setCatalogQuery(event.target.value)}
                        placeholder="Cari ekonomi, energi, lingkungan..."
                        style={{
                          padding: '4px 9px',
                          borderRadius: 6,
                          border: '1px solid var(--border-strong)',
                          backgroundColor: 'var(--bg-card)',
                          color: 'var(--text-primary)',
                          fontSize: '11.5px',
                          outline: 'none',
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => void loadPublicCatalog()}
                        disabled={catalogLoading}
                        style={{
                          padding: '4px 10px',
                          borderRadius: 6,
                          border: '1px solid var(--border-strong)',
                          backgroundColor: 'var(--bg-card)',
                          color: 'var(--text-secondary)',
                          fontSize: '11.5px',
                          cursor: catalogLoading ? 'not-allowed' : 'pointer',
                        }}
                      >
                        {catalogLoading ? 'Memeriksa sumber…' : 'Periksa Tautan'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const sourceUrl = window.prompt(
                            'Tempel tautan HTTPS langsung ke berkas CSV/TSV publik:'
                          );
                          if (sourceUrl?.trim()) void importPublicCsv(sourceUrl);
                        }}
                        style={{
                          padding: '4px 10px',
                          borderRadius: 6,
                          border: '1px solid var(--border-strong)',
                          backgroundColor: 'var(--bg-card)',
                          color: 'var(--text-primary)',
                          fontSize: '11.5px',
                          fontWeight: 500,
                          cursor: 'pointer',
                        }}
                      >
                        Impor URL CSV...
                      </button>
                    </div>
                    <div style={{ display: 'grid', gap: 6, marginTop: 4 }}>
                      {publicCatalog.map((item) => (
                        <div
                          key={item.url}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            flexWrap: 'wrap',
                            gap: 8,
                            fontSize: 11.5,
                            padding: '8px 10px',
                            backgroundColor: 'var(--bg-muted)',
                            border: '1px solid var(--border-light)',
                            borderRadius: 6,
                          }}
                        >
                          <span style={{ color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                            <strong style={{ color: 'var(--text-primary)' }}>{item.name}</strong> ·{' '}
                            {item.category}
                            <br />
                            {catalogRows.find((row) => row.url === item.url)?.description ??
                              item.description}
                          </span>
                          <button
                            type="button"
                            onClick={() => void importPublicCsv(item.url)}
                            style={{
                              padding: '5px 10px',
                              borderRadius: 6,
                              border: '1px solid var(--border-strong)',
                              backgroundColor: 'var(--bg-card)',
                              color: 'var(--text-primary)',
                              fontSize: '11.5px',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            Impor ke Sesi
                          </button>
                        </div>
                      ))}
                    </div>
                    <small style={{ display: 'block', marginTop: 4, color: 'var(--text-muted)' }}>
                      Seluruh sumber memakai tautan HTTPS CSV langsung dengan pencatatan URL, waktu pengambilan, dan SHA-256 pada lembar audit Excel.
                    </small>
                  </div>

                  <div>
                    <label
                      style={{
                        display: 'block',
                        fontSize: 12,
                        fontWeight: 600,
                        color: 'var(--text-primary)',
                      }}
                      htmlFor="tabula-session-notes"
                    >
                      Catatan Sesi Lokal & Pemulihan
                    </label>
                    <textarea
                      id="tabula-session-notes"
                      value={sessionNotes}
                      onChange={(event) => setSessionNotes(event.target.value)}
                      rows={2}
                      placeholder="Catat keputusan, asumsi, atau temuan penting sesi ini…"
                      style={{
                        boxSizing: 'border-box',
                        width: '100%',
                        marginTop: 6,
                        padding: '8px 10px',
                        borderRadius: 6,
                        border: '1px solid var(--border-strong)',
                        backgroundColor: 'var(--bg-card)',
                        color: 'var(--text-primary)',
                        fontSize: '12px',
                        outline: 'none',
                      }}
                    />
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                      <button
                        type="button"
                        onClick={() => void restoreLocalWorkspace()}
                        style={{
                          padding: '5px 10px',
                          borderRadius: 6,
                          border: '1px solid var(--border-strong)',
                          backgroundColor: 'var(--bg-card)',
                          color: 'var(--text-primary)',
                          fontSize: '11.5px',
                          fontWeight: 500,
                          cursor: 'pointer',
                        }}
                      >
                        Pulihkan Riwayat & Berkas Tersimpan
                      </button>
                      <button
                        type="button"
                        onClick={() => void pickRecoverableFile()}
                        style={{
                          padding: '5px 10px',
                          borderRadius: 6,
                          border: '1px solid var(--border-strong)',
                          backgroundColor: 'var(--bg-card)',
                          color: 'var(--text-secondary)',
                          fontSize: '11.5px',
                          fontWeight: 500,
                          cursor: 'pointer',
                        }}
                      >
                        Pilih Berkas dengan Izin Pemulihan
                      </button>
                      {restoreNotice && (
                        <small style={{ color: 'var(--badge-blue-text)', fontSize: '11px' }}>
                          {restoreNotice}
                        </small>
                      )}
                    </div>
                    <small style={{ display: 'block', marginTop: 4, color: 'var(--text-muted)' }}>
                      Riwayat dan catatan tersimpan lokal di browser tanpa dikirim ke server.
                    </small>
                  </div>
                </div>
              )}
            </section>
          )}
          {/* Clean Enterprise Dataset Overview Card */}
          {intelligenceBrief && (
            <div
              style={{
                marginBottom: '20px',
                padding: '16px 18px',
                borderRadius: '10px',
                backgroundColor: 'var(--bg-card)',
                border: '1px solid var(--border-light)',
                boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '8px',
                  marginBottom: '14px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span
                    style={{
                      padding: '2px 8px',
                      borderRadius: '4px',
                      backgroundColor: 'var(--bg-subtle)',
                      border: '1px solid var(--border-light)',
                      color: 'var(--text-secondary)',
                      fontSize: '11px',
                      fontWeight: 600,
                    }}
                  >
                    {lang === 'en' ? 'Table Summary' : 'Ringkasan Tabel'}
                  </span>
                  <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {intelligenceBrief.tableName}
                  </span>
                  <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                    {intelligenceBrief.totalRows.toLocaleString()} {lang === 'en' ? 'rows' : 'baris'} ·{' '}
                    {intelligenceBrief.totalCols} {lang === 'en' ? 'cols' : 'kolom'}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => setShowAutoCharts((prev) => !prev)}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-strong)',
                      backgroundColor: showAutoCharts ? 'var(--bg-subtle)' : 'var(--bg-card)',
                      color: 'var(--text-primary)',
                      fontSize: '11.5px',
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    {lang === 'en'
                      ? showAutoCharts
                        ? 'Hide Charts ▲'
                        : 'Auto Charts ▼'
                      : showAutoCharts
                        ? 'Sembunyikan Grafik ▲'
                        : 'Grafik Otomatis ▼'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowDataPreview((prev) => {
                        const next = !prev;
                        if (next) setShowSchemaExplorer(false);
                        return next;
                      });
                    }}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '6px',
                      border: showDataPreview
                        ? '1px solid #2563eb'
                        : '1px solid var(--border-strong)',
                      backgroundColor: showDataPreview ? '#2563eb' : 'var(--bg-card)',
                      color: showDataPreview ? '#ffffff' : 'var(--text-primary)',
                      fontSize: '11.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {lang === 'en'
                      ? showDataPreview
                        ? 'Close Data ▲'
                        : 'Data Preview ▼'
                      : showDataPreview
                        ? 'Tutup Isi Tabel ▲'
                        : 'Lihat Isi Tabel ▼'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowSchemaExplorer((prev) => {
                        const next = !prev;
                        if (next) setShowDataPreview(false);
                        return next;
                      });
                    }}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-strong)',
                      backgroundColor: showSchemaExplorer ? 'var(--bg-subtle)' : 'var(--bg-card)',
                      color: 'var(--text-secondary)',
                      fontSize: '11.5px',
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    {lang === 'en'
                      ? showSchemaExplorer
                        ? 'Hide Columns ▲'
                        : `${intelligenceBrief.totalCols} Columns ▼`
                      : showSchemaExplorer
                        ? 'Sembunyikan Kolom ▲'
                        : `Struktur ${intelligenceBrief.totalCols} Kolom ▼`}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowSqlConsole((prev) => {
                        const next = !prev;
                        if (next && !sqlInput.trim() && primarySchema) {
                          setSqlInput(`SELECT * FROM "${primarySchema.tableName}" LIMIT 20;`);
                        }
                        return next;
                      });
                    }}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '6px',
                      border: showSqlConsole
                        ? '1px solid #2563eb'
                        : '1px solid var(--border-strong)',
                      backgroundColor: showSqlConsole ? '#2563eb' : 'var(--bg-card)',
                      color: showSqlConsole ? '#ffffff' : 'var(--text-secondary)',
                      fontSize: '11.5px',
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    {lang === 'en'
                      ? showSqlConsole
                        ? 'Close SQL ▲'
                        : 'SQL Console ▼'
                      : showSqlConsole
                        ? 'Tutup SQL ▲'
                        : 'Konsol SQL ▼'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowAdvancedAnalytics((prev) => !prev)}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '6px',
                      border: showAdvancedAnalytics
                        ? '1px solid #2563eb'
                        : '1px solid var(--border-strong)',
                      backgroundColor: showAdvancedAnalytics ? '#2563eb' : 'var(--bg-card)',
                      color: showAdvancedAnalytics ? '#ffffff' : 'var(--text-secondary)',
                      fontSize: '11.5px',
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    {lang === 'en'
                      ? showAdvancedAnalytics
                        ? 'Hide Advanced ▲'
                        : 'Advanced ▼'
                      : showAdvancedAnalytics
                        ? 'Tutup Lanjut ▲'
                        : 'Analisis Lanjut ▼'}
                  </button>
                </div>
              </div>

              {/* 3 Clean Metric Summary Cards */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                  gap: '10px',
                }}
              >
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--bg-muted)',
                    border: '1px solid var(--border-light)',
                  }}
                >
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '4px' }}>
                    Kelengkapan Data
                  </div>
                  <div style={{ fontSize: '15px', fontWeight: 700, color: 'var(--badge-green-text)' }}>
                    {intelligenceBrief.completenessPct}% Terisi
                    {intelligenceBrief.duplicateRowCount > 0
                      ? ` · ${intelligenceBrief.duplicateRowCount} Duplikat`
                      : ''}
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: '3px' }}>
                    {intelligenceBrief.nullCols.length === 0
                      ? 'Seluruh sel terisi tanpa nilai kosong'
                      : `Nilai kosong: ${intelligenceBrief.nullCols
                          .slice(0, 2)
                          .map((c) => `${c.name} (${c.nullCount.toLocaleString()})`)
                          .join(', ')}`}
                  </div>
                </div>

                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--bg-muted)',
                    border: '1px solid var(--border-light)',
                  }}
                >
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '4px' }}>
                    Proporsi Kategori Utama
                  </div>
                  {intelligenceBrief.targetCol &&
                  intelligenceBrief.targetCol.topCategories ? (
                    <>
                      <div style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--text-primary)' }}>
                        {intelligenceBrief.targetCol.name}:{' '}
                        {intelligenceBrief.targetCol.topCategories
                          .slice(0, 2)
                          .map((cat) => `${String(cat.value)} (${cat.percentage}%)`)
                          .join(' vs ')}
                      </div>
                      <div
                        style={{
                          marginTop: '7px',
                          height: '6px',
                          width: '100%',
                          borderRadius: '999px',
                          backgroundColor: 'var(--border-light)',
                          overflow: 'hidden',
                          display: 'flex',
                        }}
                      >
                        {intelligenceBrief.targetCol.topCategories
                          .slice(0, 3)
                          .map((cat, idx) => (
                            <div
                              key={idx}
                              style={{
                                width: `${cat.percentage}%`,
                                backgroundColor:
                                  idx === 0
                                    ? '#2563eb'
                                    : idx === 1
                                      ? '#0d9488'
                                      : '#d97706',
                              }}
                            />
                          ))}
                      </div>
                    </>
                  ) : (
                    <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                      {intelligenceBrief.completeColsCount} kolom siap dianalisis
                    </div>
                  )}
                </div>

                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--bg-muted)',
                    border: '1px solid var(--border-light)',
                  }}
                >
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '4px' }}>
                    Sebaran & Outlier
                  </div>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--badge-amber-text)' }}>
                    {intelligenceBrief.skewedCols.length > 0
                      ? `${intelligenceBrief.skewedCols.length} Kolom Berdistribusi Miring`
                      : 'Distribusi Normal / Seimbang'}
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: '3px' }}>
                    {intelligenceBrief.skewedCols.length > 0
                      ? intelligenceBrief.skewedCols
                          .slice(0, 2)
                          .map((c) => `${c.name} (rata-rata ${c.mean} vs median ${c.median})`)
                          .join(', ')
                      : 'Rata-rata dan nilai tengah seimbang'}
                  </div>
                </div>
              </div>

              {/* Instant Auto-Visualizations (Zero-Latency Local Charts) */}
              {showAutoCharts &&
                autoChartsData &&
                (autoChartsData.categoricalCharts.length > 0 ||
                  autoChartsData.numericCols.length > 0) && (
                  <div
                    style={{
                      marginTop: '12px',
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                      gap: '10px',
                    }}
                  >
                    {autoChartsData.categoricalCharts.map((chart, cIdx) => (
                      <div
                        key={chart.title}
                        style={{
                          padding: '12px 14px',
                          borderRadius: '8px',
                          backgroundColor: 'var(--bg-muted)',
                          border: '1px solid var(--border-light)',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'baseline',
                            justifyContent: 'space-between',
                            marginBottom: '8px',
                            gap: '8px',
                          }}
                        >
                          <span
                            style={{
                              fontSize: '12px',
                              fontWeight: 600,
                              color: 'var(--text-primary)',
                            }}
                          >
                            {chart.title}
                          </span>
                          <span style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
                            {chart.subtitle}
                          </span>
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          {chart.items.map((item, idx) => {
                            const barColor =
                              cIdx === 0
                                ? idx === 0
                                  ? '#2563eb'
                                  : '#3b82f6'
                                : idx === 0
                                  ? '#0d9488'
                                  : '#14b8a6';
                            return (
                              <div key={item.label} style={{ fontSize: '11.5px' }}>
                                <div
                                  style={{
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    marginBottom: '2px',
                                    color: 'var(--text-secondary)',
                                  }}
                                >
                                  <span
                                    style={{
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      whiteSpace: 'nowrap',
                                      maxWidth: '65%',
                                    }}
                                    title={item.label}
                                  >
                                    {item.label}
                                  </span>
                                  <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
                                    {item.count.toLocaleString()} ({item.pct}%)
                                  </span>
                                </div>
                                <div
                                  style={{
                                    height: '6px',
                                    width: '100%',
                                    borderRadius: '999px',
                                    backgroundColor: 'var(--border-light)',
                                    overflow: 'hidden',
                                  }}
                                >
                                  <div
                                    style={{
                                      height: '100%',
                                      width: `${Math.max(4, Math.min(100, item.pct))}%`,
                                      backgroundColor: barColor,
                                      borderRadius: '999px',
                                    }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}

                    {autoChartsData.categoricalCharts.length < 2 &&
                      autoChartsData.numericCols.length > 0 && (
                        <div
                          style={{
                            padding: '12px 14px',
                            borderRadius: '8px',
                            backgroundColor: 'var(--bg-muted)',
                            border: '1px solid var(--border-light)',
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'baseline',
                              justifyContent: 'space-between',
                              marginBottom: '8px',
                            }}
                          >
                            <span
                              style={{
                                fontSize: '12px',
                                fontWeight: 600,
                                color: 'var(--text-primary)',
                              }}
                            >
                              Ringkasan Angka Utama
                            </span>
                            <span style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
                              Rata-rata vs Median
                            </span>
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                            {autoChartsData.numericCols.map((col) => (
                              <div
                                key={col.name}
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  fontSize: '11.5px',
                                  padding: '4px 6px',
                                  borderRadius: '5px',
                                  backgroundColor: 'var(--bg-card)',
                                  border: '1px solid var(--border-subtle)',
                                }}
                              >
                                <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                                  {col.name}
                                </span>
                                <span style={{ color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                                  Rata-rata {col.mean} · Median {col.median}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                  </div>
                )}

              {/* Interactive Quick Chart Builder & Local Forecasting (Zero-LLM) */}
              {showAutoCharts &&
                primarySchema &&
                quickNumericCols.length > 0 &&
                (quickCategoryCols.length > 0 || quickDateCols.length > 0) && (
                  <div
                    style={{
                      marginTop: '10px',
                      padding: '12px 14px',
                      borderRadius: '8px',
                      backgroundColor: 'var(--bg-muted)',
                      border: '1px solid var(--border-light)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: '8px',
                        marginBottom: '10px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        {quickCategoryCols.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setQuickToolTab('chart')}
                            style={{
                              padding: '4px 10px',
                              borderRadius: '6px',
                              border:
                                quickToolTab === 'chart'
                                  ? '1px solid #2563eb'
                                  : '1px solid var(--border-strong)',
                              backgroundColor:
                                quickToolTab === 'chart' ? '#2563eb' : 'var(--bg-card)',
                              color: quickToolTab === 'chart' ? '#ffffff' : 'var(--text-secondary)',
                              fontSize: '11.5px',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            Pembuat Grafik Cepat
                          </button>
                        )}
                        {quickCategoryCols.length >= 2 && (
                          <button
                            type="button"
                            onClick={() => setQuickToolTab('pivot')}
                            style={{
                              padding: '4px 10px',
                              borderRadius: '6px',
                              border:
                                quickToolTab === 'pivot'
                                  ? '1px solid #2563eb'
                                  : '1px solid var(--border-strong)',
                              backgroundColor:
                                quickToolTab === 'pivot' ? '#2563eb' : 'var(--bg-card)',
                              color: quickToolTab === 'pivot' ? '#ffffff' : 'var(--text-secondary)',
                              fontSize: '11.5px',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            Pivot Table Silang
                          </button>
                        )}
                        {quickDateCols.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setQuickToolTab('forecast')}
                            style={{
                              padding: '4px 10px',
                              borderRadius: '6px',
                              border:
                                quickToolTab === 'forecast'
                                  ? '1px solid #2563eb'
                                  : '1px solid var(--border-strong)',
                              backgroundColor:
                                quickToolTab === 'forecast' ? '#2563eb' : 'var(--bg-card)',
                              color:
                                quickToolTab === 'forecast' ? '#ffffff' : 'var(--text-secondary)',
                              fontSize: '11.5px',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            Proyeksi Tren (Forecasting)
                          </button>
                        )}
                      </div>

                      {quickToolTab === 'chart' && quickCategoryCols.length > 0 && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <select
                            value={quickAgg}
                            onChange={(e) => setQuickAgg(e.target.value as 'AVG' | 'SUM')}
                            style={{
                              padding: '3px 7px',
                              borderRadius: '5px',
                              border: '1px solid var(--border-strong)',
                              backgroundColor: 'var(--bg-card)',
                              color: 'var(--text-primary)',
                              fontSize: '11.5px',
                            }}
                          >
                            <option value="AVG">Rata-rata</option>
                            <option value="SUM">Total</option>
                          </select>
                          <select
                            value={quickMetricCol}
                            onChange={(e) => setQuickMetricCol(e.target.value)}
                            style={{
                              padding: '3px 7px',
                              borderRadius: '5px',
                              border: '1px solid var(--border-strong)',
                              backgroundColor: 'var(--bg-card)',
                              color: 'var(--text-primary)',
                              fontSize: '11.5px',
                            }}
                          >
                            {quickNumericCols.map((c) => (
                              <option key={c.name} value={c.name}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                          <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>per</span>
                          <select
                            value={quickGroupCol}
                            onChange={(e) => setQuickGroupCol(e.target.value)}
                            style={{
                              padding: '3px 7px',
                              borderRadius: '5px',
                              border: '1px solid var(--border-strong)',
                              backgroundColor: 'var(--bg-card)',
                              color: 'var(--text-primary)',
                              fontSize: '11.5px',
                            }}
                          >
                            {quickCategoryCols.map((c) => (
                              <option key={c.name} value={c.name}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {quickToolTab === 'pivot' && quickCategoryCols.length >= 2 && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <select
                            value={pivotRowCol}
                            onChange={(e) => setPivotRowCol(e.target.value)}
                            style={{
                              padding: '3px 7px',
                              borderRadius: '5px',
                              border: '1px solid var(--border-strong)',
                              backgroundColor: 'var(--bg-card)',
                              color: 'var(--text-primary)',
                              fontSize: '11.5px',
                            }}
                          >
                            {quickCategoryCols.map((c) => (
                              <option key={c.name} value={c.name}>
                                Baris: {c.name}
                              </option>
                            ))}
                          </select>
                          <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>×</span>
                          <select
                            value={pivotColCol}
                            onChange={(e) => setPivotColCol(e.target.value)}
                            style={{
                              padding: '3px 7px',
                              borderRadius: '5px',
                              border: '1px solid var(--border-strong)',
                              backgroundColor: 'var(--bg-card)',
                              color: 'var(--text-primary)',
                              fontSize: '11.5px',
                            }}
                          >
                            {quickCategoryCols.map((c) => (
                              <option key={c.name} value={c.name}>
                                Kolom: {c.name}
                              </option>
                            ))}
                          </select>
                          <select
                            value={pivotAgg}
                            onChange={(e) => setPivotAgg(e.target.value as 'SUM' | 'AVG' | 'COUNT')}
                            style={{
                              padding: '3px 7px',
                              borderRadius: '5px',
                              border: '1px solid var(--border-strong)',
                              backgroundColor: 'var(--bg-card)',
                              color: 'var(--text-primary)',
                              fontSize: '11.5px',
                            }}
                          >
                            <option value="SUM">Total</option>
                            <option value="AVG">Rata-rata</option>
                            <option value="COUNT">Jumlah Baris</option>
                          </select>
                          {pivotAgg !== 'COUNT' && (
                            <select
                              value={pivotMetricCol}
                              onChange={(e) => setPivotMetricCol(e.target.value)}
                              style={{
                                padding: '3px 7px',
                                borderRadius: '5px',
                                border: '1px solid var(--border-strong)',
                                backgroundColor: 'var(--bg-card)',
                                color: 'var(--text-primary)',
                                fontSize: '11.5px',
                              }}
                            >
                              {quickNumericCols.map((c) => (
                                <option key={c.name} value={c.name}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      )}

                      {quickToolTab === 'forecast' && quickDateCols.length > 0 && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <select
                            value={forecastMetricCol}
                            onChange={(e) => setForecastMetricCol(e.target.value)}
                            style={{
                              padding: '3px 7px',
                              borderRadius: '5px',
                              border: '1px solid var(--border-strong)',
                              backgroundColor: 'var(--bg-card)',
                              color: 'var(--text-primary)',
                              fontSize: '11.5px',
                            }}
                          >
                            {quickNumericCols.map((c) => (
                              <option key={c.name} value={c.name}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                          <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>berdasarkan</span>
                          <select
                            value={forecastDateCol}
                            onChange={(e) => setForecastDateCol(e.target.value)}
                            style={{
                              padding: '3px 7px',
                              borderRadius: '5px',
                              border: '1px solid var(--border-strong)',
                              backgroundColor: 'var(--bg-card)',
                              color: 'var(--text-primary)',
                              fontSize: '11.5px',
                            }}
                          >
                            {quickDateCols.map((c) => (
                              <option key={c.name} value={c.name}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>

                    {quickToolTab === 'chart' && quickChartData && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        {quickChartData.items.map((item) => {
                          const pctWidth = Math.max(
                            4,
                            Math.min(100, (Math.abs(item.value) / quickChartData.maxValue) * 100)
                          );
                          return (
                            <div key={item.label} style={{ fontSize: '11.5px' }}>
                              <div
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  marginBottom: '2px',
                                  color: 'var(--text-secondary)',
                                }}
                              >
                                <span>{item.label}</span>
                                <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
                                  {item.value.toLocaleString()} ({item.count.toLocaleString()} baris)
                                </span>
                              </div>
                              <div
                                style={{
                                  height: '6px',
                                  width: '100%',
                                  borderRadius: '999px',
                                  backgroundColor: 'var(--border-light)',
                                  overflow: 'hidden',
                                }}
                              >
                                <div
                                  style={{
                                    height: '100%',
                                    width: `${pctWidth}%`,
                                    backgroundColor: '#2563eb',
                                    borderRadius: '999px',
                                  }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {quickToolTab === 'pivot' && pivotData && (
                      <div>
                        <div
                          style={{
                            overflowX: 'auto',
                            borderRadius: '6px',
                            border: '1px solid var(--border-light)',
                            backgroundColor: 'var(--bg-card)',
                          }}
                        >
                          <table
                            style={{
                              width: '100%',
                              borderCollapse: 'collapse',
                              fontSize: '11.5px',
                            }}
                          >
                            <thead>
                              <tr style={{ backgroundColor: 'var(--bg-muted)' }}>
                                <th
                                  style={{
                                    padding: '6px 9px',
                                    textAlign: 'left',
                                    color: 'var(--text-primary)',
                                    borderBottom: '1px solid var(--border-light)',
                                  }}
                                >
                                  {pivotData.rowHeader}
                                </th>
                                {pivotData.colHeaders.map((ch) => (
                                  <th
                                    key={ch}
                                    style={{
                                      padding: '6px 9px',
                                      textAlign: 'right',
                                      color: 'var(--text-secondary)',
                                      borderBottom: '1px solid var(--border-light)',
                                      whiteSpace: 'nowrap',
                                    }}
                                  >
                                    {ch}
                                  </th>
                                ))}
                                <th
                                  style={{
                                    padding: '6px 9px',
                                    textAlign: 'right',
                                    color: 'var(--text-primary)',
                                    borderBottom: '1px solid var(--border-light)',
                                  }}
                                >
                                  Subtotal
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {pivotData.rows.map((r) => (
                                <tr
                                  key={r.rowLabel}
                                  style={{ borderTop: '1px solid var(--border-subtle)' }}
                                >
                                  <td
                                    style={{
                                      padding: '5px 9px',
                                      fontWeight: 600,
                                      color: 'var(--text-primary)',
                                      whiteSpace: 'nowrap',
                                    }}
                                  >
                                    {r.rowLabel}
                                  </td>
                                  {pivotData.colHeaders.map((ch) => (
                                    <td
                                      key={ch}
                                      style={{
                                        padding: '5px 9px',
                                        textAlign: 'right',
                                        color: 'var(--text-body)',
                                        fontVariantNumeric: 'tabular-nums',
                                      }}
                                    >
                                      {(r.cells[ch] ?? 0).toLocaleString()}
                                    </td>
                                  ))}
                                  <td
                                    style={{
                                      padding: '5px 9px',
                                      textAlign: 'right',
                                      fontWeight: 700,
                                      color: 'var(--badge-blue-text)',
                                      fontVariantNumeric: 'tabular-nums',
                                    }}
                                  >
                                    {r.rowTotal.toLocaleString()}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        <div
                          style={{
                            marginTop: '7px',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: '8px',
                          }}
                        >
                          <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                            Metode: Tabulasi Silang 2-Dimensi (SQL GROUP BY {pivotRowCol} × {pivotColCol}).
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const headerRow = [
                                pivotData.rowHeader,
                                ...pivotData.colHeaders,
                                'Subtotal',
                              ];
                              const bodyRows = pivotData.rows.map((r) => [
                                r.rowLabel,
                                ...pivotData.colHeaders.map((ch) => r.cells[ch] ?? 0),
                                r.rowTotal,
                              ]);
                              void downloadExcelWorkbook(
                                [{ name: 'Pivot_Table', rows: [headerRow, ...bodyRows] }],
                                `pivot_${primarySchema.tableName}.xlsx`
                              );
                            }}
                            style={{
                              padding: '4px 10px',
                              borderRadius: '5px',
                              border: '1px solid var(--border-strong)',
                              backgroundColor: 'var(--bg-card)',
                              color: 'var(--text-primary)',
                              fontSize: '11px',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            Unduh Pivot (.xlsx)
                          </button>
                        </div>
                      </div>
                    )}

                    {quickToolTab === 'forecast' && (
                      <div>
                        {forecastData ? (
                          <>
                            <div
                              style={{
                                fontSize: '11.5px',
                                color: 'var(--text-secondary)',
                                marginBottom: '8px',
                                lineHeight: 1.45,
                              }}
                            >
                              <div>
                                Arah tren: <strong style={{ color: 'var(--text-primary)' }}>{forecastData.trendLabel}</strong>{' '}
                                (perubahan {forecastData.slope >= 0 ? '+' : ''}
                                {forecastData.slope}/bulan · kecocokan R² = {forecastData.r2})
                              </div>
                              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                                Metode: Regresi Linear Sederhana (Ordinary Least Squares pada agregasi bulanan).
                              </div>
                            </div>
                            <div
                              style={{
                                display: 'grid',
                                gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))',
                                gap: '6px',
                              }}
                            >
                              {forecastData.points.map((pt) => (
                                <div
                                  key={pt.period}
                                  style={{
                                    padding: '6px 8px',
                                    borderRadius: '6px',
                                    backgroundColor: pt.isForecast
                                      ? 'var(--badge-blue-bg)'
                                      : 'var(--bg-card)',
                                    border: '1px solid var(--border-light)',
                                  }}
                                >
                                  <div
                                    style={{
                                      fontSize: '10.5px',
                                      color: pt.isForecast
                                        ? 'var(--badge-blue-text)'
                                        : 'var(--text-muted)',
                                      fontWeight: pt.isForecast ? 600 : 400,
                                    }}
                                  >
                                    {pt.period} {pt.isForecast ? '(Proyeksi)' : ''}
                                  </div>
                                  <div
                                    style={{
                                      fontSize: '12.5px',
                                      fontWeight: 700,
                                      color: 'var(--text-primary)',
                                      fontVariantNumeric: 'tabular-nums',
                                    }}
                                  >
                                    {pt.value.toLocaleString()}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </>
                        ) : (
                          <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                            Minimal dibutuhkan 2 periode tanggal berbeda untuk menghitung proyeksi tren.
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

              {/* 1-Click Auto-Clean & Undo Action Strip */}
              {(intelligenceBrief.duplicateRowCount > 0 ||
                intelligenceBrief.totalNullCells > 0 ||
                canUndoClean) && (
                <div
                  style={{
                    marginTop: '12px',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    backgroundColor:
                      intelligenceBrief.duplicateRowCount > 0 ||
                      intelligenceBrief.totalNullCells > 0
                        ? 'var(--bg-subtle)'
                        : 'var(--badge-green-bg)',
                    border: '1px solid var(--border-light)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '10px',
                  }}
                >
                  {intelligenceBrief.duplicateRowCount > 0 ||
                  intelligenceBrief.totalNullCells > 0 ? (
                    <>
                      <div
                        style={{
                          fontSize: '12px',
                          color: 'var(--text-body)',
                          lineHeight: 1.45,
                        }}
                      >
                        <strong style={{ color: 'var(--text-primary)' }}>
                          Perlu dirapikan:
                        </strong>{' '}
                        {[
                          intelligenceBrief.duplicateRowCount > 0
                            ? `${intelligenceBrief.duplicateRowCount.toLocaleString()} baris ganda`
                            : null,
                          intelligenceBrief.totalNullCells > 0
                            ? `${intelligenceBrief.totalNullCells.toLocaleString()} sel kosong (${intelligenceBrief.nullCols.length} kolom)`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' dan ')}{' '}
                        terdeteksi.
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                          Rencana metode: baris 100% identik dihapus (SELECT DISTINCT); sel angka kosong diisi{' '}
                          <strong>nilai tengah (median)</strong> karena tahan terhadap nilai ekstrem (outlier); sel teks kosong diisi{' '}
                          <strong>kategori terbanyak (modus)</strong>.
                        </div>
                      </div>

                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          flexWrap: 'wrap',
                        }}
                      >
                        <button
                          type="button"
                          disabled={isCleaningTable || isStreaming}
                          onClick={() => {
                            void autoCleanActiveTable();
                          }}
                          style={{
                            padding: '5px 12px',
                            borderRadius: '6px',
                            border: '1px solid #2563eb',
                            backgroundColor: '#2563eb',
                            color: '#ffffff',
                            fontSize: '11.5px',
                            fontWeight: 600,
                            cursor:
                              isCleaningTable || isStreaming
                                ? 'not-allowed'
                                : 'pointer',
                            opacity: isCleaningTable || isStreaming ? 0.65 : 1,
                          }}
                        >
                          {isCleaningTable
                            ? 'Merapikan Data...'
                            : 'Rapikan Data Otomatis'}
                        </button>

                        {canUndoClean && (
                          <button
                            type="button"
                            disabled={isCleaningTable || isStreaming}
                            onClick={() => {
                              void undoAutoCleanTable();
                            }}
                            style={{
                              padding: '5px 10px',
                              borderRadius: '6px',
                              border: '1px solid var(--border-strong)',
                              backgroundColor: 'var(--bg-card)',
                              color: 'var(--text-secondary)',
                              fontSize: '11.5px',
                              fontWeight: 500,
                              cursor:
                                isCleaningTable || isStreaming
                                  ? 'not-allowed'
                                  : 'pointer',
                            }}
                          >
                            Kembalikan Semula
                          </button>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <div
                        style={{
                          fontSize: '12px',
                          color: 'var(--badge-green-text)',
                          lineHeight: 1.45,
                        }}
                      >
                        <div>
                          <strong>Data berhasil dirapikan:</strong>{' '}
                          {lastCleanResult
                            ? [
                                lastCleanResult.removedDuplicates > 0
                                  ? `${lastCleanResult.removedDuplicates.toLocaleString()} baris ganda dihapus`
                                  : null,
                                lastCleanResult.filledNullCells > 0
                                  ? `${lastCleanResult.filledNullCells.toLocaleString()} sel kosong diisi otomatis`
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(' & ') || 'Tabel sudah bersih dan siap dianalisis'
                            : 'Tabel sudah bersih dan siap dianalisis'}
                          .
                        </div>
                        {lastCleanResult && lastCleanResult.affectedColumns.length > 0 && (
                          <div style={{ fontSize: '11px', marginTop: '3px', opacity: 0.92 }}>
                            Metode & alasan:{' '}
                            {lastCleanResult.affectedColumns
                              .map(
                                (c) =>
                                  `${c.name} (${c.filledCount} sel → ${c.fillDisplayValue} via ${c.strategyLabel})`
                              )
                              .join('; ')}
                            . Median dipilih pada angka agar tahan outlier; modus pada teks agar proporsi kategori terjaga.
                          </div>
                        )}
                      </div>

                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          flexWrap: 'wrap',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            void downloadTableWithChartsExcel(
                              intelligenceBrief.tableName,
                              []
                            );
                          }}
                          style={{
                            padding: '5px 10px',
                            borderRadius: '6px',
                            border: '1px solid var(--border-strong)',
                            backgroundColor: 'var(--bg-card)',
                            color: 'var(--text-primary)',
                            fontSize: '11.5px',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          Unduh Excel + Audit (.xlsx)
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            void downloadTableCsv(intelligenceBrief.tableName);
                          }}
                          style={{
                            padding: '5px 10px',
                            borderRadius: '6px',
                            border: '1px solid var(--border-strong)',
                            backgroundColor: 'var(--bg-card)',
                            color: 'var(--text-secondary)',
                            fontSize: '11.5px',
                            fontWeight: 500,
                            cursor: 'pointer',
                          }}
                        >
                          Unduh Data (.csv)
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            void downloadTableParquet(intelligenceBrief.tableName);
                          }}
                          style={{
                            padding: '5px 10px',
                            borderRadius: '6px',
                            border: '1px solid var(--border-strong)',
                            backgroundColor: 'var(--bg-card)',
                            color: 'var(--text-secondary)',
                            fontSize: '11.5px',
                            fontWeight: 500,
                            cursor: 'pointer',
                          }}
                        >
                          Unduh Data (.parquet)
                        </button>

                        <button
                          type="button"
                          disabled={isCleaningTable || isStreaming}
                          onClick={() => {
                            void undoAutoCleanTable();
                          }}
                          style={{
                            padding: '5px 10px',
                            borderRadius: '6px',
                            border: '1px solid var(--border-strong)',
                            backgroundColor: 'var(--bg-card)',
                            color: 'var(--text-secondary)',
                            fontSize: '11.5px',
                            fontWeight: 500,
                            cursor:
                              isCleaningTable || isStreaming
                                ? 'not-allowed'
                                : 'pointer',
                          }}
                        >
                          Kembalikan Semula
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* Advanced Analytics: Correlation Matrix, IQR Anomalies & Guided Multi-Table JOIN Builder */}
              {showAdvancedAnalytics && primarySchema && (
                <div
                  style={{
                    marginTop: '14px',
                    paddingTop: '12px',
                    borderTop: '1px solid var(--border-light)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  {tableSchemas.length >= 2 && (
                    <div
                      style={{
                        padding: '10px 12px',
                        borderRadius: '8px',
                        backgroundColor: 'var(--badge-blue-bg)',
                        border: '1px solid var(--border-light)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                          gap: '8px',
                        }}
                      >
                        <div style={{ fontSize: '12px', color: 'var(--badge-blue-text)' }}>
                          <strong>Multi-Table JOIN Builder:</strong>{' '}
                          {joinCandidates.length > 0
                            ? `${joinCandidates.length} pasangan kolom kunci otomatis terdeteksi (mis. ${joinCandidates[0]!.leftTable}.${joinCandidates[0]!.joinCol}).`
                            : 'Pilih dua tabel dan kolom kunci penghubung untuk digabungkan.'}
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <select
                          aria-label="Tabel kiri JOIN"
                          value={joinLeftTable}
                          onChange={(e) => setJoinLeftTable(e.target.value)}
                          style={{
                            padding: '4px 8px',
                            borderRadius: '6px',
                            border: '1px solid var(--border-strong)',
                            backgroundColor: 'var(--bg-card)',
                            color: 'var(--text-primary)',
                            fontSize: '11.5px',
                          }}
                        >
                          {tableSchemas.map((s) => (
                            <option key={s.tableName} value={s.tableName}>
                              Kiri: {s.tableName}
                            </option>
                          ))}
                        </select>

                        <select
                          aria-label="Kolom kunci kiri JOIN"
                          value={joinLeftCol}
                          onChange={(e) => setJoinLeftCol(e.target.value)}
                          style={{
                            padding: '4px 8px',
                            borderRadius: '6px',
                            border: '1px solid var(--border-strong)',
                            backgroundColor: 'var(--bg-card)',
                            color: 'var(--text-primary)',
                            fontSize: '11.5px',
                          }}
                        >
                          {(
                            tableSchemas.find((s) => s.tableName === joinLeftTable)?.columns ?? []
                          ).map((c) => (
                            <option key={c.name} value={c.name}>
                              .{c.name}
                            </option>
                          ))}
                        </select>

                        <select
                          aria-label="Tipe SQL JOIN"
                          value={joinType}
                          onChange={(e) => setJoinType(e.target.value as SqlJoinType)}
                          style={{
                            padding: '4px 8px',
                            borderRadius: '6px',
                            border: '1px solid var(--border-strong)',
                            backgroundColor: 'var(--bg-card)',
                            color: 'var(--text-primary)',
                            fontSize: '11.5px',
                            fontWeight: 600,
                          }}
                        >
                          <option value="INNER">INNER JOIN</option>
                          <option value="LEFT">LEFT JOIN</option>
                          <option value="FULL">FULL OUTER JOIN</option>
                        </select>

                        <select
                          aria-label="Tabel kanan JOIN"
                          value={joinRightTable}
                          onChange={(e) => setJoinRightTable(e.target.value)}
                          style={{
                            padding: '4px 8px',
                            borderRadius: '6px',
                            border: '1px solid var(--border-strong)',
                            backgroundColor: 'var(--bg-card)',
                            color: 'var(--text-primary)',
                            fontSize: '11.5px',
                          }}
                        >
                          {tableSchemas.map((s) => (
                            <option key={s.tableName} value={s.tableName}>
                              Kanan: {s.tableName}
                            </option>
                          ))}
                        </select>

                        <select
                          aria-label="Kolom kunci kanan JOIN"
                          value={joinRightCol}
                          onChange={(e) => setJoinRightCol(e.target.value)}
                          style={{
                            padding: '4px 8px',
                            borderRadius: '6px',
                            border: '1px solid var(--border-strong)',
                            backgroundColor: 'var(--bg-card)',
                            color: 'var(--text-primary)',
                            fontSize: '11.5px',
                          }}
                        >
                          {(
                            tableSchemas.find((s) => s.tableName === joinRightTable)?.columns ?? []
                          ).map((c) => (
                            <option key={c.name} value={c.name}>
                              .{c.name}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          disabled={
                            isCleaningTable ||
                            !joinLeftTable ||
                            !joinRightTable ||
                            !joinLeftCol ||
                            !joinRightCol
                          }
                          onClick={() => {
                            void joinTablesInDb(
                              joinLeftTable,
                              joinRightTable,
                              joinLeftCol,
                              joinRightCol,
                              joinType
                            );
                          }}
                          style={{
                            padding: '5px 12px',
                            borderRadius: '6px',
                            border: '1px solid #2563eb',
                            backgroundColor: '#2563eb',
                            color: '#ffffff',
                            fontSize: '11.5px',
                            fontWeight: 600,
                            cursor: isCleaningTable ? 'not-allowed' : 'pointer',
                          }}
                        >
                          {isCleaningTable ? 'Menggabungkan...' : 'Gabung Tabel'}
                        </button>
                      </div>
                    </div>
                  )}

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                      gap: '10px',
                    }}
                  >
                    <div
                      style={{
                        padding: '12px 14px',
                        borderRadius: '8px',
                        backgroundColor: 'var(--bg-muted)',
                        border: '1px solid var(--border-light)',
                      }}
                    >
                      <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '6px' }}>
                        Korelasi Antar-Kolom (Pearson r)
                      </div>
                      {advancedData && advancedData.correlations.length > 0 ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                          {advancedData.correlations.map((c, idx) => (
                            <div
                              key={idx}
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                fontSize: '11.5px',
                                padding: '4px 6px',
                                borderRadius: '5px',
                                backgroundColor: 'var(--bg-card)',
                                border: '1px solid var(--border-subtle)',
                              }}
                            >
                              <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                                {c.colA} ↔ {c.colB}
                              </span>
                              <span
                                style={{
                                  fontWeight: 600,
                                  color: c.r >= 0 ? 'var(--badge-green-text)' : 'var(--badge-amber-text)',
                                  fontVariantNumeric: 'tabular-nums',
                                }}
                              >
                                r = {c.r} ({c.strength})
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                          Tidak ada korelasi kuat (|r| ≥ 0.2) antar kolom angka.
                        </div>
                      )}
                    </div>

                    <div
                      style={{
                        padding: '12px 14px',
                        borderRadius: '8px',
                        backgroundColor: 'var(--bg-muted)',
                        border: '1px solid var(--border-light)',
                      }}
                    >
                      <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '6px' }}>
                        Deteksi Anomali / Outlier (1.5×IQR)
                      </div>
                      {advancedData && advancedData.anomalies.length > 0 ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                          {advancedData.anomalies.map((a) => (
                            <div
                              key={a.colName}
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                fontSize: '11.5px',
                                padding: '4px 6px',
                                borderRadius: '5px',
                                backgroundColor: 'var(--bg-card)',
                                border: '1px solid var(--border-subtle)',
                              }}
                            >
                              <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                                {a.colName}
                              </span>
                              <span style={{ color: 'var(--badge-amber-text)', fontWeight: 600 }}>
                                {a.outlierCount.toLocaleString()} nilai ekstrem (normal {a.lowerBound}–{a.upperBound})
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div style={{ fontSize: '11.5px', color: 'var(--badge-green-text)' }}>
                          Tidak ada nilai ekstrem di luar batas wajar IQR.
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Direct SQL Console & Agent SQL History (for DBA / Data Engineer / Auditability) */}
              {showSqlConsole && primarySchema && (
                <div
                  style={{
                    marginTop: '14px',
                    paddingTop: '12px',
                    borderTop: '1px solid var(--border-light)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: '6px',
                      gap: '8px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)' }}>
                      Konsol SQL Langsung & Riwayat Query Agent (DuckDB)
                    </span>
                    {sqlExecMs !== null && !sqlErrorMsg && (
                      <span style={{ fontSize: '11px', color: 'var(--badge-green-text)' }}>
                        Selesai dalam {sqlExecMs} ms · {sqlOutputRows.length} baris ditampilkan
                      </span>
                    )}
                  </div>

                  {sqlQueryHistory.length > 0 && (
                    <div
                      style={{
                        marginBottom: '8px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                      }}
                    >
                      <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                        Riwayat Query Terakhir (klik untuk memuat & mengedit):
                      </span>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        {sqlQueryHistory.slice(0, 6).map((item, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setSqlInput(item.sql)}
                            title={item.sql}
                            style={{
                              maxWidth: '280px',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              padding: '3px 8px',
                              borderRadius: '5px',
                              border: '1px solid var(--border-light)',
                              backgroundColor: 'var(--bg-muted)',
                              color: 'var(--text-secondary)',
                              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                              fontSize: '10.5px',
                              cursor: 'pointer',
                            }}
                          >
                            [{item.source}] {item.sql.replace(/\s+/g, ' ')}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', flexWrap: 'wrap' }}>
                    <textarea
                      value={sqlInput}
                      onChange={(e) => setSqlInput(e.target.value)}
                      rows={2}
                      placeholder={`SELECT * FROM "${primarySchema.tableName}" LIMIT 20;`}
                      style={{
                        flex: 1,
                        minWidth: '240px',
                        padding: '8px 10px',
                        borderRadius: '6px',
                        border: '1px solid var(--border-strong)',
                        backgroundColor: 'var(--bg-card)',
                        color: 'var(--text-primary)',
                        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                        fontSize: '12px',
                        resize: 'vertical',
                        outline: 'none',
                      }}
                    />
                    <button
                      type="button"
                      disabled={isRunningSql || !dbSession || !sqlInput.trim()}
                      onClick={() => {
                        if (!dbSession || !sqlInput.trim()) return;
                        const queryToRun = sqlInput.trim();
                        setIsRunningSql(true);
                        setSqlErrorMsg(null);
                        const t0 = performance.now();
                        runSQL(dbSession, queryToRun)
                          .then((res) => {
                            const sliced = res.rows.slice(0, 50);
                            setSqlOutputRows(sliced);
                            setSqlOutputCols(
                              sliced[0] ? Object.keys(sliced[0]) : []
                            );
                            setSqlExecMs(Math.round(performance.now() - t0));
                            setManualSqlHistory((prev) => [
                              queryToRun,
                              ...prev.filter((q) => q !== queryToRun),
                            ].slice(0, 10));
                          })
                          .catch((err: unknown) => {
                            setSqlErrorMsg(err instanceof Error ? err.message : String(err));
                            setSqlOutputRows([]);
                            setSqlOutputCols([]);
                            setSqlExecMs(null);
                          })
                          .finally(() => {
                            setIsRunningSql(false);
                          });
                      }}
                      style={{
                        padding: '8px 14px',
                        borderRadius: '6px',
                        border: '1px solid #2563eb',
                        backgroundColor: '#2563eb',
                        color: '#ffffff',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: isRunningSql ? 'not-allowed' : 'pointer',
                      }}
                    >
                      {isRunningSql ? 'Menjalankan...' : 'Jalankan SQL'}
                    </button>
                  </div>

                  {sqlErrorMsg && (
                    <div
                      style={{
                        marginTop: '8px',
                        padding: '8px 10px',
                        borderRadius: '6px',
                        backgroundColor: 'var(--badge-red-bg)',
                        color: 'var(--badge-red-text)',
                        fontSize: '11.5px',
                        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                      }}
                    >
                      {sqlErrorMsg}
                    </div>
                  )}

                  {sqlOutputRows.length > 0 && sqlOutputCols.length > 0 && (
                    <div
                      style={{
                        marginTop: '8px',
                        maxHeight: '220px',
                        overflow: 'auto',
                        borderRadius: '6px',
                        border: '1px solid var(--border-light)',
                        backgroundColor: 'var(--bg-card)',
                      }}
                    >
                      <table
                        style={{
                          width: '100%',
                          borderCollapse: 'collapse',
                          fontSize: '11.5px',
                          textAlign: 'left',
                        }}
                      >
                        <thead>
                          <tr style={{ backgroundColor: 'var(--bg-muted)', position: 'sticky', top: 0 }}>
                            {sqlOutputCols.map((col) => (
                              <th
                                key={col}
                                style={{
                                  padding: '6px 10px',
                                  color: 'var(--text-secondary)',
                                  borderBottom: '1px solid var(--border-light)',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {col}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {sqlOutputRows.map((row, rIdx) => (
                            <tr
                              key={rIdx}
                              style={{
                                borderTop: '1px solid var(--border-subtle)',
                                backgroundColor: rIdx % 2 === 0 ? 'var(--bg-card)' : 'var(--bg-muted)',
                              }}
                            >
                              {sqlOutputCols.map((col) => (
                                <td
                                  key={col}
                                  style={{
                                    padding: '5px 10px',
                                    color: 'var(--text-body)',
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  {row[col] === null || row[col] === undefined ? '(null)' : String(row[col])}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* Excel-Style Live Data Preview */}
              {showDataPreview && primarySchema && (
                <div
                  style={{
                    marginTop: '14px',
                    paddingTop: '12px',
                    borderTop: '1px solid var(--border-light)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: '8px',
                      gap: '8px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)' }}>
                        Isi Data Tabel ({previewTotalMatched.toLocaleString()} baris)
                      </span>
                      <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                        {isPreviewLoading
                          ? 'Memuat...'
                          : previewTotalMatched > 0
                            ? `Menampilkan baris ${(previewPage * PREVIEW_PAGE_SIZE + 1).toLocaleString()}–${Math.min(
                                (previewPage + 1) * PREVIEW_PAGE_SIZE,
                                previewTotalMatched
                              ).toLocaleString()}`
                            : 'Tidak ada baris yang cocok'}
                      </span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <input
                        type="text"
                        value={previewSearch}
                        onChange={(e) => setPreviewSearch(e.target.value)}
                        placeholder="Cari isi data di seluruh baris..."
                        style={{
                          padding: '4px 9px',
                          borderRadius: '6px',
                          border: '1px solid var(--border-strong)',
                          backgroundColor: 'var(--bg-card)',
                          color: 'var(--text-primary)',
                          fontSize: '11.5px',
                          width: '215px',
                          outline: 'none',
                        }}
                      />

                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <button
                          type="button"
                          disabled={previewPage === 0}
                          onClick={() => setPreviewPage((p) => Math.max(0, p - 1))}
                          style={{
                            padding: '4px 8px',
                            borderRadius: '5px',
                            border: '1px solid var(--border-strong)',
                            backgroundColor: 'var(--bg-card)',
                            color: previewPage === 0 ? 'var(--text-muted)' : 'var(--text-primary)',
                            fontSize: '11px',
                            cursor: previewPage === 0 ? 'not-allowed' : 'pointer',
                          }}
                        >
                          ◀ Sebelumnya
                        </button>
                        <button
                          type="button"
                          disabled={(previewPage + 1) * PREVIEW_PAGE_SIZE >= previewTotalMatched}
                          onClick={() => setPreviewPage((p) => p + 1)}
                          style={{
                            padding: '4px 8px',
                            borderRadius: '5px',
                            border: '1px solid var(--border-strong)',
                            backgroundColor: 'var(--bg-card)',
                            color:
                              (previewPage + 1) * PREVIEW_PAGE_SIZE >= previewTotalMatched
                                ? 'var(--text-muted)'
                                : 'var(--text-primary)',
                            fontSize: '11px',
                            cursor:
                              (previewPage + 1) * PREVIEW_PAGE_SIZE >= previewTotalMatched
                                ? 'not-allowed'
                                : 'pointer',
                          }}
                        >
                          Berikutnya ▶
                        </button>
                      </div>
                    </div>
                  </div>

                  <div
                    style={{
                      maxHeight: '290px',
                      overflowY: 'auto',
                      overflowX: 'auto',
                      borderRadius: '6px',
                      border: '1px solid var(--border-light)',
                      backgroundColor: 'var(--bg-card)',
                    }}
                  >
                    <table
                      style={{
                        width: '100%',
                        borderCollapse: 'collapse',
                        fontSize: '11.5px',
                        textAlign: 'left',
                      }}
                    >
                      <thead>
                        <tr style={{ backgroundColor: 'var(--bg-muted)', position: 'sticky', top: 0, zIndex: 2 }}>
                          <th
                            style={{
                              padding: '7px 10px',
                              color: 'var(--text-muted)',
                              borderBottom: '1px solid var(--border-light)',
                              borderRight: '1px solid var(--border-light)',
                              width: '46px',
                              textAlign: 'right',
                            }}
                          >
                            #
                          </th>
                          {primarySchema.columns.map((col) => {
                            const isSorted = previewSortCol === col.name;
                            return (
                              <th
                                key={col.name}
                                onClick={() => handleTogglePreviewSort(col.name)}
                                style={{
                                  padding: '7px 10px',
                                  color: isSorted ? '#2563eb' : 'var(--text-secondary)',
                                  borderBottom: '1px solid var(--border-light)',
                                  fontWeight: 600,
                                  whiteSpace: 'nowrap',
                                  cursor: 'pointer',
                                  userSelect: 'none',
                                }}
                                title="Klik untuk mengurutkan kolom ini"
                              >
                                {col.name}{' '}
                                <span style={{ fontSize: '9.5px', opacity: isSorted ? 1 : 0.4 }}>
                                  {isSorted ? (previewSortDir === 'asc' ? '▲' : '▼') : '⇅'}
                                </span>
                              </th>
                            );
                          })}
                        </tr>
                      </thead>
                      <tbody>
                        {previewRows.map((row, rIdx) => {
                          const rowNumber = previewPage * PREVIEW_PAGE_SIZE + rIdx + 1;
                          return (
                            <tr
                              key={rowNumber}
                              style={{
                                borderTop: '1px solid var(--border-subtle)',
                                backgroundColor: rIdx % 2 === 0 ? 'var(--bg-card)' : 'var(--bg-muted)',
                              }}
                            >
                              <td
                                style={{
                                  padding: '6px 10px',
                                  color: 'var(--text-muted)',
                                  borderRight: '1px solid var(--border-subtle)',
                                  textAlign: 'right',
                                  fontVariantNumeric: 'tabular-nums',
                                }}
                              >
                                {rowNumber}
                              </td>
                              {primarySchema.columns.map((col) => {
                                const val = row[col.name];
                                const isNull = val === null || val === undefined || val === '';
                                return (
                                  <td
                                    key={col.name}
                                    style={{
                                      padding: '6px 10px',
                                      color: isNull ? 'var(--badge-amber-text)' : 'var(--text-body)',
                                      fontStyle: isNull ? 'italic' : 'normal',
                                      whiteSpace: 'nowrap',
                                      fontVariantNumeric:
                                        typeof val === 'number' ? 'tabular-nums' : 'normal',
                                    }}
                                  >
                                    {isNull
                                      ? '(kosong)'
                                      : typeof val === 'number'
                                        ? Number.isInteger(val)
                                          ? val.toLocaleString()
                                          : val.toLocaleString(undefined, { maximumFractionDigits: 4 })
                                        : String(val)}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Expandable Column Dictionary */}
              {showSchemaExplorer && primarySchema && (
                <div
                  style={{
                    marginTop: '14px',
                    paddingTop: '12px',
                    borderTop: '1px solid var(--border-light)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: '8px',
                      gap: '8px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                      Kamus Kolom & Statistik Dasar
                    </span>
                    <input
                      type="text"
                      value={columnSearch}
                      onChange={(e) => setColumnSearch(e.target.value)}
                      placeholder="Cari nama kolom..."
                      style={{
                        padding: '4px 9px',
                        borderRadius: '6px',
                        border: '1px solid var(--border-strong)',
                        backgroundColor: 'var(--bg-card)',
                        color: 'var(--text-primary)',
                        fontSize: '11.5px',
                        width: '210px',
                        outline: 'none',
                      }}
                    />
                  </div>

                  <div
                    style={{
                      maxHeight: '220px',
                      overflowY: 'auto',
                      borderRadius: '6px',
                      border: '1px solid var(--border-light)',
                      backgroundColor: 'var(--bg-card)',
                    }}
                  >
                    <table
                      style={{
                        width: '100%',
                        borderCollapse: 'collapse',
                        fontSize: '11.5px',
                        textAlign: 'left',
                      }}
                    >
                      <thead>
                        <tr style={{ backgroundColor: 'var(--bg-muted)', position: 'sticky', top: 0 }}>
                          <th style={{ padding: '7px 10px', color: 'var(--text-secondary)', borderBottom: '1px solid var(--border-light)' }}>Nama Kolom</th>
                          <th style={{ padding: '7px 10px', color: 'var(--text-secondary)', borderBottom: '1px solid var(--border-light)' }}>Tipe</th>
                          <th style={{ padding: '7px 10px', color: 'var(--text-secondary)', borderBottom: '1px solid var(--border-light)' }}>Kosong</th>
                          <th style={{ padding: '7px 10px', color: 'var(--text-secondary)', borderBottom: '1px solid var(--border-light)' }}>Nilai Unik</th>
                          <th style={{ padding: '7px 10px', color: 'var(--text-secondary)', borderBottom: '1px solid var(--border-light)' }}>
                            Ringkasan Nilai
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredColumns.map((col) => (
                          <tr
                            key={col.name}
                            style={{ borderTop: '1px solid var(--border-subtle)' }}
                          >
                            <td style={{ padding: '6px 10px', fontWeight: 600, color: 'var(--text-primary)' }}>
                              {col.name}
                            </td>
                            <td
                              style={{
                                padding: '6px 10px',
                                color: '#2563eb',
                                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                                fontSize: '11px',
                              }}
                            >
                              {col.type}
                            </td>
                            <td
                              style={{
                                padding: '6px 10px',
                                color: col.nullCount > 0 ? 'var(--badge-amber-text)' : 'var(--badge-green-text)',
                              }}
                            >
                              {col.nullCount > 0 ? col.nullCount.toLocaleString() : '0'}
                            </td>
                            <td style={{ padding: '6px 10px', color: 'var(--text-secondary)' }}>
                              {col.distinctCount.toLocaleString()}
                            </td>
                            <td style={{ padding: '6px 10px', color: 'var(--text-secondary)' }}>
                              {col.mean !== null
                                ? `Rata-rata: ${col.mean} | Median: ${col.median} | Rentang: ${String(col.min)} s/d ${String(col.max)}`
                                : col.topCategories && col.topCategories.length > 0
                                  ? col.topCategories
                                      .slice(0, 4)
                                      .map((cat) => `${String(cat.value)} (${cat.percentage}%)`)
                                      .join(', ')
                                  : `Contoh: ${col.sample.slice(0, 3).map(String).join(', ')}`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {messages.length === 0 ? (
            <div
              style={{
                maxWidth: '760px',
                margin: '16px auto 0 auto',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                textAlign: 'center',
              }}
            >
              {tables.length === 0 ? (
                <div
                  style={{
                    boxSizing: 'border-box',
                    padding: '26px 20px',
                    borderRadius: '10px',
                    border: '1px dashed var(--border-strong)',
                    backgroundColor: 'var(--bg-card)',
                    width: '100%',
                  }}
                >
                  <input
                    ref={emptyFileInputRef}
                    type="file"
                    accept=".csv,.tsv,.xlsx,.xls,.parquet,.json,.jsonl,.ndjson"
                    multiple
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const selected = e.target.files;
                      if (!selected || selected.length === 0) return;
                      const pickerFiles = Array.from(selected);
                      e.target.value = '';
                      void (async () => {
                        for (let i = 0; i < pickerFiles.length; i += 1) {
                          const file = pickerFiles[i];
                          if (file) {
                            await (i === 0 ? uploadFile(file) : appendUploadFile(file));
                          }
                        }
                      })();
                    }}
                  />

                  <div
                    style={{
                      display: 'inline-block',
                      padding: '3px 10px',
                      borderRadius: '999px',
                      backgroundColor: 'var(--badge-blue-bg)',
                      color: 'var(--badge-blue-text)',
                      fontSize: '11px',
                      fontWeight: 600,
                      marginBottom: '10px',
                    }}
                  >
                    {lang === 'en' ? 'Local & Verified Data Analytics' : 'Analisis Data Lokal & Terverifikasi'}
                  </div>
                  <div
                    style={{
                      fontSize: '20px',
                      fontWeight: 700,
                      color: 'var(--text-primary)',
                      letterSpacing: '-0.02em',
                    }}
                  >
                    {lang === 'en'
                      ? 'Analyze Excel & CSV Faster, Accurately, and Privately'
                      : 'Analisis Excel & CSV Lebih Cepat, Akurat, dan Privat'}
                  </div>
                  <div
                    style={{
                      fontSize: '13px',
                      marginTop: '8px',
                      color: 'var(--text-muted)',
                      maxWidth: '540px',
                      marginInline: 'auto',
                      lineHeight: 1.55,
                    }}
                  >
                    {lang === 'en'
                      ? 'Drop your Excel (.xlsx) or CSV file here. All rows are processed locally in your browser with automated number verification.'
                      : 'Tarik berkas Excel (.xlsx) atau CSV langsung ke sini. Seluruh baris data diproses lokal di browser Anda dengan verifikasi angka otomatis.'}
                  </div>

                  <div
                    style={{
                      marginTop: '18px',
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                      gap: '10px',
                      textAlign: 'left',
                    }}
                  >
                    <div
                      style={{
                        padding: '10px 12px',
                        borderRadius: '8px',
                        backgroundColor: 'var(--bg-muted)',
                        border: '1px solid var(--border-light)',
                      }}
                    >
                      <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)' }}>
                        {lang === 'en' ? '100% Private in Browser' : '100% Privat di Browser'}
                      </div>
                      <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                        {lang === 'en'
                          ? 'Raw dataset rows are never sent to external servers.'
                          : 'Baris data mentah tidak pernah dikirim ke server luar.'}
                      </div>
                    </div>
                    <div
                      style={{
                        padding: '10px 12px',
                        borderRadius: '8px',
                        backgroundColor: 'var(--bg-muted)',
                        border: '1px solid var(--border-light)',
                      }}
                    >
                      <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)' }}>
                        {lang === 'en' ? 'Auto Number Verification' : 'Verifikasi Angka Otomatis'}
                      </div>
                      <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                        {lang === 'en'
                          ? 'Every reported figure is cross-checked against local DuckDB.'
                          : 'Setiap angka laporan dicek ulang ke database lokal.'}
                      </div>
                    </div>
                    <div
                      style={{
                        padding: '10px 12px',
                        borderRadius: '8px',
                        backgroundColor: 'var(--bg-muted)',
                        border: '1px solid var(--border-light)',
                      }}
                    >
                      <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)' }}>
                        {lang === 'en' ? '1-Click Data Cleaning' : 'Rapikan Data 1 Klik'}
                      </div>
                      <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                        {lang === 'en'
                          ? 'Remove duplicates, impute missing cells, and export clean data.'
                          : 'Hapus duplikat, isi sel kosong, dan unduh hasil bersih.'}
                      </div>
                    </div>
                  </div>

                  <div
                    style={{
                      marginTop: '18px',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '10px',
                    }}
                  >
                    <button
                      type="button"
                      disabled={!isDbReady || isUploading}
                      onClick={() => emptyFileInputRef.current?.click()}
                      style={{
                        padding: '9px 18px',
                        borderRadius: '7px',
                        border: '1px solid #2563eb',
                        backgroundColor: '#2563eb',
                        color: '#ffffff',
                        fontSize: '13px',
                        fontWeight: 600,
                        cursor:
                          !isDbReady || isUploading ? 'not-allowed' : 'pointer',
                        opacity: !isDbReady || isUploading ? 0.65 : 1,
                      }}
                    >
                      {isUploading
                        ? lang === 'en'
                          ? 'Loading Table...'
                          : 'Memuat Tabel...'
                        : lang === 'en'
                          ? 'Choose Excel / CSV / Parquet / JSON'
                          : 'Pilih Excel / CSV / Parquet / JSON'}
                    </button>

                    {savedSessionLabel && (
                      <div
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '8px',
                          flexWrap: 'wrap',
                        }}
                      >
                        <button
                          type="button"
                          disabled={!isDbReady || isUploading}
                          onClick={() => {
                            void restoreLocalWorkspace();
                          }}
                          style={{
                            padding: '7px 14px',
                            borderRadius: '7px',
                            border: '1px solid var(--border-strong)',
                            backgroundColor: 'var(--bg-subtle)',
                            color: 'var(--text-primary)',
                            fontSize: '12px',
                            fontWeight: 500,
                            cursor:
                              !isDbReady || isUploading ? 'not-allowed' : 'pointer',
                            opacity: !isDbReady || isUploading ? 0.65 : 1,
                          }}
                          title={
                            lang === 'en'
                              ? 'Restore files and conversation history from your previous browser session'
                              : 'Kembalikan berkas dan riwayat percakapan dari sesi sebelumnya yang tersimpan di browser ini'
                          }
                        >
                          {t.heroRestoreBtn} ({savedSessionLabel})
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            purgeSavedSession();
                            setRestoreNotice('');
                          }}
                          style={{
                            padding: '5px 8px',
                            borderRadius: '6px',
                            border: 'none',
                            backgroundColor: 'transparent',
                            color: 'var(--text-muted)',
                            fontSize: '11.5px',
                            cursor: 'pointer',
                            textDecoration: 'underline',
                          }}
                          title={
                            lang === 'en'
                              ? 'Permanently delete saved session copy from this browser'
                              : 'Hapus permanen salinan sesi terakhir dari penyimpanan browser perangkat ini'
                          }
                        >
                          {lang === 'en' ? 'Clear history' : 'Hapus riwayat'}
                        </button>
                      </div>
                    )}
                  </div>
                  {restoreNotice && (
                    <div style={{ marginTop: '8px', fontSize: '11.5px', color: 'var(--badge-blue-text)' }}>
                      {restoreNotice}
                    </div>
                  )}

                  <div
                    style={{
                      marginTop: '14px',
                      fontSize: '11.5px',
                      color: 'var(--text-muted)',
                    }}
                  >
                    {!isDbReady
                      ? t.heroEngineLoading
                      : lang === 'en'
                        ? 'All rows are processed locally in your browser without server storage.'
                        : 'Seluruh baris data diproses lokal di browser perangkat Anda tanpa disimpan ke server.'}{' '}
                    ·{' '}
                    <a
                      href="/privacy.html"
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ color: 'var(--text-secondary)', textDecoration: 'underline' }}
                    >
                      {t.privacyLink}
                    </a>
                  </div>
                </div>
              ) : (
                <>
                  <div
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      fontSize: '12.5px',
                      fontWeight: 600,
                      color: 'var(--text-secondary)',
                      marginBottom: '10px',
                    }}
                  >
                    Pilih jenis analisis cepat atau tulis pertanyaan di bawah:
                  </div>

                  {schemaSuggestions.length > 0 && (
                    <div
                      style={{
                        width: '100%',
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                        gap: '10px',
                      }}
                    >
                      {schemaSuggestions.map((promptText, idx) => {
                        const item = parseSuggestionBadge(promptText);
                        return (
                          <button
                            key={idx}
                            type="button"
                            disabled={!canChat}
                            onClick={() => {
                              isNearBottomRef.current = true;
                              void sendMessage(item.fullPrompt);
                            }}
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'flex-start',
                              justifyContent: 'space-between',
                              gap: '6px',
                              width: '100%',
                              padding: '12px 14px',
                              borderRadius: '8px',
                              border: '1px solid var(--border-light)',
                              backgroundColor: 'var(--bg-card)',
                              color: 'var(--text-primary)',
                              fontSize: '12.5px',
                              textAlign: 'left',
                              cursor: canChat ? 'pointer' : 'not-allowed',
                              boxShadow: '0 1px 2px rgba(15, 23, 42, 0.03)',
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
                                  padding: '2px 7px',
                                  borderRadius: '4px',
                                  backgroundColor: item.badgeBg,
                                  color: item.badgeColor,
                                  fontSize: '11px',
                                  fontWeight: 600,
                                }}
                              >
                                {item.category}
                              </span>
                              <span style={{ color: 'var(--text-muted)', fontSize: '13px' }}>→</span>
                            </div>
                            <span style={{ lineHeight: 1.45, color: 'var(--text-secondary)' }}>
                              {item.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          ) : (
            <div style={{ paddingBottom: '28px' }}>
              {messages.map((msg) => (
                <MessageBubble
                  key={msg.id}
                  message={msg}
                  fallbackSuggestions={schemaSuggestions}
                  onSelectSuggestion={(promptText) => {
                    isNearBottomRef.current = true;
                    void sendMessage(promptText);
                  }}
                  canInteract={canChat}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {showScrollToBottom && (
        <button
          type="button"
          onClick={scrollToBottom}
          title="Ke bagian paling bawah"
          style={{
            position: 'absolute',
            bottom: '128px',
            left: '50%',
            transform: 'translateX(-50%)',
            width: '32px',
            height: '32px',
            borderRadius: '999px',
            border: '1px solid var(--border-strong)',
            backgroundColor: 'var(--bg-card)',
            color: 'var(--text-secondary)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            boxShadow: '0 4px 12px rgba(15, 23, 42, 0.1)',
            zIndex: 20,
          }}
        >
          ↓
        </button>
      )}

      <ChatInput
        onSend={async (text) => {
          isNearBottomRef.current = true;
          await sendMessage(text);
        }}
        onStop={abortGeneration}
        disabled={!canChat}
        isStreaming={isStreaming}
      />
    </div>
  );
}
