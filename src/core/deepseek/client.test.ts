import { describe, expect, it } from 'vitest';
import {
  detectProviderFromApiKey,
  getConfiguredApiKey,
  getConfiguredModelId,
} from './client';

describe('provider configuration', () => {
  it('detects supported key formats', () => {
    expect(detectProviderFromApiKey('gsk_example')).toBe('groq');
    expect(detectProviderFromApiKey('AIza-example')).toBe('gemini');
    expect(detectProviderFromApiKey('sk-or-example')).toBe('openrouter');
    expect(detectProviderFromApiKey('sk-example')).toBe('deepseek');
  });

  it('does not use build-time environment credentials', () => {
    expect(getConfiguredApiKey()).toBe('');
  });

  it('selects model identifiers by provider and tier', () => {
    expect(getConfiguredModelId('deepseek-v4-flash', 'gsk_example')).toBe('llama-3.1-8b-instant');
    expect(getConfiguredModelId('deepseek-v4-pro', 'AIza-example')).toBe('gemini-3-flash-preview');
    expect(getConfiguredModelId('deepseek-v4-pro', 'sk-or-example')).toBe('deepseek/deepseek-chat');
  });
});
