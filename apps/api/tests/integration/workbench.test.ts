import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSamplePdf } from '@omnipdf/pdf-engine';
import { DiffResultSchema, DocumentSchema, OcrResultSchema } from '@omnipdf/shared';
import { createMinimalPng, createTestApp, uploadTestPdf, type TestAppContext } from './helpers.js';

describe('@omnipdf/api Page Studio and PDF Workbench endpoints', () => {
  const contexts: TestAppContext[] = [];

  afterEach(() => {
    while (contexts.length > 0) {
      contexts.pop()?.cleanup();
    }
  });

  it('executes Page Studio, split, merge, and images-to-pdf operations', async () => {
    const ctx = createTestApp();
    contexts.push(ctx);

    const pdfA = await createSamplePdf(['AlphaPageOne', 'AlphaPageTwo', 'AlphaPageThree']);
    const pdfB = await createSamplePdf(['BetaPageOne']);

    const upA = await uploadTestPdf(ctx.app, pdfA, { title: 'Doc Alpha' });
    const upB = await uploadTestPdf(ctx.app, pdfB, { title: 'Doc Beta' });
    const docAId = upA.body.document.id as string;
    const docBId = upB.body.document.id as string;

    // Split pages 2-3 from Doc Alpha into a new document
    const splitRes = await request(ctx.app)
      .post(`/api/documents/${docAId}/workbench/split`)
      .send({ range: '2-3', title: 'Alpha Tail' });
    expect(splitRes.status).toBe(201);
    const splitDoc = DocumentSchema.parse(splitRes.body.document);
    expect(splitDoc.pageCount).toBe(2);
    expect(splitDoc.title).toBe('Alpha Tail');
    expect(splitDoc.extractedText).toContain('AlphaPageTwo');
    expect(splitDoc.extractedText).not.toContain('AlphaPageOne');

    // Invalid split range -> 400
    const badSplitRes = await request(ctx.app)
      .post(`/api/documents/${docAId}/workbench/split`)
      .send({ range: '1-99' });
    expect(badSplitRes.status).toBe(400);

    // Page Studio: reverse pages and rotate page 3 by 90 degrees
    const studioRes = await request(ctx.app)
      .post(`/api/documents/${docAId}/pages/studio`)
      .send({
        operations: [
          { page: 3, rotation: 90 },
          { page: 1, rotation: 0 },
        ],
        note: 'Reverse & keep 2 pages',
      });
    expect(studioRes.status).toBe(200);
    expect(studioRes.body.document.pageCount).toBe(2);
    expect(studioRes.body.version.operation).toBe('page-studio');

    const studioText = await request(ctx.app).get(`/api/documents/${docAId}/text`);
    expect(studioText.status).toBe(200);
    expect(studioText.body.pages[0].text).toContain('AlphaPageThree');
    expect(studioText.body.pages[1].text).toContain('AlphaPageOne');

    // Merge Doc Alpha (2 pages) + Doc Beta (1 page) -> 3 pages
    const mergeRes = await request(ctx.app)
      .post('/api/workbench/merge')
      .send({ documentIds: [docAId, docBId], title: 'Merged Bundle' });
    expect(mergeRes.status).toBe(201);
    const mergedDoc = DocumentSchema.parse(mergeRes.body.document);
    expect(mergedDoc.pageCount).toBe(3);
    expect(mergedDoc.extractedText).toContain('BetaPageOne');

    // Images-to-PDF with 2 valid PNG images
    const png1 = createMinimalPng(8, 8);
    const png2 = createMinimalPng(12, 6);
    const imgRes = await request(ctx.app)
      .post('/api/workbench/images-to-pdf')
      .field('title', 'Scanned Album')
      .attach('files', png1, { filename: 'scan1.png', contentType: 'image/png' })
      .attach('files', png2, { filename: 'scan2.png', contentType: 'image/png' });
    expect(imgRes.status).toBe(201);
    const imgDoc = DocumentSchema.parse(imgRes.body.document);
    expect(imgDoc.pageCount).toBe(2);
    expect(imgDoc.title).toBe('Scanned Album');
  });

  it('executes watermark, page-numbers, sign, redact, compress, and diff operations', async () => {
    const ctx = createTestApp();
    contexts.push(ctx);

    const pdf1 = await createSamplePdf(['Line common\nLine original only', 'Second page body']);
    const pdf2 = await createSamplePdf(['Line common\nLine modified only', 'Second page body']);

    const up1 = await uploadTestPdf(ctx.app, pdf1, { title: 'Workbench Target' });
    const up2 = await uploadTestPdf(ctx.app, pdf2, { title: 'Diff Target' });
    const docId = up1.body.document.id as string;
    const targetId = up2.body.document.id as string;

    // Diff before mutations
    const diffRes = await request(ctx.app)
      .post(`/api/documents/${docId}/workbench/diff`)
      .send({ targetDocumentId: targetId });
    expect(diffRes.status).toBe(200);
    const diff = DiffResultSchema.parse(diffRes.body.diff);
    expect(diff.leftPageCount).toBe(2);
    expect(diff.rightPageCount).toBe(2);
    expect(diff.addedLines).toBeGreaterThan(0);
    expect(diff.removedLines).toBeGreaterThan(0);

    // Watermark
    const wmRes = await request(ctx.app)
      .post(`/api/documents/${docId}/workbench/watermark`)
      .send({ text: 'CONFIDENTIAL', opacity: 0.3, color: '#ef4444' });
    expect(wmRes.status).toBe(200);
    expect(wmRes.body.version.operation).toBe('watermark');
    expect(wmRes.body.document.extractedText).toContain('CONFIDENTIAL');

    // Page numbers
    const pnRes = await request(ctx.app)
      .post(`/api/documents/${docId}/workbench/page-numbers`)
      .send({ position: 'bottom-right', prefix: 'Page ', startFrom: 1 });
    expect(pnRes.status).toBe(200);
    expect(pnRes.body.version.operation).toBe('page-numbers');
    expect(pnRes.body.document.extractedText).toContain('Page 1');

    // Sign
    const signRes = await request(ctx.app)
      .post(`/api/documents/${docId}/workbench/sign`)
      .send({ signerName: 'Dr. Ada Lovelace', reason: 'Approved', pageNumber: 2 });
    expect(signRes.status).toBe(200);
    expect(signRes.body.version.operation).toBe('sign');
    expect(signRes.body.document.extractedText).toContain('Dr. Ada Lovelace');

    // Redact
    const redactRes = await request(ctx.app)
      .post(`/api/documents/${docId}/workbench/redact`)
      .send({
        pageNumber: 1,
        rect: { x: 0.1, y: 0.1, width: 0.3, height: 0.08 },
        label: 'REDACTED',
      });
    expect(redactRes.status).toBe(200);
    expect(redactRes.body.version.operation).toBe('redact');

    // Compress
    const compressRes = await request(ctx.app)
      .post(`/api/documents/${docId}/workbench/compress`)
      .send({ useObjectStreams: true });
    expect(compressRes.status).toBe(200);
    expect(compressRes.body.version.operation).toBe('compress');
    expect(typeof compressRes.body.stats.originalBytes).toBe('number');
    expect(typeof compressRes.body.stats.compressedBytes).toBe('number');
    expect(typeof compressRes.body.stats.savedBytes).toBe('number');

    // Verify all 6 versions exist (upload + 5 mutations)
    const versionsRes = await request(ctx.app).get(`/api/documents/${docId}/versions`);
    expect(versionsRes.status).toBe(200);
    expect(versionsRes.body.versions).toHaveLength(6);
  });

  it('executes OCR with injected ocrRecognizer, marks ocrApplied, and indexes FTS5', async () => {
    const recognizer = vi.fn(async (_img: Uint8Array, lang: string) => ({
      text: `RecognizedInvoiceNumber98765 (${lang})`,
      confidence: 95.5,
    }));

    const ctx = createTestApp({ ocrRecognizer: recognizer });
    contexts.push(ctx);

    // Create an image-only PDF with no embedded text layer
    const png = createMinimalPng(10, 10);
    const imgRes = await request(ctx.app)
      .post('/api/workbench/images-to-pdf')
      .field('title', 'Scanned Invoice')
      .attach('files', png, { filename: 'invoice.png', contentType: 'image/png' });
    expect(imgRes.status).toBe(201);
    const docId = imgRes.body.document.id as string;
    expect(imgRes.body.document.ocrApplied).toBe(false);

    // Before OCR, invoice keyword is not searchable
    const beforeOcrSearch = await request(ctx.app).get(
      '/api/search?q=RecognizedInvoiceNumber98765',
    );
    expect(beforeOcrSearch.body.results).toHaveLength(0);

    // Run OCR
    const ocrRes = await request(ctx.app)
      .post(`/api/documents/${docId}/workbench/ocr`)
      .send({ language: 'spa' });
    expect(ocrRes.status).toBe(200);
    expect(recognizer).toHaveBeenCalledTimes(1);

    const ocr = OcrResultSchema.parse(ocrRes.body.ocr);
    expect(ocr.engine).toBe('custom-ocr');
    expect(ocr.language).toBe('spa');
    expect(ocr.fullText).toContain('RecognizedInvoiceNumber98765');

    const updatedDoc = DocumentSchema.parse(ocrRes.body.document);
    expect(updatedDoc.ocrApplied).toBe(true);
    expect(updatedDoc.extractedText).toContain('RecognizedInvoiceNumber98765');

    // Immediately searchable via FTS5
    const afterOcrSearch = await request(ctx.app).get('/api/search?q=RecognizedInvoiceNumber98765');
    expect(afterOcrSearch.status).toBe(200);
    expect(afterOcrSearch.body.results).toHaveLength(1);
    expect(afterOcrSearch.body.results[0].documentId).toBe(docId);

    // And /text returns the OCR text fallback cleanly
    const textRes = await request(ctx.app).get(`/api/documents/${docId}/text`);
    expect(textRes.status).toBe(200);
    expect(textRes.body.fullText).toContain('RecognizedInvoiceNumber98765');
  });
});
