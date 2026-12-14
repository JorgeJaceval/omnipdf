import fs from 'node:fs';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { computeSha256, createSamplePdf } from '@omnipdf/pdf-engine';
import { DocumentSchema } from '@omnipdf/shared';
import {
  createAdversarialApp,
  uploadAdversarialPdf,
  type AdversarialAppContext,
} from './helpers.js';

describe('Adversarial — Malformed PDFs, Share Links, Concurrency WAL, and Rate Limiting', () => {
  let ctx: AdversarialAppContext;

  beforeEach(() => {
    ctx = createAdversarialApp();
  });

  afterEach(() => {
    ctx.cleanup();
  });

  it('rejects malformed, polyglot, empty, truncated, and spoofed PDFs plus malicious page ranges with 400 without crashing', async () => {
    const malformedUploads: Array<{ name: string; buffer: Buffer; filename: string }> = [
      { name: 'empty buffer', buffer: Buffer.alloc(0), filename: 'empty.pdf' },
      {
        name: 'HTML polyglot containing %PDF-1.7',
        buffer: Buffer.from('<html><body>%PDF-1.7\n<script>alert(1)</script>\n%%EOF</body></html>'),
        filename: 'polyglot.pdf',
      },
      {
        name: 'truncated PDF missing %%EOF',
        buffer: Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n'),
        filename: 'truncated.pdf',
      },
      {
        name: 'corrupt PDF body with valid magic header and %%EOF',
        buffer: Buffer.from('%PDF-1.7\n%%%garbage_corrupt_structure%%%\n%%EOF'),
        filename: 'corrupt.pdf',
      },
      {
        name: 'unsupported PDF header version',
        buffer: Buffer.from('%PDF-9.9\n1 0 obj\n<<>>\nendobj\n%%EOF'),
        filename: 'bad-version.pdf',
      },
      {
        name: 'plain text disguised as application/pdf',
        buffer: Buffer.from('Hello, I am plain text disguised with application/pdf mime type.'),
        filename: 'disguised.pdf',
      },
      {
        name: 'PNG header disguised as application/pdf',
        buffer: Buffer.from([
          0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
        ]),
        filename: 'fake-png.pdf',
      },
    ];

    for (const sample of malformedUploads) {
      const res = await request(ctx.app).post('/api/documents').attach('file', sample.buffer, {
        filename: sample.filename,
        contentType: 'application/pdf',
      });
      expect(res.status, `Expected 400 for ${sample.name}`).toBe(400);
      expect(typeof res.body.error).toBe('string');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      // Must never leak stack traces
      expect(JSON.stringify(res.body)).not.toMatch(/at\s+\S+\s+\(|node:internal|\.ts:\d+/);
    }

    // Server remains healthy after malformed uploads
    const healthAfterUploads = await request(ctx.app).get('/api/health');
    expect(healthAfterUploads.status).toBe(200);

    // Upload a valid 3-page PDF to test malicious page ranges & out-of-bounds operations
    const validPdf = await createSamplePdf(['Page 1', 'Page 2', 'Page 3'], {
      title: 'Range Guard Doc',
    });
    const upRes = await uploadAdversarialPdf(ctx.app, validPdf, { title: 'Range Guard Doc' });
    expect(upRes.status).toBe(201);
    const docId = upRes.body.document.id as string;

    const maliciousRanges = ['0', '-1', '5-2', '1-999999', '1-100000', '', '   ', 'abc', '1,,2'];
    for (const range of maliciousRanges) {
      const splitRes = await request(ctx.app)
        .post(`/api/documents/${docId}/workbench/split`)
        .send({ range });
      expect(splitRes.status, `Expected 400 for split range "${range}"`).toBe(400);
      expect(JSON.stringify(splitRes.body)).not.toMatch(/at\s+\S+\s+\(|node:internal|\.ts:\d+/);
    }

    // Malicious Page Studio operations
    const badStudioPayloads = [
      { operations: [] },
      { operations: [{ page: 0 }] },
      { operations: [{ page: -1 }] },
      { operations: [{ page: 999 }] },
      { operations: [{ page: 1, rotation: 45 }] },
    ];
    for (const payload of badStudioPayloads) {
      const studioRes = await request(ctx.app)
        .post(`/api/documents/${docId}/pages/studio`)
        .send(payload);
      expect(studioRes.status).toBe(400);
    }

    // Malicious annotation pageNumber
    const badAnnRes = await request(ctx.app).post(`/api/documents/${docId}/annotations`).send({
      pageNumber: 99,
      type: 'sticky',
      color: '#fef08a',
      content: 'Out of bounds page',
    });
    expect(badAnnRes.status).toBe(400);

    const healthFinal = await request(ctx.app).get('/api/health');
    expect(healthFinal.status).toBe(200);
  });

  it('enforces 404 for invalid/tampered share tokens, 410 for revoked/expired shares, and 403 when allowDownload=false', async () => {
    const pdfBytes = await createSamplePdf(['Contenido compartido con controles de acceso.'], {
      title: 'Shared Guard Doc',
    });
    const upRes = await uploadAdversarialPdf(ctx.app, pdfBytes, { title: 'Shared Guard Doc' });
    expect(upRes.status).toBe(201);
    const docId = upRes.body.document.id as string;

    // Add an annotation to verify allowAnnotations=false hides it
    const annRes = await request(ctx.app).post(`/api/documents/${docId}/annotations`).send({
      pageNumber: 1,
      type: 'sticky',
      color: '#fef08a',
      content: 'Anotacion privada no compartida',
    });
    expect(annRes.status).toBe(201);

    // 1. Invalid & tampered share tokens -> 404
    const invalidRes = await request(ctx.app).get('/api/public/shares/nonexistent-token-123456');
    expect(invalidRes.status).toBe(404);

    const invalidFileRes = await request(ctx.app).get(
      '/api/public/shares/nonexistent-token-123456/file',
    );
    expect(invalidFileRes.status).toBe(404);

    // 2. Create share with allowDownload=false and allowAnnotations=false
    const restrictedShareRes = await request(ctx.app).post(`/api/documents/${docId}/shares`).send({
      title: 'Solo lectura sin descarga',
      allowDownload: false,
      allowAnnotations: false,
    });
    expect(restrictedShareRes.status).toBe(201);
    const restrictedShare = restrictedShareRes.body.share as { id: string; token: string };

    // Tampered token (flip last character) -> 404
    const lastChar = restrictedShare.token.slice(-1);
    const tamperedToken = `${restrictedShare.token.slice(0, -1)}${lastChar === 'a' ? 'b' : 'a'}`;
    const tamperedRes = await request(ctx.app).get(`/api/public/shares/${tamperedToken}`);
    expect(tamperedRes.status).toBe(404);

    // Active restricted share metadata returns 200 with annotations hidden
    const metaRes = await request(ctx.app).get(`/api/public/shares/${restrictedShare.token}`);
    expect(metaRes.status).toBe(200);
    expect(metaRes.body.share.allowDownload).toBe(false);
    expect(metaRes.body.annotations).toEqual([]);

    // Inline preview works (200), but download=1 and download=true MUST return 403 Forbidden
    const inlineRes = await request(ctx.app).get(
      `/api/public/shares/${restrictedShare.token}/file`,
    );
    expect(inlineRes.status).toBe(200);

    const blockedDownload1 = await request(ctx.app).get(
      `/api/public/shares/${restrictedShare.token}/file?download=1`,
    );
    expect(blockedDownload1.status).toBe(403);

    const blockedDownloadTrue = await request(ctx.app).get(
      `/api/public/shares/${restrictedShare.token}/file?download=true`,
    );
    expect(blockedDownloadTrue.status).toBe(403);

    // 3. Revoke share -> 410 Gone on both metadata and file endpoints
    const revokeRes = await request(ctx.app).delete(`/api/shares/${restrictedShare.id}`);
    expect(revokeRes.status).toBe(200);
    expect(revokeRes.body).toEqual({ revoked: true });

    const revokedMeta = await request(ctx.app).get(`/api/public/shares/${restrictedShare.token}`);
    expect(revokedMeta.status).toBe(410);

    const revokedFile = await request(ctx.app).get(
      `/api/public/shares/${restrictedShare.token}/file`,
    );
    expect(revokedFile.status).toBe(410);

    // 4. Expired share -> 410 Gone on both metadata and file endpoints
    const expiredShareRes = await request(ctx.app).post(`/api/documents/${docId}/shares`).send({
      title: 'Enlace ya expirado',
      expiresAt: '2020-01-01T00:00:00.000Z',
      allowDownload: true,
    });
    expect(expiredShareRes.status).toBe(201);
    const expiredToken = expiredShareRes.body.share.token as string;

    const expiredMeta = await request(ctx.app).get(`/api/public/shares/${expiredToken}`);
    expect(expiredMeta.status).toBe(410);

    const expiredFile = await request(ctx.app).get(`/api/public/shares/${expiredToken}/file`);
    expect(expiredFile.status).toBe(410);
  });

  it('handles parallel duplicate PDF uploads and concurrent PATCH updates under SQLite WAL without SQLITE_BUSY or corruption', async () => {
    const sharedPdf = await createSamplePdf(
      ['Documento concurrente pagina 1', 'Documento concurrente pagina 2'],
      { title: 'Concurrent PDF' },
    );
    const expectedSha = computeSha256(sharedPdf);

    // Fire 8 parallel uploads of the exact same PDF binary
    const parallelUploadCount = 8;
    const uploadResponses = await Promise.all(
      Array.from({ length: parallelUploadCount }, (_, idx) =>
        uploadAdversarialPdf(ctx.app, sharedPdf, {
          filename: `parallel-${idx}.pdf`,
          title: `Parallel Copy ${idx}`,
        }),
      ),
    );

    const uploadedIds: string[] = [];
    for (const res of uploadResponses) {
      expect(res.status).toBe(201);
      const doc = DocumentSchema.parse(res.body.document);
      expect(doc.sha256).toBe(expectedSha);
      uploadedIds.push(doc.id);
    }
    expect(new Set(uploadedIds).size).toBe(parallelUploadCount);

    // Exactly 1 content-addressed PDF blob and 0 leftover .tmp files
    const blobFiles = fs.readdirSync(ctx.blobsDir);
    expect(blobFiles).toEqual([`${expectedSha}.pdf`]);

    // Fire 10 concurrent PATCH updates on the first uploaded document
    const targetId = uploadedIds[0]!;
    const themes = ['light', 'sepia', 'dark', 'inverted'] as const;
    const patchResponses = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        request(ctx.app)
          .patch(`/api/documents/${targetId}`)
          .send({
            currentPage: (idx % 2) + 1,
            zoom: 1 + (idx % 4) * 0.25,
            readerTheme: themes[idx % themes.length],
            protectImages: idx % 2 === 0,
            favorite: idx % 3 === 0,
            title: `Concurrent Updated ${idx}`,
          }),
      ),
    );

    for (const res of patchResponses) {
      expect(res.status).toBe(200);
      DocumentSchema.parse(res.body.document);
    }

    // Final DB state is consistent, readable, and FTS5 remains queryable
    const finalDocRes = await request(ctx.app).get(`/api/documents/${targetId}`);
    expect(finalDocRes.status).toBe(200);
    const finalDoc = DocumentSchema.parse(finalDocRes.body.document);
    expect(finalDoc.sha256).toBe(expectedSha);
    expect(finalDoc.title).toMatch(/^Concurrent Updated \d$/);

    const listAllRes = await request(ctx.app).get('/api/documents');
    expect(listAllRes.status).toBe(200);
    expect(listAllRes.body.total).toBe(parallelUploadCount);
  });

  it('enforces API rate limiting (429), HTTP hardening headers, and suppresses stack traces in error responses', async () => {
    const rateLimited = createAdversarialApp({ rateLimitMax: 3 });
    try {
      for (let i = 0; i < 3; i += 1) {
        const okRes = await request(rateLimited.app).get('/api/health');
        expect(okRes.status).toBe(200);
        expect(okRes.headers['x-powered-by']).toBeUndefined();
        expect(okRes.headers['x-content-type-options']).toBe('nosniff');
        expect(okRes.headers['cross-origin-resource-policy']).toBe('same-origin');
      }

      // 4th request within window MUST be rejected with 429 Too Many Requests
      const blockedRes = await request(rateLimited.app).get('/api/health');
      expect(blockedRes.status).toBe(429);
      expect(blockedRes.body.error).toContain('Too many requests');
      expect(blockedRes.headers['x-powered-by']).toBeUndefined();
      expect(blockedRes.headers['x-content-type-options']).toBe('nosniff');
    } finally {
      rateLimited.cleanup();
    }

    // Malformed JSON body and unknown API endpoints MUST NOT leak stack traces or X-Powered-By
    const badJsonRes = await request(ctx.app)
      .post('/api/workspaces')
      .set('Content-Type', 'application/json')
      .send('{"name": broken-json');
    expect(badJsonRes.status).toBe(400);
    expect(badJsonRes.headers['x-powered-by']).toBeUndefined();
    expect(badJsonRes.headers['x-content-type-options']).toBe('nosniff');
    expect(JSON.stringify(badJsonRes.body)).not.toMatch(/at\s+\S+\s+\(|SyntaxError|node:internal/);

    const notFoundApiRes = await request(ctx.app).get('/api/nonexistent-endpoint-xyz');
    expect(notFoundApiRes.status).toBe(404);
    expect(notFoundApiRes.headers['x-powered-by']).toBeUndefined();
    expect(notFoundApiRes.headers['x-content-type-options']).toBe('nosniff');
    expect(notFoundApiRes.body).toEqual({ error: 'API endpoint not found' });
  });
});
