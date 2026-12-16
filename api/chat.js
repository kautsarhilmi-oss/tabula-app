export const config = {
  runtime: 'edge',
};

const RATE_WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 25;
const ipHits = new Map();

function isAllowedOrigin(originHeader) {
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

function checkRateLimit(ip) {
  const now = Date.now();
  const prev = (ipHits.get(ip) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (prev.length >= MAX_REQUESTS_PER_WINDOW) {
    ipHits.set(ip, prev);
    return false;
  }
  prev.push(now);
  ipHits.set(ip, prev);
  return true;
}

function resolveServerCredential() {
  const gemini = (process.env.GEMINI_API_KEY || '').trim();
  if (gemini) return { provider: 'gemini', apiKey: gemini };
  const groq = (process.env.GROQ_API_KEY || '').trim();
  if (groq) return { provider: 'groq', apiKey: groq };
  const deepseek = (process.env.DEEPSEEK_API_KEY || '').trim();
  if (deepseek) return { provider: 'deepseek', apiKey: deepseek };
  const openrouter = (process.env.OPENROUTER_API_KEY || '').trim();
  if (openrouter) return { provider: 'openrouter', apiKey: openrouter };
  return null;
}

export default async function handler(request) {
  const origin = request.headers.get('origin') || '';
  if (!isAllowedOrigin(origin)) {
    return new Response(JSON.stringify({ error: 'Origin not allowed' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const cred = resolveServerCredential();

  if (request.method === 'GET') {
    return new Response(
      JSON.stringify({
        configured: Boolean(cred),
        provider: cred ? cred.provider : null,
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        },
      }
    );
  }

  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (!cred) {
    return new Response(
      JSON.stringify({ error: 'No server-side AI credential configured' }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const clientIp =
    (request.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim();
  if (!checkRateLimit(clientIp)) {
    return new Response(
      JSON.stringify({ error: 'Rate limit exceeded, try again in a minute' }),
      { status: 429, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const rawText = await request.text();
  if (rawText.length > 48_000) {
    return new Response(JSON.stringify({ error: 'Payload too large' }), {
      status: 413,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let body;
  try {
    body = JSON.parse(rawText);
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const systemPrompt = String(body?.systemPrompt || '').slice(0, 18_000);
  const rawMessages = Array.isArray(body?.messages) ? body.messages.slice(-10) : [];
  if (rawMessages.length === 0) {
    return new Response(JSON.stringify({ error: 'Empty messages' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (cred.provider === 'gemini') {
    const contents = rawMessages
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: String(m.content || '').slice(0, 8000) }],
      }))
      .filter((m) => m.parts[0].text.trim().length > 0);

    const models = ['gemini-2.5-flash', 'gemini-flash-lite-latest'];
    for (const modelName of models) {
      const resp = await fetch(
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
        return new Response(
          JSON.stringify({ text, provider: 'gemini', modelUsed: modelName }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }
    return new Response(JSON.stringify({ error: 'Upstream Gemini call failed' }), {
      status: 502,
      headers: { 'Content-Type': 'application/json' },
    });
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
  const resp = await fetch(target.url, {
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
        ...rawMessages.map((m) => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: String(m.content || '').slice(0, 8000),
        })),
      ],
    }),
  });

  if (!resp.ok) {
    return new Response(
      JSON.stringify({ error: `Upstream ${cred.provider} returned ${resp.status}` }),
      { status: 502, headers: { 'Content-Type': 'application/json' } }
    );
  }
  const json = await resp.json();
  const text = String(json?.choices?.[0]?.message?.content || '').trim();
  return new Response(
    JSON.stringify({ text, provider: cred.provider, modelUsed: target.model }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}
