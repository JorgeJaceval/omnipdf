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
import { createDocumentsRouter } from './routes/documents.js';
import { createLibraryRouter } from './routes/library.js';
import { createNotesRouter } from './routes/notes.js';
import { createSharesRouter } from './routes/shares.js';
import { createWorkbenchRouter } from './routes/workbench.js';
import type { AppContext } from './services/documents.js';
import { createBlobStorage } from './storage.js';

export interface AppOptions {
  dataDir?: string;
  staticDir?: string;
  rateLimitMax?: number;
  ocrRecognizer?: OcrRecognizer;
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
  };

  const app = express();
  app.locals.closeDb = () => dbHandle.close();
  app.locals.dataDir = dataDir;

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'same-origin' },
    }),
  );
  app.use(cors());
  app.use(express.json({ limit: '5mb' }));

  const isTestEnv = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);
  const rateLimitMax = options.rateLimitMax ?? (isTestEnv ? 10000 : 200);
  app.use(
    '/api',
    rateLimit({
      windowMs: 60 * 1000,
      limit: rateLimitMax,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: 'Too many requests, please try again later.' },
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

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  if (options.staticDir && fs.existsSync(options.staticDir)) {
    const resolvedStatic = path.resolve(options.staticDir);
    app.use(express.static(resolvedStatic));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(resolvedStatic, 'index.html'));
    });
  }

  app.use(errorMiddleware);

  return app;
}
