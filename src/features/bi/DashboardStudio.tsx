import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  checkConnectorCapabilities,
  fetchConnectorAsFile,
  REFRESH_INTERVAL_MS,
  type ConnectorKind,
  type ConnectorStatusResponse,
  type DataConnectorConfig,
  type RefreshIntervalOption,
} from '../../core/bi/connectors';
import {
  buildAutoDashboardConfig,
  buildBrandedDashboardPrintHtml,
  executeDashboardWidgetQuery,
  exportDashboardTemplateJson,
  fetchSlicerDistinctValues,
  formatCompactNumber,
  parseDashboardTemplateJson,
  type ActiveSlicers,
  type AggregationOp,
  type DashboardChartPoint,
  type DashboardConfig,
  type DashboardWidgetConfig,
  type DashboardWidgetResult,
  type WidgetType,
} from '../../core/bi/dashboardEngine';
import {
  buildCompanionLookupCsvFile,
  buildWhatsAppKpiSummary,
  buildWhatsAppShareUrl,
  renderDashboardToPngBlob,
} from '../../core/bi/dashboardExport';
import {
  INDUSTRY_BI_PRESETS,
  type IndustryPresetSpec,
} from '../../core/bi/industryPresets';
import {
  buildDashboardSmartNarrative,
  evaluateKpiTarget,
} from '../../core/bi/smartNarrative';
import {
  createWorkspaceProfile,
  encodeShareableDashboardHash,
  loadActiveWorkspaceId,
  loadWorkspaces,
  saveActiveWorkspaceId,
  saveWorkspaces,
  type SharedDashboardPayload,
  type WorkspaceProfile,
} from '../../core/bi/workspaces';
import { findJoinCandidates, type SqlJoinType } from '../../core/duckdb/advancedAnalytics';
import { PRESET_LABELS_EN } from '../../core/i18n/translations';
import { useLanguage } from '../LanguageProvider';
import { useSession } from '../SessionProvider';

const PALETTE = ['#2563eb', '#0d9488', '#4f46e5', '#d97706', '#e11d48', '#0284c7', '#16a34a', '#7c3aed'];
const BRAND_SWATCHES = ['#2563eb', '#0d9488', '#4f46e5', '#dc2626', '#d97706', '#0f172a'];

export interface DashboardStudioProps {
  sharedPayload?: SharedDashboardPayload | null;
  onExitSharedView?: () => void;
}

function renderBarVisual(
  series: DashboardChartPoint[],
  accent: string,
  activeFilterValues: string[],
  onToggleSlice?: (label: string) => void
): React.ReactElement {
  if (series.length === 0) {
    return <div style={{ fontSize: '12px', color: 'var(--text-muted)', padding: '16px 0' }}>Tidak ada data pada filter ini.</div>;
  }
  const maxVal = Math.max(...series.map((s) => Math.abs(s.value)), 1);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      {series.map((pt, idx) => {
        const pct = Math.max(3, Math.round((Math.abs(pt.value) / maxVal) * 100));
        const isSelected = activeFilterValues.includes(pt.label);
        const dimmed = activeFilterValues.length > 0 && !isSelected;
        return (
          <button
            key={`${pt.label}_${idx}`}
            type="button"
            onClick={() => onToggleSlice?.(pt.label)}
            title={onToggleSlice ? `Klik untuk cross-filter "${pt.label}"` : pt.label}
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(86px, 128px) 1fr 68px',
              alignItems: 'center',
              gap: '8px',
              padding: '3px 4px',
              border: isSelected ? `1px solid ${accent}` : '1px solid transparent',
              borderRadius: '6px',
              background: isSelected ? 'var(--bg-subtle)' : 'transparent',
              opacity: dimmed ? 0.45 : 1,
              cursor: onToggleSlice ? 'pointer' : 'default',
              textAlign: 'left',
              width: '100%',
            }}
          >
            <span
              style={{
                fontSize: '11.5px',
                color: 'var(--text-secondary)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {pt.label}
            </span>
            <div
              style={{
                height: '12px',
                borderRadius: '999px',
                backgroundColor: 'var(--bg-subtle)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${pct}%`,
                  height: '100%',
                  borderRadius: '999px',
                  backgroundColor: isSelected ? accent : PALETTE[idx % PALETTE.length],
                  transition: 'width 0.25s ease',
                }}
              />
            </div>
            <span
              style={{
                fontSize: '11.5px',
                fontWeight: 600,
                color: 'var(--text-primary)',
                textAlign: 'right',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {formatCompactNumber(pt.value)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function renderLineVisual(series: DashboardChartPoint[], accent: string): React.ReactElement {
  if (series.length < 2) {
    return <div style={{ fontSize: '12px', color: 'var(--text-muted)', padding: '16px 0' }}>Minimal 2 titik waktu diperlukan untuk grafik tren.</div>;
  }
  const width = 560;
  const height = 180;
  const padX = 36;
  const padY = 20;
  const values = series.map((s) => s.value);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const span = maxVal - minVal || 1;

  const coords = series.map((pt, i) => {
    const x = padX + (i / (series.length - 1)) * (width - padX * 2);
    const y = height - padY - ((pt.value - minVal) / span) * (height - padY * 2);
    return { x, y, ...pt };
  });

  const polyline = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const area = `${coords[0]!.x.toFixed(1)},${height - padY} ${polyline} ${coords[coords.length - 1]!.x.toFixed(1)},${height - padY}`;

  return (
    <div style={{ width: '100%', overflowX: 'auto' }}>
      <svg viewBox={`0 0 ${width} ${height + 22}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
        <polygon points={area} fill={accent} fillOpacity={0.12} />
        <polyline fill="none" stroke={accent} strokeWidth={2.4} strokeLinejoin="round" points={polyline} />
        {coords.map((c, idx) => (
          <g key={`${c.label}_${idx}`}>
            <circle cx={c.x} cy={c.y} r={3.5} fill={accent} />
            {(idx === 0 || idx === coords.length - 1 || idx % Math.max(1, Math.ceil(coords.length / 5)) === 0) && (
              <text
                x={c.x}
                y={height + 10}
                textAnchor="middle"
                fontSize="10"
                fill="var(--text-muted)"
              >
                {c.label.slice(0, 10)}
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}

function renderPieVisual(
  series: DashboardChartPoint[],
  activeFilterValues: string[],
  onToggleSlice?: (label: string) => void
): React.ReactElement {
  if (series.length === 0) {
    return <div style={{ fontSize: '12px', color: 'var(--text-muted)', padding: '16px 0' }}>Tidak ada data pada filter ini.</div>;
  }
  const total = series.reduce((sum, s) => sum + Math.max(0, s.value), 0) || 1;
  let cumulative = 0;
  const radius = 58;
  const cx = 72;
  const cy = 72;

  const slices = series.map((pt, idx) => {
    const share = Math.max(0, pt.value) / total;
    const startAngle = cumulative * 2 * Math.PI - Math.PI / 2;
    cumulative += share;
    const endAngle = cumulative * 2 * Math.PI - Math.PI / 2;
    const x1 = cx + radius * Math.cos(startAngle);
    const y1 = cy + radius * Math.sin(startAngle);
    const x2 = cx + radius * Math.cos(endAngle);
    const y2 = cy + radius * Math.sin(endAngle);
    const largeArc = share > 0.5 ? 1 : 0;
    const pathData =
      share >= 0.999
        ? `M ${cx} ${cy - radius} A ${radius} ${radius} 0 1 1 ${cx - 0.01} ${cy - radius} Z`
        : `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius} ${radius} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;

    return {
      ...pt,
      pct: Math.round(share * 1000) / 10,
      color: PALETTE[idx % PALETTE.length]!,
      pathData,
    };
  });

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
      <svg width="144" height="144" viewBox="0 0 144 144" style={{ flexShrink: 0 }}>
        {slices.map((sl, idx) => {
          const isSelected = activeFilterValues.includes(sl.label);
          const dimmed = activeFilterValues.length > 0 && !isSelected;
          return (
            <path
              key={`${sl.label}_${idx}`}
              d={sl.pathData}
              fill={sl.color}
              opacity={dimmed ? 0.35 : 0.92}
              stroke="var(--bg-card)"
              strokeWidth={1.5}
              style={{ cursor: onToggleSlice ? 'pointer' : 'default' }}
              onClick={() => onToggleSlice?.(sl.label)}
            >
              <title>{`${sl.label}: ${formatCompactNumber(sl.value)} (${sl.pct}%)`}</title>
            </path>
          );
        })}
        <circle cx={cx} cy={cy} r={28} fill="var(--bg-card)" />
      </svg>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', flex: 1, minWidth: '140px' }}>
        {slices.map((sl, idx) => {
          const isSelected = activeFilterValues.includes(sl.label);
          return (
            <button
              key={`${sl.label}_leg_${idx}`}
              type="button"
              onClick={() => onToggleSlice?.(sl.label)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                padding: '3px 6px',
                borderRadius: '5px',
                border: isSelected ? `1px solid ${sl.color}` : '1px solid transparent',
                background: isSelected ? 'var(--bg-subtle)' : 'transparent',
                cursor: onToggleSlice ? 'pointer' : 'default',
                fontSize: '11.5px',
                color: 'var(--text-secondary)',
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', overflow: 'hidden' }}>
                <span style={{ width: '9px', height: '9px', borderRadius: '2px', background: sl.color, flexShrink: 0 }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sl.label}</span>
              </span>
              <span style={{ fontWeight: 600, color: 'var(--text-primary)', flexShrink: 0 }}>{sl.pct}%</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function DashboardStudio({
  sharedPayload = null,
  onExitSharedView,
}: DashboardStudioProps): React.ReactElement {
  const { lang, t } = useLanguage();
  const {
    dbSession,
    isDbReady,
    tables,
    tableSchemas,
    uploadFile,
    joinTablesInDb,
    isUploading,
    isCleaningTable,
    activeSessionId,
    sessionDashboardConfig,
    sessionBranding,
    syncSessionDashboard,
  } = useSession();

  const [workspaces, setWorkspaces] = useState<WorkspaceProfile[]>(() => loadWorkspaces());
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>(() =>
    loadActiveWorkspaceId(loadWorkspaces())
  );
  const [selectedTableName, setSelectedTableName] = useState<string>('');
  const [slicers, setSlicers] = useState<ActiveSlicers>({});
  const [slicerOptions, setSlicerOptions] = useState<Record<string, string[]>>({});
  const [widgetResults, setWidgetResults] = useState<Record<string, DashboardWidgetResult>>({});
  const [isQuerying, setIsQuerying] = useState<boolean>(false);

  // Panels/Modals inside Studio
  const [showAddWidget, setShowAddWidget] = useState<boolean>(false);
  const [showConnectors, setShowConnectors] = useState<boolean>(false);
  const [showBranding, setShowBranding] = useState<boolean>(false);
  const [showJoinPanel, setShowJoinPanel] = useState<boolean>(false);
  const [isPresentationMode, setIsPresentationMode] = useState<boolean>(false);
  const [isExportingPng, setIsExportingPng] = useState<boolean>(false);
  const [showSmartNarrative, setShowSmartNarrative] = useState<boolean>(true);
  const [editingTargetId, setEditingTargetId] = useState<string | null>(null);
  const [draftTargetValue, setDraftTargetValue] = useState<string>('');
  const [statusToast, setStatusToast] = useState<string | null>(null);

  // Visual Multi-Table Join form state
  const [joinLeftTable, setJoinLeftTable] = useState<string>('');
  const [joinRightTable, setJoinRightTable] = useState<string>('');
  const [joinLeftCol, setJoinLeftCol] = useState<string>('');
  const [joinRightCol, setJoinRightCol] = useState<string>('');
  const [joinType, setJoinType] = useState<SqlJoinType>('LEFT');

  // Add Widget form state
  const [newWidgetTitle, setNewWidgetTitle] = useState<string>('');
  const [newWidgetType, setNewWidgetType] = useState<WidgetType>('bar');
  const [newWidgetDim, setNewWidgetDim] = useState<string>('');
  const [newWidgetMetric, setNewWidgetMetric] = useState<string>('');
  const [newWidgetAgg, setNewWidgetAgg] = useState<AggregationOp>('AVG');

  // Connector form state
  const [connCapabilities, setConnCapabilities] = useState<ConnectorStatusResponse | null>(null);
  const [connName, setConnName] = useState<string>('Laporan Google Sheets');
  const [connKind, setConnKind] = useState<ConnectorKind>('google_sheets');
  const [connUrl, setConnUrl] = useState<string>('');
  const [connJsonPath, setConnJsonPath] = useState<string>('');
  const [connSql, setConnSql] = useState<string>('SELECT * FROM public.orders LIMIT 500');
  const [connAuthHeader, setConnAuthHeader] = useState<string>('');
  const [connAuthToken, setConnAuthToken] = useState<string>('');
  const [connRefresh, setConnRefresh] = useState<RefreshIntervalOption>('off');
  const [isSyncingConn, setIsSyncingConn] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const templateInputRef = useRef<HTMLInputElement | null>(null);

  const notify = useCallback((msg: string) => {
    setStatusToast(msg);
    setTimeout(() => setStatusToast((prev) => (prev === msg ? null : prev)), 3200);
  }, []);

  const activeWorkspace = useMemo(
    () => workspaces.find((w) => w.id === activeWorkspaceId) ?? workspaces[0]!,
    [activeWorkspaceId, workspaces]
  );

  const updateActiveWorkspace = useCallback(
    (updater: (ws: WorkspaceProfile) => WorkspaceProfile) => {
      setWorkspaces((prev) => {
        const next = prev.map((w) =>
          w.id === activeWorkspace.id ? updater({ ...w, updatedAt: new Date().toISOString() }) : w
        );
        saveWorkspaces(next);
        return next;
      });
    },
    [activeWorkspace.id]
  );

  const isReadOnly = Boolean(sharedPayload) || activeWorkspace.role === 'viewer' || isPresentationMode;
  const branding = sharedPayload ? sharedPayload.branding : activeWorkspace.branding;
  const accent = branding.accentColor || '#2563eb';

  // Pick default table when tables change
  useEffect(() => {
    if (tables.length === 0) {
      setSelectedTableName('');
      return;
    }
    if (!selectedTableName || !tables.some((t) => t.tableName === selectedTableName)) {
      setSelectedTableName(tables[0]!.tableName);
    }
  }, [selectedTableName, tables]);

  const activeSchema = useMemo(
    () => tableSchemas.find((s) => s.tableName === selectedTableName) ?? tableSchemas[0] ?? null,
    [selectedTableName, tableSchemas]
  );

  // Auto-generate dashboard if active workspace has no dashboard or table changed
  const activeDashboard: DashboardConfig | null = useMemo(() => {
    if (sharedPayload) return sharedPayload.dashboard;
    if (!activeSchema) return activeWorkspace.dashboard;
    if (activeWorkspace.dashboard && activeWorkspace.dashboard.tableName === activeSchema.tableName) {
      return activeWorkspace.dashboard;
    }
    return buildAutoDashboardConfig(activeSchema);
  }, [activeSchema, activeWorkspace.dashboard, sharedPayload]);

  const lastRestoredSessionRef = useRef<string>('');

  // Restore saved custom BI Dashboard layout & branding when switching to a saved History session
  useEffect(() => {
    if (sharedPayload) return;
    if (lastRestoredSessionRef.current === activeSessionId) return;
    lastRestoredSessionRef.current = activeSessionId;
    if (sessionDashboardConfig) {
      updateActiveWorkspace((ws) => ({
        ...ws,
        dashboard: sessionDashboardConfig,
        branding: sessionBranding ?? ws.branding,
      }));
      if (sessionDashboardConfig.tableName) {
        setSelectedTableName(sessionDashboardConfig.tableName);
      }
      setSlicers({});
    }
  }, [activeSessionId, sessionBranding, sessionDashboardConfig, sharedPayload, updateActiveWorkspace]);

  // Persist auto-generated dashboard into workspace once schema loads
  useEffect(() => {
    if (sharedPayload || !activeSchema) return;
    if (!activeWorkspace.dashboard || activeWorkspace.dashboard.tableName !== activeSchema.tableName) {
      const generated = buildAutoDashboardConfig(activeSchema);
      updateActiveWorkspace((ws) => ({ ...ws, dashboard: generated }));
      setSlicers({});
    }
  }, [activeSchema, activeWorkspace.dashboard, sharedPayload, updateActiveWorkspace]);

  // Auto-sync active BI dashboard & branding into the active History session for per-session auto-save
  useEffect(() => {
    if (sharedPayload || !activeWorkspace.dashboard) return;
    syncSessionDashboard(activeWorkspace.dashboard, activeWorkspace.branding);
  }, [activeWorkspace.branding, activeWorkspace.dashboard, sharedPayload, syncSessionDashboard]);

  // Fetch distinct slicer values
  useEffect(() => {
    if (sharedPayload || !dbSession || !activeSchema || !activeDashboard) return;
    let cancelled = false;
    void (async () => {
      const nextOpts: Record<string, string[]> = {};
      for (const col of activeDashboard.slicerColumns) {
        nextOpts[col] = await fetchSlicerDistinctValues(dbSession, activeSchema.tableName, col);
      }
      if (!cancelled) setSlicerOptions(nextOpts);
    })();
    return () => {
      cancelled = true;
    };
  }, [activeDashboard, activeSchema, dbSession, sharedPayload]);

  // Execute all widgets live via DuckDB-WASM whenever dashboard or global slicers change
  useEffect(() => {
    if (sharedPayload) {
      setWidgetResults(sharedPayload.snapshotResults);
      return;
    }
    if (!dbSession || !activeSchema || !activeDashboard) return;
    let cancelled = false;
    const allowedCols = new Set(activeSchema.columns.map((c) => c.name));
    setIsQuerying(true);

    void (async () => {
      const entries = await Promise.all(
        activeDashboard.widgets.map(async (w) => {
          const res = await executeDashboardWidgetQuery(
            dbSession,
            activeSchema.tableName,
            w,
            slicers,
            allowedCols
          );
          return [w.id, res] as const;
        })
      );
      if (!cancelled) {
        setWidgetResults(Object.fromEntries(entries));
        setIsQuerying(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeDashboard, activeSchema, dbSession, sharedPayload, slicers]);

  // Load server connector capabilities when connector panel opens
  useEffect(() => {
    if (!showConnectors || connCapabilities) return;
    void checkConnectorCapabilities().then(setConnCapabilities);
  }, [connCapabilities, showConnectors]);

  // Auto-Refresh Scheduler for active workspace connectors
  useEffect(() => {
    if (sharedPayload || !isDbReady) return;
    const scheduled = activeWorkspace.connectors.filter((c) => c.refreshInterval !== 'off');
    if (scheduled.length === 0) return;

    const timers = scheduled.map((conn) => {
      const ms = REFRESH_INTERVAL_MS[conn.refreshInterval];
      if (!ms) return null;
      return window.setInterval(() => {
        void fetchConnectorAsFile({ config: conn })
          .then(async ({ file, rowCount }) => {
            await uploadFile(file, false);
            updateActiveWorkspace((ws) => ({
              ...ws,
              connectors: ws.connectors.map((c) =>
                c.id === conn.id
                  ? { ...c, lastSyncedAt: new Date().toISOString(), lastRowCount: rowCount }
                  : c
              ),
            }));
          })
          .catch(() => {
            // Silent background retry on next tick
          });
      }, ms);
    });

    return () => {
      timers.forEach((t) => {
        if (t !== null) window.clearInterval(t);
      });
    };
  }, [activeWorkspace.connectors, isDbReady, sharedPayload, updateActiveWorkspace, uploadFile]);

  const toggleCrossFilter = useCallback(
    (columnName: string | undefined, value: string) => {
      if (!columnName || sharedPayload) return;
      setSlicers((prev) => {
        const cur = prev[columnName] ?? [];
        const nextVals = cur.includes(value)
          ? cur.filter((v) => v !== value)
          : [...cur, value];
        return { ...prev, [columnName]: nextVals };
      });
    },
    [sharedPayload]
  );

  const handleAddWidget = useCallback(() => {
    if (!activeDashboard || !activeSchema || isReadOnly) return;
    const numericCol = activeSchema.columns.find((c) => c.mean !== null)?.name;
    const catCol = activeSchema.columns.find((c) => c.topCategories && c.topCategories.length >= 2)?.name;

    const widget: DashboardWidgetConfig = {
      id: `w_${Date.now()}`,
      title:
        newWidgetTitle.trim() ||
        `${newWidgetType.toUpperCase()} ${newWidgetMetric || newWidgetDim || activeSchema.tableName}`,
      type: newWidgetType,
      dimensionColumn: newWidgetType === 'kpi' ? undefined : newWidgetDim || catCol,
      metricColumn: newWidgetAgg === 'COUNT' ? undefined : newWidgetMetric || numericCol,
      aggregation: newWidgetAgg,
      limit: 10,
      span: newWidgetType === 'line' || newWidgetType === 'table' ? 'full' : 'half',
      accentColor: accent,
    };

    updateActiveWorkspace((ws) => ({
      ...ws,
      dashboard: {
        ...activeDashboard,
        widgets: [...activeDashboard.widgets, widget],
        updatedAt: new Date().toISOString(),
      },
    }));
    setNewWidgetTitle('');
    setShowAddWidget(false);
    notify('Widget baru ditambahkan ke kanvas Dashboard.');
  }, [
    accent,
    activeDashboard,
    activeSchema,
    isReadOnly,
    newWidgetAgg,
    newWidgetDim,
    newWidgetMetric,
    newWidgetTitle,
    newWidgetType,
    notify,
    updateActiveWorkspace,
  ]);

  const handleDeleteWidget = useCallback(
    (widgetId: string) => {
      if (!activeDashboard || isReadOnly) return;
      updateActiveWorkspace((ws) => ({
        ...ws,
        dashboard: {
          ...activeDashboard,
          widgets: activeDashboard.widgets.filter((w) => w.id !== widgetId),
          updatedAt: new Date().toISOString(),
        },
      }));
    },
    [activeDashboard, isReadOnly, updateActiveWorkspace]
  );

  const handleToggleSpan = useCallback(
    (widgetId: string) => {
      if (!activeDashboard || isReadOnly) return;
      updateActiveWorkspace((ws) => ({
        ...ws,
        dashboard: {
          ...activeDashboard,
          widgets: activeDashboard.widgets.map((w) =>
            w.id === widgetId ? { ...w, span: w.span === 'full' ? 'half' : 'full' } : w
          ),
          updatedAt: new Date().toISOString(),
        },
      }));
    },
    [activeDashboard, isReadOnly, updateActiveWorkspace]
  );

  const handleSyncConnector = useCallback(async () => {
    if (!isDbReady || isSyncingConn) return;
    if (connKind !== 'postgres' && !connUrl.trim()) {
      notify('Masukkan URL HTTPS endpoint terlebih dahulu.');
      return;
    }
    setIsSyncingConn(true);
    try {
      const nextConn: DataConnectorConfig = {
        id: `conn_${Date.now()}`,
        name: connName.trim() || 'Live Source',
        kind: connKind,
        endpointUrl: connUrl.trim(),
        jsonPath: connJsonPath.trim() || undefined,
        sqlQuery: connKind === 'postgres' ? connSql.trim() : undefined,
        authHeaderName: connAuthHeader.trim() || undefined,
        refreshInterval: connRefresh,
      };
      const { file, rowCount } = await fetchConnectorAsFile({
        config: nextConn,
        authHeaderValue: connAuthToken.trim() || undefined,
      });
      await uploadFile(file, false);
      const savedConn: DataConnectorConfig = {
        ...nextConn,
        lastSyncedAt: new Date().toISOString(),
        lastRowCount: rowCount,
      };
      updateActiveWorkspace((ws) => ({
        ...ws,
        connectors: [savedConn, ...ws.connectors.filter((c) => c.name !== savedConn.name)].slice(0, 6),
      }));
      setShowConnectors(false);
      notify(`Berhasil menyinkronkan ${rowCount.toLocaleString('id-ID')} baris dari ${savedConn.name}.`);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Gagal menyinkronkan sumber data.');
    } finally {
      setIsSyncingConn(false);
    }
  }, [
    connAuthHeader,
    connAuthToken,
    connJsonPath,
    connKind,
    connName,
    connRefresh,
    connSql,
    connUrl,
    isDbReady,
    isSyncingConn,
    notify,
    updateActiveWorkspace,
    uploadFile,
  ]);

  const handleShareReadOnlyLink = useCallback(() => {
    if (!activeDashboard) return;
    const hash = encodeShareableDashboardHash({
      version: 1,
      sharedAt: new Date().toISOString(),
      workspaceName: activeWorkspace.name,
      branding,
      dashboard: activeDashboard,
      slicers,
      snapshotResults: widgetResults,
    });
    const shareUrl = `${window.location.origin}${window.location.pathname}${hash}`;
    void navigator.clipboard.writeText(shareUrl);
    notify('Tautan Read-Only (Viewer) disalin! Aman dibagikan tanpa baris data mentah.');
  }, [activeDashboard, activeWorkspace.name, branding, notify, slicers, widgetResults]);

  const handleExportTemplate = useCallback(() => {
    if (!activeDashboard) return;
    const json = exportDashboardTemplateJson(activeDashboard, branding);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeDashboard.tableName || 'tabula'}-dashboard-template.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    notify('Template Dashboard (.json) berhasil diunduh.');
  }, [activeDashboard, branding, notify]);

  const handleImportTemplate = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      const text = await file.text();
      const parsed = parseDashboardTemplateJson(text);
      if (!parsed) {
        notify('Berkas template dashboard tidak valid.');
        return;
      }
      updateActiveWorkspace((ws) => ({
        ...ws,
        dashboard: {
          ...parsed.dashboard,
          tableName: activeSchema?.tableName || parsed.dashboard.tableName,
        },
        branding: parsed.branding ?? ws.branding,
      }));
      notify(`Template "${parsed.dashboard.title}" berhasil dimuat.`);
    },
    [activeSchema?.tableName, notify, updateActiveWorkspace]
  );

  const handlePrintBrandedPdf = useCallback(() => {
    if (!activeDashboard) return;
    const popup = window.open('', '_blank');
    if (!popup) {
      notify('Izinkan pop-up browser untuk mencetak PDF Dashboard.');
      return;
    }
    const html = buildBrandedDashboardPrintHtml({
      config: activeDashboard,
      results: widgetResults,
      slicers: sharedPayload ? sharedPayload.slicers : slicers,
      branding,
    });
    popup.document.write(html);
    popup.document.close();
  }, [activeDashboard, branding, notify, sharedPayload, slicers, widgetResults]);

  const handleCreateWorkspace = useCallback(() => {
    const name = window.prompt('Nama Workspace baru (mis. Divisi Sales / Klien PT ABC):');
    if (!name?.trim()) return;
    const created = createWorkspaceProfile({ name: name.trim(), division: 'Divisi Analitik' });
    const next = [...workspaces, created];
    setWorkspaces(next);
    saveWorkspaces(next);
    setActiveWorkspaceId(created.id);
    saveActiveWorkspaceId(created.id);
    notify(`Workspace "${created.name}" aktif.`);
  }, [notify, workspaces]);

  const handleLoadIndustryPreset = useCallback(
    async (preset: IndustryPresetSpec) => {
      if (!isDbReady || isUploading) return;
      const file = preset.buildFile();
      await uploadFile(file, false);
      updateActiveWorkspace((ws) => ({
        ...ws,
        branding: { ...preset.branding },
      }));
      notify(`Template industri "${preset.label}" berhasil dimuat.`);
    },
    [isDbReady, isUploading, notify, updateActiveWorkspace, uploadFile]
  );

  const joinCandidates = useMemo(() => findJoinCandidates(tableSchemas), [tableSchemas]);

  // Auto-populate Visual Join table/column selections when schemas change
  useEffect(() => {
    if (tableSchemas.length < 2) return;
    const firstCand = joinCandidates[0];
    if (firstCand) {
      setJoinLeftTable((prev) => (tableSchemas.some((s) => s.tableName === prev) ? prev : firstCand.leftTable));
      setJoinRightTable((prev) => (tableSchemas.some((s) => s.tableName === prev) ? prev : firstCand.rightTable));
      setJoinLeftCol((prev) => prev || firstCand.joinCol);
      setJoinRightCol((prev) => prev || firstCand.rightJoinCol || firstCand.joinCol);
    } else {
      const left = tableSchemas[0]!;
      const right = tableSchemas[1]!;
      setJoinLeftTable((prev) => (tableSchemas.some((s) => s.tableName === prev) ? prev : left.tableName));
      setJoinRightTable((prev) => (tableSchemas.some((s) => s.tableName === prev) ? prev : right.tableName));
      setJoinLeftCol((prev) => prev || left.columns[0]?.name || '');
      setJoinRightCol((prev) => prev || right.columns[0]?.name || '');
    }
  }, [joinCandidates, tableSchemas]);

  // Allow exiting Presentation Mode with Escape key
  useEffect(() => {
    if (!isPresentationMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsPresentationMode(false);
        if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => {});
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPresentationMode]);

  const handleTogglePresentation = useCallback(() => {
    setIsPresentationMode((prev) => {
      const next = !prev;
      if (next) {
        setShowAddWidget(false);
        setShowConnectors(false);
        setShowBranding(false);
        setShowJoinPanel(false);
        if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
          void document.documentElement.requestFullscreen().catch(() => {});
        }
      } else if (document.fullscreenElement && document.exitFullscreen) {
        void document.exitFullscreen().catch(() => {});
      }
      return next;
    });
  }, []);

  const handleShareWhatsApp = useCallback(async () => {
    if (!activeDashboard) return;
    const effectiveSlicers = sharedPayload ? sharedPayload.slicers : slicers;
    const hash = encodeShareableDashboardHash({
      version: 1,
      sharedAt: new Date().toISOString(),
      workspaceName: activeWorkspace.name,
      branding,
      dashboard: activeDashboard,
      slicers: effectiveSlicers,
      snapshotResults: widgetResults,
    });
    const fullUrl = `${window.location.origin}${window.location.pathname}${hash}`;
    const summary = buildWhatsAppKpiSummary({
      config: activeDashboard,
      results: widgetResults,
      slicers: effectiveSlicers,
      branding,
      shareUrl: fullUrl.length <= 1600 ? fullUrl : undefined,
    });
    try {
      await navigator.clipboard.writeText(summary);
    } catch {
      // Clipboard may be blocked in some contexts; WhatsApp intent still works
    }
    window.open(buildWhatsAppShareUrl(summary), '_blank', 'noopener,noreferrer');
    notify('Ringkasan KPI dibuka di WhatsApp & disalin ke clipboard.');
  }, [activeDashboard, activeWorkspace.name, branding, notify, sharedPayload, slicers, widgetResults]);

  const handleDownloadPng = useCallback(async () => {
    if (!activeDashboard || isExportingPng) return;
    setIsExportingPng(true);
    try {
      const blob = await renderDashboardToPngBlob({
        config: activeDashboard,
        results: widgetResults,
        slicers: sharedPayload ? sharedPayload.slicers : slicers,
        branding,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const slug = activeDashboard.title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
      a.href = url;
      a.download = `${slug || 'tabula_dashboard'}.png`;
      a.click();
      URL.revokeObjectURL(url);
      notify('Gambar PNG Dashboard (HD) berhasil diunduh.');
    } catch (err: unknown) {
      notify(`Gagal mengunduh PNG: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsExportingPng(false);
    }
  }, [activeDashboard, branding, isExportingPng, notify, sharedPayload, slicers, widgetResults]);

  const handleLoadCompanionDemoTable = useCallback(async () => {
    if (!activeSchema || !isDbReady || isUploading) return;
    const companion = buildCompanionLookupCsvFile(activeSchema);
    if (!companion) {
      notify('Tabel aktif tidak memiliki kolom kategori yang cocok untuk tabel referensi.');
      return;
    }
    await uploadFile(companion.file, true);
    setJoinLeftTable(activeSchema.tableName);
    setJoinLeftCol(companion.keyColumn);
    setJoinRightCol(companion.keyColumn);
    notify(`Tabel referensi "${companion.file.name}" siap digabung lewat kolom "${companion.keyColumn}".`);
  }, [activeSchema, isDbReady, isUploading, notify, uploadFile]);

  const handleExecuteVisualJoin = useCallback(async () => {
    if (!joinLeftTable || !joinRightTable || !joinLeftCol || !joinRightCol) {
      notify('Pilih kedua tabel dan kolom kunci terlebih dahulu.');
      return;
    }
    if (joinLeftTable === joinRightTable) {
      notify('Pilih dua tabel yang berbeda untuk digabungkan.');
      return;
    }
    const joinedName = await joinTablesInDb(
      joinLeftTable,
      joinRightTable,
      joinLeftCol,
      joinRightCol,
      joinType
    );
    if (joinedName) {
      setSelectedTableName(joinedName);
      setSlicers({});
      setShowJoinPanel(false);
      notify(`Tabel gabungan "${joinedName}" berhasil dibuat & langsung aktif di Dashboard BI!`);
    }
  }, [joinLeftCol, joinLeftTable, joinRightCol, joinRightTable, joinTablesInDb, joinType, notify]);

  const leftJoinSchema = useMemo(
    () => tableSchemas.find((s) => s.tableName === joinLeftTable) ?? null,
    [joinLeftTable, tableSchemas]
  );
  const rightJoinSchema = useMemo(
    () => tableSchemas.find((s) => s.tableName === joinRightTable) ?? null,
    [joinRightTable, tableSchemas]
  );

  const handleSaveKpiTarget = useCallback(
    (widgetId: string, rawVal: string) => {
      const trimmed = rawVal.trim();
      const parsed = trimmed === '' ? undefined : Number(trimmed);
      if (trimmed !== '' && !Number.isFinite(parsed)) {
        notify(lang === 'en' ? 'Target must be a valid number.' : 'Target harus berupa angka valid.');
        return;
      }
      updateActiveWorkspace((ws) => {
        if (!ws.dashboard) return ws;
        return {
          ...ws,
          dashboard: {
            ...ws.dashboard,
            widgets: ws.dashboard.widgets.map((w) =>
              w.id === widgetId ? { ...w, targetValue: parsed } : w
            ),
            updatedAt: new Date().toISOString(),
          },
        };
      });
      setEditingTargetId(null);
      notify(
        parsed === undefined
          ? lang === 'en'
            ? 'KPI target cleared.'
            : 'Target KPI dihapus.'
          : lang === 'en'
            ? `KPI target set to ${parsed.toLocaleString()}.`
            : `Target KPI diatur ke ${parsed.toLocaleString()}.`
      );
    },
    [lang, notify, updateActiveWorkspace]
  );

  const smartNarrative = useMemo(() => {
    if (!activeDashboard) return null;
    return buildDashboardSmartNarrative({
      config: activeDashboard,
      results: widgetResults,
      slicers: sharedPayload ? sharedPayload.slicers : slicers,
      lang,
    });
  }, [activeDashboard, lang, sharedPayload, slicers, widgetResults]);

  const activeFilterCount = Object.values(slicers).reduce((acc, arr) => acc + arr.length, 0);
  const kpiWidgets = activeDashboard?.widgets.filter((w) => w.type === 'kpi') ?? [];
  const visualWidgets = activeDashboard?.widgets.filter((w) => w.type !== 'kpi') ?? [];

  return (
    <div
      style={
        isPresentationMode
          ? {
              position: 'fixed',
              inset: 0,
              zIndex: 9999,
              overflowY: 'auto',
              backgroundColor: 'var(--bg-app)',
              padding: '24px 32px',
            }
          : {
              flex: 1,
              minHeight: 0,
              overflowY: 'auto',
              backgroundColor: 'var(--bg-app)',
              padding: '16px',
            }
      }
    >
      <div
        style={{
          maxWidth: isPresentationMode ? '1380px' : '1160px',
          margin: '0 auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
        }}
      >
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
          ref={templateInputRef}
          type="file"
          accept=".json"
          style={{ display: 'none' }}
          onChange={(e) => void handleImportTemplate(e)}
        />

        {/* Shared Read-Only Viewer Banner */}
        {sharedPayload && (
          <div
            style={{
              padding: '10px 14px',
              borderRadius: '8px',
              backgroundColor: 'var(--badge-blue-bg)',
              border: '1px solid var(--badge-blue-border)',
              color: 'var(--badge-blue-text)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              flexWrap: 'wrap',
              fontSize: '12px',
            }}
          >
            <span>
              <strong>Mode Viewer (Read-Only)</strong> — Dibagikan dari workspace{' '}
              <strong>{sharedPayload.workspaceName}</strong> ({branding.companyName}).
            </span>
            {onExitSharedView && (
              <button
                type="button"
                onClick={onExitSharedView}
                style={{
                  padding: '4px 10px',
                  borderRadius: '6px',
                  border: '1px solid var(--badge-blue-border)',
                  backgroundColor: 'var(--bg-card)',
                  color: 'var(--text-primary)',
                  fontSize: '11.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Buka Workspace Saya
              </button>
            )}
          </div>
        )}

        {/* Enterprise BI Top Control Bar */}
        <div
          style={{
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border-light)',
            borderTop: `3px solid ${accent}`,
            borderRadius: '10px',
            padding: '14px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: accent }}>
                {branding.companyName} · {branding.reportSubtitle}
              </div>
              <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px' }}>
                {activeDashboard?.title ?? 'Tabula BI Dashboard Studio'}
              </div>
            </div>

            {isPresentationMode ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => void handleShareWhatsApp()}
                  style={{
                    height: '32px',
                    padding: '0 12px',
                    borderRadius: '6px',
                    border: '1px solid #16a34a',
                    backgroundColor: 'var(--bg-card)',
                    color: '#15803d',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {t.biShareWa}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownloadPng()}
                  disabled={isExportingPng}
                  style={{
                    height: '32px',
                    padding: '0 12px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-strong)',
                    backgroundColor: 'var(--bg-card)',
                    color: 'var(--text-primary)',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: isExportingPng ? 'wait' : 'pointer',
                  }}
                >
                  {isExportingPng ? t.biRenderingPng : t.biDownloadPng}
                </button>
                <button
                  type="button"
                  onClick={handleTogglePresentation}
                  style={{
                    height: '32px',
                    padding: '0 14px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: accent,
                    color: '#ffffff',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {t.biExitPresentation}
                </button>
              </div>
            ) : (
              !sharedPayload && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <select
                    aria-label="Pilih Workspace"
                    value={activeWorkspace.id}
                    onChange={(e) => {
                      setActiveWorkspaceId(e.target.value);
                      saveActiveWorkspaceId(e.target.value);
                    }}
                    style={{
                      height: '30px',
                      padding: '0 8px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-strong)',
                      backgroundColor: 'var(--bg-muted)',
                      color: 'var(--text-primary)',
                      fontSize: '12px',
                    }}
                  >
                    {workspaces.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleCreateWorkspace}
                    style={{
                      height: '30px',
                      padding: '0 9px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-strong)',
                      backgroundColor: 'var(--bg-card)',
                      color: 'var(--text-secondary)',
                      fontSize: '11.5px',
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    {t.biNewWorkspace}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateActiveWorkspace((ws) => ({
                        ...ws,
                        role: ws.role === 'editor' ? 'viewer' : 'editor',
                      }))
                    }
                    style={{
                      height: '30px',
                      padding: '0 9px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-strong)',
                      backgroundColor: isReadOnly ? 'var(--badge-amber-bg)' : 'var(--badge-green-bg)',
                      color: isReadOnly ? 'var(--badge-amber-text)' : 'var(--badge-green-text)',
                      fontSize: '11.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {isReadOnly ? t.biRoleViewer : t.biRoleEditor}
                  </button>
                </div>
              )
            )}
          </div>

          {/* Action Buttons Row (hidden in Presentation Mode for clean boardroom view) */}
          {!isPresentationMode && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                {!isReadOnly && activeSchema && (
                  <button
                    type="button"
                    onClick={() => setShowAddWidget((v) => !v)}
                    style={{
                      padding: '6px 11px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: accent,
                      color: '#ffffff',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {t.biAddWidget}
                  </button>
                )}
                {!isReadOnly && (
                  <button
                    type="button"
                    onClick={() => setShowConnectors((v) => !v)}
                    style={{
                      padding: '6px 11px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-strong)',
                      backgroundColor: showConnectors ? 'var(--bg-subtle)' : 'var(--bg-card)',
                      color: 'var(--text-primary)',
                      fontSize: '12px',
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    {t.biConnectors}
                  </button>
                )}
                {!isReadOnly && activeSchema && (
                  <button
                    type="button"
                    onClick={() => setShowJoinPanel((v) => !v)}
                    style={{
                      padding: '6px 11px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-strong)',
                      backgroundColor: showJoinPanel ? 'var(--bg-subtle)' : 'var(--bg-card)',
                      color: 'var(--text-primary)',
                      fontSize: '12px',
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    {t.biVisualJoin}{tables.length >= 2 ? ` (${tables.length})` : ''}
                  </button>
                )}
                {!isReadOnly && (
                  <button
                    type="button"
                    onClick={() => setShowBranding((v) => !v)}
                    style={{
                      padding: '6px 11px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-strong)',
                      backgroundColor: showBranding ? 'var(--bg-subtle)' : 'var(--bg-card)',
                      color: 'var(--text-primary)',
                      fontSize: '12px',
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    {t.biWhiteLabel}
                  </button>
                )}
              </div>

              {activeDashboard && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={handleTogglePresentation}
                    style={{
                      padding: '6px 11px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-strong)',
                      backgroundColor: 'var(--bg-muted)',
                      color: 'var(--text-primary)',
                      fontSize: '11.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {t.biPresentationMode}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleShareWhatsApp()}
                    style={{
                      padding: '6px 10px',
                      borderRadius: '6px',
                      border: '1px solid #16a34a',
                      backgroundColor: 'var(--bg-card)',
                      color: '#15803d',
                      fontSize: '11.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {t.biShareWa}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDownloadPng()}
                    disabled={isExportingPng}
                    style={{
                      padding: '6px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-strong)',
                      backgroundColor: 'var(--bg-card)',
                      color: 'var(--text-primary)',
                      fontSize: '11.5px',
                      fontWeight: 500,
                      cursor: isExportingPng ? 'wait' : 'pointer',
                    }}
                  >
                    {isExportingPng ? 'PNG...' : t.biDownloadPng}
                  </button>
                  {!sharedPayload && (
                    <>
                      <button
                        type="button"
                        onClick={handleShareReadOnlyLink}
                        style={{
                          padding: '6px 10px',
                          borderRadius: '6px',
                          border: '1px solid var(--border-strong)',
                          backgroundColor: 'var(--bg-card)',
                          color: 'var(--text-primary)',
                          fontSize: '11.5px',
                          fontWeight: 500,
                          cursor: 'pointer',
                        }}
                      >
                        {t.biViewerLink}
                      </button>
                      <button
                        type="button"
                        onClick={handleExportTemplate}
                        style={{
                          padding: '6px 10px',
                          borderRadius: '6px',
                          border: '1px solid var(--border-strong)',
                          backgroundColor: 'var(--bg-card)',
                          color: 'var(--text-secondary)',
                          fontSize: '11.5px',
                          cursor: 'pointer',
                        }}
                      >
                        {t.biSaveTemplate}
                      </button>
                      {!isReadOnly && (
                        <button
                          type="button"
                          onClick={() => templateInputRef.current?.click()}
                          style={{
                            padding: '6px 10px',
                            borderRadius: '6px',
                            border: '1px solid var(--border-strong)',
                            backgroundColor: 'var(--bg-card)',
                            color: 'var(--text-secondary)',
                            fontSize: '11.5px',
                            cursor: 'pointer',
                          }}
                        >
                          {t.biLoadTemplate}
                        </button>
                      )}
                    </>
                  )}
                  <button
                    type="button"
                    onClick={handlePrintBrandedPdf}
                    style={{
                      padding: '6px 11px',
                      borderRadius: '6px',
                      border: `1px solid ${accent}`,
                      backgroundColor: 'var(--bg-card)',
                      color: accent,
                      fontSize: '11.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {t.biPrintPdf}
                  </button>
                </div>
              )}
            </div>
          )}

          {statusToast && (
            <div style={{ fontSize: '12px', color: 'var(--badge-blue-text)', fontWeight: 500 }}>
              {statusToast}
            </div>
          )}
        </div>

        {/* Visual Multi-Table Auto-Join Drawer */}
        {showJoinPanel && !isReadOnly && (
          <div
            style={{
              backgroundColor: 'var(--bg-card)',
              border: '1px solid var(--border-strong)',
              borderRadius: '10px',
              padding: '14px 16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {t.biJoinTitle}
                </div>
                <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                  {t.biJoinSubtitle}
                </div>
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                style={{
                  padding: '5px 10px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-muted)',
                  color: 'var(--text-primary)',
                  fontSize: '11.5px',
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                {t.biJoinUploadSecond}
              </button>
            </div>

            {tableSchemas.length < 2 ? (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--bg-subtle)',
                  border: '1px dashed var(--border-strong)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  flexWrap: 'wrap',
                }}
              >
                <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                  {t.biJoinSingleTableHint}
                </span>
                {activeSchema && (
                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => void handleLoadCompanionDemoTable()}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: accent,
                      color: '#ffffff',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: isUploading ? 'wait' : 'pointer',
                    }}
                  >
                    {t.biJoinCreateCompanionBtn}
                  </button>
                )}
              </div>
            ) : (
              <>
                {joinCandidates.length > 0 && (
                  <div style={{ fontSize: '11.5px', color: 'var(--badge-green-text)', backgroundColor: 'var(--badge-green-bg)', padding: '6px 10px', borderRadius: '6px' }}>
                    {lang === 'en' ? 'Auto-detected matching key:' : 'Kolom kunci cocok terdeteksi otomatis:'}{' '}
                    <strong>{joinCandidates[0]!.leftTable}.{joinCandidates[0]!.joinCol}</strong> = <strong>{joinCandidates[0]!.rightTable}.{joinCandidates[0]!.rightJoinCol}</strong>
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '10px' }}>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                    {t.biJoinLeftTable}
                    <select
                      value={joinLeftTable}
                      onChange={(e) => {
                        const nextName = e.target.value;
                        setJoinLeftTable(nextName);
                        const s = tableSchemas.find((t) => t.tableName === nextName);
                        if (s?.columns[0]) setJoinLeftCol(s.columns[0].name);
                      }}
                      style={{ padding: '7px 8px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)', fontSize: '12px' }}
                    >
                      {tableSchemas.map((s) => (
                        <option key={s.tableName} value={s.tableName}>
                          {s.tableName} ({s.rowCount} {lang === 'en' ? 'rows' : 'baris'})
                        </option>
                      ))}
                    </select>
                  </label>

                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                    {t.biJoinLeftKey}
                    <select
                      value={joinLeftCol}
                      onChange={(e) => setJoinLeftCol(e.target.value)}
                      style={{ padding: '7px 8px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)', fontSize: '12px' }}
                    >
                      {(leftJoinSchema?.columns ?? []).map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                    {t.biJoinType}
                    <select
                      value={joinType}
                      onChange={(e) => setJoinType(e.target.value as SqlJoinType)}
                      style={{ padding: '7px 8px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)', fontSize: '12px' }}
                    >
                      <option value="LEFT">
                        {lang === 'en' ? 'LEFT JOIN (Keep all left rows)' : 'LEFT JOIN (Pertahankan semua baris kiri)'}
                      </option>
                      <option value="INNER">
                        {lang === 'en' ? 'INNER JOIN (Matching rows only)' : 'INNER JOIN (Hanya data yang cocok)'}
                      </option>
                      <option value="FULL">
                        {lang === 'en' ? 'FULL OUTER JOIN (All rows from both)' : 'FULL OUTER JOIN (Semua data keduanya)'}
                      </option>
                    </select>
                  </label>

                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                    {t.biJoinRightTable}
                    <select
                      value={joinRightTable}
                      onChange={(e) => {
                        const nextName = e.target.value;
                        setJoinRightTable(nextName);
                        const s = tableSchemas.find((t) => t.tableName === nextName);
                        if (s?.columns[0]) setJoinRightCol(s.columns[0].name);
                      }}
                      style={{ padding: '7px 8px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)', fontSize: '12px' }}
                    >
                      {tableSchemas.map((s) => (
                        <option key={s.tableName} value={s.tableName}>
                          {s.tableName} ({s.rowCount} {lang === 'en' ? 'rows' : 'baris'})
                        </option>
                      ))}
                    </select>
                  </label>

                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                    {t.biJoinRightKey}
                    <select
                      value={joinRightCol}
                      onChange={(e) => setJoinRightCol(e.target.value)}
                      style={{ padding: '7px 8px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)', fontSize: '12px' }}
                    >
                      {(rightJoinSchema?.columns ?? []).map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setShowJoinPanel(false)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-strong)',
                      backgroundColor: 'var(--bg-card)',
                      color: 'var(--text-secondary)',
                      fontSize: '12px',
                      cursor: 'pointer',
                    }}
                  >
                    {t.biClose}
                  </button>
                  <button
                    type="button"
                    disabled={isCleaningTable || joinLeftTable === joinRightTable}
                    onClick={() => void handleExecuteVisualJoin()}
                    style={{
                      padding: '6px 14px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: accent,
                      color: '#ffffff',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: isCleaningTable ? 'wait' : 'pointer',
                      opacity: joinLeftTable === joinRightTable ? 0.5 : 1,
                    }}
                  >
                    {isCleaningTable ? t.biJoinExecutingBtn : t.biJoinExecuteBtn}
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* White-Label Branding Drawer */}
        {showBranding && !isReadOnly && (
          <div
            style={{
              backgroundColor: 'var(--bg-card)',
              border: '1px solid var(--border-strong)',
              borderRadius: '10px',
              padding: '14px 16px',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: '10px',
            }}
          >
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-secondary)' }}>
              {lang === 'en' ? 'Company Name (Report Header)' : 'Nama Perusahaan (Kop Laporan)'}
              <input
                value={branding.companyName}
                onChange={(e) =>
                  updateActiveWorkspace((ws) => ({
                    ...ws,
                    branding: { ...ws.branding, companyName: e.target.value },
                  }))
                }
                style={{
                  padding: '7px 9px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-muted)',
                  color: 'var(--text-primary)',
                  fontSize: '12.5px',
                }}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-secondary)' }}>
              {lang === 'en' ? 'Executive Report Subtitle' : 'Subjudul Laporan Eksekutif'}
              <input
                value={branding.reportSubtitle}
                onChange={(e) =>
                  updateActiveWorkspace((ws) => ({
                    ...ws,
                    branding: { ...ws.branding, reportSubtitle: e.target.value },
                  }))
                }
                style={{
                  padding: '7px 9px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-muted)',
                  color: 'var(--text-primary)',
                  fontSize: '12.5px',
                }}
              />
            </label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12px', color: 'var(--text-secondary)' }}>
              <span>{lang === 'en' ? 'Brand Accent Color' : 'Warna Aksen Perusahaan'}</span>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                {BRAND_SWATCHES.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    onClick={() =>
                      updateActiveWorkspace((ws) => ({
                        ...ws,
                        branding: { ...ws.branding, accentColor: swatch },
                      }))
                    }
                    aria-label={`Color ${swatch}`}
                    style={{
                      width: '24px',
                      height: '24px',
                      borderRadius: '999px',
                      backgroundColor: swatch,
                      border: branding.accentColor === swatch ? '2px solid var(--text-primary)' : '2px solid transparent',
                      cursor: 'pointer',
                    }}
                  />
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Live Data Connectors & Auto-Refresh Panel (Module 2) */}
        {showConnectors && !isReadOnly && (
          <div
            style={{
              backgroundColor: 'var(--bg-card)',
              border: '1px solid var(--border-strong)',
              borderRadius: '10px',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
              <div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {lang === 'en'
                    ? 'Live Data Connectors & Auto-Refresh'
                    : 'Konektor Sumber Data Langsung & Auto-Refresh'}
                </div>
                <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                  {lang === 'en'
                    ? 'Connect public Google Sheets, REST JSON APIs, CSV/TSV URLs, or Read-Only PostgreSQL (Enterprise Docker).'
                    : 'Hubungkan Google Sheets publik, REST JSON API, URL CSV/TSV, atau PostgreSQL Read-Only (Edisi Docker Enterprise).'}
                </div>
              </div>
              <span style={{ fontSize: '11px', padding: '3px 8px', borderRadius: '999px', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
                {connCapabilities?.postgresEnabled
                  ? lang === 'en'
                    ? 'Self-Hosted Enterprise (PostgreSQL Active)'
                    : 'Mode Self-Hosted Enterprise (PostgreSQL Aktif)'
                  : lang === 'en'
                    ? 'Cloud Edge Mode (Sheets, REST JSON & CSV)'
                    : 'Mode Cloud Edge (Sheets, REST JSON & CSV Aktif)'}
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                {lang === 'en' ? 'Connector Type' : 'Jenis Konektor'}
                <select
                  value={connKind}
                  onChange={(e) => setConnKind(e.target.value as ConnectorKind)}
                  style={{ padding: '7px 9px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)' }}
                >
                  <option value="google_sheets">
                    {lang === 'en' ? 'Google Sheets (1-Click Public Link)' : 'Google Sheets (1-Klik Link Publik)'}
                  </option>
                  <option value="rest_json">REST JSON API (HTTPS)</option>
                  <option value="csv_url">
                    {lang === 'en' ? 'Direct CSV / TSV URL' : 'URL CSV / TSV Langsung'}
                  </option>
                  <option value="postgres">PostgreSQL (Read-Only Enterprise)</option>
                </select>
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                {lang === 'en' ? 'Source Name' : 'Nama Sumber'}
                <input
                  value={connName}
                  onChange={(e) => setConnName(e.target.value)}
                  style={{ padding: '7px 9px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                {lang === 'en' ? 'Auto-Refresh Schedule' : 'Jadwal Auto-Refresh'}
                <select
                  value={connRefresh}
                  onChange={(e) => setConnRefresh(e.target.value as RefreshIntervalOption)}
                  style={{ padding: '7px 9px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)' }}
                >
                  <option value="off">{lang === 'en' ? 'Manual (Off)' : 'Manual (Mati)'}</option>
                  <option value="1m">{lang === 'en' ? 'Every 1 minute' : 'Setiap 1 menit'}</option>
                  <option value="5m">{lang === 'en' ? 'Every 5 minutes' : 'Setiap 5 menit'}</option>
                  <option value="15m">{lang === 'en' ? 'Every 15 minutes' : 'Setiap 15 menit'}</option>
                  <option value="1h">{lang === 'en' ? 'Every 1 hour' : 'Setiap 1 jam'}</option>
                </select>
              </label>
            </div>

            {connKind === 'postgres' ? (
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                {lang === 'en'
                  ? 'Read-Only SQL Query (SELECT / WITH, max 5,000 rows)'
                  : 'Kueri SQL Read-Only (SELECT / WITH, maks 5.000 baris)'}
                <textarea
                  rows={3}
                  value={connSql}
                  onChange={(e) => setConnSql(e.target.value)}
                  style={{ padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)', fontFamily: 'monospace', fontSize: '12px' }}
                />
              </label>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                  {connKind === 'google_sheets'
                    ? lang === 'en'
                      ? 'Google Sheets Link (Access: Anyone with the link can view)'
                      : 'Tautan Google Sheets (Akses: Siapa Saja Dapat Melihat)'
                    : 'Endpoint URL (HTTPS)'}
                  <input
                    value={connUrl}
                    onChange={(e) => setConnUrl(e.target.value)}
                    placeholder={
                      connKind === 'google_sheets'
                        ? 'https://docs.google.com/spreadsheets/d/.../edit'
                        : 'https://api.contoh.com/v1/sales'
                    }
                    style={{ padding: '7px 9px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)' }}
                  />
                </label>
                {connKind === 'rest_json' && (
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                    JSON Path (opsional, mis. data.items)
                    <input
                      value={connJsonPath}
                      onChange={(e) => setConnJsonPath(e.target.value)}
                      placeholder="Kosongkan untuk deteksi otomatis"
                      style={{ padding: '7px 9px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)' }}
                    />
                  </label>
                )}
                {connKind !== 'google_sheets' && (
                  <>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                      Header Auth (opsional, mis. Authorization)
                      <input
                        value={connAuthHeader}
                        onChange={(e) => setConnAuthHeader(e.target.value)}
                        placeholder="Authorization atau X-API-Key"
                        style={{ padding: '7px 9px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)' }}
                      />
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                      Nilai Token (tidak disimpan ke disk)
                      <input
                        type="password"
                        value={connAuthToken}
                        onChange={(e) => setConnAuthToken(e.target.value)}
                        placeholder="Bearer ..."
                        style={{ padding: '7px 9px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)' }}
                      />
                    </label>
                  </>
                )}
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                disabled={isSyncingConn || !isDbReady}
                onClick={() => void handleSyncConnector()}
                style={{
                  padding: '7px 14px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: accent,
                  color: '#ffffff',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: isSyncingConn ? 'not-allowed' : 'pointer',
                }}
              >
                {isSyncingConn
                  ? lang === 'en'
                    ? 'Syncing...'
                    : 'Menyinkronkan...'
                  : lang === 'en'
                    ? 'Fetch Data & Activate'
                    : 'Tarik Data & Aktifkan'}
              </button>
              <button
                type="button"
                onClick={() => setShowConnectors(false)}
                style={{
                  padding: '7px 12px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-card)',
                  color: 'var(--text-secondary)',
                  fontSize: '12px',
                  cursor: 'pointer',
                }}
              >
                {t.biClose}
              </button>
            </div>

            {activeWorkspace.connectors.length > 0 && (
              <div style={{ borderTop: '1px solid var(--border-light)', paddingTop: '10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                  {lang === 'en' ? 'Saved Connections' : 'Koneksi Tersimpan'} ({activeWorkspace.connectors.length})
                </div>
                {activeWorkspace.connectors.map((c) => (
                  <div
                    key={c.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      padding: '6px 10px',
                      borderRadius: '6px',
                      backgroundColor: 'var(--bg-muted)',
                      fontSize: '11.5px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <span>
                      <strong>{c.name}</strong> ({c.kind}) · Auto-refresh: <strong>{c.refreshInterval}</strong>
                      {c.lastRowCount !== undefined
                        ? ` · ${c.lastRowCount.toLocaleString(lang === 'en' ? 'en-US' : 'id-ID')} ${lang === 'en' ? 'rows' : 'baris'}`
                        : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveWorkspace((ws) => ({
                          ...ws,
                          connectors: ws.connectors.filter((x) => x.id !== c.id),
                        }))
                      }
                      style={{ border: 'none', background: 'transparent', color: 'var(--badge-red-text)', fontSize: '11.5px', cursor: 'pointer' }}
                    >
                      {lang === 'en' ? 'Remove' : 'Hapus'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Add Widget Drawer */}
        {showAddWidget && activeSchema && !isReadOnly && (
          <div
            style={{
              backgroundColor: 'var(--bg-card)',
              border: '1px solid var(--border-strong)',
              borderRadius: '10px',
              padding: '14px 16px',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
              gap: '10px',
              alignItems: 'end',
            }}
          >
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-secondary)' }}>
              {lang === 'en' ? 'Widget Title' : 'Judul Widget'}
              <input
                value={newWidgetTitle}
                onChange={(e) => setNewWidgetTitle(e.target.value)}
                placeholder={lang === 'en' ? 'e.g. Revenue by Branch' : 'Mis. Penjualan per Cabang'}
                style={{ padding: '7px 9px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)' }}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-secondary)' }}>
              {lang === 'en' ? 'Chart Type' : 'Jenis Visual'}
              <select
                value={newWidgetType}
                onChange={(e) => setNewWidgetType(e.target.value as WidgetType)}
                style={{ padding: '7px 9px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)' }}
              >
                <option value="kpi">KPI Card</option>
                <option value="bar">{lang === 'en' ? 'Bar Chart' : 'Grafik Batang (Bar)'}</option>
                <option value="pie">{lang === 'en' ? 'Pie / Share Chart' : 'Grafik Proporsi (Pie)'}</option>
                <option value="line">{lang === 'en' ? 'Line / Trend Chart' : 'Grafik Tren (Line)'}</option>
                <option value="table">{lang === 'en' ? 'Summary Table' : 'Tabel Ringkasan'}</option>
              </select>
            </label>
            {newWidgetType !== 'kpi' && (
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                {lang === 'en' ? 'Dimension (X-Axis / Group)' : 'Dimensi (Sumbu X / Grup)'}
                <select
                  value={newWidgetDim}
                  onChange={(e) => setNewWidgetDim(e.target.value)}
                  style={{ padding: '7px 9px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)' }}
                >
                  <option value="">{lang === 'en' ? 'Auto' : 'Otomatis'}</option>
                  {activeSchema.columns.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-secondary)' }}>
              {lang === 'en' ? 'Aggregation' : 'Agregasi'}
              <select
                value={newWidgetAgg}
                onChange={(e) => setNewWidgetAgg(e.target.value as AggregationOp)}
                style={{ padding: '7px 9px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)' }}
              >
                <option value="COUNT">{lang === 'en' ? 'COUNT (Row Count)' : 'COUNT (Jumlah Baris)'}</option>
                <option value="SUM">{lang === 'en' ? 'SUM (Total)' : 'SUM (Total)'}</option>
                <option value="AVG">{lang === 'en' ? 'AVG (Average)' : 'AVG (Rata-rata)'}</option>
                <option value="MEDIAN">{lang === 'en' ? 'MEDIAN' : 'MEDIAN (Nilai Tengah)'}</option>
                <option value="MAX">MAX</option>
                <option value="MIN">MIN</option>
              </select>
            </label>
            {newWidgetAgg !== 'COUNT' && (
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                {lang === 'en' ? 'Metric Column' : 'Kolom Metrik'}
                <select
                  value={newWidgetMetric}
                  onChange={(e) => setNewWidgetMetric(e.target.value)}
                  style={{ padding: '7px 9px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)' }}
                >
                  <option value="">{lang === 'en' ? 'Auto' : 'Otomatis'}</option>
                  {activeSchema.columns
                    .filter((c) => c.mean !== null)
                    .map((c) => (
                      <option key={c.name} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
            <button
              type="button"
              onClick={handleAddWidget}
              style={{
                height: '34px',
                padding: '0 14px',
                borderRadius: '6px',
                border: 'none',
                backgroundColor: accent,
                color: '#ffffff',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {lang === 'en' ? 'Save Widget' : 'Simpan Widget'}
            </button>
          </div>
        )}

        {/* Empty State if no data loaded & not in shared view */}
        {!sharedPayload && !activeSchema ? (
          <div
            style={{
              backgroundColor: 'var(--bg-card)',
              border: '1px dashed var(--border-strong)',
              borderRadius: '10px',
              padding: '36px 20px',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '12px',
            }}
          >
            <div style={{ fontSize: '17px', fontWeight: 700, color: 'var(--text-primary)' }}>
              {t.biEmptyTitle}
            </div>
            <div style={{ fontSize: '13px', color: 'var(--text-muted)', maxWidth: '520px', lineHeight: 1.55 }}>
              {t.biEmptySubtitle}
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
                  backgroundColor: accent,
                  color: '#ffffff',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {t.biEmptyUploadBtn}
              </button>
              <button
                type="button"
                disabled={!isDbReady || isUploading}
                onClick={() => setShowConnectors(true)}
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
                {t.biEmptyConnectBtn}
              </button>
            </div>

            <div style={{ width: '100%', marginTop: '14px', textAlign: 'left' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '8px', textAlign: 'center' }}>
                {t.biPresetHeading}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px' }}>
                {INDUSTRY_BI_PRESETS.map((preset) => {
                  const localized = lang === 'en' ? PRESET_LABELS_EN[preset.id] : preset;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={!isDbReady || isUploading}
                      onClick={() => void handleLoadIndustryPreset(preset)}
                      style={{
                        padding: '12px 14px',
                        borderRadius: '8px',
                        border: '1px solid var(--border-light)',
                        borderTop: `3px solid ${preset.branding.accentColor}`,
                        backgroundColor: 'var(--bg-muted)',
                        textAlign: 'left',
                        cursor: !isDbReady || isUploading ? 'not-allowed' : 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                      }}
                    >
                      <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {localized.label}
                      </span>
                      <span style={{ fontSize: '11.5px', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                        {localized.tagline}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* Global Slicers Bar */}
            {!sharedPayload && activeDashboard && activeDashboard.slicerColumns.length > 0 && (
              <div
                style={{
                  backgroundColor: 'var(--bg-card)',
                  border: '1px solid var(--border-light)',
                  borderRadius: '10px',
                  padding: '10px 14px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  flexWrap: 'wrap',
                }}
              >
                <span style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--text-secondary)' }}>
                  {lang === 'en' ? 'Slicer Filters:' : 'Filter Slicer:'}
                </span>
                {activeDashboard.slicerColumns.map((col) => {
                  const selected = slicers[col]?.[0] ?? '';
                  const opts = slicerOptions[col] ?? [];
                  return (
                    <select
                      key={col}
                      aria-label={`Filter ${col}`}
                      value={selected}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSlicers((prev) => ({
                          ...prev,
                          [col]: val ? [val] : [],
                        }));
                      }}
                      style={{
                        height: '28px',
                        padding: '0 8px',
                        borderRadius: '6px',
                        border: selected ? `1px solid ${accent}` : '1px solid var(--border-strong)',
                        backgroundColor: selected ? 'var(--badge-blue-bg)' : 'var(--bg-muted)',
                        color: 'var(--text-primary)',
                        fontSize: '11.5px',
                      }}
                    >
                      <option value="">{lang === 'en' ? `All ${col}` : `Semua ${col}`}</option>
                      {opts.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  );
                })}
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setSlicers({})}
                    style={{
                      height: '28px',
                      padding: '0 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--badge-red-border)',
                      backgroundColor: 'var(--badge-red-bg)',
                      color: 'var(--badge-red-text)',
                      fontSize: '11.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Reset Filter ({activeFilterCount})
                  </button>
                )}
                {isQuerying && (
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Memperbarui...</span>
                )}
              </div>
            )}

            {/* Smart Narrative & Alert Strip (Looker Studio / Power BI Style) */}
            {smartNarrative && smartNarrative.bullets.length > 0 && (
              <div
                style={{
                  backgroundColor: 'var(--bg-card)',
                  border:
                    smartNarrative.alertCount > 0
                      ? '1px solid var(--badge-red-border)'
                      : '1px solid var(--border-light)',
                  borderLeft: `3px solid ${smartNarrative.alertCount > 0 ? '#dc2626' : accent}`,
                  borderRadius: '10px',
                  padding: '10px 14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <span
                    style={{
                      fontSize: '12px',
                      fontWeight: 700,
                      color: smartNarrative.alertCount > 0 ? 'var(--badge-red-text)' : accent,
                    }}
                  >
                    {smartNarrative.headline}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowSmartNarrative((v) => !v)}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--text-muted)',
                      fontSize: '11px',
                      cursor: 'pointer',
                    }}
                  >
                    {showSmartNarrative
                      ? lang === 'en'
                        ? 'Hide ▲'
                        : 'Sembunyikan ▲'
                      : lang === 'en'
                        ? 'Show ▼'
                        : 'Tampilkan ▼'}
                  </button>
                </div>
                {showSmartNarrative && (
                  <ul
                    style={{
                      margin: 0,
                      paddingLeft: '16px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '3px',
                      fontSize: '12px',
                      color: 'var(--text-secondary)',
                      lineHeight: 1.45,
                    }}
                  >
                    {smartNarrative.bullets.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {/* KPI Cards Row */}
            {kpiWidgets.length > 0 && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
                  gap: '12px',
                }}
              >
                {kpiWidgets.map((w) => {
                  const res = widgetResults[w.id];
                  const targetEval = evaluateKpiTarget(w, res?.kpiValue, lang);
                  const isEditingTarget = editingTargetId === w.id;
                  return (
                    <div
                      key={w.id}
                      style={{
                        backgroundColor: 'var(--bg-card)',
                        border: '1px solid var(--border-light)',
                        borderTop: `3px solid ${targetEval ? targetEval.color : w.accentColor || accent}`,
                        borderRadius: '10px',
                        padding: '12px 14px',
                        position: 'relative',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '6px' }}>
                        <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                          {w.title}
                        </span>
                        {!isReadOnly && (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingTargetId(isEditingTarget ? null : w.id);
                                setDraftTargetValue(w.targetValue !== undefined ? String(w.targetValue) : '');
                              }}
                              title={lang === 'en' ? 'Set KPI Target Alert' : 'Atur Target KPI (Merah/Kuning/Hijau)'}
                              style={{
                                border: 'none',
                                background: 'transparent',
                                color: w.targetValue !== undefined ? accent : 'var(--text-muted)',
                                cursor: 'pointer',
                                fontSize: '10.5px',
                                fontWeight: 600,
                                padding: 0,
                              }}
                            >
                              {lang === 'en' ? 'Target' : 'Target'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteWidget(w.id)}
                              title={lang === 'en' ? 'Remove KPI card' : 'Hapus kartu KPI'}
                              style={{ border: 'none', background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '13px', padding: 0 }}
                            >
                              ×
                            </button>
                          </div>
                        )}
                      </div>
                      <div style={{ fontSize: '24px', fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px', fontVariantNumeric: 'tabular-nums' }}>
                        {res?.kpiFormatted ?? '—'}
                      </div>
                      {targetEval && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '2px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', fontSize: '11px' }}>
                            <span
                              style={{
                                padding: '1px 7px',
                                borderRadius: '999px',
                                fontWeight: 700,
                                backgroundColor: targetEval.bg,
                                color: targetEval.color,
                              }}
                            >
                              {targetEval.label} ({targetEval.achievementPct}%)
                            </span>
                            <span style={{ color: 'var(--text-muted)' }}>
                              Target: {targetEval.targetFormatted}
                            </span>
                          </div>
                          <div style={{ height: '4px', borderRadius: '999px', backgroundColor: 'var(--bg-subtle)', overflow: 'hidden' }}>
                            <div
                              style={{
                                width: `${Math.min(100, targetEval.achievementPct)}%`,
                                height: '100%',
                                backgroundColor: targetEval.color,
                              }}
                            />
                          </div>
                        </div>
                      )}
                      {isEditingTarget && !isReadOnly && (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            handleSaveKpiTarget(w.id, draftTargetValue);
                          }}
                          style={{ display: 'flex', gap: '4px', marginTop: '6px' }}
                        >
                          <input
                            autoFocus
                            type="number"
                            step="any"
                            value={draftTargetValue}
                            onChange={(e) => setDraftTargetValue(e.target.value)}
                            placeholder={lang === 'en' ? 'Target number' : 'Angka target'}
                            style={{
                              flex: 1,
                              minWidth: 0,
                              padding: '4px 6px',
                              borderRadius: '5px',
                              border: '1px solid var(--border-strong)',
                              backgroundColor: 'var(--bg-muted)',
                              color: 'var(--text-primary)',
                              fontSize: '11.5px',
                            }}
                          />
                          <button
                            type="submit"
                            style={{
                              padding: '4px 8px',
                              borderRadius: '5px',
                              border: 'none',
                              backgroundColor: accent,
                              color: '#ffffff',
                              fontSize: '11px',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            OK
                          </button>
                        </form>
                      )}
                      {w.subtitle && (
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                          {w.subtitle}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Visual Charts & Tables Canvas Grid */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
                gap: '14px',
              }}
            >
              {visualWidgets.map((w) => {
                const res = widgetResults[w.id];
                const activeDimVals = w.dimensionColumn ? slicers[w.dimensionColumn] ?? [] : [];
                return (
                  <div
                    key={w.id}
                    style={{
                      gridColumn: w.span === 'full' ? '1 / -1' : undefined,
                      backgroundColor: 'var(--bg-card)',
                      border: '1px solid var(--border-light)',
                      borderRadius: '10px',
                      padding: '14px 16px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                      <div>
                        <div style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--text-primary)' }}>
                          {w.title}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                          {w.type === 'bar' || w.type === 'pie'
                            ? 'Klik batang/irisan untuk cross-filter semua grafik'
                            : w.type === 'line'
                              ? 'Tren deret waktu lokal'
                              : 'Ringkasan agregasi tabel'}
                          {res?.durationMs ? ` · ${res.durationMs} ms` : ''}
                        </div>
                      </div>
                      {!isReadOnly && (
                        <div style={{ display: 'flex', gap: '4px' }}>
                          <button
                            type="button"
                            onClick={() => handleToggleSpan(w.id)}
                            title="Ubah lebar widget (Setengah / Penuh)"
                            style={{
                              padding: '2px 7px',
                              borderRadius: '4px',
                              border: '1px solid var(--border-strong)',
                              backgroundColor: 'var(--bg-muted)',
                              color: 'var(--text-secondary)',
                              fontSize: '10.5px',
                              cursor: 'pointer',
                            }}
                          >
                            {w.span === 'full' ? '1/2' : 'Penuh'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteWidget(w.id)}
                            title="Hapus widget"
                            style={{
                              padding: '2px 7px',
                              borderRadius: '4px',
                              border: '1px solid var(--border-strong)',
                              backgroundColor: 'var(--bg-card)',
                              color: 'var(--text-muted)',
                              fontSize: '11px',
                              cursor: 'pointer',
                            }}
                          >
                            ×
                          </button>
                        </div>
                      )}
                    </div>

                    {res?.error ? (
                      <div style={{ fontSize: '12px', color: 'var(--badge-red-text)' }}>{res.error}</div>
                    ) : w.type === 'bar' ? (
                      renderBarVisual(
                        res?.series ?? [],
                        accent,
                        activeDimVals,
                        sharedPayload ? undefined : (lbl) => toggleCrossFilter(w.dimensionColumn, lbl)
                      )
                    ) : w.type === 'line' ? (
                      renderLineVisual(res?.series ?? [], accent)
                    ) : w.type === 'pie' ? (
                      renderPieVisual(
                        res?.series ?? [],
                        activeDimVals,
                        sharedPayload ? undefined : (lbl) => toggleCrossFilter(w.dimensionColumn, lbl)
                      )
                    ) : (
                      <div style={{ overflowX: 'auto' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                          <thead>
                            <tr>
                              {(res?.tableColumns ?? []).map((col) => (
                                <th
                                  key={col}
                                  style={{
                                    textAlign: 'left',
                                    padding: '7px 9px',
                                    borderBottom: '1px solid var(--border-light)',
                                    backgroundColor: 'var(--bg-muted)',
                                    color: 'var(--text-secondary)',
                                    fontWeight: 600,
                                  }}
                                >
                                  {col}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {(res?.tableRows ?? []).map((row, rIdx) => (
                              <tr key={rIdx}>
                                {(res?.tableColumns ?? []).map((col) => (
                                  <td
                                    key={col}
                                    style={{
                                      padding: '7px 9px',
                                      borderBottom: '1px solid var(--border-subtle)',
                                      color: 'var(--text-body)',
                                    }}
                                  >
                                    {row[col] === null || row[col] === undefined ? '—' : String(row[col])}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default DashboardStudio;
