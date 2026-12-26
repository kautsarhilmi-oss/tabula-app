export const config = {
  runtime: 'edge',
};

const RATE_WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 25;
const MAX_TRACKED_IPS = 2048;
const UPSTREAM_TIMEOUT_MS = 22_000;
const ipHits = new Map();

const SECURITY_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
};

export function isAllowedOrigin(originHeader) {
  if (!originHeader) return true;
  try {
    const { hostname } = new URL(originHeader);
    return (
      hostname === 'tabula.web.id' ||
      hostname === 'www.tabula.web.id' ||
      hostname.endsWith('.vercel.app') ||
      hostname === 'localhost' ||
      hostname === '127.0.0.1'
    );
  } catch {
    return false;
  }
}

export function checkRateLimit(ip, now = Date.now()) {
  if (ipHits.size > MAX_TRACKED_IPS) {
    for (const [trackedIp, timestamps] of ipHits.entries()) {
      const active = timestamps.filter((ts) => now - ts < RATE_WINDOW_MS);
      if (active.length === 0) {
        ipHits.delete(trackedIp);
      } else {
        ipHits.set(trackedIp, active);
      }
    }
    if (ipHits.size > MAX_TRACKED_IPS) {
      const oldestKey = ipHits.keys().next().value;
      if (oldestKey !== undefined) ipHits.delete(oldestKey);
    }
  }

  const prev = (ipHits.get(ip) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (prev.length >= MAX_REQUESTS_PER_WINDOW) {
    const oldestInWindow = prev[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((RATE_WINDOW_MS - (now - oldestInWindow)) / 1000));
    ipHits.set(ip, prev);
    return { allowed: false, remaining: 0, retryAfterSec };
  }
  prev.push(now);
  ipHits.set(ip, prev);
  return {
    allowed: true,
    remaining: Math.max(0, MAX_REQUESTS_PER_WINDOW - prev.length),
    retryAfterSec: 0,
  };
}

export function resetRateLimiterForTests() {
  ipHits.clear();
}

export function resolveServerCredentialList(env = process.env) {
  const creds = [];
  const gemini = (env.GEMINI_API_KEY || '').trim();
  if (gemini) creds.push({ provider: 'gemini', apiKey: gemini });
  const groq = (env.GROQ_API_KEY || '').trim();
  if (groq) creds.push({ provider: 'groq', apiKey: groq });
  const deepseek = (env.DEEPSEEK_API_KEY || '').trim();
  if (deepseek) creds.push({ provider: 'deepseek', apiKey: deepseek });
  const openrouter = (env.OPENROUTER_API_KEY || '').trim();
  if (openrouter) creds.push({ provider: 'openrouter', apiKey: openrouter });
  return creds;
}

async function fetchWithTimeout(url, options, timeoutMs = UPSTREAM_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function callUpstreamProvider(cred, systemPrompt, rawMessages) {
  if (cred.provider === 'gemini') {
    const contents = rawMessages
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: String(m.content || '').slice(0, 8000) }],
      }))
      .filter((m) => m.parts[0].text.trim().length > 0);

    if (contents.length === 0) {
      return { ok: false, error: 'Empty sanitized messages' };
    }

    const models = ['gemini-2.5-flash', 'gemini-flash-lite-latest'];
    for (const modelName of models) {
      try {
        const resp = await fetchWithTimeout(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(cred.apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents,
              generationConfig: { temperature: 0.25, maxOutputTokens: 4096 },
            }),
          }
        );
        if (!resp.ok) continue;
        const data = await resp.json();
        const parts = data?.candidates?.[0]?.content?.parts || [];
        const text = parts
          .filter((p) => !p.thought)
          .map((p) => p.text || '')
          .join('')
          .trim();
        if (text) {
          return { ok: true, text, provider: 'gemini', modelUsed: modelName };
        }
      } catch {
        // Try next fallback model or provider
      }
    }
    return { ok: false, error: 'Upstream Gemini call failed' };
  }

  const endpointByProvider = {
    groq: {
      url: 'https://api.groq.com/openai/v1/chat/completions',
      model: 'llama-3.3-70b-versatile',
    },
    deepseek: {
      url: 'https://api.deepseek.com/v1/chat/completions',
      model: 'deepseek-chat',
    },
    openrouter: {
      url: 'https://openrouter.ai/api/v1/chat/completions',
      model: 'deepseek/deepseek-chat',
    },
  };
  const target = endpointByProvider[cred.provider];
  if (!target) {
    return { ok: false, error: `Unsupported provider ${cred.provider}` };
  }

  try {
    const resp = await fetchWithTimeout(target.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cred.apiKey}`,
      },
      body: JSON.stringify({
        model: target.model,
        temperature: 0.25,
        messages: [
          { role: 'system', content: systemPrompt },
          ...rawMessages
            .map((m) => ({
              role: m.role === 'assistant' ? 'assistant' : 'user',
              content: String(m.content || '').slice(0, 8000),
            }))
            .filter((m) => m.content.trim().length > 0),
        ],
      }),
    });

    if (!resp.ok) {
      return { ok: false, error: `Upstream ${cred.provider} returned ${resp.status}` };
    }
    const json = await resp.json();
    const text = String(json?.choices?.[0]?.message?.content || '').trim();
    if (!text) {
      return { ok: false, error: `Upstream ${cred.provider} returned empty response` };
    }
    return { ok: true, text, provider: cred.provider, modelUsed: target.model };
  } catch (err) {
    return {
      ok: false,
      error: `Upstream ${cred.provider} timeout/network error: ${err instanceof Error ? err.message : 'unknown'}`,
    };
  }
}

export default async function handler(request) {
  const origin = request.headers.get('origin') || '';
  if (!isAllowedOrigin(origin)) {
    return new Response(JSON.stringify({ error: 'Origin not allowed' }), {
      status: 403,
      headers: SECURITY_HEADERS,
    });
  }

  const creds = resolveServerCredentialList();
  const primaryCred = creds[0] || null;

  if (request.method === 'GET') {
    return new Response(
      JSON.stringify({
        configured: Boolean(primaryCred),
        provider: primaryCred ? primaryCred.provider : null,
        fallbackProvidersCount: Math.max(0, creds.length - 1),
      }),
      {
        status: 200,
        headers: SECURITY_HEADERS,
      }
    );
  }

  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...SECURITY_HEADERS, Allow: 'GET, POST' },
    });
  }

  if (creds.length === 0) {
    return new Response(
      JSON.stringify({ error: 'No server-side AI credential configured' }),
      { status: 503, headers: SECURITY_HEADERS }
    );
  }

  const clientIp =
    (request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || 'unknown')
      .split(',')[0]
      .trim()
      .slice(0, 64) || 'unknown';
  const rate = checkRateLimit(clientIp);
  if (!rate.allowed) {
    return new Response(
      JSON.stringify({ error: 'Rate limit exceeded, try again in a minute' }),
      {
        status: 429,
        headers: {
          ...SECURITY_HEADERS,
          'Retry-After': String(rate.retryAfterSec),
          'X-RateLimit-Remaining': '0',
        },
      }
    );
  }

  const contentLength = Number(request.headers.get('content-length') || 0);
  if (contentLength > 48_000) {
    return new Response(JSON.stringify({ error: 'Payload too large' }), {
      status: 413,
      headers: SECURITY_HEADERS,
    });
  }

  const rawText = await request.text();
  if (rawText.length > 48_000) {
    return new Response(JSON.stringify({ error: 'Payload too large' }), {
      status: 413,
      headers: SECURITY_HEADERS,
    });
  }

  let body;
  try {
    body = JSON.parse(rawText);
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON' }), {
      status: 400,
      headers: SECURITY_HEADERS,
    });
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return new Response(JSON.stringify({ error: 'Invalid request body object' }), {
      status: 400,
      headers: SECURITY_HEADERS,
    });
  }

  const systemPrompt = String(body.systemPrompt || '').slice(0, 18_000);
  const rawMessages = Array.isArray(body.messages)
    ? body.messages
        .filter(
          (m) =>
            m &&
            typeof m === 'object' &&
            (m.role === 'user' || m.role === 'assistant') &&
            typeof m.content === 'string' &&
            m.content.trim().length > 0
        )
        .slice(-10)
    : [];

  if (rawMessages.length === 0) {
    return new Response(JSON.stringify({ error: 'Empty messages' }), {
      status: 400,
      headers: SECURITY_HEADERS,
    });
  }

  let lastError = 'All configured upstream AI providers failed';
  for (const cred of creds) {
    const outcome = await callUpstreamProvider(cred, systemPrompt, rawMessages);
    if (outcome.ok) {
      return new Response(
        JSON.stringify({
          text: outcome.text,
          provider: outcome.provider,
          modelUsed: outcome.modelUsed,
        }),
        {
          status: 200,
          headers: {
            ...SECURITY_HEADERS,
            'X-RateLimit-Remaining': String(rate.remaining),
          },
        }
      );
    }
    lastError = outcome.error || lastError;
  }

  return new Response(JSON.stringify({ error: lastError }), {
    status: 502,
    headers: SECURITY_HEADERS,
  });
}
