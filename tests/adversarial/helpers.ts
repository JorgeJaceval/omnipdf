import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { closeApp, createApp, type AppOptions } from '../../apps/api/src/app.js';

export interface AdversarialAppContext {
  app: Express;
  dataDir: string;
  blobsDir: string;
  cleanup: () => void;
}

export function createAdversarialApp(
  options: Omit<AppOptions, 'dataDir'> = {},
): AdversarialAppContext {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnipdf-adv-'));
  const app = createApp({ ...options, dataDir });

  return {
    app,
    dataDir,
    blobsDir: path.join(dataDir, 'blobs'),
    cleanup: () => {
      closeApp(app);
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

export async function uploadAdversarialPdf(
  app: Express,
  bytes: Uint8Array,
  opts: {
    filename?: string;
    title?: string;
    contentType?: string;
  } = {},
) {
  let req = request(app)
    .post('/api/documents')
    .attach('file', Buffer.from(bytes), {
      filename: opts.filename ?? 'sample.pdf',
      contentType: opts.contentType ?? 'application/pdf',
    });

  if (opts.title !== undefined) {
    req = req.field('title', opts.title);
  }

  return req;
}
