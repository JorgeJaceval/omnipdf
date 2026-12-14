import { createHash, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export function resolveChatGptToken(): string | undefined {
  const raw = process.env.OMNIPDF_CHATGPT_TOKEN ?? process.env.OMNIPDF_API_KEY;
  const trimmed = raw?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

export function extractBearerOrApiKey(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string') {
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (match && match[1]) {
      return match[1].trim();
    }
  }

  const apiKeyHeader = req.headers['x-api-key'];
  if (typeof apiKeyHeader === 'string' && apiKeyHeader.trim().length > 0) {
    return apiKeyHeader.trim();
  }

  return undefined;
}

export function isValidIntegrationToken(provided: string | undefined, expected: string): boolean {
  if (!provided || provided.length === 0) {
    return false;
  }
  const providedDigest = createHash('sha256').update(provided).digest();
  const expectedDigest = createHash('sha256').update(expected).digest();
  return timingSafeEqual(providedDigest, expectedDigest);
}

export function requireChatGptAuth(req: Request, res: Response, next: NextFunction): void {
  const expected = resolveChatGptToken();
  if (!expected) {
    next();
    return;
  }

  const provided = extractBearerOrApiKey(req);
  if (!isValidIntegrationToken(provided, expected)) {
    res.status(401).json({
      error: 'Unauthorized: valid Authorization Bearer token or X-API-Key header required',
    });
    return;
  }

  next();
}

export function resolvePublicOrigin(req: Request): string {
  const envUrl = process.env.OMNIPDF_PUBLIC_URL?.trim();
  if (envUrl && envUrl.length > 0) {
    try {
      const parsed = new URL(envUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      // Ignore malformed OMNIPDF_PUBLIC_URL and fallback to request host.
    }
  }

  const rawHost = req.get('host')?.trim();
  if (rawHost && /^[a-zA-Z0-9._:-]+$/.test(rawHost)) {
    const protocol = req.protocol === 'https' ? 'https' : 'http';
    return `${protocol}://${rawHost}`;
  }

  return 'http://127.0.0.1:4000';
}
