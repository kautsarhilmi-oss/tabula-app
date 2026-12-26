import type { DataConnectorConfig } from './connectors';
import {
  DEFAULT_BRANDING,
  type ActiveSlicers,
  type DashboardConfig,
  type DashboardWidgetResult,
  type WorkspaceBranding,
} from './dashboardEngine';

export type WorkspaceRole = 'editor' | 'viewer';

export interface WorkspaceProfile {
  id: string;
  name: string;
  division: string;
  role: WorkspaceRole;
  branding: WorkspaceBranding;
  dashboard: DashboardConfig | null;
  connectors: DataConnectorConfig[];
  updatedAt: string;
}

export interface SharedDashboardPayload {
  version: 1;
  sharedAt: string;
  workspaceName: string;
  branding: WorkspaceBranding;
  dashboard: DashboardConfig;
  slicers: ActiveSlicers;
  snapshotResults: Record<string, DashboardWidgetResult>;
}

const WORKSPACES_STORAGE_KEY = 'tabula_bi_workspaces_v1';
const ACTIVE_WORKSPACE_KEY = 'tabula_bi_active_workspace_v1';

export function createDefaultWorkspace(): WorkspaceProfile {
  return {
    id: 'ws_default_exec',
    name: 'Workspace Utama',
    division: 'Analitik & Manajemen',
    role: 'editor',
    branding: { ...DEFAULT_BRANDING },
    dashboard: null,
    connectors: [],
    updatedAt: new Date().toISOString(),
  };
}

export function loadWorkspaces(): WorkspaceProfile[] {
  if (typeof localStorage === 'undefined') {
    return [createDefaultWorkspace()];
  }
  try {
    const raw = localStorage.getItem(WORKSPACES_STORAGE_KEY);
    if (!raw) return [createDefaultWorkspace()];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return [createDefaultWorkspace()];
    }
    const valid = parsed.filter(
      (item): item is WorkspaceProfile =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as WorkspaceProfile).id === 'string' &&
        typeof (item as WorkspaceProfile).name === 'string'
    );
    return valid.length > 0 ? valid : [createDefaultWorkspace()];
  } catch {
    return [createDefaultWorkspace()];
  }
}

export function saveWorkspaces(workspaces: WorkspaceProfile[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(WORKSPACES_STORAGE_KEY, JSON.stringify(workspaces));
  } catch {
    // ignore storage quota errors
  }
}

export function loadActiveWorkspaceId(workspaces: WorkspaceProfile[]): string {
  if (typeof localStorage !== 'undefined') {
    try {
      const saved = localStorage.getItem(ACTIVE_WORKSPACE_KEY);
      if (saved && workspaces.some((w) => w.id === saved)) {
        return saved;
      }
    } catch {
      // ignore
    }
  }
  return workspaces[0]?.id ?? 'ws_default_exec';
}

export function saveActiveWorkspaceId(id: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(ACTIVE_WORKSPACE_KEY, id);
  } catch {
    // ignore
  }
}

export function createWorkspaceProfile(params: {
  name: string;
  division?: string;
  role?: WorkspaceRole;
  branding?: Partial<WorkspaceBranding>;
}): WorkspaceProfile {
  const cleanName = params.name.trim() || 'Workspace Baru';
  return {
    id: `ws_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    division: params.division?.trim() || 'Tim Analitik',
    role: params.role ?? 'editor',
    branding: {
      ...DEFAULT_BRANDING,
      companyName: params.branding?.companyName?.trim() || cleanName,
      ...params.branding,
    },
    dashboard: null,
    connectors: [],
    updatedAt: new Date().toISOString(),
  };
}

function utf8ToBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToUtf8(b64: string): string {
  const normalized = b64.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Encodes a compact, read-only dashboard snapshot (without raw dataset rows!)
 * into a URL hash fragment (#share=...) so executives/clients can open it in Viewer Mode.
 */
export function encodeShareableDashboardHash(payload: SharedDashboardPayload): string {
  // Trim table rows in snapshot to keep URL compact and privacy-safe (aggregates only)
  const compactResults: Record<string, DashboardWidgetResult> = {};
  for (const [k, v] of Object.entries(payload.snapshotResults)) {
    compactResults[k] = {
      widgetId: v.widgetId,
      kpiValue: v.kpiValue,
      kpiFormatted: v.kpiFormatted,
      series: v.series?.slice(0, 14),
      tableColumns: v.tableColumns?.slice(0, 6),
      tableRows: v.tableRows?.slice(0, 8),
      durationMs: v.durationMs,
    };
  }
  const compactPayload: SharedDashboardPayload = {
    ...payload,
    snapshotResults: compactResults,
  };
  return `#share=${utf8ToBase64Url(JSON.stringify(compactPayload))}`;
}

export function decodeShareableDashboardHash(hash: string): SharedDashboardPayload | null {
  const trimmed = hash.trim();
  const prefix = '#share=';
  if (!trimmed.startsWith(prefix)) {
    return null;
  }
  try {
    const jsonStr = base64UrlToUtf8(trimmed.slice(prefix.length));
    const parsed = JSON.parse(jsonStr) as Partial<SharedDashboardPayload>;
    if (
      parsed.version !== 1 ||
      !parsed.dashboard ||
      !Array.isArray(parsed.dashboard.widgets)
    ) {
      return null;
    }
    return {
      version: 1,
      sharedAt: typeof parsed.sharedAt === 'string' ? parsed.sharedAt : new Date().toISOString(),
      workspaceName: typeof parsed.workspaceName === 'string' ? parsed.workspaceName : 'Shared Dashboard',
      branding: { ...DEFAULT_BRANDING, ...(parsed.branding ?? {}) },
      dashboard: parsed.dashboard,
      slicers: parsed.slicers ?? {},
      snapshotResults: parsed.snapshotResults ?? {},
    };
  } catch {
    return null;
  }
}
