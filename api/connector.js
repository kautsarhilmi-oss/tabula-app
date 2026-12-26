export const config = {
  runtime: 'edge',
};

const SECURITY_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
};

const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15_000;

export function isSafePublicHttpsUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return false;
    }
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === '::1' ||
      /^(fc|fd|fe80:)/i.test(host)
    ) {
      return false;
    }
    const ipv4 = host.split('.').map(Number);
    const isPrivateV4 =
      ipv4.length === 4 &&
      ipv4.every((p) => Number.isInteger(p) && p >= 0 && p <= 255) &&
      (ipv4[0] === 0 ||
        ipv4[0] === 10 ||
        ipv4[0] === 127 ||
        ipv4[0] >= 224 ||
        (ipv4[0] === 169 && ipv4[1] === 254) ||
        (ipv4[0] === 172 && ipv4[1] >= 16 && ipv4[1] <= 31) ||
        (ipv4[0] === 192 && ipv4[1] === 168));
    return !isPrivateV4;
  } catch {
    return false;
  }
}

export default async function handler(request) {
  if (request.method === 'GET') {
    return new Response(
      JSON.stringify({
        restProxyEnabled: true,
        postgresEnabled: false,
        enterpriseSelfHosted: false,
        drivers: ['rest_json', 'csv_url'],
      }),
      { status: 200, headers: SECURITY_HEADERS }
    );
  }

  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...SECURITY_HEADERS, Allow: 'GET, POST' },
    });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: SECURITY_HEADERS,
    });
  }

  const kind = String(body?.kind || '');
  if (kind === 'postgres') {
    return new Response(
      JSON.stringify({
        error:
          'Konektor PostgreSQL langsung tersedia pada Edisi Self-Hosted Enterprise Docker (jalankan `docker compose up` dengan variabel DATABASE_URL).',
      }),
      { status: 501, headers: SECURITY_HEADERS }
    );
  }

  if (kind !== 'rest_json' && kind !== 'csv_url' && kind !== 'google_sheets') {
    return new Response(JSON.stringify({ error: 'Unsupported connector kind' }), {
      status: 400,
      headers: SECURITY_HEADERS,
    });
  }

  let targetUrl = String(body?.url || '').trim();
  if (kind === 'google_sheets') {
    const sheetMatch = targetUrl.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (!sheetMatch) {
      return new Response(
        JSON.stringify({
          error: 'Tautan Google Sheets tidak valid. Tempel link seperti https://docs.google.com/spreadsheets/d/.../edit',
        }),
        { status: 400, headers: SECURITY_HEADERS }
      );
    }
    const gidMatch = targetUrl.match(/[?&#]gid=(\d+)/);
    const gidParam = gidMatch ? `&gid=${gidMatch[1]}` : '';
    targetUrl = `https://docs.google.com/spreadsheets/d/${sheetMatch[1]}/export?format=csv${gidParam}`;
  }

  if (!isSafePublicHttpsUrl(targetUrl)) {
    return new Response(
      JSON.stringify({
        error: 'Gunakan tautan HTTPS publik yang valid (alamat lokal/internal diblokir demi keamanan SSRF).',
      }),
      { status: 400, headers: SECURITY_HEADERS }
    );
  }

  const headers = {
    Accept: kind === 'rest_json' ? 'application/json' : 'text/csv,text/plain,*/*',
  };

  const authHeaderName = String(body?.authHeaderName || '').trim();
  const authHeaderValue = String(body?.authHeaderValue || '').trim();
  if (
    authHeaderName &&
    authHeaderValue &&
    /^(authorization|x-api-key|apikey|x-auth-token)$/i.test(authHeaderName)
  ) {
    headers[authHeaderName] = authHeaderValue.slice(0, 512);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    let currentUrl = targetUrl;
    let upstream = null;
    for (let hop = 0; hop < 3; hop += 1) {
      upstream = await fetch(currentUrl, {
        method: 'GET',
        headers,
        redirect: 'manual',
        signal: controller.signal,
      });
      if (upstream.status >= 300 && upstream.status < 400) {
        const location = upstream.headers.get('location');
        if (!location || !isSafePublicHttpsUrl(location)) {
          return new Response(
            JSON.stringify({ error: 'Redirect tidak aman atau tautan Google Sheets belum diset publik.' }),
            { status: 400, headers: SECURITY_HEADERS }
          );
        }
        currentUrl = location;
        continue;
      }
      break;
    }

    if (!upstream || !upstream.ok) {
      return new Response(
        JSON.stringify({
          error:
            kind === 'google_sheets'
              ? `Google Sheets menjawab HTTP ${upstream?.status ?? 502}. Pastikan akses file diset "Siapa saja yang memiliki link dapat melihat".`
              : `Sumber eksternal menjawab HTTP ${upstream?.status ?? 502}`,
        }),
        { status: 502, headers: SECURITY_HEADERS }
      );
    }

    const contentLength = Number(upstream.headers.get('content-length') || 0);
    if (contentLength > MAX_RESPONSE_BYTES) {
      return new Response(JSON.stringify({ error: 'Respons API melebihi batas 5 MB' }), {
        status: 413,
        headers: SECURITY_HEADERS,
      });
    }

    const text = await upstream.text();
    if (text.length > MAX_RESPONSE_BYTES) {
      return new Response(JSON.stringify({ error: 'Respons API melebihi batas 5 MB' }), {
        status: 413,
        headers: SECURITY_HEADERS,
      });
    }

    if (kind === 'csv_url' || kind === 'google_sheets') {
      if (kind === 'google_sheets' && /^\s*<!doctype html/i.test(text)) {
        return new Response(
          JSON.stringify({
            error:
              'Google Sheets memerlukan login. Ubah pengaturan berbagi menjadi "Siapa saja yang memiliki link (Viewer)".',
          }),
          { status: 403, headers: SECURITY_HEADERS }
        );
      }
      return new Response(JSON.stringify({ csvText: text }), {
        status: 200,
        headers: SECURITY_HEADERS,
      });
    }

    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      return new Response(
        JSON.stringify({ error: 'Respons dari endpoint bukan JSON yang valid.' }),
        { status: 422, headers: SECURITY_HEADERS }
      );
    }

    return new Response(JSON.stringify({ payload }), {
      status: 200,
      headers: SECURITY_HEADERS,
    });
  } catch (err) {
    return new Response(
      JSON.stringify({
        error: `Gagal menghubungi endpoint: ${err instanceof Error ? err.message : 'timeout'}`,
      }),
      { status: 504, headers: SECURITY_HEADERS }
    );
  } finally {
    clearTimeout(timer);
  }
}
