import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSamplePdf } from '@omnipdf/pdf-engine';
import { AnnotationSchema, DocumentSchema, NoteSchema } from '@omnipdf/shared';
import { buildContentDisposition, sanitizeFilename } from '../../apps/api/src/mappers.js';
import { createBlobStorage } from '../../apps/api/src/storage.js';
import {
  createAdversarialApp,
  uploadAdversarialPdf,
  type AdversarialAppContext,
} from './helpers.js';

describe('Adversarial — Path traversal, CRLF injection, XSS payloads, and SQL/FTS5 injection', () => {
  let ctx: AdversarialAppContext;

  beforeEach(() => {
    ctx = createAdversarialApp();
  });

  afterEach(() => {
    ctx.cleanup();
  });

  it('neutralizes path traversal and CRLF injection in filenames, Content-Disposition, blob storage, and route IDs', async () => {
    const validPdf = await createSamplePdf(['Contenido valido para pruebas de path traversal.'], {
      title: 'Traversal Test',
    });

    const maliciousFilenames = [
      '../../etc/passwd',
      '..\\..\\windows\\win.ini',
      'archivo"\r\nX-Injected: 1.pdf',
      '../../../nested/evil"quote;pipe|test.pdf',
    ];

    // Direct sanitizer also strips NUL bytes and control characters
    expect(sanitizeFilename('../nested/evil\u0000null.pdf')).toBe('evilnull.pdf');
    expect(buildContentDisposition('../nested/evil\u0000\r\nX-Injected: 1.pdf', true)).toMatch(
      /^attachment; filename="[^"\r\n\0/\\]+\.pdf"$/,
    );

    for (const rawFilename of maliciousFilenames) {
      // Direct sanitizer verification (guarantees CRLF / traversal stripping regardless of HTTP parser)
      const sanitized = sanitizeFilename(rawFilename);
      expect(sanitized).not.toMatch(/[\r\n\0/\\"]/);
      expect(sanitized).not.toContain('..');
      const disposition = buildContentDisposition(rawFilename, true);
      expect(disposition).toMatch(/^attachment; filename="[^"\r\n\0/\\]+\.pdf"$/);

      const uploadRes = await uploadAdversarialPdf(ctx.app, validPdf, {
        filename: rawFilename,
        title: 'Safe Upload',
      });
      expect(uploadRes.status).toBe(201);
      const doc = DocumentSchema.parse(uploadRes.body.document);
      expect(doc.originalFilename).not.toMatch(/[\r\n\0/\\"]/);
      expect(doc.originalFilename).not.toContain('..');

      // Download & inline headers MUST be sanitized and free of injected headers
      for (const query of ['', '?download=1']) {
        const fileRes = await request(ctx.app).get(`/api/documents/${doc.id}/file${query}`);
        expect(fileRes.status).toBe(200);
        expect(fileRes.headers['x-injected']).toBeUndefined();
        expect(fileRes.headers['x-content-type-options']).toBe('nosniff');
        const cd = fileRes.headers['content-disposition'];
        expect(typeof cd).toBe('string');
        expect(cd).not.toMatch(/[\r\n/\\]/);
        expect(cd).toMatch(/^(inline|attachment); filename="[^"\r\n/\\]+\.pdf"$/);
      }

      // Ensure no files escaped blobsDir inside dataDir
      const rootEntries = fs.readdirSync(ctx.dataDir);
      const unexpectedRootEntries = rootEntries.filter(
        (entry) => entry !== 'blobs' && !entry.startsWith('omnipdf.sqlite'),
      );
      expect(unexpectedRootEntries).toEqual([]);

      const blobEntries = fs.readdirSync(ctx.blobsDir);
      for (const entry of blobEntries) {
        expect(entry).toMatch(/^[a-f0-9]{64}\.pdf$/);
        const fullPath = path.resolve(ctx.blobsDir, entry);
        expect(fullPath.startsWith(ctx.blobsDir)).toBe(true);
      }
    }

    // Route parameter traversal attempts MUST NOT leak files or trigger 500
    const traversalIds = [
      '..%2F..%2Fetc%2Fpasswd',
      '..%5C..%5Cwindows%5Cwin.ini',
      '../../etc/passwd',
      '../omnipdf.sqlite',
    ];
    for (const badId of traversalIds) {
      const docRes = await request(ctx.app).get(`/api/documents/${badId}`);
      expect([400, 404]).toContain(docRes.status);

      const fileRes = await request(ctx.app).get(`/api/documents/${badId}/file`);
      expect([400, 404]).toContain(fileRes.status);

      const versionsRes = await request(ctx.app).get(`/api/documents/${badId}/versions`);
      expect([400, 404]).toContain(versionsRes.status);

      const shareRes = await request(ctx.app).get(`/api/public/shares/${badId}`);
      expect([400, 404]).toContain(shareRes.status);
    }

    // Blob storage resolveBlobPath rejects any traversal or non-hex identifier
    const storage = createBlobStorage(ctx.dataDir);
    expect(() => storage.resolveBlobPath('../../etc/passwd')).toThrow();
    expect(() => storage.resolveBlobPath('..\\..\\windows\\win.ini')).toThrow();
    expect(() => storage.resolveBlobPath(`${'a'.repeat(64)}\u0000.pdf`)).toThrow();
    expect(() => storage.resolveBlobPath('../' + 'a'.repeat(61))).toThrow();
  });

  it('persists XSS payloads safely as JSON data with nosniff and never serves executable HTML', async () => {
    const xssTitle = '<script>alert(1)</script>';
    const xssImg = '<img src=x onerror=alert(1)>';
    const xssJsLink = '[click](javascript:alert(1))';

    const pdfBytes = await createSamplePdf(['Documento para pruebas adversarias XSS.'], {
      title: 'Initial Title',
    });

    const uploadRes = await uploadAdversarialPdf(ctx.app, pdfBytes, {
      filename: 'xss-doc.pdf',
      title: xssTitle,
    });
    expect(uploadRes.status).toBe(201);
    expect(uploadRes.headers['content-type']).toContain('application/json');
    expect(uploadRes.headers['x-content-type-options']).toBe('nosniff');
    const doc = DocumentSchema.parse(uploadRes.body.document);
    expect(doc.title).toBe(xssTitle);

    // Update title with <img> XSS vector
    const patchRes = await request(ctx.app)
      .patch(`/api/documents/${doc.id}`)
      .send({ title: `${xssTitle} ${xssImg}` });
    expect(patchRes.status).toBe(200);
    expect(patchRes.headers['content-type']).toContain('application/json');
    expect(patchRes.headers['x-content-type-options']).toBe('nosniff');
    expect(patchRes.body.document.title).toBe(`${xssTitle} ${xssImg}`);

    // Create annotation with XSS payloads
    const annRes = await request(ctx.app)
      .post(`/api/documents/${doc.id}/annotations`)
      .send({
        pageNumber: 1,
        type: 'sticky',
        color: '#fef08a',
        rect: { x: 0.1, y: 0.1, width: 0.3, height: 0.1 },
        content: `${xssTitle} ${xssImg} ${xssJsLink}`,
        author: xssImg,
      });
    expect(annRes.status).toBe(201);
    expect(annRes.headers['content-type']).toContain('application/json');
    expect(annRes.headers['x-content-type-options']).toBe('nosniff');
    const ann = AnnotationSchema.parse(annRes.body.annotation);
    expect(ann.content).toContain(xssTitle);

    // Create note with XSS payloads
    const noteRes = await request(ctx.app)
      .post('/api/notes')
      .send({
        documentId: doc.id,
        title: xssImg,
        markdown: `${xssTitle}\n${xssImg}\n${xssJsLink}\n[[pdf:${doc.id}#p=1]]`,
      });
    expect(noteRes.status).toBe(201);
    expect(noteRes.headers['content-type']).toContain('application/json');
    expect(noteRes.headers['x-content-type-options']).toBe('nosniff');
    const note = NoteSchema.parse(noteRes.body.note);
    expect(note.markdown).toContain(xssJsLink);
    expect(note.links).toHaveLength(1);

    // Read endpoints all preserve JSON + nosniff
    const getDocRes = await request(ctx.app).get(`/api/documents/${doc.id}`);
    expect(getDocRes.status).toBe(200);
    expect(getDocRes.headers['content-type']).toContain('application/json');
    expect(getDocRes.headers['x-content-type-options']).toBe('nosniff');

    const getNotesRes = await request(ctx.app).get(`/api/notes?documentId=${doc.id}`);
    expect(getNotesRes.status).toBe(200);
    expect(getNotesRes.headers['content-type']).toContain('application/json');
    expect(getNotesRes.headers['x-content-type-options']).toBe('nosniff');

    // Exports MUST use application/json or text/markdown with nosniff (never text/html)
    const exportJson = await request(ctx.app).get(
      `/api/documents/${doc.id}/annotations/export?format=json`,
    );
    expect(exportJson.status).toBe(200);
    expect(exportJson.headers['content-type']).toContain('application/json');
    expect(exportJson.headers['x-content-type-options']).toBe('nosniff');

    const exportMd = await request(ctx.app).get(
      `/api/documents/${doc.id}/annotations/export?format=markdown`,
    );
    expect(exportMd.status).toBe(200);
    expect(exportMd.headers['content-type']).toContain('text/markdown');
    expect(exportMd.headers['content-type']).not.toContain('text/html');
    expect(exportMd.headers['x-content-type-options']).toBe('nosniff');
  });

  it('defends /api/search and /api/documents against SQL injection and FTS5 syntax injection without 500 or DB compromise', async () => {
    const pdfBytes = await createSamplePdf(
      ['Registro legitimo con identificador SECURE_BASELINE_TOKEN_991.'],
      { title: 'Documento Seguro' },
    );
    const upRes = await uploadAdversarialPdf(ctx.app, pdfBytes, { title: 'Documento Seguro' });
    expect(upRes.status).toBe(201);
    const docId = upRes.body.document.id as string;

    const injectionPayloads = [
      "' OR 1=1 --",
      '"; DROP TABLE documents; --',
      'NEAR/0',
      'NEAR(a b, 0)',
      'title:secret',
      '"""',
      'OR AND NOT',
      'AND OR NOT NEAR',
      '* ^ () : - +',
      "' UNION SELECT sql FROM sqlite_master --",
      'extracted_text:SECURE_BASELINE_TOKEN_991 OR 1=1',
      '"unterminated quote phrase',
      'a" OR "b" NOT "c',
    ];

    for (const payload of injectionPayloads) {
      const encoded = encodeURIComponent(payload);

      const searchRes = await request(ctx.app).get(`/api/search?q=${encoded}`);
      expect(searchRes.status, `GET /api/search?q=${payload}`).toBe(200);
      expect(Array.isArray(searchRes.body.results)).toBe(true);
      expect(searchRes.headers['x-content-type-options']).toBe('nosniff');

      const docsRes = await request(ctx.app).get(`/api/documents?q=${encoded}`);
      expect(docsRes.status, `GET /api/documents?q=${payload}`).toBe(200);
      expect(Array.isArray(docsRes.body.documents)).toBe(true);
    }

    // Classic tautology MUST NOT dump unrelated documents
    const sqliDump = await request(ctx.app).get(
      `/api/search?q=${encodeURIComponent("' OR 1=1 --")}`,
    );
    expect(sqliDump.status).toBe(200);
    expect(sqliDump.body.results).toHaveLength(0);

    // SQLi in filter query parameters and path params MUST NOT bypass filters or fail with 500
    const sqliWorkspace = await request(ctx.app).get(
      `/api/documents?workspaceId=${encodeURIComponent("' OR '1'='1")}`,
    );
    expect(sqliWorkspace.status).toBe(200);
    expect(sqliWorkspace.body.documents).toHaveLength(0);

    const sqliDocId = await request(ctx.app).get(
      `/api/documents/${encodeURIComponent("' OR '1'='1")}`,
    );
    expect(sqliDocId.status).toBe(404);

    // Database and FTS5 index remain completely intact after all injection attempts
    const healthRes = await request(ctx.app).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.db).toBe('ok');

    const intactDocs = await request(ctx.app).get('/api/documents');
    expect(intactDocs.status).toBe(200);
    expect(intactDocs.body.total).toBe(1);
    expect(intactDocs.body.documents[0].id).toBe(docId);

    const intactSearch = await request(ctx.app).get('/api/search?q=SECURE_BASELINE_TOKEN_991');
    expect(intactSearch.status).toBe(200);
    expect(intactSearch.body.results).toHaveLength(1);
    expect(intactSearch.body.results[0].documentId).toBe(docId);
  });
});
