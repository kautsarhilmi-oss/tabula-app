import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { runAgentTurn } from '../core/agent/runAgentTurn';
import { buildStandardizedBenchmarkSuite } from '../core/agent/systemPrompt';
import {
  buildBenchmarkRows,
  computeTurnTelemetry,
  createTraceBuffer,
  formatBenchmarkRowsAsCsv,
  formatReproducibleMarkdownReport,
  type TraceBuffer,
} from '../core/agent/trace';
import { STORAGE_KEYS, type DeepSeekModelOptionId } from '../core/constants';
import { loadStoredLanguage } from '../core/i18n/translations';
import {
  loadStoredApiKey,
  loadStoredModelId,
  saveStoredApiKey,
  saveStoredModelId,
} from '../core/deepseek/client';
import { closeDuckDB } from '../core/duckdb/closeDuckDB';
import {
  clearDerivedColumnAuditLog,
  getDerivedColumnAuditLog,
} from '../core/duckdb/addColumns';
import { executeAutoJoinTables, type SqlJoinType } from '../core/duckdb/advancedAnalytics';
import {
  cleanTableAutomatically,
  dropTableCleanBackup,
  hasTableCleanBackup,
  restoreTableFromBackup,
  type AutoCleanResult,
} from '../core/duckdb/cleanTable';
import { ingestCSV, quoteIdent, sanitizeIdentifier } from '../core/duckdb/ingestCSV';
import { ingestExcel } from '../core/duckdb/ingestExcel';
import { ingestStructuredFile } from '../core/duckdb/ingestStructured';
import {
  clearInMemoryFilesOnly,
  clearRememberedFilesInMemory,
  getPersistedSessionFileNames,
  getRememberedFilesInMemory,
  initDuckDB,
  rememberUploadedFileInMemory,
  restoreRememberedFiles,
} from '../core/duckdb/initDuckDB';
import type { DashboardConfig, WorkspaceBranding } from '../core/bi/dashboardEngine';
import {
  createNewSessionId,
  deleteSavedChatSession,
  exportHistoryBackupJson,
  importHistoryBackupJson,
  listSavedChatSessions,
  loadSavedChatSession,
  renameSavedChatSession,
  upsertSavedChatSession,
  type SavedChatSessionSummary,
} from '../core/session/historyStore';
import { listTables } from '../core/duckdb/listTables';
import { extractArrowRowsNormalized } from '../core/duckdb/runSQL';
import {
  createSampleCsvFile,
  resolveZeroTableIntent,
} from '../core/duckdb/sampleDataset';
import { extractPastedTabularFile } from '../core/parsing/detectPastedTable';
import {
  downloadChartsAsExcelWorkbook,
  downloadExcelWorkbook,
  excelColumnName,
  normalizeExcelSheetName,
  type ExcelExportCell,
  type ExcelExportSheet,
} from '../core/parsing/extractMermaidBlocks';
import { buildCleanReportDocumentHtml } from '../core/parsing/formatCleanReportHtml';
import { clearQualityAuditCache } from '../core/profiling/auditQuality';
import { clearProfileCache, profileTable } from '../core/profiling/profileTable';
import type {
  AblationConfig,
  ChatMessage,
  DuckDBSession,
  ExplainQueryPlanArgs,
  RunSqlArgs,
  TableSchema,
  TableSummaryInfo,
  ToolCallTrace,
  UploadMetadata,
  SessionSnapshot,
} from '../core/types';

function readStoredSnapshotLabel(): string | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SESSION_SNAPSHOT);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SessionSnapshot | null;
    if (!parsed || parsed.version !== 1) return null;
    if (parsed.uploadMetadata?.fileName) {
      return parsed.uploadMetadata.fileName;
    }
    const msgCount = Array.isArray(parsed.messages) ? parsed.messages.length : 0;
    if (msgCount > 0) {
      return `${Math.ceil(msgCount / 2)} percakapan analisis`;
    }
    if (parsed.notes?.trim()) {
      return 'Catatan sesi terakhir';
    }
    return null;
  } catch {
    return null;
  }
}

export interface SessionContextValue {
  dbSession: DuckDBSession | null;
  isDbReady: boolean;
  dbInitError: string | null;
  uploadMetadata: UploadMetadata | null;
  tables: TableSummaryInfo[];
  tableSchemas: TableSchema[];
  isUploading: boolean;
  uploadProgressLabel: string | null;
  uploadError: string | null;
  messages: ChatMessage[];
  isStreaming: boolean;
  queuedPrompts: string[];
  removeQueuedPrompt: (index: number) => void;
  clearQueuedPrompts: () => void;
  isRunningBenchmarkSuite: boolean;
  benchmarkProgressLabel: string | null;
  traces: ToolCallTrace[];
  hasExportedTrace: boolean;
  apiKeyOverride: string;
  setApiKeyOverride: (key: string) => void;
  selectedModel: DeepSeekModelOptionId;
  setSelectedModel: (model: DeepSeekModelOptionId) => void;
  ablationConfig: AblationConfig;
  setAblationConfig: React.Dispatch<React.SetStateAction<AblationConfig>>;
  uploadFile: (file: File, append?: boolean) => Promise<void>;
  appendUploadFile: (file: File) => Promise<void>;
  importPublicCsv: (sourceUrl: string) => Promise<void>;
  loadSampleDataset: () => Promise<void>;
  runDefenseDemoTour: () => Promise<void>;
  isCleaningTable: boolean;
  canUndoClean: boolean;
  lastCleanResult: AutoCleanResult | null;
  autoCleanActiveTable: () => Promise<AutoCleanResult | null>;
  undoAutoCleanTable: () => Promise<void>;
  joinTablesInDb: (
    leftTable: string,
    rightTable: string,
    joinCol: string,
    rightJoinCol?: string,
    joinType?: SqlJoinType
  ) => Promise<string | null>;
  removeTable: (tableName?: string) => Promise<void>;
  downloadTableCsv: (tableName?: string) => Promise<void>;
  downloadTableParquet: (tableName?: string) => Promise<void>;
  downloadTableWithChartsExcel: (tableName?: string, chartCodes?: string[]) => Promise<void>;
  downloadAllTablesExcel: () => Promise<void>;
  sendMessage: (content: string) => Promise<void>;
  runAutomatedBenchmarkSuite: () => Promise<void>;
  abortGeneration: () => void;
  exportTraceJson: () => void;
  exportBenchmarkCsv: () => void;
  exportReproducibleMarkdown: () => void;
  exportReproducibleDoc: () => void;
  exportResultsPdf: () => void;
  sessionNotes: string;
  setSessionNotes: (notes: string) => void;
  savedSessionLabel: string | null;
  restoreSession: () => Promise<boolean>;
  purgeSavedSession: () => void;
  deleteSession: () => Promise<void>;
  activeSessionId: string;
  savedSessions: SavedChatSessionSummary[];
  isLoadingHistorySession: boolean;
  startNewChat: () => Promise<void>;
  openSavedSession: (sessionId: string) => Promise<boolean>;
  renameHistorySession: (sessionId: string, newTitle: string) => Promise<void>;
  deleteHistorySession: (sessionId: string) => Promise<void>;
  sessionDashboardConfig: DashboardConfig | null;
  sessionBranding: WorkspaceBranding | null;
  syncSessionDashboard: (config: DashboardConfig | null, branding?: WorkspaceBranding | null) => void;
  exportAllHistoryBackup: () => Promise<number>;
  importAllHistoryBackup: (jsonText: string) => Promise<{ importedCount: number; error?: string }>;
  refreshTablesFromDb: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export interface SessionProviderProps {
  children: React.ReactNode;
}

export function SessionProvider({ children }: SessionProviderProps): React.ReactElement {
  const [dbSession, setDbSession] = useState<DuckDBSession | null>(null);
  const [isDbReady, setIsDbReady] = useState<boolean>(false);
  const [dbInitError, setDbInitError] = useState<string | null>(null);

  const [uploadMetadata, setUploadMetadata] = useState<UploadMetadata | null>(null);
  const [tables, setTables] = useState<TableSummaryInfo[]>([]);
  const [tableSchemas, setTableSchemas] = useState<TableSchema[]>([]);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [uploadProgressLabel, setUploadProgressLabel] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isCleaningTable, setIsCleaningTable] = useState<boolean>(false);
  const [canUndoClean, setCanUndoClean] = useState<boolean>(false);
  const [lastCleanResult, setLastCleanResult] = useState<AutoCleanResult | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [queuedPrompts, setQueuedPrompts] = useState<string[]>([]);
  const [isRunningBenchmarkSuite, setIsRunningBenchmarkSuite] = useState<boolean>(false);
  const [benchmarkProgressLabel, setBenchmarkProgressLabel] = useState<string | null>(null);
  const [traces, setTraces] = useState<ToolCallTrace[]>([]);
  const [hasExportedTrace, setHasExportedTrace] = useState<boolean>(false);
  const [sessionNotes, setSessionNotesState] = useState<string>(() => {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSION_SNAPSHOT) ?? 'null')?.notes ?? ''; } catch { return ''; }
  });

  const [apiKeyOverride, setApiKeyState] = useState<string>(() => loadStoredApiKey());
  const [selectedModel, setSelectedModelState] = useState<DeepSeekModelOptionId>(() =>
    loadStoredModelId()
  );
  const [ablationConfig, setAblationConfig] = useState<AblationConfig>({
    statisticalSketching: true,
    selfHealingSQL: true,
    closedLoopFaithfulness: true,
  });
  const [sessionEpoch, setSessionEpoch] = useState<number>(0);

  const traceBufferRef = useRef<TraceBuffer>(createTraceBuffer());
  const abortControllerRef = useRef<AbortController | null>(null);
  const benchmarkAbortRef = useRef<boolean>(false);
  const promptQueueRef = useRef<string[]>([]);
  const isProcessingQueueRef = useRef<boolean>(false);
  const dbSessionRef = useRef<DuckDBSession | null>(null);
  const messagesRef = useRef<ChatMessage[]>([]);
  messagesRef.current = messages;

  const [activeSessionId, setActiveSessionId] = useState<string>(() => createNewSessionId());
  const activeSessionIdRef = useRef<string>(activeSessionId);
  activeSessionIdRef.current = activeSessionId;
  const [savedSessions, setSavedSessions] = useState<SavedChatSessionSummary[]>([]);
  const [isLoadingHistorySession, setIsLoadingHistorySession] = useState<boolean>(false);
  const [sessionDashboardConfig, setSessionDashboardConfig] = useState<DashboardConfig | null>(null);
  const [sessionBranding, setSessionBranding] = useState<WorkspaceBranding | null>(null);
  const sessionDashboardRef = useRef<DashboardConfig | null>(null);
  sessionDashboardRef.current = sessionDashboardConfig;
  const sessionBrandingRef = useRef<WorkspaceBranding | null>(null);
  sessionBrandingRef.current = sessionBranding;

  const syncSessionDashboard = useCallback(
    (config: DashboardConfig | null, branding?: WorkspaceBranding | null): void => {
      setSessionDashboardConfig(config);
      if (branding !== undefined) {
        setSessionBranding(branding);
      }
    },
    []
  );

  const [savedSessionLabel, setSavedSessionLabel] = useState<string | null>(() =>
    readStoredSnapshotLabel()
  );

  const setSessionNotes = useCallback((notes: string): void => setSessionNotesState(notes), []);

  const refreshSavedSessions = useCallback(async (): Promise<void> => {
    const list = await listSavedChatSessions();
    setSavedSessions(list);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void listSavedChatSessions().then((list) => {
      if (!cancelled) {
        setSavedSessions(list);
      }
    });
    void getPersistedSessionFileNames().then((names) => {
      if (!cancelled && names.length > 0) {
        setSavedSessionLabel((prev) => prev ?? names.join(', '));
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const completedMessages = messages.filter((message) => !message.isStreaming);
    const hasMeaningfulData =
      completedMessages.length > 0 ||
      uploadMetadata !== null ||
      sessionNotes.trim().length > 0 ||
      sessionDashboardConfig !== null;
    if (!hasMeaningfulData) {
      // Never overwrite a previously saved session with an empty mount/reset state!
      return;
    }
    try {
      const snapshot: SessionSnapshot = {
        version: 1,
        savedAt: new Date().toISOString(),
        messages: completedMessages,
        notes: sessionNotes,
        uploadMetadata,
      };
      localStorage.setItem(STORAGE_KEYS.SESSION_SNAPSHOT, JSON.stringify(snapshot));
      setSavedSessionLabel(
        uploadMetadata?.fileName ??
          (completedMessages.length > 0
            ? `${Math.ceil(completedMessages.length / 2)} percakapan analisis`
            : 'Catatan sesi terakhir')
      );
    } catch {
      // Local history is best-effort and never interrupts analysis.
    }

    const sessionIdToSave = activeSessionIdRef.current;
    const filesInRam = getRememberedFilesInMemory();
    const timer = window.setTimeout(() => {
      void upsertSavedChatSession({
        id: sessionIdToSave,
        messages: completedMessages,
        notes: sessionNotes,
        uploadMetadata,
        files: filesInRam,
        dashboardConfig: sessionDashboardRef.current,
        branding: sessionBrandingRef.current,
      }).then(() => refreshSavedSessions());
    }, 180);

    return () => window.clearTimeout(timer);
  }, [
    messages,
    refreshSavedSessions,
    sessionBranding,
    sessionDashboardConfig,
    sessionNotes,
    tables.length,
    uploadMetadata,
  ]);

  const purgeSavedSession = useCallback((): void => {
    try {
      localStorage.removeItem(STORAGE_KEYS.SESSION_SNAPSHOT);
    } catch {
      // ignore storage error
    }
    clearRememberedFilesInMemory();
    setSavedSessionLabel(null);
  }, []);

  const restoreSession = useCallback(async (): Promise<boolean> => {
    let snapshot: SessionSnapshot | null = null;
    try { snapshot = JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSION_SNAPSHOT) ?? 'null') as SessionSnapshot | null; } catch { return false; }
    const storedFiles = await restoreRememberedFiles();
    const hasSnapshot = Boolean(snapshot && snapshot.version === 1 && Array.isArray(snapshot.messages) && (snapshot.messages.length > 0 || snapshot.notes || snapshot.uploadMetadata));
    if (!hasSnapshot && storedFiles.length === 0) return false;
    if (snapshot && snapshot.version === 1 && Array.isArray(snapshot.messages)) {
      const restoredMessages = snapshot.messages.filter((message) => message && (message.role === 'user' || message.role === 'assistant') && typeof message.content === 'string' && !message.isStreaming);
      setMessages(restoredMessages);
      messagesRef.current = restoredMessages;
      setSessionNotesState(typeof snapshot.notes === 'string' ? snapshot.notes : '');
    }
    if (storedFiles.length > 0 && dbSessionRef.current) {
      const existing = await listTables(dbSessionRef.current);
      for (const table of existing) await dbSessionRef.current.conn.query(`DROP TABLE IF EXISTS ${quoteIdent(table.tableName)};`);
      for (const [index, file] of storedFiles.entries()) {
        const lower = file.name.toLowerCase();
        const prefix = index > 0 ? `${sanitizeIdentifier(file.name)}_restored_${index}_` : '';
        if (lower.endsWith('.csv') || lower.endsWith('.tsv')) {
          await ingestCSV(dbSessionRef.current, file, `${sanitizeIdentifier(file.name)}${prefix ? `_restored_${index}` : ''}`);
        } else if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
          await ingestExcel(dbSessionRef.current, file, prefix);
        } else if (lower.endsWith('.parquet') || lower.endsWith('.json') || lower.endsWith('.jsonl') || lower.endsWith('.ndjson')) {
          await ingestStructuredFile(dbSessionRef.current, file, `${sanitizeIdentifier(file.name)}${prefix ? `_restored_${index}` : ''}`);
        }
      }
      const restoredTables = await listTables(dbSessionRef.current);
      setTables(restoredTables);
      setTableSchemas(await Promise.all(restoredTables.map((table) => profileTable(dbSessionRef.current!, table.tableName))));
      const restoredFileSize = storedFiles.reduce((total, file) => total + file.size, 0);
      const restoredDigests = await Promise.all(storedFiles.map(async (file) => {
        const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
        return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
      }));
      setUploadMetadata(snapshot?.uploadMetadata ? { ...snapshot.uploadMetadata, tables: restoredTables } : { fileName: storedFiles.map((file) => file.name).join(', '), fileSize: restoredFileSize, sha256: restoredDigests.join(':'), uploadedAt: new Date().toISOString(), tables: restoredTables });
    }
    return true;
  }, []);

  const removeQueuedPrompt = useCallback((index: number): void => {
    promptQueueRef.current = promptQueueRef.current.filter((_, idx) => idx !== index);
    setQueuedPrompts([...promptQueueRef.current]);
  }, []);

  const clearQueuedPrompts = useCallback((): void => {
    promptQueueRef.current = [];
    setQueuedPrompts([]);
  }, []);

  const setApiKeyOverride = useCallback((key: string): void => {
    setApiKeyState(key);
    saveStoredApiKey(key);
  }, []);

  const setSelectedModel = useCallback((model: DeepSeekModelOptionId): void => {
    setSelectedModelState(model);
    saveStoredModelId(model);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setIsDbReady(false);
    setDbInitError(null);

    initDuckDB()
      .then(async (session) => {
        if (cancelled) {
          return;
        }
        dbSessionRef.current = session;
        setDbSession(session);

        const existingTables = await listTables(session);
        if (!cancelled && existingTables.length > 0) {
          setTables(existingTables);
          setUploadMetadata((prev) =>
            prev ?? {
              fileName: existingTables.map((t) => t.tableName).join(', '),
              fileSize: 0,
              sha256: '',
              uploadedAt: new Date().toISOString(),
              tables: existingTables,
            }
          );
        }

        if (!cancelled) {
          setIsDbReady(true);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) {
          return;
        }
        const message = err instanceof Error ? err.message : String(err);
        setDbInitError(message);
      });

    return () => {
      cancelled = true;
    };
  }, [sessionEpoch]);

  useEffect(() => {
    if (!dbSession || tables.length === 0) {
      setTableSchemas([]);
      return;
    }

    let cancelled = false;

    async function loadSchemas(currentSession: DuckDBSession): Promise<void> {
      try {
        const profiles: TableSchema[] = [];
        for (const t of tables) {
          const schema = await profileTable(currentSession, t.tableName);
          if (cancelled) {
            return;
          }
          profiles.push(schema);
        }
        const firstTable = tables[0]?.tableName;
        const backupExists = firstTable
          ? await hasTableCleanBackup(currentSession, firstTable)
          : false;
        if (!cancelled) {
          setTableSchemas(profiles);
          setCanUndoClean(backupExists);
        }
      } catch {
        // Ignore background refresh error if session was closed
      }
    }

    void loadSchemas(dbSession);

    return () => {
      cancelled = true;
    };
  }, [dbSession, tables]);

  const uploadFile = useCallback(
    async (file: File, append = false): Promise<void> => {
      if (!dbSession) {
        setUploadError('Data engine is still starting up, please wait a moment...');
        return;
      }

      setIsUploading(true);
      setUploadProgressLabel(`Memuat ${file.name}...`);
      setUploadError(null);

      try {
        const lowerName = file.name.toLowerCase();
        const isCsvOrTsv = lowerName.endsWith('.csv') || lowerName.endsWith('.tsv');
        const isExcel = lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls');
        const isStructured =
          lowerName.endsWith('.parquet') ||
          lowerName.endsWith('.json') ||
          lowerName.endsWith('.jsonl') ||
          lowerName.endsWith('.ndjson');
        if (!isCsvOrTsv && !isExcel && !isStructured) {
          throw new Error(
            'Format tidak didukung. Pilih berkas CSV, TSV, Excel (.xlsx/.xls), Parquet (.parquet), atau JSON (.json/.ndjson).'
          );
        }
        if (!append) {
          const existing = await listTables(dbSession);
          for (const table of existing) {
            await dbSession.conn.query(`DROP TABLE IF EXISTS ${quoteIdent(table.tableName)};`);
          }
        }
        const uniquePrefix = append
          ? `${sanitizeIdentifier(file.name)}_${Date.now()}_`
          : '';
        if (isCsvOrTsv) {
          await ingestCSV(
            dbSession,
            file,
            append ? sanitizeIdentifier(`${uniquePrefix}${file.name}`) : undefined
          );
        } else if (isExcel) {
          await ingestExcel(dbSession, file, uniquePrefix, (label) => {
            setUploadProgressLabel(label);
          });
        } else {
          await ingestStructuredFile(
            dbSession,
            file,
            append ? sanitizeIdentifier(`${uniquePrefix}${file.name}`) : undefined
          );
        }

        rememberUploadedFileInMemory(file, undefined, !append);
        const fileDigest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
        const sha256 = Array.from(new Uint8Array(fileDigest), (byte) =>
          byte.toString(16).padStart(2, '0')
        ).join('');
        const combinedDigest = append && uploadMetadata?.sha256
          ? await crypto.subtle.digest(
              'SHA-256',
              new TextEncoder().encode(`${uploadMetadata.sha256}:${sha256}`)
            )
          : null;
        const sessionSha256 = combinedDigest
          ? Array.from(new Uint8Array(combinedDigest), (byte) => byte.toString(16).padStart(2, '0')).join('')
          : sha256;

        const allTables = await listTables(dbSession);
        for (const t of allTables) {
          await dropTableCleanBackup(dbSession, t.tableName);
        }
        setCanUndoClean(false);
        setLastCleanResult(null);
        clearDerivedColumnAuditLog();
        setTables(allTables);
        setUploadMetadata((previous) => ({
          fileName: append && previous ? `${previous.fileName}, ${file.name}` : file.name,
          fileSize: append && previous ? previous.fileSize + file.size : file.size,
          sha256: sessionSha256,
          uploadedAt: new Date().toISOString(),
          tables: allTables,
          sources: append ? previous?.sources : undefined,
        }));
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        setUploadError(message);
      } finally {
        setIsUploading(false);
        setUploadProgressLabel(null);
      }
    },
    [dbSession, uploadMetadata]
  );

  const loadSampleDataset = useCallback(async (): Promise<void> => {
    const sampleFile = createSampleCsvFile();
    await uploadFile(sampleFile);
  }, [uploadFile]);

  const appendUploadFile = useCallback(async (file: File): Promise<void> => {
    await uploadFile(file, true);
  }, [uploadFile]);

  const importPublicCsv = useCallback(async (sourceUrl: string): Promise<void> => {
    let parsed: URL;
    try {
      parsed = new URL(sourceUrl.trim());
    } catch {
      setUploadError('Tautan sumber tidak valid.');
      return;
    }
    const host = parsed.hostname.toLowerCase();
    const bareHost = host.replace(/^\[|\]$/g, '');
    const ipv4 = bareHost.split('.').map(Number);
    const privateIpv4 = ipv4.length === 4 && ipv4.every((part) => Number.isInteger(part) && part >= 0 && part <= 255) &&
      (ipv4[0] === 0 || ipv4[0] === 10 || ipv4[0] === 127 || ipv4[0] >= 224 ||
       (ipv4[0] === 169 && ipv4[1] === 254) ||
       (ipv4[0] === 172 && ipv4[1] >= 16 && ipv4[1] <= 31) ||
       (ipv4[0] === 192 && ipv4[1] === 168));
    const localIpv6 = bareHost === '::1' || /^(fc|fd|fe80:)/i.test(bareHost);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password ||
        bareHost === 'localhost' || bareHost.endsWith('.localhost') || bareHost.endsWith('.local') ||
        privateIpv4 || localIpv6) {
      setUploadError('Gunakan tautan HTTPS publik tanpa kredensial dan bukan alamat lokal.');
      return;
    }
    try {
      const response = await fetch(parsed.href, { mode: 'cors', redirect: 'error' });
      if (!response.ok) throw new Error(`Server sumber menjawab ${response.status}.`);
      const length = Number(response.headers.get('content-length') ?? 0);
      if (length > 50 * 1024 * 1024) throw new Error('Sumber melebihi batas 50 MB.');
      const body = await response.text();
      if (body.length > 50 * 1024 * 1024) throw new Error('Sumber melebihi batas 50 MB.');
      const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
      if (!/\.((csv)|(tsv))($|[?#])/i.test(parsed.pathname + parsed.search) &&
          !contentType.includes('csv') && !contentType.includes('tab-separated-values')) {
        throw new Error('Tautan harus mengarah langsung ke berkas CSV atau TSV publik.');
      }
      const baseName = decodeURIComponent(parsed.pathname.split('/').pop() || 'sumber-publik.csv');
      const ext = /\.tsv$/i.test(baseName) ? '.tsv' : '.csv';
      const file = new File([body], baseName.includes('.') ? baseName : `${baseName}${ext}`, { type: contentType || 'text/csv' });
      const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
      const beforeNames = new Set(tables.map((table) => table.tableName));
      await uploadFile(file, true);
      const afterTables = dbSession ? await listTables(dbSession) : [];
      if (!afterTables.some((table) => !beforeNames.has(table.tableName))) {
        throw new Error('Berkas tidak berhasil dimuat sebagai tabel.');
      }
      setUploadMetadata((previous) => previous ? {
        ...previous,
        sources: [...(previous.sources ?? []), { name: file.name, url: parsed.href, fetchedAt: new Date().toISOString(), sha256 }],
      } : previous);
    } catch (error) {
      setUploadError(`Gagal mengambil sumber publik: ${error instanceof Error ? error.message : String(error)}. Sumber harus mengizinkan akses CORS.`);
    }
  }, [dbSession, tables, uploadFile]);

  const autoCleanActiveTable = useCallback(async (): Promise<AutoCleanResult | null> => {
    const activeSchema = tableSchemas[0];
    if (!dbSession || !activeSchema) {
      return null;
    }

    setIsCleaningTable(true);
    setUploadError(null);
    try {
      const result = await cleanTableAutomatically(dbSession, activeSchema);
      const updatedTables = await listTables(dbSession);
      const refreshedProfiles: TableSchema[] = [];
      for (const t of updatedTables) {
        refreshedProfiles.push(await profileTable(dbSession, t.tableName));
      }
      setTables(updatedTables);
      setTableSchemas(refreshedProfiles);
      setCanUndoClean(true);
      setLastCleanResult(result);
      setUploadMetadata((prev) =>
        prev
          ? {
              ...prev,
              tables: updatedTables,
            }
          : null
      );
      return result;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      setUploadError(`Gagal merapikan data otomatis: ${message}`);
      return null;
    } finally {
      setIsCleaningTable(false);
    }
  }, [dbSession, tableSchemas]);

  const undoAutoCleanTable = useCallback(async (): Promise<void> => {
    const activeTableName = tables[0]?.tableName;
    if (!dbSession || !activeTableName) {
      return;
    }

    setIsCleaningTable(true);
    setUploadError(null);
    try {
      const restored = await restoreTableFromBackup(dbSession, activeTableName);
      if (restored) {
        clearDerivedColumnAuditLog();
        const updatedTables = await listTables(dbSession);
        const refreshedProfiles: TableSchema[] = [];
        for (const t of updatedTables) {
          refreshedProfiles.push(await profileTable(dbSession, t.tableName));
        }
        setTables(updatedTables);
        setTableSchemas(refreshedProfiles);
        setCanUndoClean(false);
        setLastCleanResult(null);
        setUploadMetadata((prev) =>
          prev
            ? {
                ...prev,
                tables: updatedTables,
              }
            : null
        );
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      setUploadError(`Gagal mengembalikan data semula: ${message}`);
    } finally {
      setIsCleaningTable(false);
    }
  }, [dbSession, tables]);

  const joinTablesInDb = useCallback(
    async (
      leftTable: string,
      rightTable: string,
      joinCol: string,
      rightJoinCol?: string,
      joinType?: SqlJoinType
    ): Promise<string | null> => {
      if (!dbSession) return null;
      setIsCleaningTable(true);
      setUploadError(null);
      try {
        const joinedName = await executeAutoJoinTables(dbSession, leftTable, rightTable, joinCol, {
          rightJoinCol,
          joinType,
        });
        const updatedTables = await listTables(dbSession);
        const refreshedProfiles: TableSchema[] = [];
        for (const t of updatedTables) {
          refreshedProfiles.push(await profileTable(dbSession, t.tableName));
        }
        setTables(updatedTables);
        setTableSchemas(refreshedProfiles);
        return joinedName;
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        setUploadError(`Gagal menggabungkan tabel: ${message}`);
        return null;
      } finally {
        setIsCleaningTable(false);
      }
    },
    [dbSession]
  );

  const removeTable = useCallback(
    async (targetTableName?: string): Promise<void> => {
      if (!dbSession) {
        return;
      }
      try {
        if (targetTableName) {
          await dbSession.conn.query(`DROP TABLE IF EXISTS ${quoteIdent(targetTableName)};`);
          await dropTableCleanBackup(dbSession, targetTableName);
        } else {
          for (const t of tables) {
            await dbSession.conn.query(`DROP TABLE IF EXISTS ${quoteIdent(t.tableName)};`);
            await dropTableCleanBackup(dbSession, t.tableName);
          }
        }
        clearProfileCache();
        clearQualityAuditCache();

        const remainingTables = await listTables(dbSession);
        setTables(remainingTables);

        if (remainingTables.length === 0) {
          clearRememberedFilesInMemory();
          setTableSchemas([]);
          setCanUndoClean(false);
          setLastCleanResult(null);
          clearDerivedColumnAuditLog();
          setUploadMetadata(null);
          setUploadError(null);
        } else {
          setUploadMetadata((prev) =>
            prev
              ? {
                  ...prev,
                  fileName: remainingTables.map((t) => t.tableName).join(', '),
                  tables: remainingTables,
                }
              : null
          );
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        setUploadError(message);
      }
    },
    [dbSession, tables]
  );

  const downloadTableCsv = useCallback(
    async (targetTableName?: string): Promise<void> => {
      const tableToExport = targetTableName ?? tables[0]?.tableName;
      if (!dbSession || !tableToExport) {
        return;
      }

      try {
        const tmpFileName = `__export_${tableToExport}_${Date.now()}.csv`;
        let blob: Blob;

        try {
          await dbSession.conn.query(
            `COPY ${quoteIdent(tableToExport)} TO '${tmpFileName}' (HEADER, DELIMITER ',');`
          );
          const buffer = await dbSession.db.copyFileToBuffer(tmpFileName);
          await dbSession.db.dropFile(tmpFileName).catch(() => {});
          blob = new Blob([buffer], { type: 'text/csv;charset=utf-8;' });
        } catch {
          const arrowRes = await dbSession.conn.query(
            `SELECT * FROM ${quoteIdent(tableToExport)};`
          );
          const { rows } = extractArrowRowsNormalized(arrowRes);
          const firstRow = rows[0];
          const headers = firstRow ? Object.keys(firstRow) : [];
          const escapeCell = (val: unknown): string => {
            if (val === null || val === undefined) return '';
            const str = String(val);
            if (/[",\r\n]/.test(str)) {
              return `"${str.replace(/"/g, '""')}"`;
            }
            return str;
          };
          const lines = [headers.map(escapeCell).join(',')];
          for (const row of rows) {
            lines.push(headers.map((h) => escapeCell(row[h])).join(','));
          }
          blob = new Blob([lines.join('\r\n')], {
            type: 'text/csv;charset=utf-8;',
          });
        }

        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `${tableToExport}.csv`;
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
        URL.revokeObjectURL(url);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        setUploadError(`Failed to export CSV: ${message}`);
      }
    },
    [dbSession, tables]
  );

  const downloadTableParquet = useCallback(
    async (targetTableName?: string): Promise<void> => {
      const tableToExport = targetTableName ?? tables[0]?.tableName;
      if (!dbSession || !tableToExport) {
        return;
      }

      const tmpFileName = `__export_${tableToExport}_${Date.now()}.parquet`;
      try {
        await dbSession.conn.query(
          `COPY ${quoteIdent(tableToExport)} TO '${tmpFileName}' (FORMAT PARQUET);`
        );
        const buffer = await dbSession.db.copyFileToBuffer(tmpFileName);
        await dbSession.db.dropFile(tmpFileName).catch(() => {});
        const blob = new Blob([buffer], { type: 'application/vnd.apache.parquet' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `${tableToExport}.parquet`;
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
        URL.revokeObjectURL(url);
      } catch (err: unknown) {
        await dbSession.db.dropFile(tmpFileName).catch(() => {});
        const message = err instanceof Error ? err.message : String(err);
        setUploadError(`Gagal mengekspor Parquet: ${message}`);
      }
    },
    [dbSession, tables]
  );

  const downloadTableWithChartsExcel = useCallback(
    async (targetTableName?: string, chartCodes: string[] = []): Promise<void> => {
      const tableToExport = targetTableName ?? tables[0]?.tableName;
      if (!dbSession || !tableToExport) {
        if (chartCodes.length > 0) {
          try {
            await downloadChartsAsExcelWorkbook(chartCodes);
          } catch (err: unknown) {
            setUploadError(`Gagal menyiapkan Excel: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
        return;
      }

      try {
        const arrowRes = await dbSession.conn.query(
          `SELECT * FROM ${quoteIdent(tableToExport)} LIMIT 100000;`
        );
        const { rows: normalizedRows } = extractArrowRowsNormalized(arrowRes);

        const activeSchema = tableSchemas.find((s) => s.tableName === tableToExport) ?? tableSchemas[0];
        const auditRows: Array<Record<string, unknown>> = [
          {
            Bagian: 'Informasi Tabel',
            Target_Atau_Nilai: tableToExport,
            Metode_Dan_Alasan: `Diekspor pada ${new Date().toLocaleString('id-ID')} (${normalizedRows.length.toLocaleString()} baris aktif, ${activeSchema?.columns.length ?? Object.keys(normalizedRows[0] ?? {}).length} kolom). Diproses 100% lokal di browser.`,
          },
        ];
        for (const source of uploadMetadata?.sources ?? []) {
          auditRows.push({
            Bagian: 'Sumber Data Publik',
            Target_Atau_Nilai: source.name,
            Metode_Dan_Alasan: `URL: ${source.url} | Diambil: ${source.fetchedAt} | SHA-256 berkas sumber: ${source.sha256}`,
          });
        }

        if (lastCleanResult && lastCleanResult.tableName === tableToExport) {
          auditRows.push({
            Bagian: 'Penghapusan Baris Ganda',
            Target_Atau_Nilai: `${lastCleanResult.removedDuplicates} baris dihapus (${lastCleanResult.previousRows} → ${lastCleanResult.newRows} baris)`,
            Metode_Dan_Alasan:
              'Metode: Pencocokan Eksak Seluruh Kolom (SQL SELECT DISTINCT). Alasan: Hanya menghapus rekaman yang 100% identik di semua kolom agar tidak membuang transaksi sah.',
          });
          for (const col of lastCleanResult.affectedColumns) {
            const isMedian = col.strategyLabel.includes('median');
            const isMode = col.strategyLabel.includes('modus');
            auditRows.push({
              Bagian: 'Pengisian Sel Kosong (Imputasi)',
              Target_Atau_Nilai: `${col.name} (${col.filledCount} sel → ${col.fillDisplayValue})`,
              Metode_Dan_Alasan: isMedian
                ? `Metode: ${col.strategyLabel}. Alasan: Nilai tengah (median) tahan terhadap nilai ekstrem (outlier) sehingga tidak menarik distribusi data seperti rata-rata biasa.`
                : isMode
                  ? `Metode: ${col.strategyLabel}. Alasan: Kolom kategori/teks tidak memiliki rata-rata numerik, sehingga diisi dengan kategori mayoritas agar proporsi tetap wajar.`
                  : `Metode: ${col.strategyLabel}.`,
            });
          }
        } else {
          auditRows.push({
            Bagian: 'Status Pembersihan Otomatis',
            Target_Atau_Nilai: 'Data sesuai kondisi tabel aktif saat ini',
            Metode_Dan_Alasan:
              'Belum dilakukan imputasi otomatis pada sesi ini, atau perubahan dilakukan langsung melalui perintah analisis/SQL.',
          });
        }

        if (activeSchema) {
          const piiCols = activeSchema.columns.filter((c) => c.isPiiProtected).map((c) => c.name);
          auditRows.push({
            Bagian: 'Proteksi Privasi & Sensor PII',
            Target_Atau_Nilai:
              piiCols.length > 0 ? piiCols.join(', ') : 'Tidak ada kolom identitas berisiko tinggi',
            Metode_Dan_Alasan:
              piiCols.length > 0
                ? 'Metode: Zero-Row Privacy + Deteksi Pola Identitas & Kardinalitas Unik >85%. Alasan: Nilai asli kolom sensitif disensor otomatis di browser dan tidak pernah dikirim ke server AI.'
                : 'Metode: Zero-Row Privacy (0 baris data mentah dikirim keluar perangkat).',
          });
        }

        const derivedLogs = getDerivedColumnAuditLog(tableToExport);
        for (const d of derivedLogs) {
          auditRows.push({
            Bagian: 'Penambahan / Rumus Kolom Baru',
            Target_Atau_Nilai: `${d.columnName} (${d.appliedAt})`,
            Metode_Dan_Alasan: `Rumus SQL yang diterapkan: ${d.sqlExpression}`,
          });
        }

        if (activeSchema) {
          for (const col of activeSchema.columns) {
            auditRows.push({
              Bagian: 'Profil & Struktur Kolom',
              Target_Atau_Nilai: `${col.name} (${col.type})`,
              Metode_Dan_Alasan:
                col.mean !== null
                  ? `Kosong: ${col.nullCount} | Unik: ${col.distinctCount} | Rata-rata: ${col.mean} | Median: ${col.median} | Rentang: ${String(col.min)} s/d ${String(col.max)}`
                  : `Kosong: ${col.nullCount} | Nilai unik: ${col.distinctCount}`,
            });
          }
        }

        await downloadChartsAsExcelWorkbook(
          chartCodes,
          chartCodes.length > 0
            ? `${tableToExport}_lengkap_dan_grafik.xlsx`
            : `${tableToExport}_beserta_audit.xlsx`,
          normalizedRows,
          tableToExport,
          auditRows
        );
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        setUploadError(`Failed to export Excel workbook: ${message}`);
      }
    },
    [dbSession, lastCleanResult, tableSchemas, tables, uploadMetadata]
  );

  const downloadAllTablesExcel = useCallback(async (): Promise<void> => {
    if (!dbSession || tables.length === 0) return;
    try {
      const sheets: ExcelExportSheet[] = [];
      const usedNames: string[] = [];
      const summary: ExcelExportCell[][] = [['Tabel / Metrik', 'Jumlah baris', 'Jumlah kolom', 'Jumlah (SUM)', 'Rata-rata (AVERAGE)']];
      for (const table of tables) {
        const result = await dbSession.conn.query(`SELECT * FROM ${quoteIdent(table.tableName)} LIMIT 100000;`);
        const { rows } = extractArrowRowsNormalized(result);
        const columns = Object.keys(rows[0] ?? {});
        const sheetName = normalizeExcelSheetName(table.tableName, usedNames);
        usedNames.push(sheetName);
        sheets.push({ name: sheetName, rows: [columns, ...rows.map((row) => columns.map((column) => row[column] ?? null))] });
        const numeric = columns.filter((column) => rows.slice(0, 60).some((row) => typeof row[column] === 'number'));
        summary.push([sheetName, { value: null, formula: `=ROWS('${sheetName.replace(/'/g, "''")}'!A2:A${rows.length + 1})` }, columns.length]);
        for (const column of numeric) {
          const index = columns.indexOf(column);
          const letter = excelColumnName(index);
          const formulaRange = `'${sheetName.replace(/'/g, "''")}'!${letter}2:${letter}${rows.length + 1}`;
          summary.push([`  ${column}`, '', '', { value: null, formula: `=SUM(${formulaRange})` }, { value: null, formula: `=AVERAGE(${formulaRange})` }]);
        }
      }
      if (uploadMetadata?.sources?.length) {
        const sources = uploadMetadata.sources.map((source) => [source.name, source.url, source.fetchedAt, source.sha256]);
        sheets.push({ name: normalizeExcelSheetName('Sumber_Data', usedNames), rows: [['Nama Berkas', 'URL Sumber', 'Waktu Pengambilan', 'SHA-256 Sumber'], ...sources] });
      }
      sheets.push({ name: normalizeExcelSheetName('Ringkasan_Eksekutif', usedNames), rows: summary, columnWidths: [32, 20, 18, 20, 24] });
      await downloadExcelWorkbook(sheets, 'tabula_semua_dataset.xlsx');
    } catch (error) {
      setUploadError(`Gagal mengekspor semua dataset: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [dbSession, tables, uploadMetadata]);

  const abortGeneration = useCallback((): void => {
    benchmarkAbortRef.current = true;
    setIsRunningBenchmarkSuite(false);
    setBenchmarkProgressLabel(null);
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsStreaming(false);
  }, []);

  const executeSinglePrompt = useCallback(
    async (content: string): Promise<void> => {
      const trimmed = content.trim();
      if (!trimmed || !dbSession) {
        return;
      }

      let displayedUserContent = trimmed;
      let agentPromptContent = trimmed;
      let rawDatasetBytes = uploadMetadata?.fileSize ?? 0;

      // 1. Check if the message contains pasted tabular rows (from Excel, Google Sheets, CSV, or Markdown table)
      const pastedTable = extractPastedTabularFile(trimmed);
      if (pastedTable) {
        const existingBeforePaste = await listTables(dbSession);
        await uploadFile(pastedTable.file, existingBeforePaste.length > 0);
        rawDatasetBytes = pastedTable.file.size;
        displayedUserContent = pastedTable.remainingPrompt
          ? `${pastedTable.remainingPrompt}\n\n[Tabel ditempel: ${pastedTable.rowCountEstimate} baris × ${pastedTable.columnCount} kolom]`
          : `Analisis data tabel yang ditempel (${pastedTable.rowCountEstimate} baris × ${pastedTable.columnCount} kolom)`;
        agentPromptContent =
          pastedTable.remainingPrompt ||
          'Audit kebersihan data dan sajikan ringkasan statistik deskriptif pada tabel yang baru ditempel ini.';
      } else {
        // 2. If no table is loaded yet, check natural-language starter intents ("coba data contoh", "buktikan ke dosen", "buatkan data simulasi")
        const existingTables = await listTables(dbSession);
        if (existingTables.length === 0) {
          const zeroIntent = resolveZeroTableIntent(trimmed);
          if (zeroIntent) {
            await uploadFile(zeroIntent.file, false);
            rawDatasetBytes = zeroIntent.file.size;
            agentPromptContent = zeroIntent.effectivePrompt;
          }
        }
      }

      const turnStartMs = performance.now();
      const turnTracesCollected: ToolCallTrace[] = [];
      const activeAblationSnapshot: AblationConfig = { ...ablationConfig };

      const userMessage: ChatMessage = {
        id: `msg_user_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        content: displayedUserContent,
        createdAt: new Date().toISOString(),
      };

      const agentUserMessage: ChatMessage = {
        ...userMessage,
        content: agentPromptContent,
      };

      const assistantId = `msg_assistant_${Date.now() + 1}_${Math.random().toString(36).slice(2, 6)}`;
      const placeholderAssistant: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        createdAt: new Date().toISOString(),
        modelId: selectedModel,
        isStreaming: true,
        activeToolStatus: 'Thinking...',
        traces: [],
      };

      const conversationForAgent = [...messagesRef.current, agentUserMessage];
      const initialTurnMessages = [...messagesRef.current, userMessage, placeholderAssistant];
      messagesRef.current = initialTurnMessages;
      setMessages(initialTurnMessages);
      setIsStreaming(true);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const agentMessages =
          loadStoredLanguage() === 'en' && conversationForAgent.length > 0
            ? conversationForAgent.map((m, idx) =>
                idx === conversationForAgent.length - 1 && m.role === 'user'
                  ? {
                      ...m,
                      content: `${m.content}\n\n[Language Instruction: Respond clearly and professionally in English.]`,
                    }
                  : m
              )
            : conversationForAgent;

        await runAgentTurn({
          session: dbSession,
          messages: agentMessages,
          ablationConfig: activeAblationSnapshot,
          traceBuffer: traceBufferRef.current,
          abortSignal: controller.signal,
          apiKeyOverride,
          modelIdOverride: selectedModel,
          onEvent: (event) => {
            if (event.type === 'tool-start') {
              let statusLabel = 'Analyzing your data...';
              if (event.toolName === 'inspect_schema') {
                statusLabel = 'Reading dataset columns & summary statistics...';
              } else if (event.toolName === 'run_sql') {
                statusLabel = `Calculating data breakdown: ${(event.args as RunSqlArgs).sql?.slice(0, 60) ?? ''}...`;
              } else if (event.toolName === 'audit_data_quality') {
                statusLabel =
                  'Checking data completeness, duplicates & unusual outlier values...';
              } else if (event.toolName === 'analyze_correlations') {
                statusLabel =
                  'Finding strongest relationships and key factors...';
              } else if (event.toolName === 'test_hypothesis') {
                statusLabel =
                  'Comparing groups to find significant differences...';
              } else if (event.toolName === 'explain_query_plan') {
                statusLabel = `Inspecting query steps: ${(event.args as ExplainQueryPlanArgs).sql?.slice(0, 56) ?? ''}...`;
              }
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, activeToolStatus: statusLabel }
                    : m
                )
              );
            } else if (event.type === 'tool-call') {
              turnTracesCollected.push(event.trace);
              setTraces(traceBufferRef.current.list());
              setHasExportedTrace(false);
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        activeToolStatus: event.trace.isError
                          ? 'Auto-adjusting data query...'
                          : 'Preparing insights & next steps...',
                        traces: [...(m.traces ?? []), event.trace],
                      }
                    : m
                )
              );
            } else if (event.type === 'text-delta') {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        activeToolStatus: undefined,
                        content: m.content + event.textDelta,
                      }
                    : m
                )
              );
            } else if (event.type === 'faithfulness-repair') {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        activeToolStatus: `Closed-Loop Faithfulness Repair: auto-correcting ${event.unverifiedCount} unverified number(s) (initial score ${event.preScorePercent}%)...`,
                      }
                    : m
                )
              );
            } else if (event.type === 'text-replace') {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        activeToolStatus: undefined,
                        content: event.fullText,
                      }
                    : m
                )
              );
            } else if (event.type === 'finish') {
              const totalLatencyMs = Math.round(performance.now() - turnStartMs);
              const telemetry = computeTurnTelemetry({
                modelId: selectedModel,
                totalLatencyMs,
                turnTraces: turnTracesCollected,
                rawDatasetBytes,
                userPromptText: trimmed,
                ablationConfig: activeAblationSnapshot,
                faithfulnessAutoCorrected: event.faithfulnessAutoCorrected,
                preCorrectionFaithfulnessPercent:
                  event.preCorrectionFaithfulnessPercent,
              });

              setMessages((prev) => {
                const updated = prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        content: event.fullText,
                        isStreaming: false,
                        activeToolStatus: undefined,
                        telemetry,
                      }
                    : m
                );
                messagesRef.current = updated;
                return updated;
              });

              // Refresh table list & schemas if SQL created/altered any tables or columns
              if (
                turnTracesCollected.some((t) => t.toolName === 'run_sql') &&
                dbSession
              ) {
                listTables(dbSession)
                  .then((updatedTables) => {
                    if (updatedTables.length > 0) {
                      setTables(updatedTables);
                    }
                  })
                  .catch(() => {
                    // Ignore refresh error
                  });
              }
            } else if (event.type === 'error') {
              setMessages((prev) => {
                const updated = prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        isStreaming: false,
                        activeToolStatus: undefined,
                        error: event.error,
                      }
                    : m
                );
                messagesRef.current = updated;
                return updated;
              });
            }
          },
        });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        setMessages((prev) => {
          const updated = prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  isStreaming: false,
                  activeToolStatus: undefined,
                  error: message,
                }
              : m
          );
          messagesRef.current = updated;
          return updated;
        });
      } finally {
        abortControllerRef.current = null;
        setIsStreaming(false);
        // Refresh tables in case the AI materialized new columns (add_columns tool)
        try {
          const refreshed = await listTables(dbSession);
          setTables(refreshed);
        } catch {
          // ignore refresh errors
        }
      }
    },
    [
      ablationConfig,
      apiKeyOverride,
      dbSession,
      selectedModel,
      uploadFile,
      uploadMetadata?.fileSize,
    ]
  );

  const sendMessage = useCallback(
    async (content: string): Promise<void> => {
      const trimmed = content.trim();
      if (!trimmed) {
        return;
      }

      // If currently streaming or running a queue/benchmark, enqueue the prompt for automatic execution next!
      if (isProcessingQueueRef.current || isStreaming || isRunningBenchmarkSuite) {
        promptQueueRef.current = [...promptQueueRef.current, trimmed];
        setQueuedPrompts([...promptQueueRef.current]);
        return;
      }

      isProcessingQueueRef.current = true;
      benchmarkAbortRef.current = false;

      try {
        await executeSinglePrompt(trimmed);

        while (promptQueueRef.current.length > 0 && !benchmarkAbortRef.current) {
          const nextPrompt = promptQueueRef.current[0];
          promptQueueRef.current = promptQueueRef.current.slice(1);
          setQueuedPrompts([...promptQueueRef.current]);
          if (nextPrompt) {
            await executeSinglePrompt(nextPrompt);
          }
        }
      } finally {
        isProcessingQueueRef.current = false;
      }
    },
    [executeSinglePrompt, isRunningBenchmarkSuite, isStreaming]
  );

  const runAutomatedBenchmarkSuite = useCallback(async (): Promise<void> => {
    if (!dbSession || tables.length === 0 || isStreaming || isRunningBenchmarkSuite) {
      return;
    }

    const suite = buildStandardizedBenchmarkSuite(tableSchemas);
    benchmarkAbortRef.current = false;
    setIsRunningBenchmarkSuite(true);

    try {
      for (let i = 0; i < suite.length; i += 1) {
        if (benchmarkAbortRef.current) {
          break;
        }
        const task = suite[i];
        if (!task) continue;
        setBenchmarkProgressLabel(
          `Running Task ${i + 1}/${suite.length} (${task.level}: ${task.title})...`
        );
        await executeSinglePrompt(task.prompt);
      }
    } finally {
      setIsRunningBenchmarkSuite(false);
      setBenchmarkProgressLabel(null);
    }
  }, [dbSession, executeSinglePrompt, isRunningBenchmarkSuite, isStreaming, tableSchemas, tables.length]);

  const runDefenseDemoTour = useCallback(async (): Promise<void> => {
    if (!dbSession || isStreaming || isRunningBenchmarkSuite || isUploading) {
      return;
    }

    benchmarkAbortRef.current = false;
    setIsRunningBenchmarkSuite(true);

    try {
      let targetTable = tables[0]?.tableName ?? '';
      if (!targetTable) {
        setBenchmarkProgressLabel('Demo 1/4: Memuat dataset sampel lokal...');
        const sampleFile = createSampleCsvFile();
        await uploadFile(sampleFile);
        const loaded = await listTables(dbSession);
        targetTable = loaded[0]?.tableName ?? 'contoh_kinerja_cabang';
      }

      const demoPrompts = [
        {
          label: 'Demo 1/3: Audit Kualitas Data & Deteksi Outlier (1.5×IQR)',
          prompt: `Audit kebersihan data, baris ganda, sel kosong, dan deteksi nilai ekstrem (1.5×IQR) pada ${targetTable}`,
        },
        {
          label: 'Demo 2/3: Uji Hipotesis Statistik (Welch t-test & Cohen d)',
          prompt: `Jalankan uji hipotesis statistik (Welch's t-test, p-value, dan Cohen's d) antar kelompok utama pada ${targetTable}`,
        },
        {
          label: 'Demo 3/3: Analisis Korelasi & Rekomendasi Eksekutif',
          prompt: `Urutkan faktor penentu dengan Korelasi Pearson dan susun ringkasan rekomendasi eksekutif untuk Manajer dari ${targetTable}`,
        },
      ];

      for (const step of demoPrompts) {
        if (benchmarkAbortRef.current) break;
        setBenchmarkProgressLabel(step.label);
        await executeSinglePrompt(step.prompt);
      }
    } finally {
      setIsRunningBenchmarkSuite(false);
      setBenchmarkProgressLabel(null);
    }
  }, [
    dbSession,
    executeSinglePrompt,
    isRunningBenchmarkSuite,
    isStreaming,
    isUploading,
    tables,
    uploadFile,
  ]);

  const exportTraceJson = useCallback((): void => {
    const benchmarkRows = buildBenchmarkRows(messages);
    const jsonString = JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        dataset: uploadMetadata?.fileName ?? 'unknown',
        datasetSizeBytes: uploadMetadata?.fileSize ?? 0,
        activeAblationConfig: ablationConfig,
        benchmarkSummary: benchmarkRows,
        rawToolTraces: traceBufferRef.current.list(),
      },
      null,
      2
    );
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `log-audit-sistem-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
    setHasExportedTrace(true);
  }, [ablationConfig, messages, uploadMetadata]);

  const exportResultsPdf = useCallback((): void => {
    const popup = window.open('', '_blank');
    if (!popup) {
      setUploadError('Izinkan pop-up di browser Anda untuk membuka pratinjau laporan PDF.');
      return;
    }
    const html = buildCleanReportDocumentHtml({
      messages,
      datasetName: uploadMetadata?.fileName ?? 'Dataset Lokal',
      datasetSizeBytes: uploadMetadata?.fileSize ?? 0,
      tableSchemas,
      includePrintToolbar: true,
    });
    popup.document.write(html);
    popup.document.close();
  }, [messages, tableSchemas, uploadMetadata]);

  const exportBenchmarkCsv = useCallback((): void => {
    const benchmarkRows = buildBenchmarkRows(messages);
    const csvString = formatBenchmarkRowsAsCsv(benchmarkRows);
    const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `metrik-performa-sistem-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
    setHasExportedTrace(true);
  }, [messages]);

  const exportReproducibleMarkdown = useCallback((): void => {
    const mdString = formatReproducibleMarkdownReport({
      messages,
      datasetName: uploadMetadata?.fileName ?? 'dataset',
      datasetSizeBytes: uploadMetadata?.fileSize ?? 0,
      datasetSha256: uploadMetadata?.sha256,
      ablationConfig,
    });
    const blob = new Blob([mdString], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `laporan-riwayat-analisis-${new Date().toISOString().replace(/[:.]/g, '-')}.md`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
    setHasExportedTrace(true);
  }, [ablationConfig, messages, uploadMetadata]);

  const exportReproducibleDoc = useCallback((): void => {
    const html = buildCleanReportDocumentHtml({
      messages,
      datasetName: uploadMetadata?.fileName ?? 'Dataset Lokal',
      datasetSizeBytes: uploadMetadata?.fileSize ?? 0,
      tableSchemas,
      includePrintToolbar: false,
    });
    const blob = new Blob(['\ufeff', html], { type: 'application/msword;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `laporan-analisis-tabula-${new Date().toISOString().slice(0, 10)}.doc`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }, [messages, tableSchemas, uploadMetadata]);

  const flushCurrentSessionToHistory = useCallback(async (): Promise<void> => {
    const completedMessages = messagesRef.current.filter((m) => !m.isStreaming);
    const filesInRam = getRememberedFilesInMemory();
    if (
      completedMessages.length === 0 &&
      uploadMetadata === null &&
      sessionNotes.trim().length === 0 &&
      filesInRam.length === 0 &&
      sessionDashboardRef.current === null
    ) {
      return;
    }
    await upsertSavedChatSession({
      id: activeSessionIdRef.current,
      messages: completedMessages,
      notes: sessionNotes,
      uploadMetadata,
      files: filesInRam,
      dashboardConfig: sessionDashboardRef.current,
      branding: sessionBrandingRef.current,
    });
    await refreshSavedSessions();
  }, [refreshSavedSessions, sessionNotes, uploadMetadata]);

  const deleteSession = useCallback(async (): Promise<void> => {
    // Archive current conversation & files to multi-session history BEFORE starting fresh
    await flushCurrentSessionToHistory();

    benchmarkAbortRef.current = true;
    setIsRunningBenchmarkSuite(false);
    setBenchmarkProgressLabel(null);
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }

    const activeSession = dbSessionRef.current;
    dbSessionRef.current = null;
    setDbSession(null);
    setIsDbReady(false);

    // Clears active DuckDB RAM workspace while preserving saved sessions in IndexedDB
    await closeDuckDB(activeSession, { preserveSavedFiles: true });

    const nextId = createNewSessionId();
    activeSessionIdRef.current = nextId;
    setActiveSessionId(nextId);
    setSessionDashboardConfig(null);
    sessionDashboardRef.current = null;
    setSessionBranding(null);
    sessionBrandingRef.current = null;

    traceBufferRef.current.clear();
    promptQueueRef.current = [];
    setQueuedPrompts([]);
    setTraces([]);
    setHasExportedTrace(false);
    setMessages([]);
    messagesRef.current = [];
    setSessionNotesState('');
    setUploadMetadata(null);
    setTables([]);
    setTableSchemas([]);
    setCanUndoClean(false);
    setLastCleanResult(null);
    clearDerivedColumnAuditLog();
    setIsCleaningTable(false);
    setUploadError(null);
    setIsUploading(false);
    setIsStreaming(false);

    setSessionEpoch((prev) => prev + 1);
  }, [flushCurrentSessionToHistory]);

  const startNewChat = useCallback(async (): Promise<void> => {
    await deleteSession();
  }, [deleteSession]);

  const openSavedSession = useCallback(
    async (sessionId: string): Promise<boolean> => {
      if (isLoadingHistorySession) return false;
      if (sessionId === activeSessionIdRef.current && (messagesRef.current.length > 0 || tables.length > 0)) {
        return true;
      }

      setIsLoadingHistorySession(true);
      setUploadError(null);
      try {
        // Save current active chat before switching
        await flushCurrentSessionToHistory();

        if (abortControllerRef.current) {
          abortControllerRef.current.abort();
          abortControllerRef.current = null;
        }
        setIsStreaming(false);

        const loaded = await loadSavedChatSession(sessionId);
        if (!loaded) {
          return false;
        }

        const { record, files } = loaded;
        activeSessionIdRef.current = record.id;
        setActiveSessionId(record.id);
        setSessionDashboardConfig(record.dashboardConfig ?? null);
        sessionDashboardRef.current = record.dashboardConfig ?? null;
        setSessionBranding(record.branding ?? null);
        sessionBrandingRef.current = record.branding ?? null;

        const restoredMessages = (record.messages ?? []).filter(
          (m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && !m.isStreaming
        );
        setMessages(restoredMessages);
        messagesRef.current = restoredMessages;
        setSessionNotesState(typeof record.notes === 'string' ? record.notes : '');
        traceBufferRef.current.clear();
        setTraces([]);
        setCanUndoClean(false);
        setLastCleanResult(null);
        clearDerivedColumnAuditLog();

        // Reload saved dataset files into active DuckDB-WASM session
        clearInMemoryFilesOnly();
        const session = dbSessionRef.current;
        if (session) {
          const existing = await listTables(session);
          for (const table of existing) {
            await session.conn.query(`DROP TABLE IF EXISTS ${quoteIdent(table.tableName)};`);
          }
          clearProfileCache();
          clearQualityAuditCache();

          if (files.length > 0) {
            for (const [index, file] of files.entries()) {
              rememberUploadedFileInMemory(file, undefined, index === 0);
              const lower = file.name.toLowerCase();
              const prefix = index > 0 ? `${sanitizeIdentifier(file.name)}_s_${index}_` : '';
              if (lower.endsWith('.csv') || lower.endsWith('.tsv')) {
                await ingestCSV(
                  session,
                  file,
                  `${sanitizeIdentifier(file.name)}${prefix ? `_s_${index}` : ''}`
                );
              } else if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
                await ingestExcel(session, file, prefix);
              } else if (
                lower.endsWith('.parquet') ||
                lower.endsWith('.json') ||
                lower.endsWith('.jsonl') ||
                lower.endsWith('.ndjson')
              ) {
                await ingestStructuredFile(
                  session,
                  file,
                  `${sanitizeIdentifier(file.name)}${prefix ? `_s_${index}` : ''}`
                );
              }
            }
            const restoredTables = await listTables(session);
            const restoredSchemas = await Promise.all(
              restoredTables.map((t) => profileTable(session, t.tableName))
            );
            setTables(restoredTables);
            setTableSchemas(restoredSchemas);
            setUploadMetadata(
              record.uploadMetadata
                ? { ...record.uploadMetadata, tables: restoredTables }
                : {
                    fileName: files.map((f) => f.name).join(', '),
                    fileSize: files.reduce((sum, f) => sum + f.size, 0),
                    sha256: 'restored-local-history',
                    uploadedAt: record.updatedAt,
                    tables: restoredTables,
                  }
            );
          } else {
            setTables([]);
            setTableSchemas([]);
            setUploadMetadata(null);
          }
        }
        return true;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        setUploadError(`Gagal membuka riwayat sesi: ${msg}`);
        return false;
      } finally {
        setIsLoadingHistorySession(false);
      }
    },
    [flushCurrentSessionToHistory, isLoadingHistorySession, tables.length]
  );

  const renameHistorySession = useCallback(
    async (sessionId: string, newTitle: string): Promise<void> => {
      await renameSavedChatSession(sessionId, newTitle);
      await refreshSavedSessions();
    },
    [refreshSavedSessions]
  );

  const deleteHistorySession = useCallback(
    async (sessionId: string): Promise<void> => {
      await deleteSavedChatSession(sessionId);
      await refreshSavedSessions();
      if (sessionId === activeSessionIdRef.current) {
        const nextId = createNewSessionId();
        activeSessionIdRef.current = nextId;
        setActiveSessionId(nextId);
        setMessages([]);
        messagesRef.current = [];
        setSessionNotesState('');
        setUploadMetadata(null);
        setTables([]);
        setTableSchemas([]);
        clearInMemoryFilesOnly();
        if (dbSessionRef.current) {
          const existing = await listTables(dbSessionRef.current);
          for (const table of existing) {
            await dbSessionRef.current.conn.query(`DROP TABLE IF EXISTS ${quoteIdent(table.tableName)};`);
          }
        }
      }
    },
    [refreshSavedSessions]
  );

  const exportAllHistoryBackup = useCallback(async (): Promise<number> => {
    await flushCurrentSessionToHistory();
    const { json, sessionCount } = await exportHistoryBackupJson();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `tabula-riwayat-${new Date().toISOString().slice(0, 10)}.tabula.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    return sessionCount;
  }, [flushCurrentSessionToHistory]);

  const importAllHistoryBackup = useCallback(
    async (jsonText: string): Promise<{ importedCount: number; error?: string }> => {
      const result = await importHistoryBackupJson(jsonText);
      if (result.importedCount > 0) {
        await refreshSavedSessions();
      }
      return result;
    },
    [refreshSavedSessions]
  );

  const refreshTablesFromDb = useCallback(async (): Promise<void> => {
    const session = dbSessionRef.current;
    if (!session) return;
    const updatedTables = await listTables(session);
    const refreshedProfiles: TableSchema[] = [];
    for (const t of updatedTables) {
      refreshedProfiles.push(await profileTable(session, t.tableName));
    }
    setTables(updatedTables);
    setTableSchemas(refreshedProfiles);
  }, []);

  const value: SessionContextValue = {
    dbSession,
    isDbReady,
    dbInitError,
    uploadMetadata,
    tables,
    tableSchemas,
    isUploading,
    uploadProgressLabel,
    uploadError,
    appendUploadFile,
    importPublicCsv,
    messages,
    isStreaming,
    queuedPrompts,
    removeQueuedPrompt,
    clearQueuedPrompts,
    isRunningBenchmarkSuite,
    benchmarkProgressLabel,
    traces,
    hasExportedTrace,
    apiKeyOverride,
    setApiKeyOverride,
    selectedModel,
    setSelectedModel,
    ablationConfig,
    setAblationConfig,
    uploadFile,
    loadSampleDataset,
    runDefenseDemoTour,
    isCleaningTable,
    canUndoClean,
    lastCleanResult,
    autoCleanActiveTable,
    undoAutoCleanTable,
    joinTablesInDb,
    removeTable,
    downloadTableCsv,
    downloadTableParquet,
    downloadTableWithChartsExcel,
    downloadAllTablesExcel,
    sendMessage,
    runAutomatedBenchmarkSuite,
    abortGeneration,
    exportTraceJson,
    exportBenchmarkCsv,
    exportReproducibleMarkdown,
    exportReproducibleDoc,
    exportResultsPdf,
    sessionNotes,
    setSessionNotes,
    savedSessionLabel,
    restoreSession,
    purgeSavedSession,
    deleteSession,
    activeSessionId,
    savedSessions,
    isLoadingHistorySession,
    startNewChat,
    openSavedSession,
    renameHistorySession,
    deleteHistorySession,
    sessionDashboardConfig,
    sessionBranding,
    syncSessionDashboard,
    exportAllHistoryBackup,
    importAllHistoryBackup,
    refreshTablesFromDb,
  };

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error('useSession must be used within a SessionProvider.');
  }
  return ctx;
}
