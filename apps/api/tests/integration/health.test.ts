import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { resolveJournalMode } from '../../src/db.js';
import { createTestApp, type TestAppContext } from './helpers.js';

describe('@omnipdf/api health, OpenAPI, security, and SPA fallback', () => {
  const contexts: TestAppContext[] = [];
  const tempDirs: string[] = [];

  afterEach(() => {
    while (contexts.length > 0) {
      contexts.pop()?.cleanup();
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it('responds with ok status, db check, and security headers', async () => {
    const ctx = createTestApp();
    contexts.push(ctx);

    const res = await request(ctx.app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.app).toBe('OmniPDF');
    expect(res.body.version).toBe('1.0.0');
    expect(res.body.db).toBe('ok');
    expect(typeof res.body.timestamp).toBe('string');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cross-origin-resource-policy']).toBe('same-origin');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('serves a complete OpenAPI 3.1 specification at /api/openapi.json', async () => {
    const ctx = createTestApp();
    contexts.push(ctx);

    const res = await request(ctx.app).get('/api/openapi.json');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.1.0');
    expect(res.body.info.title).toContain('OmniPDF');
    expect(res.body.paths['/api/health']).toBeDefined();
    expect(res.body.paths['/api/documents']).toBeDefined();
    expect(res.body.paths['/api/search']).toBeDefined();
    expect(res.body.paths['/api/documents/{id}/pages/studio']).toBeDefined();
    expect(res.body.paths['/api/workbench/merge']).toBeDefined();
    expect(res.body.paths['/api/workbench/images-to-pdf']).toBeDefined();
    expect(res.body.paths['/api/documents/{id}/workbench/ocr']).toBeDefined();
    expect(res.body.paths['/api/public/shares/{token}']).toBeDefined();
    expect(res.body.components.schemas.Document).toBeDefined();
  });

  it('enforces configurable rateLimitMax and returns uniform error format', async () => {
    const ctx = createTestApp({ rateLimitMax: 2 });
    contexts.push(ctx);

    const first = await request(ctx.app).get('/api/health');
    const second = await request(ctx.app).get('/api/health');
    const third = await request(ctx.app).get('/api/health');

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(third.status).toBe(429);
    expect(typeof third.body.error).toBe('string');
    expect(third.body.stack).toBeUndefined();
  });

  it('returns 400 JSON without stack traces on malformed JSON and 404 on unknown /api paths', async () => {
    const ctx = createTestApp();
    contexts.push(ctx);

    const badJson = await request(ctx.app)
      .post('/api/workspaces')
      .set('Content-Type', 'application/json')
      .send('{"name": ');
    expect(badJson.status).toBe(400);
    expect(typeof badJson.body.error).toBe('string');
    expect(badJson.body.stack).toBeUndefined();

    const unknownApi = await request(ctx.app).get('/api/does-not-exist');
    expect(unknownApi.status).toBe(404);
    expect(unknownApi.body).toEqual({ error: 'API endpoint not found' });
  });

  it('serves SPA fallback index.html for frontend routes when staticDir exists', async () => {
    const staticDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnipdf-static-'));
    tempDirs.push(staticDir);
    fs.writeFileSync(
      path.join(staticDir, 'index.html'),
      '<!doctype html><html><body>OmniPDF SPA</body></html>',
      'utf-8',
    );

    const ctx = createTestApp({ staticDir });
    contexts.push(ctx);

    const spaRes = await request(ctx.app).get('/share/demo-token');
    expect(spaRes.status).toBe(200);
    expect(spaRes.text).toContain('OmniPDF SPA');

    const api404 = await request(ctx.app).get('/api/unknown-route');
    expect(api404.status).toBe(404);
    expect(api404.body.error).toBe('API endpoint not found');
  });

  it('supports zero-argument createApp() and exposes app.locals.closeDb()', async () => {
    const app = createApp();
    const dataDir = app.locals.dataDir as string;
    try {
      const res = await request(app).get('/api/health');
      expect(res.status).toBe(200);
      expect(res.body.db).toBe('ok');
      expect(typeof app.locals.closeDb).toBe('function');
    } finally {
      (app.locals.closeDb as () => void)();
      if (dataDir) {
        fs.rmSync(dataDir, { recursive: true, force: true });
      }
    }
  });

  it('serves PWA manifest and service worker with no-cache headers and supports DELETE journal mode', async () => {
    const prevSite = process.env.WEBSITE_SITE_NAME;
    const prevJournal = process.env.OMNIPDF_SQLITE_JOURNAL;
    try {
      process.env.WEBSITE_SITE_NAME = 'omnipdf-azure-test';
      delete process.env.OMNIPDF_SQLITE_JOURNAL;
      expect(resolveJournalMode('/home/data/omnipdf')).toBe('DELETE');
      expect(resolveJournalMode('/tmp/omnipdf')).toBe('WAL');

      process.env.OMNIPDF_SQLITE_JOURNAL = 'DELETE';
      const staticDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnipdf-pwa-static-'));
      tempDirs.push(staticDir);
      fs.writeFileSync(path.join(staticDir, 'index.html'), '<!doctype html><html></html>', 'utf-8');
      fs.writeFileSync(
        path.join(staticDir, 'manifest.webmanifest'),
        JSON.stringify({ short_name: 'OmniPDF', display: 'standalone' }),
        'utf-8',
      );
      fs.writeFileSync(path.join(staticDir, 'sw.js'), 'self.addEventListener("fetch", () => {});');

      const ctx = createTestApp({ staticDir });
      contexts.push(ctx);

      const manifestRes = await request(ctx.app).get('/manifest.webmanifest');
      expect(manifestRes.status).toBe(200);
      expect(manifestRes.headers['cache-control']).toBe('no-cache');
      expect(manifestRes.headers['content-type']).toContain('application/manifest+json');

      const swRes = await request(ctx.app).get('/sw.js');
      expect(swRes.status).toBe(200);
      expect(swRes.headers['cache-control']).toBe('no-cache');
    } finally {
      if (prevSite === undefined) {
        delete process.env.WEBSITE_SITE_NAME;
      } else {
        process.env.WEBSITE_SITE_NAME = prevSite;
      }
      if (prevJournal === undefined) {
        delete process.env.OMNIPDF_SQLITE_JOURNAL;
      } else {
        process.env.OMNIPDF_SQLITE_JOURNAL = prevJournal;
      }
    }
  });
});
