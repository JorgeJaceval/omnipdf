import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { closeApp, createApp, type AppOptions } from '../../apps/api/src/app.js';

export interface RegressionAppContext {
  app: Express;
  dataDir: string;
  blobsDir: string;
  cleanup: () => void;
}

export function createRegressionApp(
  options: Omit<AppOptions, 'dataDir'> = {},
): RegressionAppContext {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnipdf-reg-'));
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

export async function uploadPdf(
  app: Express,
  bytes: Uint8Array,
  opts: {
    filename?: string;
    title?: string;
    workspaceId?: string;
    collectionId?: string;
  } = {},
) {
  let req = request(app)
    .post('/api/documents')
    .attach('file', Buffer.from(bytes), {
      filename: opts.filename ?? 'sample.pdf',
      contentType: 'application/pdf',
    });

  if (opts.title !== undefined) {
    req = req.field('title', opts.title);
  }
  if (opts.workspaceId !== undefined) {
    req = req.field('workspaceId', opts.workspaceId);
  }
  if (opts.collectionId !== undefined) {
    req = req.field('collectionId', opts.collectionId);
  }

  return req;
}

export function getBlobPath(blobsDir: string, sha256: string): string {
  return path.join(blobsDir, `${sha256.toLowerCase()}.pdf`);
}
