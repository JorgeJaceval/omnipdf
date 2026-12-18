import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as pdfEngine from '@omnipdf/pdf-engine';
import { createSamplePdf } from '@omnipdf/pdf-engine';
import { DocumentSchema } from '@omnipdf/shared';
import {
  createAdversarialApp,
  uploadAdversarialPdf,
  type AdversarialAppContext,
} from './helpers.js';

describe('Adversarial — Reader comfort API fuzzing, share /text security, XSS resistance, and WAL concurrency', () => {
  let ctx: AdversarialAppContext;

  beforeEach(() => {
    ctx = createAdversarialApp();
  });

  afterEach(() => {
    ctx.cleanup();
  });

  it('rejects fuzzed reader PATCH payloads safely without 500 or stack trace leaks and clamps currentPage to pageCount', async () => {
    const pdfBytes = await createSamplePdf(['Página 1', 'Página 2'], { title: 'Fuzz Reader' });
    const upRes = await uploadAdversarialPdf(ctx.app, pdfBytes, { title: 'Fuzz Reader' });
    expect(upRes.status).toBe(201);
    const docId = upRes.body.document.id as string;

    const invalidPatches = [
      { currentPage: 0 },
      { currentPage: -5 },
      { currentPage: 1.5 },
      { currentPage: '2' },
      { zoom: 0 },
      { zoom: -1 },
      { zoom: 500 },
      { readerTheme: '<script>alert(1)</script>' },
      { readerTheme: '__proto__' },
      { protectImages: 'yes' },
    ];

    for (const payload of invalidPatches) {
      const res = await request(ctx.app).patch(`/api/documents/${docId}`).send(payload);
      expect(res.status, `Expected 400 for ${JSON.stringify(payload)}`).toBe(400);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-powered-by']).toBeUndefined();
      expect(JSON.stringify(res.body)).not.toMatch(/at\s+\S+\s+\(|node:internal|\.ts:\d+/);
    }

    // Valid schema range above document's pageCount must clamp cleanly to 2
    const overflowPagePatch = await request(ctx.app)
      .patch(`/api/documents/${docId}`)
      .send({ currentPage: 5000 });
    expect(overflowPagePatch.status).toBe(200);
    expect(DocumentSchema.parse(overflowPagePatch.body.document).currentPage).toBe(2);
  });

  it('hardens /api/public/shares/:token/text against traversal, tampered tokens, revoked/expired shares, and annotation leaks', async () => {
    const pdfBytes = await createSamplePdf([
      'Contenido share seguro con GPU y <script>alert(1)</script>.',
    ]);
    const upRes = await uploadAdversarialPdf(ctx.app, pdfBytes, { title: 'Share Text Security' });
    expect(upRes.status).toBe(201);
    const docId = upRes.body.document.id as string;

    await request(ctx.app).post(`/api/documents/${docId}/annotations`).send({
      pageNumber: 1,
      type: 'sticky',
      content: 'SECRET_INTERNAL_ANNOTATION_TOKEN',
    });

    const shareRes = await request(ctx.app).post(`/api/documents/${docId}/shares`).send({
      allowAnnotations: false,
      allowDownload: false,
    });
    expect(shareRes.status).toBe(201);
    const share = shareRes.body.share as { id: string; token: string };

    // Traversal and tampered tokens -> 404 (never 500 or file read)
    const badTokens = [
      '..%2F..%2Fetc%2Fpasswd',
      '../omnipdf.sqlite',
      `${share.token.slice(0, -1)}${share.token.endsWith('a') ? 'b' : 'a'}`,
    ];
    for (const bad of badTokens) {
      const res = await request(ctx.app).get(`/api/public/shares/${bad}/text`);
      expect([400, 404]).toContain(res.status);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-powered-by']).toBeUndefined();
    }

    // Active share returns JSON + nosniff and NEVER leaks private annotations
    const okRes = await request(ctx.app).get(`/api/public/shares/${share.token}/text`);
    expect(okRes.status).toBe(200);
    expect(okRes.headers['content-type']).toContain('application/json');
    expect(okRes.headers['cache-control']).toBe('no-store');
    expect(okRes.headers['x-content-type-options']).toBe('nosniff');
    expect(JSON.stringify(okRes.body)).not.toContain('SECRET_INTERNAL_ANNOTATION_TOKEN');
    expect(okRes.body.wordCount).toBeGreaterThan(0);

    // Revoked share -> 410
    await request(ctx.app).delete(`/api/shares/${share.id}`);
    const revokedRes = await request(ctx.app).get(`/api/public/shares/${share.token}/text`);
    expect(revokedRes.status).toBe(410);
    expect(revokedRes.headers['cache-control']).toBe('no-store');
  });

  it('rejects /text if a share is revoked while PDF text extraction is pending', async () => {
    const pdfBytes = await createSamplePdf(['Revocation race content']);
    const upRes = await uploadAdversarialPdf(ctx.app, pdfBytes, { title: 'Revocation race' });
    const docId = upRes.body.document.id as string;
    const shareRes = await request(ctx.app).post(`/api/documents/${docId}/shares`).send({
      allowAnnotations: false,
      allowDownload: false,
    });
    const share = shareRes.body.share as { id: string; token: string };

    let extractionStarted!: () => void;
    let finishExtraction!: () => void;
    const started = new Promise<void>((resolve) => {
      extractionStarted = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      finishExtraction = resolve;
    });
    const originalExtract = pdfEngine.extractPdfText;
    const spy = vi.spyOn(pdfEngine, 'extractPdfText').mockImplementation(async (bytes) => {
      extractionStarted();
      await gate;
      return originalExtract(bytes);
    });

    const pendingText = request(ctx.app).get(`/api/public/shares/${share.token}/text`);
    const textResponse = pendingText.then((response) => response);
    let textRes;
    try {
      await started;
      await request(ctx.app).delete(`/api/shares/${share.id}`).expect(200);
      finishExtraction();
      textRes = await textResponse;
    } finally {
      finishExtraction();
      spy.mockRestore();
    }
    expect(textRes.status).toBe(410);
    expect(textRes.headers['cache-control']).toBe('no-store');
  });

  it('handles concurrent PATCH updates and parallel /text reads under SQLite WAL without corruption', async () => {
    const pdfBytes = await createSamplePdf(['Página A', 'Página B', 'Página C'], {
      title: 'Concurrent Reader',
    });
    const upRes = await uploadAdversarialPdf(ctx.app, pdfBytes, { title: 'Concurrent Reader' });
    expect(upRes.status).toBe(201);
    const docId = upRes.body.document.id as string;

    const themes = ['light', 'sepia', 'dark', 'inverted'] as const;
    const ops = Array.from({ length: 12 }, (_, idx) =>
      idx % 2 === 0
        ? request(ctx.app)
            .patch(`/api/documents/${docId}`)
            .send({
              currentPage: (idx % 5) + 1, // deliberately includes 4 & 5 > pageCount(3)
              readerTheme: themes[idx % themes.length],
              protectImages: idx % 4 === 0,
            })
        : request(ctx.app).get(`/api/documents/${docId}/text`),
    );

    const results = await Promise.all(ops);
    for (const res of results) {
      expect(res.status).toBe(200);
      if ('document' in res.body) {
        const parsed = DocumentSchema.parse(res.body.document);
        expect(parsed.currentPage).toBeGreaterThanOrEqual(1);
        expect(parsed.currentPage).toBeLessThanOrEqual(3);
      } else {
        expect(res.body.pages).toHaveLength(3);
        expect(res.body.wordCount).toBeGreaterThan(0);
      }
    }
  });
});
