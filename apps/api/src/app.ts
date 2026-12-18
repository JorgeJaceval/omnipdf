import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import cors from 'cors';
import express, { type Express } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import type { OcrRecognizer } from '@omnipdf/pdf-engine';
import { OMNIPDF_APP_NAME, OMNIPDF_VERSION } from '@omnipdf/shared';
import { initDatabase } from './db.js';
import { asyncHandler, errorMiddleware } from './errors.js';
import { buildOpenApiSpec } from './openapi.js';
import { createAnnotationsRouter } from './routes/annotations.js';
import { createChatGptRouter } from './routes/chatgpt.js';
import { createDocumentsRouter } from './routes/documents.js';
import { createLibraryRouter } from './routes/library.js';
import { createMcpRouter } from './routes/mcp.js';
import { createNotesRouter } from './routes/notes.js';
import { createSharesRouter } from './routes/shares.js';
import { createWorkbenchRouter } from './routes/workbench.js';
import type { AppContext } from './services/documents.js';
import type { RemotePdfFetcher } from './services/remoteFetch.js';
import { createBlobStorage } from './storage.js';

export interface AppOptions {
  dataDir?: string;
  staticDir?: string;
  rateLimitMax?: number;
  publicShareRateLimitMax?: number;
  allowedOrigins?: string[];
  ocrRecognizer?: OcrRecognizer;
  remotePdfFetcher?: RemotePdfFetcher;
}

const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4000',
  'http://127.0.0.1:4000',
];

function resolveAllowedOrigins(explicit?: string[]): Set<string> {
  if (explicit && explicit.length > 0) {
    return new Set(explicit.map((origin) => origin.trim()).filter(Boolean));
  }
  const envOrigins = process.env.OMNIPDF_ALLOWED_ORIGINS ?? process.env.OMNIPDF_CORS_ORIGIN;
  if (envOrigins && envOrigins.trim().length > 0) {
    return new Set(
      envOrigins
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    );
  }
  return new Set(DEFAULT_ALLOWED_ORIGINS);
}

export function normalizeClientIp(rawIp: string | undefined): string {
  const trimmed = rawIp?.trim() ?? '';
  if (trimmed.length === 0) {
    return 'unknown';
  }
  const bracketedIpv6WithPort = /^\[([^\]]+)\]:\d+$/.exec(trimmed);
  if (bracketedIpv6WithPort && bracketedIpv6WithPort[1]) {
    return bracketedIpv6WithPort[1];
  }
  const ipv4WithPort = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(trimmed);
  if (ipv4WithPort && ipv4WithPort[1]) {
    return ipv4WithPort[1];
  }
  return trimmed;
}

function isMcpOrWellKnownPath(pathname: string): boolean {
  return (
    pathname === '/mcp' || pathname.startsWith('/mcp/') || pathname.startsWith('/.well-known/')
  );
}

function isOriginAllowed(
  originHeader: string | undefined,
  hostHeader: string | undefined,
  allowlist: Set<string>,
): boolean {
  if (!originHeader) {
    return false;
  }
  if (allowlist.has(originHeader)) {
    return true;
  }
  if (hostHeader) {
    try {
      const parsed = new URL(originHeader);
      if (
        parsed.host === hostHeader &&
        (parsed.protocol === 'http:' || parsed.protocol === 'https:')
      ) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

function resolveDataDir(explicitDataDir?: string): string {
  if (explicitDataDir && explicitDataDir.trim().length > 0) {
    return path.resolve(explicitDataDir);
  }
  const envDir = process.env.OMNIPDF_DATA_DIR;
  if (envDir && envDir.trim().length > 0) {
    return path.resolve(envDir);
  }
  if (process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST)) {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'omnipdf-api-'));
  }
  return path.resolve('./data');
}

export function closeApp(app: Express): void {
  const closer = app.locals.closeDb as (() => void) | undefined;
  if (typeof closer === 'function') {
    closer();
  }
}

export function createApp(options: AppOptions = {}): Express {
  const dataDir = resolveDataDir(options.dataDir);
  const dbHandle = initDatabase(dataDir);
  const storage = createBlobStorage(dataDir);
  const ctx: AppContext = {
    db: dbHandle.db,
    storage,
    ...(options.ocrRecognizer !== undefined ? { ocrRecognizer: options.ocrRecognizer } : {}),
    ...(options.remotePdfFetcher !== undefined
      ? { remotePdfFetcher: options.remotePdfFetcher }
      : {}),
  };

  const app = express();
  if (process.env.TRUST_PROXY === '1' || Boolean(process.env.WEBSITE_SITE_NAME)) {
    app.set('trust proxy', 1);
  }
  app.locals.closeDb = () => dbHandle.close();
  app.locals.dataDir = dataDir;

  // API and MCP responses may contain private library data or share tokens/results.
  // Keep this ahead of parsers, rate limiters, routes, and error handling so failures
  // receive the same cache policy. Static assets are mounted later and are unaffected.
  app.use(['/api', '/mcp'], (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  const allowedOrigins = resolveAllowedOrigins(options.allowedOrigins);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'", 'blob:', 'data:'],
          workerSrc: ["'self'", 'blob:'],
          manifestSrc: ["'self'"],
          fontSrc: ["'self'", 'data:'],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          frameAncestors: ["'none'"],
          upgradeInsecureRequests: null,
        },
      },
      frameguard: { action: 'deny' },
      crossOriginResourcePolicy: { policy: 'same-origin' },
    }),
  );
  app.use((req, res, next) => {
    if (isMcpOrWellKnownPath(req.path)) {
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    }
    next();
  });

  app.use(
    cors((req, callback) => {
      if (isMcpOrWellKnownPath(req.path)) {
        callback(null, {
          origin: '*',
          credentials: false,
          methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
          allowedHeaders: [
            'Content-Type',
            'Authorization',
            'X-API-Key',
            'Accept',
            'Mcp-Session-Id',
            'MCP-Protocol-Version',
            'Mcp-Name',
            'Mcp-Method',
          ],
          exposedHeaders: ['Mcp-Session-Id', 'MCP-Protocol-Version'],
        });
        return;
      }

      const originHeader = req.headers.origin;
      const hostHeader = req.headers.host;
      if (isOriginAllowed(originHeader, hostHeader, allowedOrigins)) {
        callback(null, { origin: true, credentials: true });
        return;
      }
      callback(null, { origin: false });
    }),
  );
  const defaultJsonParser = express.json({ limit: '2mb' });
  const largeUploadJsonParser = express.json({ limit: '15mb' });
  app.use((req, res, next) => {
    if (req.path === '/api/chatgpt/upload' || req.path === '/mcp') {
      largeUploadJsonParser(req, res, next);
      return;
    }
    defaultJsonParser(req, res, next);
  });

  const isTestEnv = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);
  const rateLimitMax = options.rateLimitMax ?? (isTestEnv ? 10000 : 200);
  const publicShareRateLimitMax = options.publicShareRateLimitMax ?? (isTestEnv ? 5000 : 30);

  app.use(
    '/api',
    rateLimit({
      windowMs: 60 * 1000,
      limit: rateLimitMax,
      keyGenerator: (req) => normalizeClientIp(req.ip),
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: 'Too many requests, please try again later.' },
    }),
  );

  app.use(
    '/api/public/shares',
    rateLimit({
      windowMs: 60 * 1000,
      limit: publicShareRateLimitMax,
      keyGenerator: (req) => normalizeClientIp(req.ip),
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: 'Too many public share requests, please try again later.' },
    }),
  );

  const openApiSpec = buildOpenApiSpec();

  app.get(
    '/api/health',
    asyncHandler((_req, res) => {
      dbHandle.db.prepare('SELECT 1 AS ok').get();
      res.json({
        status: 'ok',
        app: OMNIPDF_APP_NAME,
        version: OMNIPDF_VERSION,
        timestamp: new Date().toISOString(),
        db: 'ok',
      });
    }),
  );

  app.get('/api/openapi.json', (_req, res) => {
    res.json(openApiSpec);
  });

  app.use('/api', createLibraryRouter(ctx));
  app.use('/api', createDocumentsRouter(ctx));
  app.use('/api', createAnnotationsRouter(ctx));
  app.use('/api', createNotesRouter(ctx));
  app.use('/api', createSharesRouter(ctx));
  app.use('/api', createWorkbenchRouter(ctx));
  app.use('/api', createChatGptRouter(ctx));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  app.use(
    '/mcp',
    rateLimit({
      windowMs: 60 * 1000,
      limit: rateLimitMax,
      keyGenerator: (req) => normalizeClientIp(req.ip),
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: 'Too many MCP requests, please try again later.' },
    }),
  );
  app.use(createMcpRouter(ctx));

  app.use('/.well-known', (req, res) => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    if (!isTestEnv) {
      console.info(
        `[OmniPDF MCP] ${req.method} ${req.originalUrl} -> 404 ua="${String(req.headers['user-agent'] ?? '').slice(0, 80)}"`,
      );
    }
    res.status(404).json({ error: 'Not found' });
  });

  if (options.staticDir && fs.existsSync(options.staticDir)) {
    const resolvedStatic = path.resolve(options.staticDir);
    app.use(
      express.static(resolvedStatic, {
        setHeaders(res, filePath) {
          const base = path.basename(filePath).toLowerCase();
          if (base === 'sw.js' || base === 'manifest.webmanifest') {
            res.setHeader('Cache-Control', 'no-cache');
          }
          if (base === 'manifest.webmanifest') {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
          }
        },
      }),
    );
    app.get('*', (req, res, next) => {
      if (isMcpOrWellKnownPath(req.path) || req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(resolvedStatic, 'index.html'));
    });
  }

  app.use(errorMiddleware);

  return app;
}
