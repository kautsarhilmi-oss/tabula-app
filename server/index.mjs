import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import chatHandler from '../api/chat.js';
import connectorHandler from '../api/connector.js';

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';
const DIST_DIR = resolve(process.cwd(), 'dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.wasm': 'application/wasm',
  '.ico': 'image/x-icon',
};

const FORBIDDEN_SQL_PATTERN =
  /\b(insert|update|delete|drop|alter|create|truncate|grant|revoke|copy|call|execute|do|vacuum|attach|detach|pragma|set\s+role)\b/i;

function isValidReadOnlySql(sql) {
  const cleaned = String(sql || '')
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .trim()
    .replace(/;\s*$/, '');
  if (!cleaned || cleaned.includes(';')) return false;
  if (!/^(select|with)\b/i.test(cleaned)) return false;
  return !FORBIDDEN_SQL_PATTERN.test(cleaned);
}

async function readNodeRequestBody(req, maxBytes = 64_000) {
  return new Promise((resolveBody, rejectBody) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        rejectBody(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolveBody(Buffer.concat(chunks).toString('utf8')));
    req.on('error', rejectBody);
  });
}

async function toWebRequest(req, pathname) {
  const url = `http://${req.headers.host || 'localhost'}${pathname}`;
  const headers = new Headers();
  for (const [key, val] of Object.entries(req.headers)) {
    if (Array.isArray(val)) headers.set(key, val.join(', '));
    else if (typeof val === 'string') headers.set(key, val);
  }
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const body = hasBody ? await readNodeRequestBody(req) : undefined;
  return new Request(url, { method: req.method, headers, body });
}

async function sendWebResponse(res, webResp) {
  const headerObj = {};
  webResp.headers.forEach((v, k) => {
    headerObj[k] = v;
  });
  res.writeHead(webResp.status, headerObj);
  const buf = Buffer.from(await webResp.arrayBuffer());
  res.end(buf);
}

async function handleEnterprisePostgresQuery(sql) {
  const dbUrl = (process.env.DATABASE_URL || '').trim();
  if (!dbUrl) {
    return {
      status: 501,
      body: {
        error:
          'DATABASE_URL belum diatur pada container Enterprise. Tambahkan DATABASE_URL di file .env lalu restart container.',
      },
    };
  }
  if (!isValidReadOnlySql(sql)) {
    return {
      status: 400,
      body: {
        error: 'Konektor Enterprise hanya mengizinkan satu pernyataan SQL SELECT/WITH (Read-Only).',
      },
    };
  }
  try {
    const pgMod = await import('pg');
    const Client = pgMod.default?.Client ?? pgMod.Client;
    const client = new Client({
      connectionString: dbUrl,
      statement_timeout: 15_000,
      query_timeout: 15_000,
    });
    await client.connect();
    try {
      const wrappedSql = `SELECT * FROM (${String(sql).trim().replace(/;\s*$/, '')}) AS _tabula_q LIMIT 5000`;
      const result = await client.query(wrappedSql);
      return {
        status: 200,
        body: { rows: result.rows, rowCount: result.rows.length, driver: 'postgres' },
      };
    } finally {
      await client.end();
    }
  } catch (err) {
    return {
      status: 502,
      body: {
        error: `Kueri PostgreSQL gagal: ${err instanceof Error ? err.message : String(err)}`,
      },
    };
  }
}

function serveStaticFile(res, filePath) {
  const ext = extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const isAsset = filePath.includes('/assets/');
  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': isAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  });
  createReadStream(filePath).pipe(res);
}

const server = createServer(async (req, res) => {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = reqUrl.pathname;

  try {
    if (pathname === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          status: 'ok',
          edition: 'tabula-enterprise-self-hosted',
          company: process.env.TABULA_COMPANY_NAME || 'Tabula BI',
          postgresConfigured: Boolean((process.env.DATABASE_URL || '').trim()),
          timestamp: new Date().toISOString(),
        })
      );
      return;
    }

    if (pathname === '/api/chat') {
      const webReq = await toWebRequest(req, pathname);
      const webResp = await chatHandler(webReq);
      await sendWebResponse(res, webResp);
      return;
    }

    if (pathname === '/api/connector') {
      if (req.method === 'GET') {
        const hasPg = Boolean((process.env.DATABASE_URL || '').trim());
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            restProxyEnabled: true,
            postgresEnabled: hasPg,
            enterpriseSelfHosted: true,
            drivers: hasPg ? ['rest_json', 'csv_url', 'postgres'] : ['rest_json', 'csv_url'],
          })
        );
        return;
      }
      const rawBody = await readNodeRequestBody(req);
      let parsed = {};
      try {
        parsed = JSON.parse(rawBody || '{}');
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Invalid JSON body' }));
        return;
      }

      if (parsed.kind === 'postgres') {
        const pgOut = await handleEnterprisePostgresQuery(parsed.sql);
        res.writeHead(pgOut.status, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(pgOut.body));
        return;
      }

      const webReq = new Request(`http://${req.headers.host || 'localhost'}${pathname}`, {
        method: req.method,
        headers: { 'Content-Type': 'application/json' },
        body: rawBody,
      });
      const webResp = await connectorHandler(webReq);
      await sendWebResponse(res, webResp);
      return;
    }

    // Static SPA serving from dist/
    const safePath = normalize(pathname).replace(/^(\.\.[/\\])+/, '');
    const candidate = join(DIST_DIR, safePath === '/' ? 'index.html' : safePath);
    if (candidate.startsWith(DIST_DIR) && existsSync(candidate) && statSync(candidate).isFile()) {
      serveStaticFile(res, candidate);
      return;
    }

    const indexHtml = join(DIST_DIR, 'index.html');
    if (existsSync(indexHtml)) {
      serveStaticFile(res, indexHtml);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found — run `npm run build` first.');
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        error: err instanceof Error ? err.message : 'Internal Server Error',
      })
    );
  }
});

server.listen(PORT, HOST, () => {
  console.log(
    `[Tabula Enterprise] Listening on http://${HOST}:${PORT} (PostgreSQL connector: ${
      process.env.DATABASE_URL ? 'enabled' : 'disabled'
    })`
  );
});
