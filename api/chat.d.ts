export const config: { runtime: 'edge' };

export function isAllowedOrigin(originHeader: string): boolean;

export function checkRateLimit(
  ip: string,
  now?: number
): { allowed: boolean; remaining: number; retryAfterSec: number };

export function resetRateLimiterForTests(): void;

export function resolveServerCredentialList(
  env?: Record<string, string | undefined>
): Array<{ provider: string; apiKey: string }>;

export default function handler(request: Request): Promise<Response>;
