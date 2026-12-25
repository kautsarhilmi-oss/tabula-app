import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import handler, {
  checkRateLimit,
  isAllowedOrigin,
  resetRateLimiterForTests,
} from '../api/chat.js';
import { renderChartSvgMarkup } from './core/parsing/extractMermaidBlocks';

describe('Edge Proxy api/chat.js security & failover', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    resetRateLimiterForTests();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.restoreAllMocks();
  });

  it('validates allowed origins and blocks untrusted third-party domains', async () => {
    expect(isAllowedOrigin('https://tabula.web.id')).toBe(true);
    expect(isAllowedOrigin('https://preview-123.vercel.app')).toBe(true);
    expect(isAllowedOrigin('http://localhost:5173')).toBe(true);
    expect(isAllowedOrigin('https://evil-attacker.example.com')).toBe(false);

    const blockedReq = new Request('https://tabula.web.id/api/chat', {
      method: 'POST',
      headers: { origin: 'https://evil-attacker.example.com' },
    });
    const res = await handler(blockedReq);
    expect(res.status).toBe(403);
  });

  it('enforces 48KB payload limits, schema validation, and sliding-window IP rate limits', async () => {
    process.env.DEEPSEEK_API_KEY = 'sk-test-server-key';

    const oversizeReq = new Request('https://tabula.web.id/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.10' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'x'.repeat(50_000) }] }),
    });
    const oversizeRes = await handler(oversizeReq);
    expect(oversizeRes.status).toBe(413);

    const emptyMsgReq = new Request('https://tabula.web.id/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.11' },
      body: JSON.stringify({ systemPrompt: 'sys', messages: [{ role: 'system', content: '' }] }),
    });
    const emptyMsgRes = await handler(emptyMsgReq);
    expect(emptyMsgRes.status).toBe(400);

    const now = 1_700_000_000_000;
    for (let i = 0; i < 25; i += 1) {
      expect(checkRateLimit('198.51.100.7', now + i).allowed).toBe(true);
    }
    const limited = checkRateLimit('198.51.100.7', now + 500);
    expect(limited.allowed).toBe(false);
    expect(limited.retryAfterSec).toBeGreaterThan(0);
  });

  it('fails over automatically to secondary provider when primary upstream fails', async () => {
    process.env.GROQ_API_KEY = 'gsk_primary_broken';
    process.env.DEEPSEEK_API_KEY = 'sk_secondary_healthy';
    delete process.env.GEMINI_API_KEY;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('api.groq.com')) {
        return new Response('Upstream error', { status: 503 });
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Hasil analisis dari provider cadangan.' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const req = new Request('https://tabula.web.id/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.99' },
      body: JSON.stringify({
        systemPrompt: 'Analis data lokal',
        messages: [{ role: 'user', content: 'Ringkas data ini' }],
      }),
    });

    const res = await handler(req);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { text: string; provider: string };
    expect(json.provider).toBe('deepseek');
    expect(json.text).toContain('provider cadangan');
  });
});

describe('renderChartSvgMarkup for PDF/Doc exports', () => {
  it('renders standalone vector SVG markup for bar and pie Mermaid charts', () => {
    const barSvg = renderChartSvgMarkup(`xychart-beta
      title "Omzet per Wilayah"
      x-axis ["Barat", "Timur"]
      bar [450, 320]`);
    expect(barSvg).toContain('<svg');
    expect(barSvg).toContain('Omzet per Wilayah');
    expect(barSvg).toContain('Barat');

    const pieSvg = renderChartSvgMarkup(`pie showData
      title "Proporsi Kepuasan"
      "Puas" : 70
      "Tidak Puas" : 30`);
    expect(pieSvg).toContain('<svg');
    expect(pieSvg).toContain('Proporsi Kepuasan');
    expect(pieSvg).toContain('<path');
  });
});
