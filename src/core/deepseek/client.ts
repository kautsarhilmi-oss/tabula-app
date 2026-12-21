import type { DeepSeekProvider } from '@ai-sdk/deepseek';
import {
  DEEPSEEK_MODEL_ID,
  STORAGE_KEYS,
  type DeepSeekModelOptionId,
} from '../constants';

export type DetectedApiProvider = 'deepseek' | 'groq' | 'gemini' | 'openrouter';

export function detectProviderFromApiKey(apiKey: string): DetectedApiProvider {
  const trimmed = apiKey.trim();
  if (trimmed.startsWith('gsk_')) {
    return 'groq';
  }
  if (trimmed.startsWith('AIza') || trimmed.startsWith('AQ.')) {
    return 'gemini';
  }
  if (trimmed.startsWith('sk-or-')) {
    return 'openrouter';
  }
  return 'deepseek';
}

const EXPIRED_DEFAULT_KEYS = new Set([
  'sk-your-deepseek-api-key-here',
]);

export type GeminiKeyHealth = 'valid' | 'invalid' | 'unreachable';

/**
 * Lightweight, read-only check that tells the UI whether a Gemini key is
 * actually accepted by Google. The previous badge only checked that the key
 * was non-empty, so an expired key still looked "connected" while every
 * analysis silently fell back to local mode.
 */
export async function checkGeminiKeyHealth(
  apiKey: string
): Promise<GeminiKeyHealth> {
  const key = apiKey.trim();
  if (!key) {
    return 'invalid';
  }

  const timeoutController = new AbortController();
  const timeoutId = setTimeout(() => timeoutController.abort(), 9000);
  const endpoints = import.meta.env.DEV
    ? [
        `/api/gemini-native/v1beta/models?key=${encodeURIComponent(key)}`,
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`,
      ]
    : [
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`,
      ];

  try {
    for (const endpoint of endpoints) {
      try {
        const response = await fetch(endpoint, {
          method: 'GET',
          signal: timeoutController.signal,
        });
        if (response.ok) {
          return 'valid';
        }
        if (
          response.status === 400 ||
          response.status === 401 ||
          response.status === 403
        ) {
          return 'invalid';
        }
      } catch {
        // Try the next endpoint before giving up.
      }
    }
    return 'unreachable';
  } finally {
    clearTimeout(timeoutId);
  }
}

export function loadStoredApiKey(): string {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const val = (window.localStorage.getItem(STORAGE_KEYS.API_KEY) ?? '').trim();
      if (EXPIRED_DEFAULT_KEYS.has(val)) {
        window.localStorage.removeItem(STORAGE_KEYS.API_KEY);
        return '';
      }
      return val;
    }
  } catch {
    // Ignore storage access errors
  }
  return '';
}

export function saveStoredApiKey(apiKey: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const trimmed = apiKey.trim();
      if (trimmed) {
        window.localStorage.setItem(STORAGE_KEYS.API_KEY, trimmed);
      } else {
        window.localStorage.removeItem(STORAGE_KEYS.API_KEY);
      }
    }
  } catch {
    // Ignore storage access errors
  }
}

export function loadStoredModelId(): DeepSeekModelOptionId {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(STORAGE_KEYS.MODEL_ID);
      if (saved === 'deepseek-v4-flash' || saved === 'deepseek-v4-pro') {
        return saved;
      }
    }
  } catch {
    // Ignore storage access errors
  }
  const envModel = import.meta.env.VITE_DEEPSEEK_MODEL as string | undefined;
  if (envModel === 'deepseek-v4-flash' || envModel === 'deepseek-v4-pro') {
    return envModel;
  }
  return DEEPSEEK_MODEL_ID;
}

export function saveStoredModelId(modelId: DeepSeekModelOptionId): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEYS.MODEL_ID, modelId);
    }
  } catch {
    // Ignore storage access errors
  }
}

export function getConfiguredApiKey(overrideKey?: string): string {
  if (overrideKey && overrideKey.trim().length > 0) {
    const trimmed = overrideKey.trim();
    if (!EXPIRED_DEFAULT_KEYS.has(trimmed)) {
      return trimmed;
    }
  }
  const stored = loadStoredApiKey();
  if (stored.length > 0 && !EXPIRED_DEFAULT_KEYS.has(stored)) {
    return stored;
  }
  // Provider credentials must be supplied by the user and kept in local storage.
  // VITE_* values are embedded in public browser bundles and are never secrets.
  return '';
}

export function getConfiguredModelId(
  overrideModel?: string,
  overrideKey?: string
): string {
  const rawTier =
    overrideModel && overrideModel.trim().length > 0
      ? overrideModel.trim()
      : loadStoredModelId();
  const isFlash = rawTier === 'deepseek-v4-flash';
  const apiKey = getConfiguredApiKey(overrideKey);
  const provider = detectProviderFromApiKey(apiKey);

  if (provider === 'groq') {
    return isFlash ? 'llama-3.1-8b-instant' : 'llama-3.3-70b-versatile';
  }
  if (provider === 'gemini') {
    return isFlash ? 'gemini-flash-lite-latest' : 'gemini-3-flash-preview';
  }
  if (provider === 'openrouter') {
    return 'deepseek/deepseek-chat';
  }
  if (rawTier === 'deepseek-v4-flash' || rawTier === 'deepseek-v4-pro') {
    return 'deepseek-chat';
  }
  return rawTier;
}

export function getConfiguredBaseUrl(overrideKey?: string): string {
  const apiKey = getConfiguredApiKey(overrideKey);
  const provider = detectProviderFromApiKey(apiKey);

  if (provider === 'groq') {
    if (import.meta.env.DEV && typeof window !== 'undefined') {
      return `${window.location.origin}/api/groq`;
    }
    return 'https://api.groq.com/openai/v1';
  }

  if (provider === 'gemini') {
    if (import.meta.env.DEV && typeof window !== 'undefined') {
      return `${window.location.origin}/api/gemini`;
    }
    return 'https://generativelanguage.googleapis.com/v1beta/openai';
  }

  if (provider === 'openrouter') {
    if (import.meta.env.DEV && typeof window !== 'undefined') {
      return `${window.location.origin}/api/openrouter`;
    }
    return 'https://openrouter.ai/api/v1';
  }

  const envBase = import.meta.env.VITE_DEEPSEEK_BASE_URL as string | undefined;
  if (envBase && envBase.trim().length > 0) {
    return envBase.trim();
  }
  if (import.meta.env.DEV && typeof window !== 'undefined') {
    return `${window.location.origin}/api/deepseek`;
  }
  return 'https://api.deepseek.com/v1';
}

function sanitizeHeaders(initHeaders?: HeadersInit): Record<string, string> {
  const clean: Record<string, string> = {};
  if (!initHeaders) {
    return clean;
  }

  if (initHeaders instanceof Headers) {
    initHeaders.forEach((value, key) => {
      if (key.toLowerCase() !== 'user-agent') {
        clean[key] = value;
      }
    });
  } else if (Array.isArray(initHeaders)) {
    for (const [key, value] of initHeaders) {
      if (key.toLowerCase() !== 'user-agent') {
        clean[key] = value;
      }
    }
  } else {
    for (const [key, value] of Object.entries(initHeaders)) {
      if (key.toLowerCase() !== 'user-agent' && value !== undefined) {
        clean[key] = value;
      }
    }
  }
  return clean;
}

const resilientDeepSeekFetch: typeof fetch = async (input, init) => {
  const urlString =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;
  const cleanHeaders = sanitizeHeaders(init?.headers);
  const requestInit: RequestInit = {
    ...init,
    headers: cleanHeaders,
  };

  let response: Response;
  try {
    response = await fetch(urlString, requestInit);
    if (
      (response.status === 404 || response.status >= 500) &&
      urlString.includes('/api/')
    ) {
      throw new Error(`Proxy returned ${response.status}`);
    }
  } catch (networkErr) {
    if (urlString.includes('/api/deepseek')) {
      const directUrl = urlString.replace(
        /^.*\/api\/deepseek/,
        'https://api.deepseek.com/v1'
      );
      response = await fetch(directUrl, requestInit);
    } else if (urlString.includes('/api/groq')) {
      const directUrl = urlString.replace(
        /^.*\/api\/groq/,
        'https://api.groq.com/openai/v1'
      );
      response = await fetch(directUrl, requestInit);
    } else if (urlString.includes('/api/gemini')) {
      const directUrl = urlString.replace(
        /^.*\/api\/gemini/,
        'https://generativelanguage.googleapis.com/v1beta/openai'
      );
      response = await fetch(directUrl, requestInit);
    } else if (urlString.includes('/api/openrouter')) {
      const directUrl = urlString.replace(
        /^.*\/api\/openrouter/,
        'https://openrouter.ai/api/v1'
      );
      response = await fetch(directUrl, requestInit);
    } else {
      throw networkErr;
    }
  }

  // Transparently fallback to "deepseek-chat" if "deepseek-v4-pro" or "deepseek-v4-flash"
  // returns 400 Model Not Exist on standard api.deepseek.com keys
  if (response.status === 400 && typeof requestInit.body === 'string') {
    const clonedText = await response.clone().text();
    if (
      clonedText.toLowerCase().includes('model') &&
      (requestInit.body.includes('"deepseek-v4-pro"') ||
        requestInit.body.includes('"deepseek-v4-flash"'))
    ) {
      const fallbackBody = requestInit.body
        .replace('"model":"deepseek-v4-pro"', '"model":"deepseek-chat"')
        .replace('"model":"deepseek-v4-flash"', '"model":"deepseek-chat"');
      return fetch(urlString, {
        ...requestInit,
        body: fallbackBody,
      });
    }
  }

  return response;
};

export async function createDeepSeekClient(overrideKey?: string): Promise<DeepSeekProvider> {
  const apiKey = getConfiguredApiKey(overrideKey);
  if (!apiKey || apiKey === 'sk-your-deepseek-api-key-here') {
    throw new Error(
      'Missing API key. Click the Key button in the top bar to enter a DeepSeek (sk-...), Groq Free (gsk_...), Gemini Free (AIza...), or OpenRouter (sk-or-...) API key.'
    );
  }

  const { createDeepSeek } = await import('@ai-sdk/deepseek');
  return createDeepSeek({
    apiKey,
    baseURL: getConfiguredBaseUrl(overrideKey),
    fetch: resilientDeepSeekFetch,
  });
}

export async function getDeepSeekModel(
  overrideKey?: string,
  overrideModel?: string
): Promise<ReturnType<DeepSeekProvider>> {
  const provider = await createDeepSeekClient(overrideKey);
  return provider(getConfiguredModelId(overrideModel, overrideKey));
}

export interface GeminiConversationMessage {
  role: 'user' | 'assistant';
  content: string;
}

/**
 * Calls Google Gemini's official native REST API (v1beta/models/{model}:generateContent)
 * with automatic fallback across Free Tier models so any AIza... key from Google AI Studio
 * works reliably in the browser without OpenAI-compatibility or tool-schema errors.
 */
export async function generateGeminiNativeResponse(params: {
  apiKey: string;
  systemPrompt: string;
  messages: GeminiConversationMessage[];
  abortSignal?: AbortSignal;
}): Promise<{ text: string; modelUsed: string } | null> {
  const { apiKey, systemPrompt, messages, abortSignal } = params;
  const trimmedKey = apiKey.trim();
  if (!trimmedKey.startsWith('AIza') && !trimmedKey.startsWith('AQ.')) {
    return null;
  }

  // Normalize multi-turn history so roles strictly alternate user -> model -> user
  const normalizedContents: Array<{
    role: 'user' | 'model';
    parts: Array<{ text: string }>;
  }> = [];

  for (const msg of messages) {
    const cleanText = msg.content
      .replace(/```suggestions[\s\S]*?```/gi, '')
      .trim();
    if (!cleanText) continue;

    const geminiRole: 'user' | 'model' =
      msg.role === 'assistant' ? 'model' : 'user';

    // Google API requires the first turn in contents to be 'user'
    if (normalizedContents.length === 0 && geminiRole === 'model') {
      continue;
    }

    const last = normalizedContents[normalizedContents.length - 1];
    if (last && last.role === geminiRole) {
      last.parts.push({ text: cleanText });
    } else {
      normalizedContents.push({
        role: geminiRole,
        parts: [{ text: cleanText }],
      });
    }
  }

  if (normalizedContents.length === 0) {
    return null;
  }

  const candidateModels = [
    'gemini-flash-lite-latest',
    'gemini-3-flash-preview',
    'gemini-3.1-flash-lite',
    'gemini-flash-latest',
    'gemini-3.8-flash',
    'gemini-2.5-flash',
  ];

  const payloadString = JSON.stringify({
    systemInstruction: {
      parts: [{ text: systemPrompt }],
    },
    contents: normalizedContents,
    generationConfig: {
      temperature: 0.25,
      maxOutputTokens: 4096,
    },
  });

  for (const modelName of candidateModels) {
    if (abortSignal?.aborted) {
      return null;
    }

    const perModelController = new AbortController();
    const timeoutId = setTimeout(() => perModelController.abort(), 12000);
    const onAbort = (): void => perModelController.abort();
    abortSignal?.addEventListener('abort', onAbort, { once: true });

    try {
      const proxyQueryEndpoint = `/api/gemini-native/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(trimmedKey)}`;
      const directQueryEndpoint = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(trimmedKey)}`;

      let response: Response;
      if (import.meta.env.DEV) {
        try {
          response = await fetch(proxyQueryEndpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: payloadString,
            signal: perModelController.signal,
          });
          if (!response.ok) {
            throw new Error(`Proxy status ${response.status}`);
          }
        } catch {
          response = await fetch(directQueryEndpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: payloadString,
            signal: perModelController.signal,
          });
        }
      } else {
        response = await fetch(directQueryEndpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: payloadString,
          signal: perModelController.signal,
        });
      }

      if (!response.ok) {
        continue;
      }

      const data = (await response.json()) as {
        candidates?: Array<{
          content?: {
            parts?: Array<{ text?: string; thought?: boolean }>;
          };
        }>;
      };

      const parts = data.candidates?.[0]?.content?.parts ?? [];
      const visibleParts = parts.filter((p) => !p.thought);
      const text = (visibleParts.length > 0 ? visibleParts : parts)
        .map((p) => p.text ?? '')
        .join('')
        .trim();

      if (text.length > 0) {
        return { text, modelUsed: modelName };
      }
    } catch {
      // Try next candidate model
    } finally {
      clearTimeout(timeoutId);
      abortSignal?.removeEventListener('abort', onAbort);
    }
  }

  return null;
}

export async function generateZeroKeyCloudAiAnswer(params: {
  userPrompt: string;
  dataContextSummary: string;
  abortSignal?: AbortSignal;
}): Promise<string | null> {
  const { userPrompt, dataContextSummary, abortSignal } = params;
  const timeoutController = new AbortController();
  const timeoutId = setTimeout(() => timeoutController.abort(), 6500);

  const onCallerAbort = (): void => timeoutController.abort();
  abortSignal?.addEventListener('abort', onCallerAbort, { once: true });

  try {
    const payload = JSON.stringify({
      model: 'openai',
      temperature: 0.2,
      messages: [
        {
          role: 'system',
          content: `You are an expert, conversational AI Data Analyst (like Gemini / Claude).
Answer the user's exact question or request naturally, thoroughly, and directly in the SAME LANGUAGE as the user (if Bahasa Indonesia, answer in fluent Bahasa Indonesia; if English, answer in English).
CRITICAL RULES:
1. Directly address what the user asked for. Never output unrelated template statistics if the user asked a different question. If something truly cannot be done, say so honestly and concisely.
2. ONLY cite exact numbers that appear in the VERIFIED DATASET FACTS below. Never invent numbers.
3. Do NOT include raw \`\`\`table or \`\`\`mermaid or \`\`\`suggestions blocks in your text unless specifically requested.

VERIFIED DATASET FACTS FROM DUCKDB:
${dataContextSummary.slice(0, 3500)}`,
        },
        {
          role: 'user',
          content: userPrompt,
        },
      ],
    });

    let response: Response;
    if (import.meta.env.DEV) {
      try {
        response = await fetch('/api/pollinations/openai', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: payload,
          signal: timeoutController.signal,
        });
        if (!response.ok) {
          throw new Error(`Proxy status ${response.status}`);
        }
      } catch {
        response = await fetch('https://text.pollinations.ai/openai', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: payload,
          signal: timeoutController.signal,
        });
      }
    } else {
      response = await fetch('https://text.pollinations.ai/openai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: payload,
        signal: timeoutController.signal,
      });
    }

    if (!response.ok) {
      return null;
    }

    const json = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = json.choices?.[0]?.message?.content?.trim();
    if (!content || content.length < 20) {
      return null;
    }
    return content;
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
    abortSignal?.removeEventListener('abort', onCallerAbort);
  }
}

export interface ServerProxyStatus {
  configured: boolean;
  provider: string | null;
}

let cachedServerStatus: ServerProxyStatus | null = null;

export async function checkServerProxyStatus(): Promise<ServerProxyStatus> {
  if (cachedServerStatus) {
    return cachedServerStatus;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const resp = await fetch('/api/chat', {
      method: 'GET',
      signal: controller.signal,
    });
    if (!resp.ok) {
      cachedServerStatus = { configured: false, provider: null };
      return cachedServerStatus;
    }
    const json = (await resp.json()) as { configured?: boolean; provider?: string | null };
    cachedServerStatus = {
      configured: Boolean(json?.configured),
      provider: typeof json?.provider === 'string' ? json.provider : null,
    };
    return cachedServerStatus;
  } catch {
    cachedServerStatus = { configured: false, provider: null };
    return cachedServerStatus;
  } finally {
    clearTimeout(timer);
  }
}

export async function generateServerProxyResponse(params: {
  systemPrompt: string;
  messages: GeminiConversationMessage[];
  abortSignal?: AbortSignal;
}): Promise<{ text: string; provider: string; modelUsed: string } | null> {
  const status = await checkServerProxyStatus();
  if (!status.configured) {
    return null;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14000);
  const onAbort = (): void => controller.abort();
  params.abortSignal?.addEventListener('abort', onAbort, { once: true });
  try {
    const resp = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemPrompt: params.systemPrompt,
        messages: params.messages.map((m) => ({
          role: m.role,
          content: m.content.replace(/```suggestions[\s\S]*?```/gi, '').trim(),
        })),
      }),
      signal: controller.signal,
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      text?: string;
      provider?: string;
      modelUsed?: string;
    };
    const text = (data.text ?? '').trim();
    if (!text) return null;
    return {
      text,
      provider: data.provider ?? 'server',
      modelUsed: data.modelUsed ?? 'server-proxy',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    params.abortSignal?.removeEventListener('abort', onAbort);
  }
}
