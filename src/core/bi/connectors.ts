export type ConnectorKind = 'google_sheets' | 'rest_json' | 'csv_url' | 'postgres';
export type RefreshIntervalOption = 'off' | '1m' | '5m' | '15m' | '1h';

export function normalizeGoogleSheetsCsvUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  const sheetMatch = trimmed.match(/https?:\/\/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/i);
  if (!sheetMatch) return null;
  const gidMatch = trimmed.match(/[?&#]gid=(\d+)/i);
  const gidParam = gidMatch ? `&gid=${gidMatch[1]}` : '';
  return `https://docs.google.com/spreadsheets/d/${sheetMatch[1]}/export?format=csv${gidParam}`;
}

export interface DataConnectorConfig {
  id: string;
  name: string;
  kind: ConnectorKind;
  endpointUrl: string;
  jsonPath?: string;
  sqlQuery?: string;
  authHeaderName?: string;
  refreshInterval: RefreshIntervalOption;
  lastSyncedAt?: string;
  lastRowCount?: number;
}

export interface ConnectorStatusResponse {
  restProxyEnabled: boolean;
  postgresEnabled: boolean;
  enterpriseSelfHosted: boolean;
  drivers: string[];
}

export const REFRESH_INTERVAL_MS: Record<RefreshIntervalOption, number> = {
  off: 0,
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '1h': 3_600_000,
};

const FORBIDDEN_SQL_PATTERN =
  /\b(insert|update|delete|drop|alter|create|truncate|grant|revoke|copy|call|execute|do|vacuum|attach|detach|pragma|set\s+role)\b/i;

export function validateReadOnlyConnectorSql(sql: string): { valid: boolean; reason?: string } {
  const cleaned = sql
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .trim();

  if (!cleaned) {
    return { valid: false, reason: 'Kueri SQL tidak boleh kosong.' };
  }

  const withoutTrailingSemi = cleaned.replace(/;\s*$/, '');
  if (withoutTrailingSemi.includes(';')) {
    return {
      valid: false,
      reason: 'Hanya satu pernyataan SQL SELECT/WITH yang diizinkan (tanpa multi-statement).',
    };
  }

  if (!/^(select|with)\b/i.test(withoutTrailingSemi)) {
    return {
      valid: false,
      reason: 'Konektor database hanya mengizinkan kueri baca (SELECT atau WITH).',
    };
  }

  if (FORBIDDEN_SQL_PATTERN.test(withoutTrailingSemi)) {
    return {
      valid: false,
      reason: 'Kata kunci mutasi/DDL terdeteksi. Konektor hanya mendukung mode Read-Only.',
    };
  }

  return { valid: true };
}

function flattenRecord(obj: Record<string, unknown>, prefix = '', depth = 0): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}_${k}` : k;
    if (
      v !== null &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      depth < 2
    ) {
      Object.assign(out, flattenRecord(v as Record<string, unknown>, key, depth + 1));
    } else if (Array.isArray(v)) {
      out[key] = v.map((item) => (typeof item === 'object' ? JSON.stringify(item) : String(item))).join('; ');
    } else {
      out[key] = v;
    }
  }
  return out;
}

export function extractRecordsFromJsonPayload(
  payload: unknown,
  jsonPath?: string
): Record<string, unknown>[] {
  let cursor: unknown = payload;

  if (jsonPath && jsonPath.trim().length > 0) {
    const segments = jsonPath
      .trim()
      .split('.')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const seg of segments) {
      if (cursor && typeof cursor === 'object' && !Array.isArray(cursor)) {
        cursor = (cursor as Record<string, unknown>)[seg];
      } else {
        cursor = undefined;
        break;
      }
    }
  }

  if (Array.isArray(cursor)) {
    return cursor
      .filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) && typeof item === 'object' && !Array.isArray(item)
      )
      .map((r) => flattenRecord(r));
  }

  if (cursor && typeof cursor === 'object') {
    // Auto-discover the first array of objects inside common wrapper keys (data, items, results, rows, records)
    const obj = cursor as Record<string, unknown>;
    const preferredKeys = ['data', 'items', 'results', 'rows', 'records', 'entries', 'list'];
    for (const key of [...preferredKeys, ...Object.keys(obj)]) {
      const val = obj[key];
      if (Array.isArray(val) && val.length > 0 && typeof val[0] === 'object' && val[0] !== null) {
        return val
          .filter(
            (item): item is Record<string, unknown> =>
              Boolean(item) && typeof item === 'object' && !Array.isArray(item)
          )
          .map((r) => flattenRecord(r));
      }
    }
    return [flattenRecord(obj)];
  }

  return [];
}

export async function checkConnectorCapabilities(): Promise<ConnectorStatusResponse> {
  try {
    const resp = await fetch('/api/connector', { method: 'GET' });
    if (!resp.ok) {
      return {
        restProxyEnabled: false,
        postgresEnabled: false,
        enterpriseSelfHosted: false,
        drivers: ['rest_json_direct', 'csv_url'],
      };
    }
    return (await resp.json()) as ConnectorStatusResponse;
  } catch {
    return {
      restProxyEnabled: false,
      postgresEnabled: false,
      enterpriseSelfHosted: false,
      drivers: ['rest_json_direct', 'csv_url'],
    };
  }
}

export async function fetchConnectorAsFile(params: {
  config: DataConnectorConfig;
  authHeaderValue?: string;
}): Promise<{ file: File; rowCount: number; sourceLabel: string }> {
  const { config, authHeaderValue } = params;
  const safeBase =
    config.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'live_connector';

  if (config.kind === 'postgres') {
    const check = validateReadOnlyConnectorSql(config.sqlQuery ?? '');
    if (!check.valid) {
      throw new Error(check.reason ?? 'SQL tidak valid.');
    }
    const resp = await fetch('/api/connector', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'postgres',
        sql: config.sqlQuery,
        connectionName: config.name,
      }),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      rows?: Record<string, unknown>[];
      error?: string;
    };
    if (!resp.ok || !Array.isArray(data.rows)) {
      throw new Error(
        data.error ||
          'Konektor PostgreSQL aktif pada edisi Self-Hosted Enterprise Docker (atur env DATABASE_URL).'
      );
    }
    const file = new File([JSON.stringify(data.rows)], `${safeBase}.json`, {
      type: 'application/json',
    });
    return { file, rowCount: data.rows.length, sourceLabel: `PostgreSQL (${config.name})` };
  }

  if (config.kind === 'google_sheets') {
    const csvExportUrl = normalizeGoogleSheetsCsvUrl(config.endpointUrl);
    if (!csvExportUrl) {
      throw new Error(
        'Tautan Google Sheets tidak valid. Contoh: https://docs.google.com/spreadsheets/d/.../edit'
      );
    }
    const resp = await fetch('/api/connector', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'google_sheets',
        url: config.endpointUrl,
      }),
    });
    const data = (await resp.json().catch(() => ({}))) as { csvText?: string; error?: string };
    if (resp.ok && typeof data.csvText === 'string' && data.csvText.trim().length > 0) {
      const lineCount = Math.max(0, data.csvText.trim().split(/\r?\n/).length - 1);
      return {
        file: new File([data.csvText], `${safeBase}.csv`, { type: 'text/csv' }),
        rowCount: lineCount,
        sourceLabel: `Google Sheets (${config.name})`,
      };
    }
    throw new Error(
      data.error ||
        'Gagal mengambil Google Sheets. Pastikan file diset "Siapa saja yang memiliki link dapat melihat".'
    );
  }

  if (config.kind === 'csv_url') {
    const resp = await fetch('/api/connector', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'csv_url',
        url: config.endpointUrl,
        authHeaderName: config.authHeaderName,
        authHeaderValue,
      }),
    });
    if (resp.ok) {
      const data = (await resp.json()) as { csvText?: string; error?: string };
      if (typeof data.csvText === 'string' && data.csvText.trim().length > 0) {
        const lineCount = Math.max(0, data.csvText.trim().split(/\r?\n/).length - 1);
        return {
          file: new File([data.csvText], `${safeBase}.csv`, { type: 'text/csv' }),
          rowCount: lineCount,
          sourceLabel: config.endpointUrl,
        };
      }
    }
    // Direct CORS fallback
    const direct = await fetch(config.endpointUrl, { mode: 'cors' });
    if (!direct.ok) {
      throw new Error(`Gagal memuat CSV (${direct.status}).`);
    }
    const csvText = await direct.text();
    const lineCount = Math.max(0, csvText.trim().split(/\r?\n/).length - 1);
    return {
      file: new File([csvText], `${safeBase}.csv`, { type: 'text/csv' }),
      rowCount: lineCount,
      sourceLabel: config.endpointUrl,
    };
  }

  // REST JSON API: try server-side CORS-free proxy first, fallback to direct browser fetch
  let payload: unknown;
  let proxyFailed = false;
  try {
    const resp = await fetch('/api/connector', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'rest_json',
        url: config.endpointUrl,
        authHeaderName: config.authHeaderName,
        authHeaderValue,
      }),
    });
    if (resp.ok) {
      const wrapped = (await resp.json()) as { payload?: unknown };
      payload = wrapped.payload;
    } else {
      proxyFailed = true;
    }
  } catch {
    proxyFailed = true;
  }

  if (proxyFailed) {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (config.authHeaderName && authHeaderValue) {
      headers[config.authHeaderName] = authHeaderValue;
    }
    const direct = await fetch(config.endpointUrl, { headers });
    if (!direct.ok) {
      throw new Error(`Endpoint REST API menjawab HTTP ${direct.status}.`);
    }
    payload = await direct.json();
  }

  const records = extractRecordsFromJsonPayload(payload, config.jsonPath);
  if (records.length === 0) {
    throw new Error(
      'Tidak ditemukan array objek JSON yang valid. Coba isi kolom "JSON Path" (mis. data.items).'
    );
  }

  const file = new File([JSON.stringify(records)], `${safeBase}.json`, {
    type: 'application/json',
  });
  return { file, rowCount: records.length, sourceLabel: config.endpointUrl };
}
