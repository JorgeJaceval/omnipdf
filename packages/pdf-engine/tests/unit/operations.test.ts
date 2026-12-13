import { deflateSync } from 'node:zlib';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import type { Annotation } from '@omnipdf/shared';
import {
  addPageNumbers,
  addWatermark,
  burnAnnotations,
  compressPdf,
  createSamplePdf,
  deletePages,
  extractPages,
  extractPdfText,
  imagesToPdf,
  inspectPdf,
  mergePdfs,
  redactPdf,
  reorderAndRotatePages,
  rotatePages,
  signPdf,
  splitPdf,
} from '../../src/index.js';

function createMinimalValidPng(): Uint8Array {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[n] = c >>> 0;
  }

  const crc32 = (data: Uint8Array): number => {
    let crc = 0xffffffff;
    for (let i = 0; i < data.length; i += 1) {
      crc = (crcTable[(crc ^ (data[i] ?? 0)) & 0xff] ?? 0) ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  };

  const chunk = (type: string, data: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length, false);
    out.set(Buffer.from(type, 'ascii'), 4);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
    return out;
  };

  // 1x1 RGB red pixel PNG
  const ihdr = new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  const rawScanline = new Uint8Array([0, 255, 0, 0]);
  const idat = deflateSync(rawScanline);
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const parts = [sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', new Uint8Array(0))];
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const png = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    png.set(part, offset);
    offset += part.length;
  }
  return png;
}

// Valid minimal 1x1 grayscale JPEG
const MINIMAL_VALID_JPEG = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48,
  0x00, 0x48, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43, 0x00, 0x03, 0x02, 0x02, 0x02, 0x02, 0x02, 0x03,
  0x02, 0x02, 0x02, 0x03, 0x03, 0x03, 0x03, 0x04, 0x06, 0x04, 0x04, 0x04, 0x04, 0x04, 0x08, 0x06,
  0x06, 0x05, 0x06, 0x09, 0x08, 0x0a, 0x0a, 0x09, 0x08, 0x09, 0x09, 0x0a, 0x0c, 0x0f, 0x0c, 0x0a,
  0x0b, 0x0e, 0x0b, 0x09, 0x09, 0x0d, 0x11, 0x0d, 0x0e, 0x0f, 0x10, 0x10, 0x11, 0x10, 0x0a, 0x0c,
  0x12, 0x13, 0x12, 0x10, 0x13, 0x0f, 0x10, 0x10, 0x10, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01,
  0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xc4, 0x00, 0x14, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x09, 0xff, 0xc4, 0x00, 0x14,
  0x10, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0xd2, 0xcf, 0x20, 0xff,
  0xd9,
]);

describe('@omnipdf/pdf-engine PDF operations', () => {
  it('merges multiple PDFs preserving all pages in order', async () => {
    const pdfA = await createSamplePdf(['Doc A Page 1', 'Doc A Page 2']);
    const pdfB = await createSamplePdf(['Doc B Page 1']);

    const merged = await mergePdfs([pdfA, pdfB]);
    const info = await inspectPdf(merged);
    expect(info.pageCount).toBe(3);

    const text = await extractPdfText(merged);
    expect(text.pages[0]?.text).toContain('Doc A Page 1');
    expect(text.pages[1]?.text).toContain('Doc A Page 2');
    expect(text.pages[2]?.text).toContain('Doc B Page 1');
  });

  it('splits and extracts pages by range and explicit order', async () => {
    const pdf = await createSamplePdf(['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon']);

    const split = await splitPdf(pdf, '1, 3-4');
    const splitText = await extractPdfText(split);
    expect(splitText.pages.map((p) => p.text)).toEqual(['Alpha', 'Gamma', 'Delta']);

    const extracted = await extractPages(pdf, [5, 2]);
    const extractedText = await extractPdfText(extracted);
    expect(extractedText.pages.map((p) => p.text)).toEqual(['Epsilon', 'Beta']);
  });

  it('reorders, rotates, and deletes pages accurately', async () => {
    const pdf = await createSamplePdf(['P1', 'P2', 'P3', 'P4']);

    const reordered = await reorderAndRotatePages(pdf, [
      { page: 4, rotation: 90 },
      { page: 2, rotation: 180 },
      { page: 1, rotation: 0 },
    ]);
    const reorderedDoc = await PDFDocument.load(reordered);
    expect(reorderedDoc.getPageCount()).toBe(3);
    expect(reorderedDoc.getPage(0).getRotation().angle).toBe(90);
    expect(reorderedDoc.getPage(1).getRotation().angle).toBe(180);
    expect(reorderedDoc.getPage(2).getRotation().angle).toBe(0);

    const reorderedText = await extractPdfText(reordered);
    expect(reorderedText.pages.map((p) => p.text)).toEqual(['P4', 'P2', 'P1']);

    const rotatedOnce = await rotatePages(pdf, [2], 90);
    const rotatedTwice = await rotatePages(rotatedOnce, [2], 180);
    const rotatedDoc = await PDFDocument.load(rotatedTwice);
    expect(rotatedDoc.getPage(0).getRotation().angle).toBe(0);
    expect(rotatedDoc.getPage(1).getRotation().angle).toBe(270);

    const pruned = await deletePages(pdf, [2, 4]);
    const prunedText = await extractPdfText(pruned);
    expect(prunedText.pages.map((p) => p.text)).toEqual(['P1', 'P3']);
  });

  it('adds watermarks, page numbers, signatures, and redactions', async () => {
    const basePdf = await createSamplePdf(['Contract Page 1', 'Contract Page 2']);

    const watermarked = await addWatermark(basePdf, {
      text: 'CONFIDENTIAL',
      opacity: 0.3,
      fontSize: 40,
      angle: 45,
      color: '#ef4444',
    });
    const wmText = await extractPdfText(watermarked);
    expect(wmText.pages[0]?.text).toContain('CONFIDENTIAL');
    expect(wmText.pages[1]?.text).toContain('CONFIDENTIAL');

    const numbered = await addPageNumbers(basePdf, {
      position: 'bottom-right',
      startFrom: 10,
      fontSize: 11,
      prefix: 'Page ',
    });
    const numText = await extractPdfText(numbered);
    expect(numText.pages[0]?.text).toContain('Page 10');
    expect(numText.pages[1]?.text).toContain('Page 11');

    const topRightNumbered = await addPageNumbers(basePdf, { position: 'top-right' });
    expect((await inspectPdf(topRightNumbered)).pageCount).toBe(2);

    const signed = await signPdf(basePdf, {
      signerName: 'Ada Lovelace',
      reason: 'Final Approval',
      pageNumber: 2,
      x: 0.55,
      y: 0.8,
    });
    const signedText = await extractPdfText(signed);
    expect(signedText.pages[1]?.text).toContain('Signed by: Ada Lovelace');
    expect(signedText.pages[1]?.text).toContain('Reason: Final Approval');

    const redacted = await redactPdf(basePdf, {
      pageNumber: 1,
      rect: { x: 0.1, y: 0.1, width: 0.3, height: 0.05 },
      label: 'REDACTED',
    });
    const redactedText = await extractPdfText(redacted);
    expect(redactedText.pages[0]?.text).toContain('REDACTED');
  });

  it('burns all annotation types onto PDF pages', async () => {
    const basePdf = await createSamplePdf(['Annotated Page 1']);
    const now = '2026-12-13T19:30:00.000Z';

    const annotations: Annotation[] = [
      {
        id: 'a1',
        documentId: 'doc-1',
        pageNumber: 1,
        type: 'highlight',
        color: '#fef08a',
        rect: { x: 0.1, y: 0.1, width: 0.4, height: 0.04 },
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'a2',
        documentId: 'doc-1',
        pageNumber: 1,
        type: 'area',
        color: '#bfdbfe',
        rect: { x: 0.1, y: 0.2, width: 0.5, height: 0.15 },
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'a3',
        documentId: 'doc-1',
        pageNumber: 1,
        type: 'sticky',
        color: '#bbf7d0',
        rect: { x: 0.65, y: 0.15, width: 0.25, height: 0.1 },
        content: 'Sticky comment note',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'a4',
        documentId: 'doc-1',
        pageNumber: 1,
        type: 'text',
        color: '#1e293b',
        rect: { x: 0.1, y: 0.45, width: 0.5, height: 0.05 },
        content: 'Free text callout',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'a5',
        documentId: 'doc-1',
        pageNumber: 1,
        type: 'freehand',
        color: '#fbcfe8',
        points: [
          { x: 0.1, y: 0.6 },
          { x: 0.2, y: 0.65 },
          { x: 0.35, y: 0.62 },
        ],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'a6',
        documentId: 'doc-1',
        pageNumber: 1,
        type: 'signature',
        color: '#1e3a8a',
        rect: { x: 0.55, y: 0.8, width: 0.3, height: 0.08 },
        points: [
          { x: 0.56, y: 0.85 },
          { x: 0.72, y: 0.82 },
        ],
        content: 'J. Doe',
        createdAt: now,
        updatedAt: now,
      },
    ];

    const burned = await burnAnnotations(basePdf, annotations);
    const burnedText = await extractPdfText(burned);
    expect(burnedText.fullText).toContain('Sticky comment note');
    expect(burnedText.fullText).toContain('Free text callout');
    expect(burnedText.fullText).toContain('J. Doe');
  });

  it('compresses PDFs and reports accurate byte metrics', async () => {
    const sample = await createSamplePdf(['Page 1 content', 'Page 2 content', 'Page 3 content']);
    const doc = await PDFDocument.load(sample);
    const uncompressed = await doc.save({ useObjectStreams: false });

    const compressed = await compressPdf(uncompressed, { useObjectStreams: true });
    expect(compressed.originalBytes).toBe(uncompressed.byteLength);
    expect(compressed.compressedBytes).toBe(compressed.bytes.byteLength);
    expect(compressed.savedBytes).toBe(compressed.originalBytes - compressed.compressedBytes);
    expect(compressed.savedBytes).toBeGreaterThan(0);

    const extracted = await extractPdfText(compressed.bytes);
    expect(extracted.pages).toHaveLength(3);
    expect(extracted.fullText).toContain('Page 2 content');
  });

  it('converts valid PNG and JPEG images into a multi-page PDF', async () => {
    const pngBytes = createMinimalValidPng();

    const pdf = await imagesToPdf([
      { bytes: pngBytes, mimeType: 'image/png' },
      { bytes: MINIMAL_VALID_JPEG, mimeType: 'image/jpeg' },
    ]);

    const info = await inspectPdf(pdf);
    expect(info.pageCount).toBe(2);
  });
});
