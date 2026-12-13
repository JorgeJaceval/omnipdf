import fs from 'node:fs';
import path from 'node:path';
import express, { type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { OMNIPDF_APP_NAME, OMNIPDF_VERSION } from '@omnipdf/shared';

export interface AppOptions {
  staticDir?: string;
}

export function createApp(options: AppOptions = {}): Express {
  const app = express();
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'same-origin' },
    }),
  );
  app.use(cors());
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      app: OMNIPDF_APP_NAME,
      version: OMNIPDF_VERSION,
      timestamp: new Date().toISOString(),
    });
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

  return app;
}
