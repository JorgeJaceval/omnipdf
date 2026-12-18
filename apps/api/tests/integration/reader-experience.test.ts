import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSamplePdf } from '@omnipdf/pdf-engine';
import { DocumentSchema } from '@omnipdf/shared';
import { createTestApp, uploadTestPdf, type TestAppContext } from './helpers.js';

describe('@omnipdf/api reader comfort, reading stats, clamping, and public share text', () => {
  let ctx: TestAppContext;

  beforeEach(() => {
    ctx = createTestApp();
  });

  afterEach(() => {
    ctx.cleanup();
  });

  it('returns wordCount and estimatedReadingMinutes in /api/documents/:id/text and clamps PATCH currentPage', async () => {
    const lineOfTenWords = 'palabra uno dos tres cuatro cinco seis siete ocho nueve';
    const page1Lines = Array.from({ length: 28 }, (_, idx) => `${lineOfTenWords} L${idx}`).join(
      '\n',
    );
    const pdfBytes = await createSamplePdf([page1Lines, 'Segunda página breve de cierre.'], {
      title: 'Lectura Cómoda API',
    });

    const uploadRes = await uploadTestPdf(ctx.app, pdfBytes, { title: 'Lectura Cómoda API' });
    expect(uploadRes.status).toBe(201);
    const doc = DocumentSchema.parse(uploadRes.body.document);
    expect(doc.pageCount).toBe(2);

    const textRes = await request(ctx.app).get(`/api/documents/${doc.id}/text`);
    expect(textRes.status).toBe(200);
    expect(textRes.body.pages).toHaveLength(2);
    expect(textRes.body.wordCount).toBeGreaterThanOrEqual(250);
    expect(textRes.body.estimatedReadingMinutes).toBeGreaterThanOrEqual(2);

    // PATCH currentPage above pageCount must clamp cleanly to 2
    const clampPatch = await request(ctx.app)
      .patch(`/api/documents/${doc.id}`)
      .send({ currentPage: 99, readerTheme: 'sepia', protectImages: true, zoom: 1.25 });
    expect(clampPatch.status).toBe(200);
    const updated = DocumentSchema.parse(clampPatch.body.document);
    expect(updated.currentPage).toBe(2);
    expect(updated.readerTheme).toBe('sepia');
    expect(updated.protectImages).toBe(true);
    expect(updated.zoom).toBe(1.25);
  });

  it('serves /api/public/shares/:token/text for active shares and enforces 404/410 for invalid/revoked/expired tokens', async () => {
    const pdfBytes = await createSamplePdf(
      ['Contenido público legible sin descarga.', 'Segunda página compartida.'],
      { title: 'Documento Compartido Reflow' },
    );
    const uploadRes = await uploadTestPdf(ctx.app, pdfBytes);
    expect(uploadRes.status).toBe(201);
    const docId = uploadRes.body.document.id as string;

    await request(ctx.app).post(`/api/documents/${docId}/annotations`).send({
      pageNumber: 1,
      type: 'sticky',
      content: 'Anotación privada secreta',
    });

    const shareRes = await request(ctx.app).post(`/api/documents/${docId}/shares`).send({
      title: 'Lectura pública cómoda',
      allowAnnotations: false,
      allowDownload: false,
    });
    expect(shareRes.status).toBe(201);
    const share = shareRes.body.share as { id: string; token: string };

    // Active share text works cleanly (even with allowDownload: false) and leaks ZERO annotations
    const pubText = await request(ctx.app).get(`/api/public/shares/${share.token}/text`);
    expect(pubText.status).toBe(200);
    expect(pubText.body.pages).toHaveLength(2);
    expect(pubText.body.fullText).toContain('Contenido público legible');
    expect(pubText.body.wordCount).toBeGreaterThan(0);
    expect(pubText.body.estimatedReadingMinutes).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(pubText.body)).not.toContain('Anotación privada secreta');

    // Unknown token -> 404
    const notFoundText = await request(ctx.app).get(
      '/api/public/shares/nonexistent-token-xyz/text',
    );
    expect(notFoundText.status).toBe(404);

    // Revoked share -> 410
    await request(ctx.app).delete(`/api/shares/${share.id}`);
    const revokedText = await request(ctx.app).get(`/api/public/shares/${share.token}/text`);
    expect(revokedText.status).toBe(410);

    // Expired share -> 410
    const expShareRes = await request(ctx.app)
      .post(`/api/documents/${docId}/shares`)
      .send({ expiresAt: new Date(Date.now() - 60_000).toISOString() });
    const expToken = expShareRes.body.share.token as string;
    const expText = await request(ctx.app).get(`/api/public/shares/${expToken}/text`);
    expect(expText.status).toBe(410);
  });
});
